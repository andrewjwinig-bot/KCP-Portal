// INVOICES WAY OFF THEIR NORMAL HOLD THE AUTOMATIC SEND (owner, 12/3/26: "flag
// specific ones that look way way way off or should be reviewed first" — after
// a re-import sent 30 invoices nobody expected; "you have enough data here to
// generally know what a normal cycle and flow looks like … be an extra set of
// eyes").
//
// Every hold before this one (more than one new month, prior-period charges, a
// thin month, a possible duplicate) was added after the incident it stops. This
// one doesn't know WHY a send is wrong — it only knows each building's own
// recent invoices and what a send usually looks like, so it catches the failure
// nobody has seen yet:
//   - a building billed far above its usual invoice: 3× its median AND $5,000
//     more (median of up to its last 6 sends — robust to one big month);
//   - a building with under 3 sends on record billed $10,000 or more;
//   - many more invoices than a send usually carries (not in a December send,
//     which bills every held balance on purpose);
//   - a total far above a usual send's (2× and $15,000 more; not December).
// It flags; a person decides. The invoicer's own Send still sends (the confirm
// names them). Pure — pinned by outliers.test.ts.

export type BilledLine = { code: string; name: string; amount: number };
export type PastSend = { period: string; sentAt: string; byProperty: BilledLine[] };

export type OutlierInvoice = { code: string; name: string; amount: number; usual: number | null; sends: number; reason: string };
export type SendOutliers = { invoices: OutlierInvoice[]; batch: string[] };

export const OUTLIER_TIMES = 3;
export const OUTLIER_OVER_DOLLARS = 5_000;
export const NEW_BUILDING_DOLLARS = 10_000;
const HISTORY_SENDS = 6;

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
const money = (n: number) => "$" + Math.round(n).toLocaleString("en-US");

export function sendOutliers(current: BilledLine[], history: PastSend[], opts: { december?: boolean } = {}): SendOutliers {
  const recent = [...history].sort((a, b) => b.sentAt.localeCompare(a.sentAt));
  const invoices: OutlierInvoice[] = [];
  for (const b of current) {
    if (!(b.amount > 0)) continue;
    const past = recent
      .map((h) => h.byProperty.find((x) => x.code === b.code)?.amount ?? 0)
      .filter((a) => a > 0)
      .slice(0, HISTORY_SENDS);
    if (past.length < 3) {
      if (b.amount >= NEW_BUILDING_DOLLARS) {
        const onRecord = past.length
          ? `only ${past.length} earlier invoice${past.length === 1 ? "" : "s"} on record`
          : "no earlier invoice on record";
        invoices.push({ code: b.code, name: b.name, amount: b.amount, usual: past.length ? median(past) : null, sends: past.length,
          reason: `${money(b.amount)} — ${onRecord}` });
      }
      continue;
    }
    const usual = median(past);
    if (b.amount >= usual * OUTLIER_TIMES && b.amount - usual >= OUTLIER_OVER_DOLLARS) {
      invoices.push({ code: b.code, name: b.name, amount: b.amount, usual, sends: past.length,
        reason: `${money(b.amount)} — usually ~${money(usual)} (${(b.amount / usual).toFixed(1)}×)` });
    }
  }
  invoices.sort((x, y) => (y.amount - (y.usual ?? 0)) - (x.amount - (x.usual ?? 0)));

  const batch: string[] = [];
  const lastSends = recent.slice(0, HISTORY_SENDS).filter((h) => h.byProperty.some((x) => x.amount > 0));
  if (!opts.december && lastSends.length >= 3) {
    const n = current.filter((b) => b.amount > 0).length;
    const usualN = median(lastSends.map((h) => h.byProperty.filter((x) => x.amount > 0).length));
    if (n >= usualN * 1.5 && n - usualN >= 8) batch.push(`${n} invoices — a send usually carries ~${Math.round(usualN)}`);
    const total = current.reduce((s, b) => s + Math.max(0, b.amount), 0);
    const usualTotal = median(lastSends.map((h) => h.byProperty.reduce((s, x) => s + Math.max(0, x.amount), 0)));
    if (total >= usualTotal * 2 && total - usualTotal >= 15_000) batch.push(`${money(total)} in all — a send usually totals ~${money(usualTotal)}`);
  }
  return { invoices, batch };
}

/** One line for a hold — the batch notes, then the biggest three invoices. */
export function outlierSummary(o: SendOutliers): string | null {
  const parts = [...o.batch];
  if (o.invoices.length) {
    const named = o.invoices.slice(0, 3).map((i) => `${i.code} ${i.reason}`).join("; ");
    const more = o.invoices.length > 3 ? `; +${o.invoices.length - 3} more` : "";
    parts.push(`${o.invoices.length} invoice${o.invoices.length === 1 ? "" : "s"} far above normal: ${named}${more}`);
  }
  return parts.length ? parts.join(" · ") : null;
}
