// THE LEASE'S OWN AREA, where a reconciliation keyed a different one.
//
// A tenant whose share is its Leasable Area over the centre's (not a
// stipulated %) pays on the area its LEASE states. Where the reconciliation
// the budget reads was keyed on another figure, the budget re-bases that
// tenant's shares on the lease's area (`withLeaseArea`, the 2027 estimates);
// a reconciliation already sent is never changed. Each entry cites the lease.
// Pure, client-safe; pinned by leaseArea.test.ts.

export type LeaseArea = {
  /** The Premises' area as the lease states it. */
  sqft: number;
  /** The reconciliation that was keyed on another figure, and that figure. */
  recon: { year: number; sqft: number };
  /** Where in the lease, and what it says. */
  source: string;
};

export const LEASE_AREA: Record<string, LeaseArea> = {
  // North Inc (WIC) at Parkwood — owner, 12/17/26. The lease (Fundamental
  // Lease Provisions, item 8) gives "approximately 3,839 rentable square
  // feet", as the rent roll does; CAM (§6.05), taxes (§5.03) and insurance
  // (§7.04) are each the Premises' Leasable Area over the centre's — no
  // stipulated share. The 2025 reconciliation was keyed on 3,845 SF.
  "7010-12347": {
    sqft: 3839,
    recon: { year: 2025, sqft: 3845 },
    source: "Lease item 8: approximately 3,839 rentable SF; CAM, taxes and insurance by Leasable Area (§6.05, §5.03, §7.04), no stipulated share",
  },
};

const canon = (s: string) => String(s ?? "").trim().toUpperCase();

export const leaseAreaFor = (unitRef: string): LeaseArea | null => LEASE_AREA[canon(unitRef)] ?? null;

/** A recon tenant re-based on its lease's area: every SF-derived share and
 *  amount due scaled by lease SF ÷ the recon's SF. Unchanged where the lease
 *  is not listed or the recon already used its area. */
export function withLeaseArea<T extends { unitRef: string; sqft: number; camPrs: number; insPrs: number; retPrs: number; camDue: number; insDue: number; retDue: number }>(t: T): T {
  const l = leaseAreaFor(t.unitRef);
  if (!l || !(t.sqft > 0) || Math.abs(l.sqft - t.sqft) < 0.5) return t;
  const f = l.sqft / t.sqft;
  return { ...t, sqft: l.sqft, camPrs: t.camPrs * f, insPrs: t.insPrs * f, retPrs: t.retPrs * f,
    camDue: t.camDue * f, insDue: t.insDue * f, retDue: t.retDue * f };
}
