import { describe, expect, it } from "vitest";
import { submitterInitials } from "./initials";

describe("submitterInitials", () => {
  it("reads every way a name was typed as two initials", () => {
    expect(submitterInitials("M. Jaster")).toBe("MJ");
    expect(submitterInitials("K Henry")).toBe("KH");
    expect(submitterInitials("Joe Menard")).toBe("JM");
    expect(submitterInitials("MARIE JASTER")).toBe("MJ");
    expect(submitterInitials("MJ")).toBe("MJ");
    expect(submitterInitials("JAM")).toBe("JM");
    expect(submitterInitials("J.A.M.")).toBe("JM");
    expect(submitterInitials("Drew")).toBe("DW");
    expect(submitterInitials("DREW")).toBe("DW");
    expect(submitterInitials(null)).toBe("");
  });
});
