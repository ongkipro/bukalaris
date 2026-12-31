"use client";

import { PlainAsk } from "@/components/ask-button";
import { ConfirmDialog, type Ask } from "@/components/confirm-dialog";
import { NoScript } from "@/components/no-script";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLinkItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { CsrfField, useCsrfToken } from "@/lib/auth-csrf-form";
import { ChevronDownIcon, EllipsisIcon, LoaderCircleIcon } from "lucide-react";
import Link from "next/link";
import { Fragment, useId, useState, useTransition, type ReactNode } from "react";

type Common = { label: string; icon?: ReactNode; /** One quiet line on what follows, where the label cannot say it: "Pembeli dapat resi". */ note?: string | false | undefined; /** Why the row's state does not allow it now, in a few words. What the reader's role does not allow is left out of `items` instead. */ disabled?: string | false | undefined; separated?: boolean };
export type RowAction = Common & (
  | { href: string; /** Another site or a file. */ external?: boolean }
  | { /** Text put on the clipboard, such as a public link. */ copy: string }
  | { /** The page's own server action, already bound to the row; it gets `_csrf` and `fields`. */ action: (form: FormData) => Promise<unknown>; fields?: Record<string, string>; danger?: boolean; confirm?: { title: string; message?: string; label?: string; /** A sentence sent with the action under its own name. */ ask?: Ask } }
);

/** Open, change, copy, then what is hard to take back. */
const rank = (r: RowAction) => ("href" in r ? 0 : "copy" in r ? 2 : r.danger ? 3 : 1);

/** What else can be done with one row (D-88): the one most likely action is a button in the row, everything else is here. `status`: the row's
 * status badge becomes the button, so the status is changed where it is read (D-92). The menu sorts its items itself: open, change, copy, a line, dangerous.
 * The menu of a page header (`text`) is the only way to its actions, so without JavaScript its links and forms stand there instead. */
