import { angka } from "@/lib/format";
import { StoreLogo } from "@/components/store-logo";
import type { LogoImage } from "@/lib/media";
import { socialUrl, type MenuEntry, type MenuId, type StoreContact } from "@bukalaris/db";
import { ChevronDownIcon, HouseIcon, LayoutGridIcon, MenuIcon, MessageCircleIcon, SearchIcon, ShoppingBagIcon, TagIcon, XIcon } from "lucide-react";
import Link from "next/link";
import { waLink, type ThemeView } from "../_lib";
// The themes' own rules, after globals.css: here, because the storefront and the seller's preview both draw this shell.
import "../_themes/minimalis.css";
import "../_themes/galeri.css";
import { HeaderSearch } from "./header-search";
import { MenuLink, SubmenuCloser } from "./submenu-closer";

export type ShellData = {
  storeName: string;
  base: string;
  view: ThemeView;
  /** The store's own words about itself, in the footer. */
  description: string;
  whatsapp: string | null;
  /** C55: what the store publishes about itself, in the footer; an empty field leaves nothing behind. */
  contact: StoreContact;
  menus: Record<MenuId, MenuEntry[]>;
  /** T-136: drawn in place of the name in the header, with the name as its text; the footer keeps the name. */
  logo: LogoImage | null;
};

const MENU_ID = "sf-menu";
const NAV_ITEM = "sf-nav-item inline-flex min-h-9 items-center rounded-full px-3 text-muted-foreground outline-none transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50";
const SUB_ITEM = "flex min-h-11 items-center rounded-md px-3 py-2 break-words outline-none transition-colors hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50";

/**
 * Whether the menu fits beside the name, a search field of 9rem and the cart at the width where the header becomes one line (67rem).
 * An estimate from the letters, so the server decides and the header's height is known without a script; a longer menu keeps a line of its own.
 * Minimalis has an icon in place of the field.
 */
function fitsOneLine(storeName: string, logo: LogoImage | null, menu: MenuEntry[], room: number) {
  const brand = logo && logo.width >= logo.height * 1.6 ? 224 : Math.min(224, storeName.length * 10 + (logo ? 48 : 0));
  return brand + menu.reduce((n, i) => n + i.label.length * 7.5 + 24 + (i.children.length > 0 ? 20 : 0), 0) <= room;
}

/** D-116: the seller's line above the header, in the store's accent. It leaves with the page, the header stays. */
export function Announcement({ text }: { text: string }) {
  if (!text) return null;
  return <p className="sf-announce bg-primary px-(--sf-gutter) py-2 text-center text-sm text-pretty wrap-anywhere text-primary-foreground" data-testid="announcement">{text}</p>;
}

/**
 * Header (store name, search, cart, navigation) of the storefront shell; shared by the `(shop)` layout and the seller theme preview (D-56).
 * It has three shapes, chosen by its own width (globals.css). Narrow: menu button (in the bottom bar where that shows, {@link ShellTabs}), name,
 * search icon and cart; the home page has the search field in a line of its own instead of the icon. The menu is a native popover drawer, which needs
 * no script. From 48rem: two lines with a search field. From 67rem: one line. Minimalis and Galeri lay the same parts out their own way (`_themes`).
 * `cartCount`: pieces in the buyer's cart; the preview has no buyer and passes none.
 */
