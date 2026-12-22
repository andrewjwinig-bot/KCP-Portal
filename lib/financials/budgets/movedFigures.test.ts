import { describe, it, expect } from "vitest";
import { FIGURE_MOVES, moveFigures, moveNotes } from "./movedFigures";

const at = "2026-09-25T16:24:48Z";
const mo = (i: number, v: number) => { const m: (number | null)[] = new Array(12).fill(null); m[i] = v; return m; };
const [mv] = FIGURE_MOVES["2027-2300"];

describe("Brookwood's roof, moved to Capital", () => {
  const doc = {
    [mv.from]: { months: mo(3, 250_000), by: "DREW", at },
    "Capital::Capital Improvements#@line": { months: mo(1, 50_000), by: "DREW", at },
  };
  it("carries the typed month, leaves the rest, and moves once", () => {
    const once = moveFigures(doc, [mv]);
    expect(once[mv.from]).toBeUndefined();
    expect(once[mv.to].months[3]).toBe(250_000);
    expect(once["Capital::Capital Improvements#@line"].months[1]).toBe(50_000);
    expect(moveFigures(once, [mv])).toEqual(once);
  });
  it("a project typed on the old row after the move stays there", () => {
    const later = { [mv.from]: { months: mo(5, 9_000), at: "2027-01-04T12:00:00Z" } };
    expect(moveFigures(later, [mv])).toEqual(later);
  });
  it("adds to a figure already on the new row", () => {
    expect(moveFigures({ ...doc, [mv.to]: { months: mo(3, 1_000), at } }, [mv])[mv.to].months[3]).toBe(251_000);
  });
  it("the note goes with it, beside the note already there", () => {
    const n = moveNotes({ [mv.from]: { text: "New roof", at }, [mv.noteTo]: { text: "Tropical Smoothie TI", at } }, [mv]);
    expect(n).toEqual({ [mv.noteTo]: { text: "Tropical Smoothie TI; New roof", at } });
    expect(moveNotes(n, [mv])).toEqual(n);
  });
});
