import { describe, expect, it } from "vitest";
import { z } from "zod";
import { flashInput, voucherInput } from "../src/promotions/manage.ts";

// The shared map (`src/platform/zod-messages.ts`) is loaded by `scoped.ts`, which every service imports: this file never loads it by hand.
const first = (schema: z.ZodType, value: unknown) => schema.safeParse(value).error?.issues[0]?.message;
const window = { startsAt: new Date("2026-12-01T00:00:00Z"), endsAt: new Date("2026-12-02T00:00:00Z") };
const voucher = { kind: "percent", scope: "all", value: 1_000, ...window };

describe("validation messages of checks that state none of their own", () => {
  it.each([
    ["not a number", z.coerce.number(), "x", "Isi angka yang valid."],
    ["a fraction", z.number().int(), 1.5, "Isi bilangan bulat."],
    ["below the minimum", z.number().min(1_000), 1, "Isi minimal 1.000."],
    ["zero where a positive number belongs", z.number().positive(), 0, "Isi lebih dari 0."],
    ["above the maximum", z.number().max(5), 6, "Isi maksimal 5."],
    ["an empty text", z.string().min(1), "", "Isian ini wajib diisi."],
    ["a missing value", z.string(), undefined, "Isian ini wajib diisi."],
    ["a short text", z.string().min(2), "a", "Minimal 2 karakter."],
    ["a long text", z.string().max(3), "abcd", "Maksimal 3 karakter."],
    ["too few choices", z.array(z.string()).min(1), [], "Pilih minimal 1."],
    ["an unknown option", z.enum(["a", "b"]), "c", "Pilih salah satu pilihan yang tersedia."],
    ["a bad date", z.coerce.date(), "x", "Isi tanggal dan jam yang valid."],
    ["a bad e-mail address", z.email(), "x", "Alamat email tidak valid."],
    ["a bad pattern", z.string().regex(/^a$/), "b", "Format isian tidak valid."],
  ])("%s is explained in Bahasa Indonesia", (_name, schema, value, message) => {
    expect(first(schema, value)).toBe(message);
  });

  it("a message written on the schema wins", () => {
    expect(first(z.string().min(1, "Judul wajib diisi."), "")).toBe("Judul wajib diisi.");
    expect(first(z.number("Berat wajib diisi (gram)."), "x")).toBe("Berat wajib diisi (gram).");
  });

  it("the promotion forms show it on the field: a flash sale without a title, a quota of zero, a percent above 100", () => {
    expect(first(flashInput, { title: " ", items: [{ variantId: 1, salePriceIdr: 1 }], ...window })).toBe("Minimal 2 karakter.");
    expect(first(voucherInput, { ...voucher, usageLimit: 0 })).toBe("Isi lebih dari 0.");
    expect(first(voucherInput, { ...voucher, value: 10_001 })).toBe("Isi 0,01 sampai 100 untuk persen, minimal Rp 1 untuk potongan tetap, atau kosongkan untuk gratis ongkir.");
    expect(first(voucherInput, voucher)).toBeUndefined();
  });
});
