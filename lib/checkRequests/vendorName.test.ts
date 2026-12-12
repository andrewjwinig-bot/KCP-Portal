import { describe, expect, it } from "vitest";
import { vendorDisplayName as v } from "./vendorName";

describe("vendorDisplayName", () => {
  it("title-cases names typed in caps, keeping acronyms", () => {
    expect(v("LIK MANAGEMENT - CLEARING")).toBe("LIK Management - Clearing");
    expect(v("PECO ENERGY")).toBe("PECO Energy");
    expect(v("ACME PAVING LLC")).toBe("Acme Paving LLC");
  });
  it("drops a note in parentheses and a stray bracket", () => {
    expect(v("Hyman Korman CO (Castor-5600)")).toBe("Hyman Korman Co");
    expect(v("The Korman Co) Parkwood Professional")).toBe("The Korman Co Parkwood Professional");
  });
  it("leaves mixed-case and hyphenated names alone", () => {
    expect(v("McDonald's")).toBe("McDonald's");
    expect(v("JOE'S PIZZA")).toBe("Joe's Pizza");
    expect(v("O'BRIEN PLUMBING")).toBe("O'Brien Plumbing");
    expect(v("Coca-Cola")).toBe("Coca-Cola");
    expect(v("BOB SMITH-JONES")).toBe("Bob Smith-Jones");
    expect(v("Eastwick J.V.1")).toBe("Eastwick J.V.1");
    expect(v("Middletown Township")).toBe("Middletown Township");
  });
  it("keeps small words lower except first", () => {
    expect(v("THE OFFICE OF THE CITY")).toBe("The Office of the City");
  });
});
