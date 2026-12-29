import { describe, it, expect } from "vitest";
import { IMPORT_REMINDERS, reminderStatus, reminderDueYet, reminderOutstanding, sortByUrgency, reminderSatisfied, importsForWeek, type ImportReminder } from "./imports";

const weekly = (over: Partial<ImportReminder> = {}): ImportReminder => ({
  id: "w", label: "Weekly", cadence: "weekly", when: "Every Wednesday",
  link: "/", feeds: "", dueFromWeekday: 3, ...over,
});
const monthly = (over: Partial<ImportReminder> = {}): ImportReminder => ({
  id: "m", label: "Monthly", cadence: "monthly", when: "At monthly close", link: "/", feeds: "", ...over,
});

// Sep 2026: the 21st is a Monday, 23rd a Wednesday, 25th a Friday.
const MON = new Date(2026, 8, 21, 9);
const WED = new Date(2026, 8, 23, 9);
const FRI = new Date(2026, 8, 25, 9);

describe("the AP report is not outstanding on a Monday", () => {
  it("is not due before the day it can be done", () => {
    // It reflects bills PAID on Wednesday. Nothing exists to import yet.
    expect(reminderDueYet(weekly(), MON)).toBe(false);
    expect(reminderOutstanding(weekly(), undefined, MON)).toBe(false);
    expect(reminderStatus(weekly(), undefined, MON)).toBe("not-yet-due");
  });

  it("is due on the day itself, and overdue once the week has moved on", () => {
    expect(reminderStatus(weekly(), undefined, WED)).toBe("due");
    expect(reminderStatus(weekly(), undefined, FRI)).toBe("overdue");
  });

  it("is done once it has been imported this week", () => {
    const imported = new Date(2026, 8, 23, 14).toISOString();
    expect(reminderStatus(weekly(), imported, FRI)).toBe("done");
  });

  it("does not gate a weekly reminder that carries no day", () => {
    expect(reminderDueYet(weekly({ dueFromWeekday: undefined }), MON)).toBe(true);
  });
});

describe("a monthly import", () => {
  it("is due early in the month and overdue near the end", () => {
    expect(reminderStatus(monthly(), undefined, new Date(2026, 8, 3))).toBe("due");
    expect(reminderStatus(monthly(), undefined, new Date(2026, 8, 28))).toBe("overdue");
  });

  it("is done once this month's import has landed", () => {
    expect(reminderStatus(monthly(), new Date(2026, 8, 2).toISOString(), new Date(2026, 8, 28))).toBe("done");
  });

  it("does not count last month's import", () => {
    expect(reminderStatus(monthly(), new Date(2026, 7, 28).toISOString(), new Date(2026, 8, 28))).toBe("overdue");
  });
});

describe("the order the card reads in", () => {
  it("puts what needs you FIRST and what is finished last", () => {
    const rs = [
      monthly({ id: "done" }),
      monthly({ id: "overdue" }),
      weekly({ id: "notyet" }),
      monthly({ id: "due" }),
    ];
    const at: Record<string, string | undefined> = {
      done: new Date(2026, 8, 2).toISOString(),
      overdue: undefined,
      notyet: undefined,
      due: undefined,
    };
    // On the 28th: "due" is past 75% of the month, so use a mid-month date
    // where a monthly with no import is merely due.
    const now = new Date(2026, 8, 10, 9); // a Thursday — past Wednesday
    const order = sortByUrgency(rs, (r) => at[r.id], now).map((r) => r.id);
    // notyet is a weekly whose Wednesday has passed on the 10th, so it is due
    // too; what matters is that `done` is last.
    expect(order[order.length - 1]).toBe("done");
  });

  it("leads with the one untouched longest, within a status", () => {
    const older = monthly({ id: "older" });
    const newer = monthly({ id: "newer" });
    const at: Record<string, string> = {
      older: new Date(2026, 8, 1).toISOString(),
      newer: new Date(2026, 8, 20).toISOString(),
    };
    const order = sortByUrgency([newer, older], (r) => at[r.id], new Date(2026, 8, 25)).map((r) => r.id);
    expect(order).toEqual(["older", "newer"]);
  });
});

describe("the weekly bank-balance reminder", () => {
  it("replaced the AP Selection Report and is due Mondays", () => {
    expect(IMPORT_REMINDERS.find((r) => r.id === "imp-ap")).toBeUndefined();
    const bank = IMPORT_REMINDERS.find((r) => r.id === "imp-bank")!;
    expect(bank.dueFromWeekday).toBe(1);
    expect(bank.when).toBe("Every Monday");
    expect(bank.link).toBe("/financials/cash-analysis");
  });
});

describe("a reminder with a real deadline — the GL's 20th", () => {
  const gl = IMPORT_REMINDERS.find((r) => r.id === "imp-gl")!;
  const on = (day: number) => new Date(2026, 8, day); // September 2026

  it("is not due before the 20th — Skyline cannot export the month yet", () => {
    // Asking for August's GL on September 3rd is the monthly version of
    // nagging about the AP report on a Monday: the file does not exist.
    expect(reminderStatus(gl, undefined, on(3))).toBe("not-yet-due");
    expect(reminderStatus(gl, undefined, on(19))).toBe("not-yet-due");
  });

  it("is due ON the 20th and overdue after it", () => {
    expect(reminderStatus(gl, undefined, on(20))).toBe("due");
    expect(reminderStatus(gl, undefined, on(21))).toBe("overdue");
  });
});

