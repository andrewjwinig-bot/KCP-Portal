// Quarterly CAM/RET billing for tenants billed by quarter rather than at
// year-end (currently Wawa @ Shops of Lafayette Hill, 9510). It renders on the
// CAM/RET Reconciliation page as its own dropdown entry below the parent
// property — almost a pseudo-property.
//
// Staff manually enter each quarter's eligible CAM expenses and the RET, plus
// what's been billed/paid; the tenant's lease share is applied per quarter and
// the YTD balance auto-backs-out the billed/paid YTD (due YTD − billed YTD).
// Pure + client-safe; storage lives in quarterlyStore.ts.

import { signatureFor, signatureHtml, signatureText } from "@/lib/emailSignature";

export const QUARTERS = ["Q1", "Q2", "Q3", "Q4"] as const;
export type Quarter = typeof QUARTERS[number];

export type QuarterlyBillingDef = {
  /** Dropdown key (synthetic propertyCode), e.g. "9510-WAWA-Q". */
  key: string;
  /** The real recon property this sits under, e.g. "9510". */
  parentProperty: string;
  /** The tenant's unit ref, e.g. "9510-406". */
  unitRef: string;
  name: string;
  /** Dropdown label shown under the parent property. */
  label: string;
  /** Lease share % (e.g. 21 for Wawa). */
  sharePct: number;
  /** Occupancy fraction (0–1). */
  occPct: number;
  /** Management fee % on the CAM subtotal (0 for Wawa). Display + total. */
  mgmtFeePct: number;
  /** Eligible CAM cost line labels (the editable rows), workbook order. */
  camLines: string[];
  /** CAM line label → GL account, so each quarter's eligible cost is pulled
   *  live from the parent property's GL (the "Working Trial Balance"). */
  camAccounts: Record<string, string>;
  /** GL account carrying real estate taxes. */
  retAccount: string;
  years: number[];
  /** Who the quarter's statement is emailed to (owner: "Santiago … received
   *  the email"), and how the email names the store. */
  sendTo: string;
  /** "store #97 in Lafayette Hill, PA" — the email body's own wording. */
  storePhrase: string;
  /** "Wawa Store #97" — the subject and the PDF's heading. */
  storeName: string;
  /** The first quarter the portal sends ON ITS OWN when the GL for the
   *  quarter's last month is imported. Earlier quarters were emailed by hand
   *  before the portal sent them; they can still be sent from the page. */
  autoFrom: { year: number; quarter: Quarter };
  /** The first quarter the portal bills AT ALL. Every quarter before it was
   *  emailed by hand and reads as sent — never offered for a send, so an old
   *  year left open on the page cannot bill Wawa twice (11/2/26: Q3 2025 went
   *  out again from the portal; it had been sent by hand 10/29/25). */
  portalFrom: { year: number; quarter: Quarter };
};

/** A tenant billed CAM / RET by the quarter (Wawa at 9510): no monthly
 *  estimate and no year-end true-up — each quarter's statement is its bill.
 *  Client-safe (the budget's CAM Estimates card reads it). */
/** A charge belongs to a quarterly-billed tenant: by its unit ref, or — for a
 *  GL charge the roll cannot place — by the tenant's name on the parent
 *  property ("Wawa #97" at 9510). */
export function isQuarterlyCharge(unitRef: string | null | undefined, tenant: string | null | undefined): boolean {
  if (unitRef && isBilledQuarterly(unitRef)) return true;
  const ref = String(unitRef || "").toUpperCase();
  const who = String(tenant || "").toLowerCase();
  if (!who) return false;
  return Object.values(QUARTERLY_BILLINGS).some((d) =>
    who.includes(d.name.toLowerCase()) && (!ref || ref.startsWith(d.parentProperty.toUpperCase() + "-")));
}

export function isBilledQuarterly(unitRef: string): boolean {
  const ref = String(unitRef || "").toUpperCase();
  return Object.values(QUARTERLY_BILLINGS).some((d) => d.unitRef.toUpperCase() === ref);
}

/** Every year from the first through this one — the list never runs out. */
function yearsFrom(first: number): number[] {
  const out: number[] = [];
  for (let y = first; y <= new Date().getFullYear(); y++) out.push(y);
  return out;
}

