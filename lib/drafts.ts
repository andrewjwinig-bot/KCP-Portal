// Pages still in DRAFT (owner, 12/2026: "move Prepaids, Bank Recs, Phila U&O
// to one drafts page since these pages are still drafts"). They come off their
// sidebar groups and are reached from ONE "Drafts" item (/drafts), which lists
// the ones a person can open. A page that is finished is removed from this
// list and put back in its sidebar group. Client-safe.

export type DraftPage = {
  label: string;
  href: string;
  /** The sidebar nav key that used to show the page. */
  navKey: string;
  description: string;
  /** What is left before it is finished, in a few words. */
  status: string;
};

export const DRAFT_PAGES: DraftPage[] = [
  {
    label: "Prepaids",
    href: "/financials/prepaids",
    navKey: "prepaids",
    description: "Real estate tax and insurance bills amortized over the months they cover, with the Skyline import that books them.",
    status: "Tie-outs being checked against the GL",
  },
  {
    label: "Bank Recs",
    href: "/bank-rec",
    navKey: "bank-rec-tracker",
    description: "Marie's monthly bank reconciliations, account by account, read from the month's folder.",
    status: "Being checked against Marie's process",
  },
  {
    label: "Phila U&O",
    href: "/uo-tax",
    navKey: "uo-tax",
    description: "Philadelphia Use & Occupancy returns off the rent roll, the delinquent review and the payment JE.",
    status: "Emails paused until launch",
  },
];

export const DRAFTS_PAGE = "/drafts";

export const isDraftPath = (pathname: string) =>
  DRAFT_PAGES.some((d) => pathname === d.href || pathname.startsWith(d.href + "/"));
