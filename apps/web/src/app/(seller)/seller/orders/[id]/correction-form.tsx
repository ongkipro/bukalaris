"use client";

import { NoticeMessage } from "@/components/notice-message";
import { PanelBody, PanelFooter, panelFormClass } from "@/components/panel-form";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { CsrfField } from "@/lib/auth-csrf-form";
import { startTransition, useActionState, type ComponentProps } from "react";
import type { CorrectionState } from "./actions";

type Field = { name: string; label: string; value: string; rows?: number } & Pick<ComponentProps<"input">, "type" | "inputMode" | "pattern" | "title" | "minLength" | "maxLength">;

/** The stored values in a side panel, ready to be corrected; what was typed stays after a refusal. */
export function CorrectionForm({ action, label, fields }: { action: (prev: CorrectionState, f: FormData) => Promise<CorrectionState>; label: string; fields: readonly Field[] }) {
  const [state, send, pending] = useActionState(action, {});
  return (
    <form
      action={send}
      aria-label={label}
      className={panelFormClass}
      onSubmit={(e) => {
        e.preventDefault(); // React empties a form after its action
        const data = new FormData(e.currentTarget);
        startTransition(() => send(data));
      }}
    >
      <CsrfField />
      <PanelBody>
        {state.error && <NoticeMessage tone="error">{state.error}</NoticeMessage>}
        {fields.map(({ label, value, rows, ...field }) => {
          const props = { ...field, id: `koreksi-${field.name}`, required: true, autoComplete: "off", defaultValue: state.typed?.[field.name] ?? value };
          return (
            <div key={field.name} className="grid gap-2">
              <Label htmlFor={props.id}>{label}</Label>
              {rows ? <Textarea id={props.id} name={field.name} rows={rows} required minLength={field.minLength} maxLength={field.maxLength} autoComplete="off" defaultValue={props.defaultValue} /> : <Input {...props} />}
            </div>
          );
        })}
      </PanelBody>
      <PanelFooter><Button type="submit" disabled={pending} aria-busy={pending || undefined} className="max-sm:h-11">{pending ? "Menyimpan…" : "Simpan"}</Button></PanelFooter>
    </form>
  );
}
