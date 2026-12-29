// Every sheet of a workbook as rows, each read FROM CELL A1.
//
// An .xls sheet stops at 65,536 rows, so a long Skyline export (an 11-month
// PALL GL) runs on onto Sheet2, Sheet3… SheetJS reads a sheet from its OWN used
// range, and a continuation sheet whose column A is empty starts at column B —
// every row on it came back one column to the LEFT. The GL parser reads by
// position (the account in column B), so those sheets parsed as nonsense: their
// properties went unplaced ("nothing in it names the property", "its balances
// do not match"), and those statements kept an older, part-posted October
// (12/3/26: 7010, 4500, 9510). Anchoring every sheet at A1 keeps the columns
// where the first sheet has them.

import * as XLSX from "xlsx";

export function allSheetRows<T = unknown>(wb: XLSX.WorkBook, opts: XLSX.Sheet2JSONOpts = {}): T[][] {
  return wb.SheetNames.flatMap((name) => {
    const ws = wb.Sheets[name];
    const ref = ws?.["!ref"];
    if (!ref) return [];
    const range = XLSX.utils.decode_range(ref);
    range.s.c = 0;
    range.s.r = 0;
    return XLSX.utils.sheet_to_json(ws, { header: 1, ...opts, range }) as T[][];
  });
}
