import { surfaceOriginsFromEnv } from "../../platform/host.ts";
import { supportContact } from "../../platform/support.ts";

// How every mail looks (D-123). A mail is written and stored as plain text; its HTML is made from that text at the moment it is sent, so no sender builds
// markup and a one-time link is stored once. Tables and inline styles, because mail programs drop most of a stylesheet. Order mails (`renderMail`) carry the
// store's name instead of the Bukalaris logo and their own summary table, in the same frame.

export const escapeHtml = (v: unknown) => String(v).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
/** The last line of a mail in plain text; in HTML it stands under the panel. */
export const AUTO_NOTE = "Email ini otomatis, jadi balasannya tidak kami baca.";

const INK = "#171717";
const SOFT = "#5f5f5f";
const LINE = "#e5e5e5";
const FONT = "font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";
const P = `margin:0 0 16px;font-size:16px;line-height:1.6;color:${INK};overflow-wrap:anywhere`;

/** What a link is called when its line gives only an address, or a sentence too long for a button. First match wins. */
const LINK_NAMES: [RegExp, string][] = [
  [/reset-password|support-recovery/, "Buat kata sandi baru"],
  [/^\/account\/security/, "Ganti kata sandi"],
  [/^\/invite/, "Terima undangan"],
  [/^\/seller\/orders\/(\d+)/, "Buka pesanan #$1"],
  [/^\/seller\/orders/, "Lihat pesanan"],
  [/^\/seller\/billing/, "Buka Langganan"],
  [/^\/seller\/payments/, "Cek rekening toko"],
  [/^\/seller\/shipping/, "Buka Pengiriman"],
  [/^\/seller/, "Buka Seller Admin"],
  [/^\/affiliate\/(verify|signup)/, "Aktifkan akun"],
  [/^\/affiliate/, "Buka portal afiliasi"],
  [/^\/admin/, "Buka Owner console"],
];
function nameOf(url: URL): string {
  if (url.hostname === "wa.me") return "Chat WhatsApp Bukalaris";
  for (const [re, name] of LINK_NAMES) {
    const m = re.exec(url.pathname);
    if (m) return name.replace("$1", m[1] ?? "");
  }
  return "Buka Bukalaris";
}
/** Only our own addresses become a button: a store name or a note can hold somebody else's, and that one stays plain text. */
function ownUrl(value: string): URL | null {
  if (!URL.canParse(value)) return null;
  const url = new URL(value);
  if (value === `https://wa.me/${supportContact().whatsapp}`) return url;
  return Object.values(surfaceOriginsFromEnv(process.env)).some((o) => typeof o === "string" && URL.canParse(o) && new URL(o).origin === url.origin) ? url : null;
}

type Action = { label: string; href: string };
type Block = { kind: "p"; text: string } | { kind: "list"; items: string[] } | { kind: "facts"; rows: [string, string][] } | ({ kind: "action" } & Action);

/** The words of a mail as blocks: "- " lines are a list, "Nama: isi" lines are facts, a line that ends in one of our addresses is a button. */
export function mailBlocks(text: string): Block[] {
  const out: Block[] = [];
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    if (!line || line === AUTO_NOTE) continue;
    const last = out.at(-1);
    const link = /^(?:(.*?):?\s+)?(https?:\/\/\S+)$/.exec(line);
    const url = link && ownUrl(link[2]!);
    if (url) {
      const words = link[1] ?? "";
      const label = words && words.length <= 40 && !/[?.!]/.test(words) ? words : nameOf(url);
      if (words && label !== words) out.push({ kind: "p", text: /[?.!]$/.test(words) ? words : `${words}.` });
      else if (!words && last?.kind === "p") last.text = last.text.replace(/:$/, ".");
      out.push({ kind: "action", label, href: link[2]! });
      continue;
    }
    if (line.startsWith("- ")) {
      if (last?.kind === "list") last.items.push(line.slice(2));
      else out.push({ kind: "list", items: [line.slice(2)] });
      continue;
    }
    const fact = /^(\p{Lu}[^:?.!,]{1,28}): (\S.*)$/u.exec(line);
    if (fact) {
      if (last?.kind === "facts") last.rows.push([fact[1]!, fact[2]!]);
      else out.push({ kind: "facts", rows: [[fact[1]!, fact[2]!]] });
      continue;
    }
    out.push({ kind: "p", text: line });
  }
  return out;
}

const button = ({ label, href }: Action) =>
  `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:8px 0 12px"><tr><td style="border-radius:8px;background:${INK}"><a href="${escapeHtml(href)}" style="display:inline-block;padding:13px 22px;font-size:16px;line-height:20px;font-weight:600;color:#ffffff;text-decoration:none">${escapeHtml(label)}</a></td></tr></table>` +
  `<p style="margin:0 0 20px;font-size:13px;line-height:1.5;color:${SOFT};overflow-wrap:anywhere;word-break:break-word">Tombolnya tidak bisa dibuka? Salin alamat ini:<br><a href="${escapeHtml(href)}" style="color:${SOFT}">${escapeHtml(href)}</a></p>`;
