import { homeGrid, storeShell } from "@/app/(storefront)/s/[store]/(shop)/_lib";
import { homeData } from "@/app/(storefront)/s/[store]/(shop)/_themes/parts";
import { ConsoleSection, SettingRow } from "@/components/console-section";
import { FileField } from "@/components/file-field";
import { KeepForm } from "@/components/keep-form";
import { Notice } from "@/components/notice";
import { PageHeader } from "@/components/page-header";
import { SaveBar } from "@/components/save-bar";
import { StatusBadge } from "@/components/status-badge";
import { buttonVariants } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { sellerScope } from "@/lib/context";
import { LOGO_CLASS, logoImage } from "@/lib/media";
import { pickerImage } from "@/lib/media-thumb";
import { publishStatusLabel, templateLabel, themeLabel } from "@/lib/status";
import { can, getStoreSettings, listCollections, listStoreImages, templatesOf, THEMES, themeOf, type HomePart, type Look } from "@bukalaris/db";
import { cn } from "cn";
import { EyeIcon } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { AccentChoice, CHOICE_PILL } from "../../accent-choice";
import { ImagePicker } from "../../media/image-picker";
import { previewThemeAction, saveThemeAction } from "../actions";
import { StorePreview } from "../store-preview";
import { LivePreview } from "./live-preview";
import { DefaultLook, PartsList, type PartRow } from "./parts-list";

export const metadata = { title: "Atur tema — Bukalaris" };

const FORM = "form-tema";
const PART: Record<HomePart, string> = { banner: "Banner promo", voucher: "Voucher", flash: "Flash sale", koleksi: "Semua koleksi", pilihan: "Koleksi pilihan", cerita: "Cerita toko", ulasan: "Ulasan pembeli", produk: "Semua produk" };

const BOX = "border-2 border-current text-muted-foreground";
const bars = (n: number) => <span className="flex h-4 gap-0.5 text-muted-foreground">{Array.from({ length: n }, (_, i) => <span key={i} className={cn("rounded-[1px] bg-current", n < 3 ? "w-2" : "w-1")} />)}</span>;
const ground = (value: string) => (
  <span className="storefront-tokens sf contents" data-ground={value}>
    <span className="flex size-6 items-end overflow-hidden rounded-full border border-input bg-background ring-1 ring-inset ring-black/10">
      <span className="h-2.5 w-full bg-muted" />
    </span>
  </span>
);
/** The choices by picture and by name. A theme offers some of them, in its own order. */
type Drawn = { legend: string; of: Record<string, readonly [label: string, drawing: ReactNode]> };
const CHOICES = {
  heading: { legend: "Huruf judul", of: { sans: ["Biasa", <span key="sans" className="text-base leading-none">Aa</span>], serif: ["Berkait", <span key="serif" className="font-serif text-base leading-none">Aa</span>] } },
  corner: { legend: "Sudut", of: { siku: ["Siku", <span key="siku" className={cn(BOX, "size-4")} />], halus: ["Halus", <span key="halus" className={cn(BOX, "size-4 rounded-[4px]")} />], bulat: ["Bulat", <span key="bulat" className={cn(BOX, "size-4 rounded-[7px]")} />] } },
  ground: { legend: "Warna latar", of: { putih: ["Putih", ground("putih")], hangat: ["Hangat", ground("hangat")], abu: ["Abu", ground("abu")] } },
  photo: { legend: "Bentuk foto", of: { kotak: ["Kotak", <span key="kotak" className={cn(BOX, "size-4")} />], tegak: ["Tegak", <span key="tegak" className={cn(BOX, "h-5 w-4")} />], asli: ["Sesuai foto", <span key="asli" className="flex items-start gap-0.5"><span className={cn(BOX, "h-5 w-3")} /><span className={cn(BOX, "h-3.5 w-3")} /></span>] } },
  wide: { legend: "Kolom di komputer", of: { "3": ["3", bars(3)], "4": ["4", bars(4)], "5": ["5", bars(5)] } },
  phone: { legend: "Kolom di HP", of: { "1": ["1", bars(1)], "2": ["2", bars(2)] } },
  logo: { legend: "Letak logo", of: { kiri: ["Kiri", <span key="kiri" className={cn(BOX, "flex h-4 w-7 items-center px-0.5")}><span className="h-1.5 w-2 bg-current" /></span>], tengah: ["Tengah", <span key="tengah" className={cn(BOX, "flex h-4 w-7 items-center justify-center")}><span className="h-1.5 w-2 bg-current" /></span>] } },
} satisfies Partial<Record<keyof Look, Drawn>>;
const LAYOUT: Drawn = { legend: "Tata letak toko", of: { responsive: [`${themeLabel.responsive}, lebar di komputer`, <span key="r" className={cn(BOX, "h-4 w-6 rounded-[2px]")} />], mobile: [`${themeLabel.mobile}, satu kolom di semua layar`, <span key="m" className={cn(BOX, "h-4 w-2.5 rounded-[2px]")} />] } };

