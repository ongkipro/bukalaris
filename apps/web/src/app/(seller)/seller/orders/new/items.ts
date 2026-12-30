/** A pasted phone number without what people and chat apps put between the digits, invisible marks included; anything else stays and is refused by the service. */
export const cleanPhone = (raw: string) => raw.replace(/[\s().\u002d\u2010-\u2015\u200b-\u200f\u202a-\u202e\u2060-\u2069]/g, "");

/** The chosen items as they stand in the address and in the forms: `i<variant id>=<quantity>`. Anything else is not an item; a quantity of 0 takes it out. */
export const itemsOf = (params: Record<string, unknown>): { variantId: number; quantity: number }[] =>
  Object.entries(params).flatMap(([key, value]) => {
    const id = /^i(\d{1,15})$/.exec(key)?.[1];
    const quantity = typeof value === "string" && /^\d{1,2}$/.test(value) ? Number(value) : 0;
    return id && quantity > 0 ? [{ variantId: Number(id), quantity }] : [];
  });

/** The choices a calculated total belongs to: once one of them changes, that total is no longer shown or sent. */
export const choiceKey = (c: { courier: string; method: string; voucher: string; items: { variantId: number; quantity: number }[] }): string =>
  JSON.stringify([c.courier, c.method, c.voucher.trim().toUpperCase(), c.items.map((i) => [i.variantId, i.quantity]).sort((a, b) => a[0]! - b[0]!)]);

const LABEL = /^(?:(nama)(?: (?:lengkap|penerima|pembeli))?|((?:no\.?|nomor)? ?(?:hp|wa|whatsapp|telp|telepon|telpon|handphone)(?: ?\/ ?(?:hp|wa|whatsapp|telp))?)|(alamat)(?: (?:lengkap|pengiriman|rumah))?|(pesanan|order|barang|produk|ukuran|jumlah|catatan|email))\s*[:=]\s*(.*)$/i;
const PHONE = /(?<!\d)(?:\+?62|0)[\s().\u002d]*8\d+(?:[\s().\u002d]+\d{3,})*(?!\d)/;
/** The number in a line and what stands beside it. A postal code or a house number behind the phone is not taken into it. */
function phoneIn(line: string): { phone: string; rest: string } | null {
  let found = PHONE.exec(line)?.[0];
  while (found && cleanPhone(found).replace(/^\+?62/, "0").length > 13 && /[\s().\u002d]+\d+$/.test(found)) found = found.replace(/[\s().\u002d]+\d+$/, "");
  const phone = found && cleanPhone(found);
  if (!found || !phone || !/^(?:\+?62|0)8\d{7,11}$/.test(phone)) return null;
  const rest = line.replace(found, " ").replace(/\s+/g, " ").replace(/^[\s,;:|/()\u002d]+|[\s,;:|/()\u002d]+$/g, "");
  return { phone, rest: /^(?:no\.?|nomor)? ?(?:hp|wa|whatsapp|telp|telepon)?\W*$/i.test(rest) ? "" : rest };
}
const STREET = /^(?:jl|jln|jalan|gg|gang|perum|perumahan|komplek|kompleks|dusun|dsn|desa|ds|kampung|kp|rt|rw|blok|kel|kec|kab|kota)\b/i;

/**
 * Name, phone and address in the message a buyer sent by chat: labelled lines first, the phone by its shape, else the first short line as the name and
 * the rest as the address. A guess for the seller to check, so a part that is not found is left out.
 */
export function pastedBuyer(text: string): { buyerName?: string; buyerPhone?: string; shippingAddress?: string } {
  let lines = text.replace(/[*_\u200b-\u200f\u202a-\u202e\u2060-\u2069]/g, "").replace(/\u00a0/g, " ").split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (lines.length === 1 && !LABEL.test(lines[0]!)) lines = lines[0]!.split(/\s*[,;]\s*/).filter(Boolean);
  let name = "", phone = "";
  const address: string[] = [], loose: string[] = [];
  let into = loose;
  for (const line of lines) {
    const [, isName, isPhone, isAddress, other, value = ""] = LABEL.exec(line) ?? [];
    if (other) { into = []; continue; }
    if (isName) { name ||= value; into = loose; continue; }
    if (isAddress) { if (value) address.push(value); into = address; continue; }
    const at = phone ? null : phoneIn(isPhone ? value : line);
    if (at) phone = at.phone;
    if (isPhone) { into = loose; continue; }
    const rest = at ? at.rest : line;
    if (rest) into.push(rest);
  }
  if (!name && loose[0] && loose[0].length <= 40 && !/\d/.test(loose[0]) && !STREET.test(loose[0])) name = loose.shift()!;
  const where = (address.length ? address : loose).join(", ").replace(/\s+/g, " ").replace(/,\s*,/g, ",").slice(0, 500);
  return { ...(name && { buyerName: name.slice(0, 120) }), ...(phone && { buyerPhone: phone }), ...(where && { shippingAddress: where }) };
}
