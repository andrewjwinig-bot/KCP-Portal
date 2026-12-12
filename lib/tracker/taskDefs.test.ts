import { describe, it, expect } from "vitest";
import { taskOccurrencesBetween, tasksForMonth, bankTaskOccurrence } from "./taskDefs";

describe("Pay Avid Bills shows from its Wednesday", () => {
  const mon = new Date(2026, 9, 19), sun = new Date(2026, 9, 25, 23, 59);
  const avid = (now: Date) => taskOccurrencesBetween(mon, sun, now).filter((o) => o.label === "Pay Avid Bills");
  it("is off Monday's and Tuesday's lists", () => {
    expect(avid(new Date(2026, 9, 19, 9))).toHaveLength(0);
    expect(avid(new Date(2026, 9, 20, 17))).toHaveLength(0);
  });
  it("appears on Wednesday and stays through the week", () => {
    expect(avid(new Date(2026, 9, 21, 8))).toHaveLength(1);
    expect(avid(new Date(2026, 9, 23, 8))).toHaveLength(1);
  });
});

describe("Bank Balances — every Monday, ticked by the import", () => {
  it("expands into one task per Monday, keyed so the import can tick it", () => {
    const oct = tasksForMonth(2026, 9).filter((t) => t.id.startsWith("w-bank-"));
    expect(oct.map((t) => t.dueDay)).toEqual([5, 12, 19, 26]);
    expect(oct[3].id).toBe("w-bank-2026-10-26");
  });
  it("an import ticks the Monday of its week, in Eastern time", () => {
    expect(bankTaskOccurrence(new Date("2026-10-28T15:00:00Z"))).toEqual({ year: 2026, month0: 9, id: "w-bank-2026-10-26" });
    // 11pm Sunday Eastern is still the previous week.
    expect(bankTaskOccurrence(new Date("2026-11-02T03:30:00Z")).id).toBe("w-bank-2026-10-26");
    // A Tuesday on the 1st ticks the prior month's last Monday.
    expect(bankTaskOccurrence(new Date("2026-12-01T15:00:00Z"))).toEqual({ year: 2026, month0: 10, id: "w-bank-2026-11-30" });
  });
});

describe("weekend due dates move to the next work day", () => {
  it("rolls the 15th (a Sunday in November 2026) to Monday the 16th", async () => {
    const { effDay, dueName, TASK_DEFS: TASKS } = await import("./taskDefs");
    const lbr = TASKS.find((t) => t.id === "m-lbr")!;
    expect(effDay(lbr, 2026, 10)).toBe(16);
    expect(dueName(lbr, 2026, 10)).toBe("Nov 16");
    // A weekday due date is untouched (October 15 2026 is a Thursday).
    expect(effDay(lbr, 2026, 9)).toBe(15);
  });
  it("keeps an end-of-month task in its month (Saturday 10/31/2026 → Friday the 30th)", async () => {
    const { workday } = await import("./taskDefs");
    expect(workday(2026, 9, 31)).toBe(30);
    expect(workday(2026, 10, 14)).toBe(16);
  });
});

describe("Post PM and AP names the month it posts", () => {
  it("November's task posts October; January's posts December", async () => {
    const { tasksForMonth } = await import("./taskDefs");
    expect(tasksForMonth(2026, 10).find((t) => t.id === "m-post")?.label).toBe("Post Oct PM and AP");
    expect(tasksForMonth(2027, 0).find((t) => t.id === "m-post")?.label).toBe("Post Dec PM and AP");
    expect(tasksForMonth(2026, 10).find((t) => t.id === "m-close")?.label).toBe("Close Oct");
  });
});

describe("Randy — Process Management Fees on Interest", () => {
  it("is Randy's, due December 6th or the next work day", () => {
    // 12/6/2026 is a Sunday → Monday the 7th.
    const dec = taskOccurrencesBetween(new Date(2026, 11, 1), new Date(2026, 11, 31, 23, 59))
      .filter((o) => o.id === "dec-mgmt-fee-interest");
    expect(dec).toHaveLength(1);
    expect(dec[0].owner).toBe("randy");
    expect(dec[0].date.getDate()).toBe(7);
    // A weekday 6th stays the 6th (12/6/2027 is a Monday).
    const d27 = taskOccurrencesBetween(new Date(2027, 11, 1), new Date(2027, 11, 31, 23, 59))
      .find((o) => o.id === "dec-mgmt-fee-interest");
    expect(d27?.date.getDate()).toBe(6);
  });
});
