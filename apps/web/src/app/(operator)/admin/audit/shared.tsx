import { Code } from "@/components/console-section";
import { auditLabel, targetLabel } from "@/lib/console-labels";
import type { AuditEntry, AuditNames } from "@bukalaris/db";

/** Who did it: a staff member by name; anyone else (a seller, a buyer, the system) by the stored id. */
export const Actor = ({ id, names }: { id: string; names: AuditNames }) => (names.people[id] ? <>{names.people[id]}</> : <Code>{id}</Code>);

/** What an entry is about, by name where one is known. */
export function auditTarget(e: AuditEntry, { people, stores }: AuditNames): string | null {
  if (e.subjectKind) return stores[e.subjectId ?? ""] && e.subjectKind === "store" ? stores[e.subjectId!]! : (e.subjectKind === "operator" || e.subjectKind === "staff") && people[e.subjectId ?? ""] ? people[e.subjectId!]! : `${targetLabel(e.subjectKind)}${e.subjectId ? ` ${e.subjectId}` : ""}`;
  return e.storeId ? (stores[String(e.storeId)] ?? `Toko ${e.storeId}`) : null;
}

/** "Toko ditangguhkan: Toko Ayu". An action without a name keeps its code. */
export const auditSentence = (e: AuditEntry, names: AuditNames) => [auditLabel(e.action) ?? e.action, auditTarget(e, names)].filter(Boolean).join(": ");
