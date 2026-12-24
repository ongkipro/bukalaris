import { z } from "zod";

const n = (v: number | bigint) => v.toLocaleString("id-ID");

/**
 * Bahasa Indonesia for every schema check that states no message of its own. These texts reach sellers, buyers and operators (`userError`,
 * field errors), where Zod's own default is English and speaks of types ("expected string to have >=2 characters"). A message written on the
 * schema always wins over this map. `scoped.ts` loads it, so every service has it and a new schema cannot fall back to English.
 */
export function plainMessage(issue: z.core.$ZodRawIssue): string {
  switch (issue.code) {
    case "invalid_type":
      if (issue.expected === "int") return "Isi bilangan bulat.";
      if (issue.expected === "number") return "Isi angka yang valid.";
      if (issue.expected === "date") return "Isi tanggal dan jam yang valid.";
      return "Isian ini wajib diisi.";
    case "too_small":
      if (issue.origin === "string") return issue.minimum === 1 ? "Isian ini wajib diisi." : `Minimal ${n(issue.minimum)} karakter.`;
      if (issue.origin === "array" || issue.origin === "set") return `Pilih minimal ${n(issue.minimum)}.`;
      if (issue.origin === "date") return "Tanggalnya terlalu awal.";
      return issue.inclusive ? `Isi minimal ${n(issue.minimum)}.` : `Isi lebih dari ${n(issue.minimum)}.`;
    case "too_big":
      if (issue.origin === "string") return `Maksimal ${n(issue.maximum)} karakter.`;
      if (issue.origin === "array" || issue.origin === "set") return `Maksimal ${n(issue.maximum)} pilihan.`;
      if (issue.origin === "date") return "Tanggalnya terlalu jauh.";
      return issue.inclusive ? `Isi maksimal ${n(issue.maximum)}.` : `Isi kurang dari ${n(issue.maximum)}.`;
    case "invalid_format":
      return issue.format === "email" ? "Alamat email tidak valid." : issue.format === "url" ? "Alamat tautan tidak valid." : "Format isian tidak valid.";
    case "invalid_value":
      return "Pilih salah satu pilihan yang tersedia.";
    default:
      return "Isian tidak valid.";
  }
}

z.config({ customError: plainMessage });
