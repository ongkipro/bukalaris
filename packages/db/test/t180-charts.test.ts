import { describe, expect, it } from "vitest";
import { addDays, areaPath, axisTop, bandAt, bandCenter, biggestLoss, busiestBlocks, change, compact, duration, fillDay, foldParts, full, funnelRates, jakarta, level, linePath, monthLong, monthShort, rankWidth, segments, share, xTicks } from "../../../apps/web/src/components/charts/geometry.mts";

// T-180 (D-96): the pure part of the chart kit in apps/web/src/components/charts. No database rows are used here.
const plain = (s: string | null) => s?.replaceAll("\u00a0", " ") ?? null;

describe("T-180 chart kit: figures", () => {
  it("writes whole and compact figures, and an unknown figure is a dash, never 0", () => {
    expect(plain(full(1_250_000, "rupiah"))).toBe("Rp 1.250.000");
    expect(plain(full(-5000, "rupiah"))).toBe("−Rp 5.000");
    expect([full(null, "rupiah"), full(null, "angka")]).toEqual(["—", "—"]);
    expect(full(234, "persen")).toBe("2,3%");
    expect([1_200_000, 500_000, 1_500_000_000, 0].map((n) => plain(compact(n, "rupiah")))).toEqual(["Rp 1,2 jt", "Rp 500 rb", "Rp 1,5 M", "0"]);
    expect([9_999, 12_000].map((n) => plain(compact(n, "angka")))).toEqual(["9.999", "12 rb"]);
    expect([45, 190, 3_120, 1_440].map(duration)).toEqual(["45 mnt", "3 jam 10 mnt", "2 hari 4 jam", "1 hari"]);
  });

  it("compares only with something: a time before of zero or unknown has no percent", () => {
    expect([change(150, 100), change(50, 100), change(100, 100)]).toEqual([50, -50, 0]);
    expect([change(5, 0), change(5, null), change(null, 5)]).toEqual([null, null, null]);
  });

  it("shares name a trace and refuse an empty whole", () => {
    expect([share(1, 3), share(1, 300), share(1, 100_000), share(0, 5), share(1, 0)]).toEqual(["33%", "0,3%", "<0,1%", "0%", null]);
  });
});

describe("T-180 chart kit: axes and marks", () => {
  it("the axis holds the largest value, has a round middle and does not waste half of the plot", () => {
    for (const max of [1, 2, 3, 5, 7, 9, 11, 47, 99, 1_250, 987_654, 1_820_000, 23_456_789]) {
      const top = axisTop(max);
      expect(top, String(max)).toBeGreaterThanOrEqual(max);
      expect(Number.isInteger(top / 2), `half of ${top}`).toBe(true);
      expect(top, `not wasteful for ${max}`).toBeLessThanOrEqual(Math.max(2, max * 2));
    }
    expect([axisTop(0), axisTop(1_820_000), axisTop(5)]).toEqual([2, 2_000_000, 6]);
  });

  it("a pointer lands in the band whose middle it is nearest to, also at and past the edges", () => {
    for (const n of [1, 7, 24, 90]) for (let i = 0; i < n; i++) expect(bandAt(bandCenter(i, n) / 100, n)).toBe(i);
    expect([bandAt(-0.2, 7), bandAt(1, 7), bandAt(1.4, 7)]).toEqual([0, 6, 6]);
  });

  it("an unknown point breaks the line instead of falling to zero, and a lone point stays visible", () => {
    expect(linePath([1, null, 2, 1], 2)).toBe("M12.50 50.00h0M62.50 0.00L87.50 50.00");
    expect(linePath([1, 2, 1], 2, 1, 2)).toBe("M50.00 0.00L83.33 50.00");
    expect(areaPath([1, null, 2, 1], 2)).toBe("M62.50 100L62.50 0.00L87.50 50.00L87.50 100Z");
    expect(linePath([null, null], 2)).toBe("");
  });

  it("day labels end on the newest day, hour labels start at 00, there are never more than asked, and the edges stay inside", () => {
    for (const n of [1, 7, 14, 30, 90, 366]) for (const max of [3, 4, 8]) {
      const t = xTicks(n, max);
      expect(t.length).toBeLessThanOrEqual(max);
      expect(t.at(-1)!.i).toBe(n - 1);
      expect(new Set(t.slice(1).map((x, k) => x.i - t[k]!.i)).size, "equal steps").toBeLessThanOrEqual(1);
    }
    expect(xTicks(90, 4).at(-1)).toMatchObject({ x: 100, anchor: "end" });
    expect(xTicks(24, 8, true).map((t) => t.i)).toEqual([0, 3, 6, 9, 12, 15, 18, 21]);
    expect(xTicks(24, 4, true).map((t) => t.i)).toEqual([0, 6, 12, 18]);
    expect(xTicks(0, 4)).toEqual([]);
  });

  it("days follow Asia/Jakarta and cross a month and a year", () => {
    expect(jakarta(new Date("2026-12-31T17:30:00Z"))).toEqual({ day: "2027-01-01", hour: "00" });
    expect([addDays("2026-12-31", 1), addDays("2026-03-01", -1)]).toEqual(["2027-01-01", "2026-02-28"]);
    expect(fillDay("/seller/orders?from={day}&to={day}", "2026-12-23")).toBe("/seller/orders?from=2026-12-23&to=2026-12-23");
  });
});