export function ShellHeader({ storeName, base, view, menus: { header }, logo, cartCount = 0 }: ShellData & { cartCount?: number }) {
  const home = base || "/";
  // A name in the middle has the menu under it, and Galeri's row belongs to its wide search field.
  const oneLine = view.look.logo === "kiri" && view.template !== "galeri" && fitsOneLine(storeName, logo, header, view.template === "minimalis" ? 790 : 690);
  return (
  <header data-menu={header.length === 0 ? undefined : oneLine ? "inline" : "line"} className="sf-header sticky top-0 z-20 border-b bg-background/95 backdrop-blur supports-backdrop-filter:bg-background/80">
    <div className="sf-header-in">
    <div className="sf-header-bar sf-wrap @container flex items-center gap-2 py-2">
      {header.length > 0 && (
        <button type="button" popoverTarget={MENU_ID} className="sf-menu-button size-11 items-center justify-center rounded-full outline-none hover:bg-muted">
          <MenuIcon className="size-5" aria-hidden />
          <span className="sr-only">Buka menu</span>
        </button>
      )}
      <Link href={home} className="sf-brand inline-flex min-h-11 min-w-0 items-center truncate rounded-md py-1 text-lg font-semibold tracking-tight outline-none focus-visible:ring-3 focus-visible:ring-ring/50">
        {logo ? <StoreLogo logo={logo} storeName={storeName} testId="store-logo" priority /> : <span className="truncate">{storeName}</span>}
      </Link>
      <div className="sf-header-search flex flex-1 justify-end">
        <HeaderSearch base={base} />
      </div>
      <Link
        href={`${base}/cari?q=`}
        aria-label="Cari produk"
        className="sf-search-link inline-flex size-11 shrink-0 items-center justify-center rounded-full outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50"
      >
        <SearchIcon className="size-5" aria-hidden />
      </Link>
      <Link
        href={`${base}/keranjang`}
        aria-label={cartCount > 0 ? `Keranjang, ${angka(cartCount)} barang` : undefined}
        // The glyph, not its 44 px target, stands on the margin; with goods in the cart their number does.
        className={`sf-cart-link relative -ml-2 inline-flex size-11 shrink-0 items-center justify-center rounded-full outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 ${cartCount > 0 ? "-mr-1" : "-mr-3"}`}
      >
        <ShoppingBagIcon className="size-5" aria-hidden />
        <span className="sr-only">Keranjang</span>
        {cartCount > 0 && (
          <span aria-hidden data-testid="cart-count" className="absolute top-1 right-1 inline-flex h-[1.125rem] min-w-[1.125rem] items-center justify-center rounded-full bg-primary px-1 text-xs leading-none font-semibold tabular-nums text-primary-foreground ring-[1.5px] ring-background">
            {cartCount > 99 ? "99+" : cartCount}
          </span>
        )}
      </Link>
    </div>
    {header.length > 0 && (
      <nav id={MENU_ID} popover="auto" aria-label="Navigasi toko" className="sf-nav">
        <div className="sf-nav-title items-center justify-between pl-3">
          <span className="font-semibold">Menu</span>
          <button type="button" popoverTarget={MENU_ID} popoverTargetAction="hide" className="inline-flex size-11 items-center justify-center rounded-full outline-none hover:bg-muted">
            <XIcon className="size-5" aria-hidden />
            <span className="sr-only">Tutup menu</span>
          </button>
        </div>
        <div className="sf-nav-strip sf-wrap -mt-0.5 overflow-x-auto pb-1.5 [scrollbar-width:none]">
          <ul className="sf-nav-list flex gap-1 text-sm">
            {header.map((item, i) => (
              <li key={i} className="shrink-0">
                {item.children.length === 0 ? (
                  <MenuLink base={base} href={item.href} className={NAV_ITEM}>{item.label}</MenuLink>
                ) : (
                  // T-170: native, so it opens by click, touch and keyboard without a script. The panel is placed against the <nav>, outside the scrolling strip.
                  <details name="menu-toko" className="group">
                    <summary className={`${NAV_ITEM} cursor-pointer list-none gap-1 group-open:bg-muted group-open:text-foreground [&::-webkit-details-marker]:hidden`}>
                      {item.label}
                      <ChevronDownIcon className="size-4 transition-transform group-open:rotate-180" aria-hidden />
                    </summary>
                    <div className="sf-sub @container absolute inset-x-0 top-full max-h-[calc(100dvh-8rem)] overflow-y-auto border-y bg-background shadow-lg">
                      <ul className="sf-wrap grid gap-x-2 py-2 @lg:grid-cols-2 @3xl:grid-cols-4">
                        <li><MenuLink base={base} href={item.href} className={`${SUB_ITEM} font-medium`}>Lihat {item.label}</MenuLink></li>
                        {item.children.map((sub, j) => (
                          <li key={j}><MenuLink base={base} href={sub.href} className={SUB_ITEM}>{sub.label}</MenuLink></li>
                        ))}
                      </ul>
                    </div>
                  </details>
                )}
              </li>
            ))}
          </ul>
        </div>
        <SubmenuCloser />
      </nav>
    )}
    </div>
  </header>
  );
}

const TAB = "flex min-h-14 w-full flex-col items-center justify-center gap-1 text-xs text-muted-foreground -outline-offset-2! aria-[current]:font-semibold aria-[current]:text-foreground [&_svg]:size-5";