const link = ({ label, href }: Action) => `<p style="${P}"><a href="${escapeHtml(href)}" style="color:${INK};font-weight:600">${escapeHtml(label)}</a></p>`;
/** Facts whose value is a sentence read as a paragraph under their name; a right-aligned column would tear them. */
const sentences = (rows: readonly [string, string][]) => rows.map(([name, value]) => `<p style="${P}"><strong>${escapeHtml(name)}</strong><br>${escapeHtml(value.charAt(0).toUpperCase() + value.slice(1))}</p>`).join("");
/** Rows of a name and what it is; `strong` for a total. */
export const factRows = (rows: readonly (readonly [string, string, boolean?])[]) =>
  `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 20px;border-collapse:collapse;font-size:15px;line-height:1.5;color:${INK}">${rows
    .map(([name, value, strong], i) => {
      const cell = `padding:10px 0;vertical-align:top${i ? `;border-top:1px solid ${LINE}` : ""}${strong ? ";font-weight:600" : ""}`;
      return `<tr><td style="${cell};padding-right:16px${name.length <= 18 ? ";white-space:nowrap" : ""}${strong ? "" : `;color:${SOFT}`}">${escapeHtml(name)}</td><td style="${cell};text-align:right;overflow-wrap:anywhere">${escapeHtml(value)}</td></tr>`;
    })
    .join("")}</table>`;

export function blocksHtml(blocks: readonly Block[]): string {
  // One thing to do is a button. Of two, the first; a list of parcels has a link each and no button that would favour one of them.
  const actions = blocks.filter((b) => b.kind === "action");
  const main = actions.length <= 2 ? actions[0] : undefined;
  return blocks
    .map((b) => {
      if (b.kind === "p") return `<p style="${P}">${escapeHtml(b.text)}</p>`;
      if (b.kind === "list") return `<ul style="margin:0 0 16px;padding:0 0 0 20px;font-size:16px;line-height:1.6;color:${INK}">${b.items.map((i) => `<li style="margin:0 0 4px">${escapeHtml(i)}</li>`).join("")}</ul>`;
      if (b.kind === "facts" && b.rows.some(([, value]) => value.length > 45 || /[.!]$/.test(value))) return sentences(b.rows);
      if (b.kind === "facts") return factRows(b.rows.map(([name, value]) => [name, value, /^(Jumlah|Siapkan uang|Nomor resi)/.test(name)]));
      return b === main ? button(b) : link(b);
    })
    .join("");
}

/** The frame. `store`: the mail comes from this store, so its name stands where the Bukalaris logo would (D-57). */
export function mailFrame({ title, preview, store, body }: { title: string; preview: string; store?: string; body: string }): string {
  const origin = surfaceOriginsFromEnv(process.env).appOrigin;
  const { whatsapp, email } = supportContact();
  const help = [whatsapp && `<a href="https://wa.me/${escapeHtml(whatsapp)}" style="color:${SOFT}">WhatsApp</a>`, email && `<a href="mailto:${escapeHtml(email)}" style="color:${SOFT}">${escapeHtml(email)}</a>`].filter(Boolean).join(" atau ");
  const head = store
    ? `<p style="margin:0;font-size:18px;line-height:24px;font-weight:700;color:${INK};overflow-wrap:anywhere">${escapeHtml(store)}</p>`
    : `<img src="${escapeHtml(origin)}/brand/bukalaris-email.png" width="140" height="24" alt="Bukalaris" style="display:block;border:0;height:24px;width:140px;font-size:20px;font-weight:700;color:#0068d6">`;
  const foot = store
    ? `Kamu menerima email ini karena belanja di ${escapeHtml(store)}. ${AUTO_NOTE} Ada pertanyaan soal pesanan? Hubungi tokonya lewat halaman pesanan.`
    : `${AUTO_NOTE}${help ? ` Butuh bantuan? Hubungi kami lewat ${help}.` : ""}`;
  return [
    `<!doctype html><html lang="id"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><meta name="supported-color-schemes" content="light"><title>${escapeHtml(title)}</title></head>`,
    `<body style="margin:0;padding:0;background:#f4f4f5;-webkit-text-size-adjust:100%;${FONT}">`,
    `<div style="display:none;max-height:0;overflow:hidden;opacity:0">${escapeHtml(preview.slice(0, 140))}</div>`,
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f4f5"><tr><td align="center" style="padding:24px 12px">`,
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;text-align:left;${FONT}">`,
    `<tr><td style="padding:4px 12px 20px">${head}</td></tr>`,
    `<tr><td style="padding:28px 24px 12px;background:#ffffff;border:1px solid ${LINE};border-radius:12px"><h1 style="margin:0 0 16px;font-size:22px;line-height:1.3;font-weight:700;color:${INK};overflow-wrap:anywhere">${escapeHtml(title)}</h1>${body}</td></tr>`,
    `<tr><td style="padding:20px 12px 8px;font-size:13px;line-height:1.6;color:${SOFT}">${foot}<br>${store ? "Toko ini memakai Bukalaris." : "Bukalaris · Buka toko langsung laris"}</td></tr>`,
    "</table></td></tr></table></body></html>",
  ].join("");
}

/** The HTML of a mail that was written as text. The store in front of a subject ("[Toko] …") helps in an inbox and repeats in the mail, so the title leaves it out. */
export function mailHtml(subject: string, text: string): string {
  const blocks = mailBlocks(text);
  const first = blocks.find((b) => b.kind === "p" && !/^Halo\b.{0,80},$/.test(b.text));
  return mailFrame({ title: subject.replace(/^\[[^\]]+\]\s+/, ""), preview: first?.kind === "p" ? first.text : "", body: blocksHtml(blocks) });
}