export const QUARTERLY_BILLINGS: Record<string, QuarterlyBillingDef> = {
  "9510-WAWA-Q": {
    key: "9510-WAWA-Q",
    parentProperty: "9510",
    unitRef: "9510-406",
    name: "Wawa",
    label: "9510 — Shops of Lafayette Hill — Wawa",
    sharePct: 21,
    occPct: 1,
    mgmtFeePct: 0,
    // Wawa's eligible CAM lines (no Parking Lot Cap Ex — Wawa excludes it),
    // labels + GL accounts per the CAM/RET billing workbook.
    camLines: [
      "Building Maintenance",
      "Maintenance Salaries",
      "Parking Lot Sweeping/Cleaning",
      "Parking Lot Maintenance/Repairs",
      "Trash Removal",
      "Snow Removal",
      "Landscaping",
      "Security",
      "Utilities",
      "Liability Insurance",
    ],
    camAccounts: {
      "Building Maintenance": "6220-8502",
      "Maintenance Salaries": "6030-8502",
      "Parking Lot Sweeping/Cleaning": "6330-8502",
      "Parking Lot Maintenance/Repairs": "6360-8502",
      "Trash Removal": "6270-8502",
      "Snow Removal": "6370-8502",
      "Landscaping": "6380-8502",
      "Security": "6350-8502",
      "Utilities": "6120-8502",
      "Liability Insurance": "6510-8502",
    },
    retAccount: "6410-8502",
    years: yearsFrom(2025),
    sendTo: "santiago.betancourt@wawa.com",
    storePhrase: "store #97 in Lafayette Hill, PA",
    storeName: "Wawa Store #97",
    // Q1 and Q2 2026 went out by hand; Q3 2026 is sent from the page once its
    // figures are checked (the July parking-lot charge); Q4 on is automatic.
    autoFrom: { year: 2026, quarter: "Q4" },
    portalFrom: { year: 2026, quarter: "Q3" },
  },
};

// Finalized per-cell figures that override the raw GL auto-pull — for items
// backed out of a quarter (excluded charges) that the GL still carries. Keyed
// "<key>-<year>"; layered between the GL auto value and any staff manual edit.
// (Source: the quarter's CAM/RET billing workbook.)
export const QUARTERLY_OVERRIDE_SEED: Record<string, QuarterlyData> = {
  "9510-WAWA-Q-2026": {
    camCosts: {
      "Building Maintenance": { Q1: 7255 },
      "Maintenance Salaries": { Q1: 2227 },
      "Parking Lot Sweeping/Cleaning": { Q1: 3900 },
      "Parking Lot Maintenance/Repairs": { Q1: 100 },
      "Trash Removal": { Q1: 7499 },
      "Snow Removal": { Q1: 46431 },
      "Landscaping": { Q1: 0 },
      "Security": { Q1: 720 },
      "Utilities": { Q1: 1539 },
      "Liability Insurance": { Q1: 9219 },
    },
    retCosts: { Q1: 7976 },
    billed: {},
  },
};

/** The 1-based months that make up a quarter. */
export function quarterMonths(q: Quarter): number[] {
  const i = QUARTERS.indexOf(q);
  return [i * 3 + 1, i * 3 + 2, i * 3 + 3];
}

/** Build the auto (GL-sourced) quarterly figures from the parent property's GL
 *  monthly nets: each CAM line's account summed per quarter (posted months
 *  only), plus RET. Quarters with no posted months read $0. */
export function autoQuarterlyFromGl(
  def: QuarterlyBillingDef,
  monthly: Record<string, number[]>,
  maxPostedMonth: number,
): QuarterlyData {
  const sumQ = (account: string, q: Quarter): number => {
    const nets = monthly[account] ?? [];
    let s = 0;
    for (const mo of quarterMonths(q)) if (mo <= maxPostedMonth) s += nets[mo - 1] || 0;
    return Math.round(s);
  };
  const camCosts: QuarterlyData["camCosts"] = {};
  for (const label of def.camLines) {
    const acct = def.camAccounts[label];
    if (!acct) continue;
    const row: Partial<Record<Quarter, number>> = {};
    for (const q of QUARTERS) { const v = sumQ(acct, q); if (v) row[q] = v; }
    if (Object.keys(row).length) camCosts[label] = row;
  }
  const retCosts: Partial<Record<Quarter, number>> = {};
  for (const q of QUARTERS) { const v = sumQ(def.retAccount, q); if (v) retCosts[q] = v; }
  return { camCosts, retCosts, billed: {} };
}

/** Effective figures = manual override per cell, else the GL auto value. Billed
 *  is manual only (it comes from Skyline billing, not the GL). */
