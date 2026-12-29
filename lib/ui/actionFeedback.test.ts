import { describe, expect, it } from "vitest";
import { countsAsAction, doneWord } from "./actionFeedback";

const o = (p: Partial<Parameters<typeof doneWord>[0]> = {}) => ({ failed: false, wrote: false, file: false, copied: false, ...p });

describe("doneWord", () => {
  it("says nothing after a plain read", () => expect(doneWord(o(), "Refresh")).toBeNull());
  it("says nothing after a failure — the page says what went wrong", () => expect(doneWord(o({ failed: true, wrote: true }), "Save")).toBeNull());
  it("names a copy and a download first", () => {
    expect(doneWord(o({ copied: true, wrote: true }), "Send")).toBe("Copied");
    expect(doneWord(o({ file: true }), "Export")).toBe("Downloaded");
  });
  it("reads the button for a write", () => {
    expect(doneWord(o({ wrote: true }), "Send $18,327 to AvidXchange")).toBe("Sent");
    expect(doneWord(o({ wrote: true }), "Import Rent Roll")).toBe("Imported");
    expect(doneWord(o({ wrote: true }), "Revoke")).toBe("Done");
    expect(doneWord(o({ wrote: true }), "Republish")).toBe("Saved");
    expect(doneWord(o({ wrote: true }), "Publish to Budgets")).toBe("Published");
    expect(doneWord(o({ wrote: true }), "Save Changes")).toBe("Saved");
  });
});

describe("countsAsAction", () => {
  const origin = "https://portal.kormancommercial.com";
  it("counts the portal's own API", () => {
    expect(countsAsAction("/api/check-requests", origin)).toBe(true);
    expect(countsAsAction(`${origin}/api/rentroll?x=1`, origin)).toBe(true);
  });
  it("ignores pages, assets and other sites", () => {
    expect(countsAsAction("/dashboard?_rsc=1", origin)).toBe(false);
    expect(countsAsAction("https://example.com/api/x", origin)).toBe(false);
    expect(countsAsAction("/_next/static/a.js", origin)).toBe(false);
  });
});
