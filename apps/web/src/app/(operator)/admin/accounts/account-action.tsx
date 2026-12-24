import { PanelBody, PanelFooter, panelFormClass } from "@/components/panel-form";
import { SidePanel } from "@/components/side-panel";
import { CsrfField } from "@/lib/auth-csrf-form";
import type { ReactNode } from "react";

type Step = { name: string; title: string; note?: string; trigger: string; action: (form: FormData) => Promise<void>; submit: ReactNode; children: ReactNode };

/** One step on an account: its button; what it does, its case and reason fields in a side panel (`?panel=<name>`). */
export const AccountStep = ({ name, title, note, trigger, action, submit, children }: Step) => (
  <SidePanel name={name} title={title} description={note} triggerVariant="outline" triggerSize="sm" trigger={trigger}>
    <form action={action} className={panelFormClass}>
      <PanelBody>
        <CsrfField />
        <div className="grid gap-4 sm:grid-cols-2">{children}</div>
      </PanelBody>
      <PanelFooter>{submit}</PanelFooter>
    </form>
  </SidePanel>
);

/** The same step as a named row of a list of steps. */
export const AccountAction = (step: Step) => (
  <li className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 py-3.5 first:pt-0 last:pb-0">
    <h3 className="min-w-0 flex-1 basis-60 text-sm font-medium">{step.title}</h3>
    <AccountStep {...step} />
  </li>
);
