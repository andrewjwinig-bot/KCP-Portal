// The signed-in user, server-side, for the budget routes that check who is
// saving (leasing calls, typed months). Unsigned outside production so local
// development works without a login.

import "server-only";
import { cookies } from "next/headers";
import { SITE_COOKIE, verifySiteToken } from "@/lib/site-auth";
import { ALL_USERS, actingUser, type UserId } from "@/lib/users";
import { ACTIVE_USER_COOKIE } from "@/lib/ui/firstPaint";

export async function budgetUser(): Promise<UserId | null> {
  const secret = process.env.SITE_AUTH_SECRET;
  if (!secret) return process.env.NODE_ENV !== "production" ? "admin" : null;
  try {
    const id = await verifySiteToken((await cookies()).get(SITE_COOKIE)?.value, secret);
    return id && (ALL_USERS as readonly string[]).includes(id) ? (id as UserId) : null;
  } catch { return null; }
}

/** The profile the signed-in user is acting as — the switcher's choice for
 *  admin / Drew (`actingUser`), else themselves. For stamping WHO did a thing. */
export async function actingAsUser(): Promise<UserId | null> {
  const me = await budgetUser();
  if (!me) return null;
  try {
    const raw = (await cookies()).get(ACTIVE_USER_COOKIE)?.value;
    return actingUser(me, raw ? decodeURIComponent(raw) : null);
  } catch { return me; }
}
