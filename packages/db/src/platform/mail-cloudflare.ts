import type { MailDeliveryResult, MailEnvelope, MailTransport } from "./mail-transport.ts";

// T-185 (Q-16, D-106): Cloudflare Email Sending over its REST API (https://developers.cloudflare.com/email-service/api/send-emails/rest-api/).
// Only the worker sends, so only the worker needs the account id and the token (permission "Email Sending Write"). No SDK: one request.
const TRIES = 4;
/** A longer Retry-After (a spent quota, for example) is not waited for: the send fails with its reason while the job still holds its lease. */
const MAX_WAIT_MS = 10_000;

/**
 * The API has no idempotency key, so only answers that prove nothing was sent are tried again: throttled, setup still in progress, and the
 * sign-in service being down. A 500, any other 5xx or a lost connection may follow a sent message; trying again could send it twice.
 */
const notSentYet = (status: number, code: number | null) => status === 429 || (status === 409 && code === 10206) || (status === 503 && code === 10100);

const pause = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    if (signal.aborted) return reject(signal.reason);
    const stop = () => (clearTimeout(timer), reject(signal.reason));
    const timer = setTimeout(() => (signal.removeEventListener("abort", stop), resolve()), ms);
    signal.addEventListener("abort", stop, { once: true });
  });

type Answer = { errors?: { code?: unknown }[]; result?: { message_id?: unknown; delivered?: unknown; queued?: unknown; permanent_bounces?: unknown; suppressed_recipients?: unknown } | null } | null;
const some = (list: unknown) => Array.isArray(list) && list.length > 0;

export class CloudflareMailTransport implements MailTransport {
  readonly provider = "cloudflare";
  readonly #endpoint: string;
  readonly #token: string;
  readonly #fetch: typeof fetch;
  readonly #backoffMs: number;
  constructor(accountId: string, token: string, options: { fetch?: typeof fetch; backoffMs?: number } = {}) {
    if (!/^[0-9a-f]{32}$/.test(accountId)) throw new Error("CLOUDFLARE_EMAIL_ACCOUNT_ID is missing or malformed");
    if (!/^[A-Za-z0-9_-]{20,}$/.test(token)) throw new Error("CLOUDFLARE_EMAIL_API_TOKEN is missing or malformed");
    this.#endpoint = `https://api.cloudflare.com/client/v4/accounts/${accountId}/email/sending/send`;
    this.#token = token;
    this.#fetch = options.fetch ?? fetch;
    this.#backoffMs = options.backoffMs ?? 500;
  }

  /** Resolves for a message the provider took or bounced at once. Every refusal throws: the job turns `unknown` and an operator decides, with the reason in the log. */
  async send(mail: MailEnvelope, { signal }: { signal: AbortSignal }): Promise<MailDeliveryResult> {
    for (let attempt = 1; ; attempt++) {
      let failure: string;
      let again = false;
      let waitMs = this.#backoffMs * 2 ** (attempt - 1);
      try {
        const res = await this.#fetch(this.#endpoint, {
          method: "POST",
          headers: { Authorization: `Bearer ${this.#token}`, "Content-Type": "application/json" },
          body: JSON.stringify({ from: mail.from, to: mail.to, subject: mail.subject, text: mail.text, ...(mail.html === undefined ? {} : { html: mail.html }) }),
          redirect: "error",
          signal,
        });
        const body = (await res.json().catch(() => null)) as Answer;
        const r = body?.result;
        if (res.ok && typeof r?.message_id === "string") {
          const messageId = r.message_id.replace(/^<|>$/g, "");
          if (some(r.delivered) || some(r.queued)) return { status: "accepted", messageId };
          if (some(r.permanent_bounces) || some(r.suppressed_recipients)) return { status: "bounced", messageId };
        }
        // Only the provider's numeric code is logged, never its message: that can quote the recipient.
        const first = body?.errors?.[0]?.code;
        const code = typeof first === "number" ? first : null;
        failure = `http_${res.status}:${code ?? "unrecognised"}`;
        again = notSentYet(res.status, code);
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
