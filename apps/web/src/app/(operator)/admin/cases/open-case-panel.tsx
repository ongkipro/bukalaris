import { KeepForm } from "@/components/keep-form";
import { PanelBody, PanelFooter, panelFormClass } from "@/components/panel-form";
import { SidePanel } from "@/components/side-panel";
import { SubmitButton } from "@/components/submit-button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { openCaseAction } from "./actions";

/** A `KeepForm` that fills a side panel: its refusal stands in line with the fields. */
export const keepPanelClass = `${panelFormClass} [&>[role=alert]]:mx-5 [&>[role=alert]]:mt-5`;

/** Opens a case about one store or account from its own page (`?panel=kasus`); `back` is that page. */
export const OpenCasePanel = ({ label, subjectKind, subjectId, back, kind }: { label: string; subjectKind: "store" | "user" | "affiliate"; subjectId: string; back: string; kind?: "risk" | "verification" }) => (
  <SidePanel name="kasus" title={label} triggerVariant="outline" triggerSize="sm" trigger="Buka kasus">
    <KeepForm action={openCaseAction} className={keepPanelClass} aria-label={label}>
      <PanelBody>
        <input type="hidden" name="subjectKind" value={subjectKind} />
        <input type="hidden" name="subjectId" value={subjectId} />
        <input type="hidden" name="back" value={back} />
        {kind && <input type="hidden" name="kind" value={kind} />}
        <div className="grid gap-1.5"><Label htmlFor="case-title">Judul kasus</Label><Input id="case-title" name="title" required minLength={3} maxLength={200} /></div>
        <div className="grid gap-1.5"><Label htmlFor="case-reason">Alasan</Label><Input id="case-reason" name="reason" required minLength={5} maxLength={500} /></div>
      </PanelBody>
      <PanelFooter><SubmitButton pendingText="Membuka…">Buka kasus</SubmitButton></PanelFooter>
    </KeepForm>
  </SidePanel>
);
