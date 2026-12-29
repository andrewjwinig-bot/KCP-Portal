// WHY A FLAG WAS DISMISSED (owner, 12/2026: "I'm doing everything so
// inefficient by asking you to fix things one at a time"). Every dismissal on
// the statement or Flags to Investigate carries one of these reasons, so the
// wrong flags can be read IN BULK and fixed by RULE — one "Paid by the lender"
// on Bensalem would have cleared every escrow-paid tax flag at once. Client-
// safe: the picker and the route read the same list.

export type DismissReasonId =
  | "wrong"        // the flag is simply wrong — the rule misread the books
  | "elsewhere"    // posted / paid somewhere else: lender escrow, the fund, another entity
  | "arrangement"  // how this property or tenant is billed: quarterly, cash basis, lease terms
  | "timing"       // will post or catch up next month
  | "fine"         // real, but expected — nothing to do
  | "fixed";       // corrected in Skyline

export const DISMISS_REASONS: { id: DismissReasonId; label: string; hint: string }[] = [
  { id: "wrong", label: "Flag is wrong", hint: "The books are right — the check misread them" },
  { id: "elsewhere", label: "Posted elsewhere", hint: "Lender escrow, the fund, another entity or account" },
  { id: "arrangement", label: "How it's billed", hint: "Quarterly, cash basis, lease terms" },
  { id: "timing", label: "Timing", hint: "Will post or catch up next month" },
  { id: "fine", label: "Real but fine", hint: "Expected — nothing to do" },
  { id: "fixed", label: "Fixed in Skyline", hint: "Corrected — clears on the next GL import" },
];

export const isDismissReason = (v: unknown): v is DismissReasonId =>
  typeof v === "string" && DISMISS_REASONS.some((r) => r.id === v);

export const dismissReasonLabel = (id: string | undefined): string =>
  DISMISS_REASONS.find((r) => r.id === id)?.label ?? "No reason given";

/** One dismissal as kept for the audit — what was flagged, and why it went. */
export type DismissLogEntry = {
  key: string; year: number; period: number; lineKey: string;
  reason: DismissReasonId | null; note?: string; flag?: string;
  by?: string; at: string;
};

/** Clean a client's dismissal body into a log entry (never trusts lengths). */
export function cleanDismissEntry(body: Record<string, unknown>, by: string | null, now: Date): DismissLogEntry | null {
  const { key, year, period, lineKey } = body;
  if (!key || !year || !period || !lineKey) return null;
  const text = (v: unknown, max: number) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : undefined);
  return {
    key: String(key), year: Number(year), period: Number(period), lineKey: String(lineKey),
    reason: isDismissReason(body.reason) ? body.reason : null,
    ...(text(body.note, 500) ? { note: text(body.note, 500) } : {}),
    ...(text(body.flag, 600) ? { flag: text(body.flag, 600) } : {}),
    ...(by ? { by } : {}),
    at: now.toISOString(),
  };
}

/** Tally dismissals by reason and by property — the audit's first read. */
export function summarizeDismissals(log: DismissLogEntry[]): {
  total: number; byReason: Record<string, number>; byProperty: Record<string, number>;
} {
  const byReason: Record<string, number> = {};
  const byProperty: Record<string, number> = {};
  for (const e of log) {
    const r = e.reason ?? "none";
    byReason[r] = (byReason[r] ?? 0) + 1;
    byProperty[e.key] = (byProperty[e.key] ?? 0) + 1;
  }
  return { total: log.length, byReason, byProperty };
}
