import { ACCENTS, CUSTOM_TEMPLATES, TEMPLATES, THEMES, themeOf, type LookChoice, type Template } from "@bukalaris/db";

const SWITCHES: readonly LookChoice[] = ["rating", "bar"];

/** The fields of `/seller/theme/atur` as `saveStoreTheme` takes them; the save checks every value. The parts come in the order they stand in on the page. */
export function themeForm(f: FormData) {
  const text = (k: string) => {
    const v = f.get(k);
    return typeof v === "string" ? v.replace(/\r\n?/g, "\n") : ""; // a browser counts a line end as one character, and sends two
  };
  const id = (k: string) => (text(k) === "" ? null : Number(text(k)));
  const template = [...TEMPLATES, ...CUSTOM_TEMPLATES].find((t) => t === text("template"));
  const offered = template ? (Object.keys(THEMES[template].offers) as LookChoice[]) : [];
  const look = { ...Object.fromEntries(offered.map((k) => [k, SWITCHES.includes(k) ? f.has(`look-${k}`) : text(`look-${k}`)])), parts: f.getAll("look-parts") };
  const content = { announcement: text("announcement"), featured: id("featured"), story: { mediaId: id("story-media"), title: text("story-title"), text: text("story-text") } };
  return { template: text("template"), theme: text("theme"), accent: text("accent"), look, content };
}

/** The same fields for the preview, among the themes this store may choose: what a draft cannot say takes the theme's own value, so it never breaks the page. */
export function themeDraft(f: FormData, templates: readonly Template[] = TEMPLATES) {
  const raw = themeForm(f);
  const template = templates.find((t) => t === raw.template) ?? "etalase";
  return {
    theme: raw.theme === "mobile" ? ("mobile" as const) : ("responsive" as const),
    accent: ACCENTS.find((a) => a === raw.accent) ?? "ink",
    logo: !f.has("removeLogo"),
    view: { template, ...themeOf(template, { looks: { [template]: raw.look }, content: raw.content }) },
  };
}
