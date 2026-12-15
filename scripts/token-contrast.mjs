#!/usr/bin/env node
// D-55: WCAG 2.x contrast of the admin token pairs in apps/web/src/app/globals.css, for Seller Admin and the Owner console.
// D-57: the public Bukalaris pages (`.brand-ui`) share the Seller Admin block, so its ratios hold for them too.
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
  ["shell-foreground", "shell", 4.5, "top bar text (focus uses it too)"],
  ["shell-muted", "shell", 4.5, "top bar secondary text"],
];

let failed = 0;
for (const [name, tokens] of [["Seller Admin and public pages (D-57)", seller], ["Owner console", platform]]) {
  console.log(`\n${name}`);
  for (const [fg, bg, min, what] of PAIRS) {
    const r = ratio(tokens[fg], tokens[bg]);
    const ok = r >= min;
    if (!ok) failed++;
    console.log(`  ${ok ? "ok  " : "FAIL"} ${r.toFixed(2).padStart(5)}:1 (min ${min})  --${fg} ${tokens[fg]} on --${bg} ${tokens[bg]}  ${what}`);
  }
}
process.exit(failed ? 1 : 0);
