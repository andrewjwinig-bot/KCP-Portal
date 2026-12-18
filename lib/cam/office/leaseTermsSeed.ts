// Office tenants' CAM / RET terms READ FROM THEIR LEASES, for tenants who have
// no reconciliation yet (a new lease) — the methodology review shows them and
// the next year's reconciliation starts from them. Each cites the lease. A
// figure keyed on the unit page later still wins.
//
// Read 12/17/26 from the executed leases in Data\Shared\Properties\Business
// Parks\<building>\Tenants\<tenant>\LEASE (owner: "all the office leases are in
// here … Business Parks").

export type OfficeLeaseTerms = {
  proRataPct: number;
  baseYear: number;
  /** §5.02(b): variable costs grossed up to 95% occupancy. */
  grossUp: boolean;
  /** "in any category" = the stop is line by line (false = on the total). */
  aggregateBaseYear: boolean;
  /** Terms the recon must apply that no field carries. */
  notes: string[];
  source: string;
};

export const OFFICE_LEASE_TERMS: Record<string, OfficeLeaseTerms> = {
  // Salem Financial, Building 6 Suite 500 — lease 11/4/2025 (executed copy is
  // a scan; terms from the final clean draft, Basic Lease Provisions 8, 13–15).
  "4060-500": {
    proRataPct: 18.02, baseYear: 2026, grossUp: true, aggregateBaseYear: false,
    notes: [
      "Base tax year resets DOWN automatically if an appeal lowers taxes below the base (§5.01) — Building 6's 2027 value was reduced on appeal",
      "Base-year snow may be averaged over 3 years (§5.02(a))",
    ],
    source: "Lease 11/4/2025, Basic Lease Provisions 8 (18,474 RSF), 13–15; §5.01–5.02",
  },
  // CIMPLIFI LLC, Building 8 Suite 221 — lease 11/19/2025 (executed).
  "4080-221": {
    proRataPct: 2.84, baseYear: 2026, grossUp: true, aggregateBaseYear: false,
    notes: [
      "Management fee in Operating Costs capped at 4% of gross Rent (§5.02(a))",
      "Base tax year resets DOWN automatically if an appeal lowers taxes below the base (§5.01) — Building 8's 2027 value was reduced on appeal",
      "Base-year snow may be averaged over 3 years (§5.02(a))",
    ],
    source: "Lease 11/19/2025 (executed), Basic Lease Provisions 8 (3,449 RSF), 13–15; §5.01–5.02",
  },
};
