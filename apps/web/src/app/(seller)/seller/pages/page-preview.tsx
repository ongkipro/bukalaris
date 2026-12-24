import { MarkdownLite } from "@/app/(storefront)/s/[store]/(shop)/_components/markdown-lite";
import type { Template } from "@bukalaris/db";

/** The saved text as the store draws it at phone width, beside the fields from 64rem and below them before that. `inert` makes it a picture; the frame
 * around it is not inert, because it scrolls. */
export const PagePreview = ({ title, body, template }: { title: string; body: string; template: Template }) => (
  <div role="region" aria-label="Pratinjau halaman" tabIndex={0} className="storefront-tokens overflow-hidden rounded-2xl border bg-background text-foreground lg:sticky lg:top-20 lg:max-h-[calc(100dvh-6rem)] lg:overflow-y-auto">
    <div inert data-testid="page-preview" data-template={template} className="grid gap-5 px-4 py-6 [overflow-wrap:anywhere]">
      <p className="text-2xl font-semibold tracking-tight text-balance">{title}</p>
      <MarkdownLite body={body} />
    </div>
  </div>
);
