/**
 * Possible duplicate check requests (owner: "its hard for me to know if its
 * like right or not"). The import already skips an exact copy
 * (`requestFingerprint`); this looks wider, for the SAME CHECK keyed twice a
 * little differently — the description reworded, a line split, the sheet
 * saved again a few days later:
 *
 *   same vendor (Skyline # or, without one, the name) AND the same total to
 *   the cent AND (an invoice number in common OR dated within a week).
 *
 * Two different invoices to the same vendor for the same monthly amount
 * (a contract, rent) are a month apart and carry different invoice numbers,
 * so they are not flagged. Pure — the page and its test call it.
 */
import type { CheckRequest } from "./types";

export const DUPLICATE_WINDOW_DAYS = 7;

const squash = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "");

function vendorKey(r: Pick<CheckRequest, "vendorCode" | "vendorName">): string {
  return r.vendorCode.trim() ? r.vendorCode.trim().toUpperCase() : squash(r.vendorName);
}

function invoices(r: Pick<CheckRequest, "lines">): Set<string> {
  const out = new Set<string>();
  for (const l of r.lines) {
    const v = squash(l.invoice ?? "");
    if (v && v.length >= 3) out.add(v);
  }
  return out;
}

const dayMs = (iso: string) => Date.parse(iso.slice(0, 10) + "T12:00:00Z");

export type DuplicateGroup = { ids: string[]; reason: string };

export function possibleDuplicates(list: CheckRequest[]): DuplicateGroup[] {
  const buckets = new Map<string, CheckRequest[]>();
  for (const r of list) {
    const cents = Math.round(r.total * 100);
    const v = vendorKey(r);
    if (!cents || !v) continue;
    const k = `${v}|${cents}`;
    (buckets.get(k) ?? buckets.set(k, []).get(k)!).push(r);
  }
  const groups: DuplicateGroup[] = [];
  for (const rs of buckets.values()) {
    if (rs.length < 2) continue;
    // Union-find over the pairs that match, so A~B and B~C read as one group.
    const parent = rs.map((_, i) => i);
    const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
    const inv = rs.map(invoices);
    for (let i = 0; i < rs.length; i++) {
      for (let j = i + 1; j < rs.length; j++) {
        const shared = [...inv[i]].some((x) => inv[j].has(x));
        const days = Math.abs(dayMs(rs[i].createdAt) - dayMs(rs[j].createdAt)) / 86_400_000;
        if (!shared && !(days <= DUPLICATE_WINDOW_DAYS)) continue;
        const a = find(i), b = find(j);
        if (a !== b) parent[b] = a;
      }
    }
    const byRoot = new Map<number, number[]>();
    rs.forEach((_, i) => { const root = find(i); (byRoot.get(root) ?? byRoot.set(root, []).get(root)!).push(i); });
    for (const idx of byRoot.values()) {
      if (idx.length < 2) continue;
      const shared = idx.some((i, n) => idx.slice(n + 1).some((j) => [...inv[i]].some((x) => inv[j].has(x))));
      const days = idx.map((i) => dayMs(rs[i].createdAt));
      const span = Math.round((Math.max(...days) - Math.min(...days)) / 86_400_000);
      groups.push({
        ids: idx.map((i) => rs[i].id),
        reason: shared ? "Same vendor, amount and invoice number"
          : `Same vendor and amount, ${span === 0 ? "same day" : `${span} day${span === 1 ? "" : "s"} apart`}`,
      });
    }
  }
  return groups;
}

export type DuplicatePlanGroup = { keep: string; remove: string[]; reason: string };

/**
 * Which request in each group stays and which go (owner: "just delete the
 * duplicates"). Only an imported PAST record is ever removed — a request
 * made in the portal (pending or sent to AvidXchange) is never touched. In
 * a group the portal request stays if there is one, else the past record
 * imported first (then the earliest dated). A group of portal requests only
 * removes nothing.
 */
export function duplicatePlan(list: CheckRequest[]): DuplicatePlanGroup[] {
  const byId = new Map(list.map((r) => [r.id, r]));
  const rank = (r: CheckRequest) => [r.status === "past" ? 1 : 0, r.importedFrom?.at ?? r.createdAt, r.createdAt, r.id] as const;
  const cmp = (a: CheckRequest, b: CheckRequest) => {
    const x = rank(a), y = rank(b);
    for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return x[i] < y[i] ? -1 : 1;
    return 0;
  };
  const out: DuplicatePlanGroup[] = [];
  for (const g of possibleDuplicates(list)) {
    const rs = g.ids.map((id) => byId.get(id)!).sort(cmp);
    const remove = rs.slice(1).filter((r) => r.status === "past").map((r) => r.id);
    if (remove.length) out.push({ keep: rs[0].id, remove, reason: g.reason });
  }
  return out;
}
