"use client";

import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import type { HomePart, Look } from "@bukalaris/db";
import { ArrowDownIcon, ArrowUpIcon, RotateCcwIcon } from "lucide-react";
import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";

/** `empty`: why the part shows nothing yet, with the page or the part of this page where it is filled. */
export type PartRow = { name: HomePart; label: string; empty?: { text: string; href: string; go: string } | undefined };
const DEFAULTS = "theme:parts";
const boxes = (form: HTMLFormElement) => form.querySelectorAll<HTMLInputElement>("input[type=checkbox][name=look-parts]");
/** The two parts whose content is typed in this same form: their note goes as soon as it is there. */
const typed = (form: HTMLFormElement): HomePart[] => {
  const f = new FormData(form);
  const has = (...names: string[]) => names.some((n) => String(f.get(n) ?? "").trim() !== "");
  return [...(has("featured") ? (["pilihan"] as const) : []), ...(has("story-media", "story-title", "story-text") ? (["cerita"] as const) : [])];
};

/** The parts of the home page, in order. The form sends the ticked ones in the order they stand in, so without JavaScript it saves the order as it was. */
export function PartsList({ parts, shown, filled: saved, write }: { parts: PartRow[]; shown: HomePart[]; filled: HomePart[]; write: boolean }) {
  const initial = parts.map((p) => p.name);
  const saveKey = initial.join();
  const [order, setOrder] = useState(initial);
  const [filled, setFilled] = useState(saved);
  const [said, setSaid] = useState("");
  const marker = useRef<HTMLInputElement>(null);
  const pressed = useRef<HTMLButtonElement>(null);
  const uid = useId();

  /** The browser knows a changed tick, not a changed order: a hidden field tells the save bar. */
  const put = (next: HomePart[]) => {
    setOrder(next);
    if (marker.current) marker.current.value = next.join();
  };
  useEffect(() => {
    const form = marker.current?.form;
    if (!form) return;
    const look = () => setFilled(typed(form));
    const reset = (e: Event) => void setTimeout(() => {
      if (e.defaultPrevented) return;
      setOrder(saveKey.split(",") as HomePart[]);
      look();
    });
    const defaults = (e: Event) => {
      const own = (e as CustomEvent<HomePart[]>).detail;
      for (const box of boxes(form)) box.checked = (own as string[]).includes(box.value);
      put([...own, ...(saveKey.split(",") as HomePart[]).filter((p) => !own.includes(p))]);
    };
    form.addEventListener("input", look);
    form.addEventListener("reset", reset);
    form.addEventListener(DEFAULTS, defaults);
    return () => {
      form.removeEventListener("input", look);
      form.removeEventListener("reset", reset);
      form.removeEventListener(DEFAULTS, defaults);
    };
  }, [saveKey]);
  // A row that moved may have taken the focus off its button.
  useEffect(() => { pressed.current?.focus(); pressed.current = null; }, [order]);

  const move = (at: number, by: -1 | 1, button: HTMLButtonElement) => {
    const to = at + by;
    if (order[to] === undefined) return;
    const next = [...order];
    [next[at], next[to]] = [next[to]!, next[at]!];
    pressed.current = button;
    put(next);
    setSaid(`${parts.find((p) => p.name === order[at])!.label} sekarang urutan ${to + 1} dari ${order.length}.`);
    marker.current?.dispatchEvent(new Event("input", { bubbles: true }));
  };

  return (
    <div>
      <input ref={marker} type="text" hidden readOnly defaultValue={saveKey} />
      <ul className="-my-2 divide-y">
        {order.map((name, at) => {
          const { label, empty } = parts.find((p) => p.name === name)!;
          return (
            <li key={name} data-testid="home-part" className="group flex min-h-12 items-center gap-3 py-1.5">
              {name === "produk" ? <input type="hidden" name="look-parts" value="produk" /> : <Switch id={`${uid}${name}`} name="look-parts" value={name} defaultChecked={shown.includes(name)} />}
              <div className="grid min-w-0 flex-1 text-sm">
                {name === "produk" ? <span className="font-medium">{label} <span className="font-normal text-muted-foreground">selalu tampil</span></span> : <label htmlFor={`${uid}${name}`} className="flex min-h-6 cursor-pointer items-center font-medium group-has-[input[type=checkbox]:not(:checked)]:text-muted-foreground">{label}</label>}
                {empty && !filled.includes(name) && (
                  <span className="hidden text-xs text-muted-foreground group-has-checked:block">{empty.text} <Link href={empty.href} className="inline-flex min-h-6 items-center font-medium text-primary underline-offset-4 hover:underline">{empty.go}</Link></span>
                )}
              </div>
              {write && (
                <span className="flex shrink-0 noscript:hidden">
                  {([[-1, "Naikkan", ArrowUpIcon], [1, "Turunkan", ArrowDownIcon]] as const).map(([by, verb, Icon]) => (
                    // aria-disabled, not disabled: the button keeps the focus when its part reaches the end of the list.
                    <Button key={by} type="button" variant="ghost" size="icon" aria-label={`${verb} ${label}`} aria-disabled={order[at + by] === undefined || undefined} onClick={(e) => move(at, by, e.currentTarget)} className="text-muted-foreground aria-disabled:opacity-35 max-md:size-11">
                      <Icon aria-hidden />
                    </Button>
                  ))}
                </span>
              )}
            </li>
          );
        })}
      </ul>
      <p aria-live="polite" className="sr-only">{said}</p>
    </div>
  );
}

/** Puts the look of the form back to the theme's own, unsaved: the save bar still asks, and "Batalkan" takes it back. */
export function DefaultLook({ look }: { look: Look }) {
  const [said, setSaid] = useState("");
  return (
    <div className="noscript:hidden">
      <Button
        type="button"
        variant="ghost"
        onClick={(e) => {
          const form = e.currentTarget.form!;
          const { parts, ...choices } = look;
          for (const [name, value] of Object.entries(choices)) {
            const field = form.elements.namedItem(`look-${name}`);
            if (field instanceof RadioNodeList) field.value = String(value);
            else if (field instanceof HTMLInputElement) field.checked = value === true;
          }
          form.dispatchEvent(new CustomEvent(DEFAULTS, { detail: parts }));
          form.dispatchEvent(new Event("input", { bubbles: true }));
          setSaid("Tampilan kembali ke bawaan tema. Simpan untuk memakainya.");
        }}
      >
        <RotateCcwIcon data-icon="inline-start" aria-hidden />Kembali ke bawaan tema
      </Button>
      <p aria-live="polite" className="px-2.5 text-xs text-muted-foreground">{said}</p>
    </div>
  );
}
