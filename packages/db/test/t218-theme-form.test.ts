import { expect, it } from "vitest";
import { themeDraft, themeForm } from "../../../apps/web/src/app/(seller)/seller/theme/form.mts";
import { parseContent, parseLook, THEMES } from "../src/storefront/theme.ts";

const form = (fields: [string, string][]) => {
  const f = new FormData();
  for (const [k, v] of fields) f.append(k, v);
  return f;
};
const MINIMALIS: [string, string][] = [
  ["template", "minimalis"], ["theme", "mobile"], ["accent", "teal"],
  ["look-heading", "serif"], ["look-corner", "bulat"], ["look-ground", "abu"], ["look-photo", "kotak"], ["look-wide", "3"], ["look-phone", "1"], ["look-logo", "kiri"], ["look-bar", "on"],
  ["look-parts", "cerita"], ["look-parts", "produk"], ["look-parts", "banner"],
  ["announcement", "Halo"], ["featured", ""], ["story-media", "7"], ["story-title", "Judul"], ["story-text", "a\r\nb"],
];

it("reads the form as the save takes it: parts in page order, an absent switch is off, a line end is one character", () => {
  const { template, look, content } = themeForm(form(MINIMALIS));
  expect(template).toBe("minimalis");
  expect(parseLook("minimalis", look)).toEqual({ heading: "serif", corner: "bulat", ground: "abu", photo: "kotak", wide: "3", phone: "1", logo: "kiri", bar: true, rating: false, parts: ["cerita", "produk", "banner"] });
  expect(parseContent(content)).toEqual({ announcement: "Halo", featured: null, story: { mediaId: 7, title: "Judul", text: "a\nb" } });
  expect(themeDraft(form(MINIMALIS))).toMatchObject({ theme: "mobile", accent: "teal", logo: true, view: { template: "minimalis", look: { corner: "bulat" }, content: { announcement: "Halo" } } });
});

it("a broken draft draws the theme's own look and no content; the save refuses the same form", () => {
  const broken = form([["template", "minimalis"], ["accent", "neon"], ["look-corner", "<b>"], ["look-parts", "x"], ["featured", "abc"], ["announcement", "Halo"], ["removeLogo", "on"]]);
  expect(themeDraft(broken)).toEqual({ theme: "responsive", accent: "ink", logo: false, view: { template: "minimalis", look: { ...THEMES.minimalis.look, parts: ["produk"] }, content: { announcement: "", featured: null, story: { mediaId: null, title: "", text: "" } } } });
  expect(() => parseLook("minimalis", themeForm(broken).look)).toThrow();
  expect(() => parseContent(themeForm(broken).content)).toThrow();
  expect(themeDraft(form([["template", "butik"]])).view.template).toBe("etalase");
});
