import { describe, it, expect } from "vitest";
import { sendOutliers, outlierSummary, type PastSend } from "./outliers";

const past = (period: string, lines: [string, number][]): PastSend =>
  ({ period, sentAt: `${period}-20T12:00:00Z`, byProperty: lines.map(([code, amount]) => ({ code, name: code, amount })) });
const usual: [string, number][] = [["7010", 2_000], ["4500", 1_500], ["9510", 900]];
const history = ["2026-06", "2026-07", "2026-08", "2026-09", "2026-10"].map((p) => past(p, usual));

describe("an invoice way off its building's normal holds the send", () => {
  it("an ordinary month flags nothing", () => {
    const o = sendOutliers([{ code: "7010", name: "Parkwood", amount: 2_600 }, { code: "4500", name: "GF", amount: 1_400 }], history);
    expect(o.invoices).toEqual([]);
    expect(o.batch).toEqual([]);
    expect(outlierSummary(o)).toBeNull();
  });
  it("names the building billed far above its usual invoice", () => {
    const o = sendOutliers([{ code: "7010", name: "Parkwood", amount: 18_400 }, { code: "4500", name: "GF", amount: 1_400 }], history);
    expect(o.invoices.map((i) => i.code)).toEqual(["7010"]);
    expect(o.invoices[0].reason).toBe("$18,400 — usually ~$2,000 (9.2×)");
    expect(o.batch).toEqual(["$19,800 in all — a send usually totals ~$4,400"]);
  });
  it("3× but only a few thousand over is not 'way off'", () => {
    expect(sendOutliers([{ code: "9510", name: "LH", amount: 3_600 }], history).invoices).toEqual([]);
  });
  it("a building with no history is flagged only when large", () => {
    expect(sendOutliers([{ code: "9000", name: "B&M", amount: 4_000 }], history).invoices).toEqual([]);
    expect(sendOutliers([{ code: "9000", name: "B&M", amount: 12_000 }], history).invoices[0].reason).toBe("$12,000 — no earlier invoice on record");
  });
  it("far more invoices than a send usually carries — not in December", () => {
    const many = Array.from({ length: 14 }, (_, i) => ({ code: `P${i}`, name: `P${i}`, amount: 500 }));
    expect(sendOutliers(many, history).batch).toEqual(["14 invoices — a send usually carries ~3"]);
    expect(sendOutliers(many, history, { december: true }).batch).toEqual([]);
  });
});
