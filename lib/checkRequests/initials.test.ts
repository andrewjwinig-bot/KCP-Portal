import { describe, expect, it } from "vitest";
import { submitterFullName, submitterInitials } from "./initials";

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

describe("submitterFullName", () => {
  it("names a portal user in full and leaves a sheet's name as keyed", () => {
    expect(submitterFullName("Drew")).toBe("Drew Winig");
    expect(submitterFullName("MARIE")).toBe("Marie Jaster");
    expect(submitterFullName("M. Jaster")).toBe("M. Jaster");
    expect(submitterInitials(submitterFullName("Drew"))).toBe("DW");
    expect(submitterFullName("Randy")).toBe("Randy Lee");
    expect(submitterInitials(submitterFullName("Randy"))).toBe("RL");
  });
});

import { actingUser } from "@/lib/users";

describe("actingUser — who a request is stamped as", () => {
  it("is the profile Drew / admin switched to, else the signed-in user", () => {
    expect(actingUser("drew", "randy")).toBe("randy");
    expect(actingUser("admin", "randy")).toBe("randy");
    expect(actingUser("drew", null)).toBe("drew");
    expect(actingUser("drew", "nobody")).toBe("drew");
    // Nobody else can switch, so their own cookie never re-stamps them.
    expect(actingUser("randy", "drew")).toBe("randy");
    expect(actingUser("harry", "drew")).toBe("harry");
  });
});