export function mergeQuarterly(auto: QuarterlyData, manual: QuarterlyData): QuarterlyData {
  const camCosts: QuarterlyData["camCosts"] = {};
  const labels = new Set([...Object.keys(auto.camCosts), ...Object.keys(manual.camCosts)]);
  for (const label of labels) {
    const row: Partial<Record<Quarter, number>> = { ...(auto.camCosts[label] ?? {}) };
    for (const q of QUARTERS) { const m = manual.camCosts[label]?.[q]; if (m != null) row[q] = m; }
    camCosts[label] = row;
  }
  const retCosts: Partial<Record<Quarter, number>> = { ...auto.retCosts };
  for (const q of QUARTERS) { const m = manual.retCosts[q]; if (m != null) retCosts[q] = m; }
  return { camCosts, retCosts, billed: { ...manual.billed } };
}

export function availableQuarterly(): Array<{ key: string; parentProperty: string; label: string; years: number[] }> {
  return Object.values(QUARTERLY_BILLINGS).map((d) => ({
    key: d.key, parentProperty: d.parentProperty, label: d.label, years: d.years,
  }));
}

/** Manually-entered quarterly figures. Sparse — only filled cells stored. */
export type QuarterlyData = {
  /** CAM cost line label → quarter → $. */
  camCosts: Record<string, Partial<Record<Quarter, number>>>;
  /** RET cost → quarter → $. */
  retCosts: Partial<Record<Quarter, number>>;
  /** Amount billed / paid → quarter → $ (backed out of the due). */
  billed: Partial<Record<Quarter, number>>;
};

export function emptyQuarterlyData(): QuarterlyData {
  return { camCosts: {}, retCosts: {}, billed: {} };
}

export type QuarterlyComputed = {
  camCostByQ: Record<Quarter, number>;
  retCostByQ: Record<Quarter, number>;
  camDueByQ: Record<Quarter, number>;
  retDueByQ: Record<Quarter, number>;
  dueByQ: Record<Quarter, number>;
  billedByQ: Record<Quarter, number>;
  camCostYtd: number;
  retCostYtd: number;
  camDueYtd: number;
  retDueYtd: number;
  dueYtd: number;
  billedYtd: number;
  /** due YTD − billed/paid YTD (positive = still owed). */
  balanceYtd: number;
};

const zero = (): Record<Quarter, number> => ({ Q1: 0, Q2: 0, Q3: 0, Q4: 0 });

export function computeQuarterly(def: QuarterlyBillingDef, data: QuarterlyData): QuarterlyComputed {
  const share = def.sharePct / 100;
  const occ = def.occPct;
  const camCostByQ = zero(), retCostByQ = zero(), camDueByQ = zero(),
    retDueByQ = zero(), dueByQ = zero(), billedByQ = zero();
  for (const q of QUARTERS) {
    let camCost = 0;
    for (const label of def.camLines) camCost += data.camCosts[label]?.[q] ?? 0;
    camCostByQ[q] = camCost;
    retCostByQ[q] = data.retCosts[q] ?? 0;
    camDueByQ[q] = share * camCost * occ;
    retDueByQ[q] = share * retCostByQ[q] * occ;
    dueByQ[q] = camDueByQ[q] + retDueByQ[q];
    billedByQ[q] = data.billed[q] ?? 0;
  }
  const sum = (m: Record<Quarter, number>) => QUARTERS.reduce((a, q) => a + m[q], 0);
  const dueYtd = sum(dueByQ);
  const billedYtd = sum(billedByQ);
  return {
    camCostByQ, retCostByQ, camDueByQ, retDueByQ, dueByQ, billedByQ,
    camCostYtd: sum(camCostByQ), retCostYtd: sum(retCostByQ),
    camDueYtd: sum(camDueByQ), retDueYtd: sum(retDueByQ),
    dueYtd, billedYtd, balanceYtd: dueYtd - billedYtd,
  };
}

// ── Sending the quarter ──────────────────────────────────────────────────────

/** The quarter's last month (1-based) — its GL being imported is the trigger. */
export const quarterLastMonth = (q: Quarter): number => (QUARTERS.indexOf(q) + 1) * 3;

/** When the quarter's statement is DUE to the tenant: the last day of the
 *  month after the quarter closes (Q3 → Oct 31), as the Task Tracker's
 *  "LHSC Wawa Quarterly CAM" reads it. ISO date. */
export function quarterDueISO(year: number, q: Quarter): string {
  const m = quarterLastMonth(q) + 1; // 1-based month after the quarter (13 = next January)
  const y = m > 12 ? year + 1 : year;
  const mm = m > 12 ? 1 : m;
  const last = new Date(Date.UTC(y, mm, 0)).getUTCDate();
  return `${y}-${String(mm).padStart(2, "0")}-${String(last).padStart(2, "0")}`;
}

/** The quarter has closed (the day after its last month) as of `todayISO`. */
export function quarterClosed(year: number, q: Quarter, todayISO: string): boolean {
  const m = quarterLastMonth(q);
  const next = m === 12 ? `${year + 1}-01-01` : `${year}-${String(m + 1).padStart(2, "0")}-01`;
  return todayISO >= next;
}

