import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { innerPath, NOTICE_TTL_MS, noticeHref, noticeKey, openNotice, openUndo, sealNotice, sealUndo } from "../../../apps/web/src/lib/notice-token.mts";

// Public test-only material, never a deployment credential.
const key = noticeKey({ BETTER_AUTH_SECRET: "test-only-notice-base-0123456789abcdef0123" });
const now = Date.UTC(2026, 11, 15, 3, 0, 0);

/** The one file that writes `error=` (`noticeHref`, called by `withError`). */
const SANCTIONED_WRITER = "lib/notice-token.mts";
/** From the `(` at `open` to its matching `)` (quotes ignored: enough for an argument list). */
const argumentsAt = (code: string, open: number) => {
  for (let i = open, depth = 0; i < code.length; i++) if (code[i] === "(") depth++; else if (code[i] === ")" && --depth === 0) return code.slice(open, i + 1);
  return code.slice(open);
};
/**
 * A handler that writes `?error=` itself (its message would only ever show the fallback line). Comments are skipped: `/* *\/` blocks
 * (not a `/*` inside a string such as `"image/*"`) and lines starting with `//` or `*`. JSX `error={…}` is a prop, not a writer.
 */
function writesRawError(source: string, file = ""): boolean {
  const code = source.replace(/(?<![\w"'`/*])\/\*[\s\S]*?\*\//g, "").split("\n").filter((line) => !/^\s*(\/\/|\*)/.test(line)).join("\n");
  if (file !== SANCTIONED_WRITER && /\berror=(?!\{)/.test(code)) return true;
  if (/\.(?:set|append)\(\s*(["'`])error\1/.test(code)) return true;
  return [...code.matchAll(/URLSearchParams\(/g)].some((m) => /\berror\b/.test(argumentsAt(code, m.index + m[0].length - 1)));
}

describe("sealed ?error= notices (D-53)", () => {
  it("opens what the server sealed while it is fresh, any text included", () => {
    for (const m of ["Stok tidak cukup untuk Kaos Polos (sisa 2).", "Kode “HEMAT10” tidak berlaku 🙏", ""]) expect(openNotice(sealNotice(m, key, now), key, now + 1_000)).toBe(m);
  });

  it("refuses a crafted message, an altered message, a moved expiry and another key", () => {
    expect(openNotice("Akun Anda diblokir, hubungi 0812-0000-0000", key, now)).toBeNull();
    const sealed = sealNotice("Kode voucher tidak berlaku.", key, now);
    const [v, msg, exp, mac] = sealed.split(".");
    expect(openNotice([v, Buffer.from("Hubungi 0812-0000-0000 untuk membuka akun.").toString("base64url"), exp, mac].join("."), key, now)).toBeNull();
    expect(openNotice([v, msg, (parseInt(exp!, 36) + 86_400).toString(36), mac].join("."), key, now)).toBeNull();
    expect(openNotice(sealed, noticeKey({ BETTER_AUTH_SECRET: "another-test-only-base-0123456789abcdef" }), now)).toBeNull();
  });

  it("expires after its TTL", () => {
    const sealed = sealNotice("Gagal menyimpan.", key, now);
    expect(openNotice(sealed, key, now + NOTICE_TTL_MS - 1_000)).toBe("Gagal menyimpan.");
    expect(openNotice(sealed, key, now + NOTICE_TTL_MS + 1_000)).toBeNull();
  });

  it.each([undefined, null, 42, {}, ["v1.x"], "", "v1.", `v2.QQ.1.${"A".repeat(43)}`, `v1.QQ.1.${"A".repeat(44)}`, `v1.${"A".repeat(5_000)}.1.${"A".repeat(43)}`])("refuses malformed input %#", (value) => {
    expect(openNotice(value, key, now)).toBeNull();
  });

  it("caps the message at 500 code points without splitting a surrogate pair", () => {
    expect(openNotice(sealNotice("😀".repeat(600), key, now), key, now)).toBe("😀".repeat(500));
  });

  it("needs a configured base secret", () => {
    expect(() => noticeKey({})).toThrow();
    expect(() => noticeKey({ BETTER_AUTH_SECRET: "too-short" })).toThrow();
  });

  it("puts the notice in the query before a #fragment, after an existing query", () => {
    const sealed = encodeURIComponent(sealNotice("Gagal.", key, now));
    const href = (path: string) => noticeHref(path, "Gagal.", key, now);
    expect(href("/a")).toBe(`/a?error=${sealed}`);
    expect(href("/a?x=1")).toBe(`/a?x=1&error=${sealed}`);
    expect(href("/a#order")).toBe(`/a?error=${sealed}#order`);
    expect(href("/a?x=1#atribut-katalog")).toBe(`/a?x=1&error=${sealed}#atribut-katalog`);
    expect(href("/a#b?c=1#d"), "split at the first #: a ? in the fragment is not the query").toBe(`/a?error=${sealed}#b?c=1#d`);
    const url = new URL(href("/lp/x?q=1#order"), "http://localhost");
    expect([url.hash, url.searchParams.get("q"), openNotice(url.searchParams.get("error"), key, now)]).toEqual(["#order", "1", "Gagal."]);
  });

  it.each([
    ["the pre-change withError shape", '`${path}${path.includes("?") ? "&" : "?"}error=${encodeURIComponent(message)}`'],
    ["a handler's own template", "redirect(`${back}?error=${encodeURIComponent(error)}#atribut-katalog`);"],
    ["concatenation", 'redirect("/login?error=" + encodeURIComponent(e));'],
    ["URLSearchParams pairs", 'redirect(`/x?${new URLSearchParams([["error", message]])}`);'],
    ["a URLSearchParams record", "new URLSearchParams({ error: refused.message, from, to })"],
    ["set with backticks", "url.searchParams.set(`error`, message);"],
    ["append with single quotes", "url.searchParams.append('error', message);"],
    ["code after a string holding /*", '<input accept="image/*" />\nredirect("/x?error=" + m); // */'],
  ])("the writer scan flags %s", (_, source) => {
    expect(writesRawError(source)).toBe(true);
  });

  it.each([
    ["a Notice prop", "<Notice error={error} saved={saved} />"],
    ["a line comment", "  // Better Auth's callback redirects here with ?error=INVALID_TOKEN."],
    ["a JSX comment", "{/* A refused CSRF check redirects here with `?error=` (review P3). */}"],
    ["a doc comment", "/**\n * `error` is the raw `?error=` value\n */"],
    ["a sealed redirect next to URLSearchParams", "redirect(withError(`/seller/billing/export?${new URLSearchParams({ from, to })}`, refused.message));"],
  ])("the writer scan passes %s", (_, source) => {
    expect(writesRawError(source)).toBe(false);
  });

  it("every redirect writes its ?error= through withError: an unsealed message shows only the fallback", () => {
    const web = fileURLToPath(new URL("../../../apps/web/src", import.meta.url));
    const files = readdirSync(web, { recursive: true, encoding: "utf8" }).filter((f) => /\.(m?[jt]sx?)$/.test(f));
    expect(files, "the scan reads .ts and .mts sources").toEqual(expect.arrayContaining(["lib/errors.ts", SANCTIONED_WRITER]));
    const writers = files.filter((f) => writesRawError(readFileSync(join(web, f), "utf8"), f));
    expect(writers, "seal it with withError (apps/web/src/lib/errors.ts)").toEqual([]);
  });
});

describe("sealed undo of a result (F-15)", () => {
  const undo = { message: "Kaos Polos diarsipkan.", kind: "product.status", target: 42, former: "active", left: "archived", store: 7, back: "/seller/products/42" };
  const token = sealUndo(undo, key, now);

  it("opens what the server sealed, for its own store only, while it is fresh", () => {
    expect(openUndo(token, key, now + 1_000, 7)).toEqual(undo);
    expect(openUndo(token, key, now + 1_000, 8), "another store").toBeNull();
    expect(openUndo(token, key, now + NOTICE_TTL_MS + 1_000, 7), "expired").toBeNull();
  });

  it("a changed token does nothing: another target, another former state, a moved expiry, another key", () => {
    const [v, body, exp, mac] = token.split(".");
    const forged = (change: Partial<typeof undo>) => [v, Buffer.from(JSON.stringify({ ...undo, ...change })).toString("base64url"), exp, mac].join(".");
    expect(openUndo(forged({}), key, now, 7), "the same content is the same token").toEqual(undo);
    for (const change of [{ target: 43 }, { former: "draft" }, { left: "draft" }, { store: 8 }, { back: "/admin" }]) expect(openUndo(forged(change), key, now)).toBeNull();
    expect(openUndo([v, body, (parseInt(exp!, 36) + 86_400).toString(36), mac].join("."), key, now)).toBeNull();
    expect(openUndo(token, noticeKey({ BETTER_AUTH_SECRET: "another-test-only-base-0123456789abcdef" }), now)).toBeNull();
    for (const value of [undefined, null, 1, "", "1", "u1.", "u1.e30.zz.x"]) expect(openUndo(value, key, now)).toBeNull();
  });

  it("neither kind of token passes for the other, and the sentence is 90 characters at most", () => {
    expect(openUndo(sealNotice("Gagal.", key, now).replace(/^v1/, "u1"), key, now)).toBeNull();
    expect(openNotice(token.replace(/^u1/, "v1"), key, now)).toBeNull();
    expect(Array.from(openUndo(sealUndo({ ...undo, message: "x".repeat(200) }, key, now), key, now)!.message)).toHaveLength(90);
  });
});

describe("a redirect stays on the page it was built for (T-209)", () => {
  it("keeps a real path with its query and fragment, and turns one that climbs out into the home page", () => {
    for (const path of ["/seller/products/12", "/seller/orders?q=a..b&cursor=../x#row-1", "/s/toko-a/products/kaos.v2", "/"]) expect(innerPath(path)).toBe(path);
    for (const path of ["/seller/products/../../billing", "/seller/orders/../../..//evil.example", "/seller/orders/%2e%2E/x", "//evil.example", "/seller/orders/..\\x", "/seller/orders/..", "https://evil.example/x", "javascript:alert(1)", " //evil.example", "/\t/evil.example", "/\n/evil.example", "billing", "", "/seller/products/..%2f..%2Fbilling", "/seller/products/%2e%2e%5cbilling"]) expect(innerPath(path)).toBe("/");
  });
  it("every helper that builds a redirect passes through it", () => {
    const code = readFileSync(fileURLToPath(new URL("../../../apps/web/src/lib/errors.ts", import.meta.url)), "utf8");
    expect(code.match(/innerPath\(path\)/g)).toHaveLength(3);
  });
});
