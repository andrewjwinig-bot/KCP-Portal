import { describe, it, expect } from "vitest";
import { cleanDismissEntry, summarizeDismissals, isDismissReason, DISMISS_REASONS } from "./dismissReasons";

const now = new Date("2026-12-10T15:00:00Z");

describe("dismissal reasons", () => {
  it("keeps a known reason, the note and the flag text", () => {
    const e = cleanDismissEntry({ key: "2300", year: 2026, period: 10, lineKey: "Exp::RET", reason: "elsewhere", note: " Liberty pays it ", flag: "Not posted" }, "drew", now);
    expect(e).toEqual({ key: "2300", year: 2026, period: 10, lineKey: "Exp::RET", reason: "elsewhere", note: "Liberty pays it", flag: "Not posted", by: "drew", at: now.toISOString() });
  });
  it("an unknown reason is recorded as none, never invented", () => {
    expect(cleanDismissEntry({ key: "2300", year: 2026, period: 10, lineKey: "x", reason: "because" }, null, now)?.reason).toBeNull();
  });
  it("refuses a body missing its line", () => {
    expect(cleanDismissEntry({ key: "2300", year: 2026, period: 10 }, null, now)).toBeNull();
  });
  it("caps a long note", () => {
    expect(cleanDismissEntry({ key: "a", year: 1, period: 1, lineKey: "l", note: "x".repeat(900) }, null, now)?.note?.length).toBe(500);
  });
  it("tallies by reason and property", () => {
    const base = { year: 2026, period: 1, lineKey: "l", at: now.toISOString() };
    const s = summarizeDismissals([
      { ...base, key: "2300", reason: "elsewhere" }, { ...base, key: "2300", reason: "elsewhere" }, { ...base, key: "9510", reason: null },
    ]);
    expect(s).toEqual({ total: 3, byReason: { elsewhere: 2, none: 1 }, byProperty: { "2300": 2, "9510": 1 } });
  });
  it("every listed reason is recognised", () => {
    for (const r of DISMISS_REASONS) expect(isDismissReason(r.id)).toBe(true);
  });
});
