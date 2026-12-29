import { describe, it, expect } from "vitest";
import { cleaningBudget, cleaningRatesFor, isCleaningLine, PORTER_SHARE, CLEANING_2026 } from "./cleaningRates";
import type { RentRow } from "./leaseRevenue";

const row = (unitRef: string, sqft: number, paysFrom = 0): RentRow => ({
  unitRef, tenant: "T", sqft, months: Array.from({ length: 12 }, (_, i) => (i >= paysFrom ? 1000 : 0)),
  assumed: new Array(12).fill(false), status: "contracted",
});

describe("office cleaning — a formula on occupancy", () => {
  it("2026's rates tie to the workbooks; 2027 holds them flat", () => {
    const r26 = cleaningRatesFor(2026);
    expect(r26.occupied).toBeCloseTo(0.138226, 6);
    expect(r26.vacant).toBeCloseTo(0.007725, 6);
    expect(r26.porter).toBeCloseTo(5499.17, 2);
    const r27 = cleaningRatesFor(2027);
    expect(r27.occupied).toBeCloseTo(0.138226, 6);
    expect(r27.porter).toBeCloseTo(5499.17, 2);
  });

  it("the porter shares add to 100% across both parks", () => {
    const sum = Object.values(PORTER_SHARE).reduce((a, b) => a + b, 0);
    expect(sum).toBeCloseTo(1, 4);
  });

  it("reproduces 4050's 2026 month: occupied × rate + porter, vacant × rate", () => {
    // 4050 in the 2026 workbook: $4,373 occupied + $583 porter; $173 vacant.
    const occ = 4373.1784855264 / CLEANING_2026.cleaning / (1 + CLEANING_2026.supply / CLEANING_2026.cleaning);
    const rows = [row("4050-100", occ), row("4050-200", 54008 - occ, 99)];
    const c = cleaningBudget("4050", 2026, rows)!;
    expect(c.cleaning[0]).toBe(Math.round(4373.18 + 583.0));
    expect(c.vacancies[0]).toBe(Math.round(172.81));
  });

  it("moves with leasing: a lease-up in July shifts SF from vacant to occupied", () => {
    const c = cleaningBudget("4050", 2027, [row("4050-100", 20000), row("4050-200", 5000, 6)])!;
    expect(c.occupiedSf[0]).toBe(20000);
    expect(c.occupiedSf[6]).toBe(25000);
    expect(c.vacantSf[0]).toBe(5000);
    expect(c.vacantSf[6]).toBe(0);
    expect(c.cleaning[6]).toBeGreaterThan(c.cleaning[0]);
    expect(c.vacancies[6]).toBe(0);
  });

  it("a self-cleaning suite (ISD Renal, 3620-110) is in neither", () => {
    const c = cleaningBudget("3620", 2027, [row("3620-110", 9552), row("3620-200", 10000), row("3620-300", 3000, 99)])!;
    expect(c.occupiedSf[0]).toBe(10000);
    expect(c.vacantSf[0]).toBe(3000);
    expect(c.selfCleaningSf).toBe(9552);
  });

  it("only the business parks, only Cleaning & Supplies", () => {
    expect(cleaningBudget("9510", 2027, [row("9510-1", 1000)])).toBeNull();
    expect(isCleaningLine("Cleaning & Supplies")).toBe(true);
    expect(isCleaningLine("Parking Lot Cleaning")).toBe(false);
  });
});

describe("typed cleaning rates", () => {
  it("a typed rate replaces its default; the rest stay at 2026's", () => {
    const r = cleaningRatesFor(2027, { cleaning: 0.13, porter: 6000 });
    expect(r.cleaning).toBe(0.13);
    expect(r.porter).toBe(6000);
    expect(r.supply).toBeCloseTo(0.019776, 6);
    expect(r.occupied).toBeCloseTo(0.13 + 0.019776, 6);
    expect(r.typed.sort()).toEqual(["cleaning", "porter"]);
  });
  it("the typed rates drive every building's months", () => {
    const c = cleaningBudget("4050", 2027, [row("4050-1", 10000), row("4050-2", 1000, 99)], { cleaning: 0.1, supply: 0, vacant: 0.01, porter: 1000 })!;
    expect(c.cleaning[0]).toBe(Math.round(10000 * 0.1 + 1000 * 0.106));
    expect(c.vacancies[0]).toBe(10);
  });
});

describe("3620's dark suites", () => {
  it("leaves 3620-310 out of occupied and vacant SF, as 3620-110", () => {
    const c = cleaningBudget("3620", 2027, [row("3620-110", 9552), row("3620-310", 4000, 99), row("3620-200", 10000)])!;
    expect(c.selfCleaningSf).toBe(13552);
    expect(c.occupiedSf[0]).toBe(10000);
    expect(c.vacantSf[0]).toBe(0);
  });
});