export function RowMenu({ label, items, status, text }: { status?: ReactNode; /** A word on the button instead of the three dots, for the header of a page. */ text?: string; /** Names the row for a screen reader: "Aksi lain untuk pesanan #12". */ label: string; items: readonly (RowAction | false | null | undefined)[] }) {
  const csrf = useCsrfToken();
  const id = useId();
  const [busy, start] = useTransition();
  const [asking, setAsking] = useState<number | null>(null);
  const [copied, setCopied] = useState("");
  const copy = async (text: string) => {
    setCopied(await navigator.clipboard.writeText(text).then(() => "Tersalin.", () => "Gagal menyalin."));
    setTimeout(() => setCopied(""), 2000);
  };
  const rows = items.filter((i): i is RowAction => !!i).sort((a, b) => rank(a) - rank(b));
  const asked = asking === null ? undefined : rows[asking];
  const question = asked && "action" in asked ? asked : undefined;
  const run = (row: RowAction | undefined, answer?: string) => {
    if (!row || !("action" in row)) return;
    const form = new FormData();
    if (row.confirm?.ask && answer) form.set(row.confirm.ask.name, answer);
    if (csrf) form.set("_csrf", csrf);
    for (const [k, v] of Object.entries(row.fields ?? {})) form.set(k, v);
    start(async () => {
      try {
        await row.action(form);
      } catch (err) {
        // The router is on its way already. Thrown further, a redirect mounts the whole page anew and drops what was typed in its forms.
        if (!(err instanceof Error && String((err as { digest?: unknown }).digest).startsWith("NEXT_REDIRECT;"))) throw err;
      }
    });
  };
  if (!rows.length) return null;
  // The note is the item's description, so its name stays the label alone.
  const named = (row: RowAction, i: number) => (row.note ? { "aria-label": row.label, "aria-describedby": `${id}${i}` } : {});
  const words = (row: RowAction, i: number) => {
    const label = "action" in row && row.confirm ? `${row.label}…` : row.label;
    return row.note ? <span className="grid max-w-60 whitespace-normal">{label}<span id={`${id}${i}`} className="text-xs text-muted-foreground">{row.note}</span></span> : label;
  };
  return (
    <>
      {rows.some((r) => "copy" in r) && <span aria-live="polite" className="text-xs text-muted-foreground">{copied}</span>}
      <DropdownMenu>
        {status ? (
          <DropdownMenuTrigger disabled={busy} aria-label={label} aria-busy={busy || undefined} className="group/status relative inline-flex min-h-6 max-w-full cursor-pointer items-center rounded-md text-left max-sm:min-h-11 [&_[data-slot=badge]]:max-w-full [&_[data-slot=badge]]:pr-6 [&_[data-slot=badge]]:text-left [&_[data-slot=badge]]:leading-tight">
            {status}
            {busy ? <LoaderCircleIcon aria-hidden className="absolute right-1.5 size-3.5 motion-safe:animate-spin" /> : <ChevronDownIcon aria-hidden className="absolute right-1.5 size-3.5 opacity-30 transition-opacity group-hover/status:opacity-100 group-focus-visible/status:opacity-100 group-data-popup-open/status:opacity-100" />}
          </DropdownMenuTrigger>
        ) : text ? (
          <DropdownMenuTrigger disabled={busy} render={<Button variant="outline" aria-label={label} aria-busy={busy || undefined} className="noscript:hidden" />}>
            {text}{busy ? <LoaderCircleIcon data-icon="inline-end" aria-hidden className="motion-safe:animate-spin" /> : <ChevronDownIcon data-icon="inline-end" aria-hidden className="opacity-60" />}
          </DropdownMenuTrigger>
        ) : (
          <DropdownMenuTrigger disabled={busy} render={<Button variant="ghost" size="icon" aria-label={label} aria-busy={busy || undefined} className="text-muted-foreground hover:text-foreground data-popup-open:bg-muted data-popup-open:text-foreground" />}>
            {busy ? <LoaderCircleIcon aria-hidden className="motion-safe:animate-spin" /> : <EllipsisIcon aria-hidden />}
          </DropdownMenuTrigger>
        )}
        <DropdownMenuContent align={status ? "start" : "end"}>
          {rows.map((row, i) => (
            <Fragment key={row.label}>
              {i > 0 && (row.separated || (rank(row) === 3 && rank(rows[i - 1]!) < 3)) && <DropdownMenuSeparator />}
              {row.disabled ? (
                <DropdownMenuItem disabled className="data-disabled:text-muted-foreground data-disabled:opacity-100">{row.icon}<span className="grid">{row.label}<span className="text-xs">{row.disabled}</span></span></DropdownMenuItem>
              ) : "href" in row ? (
                <DropdownMenuLinkItem render={row.external ? <a href={row.href} target="_blank" rel="noopener" /> : <Link href={row.href} />} {...named(row, i)}>{row.icon}{words(row, i)}</DropdownMenuLinkItem>
              ) : "copy" in row ? (
                <DropdownMenuItem onClick={() => copy(row.copy)} {...named(row, i)}>{row.icon}{words(row, i)}</DropdownMenuItem>
              ) : (
                <DropdownMenuItem variant={row.danger ? "destructive" : "default"} onClick={() => (row.confirm ? setAsking(i) : run(row))} {...named(row, i)}>{row.icon}{words(row, i)}</DropdownMenuItem>
              )}
            </Fragment>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
      {text && (
        <NoScript>
          <div className="flex flex-wrap items-start gap-x-4 gap-y-1">
            {rows.map((row) => {
              if (row.disabled || "copy" in row) return null;
              if ("href" in row) return <a key={row.label} href={row.href} className="inline-flex min-h-8 items-center text-sm font-medium underline underline-offset-4">{row.label}</a>;
              const fields = Object.entries(row.fields ?? {}).map(([name, value]) => <input key={name} type="hidden" name={name} value={value} />);
              return row.confirm ? (
                <PlainAsk key={row.label} action={row.action} label={row.label} title={row.confirm.title} message={row.confirm.message} ask={row.confirm.ask} danger={row.danger}>{fields}</PlainAsk>
              ) : (
                <form key={row.label} action={row.action as (form: FormData) => Promise<void>}>
                  <CsrfField />
                  {fields}
                  <Button type="submit" variant="outline">{row.label}</Button>
                </form>
              );
            })}
          </div>
        </NoScript>
      )}
      <ConfirmDialog
        open={asking !== null}
        onOpenChange={(open) => { if (!open) setAsking(null); }}
        title={question?.confirm?.title ?? ""}
        message={question?.confirm?.message}
        ask={question?.confirm?.ask}
        confirmLabel={question?.confirm?.label ?? question?.label ?? ""}
        danger={question?.danger ?? false}
        onConfirm={(answer) => run(question, answer)}
      />
    </>
  );
}
