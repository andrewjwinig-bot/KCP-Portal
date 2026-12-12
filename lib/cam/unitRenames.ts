// A SUITE RE-ADDRESSED AFTER ITS RECONCILIATION WAS KEYED. The recon roster
// still carries the old unit ref while the rent roll (and every statement,
// U&O and budget row since) carries the new one, so the two never met: the
// budget read the recon tenant as a recovery-only row with no rent, and the
// real suite as "not on the reconciliation".
//
// North Inc (WIC) at Parkwood: the First Amendment to Lease (1/16/2025)
// changed the Premises from 12349-12351 Academy Road to 12347 — "to address an
// inconsistency with the address associated with utilities". The 2025 recon
// roster keeps 7010-12349 (that year's statement went out under it); the
// budget reads it as 7010-12347.
//
// Read-side only: nothing stored is rewritten. Pure, client-safe.

export const RENAMED_UNITS: Record<string, string> = {
  "7010-12349": "7010-12347",
};

const canon = (s: string) => String(s ?? "").trim().toUpperCase();

/** The unit's current ref — the rent roll's — for one keyed under an old address. */
export const currentUnitRef = (ref: string): string => RENAMED_UNITS[canon(ref)] ?? ref;
