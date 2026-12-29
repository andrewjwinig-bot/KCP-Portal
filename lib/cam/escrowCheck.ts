// The Escrow vs GL check on the recon page: what the reconciliation uses for
// each tenant's escrow beside what the GL billed their suite. For 2025 it is
// the proof — the keyed workbook figures against the GL — before the GL is
// trusted; from 2026 the recon uses the GL, so a difference is a figure
// someone typed over it.

import "server-only";
import { compareEscrow, type EscrowAmounts, type EscrowCompareRow } from "./escrowGl";
import { loadEscrowFromGl, ESCROW_FROM_GL_YEAR, type EscrowGlStatus } from "./escrowGlLoad";
import { RETAIL_RECON_FIXTURES } from "./retail/registry";
import { OFFICE_RECON_FIXTURES } from "./office/registry";
import { loadRetailRecon } from "./retail/loadResult";
import { loadOfficeRecon } from "./office/loadResult";

export type EscrowCheck = {
  property: string;
  year: number;
  kind: "retail" | "office";
  status: EscrowGlStatus;
  through: number;
  statementKey: string;
  /** True from 2026: the recon's escrow comes from the GL. */
  usesGl: boolean;
  rows: EscrowCompareRow[];
  totals: { keyed: EscrowAmounts; gl: EscrowAmounts };
  unplaced: { amounts: EscrowAmounts; lines: { account: string; month: number; description: string; amount: number }[] } | null;
  trueUps: EscrowAmounts | null;
};

const sum = (rows: EscrowCompareRow[], k: "keyed" | "gl"): EscrowAmounts => {
  const out = { cam: 0, ins: 0, ret: 0 };
  for (const r of rows) { out.cam += r[k].cam; out.ins += r[k].ins; out.ret += r[k].ret; }
  return { cam: Math.round(out.cam * 100) / 100, ins: Math.round(out.ins * 100) / 100, ret: Math.round(out.ret * 100) / 100 };
};

export async function loadEscrowCheck(property: string, year: number): Promise<EscrowCheck | null> {
  const retail = RETAIL_RECON_FIXTURES[property]?.byYear[year];
  const office = OFFICE_RECON_FIXTURES[property]?.byYear[year];
  if (!retail && !office) return null;
  const kind = retail ? "retail" : "office";

  let keyedRows: { unitRef: string; name: string; keyed: EscrowAmounts }[];
  let roster: { unitRef: string; name: string; from?: string | null; to?: string | null }[];
  if (retail) {
    const loaded = await loadRetailRecon(property, year);
    keyedRows = (loaded?.result.tenants ?? []).map((t) => ({ unitRef: t.unitRef, name: t.name, keyed: { cam: t.camEscrow, ins: t.insEscrow, ret: t.retEscrow } }));
    roster = retail.roster.map((u) => ({ unitRef: u.unitRef, name: u.name, from: u.rcd, to: u.vacatedISO }));
  } else {
    const loaded = await loadOfficeRecon(property, year);
    keyedRows = (loaded?.result.tenants ?? []).map((t: any) => ({ unitRef: t.unitRef, name: t.name, keyed: { cam: t.opexEscrow ?? 0, ins: 0, ret: t.retEscrow ?? 0 } }));
    roster = office!.roster.map((u) => ({ unitRef: u.unitRef, name: u.occupantName, from: u.leaseFrom, to: u.movedOut ?? null }));
  }

  const gl = await loadEscrowFromGl(property, year, roster);
  const rows = gl.result ? compareEscrow(keyedRows, gl.result, { foldInsIntoCam: kind === "office" }) : [];
  return {
    property, year, kind,
    status: gl.status, through: gl.through, statementKey: gl.statementKey,
    usesGl: year >= ESCROW_FROM_GL_YEAR && gl.status === "ok",
    rows,
    totals: { keyed: sum(rows, "keyed"), gl: sum(rows, "gl") },
    unplaced: gl.result ? { amounts: gl.result.unplaced.amounts, lines: gl.result.unplaced.lines.slice(0, 50) } : null,
    trueUps: gl.result?.trueUps ?? null,
  };
}
