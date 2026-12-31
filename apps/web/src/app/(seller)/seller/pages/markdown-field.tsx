"use client";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from "@/components/ui/popover";
import { Textarea } from "@/components/ui/textarea";
import { BoldIcon, HeadingIcon, LinkIcon, ListIcon } from "lucide-react";
import { useRef, useState } from "react";

/** The text of a page. The buttons write the marks into the text itself, so it stays one field; without JavaScript a line explains the marks. */
export function MarkdownField({ name, defaultValue, note }: { name: string; defaultValue?: string | undefined; note?: string | undefined }) {
  const area = useRef<HTMLTextAreaElement>(null);
  const [linking, setLinking] = useState(false);
  const [address, setAddress] = useState("");

  /** Replaces the selection from `from` to `to`; `select` is what stays selected, counted in the new text. */
  const write = (from: number, to: number, text: string, select: [number, number]) => {
    const el = area.current!;
    el.focus();
    el.setSelectionRange(from, to);
    // The only way that keeps the browser's own undo; it also sends the input event the save bar listens to.
    if (!document.execCommand("insertText", false, text)) {
      el.setRangeText(text, from, to);
      el.dispatchEvent(new Event("input", { bubbles: true }));
    }
    el.setSelectionRange(from + select[0], from + select[1]);
  };
  /** Puts a mark before every chosen line, or takes it away when all have it. */
  const lines = (mark: string) => {
    const { value, selectionStart, selectionEnd } = area.current!;
    const from = value.slice(0, selectionStart).lastIndexOf("\n") + 1;
    const next = value.indexOf("\n", selectionEnd);
    const to = next < 0 ? value.length : next;
    const chosen = value.slice(from, to).split("\n");
    const marked = chosen.every((l) => l.startsWith(mark));
    const text = chosen.map((l) => (marked ? l.slice(mark.length) : l.startsWith(mark) ? l : mark + l)).join("\n");
    write(from, to, text, chosen.length > 1 ? [0, text.length] : [text.length, text.length]);
  };
  const bold = () => {
    const { value, selectionStart: a, selectionEnd: b } = area.current!;
    const raw = value.slice(a, b);
    const text = raw.trim() || "teks tebal";
    const before = raw.trim() ? raw.length - raw.trimStart().length : 0;
    write(a + before, a + before + (raw.trim() ? text.length : 0), `**${text}**`, [2, 2 + text.length]);
  };
  const link = () => {
    const typed = address.trim();
    if (!typed) return;
    const to = (/^(https?:\/\/|mailto:|\/(?!\/))/i.test(typed) ? typed : typed.includes("@") ? `mailto:${typed}` : `https://${typed}`).replace(/\s/g, "%20").replace(/\)/g, "%29");
    const { value, selectionStart: a, selectionEnd: b } = area.current!;
    const text = value.slice(a, b).replace(/[[\]\n]/g, " ").trim() || typed;
    setLinking(false);
    setAddress("");
    // After the popover has given the focus back.
    setTimeout(() => write(a, b, `[${text}](${to})`, [1, 1 + text.length]));
  };

  return (
    <div className="grid gap-2">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <Label htmlFor={name}>Isi</Label>
        <div role="group" aria-label="Format teks" className="-my-1 flex noscript:hidden">
          <Button variant="ghost" size="icon" title="Judul bagian" aria-label="Judul bagian" onClick={() => lines("# ")} className="max-md:size-11"><HeadingIcon aria-hidden /></Button>
          <Button variant="ghost" size="icon" title="Tebal" aria-label="Tebal" onClick={bold} className="max-md:size-11"><BoldIcon aria-hidden /></Button>
          <Button variant="ghost" size="icon" title="Daftar" aria-label="Daftar" onClick={() => lines("- ")} className="max-md:size-11"><ListIcon aria-hidden /></Button>
          <Popover open={linking} onOpenChange={setLinking}>
            <PopoverTrigger render={<Button variant="ghost" size="icon" title="Tautan" aria-label="Tautan" className="max-md:size-11" />}><LinkIcon aria-hidden /></PopoverTrigger>
            <PopoverContent align="end" className="grid w-80 max-w-[calc(100vw-2rem)] gap-3 p-4">
              <PopoverTitle>Tautan</PopoverTitle>
              <div className="flex gap-2">
                <Input
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); link(); } }}
                  aria-label="Alamat tujuan"
                  placeholder="contoh.com atau /cara-pesan"
                  inputMode="url"
                  autoComplete="off"
                />
                <Button onClick={link}>Pasang</Button>
              </div>
            </PopoverContent>
          </Popover>
        </div>
      </div>
      <Textarea ref={area} id={name} name={name} rows={16} maxLength={50000} defaultValue={defaultValue} aria-describedby={`${name}-help`} className="min-h-56 text-sm leading-relaxed" />
      <p id={`${name}-help`} className="text-xs text-muted-foreground">
        <span className="hidden noscript:inline">Format: <code># Judul</code>, <code>- daftar</code>, <code>**tebal**</code>, <code>[tautan](https://…)</code> </span>
        {note && <span className="font-medium text-foreground">{note}</span>}
      </p>
    </div>
  );
}
