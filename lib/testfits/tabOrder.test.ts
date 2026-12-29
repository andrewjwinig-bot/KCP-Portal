import { describe, expect, it } from "vitest";
import { cleanOrder, moveKey, orderTabs } from "./tabOrder";

const tabs = ["open", "balanced", "roomy", "c-aaaa1111", "c-bbbb2222"].map((key) => ({ key }));

describe("layout tab order", () => {
  it("lays tabs in the saved order, new ones after", () => {
    expect(orderTabs(tabs, ["c-bbbb2222", "roomy", "open"]).map((t) => t.key))
      .toEqual(["c-bbbb2222", "roomy", "open", "balanced", "c-aaaa1111"]);
  });
  it("no order keeps the usual order; a gone key is ignored", () => {
    expect(orderTabs(tabs, []).map((t) => t.key)).toEqual(tabs.map((t) => t.key));
    expect(orderTabs(tabs, ["c-gone0000", "balanced"]).map((t) => t.key)[0]).toBe("balanced");
  });
  it("moves a tab before or after another", () => {
    const k = tabs.map((t) => t.key);
    expect(moveKey(k, "c-bbbb2222", "open")).toEqual(["c-bbbb2222", "open", "balanced", "roomy", "c-aaaa1111"]);
    expect(moveKey(k, "open", "roomy", true)).toEqual(["balanced", "roomy", "open", "c-aaaa1111", "c-bbbb2222"]);
    expect(moveKey(k, "open", "open")).toBe(k);
  });
  it("cleans what is saved", () => {
    expect(cleanOrder(["open", "open", "bad key!", 3, "c-1"])).toEqual(["open", "3", "c-1"]);
    expect(cleanOrder("open")).toBeNull();
  });
});