/**
 * T-216 (D-114): the bar at the bottom of a phone, with the places a buyer goes back to; the seller may leave it out (D-116). globals.css hides it on a wide page and on a page with a
 * bar of its own (`data-bottom-bar`: buy, checkout), where the header keeps the menu button. "Menu" opens the header's drawer.
 */
export function ShellTabs({ base, menus: { header }, categories, promo }: Pick<ShellData, "base" | "menus"> & { categories: boolean; promo: boolean }) {
  if (header.length === 0) return null;
  return (
    <nav aria-label="Pintasan toko" className="sf-tabs sticky bottom-0 z-20 border-t bg-background pb-[env(safe-area-inset-bottom)]">
      <ul className="flex">
        <li className="flex-1"><MenuLink base={base} href="" className={TAB}><HouseIcon aria-hidden />Beranda</MenuLink></li>
        <li className="flex-1"><MenuLink base={base} href="/cari" className={TAB}>{categories ? <><LayoutGridIcon aria-hidden />Kategori</> : <><SearchIcon aria-hidden />Cari</>}</MenuLink></li>
        {promo && <li className="flex-1"><MenuLink base={base} href="/promo" className={TAB}><TagIcon aria-hidden />Promo</MenuLink></li>}
        <li className="flex-1"><button type="button" popoverTarget={MENU_ID} aria-label="Buka menu" className={TAB}><MenuIcon aria-hidden />Menu</button></li>
      </ul>
    </nav>
  );
}

const CONTACT_LINK = "inline-flex min-h-11 items-center rounded-sm py-1 underline-offset-4 outline-none wrap-anywhere hover:text-foreground hover:underline focus-visible:ring-3 focus-visible:ring-ring/50 @3xl:min-h-7";

/** Footer of the storefront shell; shared like {@link ShellHeader}. */
export function ShellFooter({ storeName, base, description, whatsapp, contact, menus: { footer } }: ShellData) {
  const place = [contact.publicAddress, contact.publicCity].filter(Boolean).join(", ");
  const links = [
    contact.publicEmail && { href: `mailto:${contact.publicEmail}`, label: contact.publicEmail },
    contact.instagram && { href: socialUrl("instagram", contact.instagram), label: "Instagram", external: true },
    contact.tiktok && { href: socialUrl("tiktok", contact.tiktok), label: "TikTok", external: true },
  ].filter((l) => !!l);
  return (
  <footer className="border-t bg-muted/30">
    <div className="sf-wrap grid gap-4 py-8 text-sm text-muted-foreground">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="font-semibold text-foreground">{storeName}</p>
        {whatsapp && (
          <a
            href={waLink(whatsapp, storeName)}
            rel="noopener noreferrer"
            target="_blank"
            className="inline-flex min-h-11 items-center gap-2 rounded-sm font-medium underline-offset-4 outline-none hover:text-foreground hover:underline focus-visible:ring-3 focus-visible:ring-ring/50"
          >
            <MessageCircleIcon className="size-4" aria-hidden />
            Tanya via WhatsApp
          </a>
        )}
      </div>
      {description && <p className="max-w-prose text-pretty break-words">{description}</p>}
      {(place || links.length > 0) && (
        <address data-testid="store-contact" className="grid gap-1 not-italic">
          {place && <p className="max-w-prose text-pretty wrap-anywhere">{place}</p>}
          {links.length > 0 && (
            <ul className="flex flex-wrap gap-x-4 gap-y-0 @3xl:gap-y-1">
              {links.map((l) => (
                <li key={l.href} className="min-w-0"><a href={l.href} {...("external" in l && { target: "_blank", rel: "noopener noreferrer" })} className={CONTACT_LINK}>{l.label}</a></li>
              ))}
            </ul>
          )}
        </address>
      )}
      {footer.length > 0 && (
        <ul className="flex flex-wrap gap-x-4 gap-y-0 @3xl:gap-y-1">
          {footer.map((item, i) => (
            <li key={i}>
              <MenuLink base={base} href={item.href} className="inline-flex min-h-11 items-center rounded-sm py-1 underline-offset-4 outline-none hover:text-foreground hover:underline focus-visible:ring-3 focus-visible:ring-ring/50 @3xl:min-h-7">{item.label}</MenuLink>
            </li>
          ))}
        </ul>
      )}
      <p className="border-t border-border/60 pt-4 text-sm">Ditenagai Bukalaris</p>
    </div>
  </footer>
  );
}
