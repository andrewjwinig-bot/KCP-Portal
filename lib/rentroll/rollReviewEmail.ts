// The monthly rent-roll fix list as an email (rollReview.ts finds the items):
// the portal's own look, a section per property, each suite a row — the
// tenant (a link to its unit page), the suite and what to fix. Pure.

import { portalEmail } from "@/lib/email/portalEmail";
import type { PropertyIssues, ReviewGroup } from "./rollReview";

export const REVIEW_PERSON: Record<ReviewGroup, { name: string; email: string }> = {
  sc: { name: "Harry", email: "hfeldman@kormancommercial.com" },
  office: { name: "Nancy", email: "nfox@kormancommercial.com" },
};

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
export const monthLabel = (ym: string) => { const [y, m] = ym.split("-").map(Number); return `${MONTHS[m - 1]} ${y}`; };

export function rollReviewEmail(group: ReviewGroup, month: string, props: PropertyIssues[]) {
  const n = props.reduce((a, p) => a + p.issues.length, 0);
  const label = monthLabel(month);
  const items = `${n} item${n === 1 ? "" : "s"}`;
  return portalEmail({
    subject: `${label} Rent Roll — ${items} to fix in Skyline`,
    eyebrow: "Rent Roll Check",
    title: `${items} to fix in Skyline`,
    lead: `Hi ${REVIEW_PERSON[group].name} — going through the ${label} rent roll, these look off. Can you fix them in Skyline?`,
    leadBold: `${label} rent roll`,
    rows: [],
    sections: props.map((p) => ({
      title: `${p.code} · ${p.name}`,
      count: `${p.issues.length}`,
      items: p.issues.map((i) => ({ title: i.tenant, sub: i.text, meta: i.unitRef, path: `/units/${encodeURIComponent(i.unitRef)}` })),
    })),
    link: { label: "Open the Rent Roll", path: "/rentroll" },
    footer: `Checked on the first ${label} rent roll import · sent once a month`,
  });
}
