import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import ExcelJS from "exceljs";
import { buildXlsx } from "./export";
import { computeMgmtFeeInterest, SEED_2026 } from "./compute";

describe("mgmt fees on interest workbook", () => {
  it("writes the total due as a live formula over the accounts", async () => {
    const buf = await buildXlsx(computeMgmtFeeInterest(SEED_2026, {}));
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buf);
    const ws = wb.worksheets[0];
    let due: ExcelJS.Row | null = null;
    ws.eachRow((r) => { if (String(r.getCell(1).value).startsWith("Total due LIK")) due = r; });
    const total = due!.getCell(9).value as { formula: string; result: number };
    expect(total.formula).toMatch(/^SUM\(/);
    expect(total.result).toBe(6430.15);
  });
});
