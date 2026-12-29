// A sign-off stands until a tenant's own estimate moves (owner, 12/22/26: "i
// approved like all the properties estimates already").

import { describe, it, expect } from "vitest";
import SIGNED from "./signedFigures.json";
import { figuresOf, MOVE_FLOOR, movedSince, movedText, signedFiguresOf } from "./signedFigures";

const f = (unitRef: string, cam: number, ins = 0, ret = 0, tenant = "Acme") => ({ unitRef, tenant, cam, ins, ret });

describe("what moved since a sign-off", () => {
  it("rounding and small moves keep it; a real move is named, largest first", () => {
    const was = [f("1-1", 1160, 75, 655), f("1-2", 355, 0, 0, "Traffic Tech"), f("1-3", 440), f("1-4", 100)];
    expect(movedSince(was, [f("1-1", 1165, 75, 655), f("1-2", 355, 0, 0, "Traffic Tech"), f("1-3", 440 - MOVE_FLOOR), f("1-4", 100)])).toEqual([]);
    const m = movedSince(was, [f("1-1", 1160, 75, 655), f("1-2", 290, 0, 0, "Traffic Tech"), f("1-3", 380), f("1-4", 100)]);
    expect(m.map((x) => [x.unitRef, x.from, x.to])).toEqual([["1-2", 355, 290], ["1-3", 440, 380]]);
    expect(movedText({ ...m[1] })).toBe("Acme $440 → $380");
  });

  it("measured against the signed figure, so small moves can't creep past it", () => {
    const was = [f("1-1", 500)];
    expect(movedSince(was, [f("1-1", 520)])).toHaveLength(0);
    expect(movedSince(was, [f("1-1", 540)])).toHaveLength(1);
  });

  it("a charge that appears, disappears or trades places is a move", () => {
    expect(movedSince([f("1-1", 3500, 350, 1990)], [f("1-1", 3850, 0, 1990)])).toHaveLength(1);
    expect(movedSince([f("1-1", 100, 0, 0)], [f("1-1", 90, 10, 0)])).toHaveLength(1);
    expect(movedSince([f("1-1", 300, 200)], [f("1-1", 240, 260)])).toHaveLength(1);
  });

  it("a new tenant in the suite, one added and one gone are moves", () => {
    const m = movedSince([f("1-1", 300), f("1-2", 200)], [f("1-1", 300, 0, 0, "Other Co"), f("1-3", 90)]);
    expect(m.map((x) => [x.unitRef, x.from, x.to])).toEqual([["1-1", null, 300], ["1-2", 200, null], ["1-3", 0, 90]]);
    expect(movedText(m[1])).toBe("Acme $200 → no longer billed");
  });

  it("the sign-offs made before the figures were kept read what they were given on", () => {
    const fps = Object.keys(SIGNED);
    expect(fps).toHaveLength(14);
    for (const fp of fps) expect(signedFiguresOf({ fp })!.length).toBeGreaterThan(0);
    expect(signedFiguresOf({ fp: "nope" })).toBeNull();
    const kept = figuresOf([{ unitRef: "1-1", tenant: "Acme", next: { cam: 10.4, ins: 0, ret: 0 } }]);
    expect(signedFiguresOf({ fp: fps[0], figures: kept })).toEqual([f("1-1", 10)]);
  });
});
