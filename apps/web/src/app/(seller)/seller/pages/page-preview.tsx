"use client";

import { MarkdownLite } from "@/app/(storefront)/s/[store]/(shop)/_components/markdown-lite";
import { differs } from "@/components/form-guard";
import { StatusBadge } from "@/components/status-badge";
import type { Template } from "@bukalaris/db";
import { useEffect, useState } from "react";

/**
 * The page text as the store draws it at phone width, beside the fields from 64rem and below them before that.
 * Updates live as the seller types in `form`; renders `title` and `body` on SSR and without JavaScript.
 * `inert` makes it a picture; the frame around it is not inert, because it scrolls.
 */
export function PagePreview({
  form: formId,
  noun,
  title,
  body,
  template,
}: {
  form: string;
  noun: string;
  title: string;
  body: string;
  template: Template;
}) {
  const saved = `${title}\u0000${body}`;
  const [draft, setDraft] = useState<{ of: string; title: string; body: string; dirty: boolean } | null>(null);

  useEffect(() => {
    const form = document.getElementById(formId);
    if (!(form instanceof HTMLFormElement)) return;
    const sync = () => {
      const nextTitle = form.elements.namedItem("title");
      const nextBody = form.elements.namedItem("body");
      setDraft({
        of: saved,
        title: nextTitle instanceof HTMLInputElement || nextTitle instanceof HTMLTextAreaElement ? nextTitle.value : title,
        body: nextBody instanceof HTMLTextAreaElement || nextBody instanceof HTMLInputElement ? nextBody.value : body,
        dirty: differs(form),
      });
    };
    const onReset = (e: Event) => {
      setTimeout(() => {
        if (!e.defaultPrevented) setDraft(null);
      });
    };
    form.addEventListener("input", sync);
    form.addEventListener("reset", onReset);
    if (differs(form)) sync();
    return () => {
      form.removeEventListener("input", sync);
      form.removeEventListener("reset", onReset);
    };
  }, [formId, saved, title, body]);

  const current = draft?.of === saved ? draft : null;
  const shownTitle = current ? current.title : title;
  const shownBody = current ? current.body : body;
  const dirty = current?.dirty ?? false;
  const empty = !shownTitle.trim() && !shownBody.trim();

  return (
    <section id="pratinjau" aria-labelledby="pratinjau-halaman-judul" className="grid min-w-0 scroll-mt-20 gap-3 lg:sticky lg:top-20">
      <div className="flex flex-wrap items-center gap-2">
        <h2 id="pratinjau-halaman-judul" className="text-base font-semibold">Pratinjau</h2>
        {dirty && <StatusBadge label="Belum disimpan" tone="warning" />}
        <a href={`#${formId}`} className="ml-auto inline-flex min-h-11 items-center text-sm font-medium text-primary underline-offset-4 hover:underline lg:hidden">Kembali ke editor</a>
      </div>
      <div role="region" aria-label={`Pratinjau ${noun}`} tabIndex={0} className="storefront-tokens overflow-hidden rounded-2xl border bg-background text-foreground lg:max-h-[calc(100dvh-9rem)] lg:overflow-y-auto">
        <div inert data-testid="page-preview" data-template={template} className="grid gap-5 px-4 py-6 [overflow-wrap:anywhere]">
          {empty ? (
            <p className="text-sm text-muted-foreground">Isi {noun} tampil di sini.</p>
          ) : (
            <>
              {shownTitle.trim() && <p className="text-2xl font-semibold tracking-tight text-balance">{shownTitle}</p>}
              {shownBody.trim() && <MarkdownLite body={shownBody} />}
            </>
          )}
        </div>
      </div>
    </section>
  );
}
