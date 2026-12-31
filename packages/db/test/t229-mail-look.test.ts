import { describe, expect, it } from "vitest";
import { AUTO_NOTE, mailBlocks, mailHtml } from "../src/ops/jobs/mail-html.ts";

process.env.BETTER_AUTH_URL = "http://localhost:3000"; // only our own addresses become a button, so the tests need a fixed one

const APP = "http://localhost:3000";

describe("the look of a mail (D-123)", () => {
  it("reads the plain text as paragraphs, facts, a list and one button", () => {
    expect(mailBlocks(["Halo Rina,", "Klik link ini untuk membuat kata sandi baru:", `${APP}/api/auth/reset-password/abc`, "", "Nomor faktur: 010", "Tanggal faktur: 2 Januari 2027", "- satu", "- dua", `Lihat tagihannya: ${APP}/seller/billing/invoices/9`, AUTO_NOTE].join("\n"))).toEqual([
      { kind: "p", text: "Halo Rina," },
      { kind: "p", text: "Klik link ini untuk membuat kata sandi baru." },
      { kind: "action", label: "Buat kata sandi baru", href: `${APP}/api/auth/reset-password/abc` },
      { kind: "facts", rows: [["Nomor faktur", "010"], ["Tanggal faktur", "2 Januari 2027"]] },
      { kind: "list", items: ["satu", "dua"] },
      { kind: "action", label: "Lihat tagihannya", href: `${APP}/seller/billing/invoices/9` },
    ]);
    // A sentence too long for a button stays a sentence.
    expect(mailBlocks(`Bukan kamu? Segera ganti kata sandi akunmu: ${APP}/account/security`)).toEqual([
      { kind: "p", text: "Bukan kamu? Segera ganti kata sandi akunmu." },
      { kind: "action", label: "Ganti kata sandi", href: `${APP}/account/security` },
    ]);
  });

  it("escapes every word and links to our own addresses only", () => {
    const html = mailHtml("[Toko] Kabar <b>", "Menangkan hadiah: https://jahat.example/masuk\nhttps://localhost.jahat.example/seller\nCatatan: <img src=x onerror=alert(1)>\njavascript:alert(1)");
    expect(html).toContain(">Kabar &lt;b&gt;</h1>");
    expect(html).toContain("&lt;img src=x onerror=alert(1)&gt;");
    expect(html).not.toMatch(/<b>|<img src=x|<script/);
    expect([...html.matchAll(/href="([^"]*)"/g)]).toEqual([]);
  });

  it("gives a list of parcels a link each and no button", () => {
    const html = mailHtml("3 pengiriman perlu dicek", [1, 2, 3].flatMap((n) => [`Pesanan #${n}: paket bermasalah. Cek statusnya.`, `${APP}/seller/orders/${n}#shipment`]).join("\n"));
    expect(html.match(/>Buka pesanan #\d</g)).toHaveLength(3);
    expect(html).not.toContain("Tombolnya tidak bisa dibuka");
  });
});
