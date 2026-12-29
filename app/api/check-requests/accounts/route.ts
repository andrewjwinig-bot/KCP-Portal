// The chart a check request codes to: every account any imported GL names
// (codes are the same at every property — mergeAccountNames), each marked
// `used` when the entity's own GL carries it, so the form's account search
// offers the entity's accounts first. Gated with /api/check-requests.

import { NextResponse } from "next/server";
import { listGls, mergeAccountNames } from "@/lib/financials/operating-statements/statementStore";
import { statementCodeOf } from "@/lib/financials/budgets/books";
import type { AccountOption } from "@/lib/checkRequests/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;

type Meta = Awaited<ReturnType<typeof listGls>>;
let cache: { at: number; gls: Meta } | null = null;

export async function GET(req: Request) {
  const entity = (new URL(req.url).searchParams.get("entity") ?? "").trim().toUpperCase();
  if (!cache || Date.now() - cache.at > 10 * 60_000) cache = { at: Date.now(), gls: await listGls() };
  const gls = cache.gls;
  const names = mergeAccountNames(gls);
  const key = entity ? statementCodeOf(entity) : "";
  const used = new Set<string>();
  for (const g of gls) if (key && (g.key === key || g.key === entity)) for (const a of Object.keys(g.names ?? {})) used.add(a);
  const accounts: AccountOption[] = Object.entries(names)
    .filter(([a]) => /^\d{4}-\d{4}$/.test(a))
    .map(([account, name]) => ({ account, name, used: used.has(account) }))
    .sort((a, b) => a.account.localeCompare(b.account));
  return NextResponse.json({ accounts });
}
