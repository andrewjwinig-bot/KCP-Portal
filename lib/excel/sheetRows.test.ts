import { describe, it, expect } from "vitest";
import * as XLSX from "xlsx";
import { allSheetRows } from "./sheetRows";

describe("every sheet read from A1", () => {
  it("a continuation sheet with an empty column A keeps its columns", () => {
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([["Title", null], [null, "0110-0000", 5]]), "Sheet1");
    const s2: XLSX.WorkSheet = { B3: { t: "s", v: "6110-8502" }, C3: { t: "n", v: 100 }, "!ref": "B3:C3" };
    XLSX.utils.book_append_sheet(wb, s2, "Sheet2");
    // Round-trip through a real file, as an upload is.
    const read = XLSX.read(XLSX.write(wb, { type: "buffer", bookType: "xlsx" }), { type: "buffer" });
    const rows = allSheetRows<unknown>(read, { raw: true, defval: null });
    const acct = rows.find((r) => r.includes("6110-8502"))!;
    expect(acct.indexOf("6110-8502")).toBe(1);
    // The old read shifted it into column A.
    const old = XLSX.utils.sheet_to_json(read.Sheets.Sheet2, { header: 1, raw: true, defval: null }) as unknown[][];
    expect(old.find((r) => r.includes("6110-8502"))!.indexOf("6110-8502")).toBe(0);
  });
});