describe("coverage beats the timestamp", () => {
  const gl = IMPORT_REMINDERS.find((r) => r.id === "imp-gl")!;
  const sep21 = new Date(2026, 8, 21);
  const importedToday = new Date(2026, 8, 21).toISOString();

  it("a PARTIAL import is not done, however recent", () => {
    // The defect this exists for: the GL is thirteen files, and the click-log
    // only knows that SOMETHING was uploaded this calendar month. Re-uploading
    // one property on the 21st marked the whole month done.
    expect(reminderStatus(gl, importedToday, sep21, { done: 9, total: 13, behind: ["1100", "2300"] }))
      .toBe("overdue");
  });

  it("is done only when every property is in", () => {
    expect(reminderStatus(gl, importedToday, sep21, { done: 13, total: 13, behind: [] })).toBe("done");
  });

  it("with NO coverage available it falls back to the timestamp", () => {
    // The ledger check is best-effort — if it throws, the row must still work.
    expect(reminderStatus(gl, importedToday, sep21, null)).toBe("done");
  });

  it("an empty total is not evidence of anything", () => {
    // No mappings loaded yet: `done >= total` would be trivially true and the
    // row would go green on an app with no GLs at all.
    expect(reminderStatus(gl, undefined, sep21, { done: 0, total: 0, behind: [] })).toBe("overdue");
  });

  it("sorts a partially-imported GL above a finished weekly", () => {
    const ap = IMPORT_REMINDERS.find((r) => r.id === "imp-bank")!;
    const order = sortByUrgency([ap, gl], () => importedToday, sep21,
      (r) => (r.id === "imp-gl" ? { done: 9, total: 13, behind: [] } : null));
    expect(order[0].id).toBe("imp-gl");
  });
});

describe("labels read as proper nouns", () => {
  it("every reminder is title case", () => {
    // "Credit-card statement" sat among four proper-case labels.
    for (const r of IMPORT_REMINDERS) {
      expect(r.label, r.id).toBe(r.label.trim());
      expect(r.label[0], r.id).toBe(r.label[0].toUpperCase());
    }
    expect(IMPORT_REMINDERS.find((r) => r.id === "imp-cc")!.label).toBe("Credit Card Statement");
  });
});

describe("the tenant statement import", () => {
  const st = IMPORT_REMINDERS.find((r) => r.id === "imp-stmts")!;

  it("asks for THIS month, not last", () => {
    // The Skyline Statement report is an OPEN-ITEMS report read as of when it
    // is run. September's run is September's picture — asking for August's
    // would be asking for a snapshot nobody wants.
    expect(st.periodIs).toBe("current-month");
  });

  it("is not due before the 5th", () => {
    expect(reminderStatus(st, undefined, new Date(2026, 8, 3))).toBe("not-yet-due");
    expect(reminderStatus(st, undefined, new Date(2026, 8, 5))).toBe("due");
    expect(reminderStatus(st, undefined, new Date(2026, 8, 6))).toBe("overdue");
  });
});

describe("owners and the biweekly payroll import", () => {
  const R: any[] = IMPORT_REMINDERS, st = reminderStatus, sat = reminderSatisfied, wk = importsForWeek;
  const payroll = R.find((r: any) => r.id === "imp-payroll");
  it("the credit-card statement and the payroll report are Harry's, the rest Drew's", () => {
    const harry = R.filter((r: any) => r.owner === "harry").map((r: any) => r.id).sort();
    expect(harry).toEqual(["imp-cc", "imp-payroll"]);
  });
  it("payroll is done within 14 days, due after, late after 21", () => {
    const now = new Date(2026, 9, 2);
    const ago = (d: number) => new Date(now.getTime() - d * 86_400_000).toISOString();
    expect(sat(payroll, ago(10), now)).toBe(true);
    expect(st(payroll, ago(16), now)).toBe("due");
    expect(st(payroll, ago(25), now)).toBe("overdue");
    expect(st(payroll, undefined, now)).toBe("due");
    expect(wk(new Date(2026, 9, 5), new Date(2026, 9, 11)).some((r: any) => r.id === "imp-payroll")).toBe(true);
  });
});

import { IMPORT_REMINDERS as ALL_REMINDERS, reminderStatus as statusOf } from "./imports";
describe("the Credit Balance Report — the 20th or the next business day", () => {
  const r = ALL_REMINDERS.find((x) => x.id === "imp-aging")!;
  it("Dec 20 2026 is a Sunday: not due until Monday the 21st, late after it", () => {
    expect(statusOf(r, undefined, new Date(2026, 11, 18, 12))).toBe("not-yet-due");
    expect(statusOf(r, undefined, new Date(2026, 11, 21, 12))).toBe("due");
    expect(statusOf(r, undefined, new Date(2026, 11, 22, 12))).toBe("overdue");
  });
  it("an import before the 20th does not count; one on the 21st does", () => {
    expect(statusOf(r, new Date(2026, 11, 16, 12).toISOString(), new Date(2026, 11, 21, 12))).toBe("due");
    expect(statusOf(r, new Date(2026, 11, 21, 9).toISOString(), new Date(2026, 11, 21, 12))).toBe("done");
  });
});
