import type { MailDeliveryResult, MailEnvelope, MailTransport } from "./mail-transport.ts";

// T-160 (Q-16, D-78): Resend over its HTTP API (https://resend.com/docs/api-reference/emails/send-email). Only the worker sends, so only
// the worker needs RESEND_API_KEY. No SDK: one request.
const ENDPOINT = "https://api.resend.com/emails";
const TRIES = 4;
/** A longer Retry-After (a spent quota, for example) is not waited for: the send fails with its reason while the job still holds its lease. */
const MAX_WAIT_MS = 10_000;

/** 429 and 5xx are worth another try, and so is a 409 for the same key still in progress. Resend answers a repeated Idempotency-Key with the first result (24 hours), so no try can send twice. */
const retryable = (status: number, name: string) => status === 429 || status >= 500 || name === "concurrent_idempotent_requests";

const pause = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    if (signal.aborted) return reject(signal.reason);
    const stop = () => (clearTimeout(timer), reject(signal.reason));
    const timer = setTimeout(() => (signal.removeEventListener("abort", stop), resolve()), ms);
    signal.addEventListener("abort", stop, { once: true });
  });

export class ResendTransport implements MailTransport {
  readonly provider = "resend";
  readonly #key: string;
  readonly #fetch: typeof fetch;
  readonly #backoffMs: number;
  constructor(apiKey: string, options: { fetch?: typeof fetch; backoffMs?: number } = {}) {
    if (!/^re_[A-Za-z0-9_]{8,}$/.test(apiKey)) throw new Error("RESEND_API_KEY is missing or malformed");
    this.#key = apiKey;
    this.#fetch = options.fetch ?? fetch;
    this.#backoffMs = options.backoffMs ?? 500;
  }

  /** Resolves only for an accepted message. Every refusal throws: the job turns `unknown` and an operator decides, with the reason in the log. */
  async send(mail: MailEnvelope, { signal }: { signal: AbortSignal }): Promise<MailDeliveryResult> {
    for (let attempt = 1; ; attempt++) {
      let failure: string;
      let again = true;
      let waitMs = this.#backoffMs * 2 ** (attempt - 1);
      try {
        const res = await this.#fetch(ENDPOINT, {
          method: "POST",
          headers: { Authorization: `Bearer ${this.#key}`, "Content-Type": "application/json", "Idempotency-Key": mail.idempotencyKey },
          body: JSON.stringify({ from: mail.from, to: [mail.to], subject: mail.subject, text: mail.text, ...(mail.html === undefined ? {} : { html: mail.html }) }),
          redirect: "error",
          signal,
        });
        const body = (await res.json().catch(() => null)) as { id?: unknown; name?: unknown } | null;
        if (res.ok && typeof body?.id === "string") return { status: "accepted", messageId: body.id };
        // Only the provider's fixed error name is logged, never its message: that can quote the recipient.
        const name = typeof body?.name === "string" && /^[a-z_]{1,64}$/.test(body.name) ? body.name : "unrecognised";
        failure = `http_${res.status}:${name}`;
        again = retryable(res.status, name);
        const after = Number(res.headers.get("retry-after"));
        if (after > 0) waitMs = Math.max(waitMs, after * 1000);
        if (waitMs > MAX_WAIT_MS) again = false;
      } catch {
        signal.throwIfAborted();
        failure = "network";
      }
      if (!again || attempt >= TRIES) {
        console.error(JSON.stringify({ ts: new Date().toISOString(), level: "error", event: "mail_provider_refused", provider: this.provider, key: mail.idempotencyKey, attempts: attempt, reason: failure }));
        throw new Error(`mail provider refused: ${failure}`);
      }
      await pause(waitMs, signal);
    }
  }
}
