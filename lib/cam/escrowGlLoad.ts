// Loads a reconciliation's escrow billed from the GL (escrowGl.ts is the math).
// Used by the retail and office recon loaders (from 2026, the GL figure is the
// escrow unless someone typed one) and by the Escrow vs GL check on the recon
// page (every year — 2025 is the proof the GL agrees with the keyed figures).

import "server-only";
import { escrowFromTransactions, leaseWindow, type EscrowCategory, type EscrowGlResult, type LeaseWindow } from "./escrowGl";
import { getMapping } from "@/lib/financials/operating-statements/mappingStore";
import { accountMatchesMask } from "@/lib/financials/operating-statements/mask";
import { basisForLine } from "@/lib/financials/operating-statements/rentCheck";
import { assembledGl, assembledTransactions, transactionDetail } from "@/lib/financials/operating-statements/statementStore";
import { actualsThrough } from "@/lib/financials/operating-statements/glAssemble";
import { identifyTx } from "@/lib/financials/operating-statements/txUnits";
import { canonicalUnitRef } from "@/lib/financials/operating-statements/tenants";
import { CASH_BASIS_PROPERTIES, loadRentCheckShared, rollForMonth } from "@/lib/financials/operating-statements/rentCheckRun";
import { isQuarterlyCharge } from "./retail/quarterly";
import { isDirectSnowBill } from "./office/snowDirect";
import { snowExclusionsFor } from "./office/snowDirectStore";

/** From this year the GL's escrow IS the recon's escrow (unless typed over).
 *  2025's recons went out on the hand-keyed figures; they are compared, never
 *  changed. */
export const ESCROW_FROM_GL_YEAR = 2026;

export type EscrowGlStatus =
  | "ok"          // a full year of charges with detail
  | "partial"     // the GL stops short of December
  | "no-detail"   // imported as monthly totals only
  | "no-gl"       // no GL on file for the year
  | "cash-basis"; // revenue posts when paid — not what was billed

export type EscrowGlLoad = {
  status: EscrowGlStatus;
  /** Last month the GL has posted (0 when none). */
  through: number;
  statementKey: string;
  result: EscrowGlResult | null;
};

export type EscrowRosterUnit = { unitRef: string; name: string; from?: string | null; to?: string | null };

/** The recon key's GL: 7010O (Parkwood's office pot) is on 7010's books. */
export function statementKeyOf(reconKey: string): string {
  return reconKey.replace(/O$/, "");
}

export async function loadEscrowFromGl(reconKey: string, year: number, roster: EscrowRosterUnit[]): Promise<EscrowGlLoad> {
  const statementKey = statementKeyOf(reconKey);
  const empty = (status: EscrowGlStatus, through = 0): EscrowGlLoad => ({ status, through, statementKey, result: null });
  if (CASH_BASIS_PROPERTIES.has(statementKey)) return empty("cash-basis");

  const gl = await assembledGl(statementKey, year);
  if (!gl) return empty("no-gl");
  const through = actualsThrough(gl);
  const detail = await transactionDetail(statementKey, year);
  if (detail === "none" || detail === "lean") return empty("no-detail", through);

  const mapping = await getMapping(statementKey);
  const masks: { mask: string; cat: EscrowCategory }[] = [];
  for (const sec of mapping?.sections ?? []) {
    if ((sec as any).role !== "reimbursement") continue;
    for (const l of sec.lines ?? []) {
      const b = basisForLine(l.label, l.mask);
      const cat: EscrowCategory | null = b === "cam" ? "cam" : b === "ret" ? "ret" : b === "other" ? "ins" : null;
      if (cat) masks.push({ mask: l.mask, cat });
    }
  }
  const categoryOf = (account: string): EscrowCategory | null => masks.find((m) => accountMatchesMask(m.mask, account))?.cat ?? null;

  const byAccount = await assembledTransactions(statementKey, year);
  const shared = await loadRentCheckShared();
  const dir = shared ? rollForMonth(shared, year, 12)?.dir ?? null : null;
  const unitOf = (account: string, t: { description: string; vendor?: string }) => {
    if (!dir) return null;
    const id = identifyTx(dir, account, t);
    // Only a suite the account or the charge names is evidence — never a
    // name-matched payer (the rent check's rule).
    return id.unit && id.via !== "payer" ? canonicalUnitRef(id.unit) : null;
  };

  const windows: Record<string, LeaseWindow> = {};
  for (const u of roster) {
    // A tenant billed by the quarter (Wawa @ 9510) pays no escrow — its
    // quarterly charges are its own reconciliation.
    if (isQuarterlyCharge(u.unitRef, u.name)) continue;
    windows[canonicalUnitRef(u.unitRef)] = leaseWindow(u.from, u.to, year);
  }
  const snow = await snowExclusionsFor(year);
  const result = escrowFromTransactions(byAccount as any, categoryOf, unitOf, windows,
    (unit, t) => isDirectSnowBill(snow[unit], year, t.month, `${t.description ?? ""} ${t.ref ?? ""}`));
  return { status: through >= 12 ? "ok" : "partial", through, statementKey, result };
}
