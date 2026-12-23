import { describe, it, expect, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("@/lib/storage", () => ({ storeJSON: vi.fn(), listJSON: vi.fn(async () => []), getJSON: vi.fn(async () => null), deleteJSON: vi.fn() }));
import { isStaleAiNote, dropStaleAiNotes } from "./statementStore";

// An auto-explain note keeps the figure it explained; once the line moves (a
// month posted in two passes, a GL re-imported whole) it is redone — never a
// person's note (12/3/26: notes written on a part-posted month stayed up).
describe("an AI note written on a figure the line no longer carries", () => {
  it("is stale once the line moves a dollar or more", () => {
    expect(isStaleAiNote("ai", 0, 840)).toBe(true);
    expect(isStaleAiNote("ai", 840, 840.4)).toBe(false);
    expect(isStaleAiNote("ai", undefined, 840)).toBe(false); // written before notes kept a figure
    expect(isStaleAiNote("user", 0, 840)).toBe(false);       // a person's note stands
  });
  it("drops the stale ones and keeps the rest", () => {
    const b = {
      notes: { "R::Electric": "No PECO bill in October — chase it.", "R::Security": "On contract.", "R::Trash": "Mine." },
      sources: { "R::Electric": "ai" as const, "R::Security": "ai" as const, "R::Trash": "user" as const },
      verdicts: { "R::Electric": "fix" as const },
      bases: { "R::Electric": 0, "R::Security": 13779, "R::Trash": 0 },
    };
    const actual: Record<string, number> = { "R::Electric": 840, "R::Security": 13779, "R::Trash": 839 };
    dropStaleAiNotes(b, (lk) => actual[lk]);
    expect(Object.keys(b.notes).sort()).toEqual(["R::Security", "R::Trash"]);
    expect(b.verdicts).toEqual({});
  });
});
