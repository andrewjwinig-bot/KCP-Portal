// The monthly rent-roll fix list, SENT (owner, 12/2026: "dont send it every
// time the rent roll is imported but just once a month"). The FIRST import of
// a month's roll that carries a person's properties — Harry's shopping centres
// and Korman Homes, Nancy's office buildings and The Office Works — checks the
// CURRENT roll for those properties (rollReview.ts) and emails them what to
// fix in Skyline, from Drew, Bcc Drew. Recorded per month per person
// (`rentroll-fix-emails/<YYYY-MM>-<group>`) whether or not anything was found,
// so later imports that month send nothing. Only the newest month's roll —
// a backfill of an old month never sends.

import "server-only";
import { getJSON, storeJSON } from "@/lib/storage";
import { sendMailDetailed, VERIFIED_FROM } from "@/lib/mail";
import { PROPERTY_DEFS } from "@/lib/properties/data";
import { contactGroupOf } from "@/lib/suites/missingEmails";
import { isSharedSpace, OFFICE_WORKS_CODE } from "@/lib/officeWorks/offices";
import { LAFAYETTE_HILL_SUITES } from "@/lib/centers/designed/lafayetteHill";
import { BROOKWOOD_SUITES } from "@/lib/centers/designed/brookwood";
import { GRAYS_FERRY_SUITES } from "@/lib/centers/designed/graysFerry";
import { PARKWOOD_SUITES } from "@/lib/centers/designed/parkwood";
import { PARKWOOD_COMMONS_SUITES } from "@/lib/centers/designed/parkwoodCommons";
import type { DesignedSuite } from "@/lib/centers/designed/sync";
import { rollIssues, type ReviewContext, type ReviewGroup, type PropertyIssues } from "./rollReview";
import { REVIEW_PERSON, rollReviewEmail } from "./rollReviewEmail";

const PREFIX = "rentroll-fix-emails";
const FROM = `Drew Winig <${VERIFIED_FROM}>`;
const COPY_TO = (process.env.ROLL_REVIEW_COPY_TO ?? VERIFIED_FROM).trim();
const TO: Record<ReviewGroup, string> = {
  sc: (process.env.ROLL_REVIEW_SC_TO ?? "").trim() || REVIEW_PERSON.sc.email,
  office: (process.env.ROLL_REVIEW_OFFICE_TO ?? "").trim() || REVIEW_PERSON.office.email,
};

const DESIGNED_BY_CODE: Record<string, DesignedSuite[]> = {
  "9510": LAFAYETTE_HILL_SUITES, "2300": BROOKWOOD_SUITES, "4500": GRAYS_FERRY_SUITES,
  "7010": PARKWOOD_SUITES, "1100": PARKWOOD_COMMONS_SUITES,
};

/** Whose properties: Harry's retail + residential (Land too — Eastwick's
 *  9200 is retail), Nancy's office + The Office Works. */
export function reviewGroupOf(code: string): ReviewGroup | null {
  const g = contactGroupOf(code);
  if (g) return g;
  const def = PROPERTY_DEFS.find((p) => p.id === code);
  return def?.type === "Land" ? "sc" : null;
}

export function reviewContext(month: string, group: ReviewGroup): ReviewContext {
  const storefronts: Record<string, string[][]> = {};
  for (const [code, suites] of Object.entries(DESIGNED_BY_CODE)) {
    storefronts[code] = suites.filter((s) => (s.units?.length ?? 0) > 1).map((s) => s.units!);
  }
  return {
    month, group, groupOf: reviewGroupOf, storefronts,
    nameOf: (code) => PROPERTY_DEFS.find((p) => p.id === code)?.name ?? code,
    // Month to month: The Office Works' offices and Korman Homes' apartments.
    noDateChecks: (code) => code === OFFICE_WORKS_CODE || PROPERTY_DEFS.find((p) => p.id === code)?.type === "Residential",
    isCommon: (code, suite, name) => code === OFFICE_WORKS_CODE && isSharedSpace(suite, name),
  };
}

type Roll = { properties?: { propertyCode: string; units?: any[] }[] } | null;
type Sent = {
  month: string; group: ReviewGroup; at: string; to: string | null; items: number; error?: string;
  /** Property codes already checked this month — a later import carrying
   *  others of the person's properties (Korman Homes in its own file) is
   *  checked for those alone. A record from before this field covered all. */
  codes?: string[];
};

/** More than 40% of the suites checked (and over 15 items) flagged at once is
 *  the check misreading the roll, not the roll — never sent to the person. */
export function rollReviewLooksWrong(items: number, suites: number): boolean {
  return items > 15 && items > suites * 0.4;
}

/** The first import of a month's roll emails each person whose properties it
 *  carries — once. `current` is the composed current roll (every property). */