describe("T-180 chart kit: parts and steps", () => {
  it("the busiest time is a block of three hours, and blocks that share the first place are all named", () => {
    const cell = (weekday: number, hour: number, orders: number) => ({ weekday, hour, orders });
    // Saturday 18.00 is the busiest single hour, Monday evening the busiest block.
    expect(busiestBlocks([cell(6, 18, 3), cell(1, 18, 2), cell(1, 20, 2)])).toEqual({ orders: 4, blocks: [{ weekday: 1, hour: 18 }] });
    expect(busiestBlocks([cell(7, 23, 2), cell(1, 0, 1), cell(1, 2, 1)])).toEqual({ orders: 2, blocks: [{ weekday: 1, hour: 0 }, { weekday: 7, hour: 21 }] });
    expect(busiestBlocks([cell(3, 9, 0)]).blocks).toEqual([]);
  });

  it("F-09: a row of 40% is drawn at 40% of its track when the share is printed, whatever the largest row is", () => {
    expect(Math.abs(rankWidth(40, 45, 100) - 40)).toBeLessThanOrEqual(1);
    expect([rankWidth(45, 45, 100), rankWidth(45, 45), rankWidth(9, 45)]).toEqual([45, 100, 20]);
    expect([rankWidth(0, 45, 100), rankWidth(1, 45, 100_000), rankWidth(5, 0, 0)]).toEqual([0, 0.8, 0]);
  });

  it("months read as months", () => {
    expect([monthShort("2026-12"), monthLong("2027-01")]).toEqual(["Des", "Januari 2027"]);
  });

  it("segments fill the bar exactly, a trace stays visible and nothing gets no room", () => {
    const s = segments([1, 0, 999, 500]);
    expect(s.reduce((sum, p) => sum + p.width, 0)).toBeCloseTo(100);
    expect([s[0]!.width, s[1]!.width]).toEqual([1.5, 0]);
    expect(s[3]!.x + s[3]!.width).toBeCloseTo(100);
    expect(segments([0, 0]).every((p) => p.width === 0)).toBe(true);
  });

  it("the smallest parts fold into the rest without losing value, and the kept ones stay in order", () => {
    const parts = [3, 9, 1, 8, 2, 7, 6, 0].map((value, i) => ({ key: i, value }));
    const { kept, rest } = foldParts(parts, 5);
    expect(kept.map((p) => p.value)).toEqual([9, 8, 7, 6]);
    expect([...kept, ...rest].reduce((sum, p) => sum + p.value, 0)).toBe(36);
    expect(foldParts(parts.slice(0, 3), 6).rest).toEqual([]);
  });

  it("only nothing is level 0 and only the busiest reaches the top", () => {
    expect([0, 1, 25, 26, 100].map((v) => level(v, 100))).toEqual([0, 1, 1, 2, 4]);
    expect(level(0, 0)).toBe(0);
  });

  it("a step that outnumbers the one before has no rate and is never the biggest loss", () => {
    const rates = funnelRates([100, 60, 80, 10, 0, 0]);
    expect(rates).toEqual([{ rate: null, lost: null }, { rate: 0.6, lost: 40 }, { rate: null, lost: null }, { rate: 0.125, lost: 70 }, { rate: 0, lost: 10 }, { rate: null, lost: null }]);
    expect([biggestLoss(rates), biggestLoss(funnelRates([5, 5])), biggestLoss([])]).toEqual([3, -1, -1]);
  });
});
