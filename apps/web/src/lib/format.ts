const idr = new Intl.NumberFormat("id-ID", { style: "currency", currency: "IDR", maximumFractionDigits: 0 });
export const rupiah = (n: number | null | undefined) => (n == null ? "—" : idr.format(n));

// Admin dates: the viewer's timezone is unknown server-side, so every timestamp is rendered in one
// explicit zone (WIB) and says so (UX-9). Three shapes only: date+minute, date only, date+second (logs).
const TZ = "Asia/Jakarta";
const dateTime = new Intl.DateTimeFormat("id-ID", { dateStyle: "medium", timeStyle: "short", timeZone: TZ });
const dateOnly = new Intl.DateTimeFormat("id-ID", { dateStyle: "medium", timeZone: TZ });
const precise = new Intl.DateTimeFormat("id-ID", { dateStyle: "medium", timeStyle: "medium", timeZone: TZ });

/** "7 Okt 2026, 14.03 WIB" — orders, history, audit rows. */
export const tanggal = (d: Date) => `${dateTime.format(d)} WIB`;
/** "7 Okt 2026" — list columns where the time of day does not matter. */
export const tanggalSaja = (d: Date) => dateOnly.format(d);
/** "14.03" — a row under a day heading, where the day is already said. */
const timeOnly = new Intl.DateTimeFormat("id-ID", { timeStyle: "short", timeZone: TZ });
export const jam = (d: Date) => timeOnly.format(d);
const secondsOnly = new Intl.DateTimeFormat("id-ID", { timeStyle: "medium", timeZone: TZ });
/** "14.03.21": the same for log events, where seconds matter. */
export const jamDetik = (d: Date) => secondsOnly.format(d);
const dayName = new Intl.DateTimeFormat("id-ID", { weekday: "long", day: "numeric", month: "long", timeZone: TZ });
/** "Hari ini", "Kemarin", else "Senin, 21 Desember" (with the year when it is another one): the day heading of a list. */
export function hariLabel(d: Date, now = new Date()): string {
  const text = dateOnly.format(d);
  if (text === dateOnly.format(now)) return "Hari ini";
  if (text === dateOnly.format(new Date(now.getTime() - 86_400_000))) return "Kemarin";
  return text.slice(-4) === dateOnly.format(now).slice(-4) ? dayName.format(d) : text;
}

/** "nunggu 2 hari": how long the oldest of a queue waits. */
export function menunggu(since: Date, now = new Date()): string {
  const minutes = Math.floor((now.getTime() - since.getTime()) / 60_000);
  if (minutes < 60) return "baru masuk";
  return minutes < 48 * 60 ? `nunggu ${Math.floor(minutes / 60)} jam` : `nunggu ${Math.floor(minutes / 1440)} hari`;
}

/** "31 Okt 2026" — formats a stored YYYY-MM-DD calendar date in Asia/Jakarta without browser recomputation. */
export const tanggalIso = (ymd: string) => (/^\d{4}-\d{2}-\d{2}$/.test(ymd) ? dateOnly.format(new Date(`${ymd}T00:00:00+07:00`)) : ymd);
const monthYear = new Intl.DateTimeFormat("id-ID", { month: "long", year: "numeric", timeZone: TZ });
/** "Desember 2026" for a calendar month `YYYY-MM`. */
export const bulanTahun = (ym: string) => monthYear.format(new Date(`${ym}-01T00:00:00+07:00`));
/** "7 Okt 2026, 14.03.21 WIB" — log events, where seconds matter. */
export const waktuLog = (d: Date) => `${precise.format(d)} WIB`;

/** A plain count with Indonesian digit grouping. */
export const angka = (n: number) => new Intl.NumberFormat("id-ID").format(n);
/** "4,7" — an average rating, always with one decimal. */
export const nilai = (n: number) => new Intl.NumberFormat("id-ID", { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(n);

const isDay = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v);
/** A day from a date field is the whole WIB day; anything else, such as an exact time in a link, stays as it is. */
export const dayStart = (v: string) => (isDay(v) ? `${v}T00:00:00.000+07:00` : v);
export const dayEnd = (v: string) => (isDay(v) ? `${v}T23:59:59.999+07:00` : v);