export async function maybeSendRollReview(o: { month: string; importedCodes: string[]; current: Roll; isNewest: boolean }): Promise<Sent[]> {
  if (!o.isNewest || !o.current) return [];
  const groups = new Set(o.importedCodes.map((c) => reviewGroupOf(c.toUpperCase())).filter((g): g is ReviewGroup => !!g));
  const out: Sent[] = [];
  for (const group of groups) {
    const id = `${o.month}-${group}`;
    const prior = (await getJSON(PREFIX, id).catch(() => null)) as Sent | null;
    if (prior && !prior.error && !prior.codes) continue; // sent before per-property records: covered
    const done = new Set(prior && !prior.error ? prior.codes ?? [] : []);
    const fresh = o.importedCodes.map((c) => c.toUpperCase()).filter((c) => reviewGroupOf(c) === group && !done.has(c));
    if (!fresh.length) continue;
    const only = new Set(fresh);
    const props: PropertyIssues[] = rollIssues((o.current.properties ?? []).filter((p) => only.has(String(p.propertyCode ?? "").toUpperCase())), reviewContext(o.month, group));
    const items = props.reduce((a, p) => a + p.issues.length, 0);
    // A list this long is a reading problem, not the roll (12/17/26: dates
    // misread made 182 live leases "ended"). Held: it goes to Drew alone.
    const suites = (o.current.properties ?? []).filter((p) => only.has(String(p.propertyCode ?? "").toUpperCase()))
      .reduce((a, p) => a + (p.units ?? []).filter((u: any) => u?.unitRef && !u.amenity).length, 0);
    const held = rollReviewLooksWrong(items, suites);
    const rec: Sent = { month: o.month, group, at: new Date().toISOString(), to: prior?.to ?? null, items: (prior && !prior.error ? prior.items : 0) + items, codes: [...done, ...fresh] };
    if (items) {
      const mail = rollReviewEmail(group, o.month, props);
      const r = await sendMailDetailed({
        to: held ? COPY_TO : TO[group], from: FROM, bcc: held || COPY_TO === TO[group] ? undefined : COPY_TO,
        subject: held ? `HELD, not sent to ${REVIEW_PERSON[group].name} — ${mail.subject}` : mail.subject,
        htmlBody: mail.html, textBody: mail.text,
        headers: [{ Name: "Reply-To", Value: VERIFIED_FROM }],
      }).catch((e) => ({ ok: false, error: String(e?.message ?? e) } as any));
      if (r?.ok && held) { rec.to = COPY_TO; rec.error = `held: ${items} items for ${suites} suites`; rec.codes = [...done]; }
      else if (r?.ok) rec.to = TO[group];
      else { rec.error = r?.error ?? "not sent"; rec.codes = [...done]; }
    }
    await storeJSON(PREFIX, id, rec);
    out.push(rec);
  }
  return out;
}

// ── PREVIEW, THEN SEND (owner, 12/17/26: "can you send it to me first so i
// can review"). The month's list for each person, built from the CURRENT roll
// over every one of their properties, emailed to Drew alone; nothing is
// recorded. Once he has read it, `sendRollReviewNow` sends it to Harry /
// Nancy and records the month — even over a record already there (December's
// first send went out on misread dates).

export type RollReviewList = { group: ReviewGroup; person: string; items: number; suites: number; props: PropertyIssues[]; sent: Sent | null };

export async function rollReviewLists(month: string, current: Roll): Promise<RollReviewList[]> {
  const out: RollReviewList[] = [];
  for (const group of ["sc", "office"] as ReviewGroup[]) {
    const mine = (current?.properties ?? []).filter((p) => reviewGroupOf(String(p.propertyCode ?? "").toUpperCase()) === group);
    const props = rollIssues(mine, reviewContext(month, group));
    const suites = mine.reduce((a, p) => a + (p.units ?? []).filter((u: any) => u?.unitRef && !u.amenity).length, 0);
    const sent = (await getJSON(PREFIX, `${month}-${group}`).catch(() => null)) as Sent | null;
    out.push({ group, person: REVIEW_PERSON[group].name, items: props.reduce((a, p) => a + p.issues.length, 0), suites, props, sent });
  }
  return out;
}

/** Each person's list, to Drew only, marked PREVIEW. Records nothing. */
export async function previewRollReview(month: string, current: Roll): Promise<{ group: ReviewGroup; items: number; ok: boolean; error?: string }[]> {
  const lists = await rollReviewLists(month, current);
  const out = [];
  for (const l of lists) {
    if (!l.items) { out.push({ group: l.group, items: 0, ok: true }); continue; }
    const mail = rollReviewEmail(l.group, month, l.props);
    const r = await sendMailDetailed({
      to: COPY_TO, from: FROM,
      subject: `PREVIEW for ${l.person} — ${mail.subject}`,
      htmlBody: mail.html, textBody: mail.text,
      headers: [{ Name: "Reply-To", Value: VERIFIED_FROM }],
    }).catch((e) => ({ ok: false, error: String(e?.message ?? e) } as any));
    out.push({ group: l.group, items: l.items, ok: !!r?.ok, error: r?.ok ? undefined : r?.error ?? "not sent" });
  }
  return out;
}

/** Send one person's list now (after the preview), Bcc Drew, and record it. */
export async function sendRollReviewNow(month: string, group: ReviewGroup, current: Roll): Promise<{ ok: boolean; items: number; error?: string }> {
  const l = (await rollReviewLists(month, current)).find((x) => x.group === group)!;
  if (!l.items) return { ok: false, items: 0, error: "Nothing to fix" };
  const mail = rollReviewEmail(group, month, l.props);
  const r = await sendMailDetailed({
    to: TO[group], from: FROM, bcc: COPY_TO === TO[group] ? undefined : COPY_TO,
    subject: mail.subject, htmlBody: mail.html, textBody: mail.text,
    headers: [{ Name: "Reply-To", Value: VERIFIED_FROM }],
  }).catch((e) => ({ ok: false, error: String(e?.message ?? e) } as any));
  if (!r?.ok) return { ok: false, items: l.items, error: r?.error ?? "not sent" };
  const codes = (current?.properties ?? []).map((p) => String(p.propertyCode ?? "").toUpperCase()).filter((c) => reviewGroupOf(c) === group);
  await storeJSON(PREFIX, `${month}-${group}`, { month, group, at: new Date().toISOString(), to: TO[group], items: l.items, codes } satisfies Sent);
  return { ok: true, items: l.items };
}
