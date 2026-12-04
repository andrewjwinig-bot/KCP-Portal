import { describe, it, expect } from "vitest";
import { expectedPostedThroughFor, postingThroughFor } from "./postingSchedule";

// The land holdings import QUARTERLY (owner, 10/2026): they owe a GL through
// the last completed quarter, everything else through the prior month.
describe("expectedPostedThroughFor", () => {
  const at = (iso: string) => new Date(`${iso}T12:00:00`);
  it("a monthly statement owes the prior month from the 20th — the day it is posted", () => {
    // Owner: "why would it tell me its time to post november if it isnt" —
    // November is posted ~December 20th, so until then October is what is owed.
    expect(expectedPostedThroughFor("9510", at("2026-12-03"))).toEqual({ year: 2026, period: 10 });
    expect(expectedPostedThroughFor("9510", at("2026-12-20"))).toEqual({ year: 2026, period: 11 });
    expect(expectedPostedThroughFor("9510", at("2027-01-10"))).toEqual({ year: 2026, period: 11 });
    expect(expectedPostedThroughFor("9510", at("2027-01-21"))).toEqual({ year: 2026, period: 12 });
  });
  it("the month being POSTED is the prior month, due or not (the import's month-end tick)", () => {
    expect(postingThroughFor("9510", at("2026-12-03"))).toEqual({ year: 2026, period: 11 });
  });
  it("a land statement owes the last quarter end", () => {
    expect(expectedPostedThroughFor("0800", at("2026-10-21"))).toEqual({ year: 2026, period: 9 });
    expect(expectedPostedThroughFor("2070", at("2026-11-10"))).toEqual({ year: 2026, period: 9 });
    expect(expectedPostedThroughFor("0900", at("2026-12-10"))).toEqual({ year: 2026, period: 9 });
    expect(expectedPostedThroughFor("2040", at("2027-01-21"))).toEqual({ year: 2026, period: 12 });
    expect(expectedPostedThroughFor("2080", at("2027-03-10"))).toEqual({ year: 2026, period: 12 });
    expect(expectedPostedThroughFor("0800", at("2027-04-10"))).toEqual({ year: 2026, period: 12 }); // Q1 posts ~Apr 20
    expect(expectedPostedThroughFor("0800", at("2027-04-21"))).toEqual({ year: 2027, period: 3 });
  });
  it("Eastwick (1500, 9200) is quarterly too", () => {
    expect(expectedPostedThroughFor("1500", at("2026-11-10"))).toEqual({ year: 2026, period: 9 });
    expect(expectedPostedThroughFor("9200", at("2027-02-10"))).toEqual({ year: 2026, period: 12 });
  });
});
