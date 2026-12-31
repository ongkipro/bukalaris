import { RowMenu, type RowAction } from "@/components/row-menu";
import { StatusBadge } from "@/components/status-badge";
import { sellerScope } from "@/lib/context";
import { tanggal } from "@/lib/format";
import type { Tone } from "@/lib/status";
import { can, sellerPromotions } from "@bukalaris/db";
import { PowerIcon, PowerOffIcon } from "lucide-react";
import type { ReactNode } from "react";
import { switchPromotionAction } from "./actions";

/** What the three promotion pages share: the store's rules, whether this person may change them, and the choices of the editor. */
export async function promotionPage() {
  const scope = await sellerScope();
  const data = await sellerPromotions(scope);
  const manage = can(scope, "promotions.manage");
  const title = new Map(data.products.map((p) => [p.id, p.title]));
  return {
    data,
    writable: manage && scope.billing.writable,
    /** D-127: ending a running promotion stays possible while the subscription is unpaid. */
    stoppable: manage,
    readOnly: manage ? (scope.billing.writable ? null : "Langganan belum aktif, jadi promo belum bisa dibuat atau diubah. Promo yang jalan tetap bisa dinonaktifkan.") : "Hanya pemilik toko yang bisa mengubah promo.",
    choices: {
      products: data.products.map((p) => ({ value: String(p.id), label: p.title })),
      collections: data.collections.map((c) => ({ value: String(c.id), label: c.title })),
      variants: data.variants.map((v) => ({ ...v, product: title.get(v.productId) ?? "Produk" })),
    },
  };
}

export const ReadOnly = ({ children }: { children: ReactNode }) => <p role="note" className="text-sm text-muted-foreground">{children}</p>;
export const wib = (d: Date) => new Date(d.getTime() + 7 * 3600_000).toISOString().slice(0, 16);

const STATES = {
  active: { label: "Aktif", tone: "success" },
  planned: { label: "Terjadwal", tone: "warning" },
  used: { label: "Kuota habis", tone: "outline" },
  ended: { label: "Berakhir", tone: "outline" },
  off: { label: "Nonaktif", tone: "secondary" },
} as const satisfies Record<string, { label: string; tone: Tone }>;
type RunState = keyof typeof STATES;
type Rule = { status: "active" | "disabled"; startsAt: Date; endsAt: Date; usageLimit?: number | null; usedCount?: number };

/** What a buyer meets right now: `status` is only the seller's switch, the window and the quota decide the rest (as checkout does). */
export function runState(r: Rule, now = new Date()): RunState {
  if (r.status !== "active") return "off";
  if (now > r.endsAt) return "ended";
  if (r.usageLimit && (r.usedCount ?? 0) >= r.usageLimit) return "used";
  return now < r.startsAt ? "planned" : "active";
}
export const RunBadge = ({ rule }: { rule: Rule }) => <StatusBadge {...STATES[runState(rule)]} />;

export const RUN_TABS: readonly { value: string; label: string; states: readonly RunState[] }[] = [
  { value: "", label: "Semua", states: ["active", "planned", "used", "ended", "off"] },
  { value: "aktif", label: "Aktif", states: ["active"] },
  { value: "terjadwal", label: "Terjadwal", states: ["planned"] },
  { value: "berakhir", label: "Berakhir", states: ["used", "ended"] },
  { value: "nonaktif", label: "Nonaktif", states: ["off"] },
];
/** The rules of the chosen tab and the strip itself. */
export function byRunState<T extends Rule>(rules: readonly T[], tab: unknown, path: string) {
  const current = RUN_TABS.find((t) => t.value === tab) ?? RUN_TABS[0]!;
  return {
    current,
    shown: rules.filter((r) => current.states.includes(runState(r))),
    items: RUN_TABS.map((t) => ({ value: t.value, label: t.label, href: t.value ? `${path}?tab=${t.value}` : path, count: rules.filter((r) => t.states.includes(runState(r))).length })),
  };
}

/** The quick switch of one row (C40); `back` is the list as it is shown now. */
export function SwitchMenu({ kind, rule, name, back, more = [] }: { kind: "voucher" | "flash"; rule: Rule & { id: number }; name: string; back: string; more?: RowAction[] }) {
  const on = rule.status === "active";
  return <RowMenu label={`Aksi lain untuk ${name}`} items={[...more, { label: on ? "Nonaktifkan" : "Aktifkan", icon: on ? <PowerOffIcon /> : <PowerIcon />, action: switchPromotionAction.bind(null, kind, rule.id, on ? "disabled" : "active", back) }]} />;
}

export const Window = ({ from, to }: { from: Date; to: Date }) => (
  <>
    <time dateTime={from.toISOString()} className="block">{tanggal(from)}</time>
    <span className="block text-muted-foreground">sampai <time dateTime={to.toISOString()}>{tanggal(to)}</time></span>
  </>
);
/** The address of a list with its tab and page, and of a panel over it. */
export const listHref = (path: string, tab: string, page: number, panel?: string) => {
  const query = new URLSearchParams({ ...(tab && { tab }), ...(page > 1 && { page: String(page) }), ...(panel && { panel }) });
  return query.size ? `${path}?${query}` : path;
};