/** Every month of the quarter is posted in the GL. */
export const quarterPosted = (q: Quarter, maxPostedMonth: number): boolean => maxPostedMonth >= quarterLastMonth(q);

const ORDINAL: Record<Quarter, string> = { Q1: "first", Q2: "second", Q3: "third", Q4: "fourth" };

/** The email, in the owner's own wording (as sent by hand before the portal did). */
export function quarterlyEmail(def: QuarterlyBillingDef, q: Quarter, year: number, signer: string) {
  const first = def.sendTo.split("@")[0].split(/[._]/)[0];
  const hello = first ? first[0].toUpperCase() + first.slice(1).toLowerCase() : "";
  const sig = signatureFor(signer);
  const paras = [`Hi ${hello},`, `I hope you are doing well. Attached is the ${ORDINAL[q]} quarter’s CAM and TAX amounts for ${def.storePhrase}.`, "Thank you,"];
  const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  return {
    subject: `${q} ${year} CAM and Tax — ${def.storeName}, Lafayette Hill, PA`,
    // Signed with the company signature (name, office, phone, logo).
    textBody: [paras[0], "", paras[1], "", paras[2], signatureText(sig)].join("\n"),
    htmlBody: `<div style="font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.55;color:#111827">${paras.map((p) => `<p style="margin:0 0 14px">${esc(p)}</p>`).join("")}${signatureHtml(sig)}</div>`,
    attachmentName: `${def.storeName.replace(/[^A-Za-z0-9]+/g, "_")}_${q}_${year}_CAM_and_Tax.pdf`,
  };
}

/** The quarter was billed by hand, before the portal sent any. */
export function isBeforePortal(def: QuarterlyBillingDef, year: number, q: Quarter): boolean {
  if (year !== def.portalFrom.year) return year < def.portalFrom.year;
  return QUARTERS.indexOf(q) < QUARTERS.indexOf(def.portalFrom.quarter);
}

/** The quarter is on or after the first one sent automatically. */
export function isAutoQuarter(def: QuarterlyBillingDef, year: number, q: Quarter): boolean {
  if (year !== def.autoFrom.year) return year > def.autoFrom.year;
  return QUARTERS.indexOf(q) >= QUARTERS.indexOf(def.autoFrom.quarter);
}

/** A cost line that jumped — what holds an automatic send for a look first,
 *  as an Allocated split that doesn't tie is held. The same quarter LAST year
 *  is the comparison (snow lands in Q1 every year, so a Q1 snow bill is not a
 *  spike); with no prior year, the year's other posted quarters. Over both
 *  $5,000 and 2× the comparison. 9510's July 2026 parking-lot charge
 *  ($21,750, probably capital — which Wawa's lease excludes) is the shape. */
export const SPIKE_MIN_DOLLARS = 5000;

/** Lines that land in some quarters and not others by nature — judged only
 *  against the same quarter last year, never against the other quarters. */
const SEASONAL = /snow|landscap|real estate tax/i;

export type QuarterSpike = { label: string; amount: number; typical: number; basis: "last year" | "other quarters" | "none" };

export function quarterSpikes(
  def: QuarterlyBillingDef,
  data: QuarterlyData,
  q: Quarter,
  prior: QuarterlyData | null,
  postedQuarters: Quarter[],
): QuarterSpike[] {
  const out: QuarterSpike[] = [];
  const rows: { label: string; now: Partial<Record<Quarter, number>>; then?: Partial<Record<Quarter, number>> }[] = [
    ...def.camLines.map((label) => ({ label, now: data.camCosts[label] ?? {}, then: prior?.camCosts[label] })),
    { label: "Real Estate Taxes", now: data.retCosts, then: prior?.retCosts },
  ];
  for (const r of rows) {
    const amount = r.now[q] ?? 0;
    if (amount < SPIKE_MIN_DOLLARS) continue;
    let typical: number | null = null;
    let basis: QuarterSpike["basis"] = "none";
    if (prior) { typical = r.then?.[q] ?? 0; basis = "last year"; }
    else if (!SEASONAL.test(r.label)) {
      const others = postedQuarters.filter((x) => x !== q).map((x) => r.now[x] ?? 0);
      if (others.length) { typical = others.reduce((a, b) => a + b, 0) / others.length; basis = "other quarters"; }
    }
    if (typical == null) continue;
    if (amount > 2 * typical && amount - typical >= SPIKE_MIN_DOLLARS) out.push({ label: r.label, amount, typical: Math.round(typical), basis });
  }
  return out;
}
