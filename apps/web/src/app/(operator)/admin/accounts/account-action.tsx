import { KeepForm, type KeepFormState } from "@/components/keep-form";
import { PanelBody, PanelFooter } from "@/components/panel-form";
import { SidePanel } from "@/components/side-panel";
import type { ReactNode } from "react";
import { keepPanelClass } from "../cases/open-case-panel";

type Step = { name: string; title: string; note?: string; trigger: ReactNode; action: (prev: KeepFormState, form: FormData) => Promise<KeepFormState>; submit: ReactNode; children: ReactNode };

/** One step on an account: its button; what it does, its case and reason fields in a side panel (`?panel=<name>`). */
export const AccountStep = ({ name, title, note, trigger, action, submit, children }: Step) => (
  <SidePanel name={name} title={title} description={note} triggerVariant="outline" triggerSize="sm" trigger={trigger}>
    <KeepForm action={action} className={keepPanelClass}>
      <PanelBody>
        <div className="grid gap-4 sm:grid-cols-2">{children}</div>
      </PanelBody>
      <PanelFooter>{submit}</PanelFooter>
    </KeepForm>
  </SidePanel>
);

/** The same step as a named row of a list of steps. */
export const AccountAction = (step: Step) => (
  <li className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 py-3.5 first:pt-0 last:pb-0">
    <h3 className="min-w-0 flex-1 basis-60 text-sm font-medium">{step.title}</h3>
    <AccountStep {...step} />
  </li>
);
