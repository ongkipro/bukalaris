#!/usr/bin/env node
// D-55: WCAG 2.x contrast of the admin token pairs in apps/web/src/app/globals.css, for Seller Admin and the Owner console.
// D-57: the public Bukalaris pages (`.brand-ui`) share the Seller Admin block, so its ratios hold for them too.
// D-65: the buyer surfaces (storefront, checkout, order status: `:root, .storefront-tokens`), on white, the checkout canvas and --muted.
// T-136 (D-69): each store accent (`[data-store-accent="…"]`) over the buyer tokens.
// Text pairs need 4.5:1, control boundaries, focus and location markers 3:1. Exit 1 when a pair fails.
// Usage: node scripts/token-contrast.mjs
import { readFileSync } from "node:fs";

const css = readFileSync(new URL("../apps/web/src/app/globals.css", import.meta.url), "utf8");
const block = (selector) => {
  const start = css.indexOf(`${selector} {`);
  if (start < 0) throw new Error(`no block ${selector}`);
  const body = css.slice(start, css.indexOf("}", start));
  return Object.fromEntries([...body.matchAll(/--([a-z-]+):\s*(#[0-9a-f]{6})/gi)].map((m) => [m[1], m[2]]));
};
const seller = block(":root:has(.admin-ui)");
if (!css.includes(":root:has(.brand-ui),\n:root:has(.admin-ui) {")) throw new Error("D-57: the .brand-ui scope no longer shares the D-55 block");
const platform = { ...seller, ...block(':root:has(.admin-ui[data-tone="platform"])') };

const lum = (hex) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const ratio = (a, b) => {
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

// [foreground, background, minimum, what]
const PAIRS = [
  ["foreground", "background", 4.5, "text on surface"],
  ["foreground", "canvas", 4.5, "text on canvas"],
  ["muted-foreground", "background", 4.5, "muted text on surface"],
  ["muted-foreground", "canvas", 4.5, "muted text on canvas"],
  ["primary-foreground", "primary", 4.5, "primary action label"],
  ["primary", "background", 4.5, "primary as text/link on surface"],
  ["primary", "canvas", 4.5, "brand wordmark on canvas (D-57 public pages)"],
  ["nav-current-foreground", "nav-current", 4.5, "current location label"],
  ["nav-marker", "nav-current", 3, "current location marker"],
  ["input", "background", 3, "control boundary on surface"],
  ["input", "canvas", 3, "control boundary on canvas"],
  ["ring", "background", 3, "focus indicator on surface"],
  ["ring", "canvas", 3, "focus indicator on canvas"],
  ["destructive", "background", 4.5, "error text on surface"],
  ["destructive", "danger-soft", 4.5, "error text on its tint"],
  ["success", "success-soft", 4.5, "success text on its tint"],
  ["warning", "warning-soft", 4.5, "warning text on its tint"],
  ["muted-foreground", "warning-soft", 4.5, "muted text in a warning tile"],
  ["primary-foreground", "primary-hover", 4.5, "primary action label on hover (D-75)"],
  ["accent-foreground", "accent", 4.5, "text on accent"],
  ["muted-foreground", "muted", 4.5, "muted text on --muted"],
  ["secondary-foreground", "secondary", 4.5, "neutral status label"],
  ["transit", "transit-soft", 4.5, "on-its-way status label (D-92)"],
  ["foreground", "muted", 4.5, "current tab beside --muted"],
  ["success", "background", 4.5, "a figure that went up, on a panel (D-92)"],
  ["primary", "accent", 4.5, "icon and link on the accent tint (D-92)"],
  ["muted-foreground", "accent", 4.5, "muted text in a pointed, focused or ticked row"],
  ...["unpaid", "confirm", "hold", "new", "process", "ship", "done", "stop", "return"].map((s) => [`hue-${s}-ink`, `hue-${s}-soft`, 4.5, "order status label on its tint"]),
  ["shell-foreground", "shell", 4.5, "top bar text (focus uses it too)"],
  ["shell-muted", "shell", 4.5, "top bar secondary text"],
];

// A colour drawn at `alpha` over `bg`, as the browser composites a Tailwind `/NN` opacity (the checkout canvas is `bg-muted/40`).
const over = (fg, alpha, bg) =>
  "#" + [1, 3, 5].map((i) => Math.round(parseInt(fg.slice(i, i + 2), 16) * alpha + parseInt(bg.slice(i, i + 2), 16) * (1 - alpha)).toString(16).padStart(2, "0")).join("");
const buyer = block(".storefront-tokens");
buyer.canvas = over(buyer.muted, 0.4, buyer.background);
buyer["danger-tint"] = over(buyer.destructive, 0.1, buyer.background);
const BUYER_PAIRS = [
  ["foreground", "background", 4.5, "text on surface"],
  ["muted-foreground", "background", 4.5, "muted text on surface"],
  ["muted-foreground", "canvas", 4.5, "muted text on the checkout canvas (muted/40)"],
  ["muted-foreground", "muted", 4.5, "muted text on --muted"],
  ["primary-foreground", "primary", 4.5, "primary action label"],
  ["input", "background", 3, "control boundary on surface"],
  ["input", "canvas", 3, "control boundary on the checkout canvas"],
  ["input", "muted", 3, "control boundary on --muted"],
  ["ring", "background", 3, "focus outline on surface"],
  ["ring", "canvas", 3, "focus outline on the checkout canvas"],
  ["destructive", "background", 4.5, "error text on surface"],
  ["destructive", "danger-tint", 4.5, "error text on its 10 % tint (bg-destructive/10)"],
  ["star", "background", 3, "rating star on surface"],
];

// The action label on the action and on its hover colour, the radio and checkbox fill (`accent-color`) and the focus outline.
const ACCENT_PAIRS = [
  ["primary-foreground", "primary", 4.5, "action label"],
  ["primary-foreground", "primary-hover", 4.5, "action label on hover"],
  ["primary", "background", 3, "radio and checkbox fill on surface"],
  ["ring", "background", 3, "focus outline on surface"],
  ["ring", "muted", 3, "focus outline on --muted"],
];
// Every accent block in the stylesheet (`ink` has none: it is the buyer block itself), so a new accent is measured as soon as it exists.
const ACCENTS = [...css.matchAll(/\[data-store-accent="([a-z]+)"\] \{/g)].map((m) => m[1]);
if (ACCENTS.length === 0) throw new Error("no store accent block in globals.css");
const accentSets = ACCENTS.map((a) => [`Store accent ${a} (T-136, D-69)`, { ...buyer, ...block(`[data-store-accent="${a}"]`) }, ACCENT_PAIRS]);

// The sale price (`--sale`) on the page and on the flash sale's band, which is 3.5 % of the same colour (`.sf-band`). A rose store takes its accent.
const SALE_PAIRS = [["sale", "background", 4.5, "sale price on surface"], ["sale", "band", 4.5, "sale price on the flash band"], ["muted-foreground", "band", 4.5, "muted text on the flash band"]];
const saleSet = (name, tokens, sale) => [name, { ...tokens, sale, band: over(sale, 0.035, tokens.background) }, SALE_PAIRS];
const rose = block('[data-store-accent="rose"]');
const saleSets = [saleSet("Sale price, error red", buyer, buyer.destructive), saleSet("Sale price, rose accent", buyer, rose.primary)];

// D-116: the two tinted grounds a seller may choose, each with the buyer pairs, every accent and the sale price. A rose store's sale price takes its hover colour there.
const groundSets = ["hangat", "abu"].flatMap((g) => {
  const tokens = { ...buyer, ...block(`.sf[data-ground="${g}"]`) };
  tokens.canvas = over(tokens.muted, 0.4, tokens.background);
  tokens["danger-tint"] = over(tokens.destructive, 0.1, tokens.background);
  return [
    [`Ground ${g} (D-116)`, tokens, BUYER_PAIRS],
    ...ACCENTS.map((a) => [`Ground ${g}, accent ${a}`, { ...tokens, ...block(`[data-store-accent="${a}"]`) }, ACCENT_PAIRS]),
    saleSet(`Ground ${g}, sale price, error red`, tokens, tokens.destructive),
    saleSet(`Ground ${g}, sale price, rose accent`, tokens, rose["primary-hover"]),
  ];
});

let failed = 0;
for (const [name, tokens, pairs] of [["Seller Admin and public pages (D-57)", seller, PAIRS], ["Owner console", platform, PAIRS], ["Buyer surfaces: storefront, checkout, order status (D-65)", buyer, BUYER_PAIRS], ...accentSets, ...saleSets, ...groundSets]) {
  console.log(`\n${name}`);
  for (const [fg, bg, min, what] of pairs) {
    const r = ratio(tokens[fg], tokens[bg]);
    const ok = r >= min;
    if (!ok) failed++;
    console.log(`  ${ok ? "ok  " : "FAIL"} ${r.toFixed(2).padStart(5)}:1 (min ${min})  --${fg} ${tokens[fg]} on --${bg} ${tokens[bg]}  ${what}`);
  }
}
process.exit(failed ? 1 : 0);
