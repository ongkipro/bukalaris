import { describe, expect, it } from "vitest";
import { basis, before, dayQuery, daysText, ordersHref, readBack, readShown, running, shownQuery } from "../../../apps/web/src/app/(seller)/seller/analytics/range.mts";

// T-180 (D-96): which days the analytics page and its download show. No database rows are used here.
const now = new Date("2027-01-04T18:30:00Z"); // 5 January 01.30 in Jakarta: the UTC day and the month before are other ones
const days = (query: Record<string, string>) => { const s = readShown(query, now); return [s.period, s.fromDay, s.toDay]; };

describe("T-180 analytics period", () => {
  it("resolves every preset to whole Jakarta days, across the year", () => {
    expect(days({})).toEqual(["30d", "2026-12-07", "2027-01-05"]);
    expect(days({ period: "today" })).toEqual(["today", "2027-01-05", "2027-01-05"]);
    expect(days({ period: "yesterday" })).toEqual(["yesterday", "2027-01-04", "2027-01-04"]);
    expect(days({ period: "7d" })).toEqual(["7d", "2026-12-30", "2027-01-05"]);
    expect(days({ period: "90d" })).toEqual(["90d", "2026-10-08", "2027-01-05"]);
    expect(days({ period: "month" })).toEqual(["month", "2027-01-01", "2027-01-05"]);
    expect(days({ period: "lastmonth" })).toEqual(["lastmonth", "2026-12-01", "2026-12-31"]);
    const { range } = readShown({ period: "yesterday" }, now);
    expect([range.from.toISOString(), range.to.toISOString()]).toEqual(["2027-01-03T17:00:00.000Z", "2027-01-04T17:00:00.000Z"]);
    expect(before(range)).toEqual({ from: new Date("2027-01-02T17:00:00Z"), to: range.from });
  });

  it("says so when the asked days cannot be shown, so the download can refuse them", () => {
    expect(readShown({ from: "2026-12-01", to: "2026-12-24" }, now)).toMatchObject({ period: "custom", fromDay: "2026-12-01", toDay: "2026-12-24" });
    for (const bad of [{ from: "2026-12-24", to: "2026-12-01" }, { from: "2026-12-01" }, { from: "2027-01-05", to: "2027-01-06" }, { period: "5y" }] as Record<string, string>[]) {
      expect(readShown(bad, now), JSON.stringify(bad)).toMatchObject({ period: "30d", error: expect.any(String) });
    }
    expect(readShown({ period: "7d", bagian: "rahasia" }, now)).toMatchObject({ section: "ringkasan" });
    expect(readShown({ period: "7d" }, now).error).toBeUndefined();
  });

  it("keeps the period when the part changes and the part when the period changes", () => {
    const shown = readShown({ bagian: "produk", from: "2026-12-01", to: "2026-12-24" }, now);
    expect(shownQuery(shown, { section: "promosi" })).toBe("?bagian=promosi&from=2026-12-01&to=2026-12-24");
    expect(shownQuery(shown, { period: "7d" })).toBe("?bagian=produk&period=7d");
    expect(shownQuery(shown, { section: "ringkasan", period: "30d" })).toBe("");
    expect(shownQuery(shown, {}, { urut: "views", page: undefined })).toBe("?bagian=produk&from=2026-12-01&to=2026-12-24&urut=views");
  });

  it("a day opened from the chart knows the way back, through every part, and a wrong way back is ignored", () => {
    expect(dayQuery(readShown({ period: "7d" }, now))).toBe("from={day}&to={day}&dari=7d");
    expect(dayQuery(readShown({ from: "2026-12-01", to: "2026-12-10" }, now))).toBe("from={day}&to={day}&dari=2026-12-01_2026-12-10");
    const day = readShown({ from: "2026-12-05", to: "2026-12-05", dari: "2026-12-01_2026-12-10" }, now);
    expect(day.back).toMatchObject({ query: "from=2026-12-01&to=2026-12-10", label: "1 Des – 10 Des 2026" });
    expect(shownQuery(day, { section: "produk" })).toBe("?bagian=produk&from=2026-12-05&to=2026-12-05&dari=2026-12-01_2026-12-10");
    expect(shownQuery(day, { period: "7d" })).toBe("?period=7d");
    expect(readShown({ from: "2026-12-01", to: "2026-12-05", dari: "7d" }, now).back).toBeUndefined(); // not a single day
    for (const bad of ["9d", "//evil.example", "2026-12-10_2026-12-01", "2026-12-01_2026-12-10_x", "", undefined, ["7d"]]) expect(readBack(bad, now), String(bad)).toBeUndefined();
    expect([daysText("2027-01-05", "2027-01-05", "2027-01-05"), daysText("2026-12-30", "2027-01-05", "2027-01-05")]).toEqual(["5 Jan", "30 Des – 5 Jan 2027"]);
  });

  it("names the period compared with, and the hour only while today is inside", () => {
    const say = (query: Record<string, string>) => basis(readShown(query, now), now);
    for (const bagian of ["ringkasan", "produk", "pengunjung", "pelanggan", "pengiriman", "promosi"]) {
      expect(say({ bagian, period: "7d" }), bagian).toEqual(["Dibanding 23 Des – 29 Des 2026", "Sampai pukul 01.30 WIB"]);
      expect(say({ bagian, period: "lastmonth" }), bagian).toEqual(["Dibanding 31 Okt – 30 Nov 2026"]);
    }
    expect(say({ period: "today" })).toEqual([expect.stringMatching(/^Dibanding 4 Jan.* sampai jam yang sama$/), "Sampai pukul 01.30 WIB"]);
    expect(say({ bagian: "produk", period: "today" })).toEqual(["Sampai pukul 01.30 WIB"]);
  });

  it("the order list behind a figure keeps the days and leaves out what the figure leaves out", () => {
    const shown = readShown({ from: "2026-12-01", to: "2026-12-24" }, now);
    expect(ordersHref(shown, { source: "whatsapp" })).toBe("/seller/orders?source=whatsapp&period=2026-12-01..2026-12-24&counted=1");
    expect(ordersHref(shown, { payment: "cod", status: "cancelled" })).toBe("/seller/orders?payment=cod&status=cancelled&period=2026-12-01..2026-12-24&real=1");
  });

  it("knows a day that is still running", () => {
    expect([running(readShown({ period: "today" }, now)), running(readShown({ period: "yesterday" }, now)), running(readShown({}, now))]).toEqual([true, false, false]);
  });
});
