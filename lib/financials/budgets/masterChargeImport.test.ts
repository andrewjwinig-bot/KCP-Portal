import { describe, it, expect } from "vitest";
import ExcelJS from "exceljs";
import { masterCsv, masterRows, masterXlsx } from "./masterChargeImport";
import type { KeptProperty } from "./keptEstimates";

const ch = (unit: string, seq: number, code: string, amount: number) =>
  ({ unit, seq, chargeCode: code, chargeDescription: `2027 ${code} Estimate`, freq: "M" as const, effectiveDate: "2027-01-01", endDate: "", amount });
const prop = (code: string, tenants: KeptProperty["tenants"]): KeptProperty => ({ code, name: code, year: 2027, at: "", tenants });
const t = (tenant: string, charges: ReturnType<typeof ch>[], skip?: string) =>
  ({ unitRef: charges[0]?.unit.replace(/-CU$/, "") ?? "x", tenant, sqft: 0, now: null, next: { cam: 0, ins: 0, ret: 0, total: 0 }, change: 0, changePct: null, why: [], overridden: false, skip, charges });

describe("the master tenant charge import", () => {
  const props = [
    prop("2300", [t("M&T Bank", [ch("2300-1817-CU", 2, "CAM", 1145), ch("2300-1817-CU", 3, "INS", 40), ch("2300-1817-CU", 4, "RET", 300)]),
      t("Crafty Crab, Inc", [ch("2300-1847-CU", 2, "CAM", 4565), ch("2300-1847-CU", 4, "RET", 0)])]),
    prop("4500", [t("Spec", [], "Vacant"), t("McDonald's", [ch("4500-2851-CU", 2, "CAM", 1550)])]),
  ];
  it("each property's CAM, then INS, then RET; $0 and vacancies left off", () => {
    const rows = masterRows(props);
    expect(rows.map((r) => `${r.unit}/${r.code}`)).toEqual(["2300-1817-CU/CAM", "2300-1847-CU/CAM", "2300-1817-CU/INS", "2300-1817-CU/RET", "4500-2851-CU/CAM"]);
  });
  it("no header row; the unit leads and no tenant name rides in the file", () => {
    const csv = masterCsv(masterRows(props)).split("\n");
    expect(csv[0]).toBe("2300-1817-CU,2,CAM,2027 CAM Estimate,M,1/1/2027,,1145.00");
    expect(csv.every((l) => l.split(",").length === 8)).toBe(true);
    expect(csv.join()).not.toContain("Crafty Crab");
  });
  it("the workbook's row 1 is data", async () => {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(await masterXlsx(masterRows(props)));
    const r1 = wb.worksheets[0].getRow(1).values as unknown[];
    expect(r1[1]).toBe("2300-1817-CU");
    expect(r1[2]).toBe(2);
    expect(r1[8]).toBe(1145);
    expect(r1.length).toBe(9); // ExcelJS rows are 1-based: eight columns
  });
});
