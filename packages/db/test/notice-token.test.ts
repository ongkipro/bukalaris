import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { NOTICE_TTL_MS, noticeKey, openNotice, sealNotice } from "../../../apps/web/src/lib/notice-token.mts";

// Public test-only material, never a deployment credential.
const key = noticeKey({ BETTER_AUTH_SECRET: "test-only-notice-base-0123456789abcdef0123" });
const now = Date.UTC(2026, 11, 15, 3, 0, 0);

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

  it("every redirect writes its ?error= through withError: an unsealed message shows only the fallback", () => {
    const web = fileURLToPath(new URL("../../../apps/web/src", import.meta.url));
    const raw = /[?&]error=\$\{|URLSearchParams\(\{[^}]*\berror\b|\.(set|append)\(["']error["']/;
    const writers = readdirSync(web, { recursive: true, encoding: "utf8" }).filter((f) => /\.tsx?$/.test(f) && raw.test(readFileSync(join(web, f), "utf8")));
    expect(writers, "seal it with withError (apps/web/src/lib/errors.ts)").toEqual([]);
  });
});
