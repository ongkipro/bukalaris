import { Code } from "@/components/console-section";
import { StatusBadge } from "@/components/status-badge";
import { Checkbox } from "@/components/ui/checkbox";
import { capabilityLabel } from "@/lib/console-labels";
import { tanggal } from "@/lib/format";
import { SENSITIVE_CAPABILITIES } from "@bukalaris/db";
import type { ReactNode } from "react";

export const isSensitive = (capability: string) => (SENSITIVE_CAPABILITIES as readonly string[]).includes(capability);

/** One permission of one staff member: its name, when it was last used, and a tick box when the reader may decide on it. */
export function GrantRow({ capability, lastUsedAt, expiresAt, tick, note }: { capability: string; lastUsedAt: Date | null; expiresAt: Date | null; tick: boolean; note?: ReactNode }) {
  const text = (
    <span className="grid min-w-0 gap-0.5 [overflow-wrap:anywhere]">
      <span className="flex flex-wrap items-center gap-x-2 gap-y-1">{capabilityLabel(capability)} <Code>{capability}</Code>{isSensitive(capability) && <StatusBadge label="Sensitif" tone="warning" />}</span>
      <span className="text-xs text-muted-foreground">
        {lastUsedAt ? <>Terakhir dipakai <time dateTime={lastUsedAt.toISOString()}>{tanggal(lastUsedAt)}</time></> : "Belum pernah dipakai"}
        {expiresAt && <>, berakhir <time dateTime={expiresAt.toISOString()}>{tanggal(expiresAt)}</time></>}
        {note && <>, {note}</>}
      </span>
    </span>
  );
  return (
    <li data-testid={`izin-${capability}`}>
      {tick ? <label className="flex min-h-11 cursor-pointer items-start gap-3 py-2"><Checkbox name="capabilities" value={capability} className="mt-0.5" />{text}</label> : <div className="py-2">{text}</div>}
    </li>
  );
}