const Choice = ({ name, value, drawn: { legend, of }, options, quiet = false }: { name: string; value: string; drawn: Drawn; options: readonly string[]; /** The section's title says it already. */ quiet?: boolean }) => (
  <fieldset className="min-w-0">
    <legend className={quiet ? "sr-only" : "mb-2 text-sm font-medium"}>{legend}</legend>
    <div className="flex flex-wrap gap-2">
      {options.map((o) => (
        <label key={o} className={CHOICE_PILL}>
          <input type="radio" name={name} value={o} defaultChecked={o === value} className="sr-only" />
          <span aria-hidden className="grid min-w-5 place-items-center">{of[o]![1]}</span>
          {of[o]![0]}
        </label>
      ))}
    </div>
  </fieldset>
);

/** How one theme looks, and the content every theme shows (D-116). Beside the form stands the store's home as the unsaved fields would make it. */
export default async function ThemeSettingsPage({ searchParams }: PageProps<"/seller/theme/atur">) {
  const { tema, saved } = await searchParams;
  const scope = await sellerScope();
  const s = await getStoreSettings(scope);
  const template = templatesOf(s.customTemplate).find((t) => t === tema) ?? s.template;
  const used = template === s.template;
  const owner = can(scope, "settings.manage");
  const view = { template, ...themeOf(template, s.themeConfig) };
  const { look, content } = view;
  const { offers, parts } = THEMES[template];

  const [shell, page, collections, images] = await Promise.all([storeShell(s.slug), homeGrid(s.slug, undefined), listCollections(scope), listStoreImages(scope)]);
  // Every part this theme has, as if shown: what comes back empty would leave its place empty.
  const all = await homeData(shell.scope, page, { ...view, look: { ...look, parts: [...parts] } }, shell.collections);
  const promoOff = !shell.promo && { text: "Halaman promo belum aktif.", href: "/seller/promotions/hub", go: "Aktifkan" };
  const empty: Partial<Record<HomePart, PartRow["empty"] | false>> = {
    banner: all.banner === null && (promoOff || { text: "Belum ada gambar banner.", href: "/seller/promotions/hub", go: "Pilih gambar" }),
    voucher: all.vouchers.length === 0 && (promoOff || { text: "Belum ada voucher yang tampil.", href: "/seller/promotions", go: "Buka Voucher" }),
    flash: all.flashes.length === 0 && (promoOff || { text: "Tidak ada flash sale yang berjalan.", href: "/seller/promotions/flash-sales", go: "Buka Flash sale" }),
    koleksi: shell.collections.length === 0 && { text: "Belum ada koleksi yang terbit.", href: "/seller/collections", go: "Buka Koleksi" },
    pilihan: { text: "Koleksinya belum dipilih.", href: "#isi", go: "Pilih koleksi" },
    cerita: { text: "Ceritanya belum diisi.", href: "#isi", go: "Isi cerita" },
    ulasan: all.reviews.length === 0 && { text: "Belum ada ulasan yang tampil.", href: "/seller/customers/reviews", go: "Buka Ulasan" },
  };
  const { story } = content;
  const filled: HomePart[] = [...(content.featured ? (["pilihan"] as const) : []), ...(story.mediaId || story.title || story.text ? (["cerita"] as const) : [])];
  const rows = [...look.parts, ...parts.filter((p) => !look.parts.includes(p))].map((name) => ({ name, label: PART[name], empty: empty[name] || undefined }));

  /** The offered ones of these choices. */
  const choices = (...names: (keyof typeof CHOICES)[]) => names.map((n) => offers[n] && <Choice key={n} name={`look-${n}`} value={look[n]} drawn={CHOICES[n]} options={offers[n]} />);
  const toggle = (name: "rating" | "bar", title: string) => offers[name] && <div><SettingRow title={title} htmlFor={`look-${name}`}><Switch id={`look-${name}`} name={`look-${name}`} defaultChecked={look[name]} /></SettingRow></div>;
  // Keyed on what is saved: a field keeps the seller's last choice otherwise.
  const state = JSON.stringify([view, s.theme, s.accent, s.logo?.version, s.template]);
  return (
    <section className="grid max-w-[90rem] gap-6">
      <PageHeader
        title={`Atur tema ${templateLabel[template]}`}
        badge={used ? <StatusBadge label="Dipakai" tone="success" /> : <StatusBadge label="Belum dipakai" tone="secondary" />}
        description={!owner ? "Hanya pemilik toko yang bisa mengubah tema." : used ? undefined : `Pembeli masih melihat tema ${templateLabel[s.template]}.`}
        back={{ href: "/seller/theme", label: "Pilih tema" }}
        action={owner && <a href="#pratinjau" className={buttonVariants({ variant: "outline", className: "min-[72rem]:hidden max-sm:min-h-11" })}>Lihat pratinjau</a>}
      />
      <Notice saved={saved} savedText={saved === "pakai" && used ? `Toko sekarang memakai tema ${templateLabel[template]}.` : undefined} />
      <div className={cn("grid items-start gap-6", owner && "min-[72rem]:grid-cols-[minmax(0,25rem)_minmax(0,1fr)] min-[85rem]:grid-cols-[minmax(0,27rem)_minmax(0,1fr)]", !owner && "max-w-3xl")}>
        <KeepForm key={state} id={FORM} action={saveThemeAction} aria-label="Pengaturan tema" className="flex min-w-0 flex-col gap-6">
          <input type="hidden" name="template" value={template} />
          <fieldset disabled={!owner} aria-label="Pengaturan tema" className="flex min-w-0 flex-col gap-6">
            <ConsoleSection id="beranda" title="Beranda" className="scroll-mt-20">
              <PartsList parts={rows} shown={look.parts} filled={filled} write={owner} />
            </ConsoleSection>
            <ConsoleSection id="gaya" title="Gaya">{choices("heading", "corner", "ground")}</ConsoleSection>
            <ConsoleSection id="kartu" title="Kartu produk">
              {choices("photo", "wide", "phone")}
              {toggle("rating", "Rating bintang")}
            </ConsoleSection>
            <ConsoleSection id="kepala" title="Kepala dan bar">
              {choices("logo")}
              {toggle("bar", "Menu di bawah layar HP")}
            </ConsoleSection>
            {owner && <DefaultLook look={THEMES[template].look} />}
            <ConsoleSection id="accent" title="Warna">
              <div role="group" aria-label="Warna aksen toko"><AccentChoice value={s.accent} of="store" /></div>
            </ConsoleSection>
            <ConsoleSection id="logo" title="Logo" data-testid="settings-logo">
              {s.logo ? (
                <div className="storefront-tokens flex min-h-16 items-center">
                  {/* eslint-disable-next-line @next/next/no-img-element -- widths are rendered at upload (D-54); the optimizer is off */}
                  <img {...logoImage("/seller/settings", s.logo)} alt={`Logo ${s.name}`} className={LOGO_CLASS} data-testid="settings-logo-image" />
                </div>
              ) : (
                <p className="text-sm text-muted-foreground">Belum ada logo, jadi nama toko yang tampil.</p>
              )}
              {owner && <FileField name="logo" label={s.logo ? "Ganti logo" : "Logo baru"} button="Pilih gambar" hint="PNG, JPG, atau WebP, maksimal 5 MB. Tampil setelah disimpan." />}
              {owner && s.logo && <label className="flex min-h-11 items-center gap-2 text-sm sm:min-h-6"><Checkbox name="removeLogo" />Hapus logo</label>}
            </ConsoleSection>
            <ConsoleSection id="layout" title="Tata letak"><Choice name="theme" value={s.theme} drawn={LAYOUT} options={["responsive", "mobile"]} quiet /></ConsoleSection>
            <ConsoleSection id="isi" title="Isi toko" description="Sama di semua tema.">
              <div className="grid gap-2">
                <Label htmlFor="announcement">Pengumuman di atas toko</Label>
                <Input id="announcement" name="announcement" defaultValue={content.announcement} maxLength={100} />
              </div>
              <div className="grid gap-2">
                <Label htmlFor="featured">Koleksi pilihan</Label>
                <NativeSelect id="featured" name="featured" defaultValue={content.featured ?? ""}>
                  <option value="">Tidak ada</option>
                  {collections.map((c) => <option key={c.id} value={c.id}>{c.title}{c.status !== "published" ? ` (${publishStatusLabel[c.status].toLowerCase()})` : c.products === 0 ? " (belum ada produk)" : ""}</option>)}
                </NativeSelect>
                {collections.length === 0 && <Link href="/seller/collections/new" className="inline-flex min-h-6 w-fit items-center text-sm font-medium text-primary underline-offset-4 hover:underline">Buat koleksi</Link>}
              </div>
              <div className="grid gap-2">
                <Label htmlFor="story-title">Judul cerita</Label>
                <Input id="story-title" name="story-title" defaultValue={story.title} maxLength={80} />
              </div>
              <div className="grid gap-2">
                <Label htmlFor="story-text">Cerita toko</Label>
                <Textarea id="story-text" name="story-text" defaultValue={story.text} maxLength={600} rows={4} />
              </div>
              <ImagePicker id="story-media" name="story-media" label="Gambar cerita" value={String(story.mediaId ?? "")} images={images.map((m) => pickerImage({ ...m, productTitle: null }))} upload={owner} />
            </ConsoleSection>
          </fieldset>
          {owner && <SaveBar after={<a href="#pratinjau" className={buttonVariants({ variant: "outline", className: "min-[72rem]:hidden max-sm:min-h-11" })}><EyeIcon data-icon="inline-start" aria-hidden />Pratinjau</a>}>{used ? "Simpan" : <span>Simpan dan pakai<span className="max-sm:sr-only"> tema ini</span></span>}</SaveBar>}
        </KeepForm>
        {owner && (
          <LivePreview form={FORM} saved={state} render={previewThemeAction}>
            <StorePreview slug={s.slug} theme={s.theme} accent={s.accent} view={view} />
          </LivePreview>
        )}
      </div>
    </section>
  );
}
