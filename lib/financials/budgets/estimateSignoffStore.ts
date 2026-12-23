// Sign-offs on the estimate review (`estimateReview.ts`): who looked at a
// tenant's exceptions (or accepted a tie-out gap), when, and on WHICH figures
// (`fp`). ONE DOCUMENT PER SIGN-OFF
// (`budget-estimate-signoffs/<year>-<CODE>/<key>`) — two people signing
// different tenants at once must never overwrite each other. A sign-off whose
// figures a tenant's estimate has since moved from (`signedFigures.ts`) no
// longer counts; it is kept as history.

import "server-only";
import { deleteJSON, listJSON, storeJSON } from "@/lib/storage";
import type { Signoff, Signoffs } from "./estimateReview";

const ROOT = "budget-estimate-signoffs";
const prefixFor = (year: number, code: string) => `${ROOT}/${year}-${code.toUpperCase()}`;
const idFor = (key: string) => key.toUpperCase().replace(/[^A-Z0-9_-]/g, "_");

type Doc = Signoff & { key: string };

export async function getSignoffs(year: number, code: string): Promise<Signoffs> {
  const docs = (await listJSON(prefixFor(year, code), { fresh: true }).catch(() => [])) as Doc[];
  const out: Signoffs = {};
  for (const d of docs) if (d?.key && d.fp) out[d.key] = { fp: d.fp, by: d.by, at: d.at, ...(d.note ? { note: d.note } : {}), ...(d.figures?.length ? { figures: d.figures } : {}) };
  return out;
}

export async function setSignoff(year: number, code: string, key: string, s: Signoff | null): Promise<void> {
  if (s) await storeJSON(prefixFor(year, code), idFor(key), { key, ...s });
  else await deleteJSON(prefixFor(year, code), idFor(key));
}
