// THE MASTER TENANT CHARGE IMPORT — every property's monthly CAM / INS / RET
// estimates in ONE file for Skyline (owner, 12/2026: "all properties can be on
// one master tenant charge import file"). The BORDERED "Upload:" box in the
// team's ESTIMATED CAM Billings workbooks: Unit (<ref>-CU) | Sequence (2 CAM /
// 3 INS / 4 RET) | Charge Code | "<year> CAM Estimate" | M | effective 1/1 |
// end date blank | monthly amount — NO header row, vacancies and $0 lines left
// off, each property's CAM rows, then INS, then RET. THE UNIT IS COLUMN A:
// Skyline reads the first field as the Unit Reference Number (Anton's "How to
// import charges"). The workbooks' Tenant Name sits OUTSIDE the box, a label
// for the reader; it was exported as column A until 12/23/26, one column off.
// A MACHINE IMPORT — never theme it. Pure; built in the browser.

import { newWorkbook } from "@/lib/excel/theme";
import type { KeptProperty } from "./keptEstimates";

export type MasterRow = { tenant: string; unit: string; seq: number; code: string; description: string; freq: string; effective: string; end: string; amount: number };

export function masterRows(props: KeptProperty[]): MasterRow[] {
  const out: MasterRow[] = [];
  for (const p of props) {
    const rows: MasterRow[] = [];
    for (const t of p.tenants) for (const c of t.charges) {
      if (!c.amount) continue;
      rows.push({ tenant: t.tenant, unit: c.unit, seq: c.seq, code: c.chargeCode, description: c.chargeDescription, freq: c.freq, effective: c.effectiveDate, end: c.endDate, amount: c.amount });
    }
    rows.sort((a, b) => a.seq - b.seq); // stable: suite order within each charge
    out.push(...rows);
  }
  return out;
}

const mdy = (iso: string) => { const [y, m, d] = iso.split("-"); return `${Number(m)}/${Number(d)}/${y}`; };
const q = (s: string) => (/[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);

export function masterCsv(rows: MasterRow[]): string {
  return rows.map((r) => [r.unit, r.seq, r.code, q(r.description), r.freq, mdy(r.effective), r.end, r.amount.toFixed(2)].join(",")).join("\n");
}

export async function masterXlsx(rows: MasterRow[]): Promise<ArrayBuffer> {
  const wb = newWorkbook();
  const ws = wb.addWorksheet("Upload");
  for (const r of rows) {
    const [y, m, d] = r.effective.split("-").map(Number);
    ws.addRow([r.unit, r.seq, r.code, r.description, r.freq, new Date(Date.UTC(y, m - 1, d)), r.end || null, r.amount]);
  }
  ws.getColumn(6).numFmt = "m/d/yyyy";
  ws.getColumn(8).numFmt = "0.00";
  return (await wb.xlsx.writeBuffer()) as ArrayBuffer;
}
