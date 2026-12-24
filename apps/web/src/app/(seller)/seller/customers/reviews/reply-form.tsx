"use client";

import { NoticeMessage } from "@/components/notice-message";
import { PanelBody, PanelFooter, panelFormClass } from "@/components/panel-form";
import { SubmitButton } from "@/components/submit-button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { CsrfField } from "@/lib/auth-csrf-form";
import { useActionState, useState, type ReactNode } from "react";

export function ReplyForm({ action, reply, max, children }: { action: (prev: { error?: string }, f: FormData) => Promise<{ error?: string }>; reply: string | null; max: number; children: ReactNode }) {
  const [state, send] = useActionState(action, {});
  const [text, setText] = useState(reply ?? ""); // React empties an uncontrolled field after an action, refused or not
  return (
    <form action={send} className={panelFormClass}>
      <CsrfField />
      <PanelBody>
        {state.error && <NoticeMessage tone="error">{state.error}</NoticeMessage>}
        {children}
        <div className="grid gap-2">
          <Label htmlFor="reply">Balasan toko</Label>
          <Textarea id="reply" name="reply" rows={5} required maxLength={max} value={text} onChange={(e) => setText(e.target.value)} />
        </div>
      </PanelBody>
      <PanelFooter><SubmitButton className="max-sm:h-11">Simpan balasan</SubmitButton></PanelFooter>
    </form>
  );
}
