import { Panel } from "@/components/console-section";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { publishStatusLabel } from "@/lib/status";
import type { ReactNode } from "react";
import { ImagePicker } from "../media/image-picker";
import { MarkdownField } from "./markdown-field";
import type { postChoices } from "./post-choices";

type Defaults = { title?: string; slug?: string; body?: string; category?: string | null; coverMediaId?: number | null };

/** `isNew`: the address may stay empty, and the title gives it one. A live page always keeps its own. */
export const SlugField = ({ value, note, isNew = false }: { value?: string | undefined; note?: string | undefined; isNew?: boolean }) => (
  <div className="grid content-start gap-2">
    <Label htmlFor="slug">Alamat link</Label>
    <Input id="slug" name="slug" maxLength={80} autoCapitalize="none" {...(isNew ? { placeholder: "Otomatis dari judul" } : { required: true, pattern: "[a-z0-9]+(-[a-z0-9]+)*", title: "Huruf kecil, angka, dan tanda hubung", placeholder: "tentang-kami" })} defaultValue={value} aria-describedby={note ? "slug-help" : undefined} />
    {note && <p id="slug-help" className="text-xs font-medium">{note}</p>}
  </div>
);

/** `isNew`: a new page asks for its address and may go live at once; the editor has the address under "Lainnya" and its own buttons (D-48). `children` end the panel. */
export function PageFields({ noun, post, d = {}, isNew, withStatus = false, bodyNote, disabled, children }: { noun: string; /** An article's own fields. */ post?: Awaited<ReturnType<typeof postChoices>> | undefined; d?: Defaults | undefined; isNew: boolean; withStatus?: boolean; bodyNote?: string | undefined; disabled: boolean; children?: ReactNode }) {
  return (
    <Panel>
      <fieldset disabled={disabled} className="grid min-w-0 gap-4">
        <div className={isNew ? "grid items-start gap-4 sm:grid-cols-2" : "contents"}>
          <div className="grid gap-2">
            <Label htmlFor="title">Judul {noun}</Label>
            <Input id="title" name="title" required maxLength={200} defaultValue={d.title} />
          </div>
          {isNew && <SlugField value={d.slug} isNew />}
        </div>
        {post && (
          <>
            <div className="grid gap-2 sm:max-w-xs">
              <Label htmlFor="category">Kategori (opsional)</Label>
              <Input id="category" name="category" maxLength={40} list="kategori-artikel" autoComplete="off" placeholder="Tips" defaultValue={d.category ?? ""} />
              <datalist id="kategori-artikel">{post.categories.map((c) => <option key={c} value={c} />)}</datalist>
            </div>
            <ImagePicker id="cover" name="coverMediaId" label="Gambar sampul (opsional)" value={String(d.coverMediaId ?? "")} images={post.images} upload={post.upload} />
          </>
        )}
        <MarkdownField name="body" defaultValue={d.body} note={bodyNote} />
        {withStatus && (
          <div className="grid gap-2 sm:max-w-xs">
            <Label htmlFor="status">Status</Label>
            <NativeSelect id="status" name="status" defaultValue="draft">
              <option value="draft">{publishStatusLabel.draft}</option>
              <option value="published">{publishStatusLabel.published}</option>
            </NativeSelect>
          </div>
        )}
        {children}
      </fieldset>
    </Panel>
  );
}
