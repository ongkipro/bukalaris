import { NativeSelect } from "@/components/ui/native-select";
import { staffChoices, type OperatorScope, type PlatformCapability } from "@bukalaris/db";
import type { ComponentProps } from "react";

/** A staff member by name, as a plain select inside the form. `holding`: only who has this permission now. `empty`: the words for no one, when that is allowed. `unassigned`: the words for the choice "no one yet" of a filter. */
export async function StaffPicker({ op, capability, holding, empty, unassigned, ...props }: { op: OperatorScope; /** The capability of the form. */ capability: PlatformCapability; holding?: PlatformCapability; empty?: string; unassigned?: string } & Omit<ComponentProps<"select">, "children">) {
  const staff = await staffChoices(op, capability, holding);
  const chosen = props.defaultValue;
  const twice = (name: string) => staff.filter((s) => s.name === name).length > 1;
  // The key: React ignores a changed `defaultValue` of a select, so after saving the form would fall back to the person chosen before.
  return (
    <NativeSelect key={String(chosen)} {...props}>
      <option value="">{empty ?? "Pilih staf"}</option>
      {unassigned && <option value="unassigned">{unassigned}</option>}
      {/* Someone chosen before who can no longer be chosen stays visible, so saving another field does not drop them unseen. */}
      {typeof chosen === "string" && chosen && !(unassigned && chosen === "unassigned") && !staff.some((s) => s.userId === chosen) && <option value={chosen}>Tidak lagi punya izin ({chosen.slice(-4)})</option>}
      {staff.map((s) => <option key={s.userId} value={s.userId}>{s.name}{s.userId === op.userId ? " (kamu)" : twice(s.name) ? ` (${s.userId.slice(-4)})` : ""}</option>)}
    </NativeSelect>
  );
}
