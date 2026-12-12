import { describe, it, expect } from "vitest";
import { daysSince, freshness, sortChecks, tally, failedCheck, monthList, ageWords, type HealthCheck } from "./health";

const now = new Date("2026-12-10T15:00:00Z");
const c = (id: string, status: HealthCheck["status"]): HealthCheck => ({ id, title: id, status, summary: "", href: "/", items: [] });

describe("data health", () => {
  it("counts whole days and reads a bare date as that day", () => {
    expect(daysSince("2026-12-03", now)).toBe(7);
    expect(daysSince("2026-12-10T14:00:00Z", now)).toBe(0);
    expect(daysSince(null, now)).toBeNull();
  });
  it("freshness: fine, amber, then red — never imported is red", () => {
    expect(freshness(3, 7, 14)).toBe("ok");
    expect(freshness(9, 7, 14)).toBe("warn");
    expect(freshness(20, 7, 14)).toBe("bad");
    expect(freshness(null, 7, 14)).toBe("bad");
  });
  it("sorts worst first and tallies", () => {
    const list = [c("a", "ok"), c("b", "bad"), c("c", "unknown"), c("d", "warn")];
    expect(sortChecks(list).map((x) => x.id)).toEqual(["b", "d", "c", "a"]);
    expect(tally(list)).toEqual({ ok: 1, warn: 1, bad: 1, unknown: 1 });
  });
  it("a check that fails reads unknown with the reason, never ok", () => {
    expect(failedCheck("x", "X", "/", new Error("no GL")).status).toBe("unknown");
    expect(failedCheck("x", "X", "/", new Error("no GL")).summary).toContain("no GL");
  });
  it("words", () => {
    expect(monthList([2, 3, 7])).toBe("Feb, Mar, Jul");
    expect(ageWords(1)).toBe("imported yesterday");
  });
});
