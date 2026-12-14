// THE INSURANCE PROGRAM IN FORCE — carriers, policy numbers, limits,
// premiums, the policies outside the Howden program, the lenders who need
// evidence of it, and what is still open (owner, 12/14/26: "make sure all
// current insurance info is somewhere in the portal").
//
// Read off the documents themselves, filed under
// Data\Accounting\!2026 Year End\Insurance Renewal 2026-2027:
//   - Howden's Binder Transmittal (LIK Management Inc., 11/1/26 – 11/1/27) —
//     every line, carrier, policy number, limit and premium below;
//   - the Liberty Bank certificates (ACORD 25 / 28) of 11/16/26 — the
//     property deductibles and sublimits, the GL limits;
//   - the Lloyd's excess flood policy, its endorsement and invoice;
//   - Erie's commercial fleet invoice (auto).
// The per-property premium split is NOT repeated here — it is
// `INSURANCE_PREMIUMS` (lib/financials/budgets/insuranceRenewal.ts), which the
// budgets already read.
//
// Pure and client-safe. A new policy year is one more entry in `PROGRAMS`;
// an open item that is done is removed (or marked `done`), never left stale.

export type Policy = {
  line: string;
  carrier: string;
  /** The carrier group the paper belongs to, when it is not obvious. */
  group?: string;
  policyNo: string;
  limit: string;
  deductible?: string;
  premium: number;
  /** Howden's base commission rate, as the transmittal discloses it. */
  commissionPct: number;
  /** Wholesaler / MGA the broker placed it through. */
  via?: string;
  insured?: string;
  note?: string;
};

export type OtherPolicy = {
  line: string;
  carrier: string;
  policyNo: string | null;
  period: string;
  covers: string;
  premium: number | null;
  status: "in-force" | "pending";
  note?: string;
};

export type LenderItem = {
  lender: string;
  property: string;
  /** Property code(s) the loan sits on. */
  codes: string[];
  loan?: string;
  contact?: string;
  status: "done" | "open";
  detail: string;
};

export type Contact = { name: string; role: string; phone?: string; email?: string };

export type Program = {
  policyYear: number;
  period: string;
  namedInsured: string;
  broker: string;
  bound: string;
  brokerContacts: Contact[];
  policies: Policy[];
  /** Howden's total base commission on the program (transmittal). */
  commission: number;
  property: { deductibles: [string, string][]; sublimits: [string, string][] };
  liability: [string, string][];
  other: OtherPolicy[];
  lenders: LenderItem[];
  open: { title: string; detail: string }[];
  /** Where the binders, certificates, invoices and applications are filed. */
  folder: string;
  folderUrl: string;
};

export const PROGRAMS: Record<number, Program> = {
  2026: {
    policyYear: 2026,
    period: "11/1/2026 – 11/1/2027",
    namedInsured: "LIK Management Inc.",
    broker: "Howden US Specialty, LLC",
    bound: "Bound 10/30/26 (Ginienne Santoro, all lines effective 11/1/26); binders delivered 11/13/26",
    brokerContacts: [
      { name: "Ginienne Santoro", role: "Senior Vice President, Account Executive", phone: "(203) 940-7721", email: "ginienne.santoro@howdengroup.com" },
      { name: "Cecilia Lawrence", role: "Associate Account Executive — certificates, invoices", phone: "(786) 575-2445", email: "cecilia.lawrence@howdengroup.com" },
      { name: "Douglas Sifert", role: "Howden", email: "douglas.sifert@howdengroup.com" },
    ],
    policies: [
      { line: "Property", carrier: "Sompo America Fire & Marine Insurance Co.", policyNo: "MPR30115899800",
        limit: "$230,721,053 per occurrence", deductible: "$10,000 AOP", premium: 198257, commissionPct: 15,
        note: "Blanket, replacement cost, special perils; binder revised 11/13/26" },
      { line: "General Liability", carrier: "Endurance Assurance Corp.", group: "Sompo",
        policyNo: "MGR30005111300", limit: "$1M occ / $2M agg / $10M policy agg", premium: 133742, commissionPct: 15 },
      { line: "Excess Liability ($15M xs Primary)", carrier: "Federal Insurance Co.", group: "Chubb",
        policyNo: "5674-87-26", limit: "$15,000,000", premium: 112500, commissionPct: 15,
        note: "Auto liability in the underlying schedule (revised binder 11/18/26)" },
      { line: "Excess Liability ($10M xs $15M)", carrier: "Travelers Property Casualty Co. of America",
        policyNo: "EX-D7169785-26-NF", limit: "$10,000,000", premium: 38500, commissionPct: 12, via: "Amwins" },
      { line: "Terrorism & Sabotage", carrier: "Evanston Insurance Co.", group: "Markel",
        policyNo: "DB0182A26MZA", limit: "$50M property / $2M liability", deductible: "$10,000", premium: 10500, commissionPct: 20 },
      { line: "Misc. Professional Liability", carrier: "Westchester Fire Insurance Co.", group: "Chubb",
        policyNo: "G24152339 017", limit: "$1,000,000", premium: 9640, commissionPct: 20 },
      { line: "Employment Practices & Third Party", carrier: "Zurich American Insurance Co.",
        policyNo: "MPL 1064734-09", limit: "$1,000,000", premium: 5394, commissionPct: 15 },
      { line: "Crime / Kidnap, Ransom & Extortion", carrier: "Federal Insurance Co.", group: "Chubb",
        policyNo: "J06372922", limit: "$1M / $2M", premium: 4673, commissionPct: 15, insured: "The Korman Co." },
      { line: "Condo Assn. Mgmt. Liability / Crime", carrier: "Travelers Casualty & Surety Co. of America",
        policyNo: "106050568", limit: "$1M / $500K", premium: 2830, commissionPct: 15, insured: "Neshaminy III Condominium" },
      { line: "Workers' Comp / Employers Liability", carrier: "Sompo America Insurance Co.",
        policyNo: "MWR30115899600", limit: "Statutory / $1M / $1M / $1M", premium: 2495, commissionPct: 7.5 },
      { line: "Cyber", carrier: "At-Bay Specialty Insurance Co.", policyNo: "AB-6630994-01",
        limit: "$2,000,000 aggregate", premium: 2332, commissionPct: 15, via: "INSUREtrust" },
      { line: "Fiduciary Liability", carrier: "Federal Insurance Co.", group: "Chubb",
        policyNo: "J06372582", limit: "$1,000,000", premium: 1920, commissionPct: 15 },
    ],
    commission: 78082.03,
    property: {
      deductibles: [
        ["All other perils", "$10,000"],
        ["Earth movement", "$25,000 per occurrence"],
        ["Flood", "$25,000"],
        ["Flood — Special Flood Hazard Area", "$250,000 any one occurrence"],
        ["Flood — Moderate Flood Hazard Area", "$250,000 any one occurrence"],
        ["Terrorism (Evanston)", "$10,000 per occurrence"],
      ],
      sublimits: [
        ["Real & personal property", "$212,786,040"],
        ["Business income", "$17,935,013"],
        ["Flood", "$25,000,000 annual aggregate"],
        ["Special Flood Hazard Area", "$2,500,000 annual aggregate"],
        ["Moderate Flood Hazard Area", "$2,500,000 annual aggregate"],
      ],
    },
    liability: [
      ["Each occurrence", "$1,000,000"],
      ["Damage to rented premises", "$1,000,000"],
      ["Medical expense (any one person)", "$10,000"],
      ["Personal & advertising injury", "$1,000,000"],
      ["General aggregate (per location)", "$2,000,000"],
      ["Products – completed operations", "$2,000,000"],
    ],
    other: [
      { line: "Excess Flood", carrier: "Certain Underwriters at Lloyd's", policyNo: "DNF002326",
        period: "9/9/2026 – 9/9/2027", covers: "14-22 N Main St, Ambler (Butler & Main)", premium: 2771.78,
        status: "in-force", note: "$2,526 premium + tax / fees; endorsed 10/9/26 to name Butler & Main / LIK and the 14-22 N Main location" },
      { line: "Federal Flood (NFIP)", carrier: "NFIP", policyNo: null, period: "In force",
        covers: "14-22 N Main St, Ambler (Butler & Main)", premium: null, status: "in-force",
        note: "Brings the $250,000 Sompo flood deductible down to $1,250 at this building" },
      { line: "Federal Flood (NFIP)", carrier: "Selective (NFIP)", policyNo: null, period: "Quoted 11/18/26",
        covers: "9-19 W Butler Pike, Ambler (Butler & Main)", premium: 2735, status: "pending",
        note: "Added at Alison's request (10/30/26), about $2,735 a year; coverage starts 30 days after payment" },
      { line: "Commercial Auto (Fleet)", carrier: "Erie Insurance Exchange", policyNo: "Q052840019",
        period: "Annual — last invoice due 4/28/2026", covers: "LIK Management Inc. vehicles", premium: 21091,
        status: "in-force", note: "Agent: Mackley Insurance, Blue Bell — (215) 676-6616" },
    ],
    lenders: [
      { lender: "Liberty Bank", property: "Grays Ferry Shopping Center", codes: ["4500"], loan: "XXXX083528",
        contact: "Donna Higgins, Escrow & Insurance — (860) 704-2123, LibertyEscrow@Liberty-Bank.com",
        status: "done", detail: "26-27 certificates sent 11/16/26; lender-placed hazard on 2815 and 3001R Grays Ferry Ave cancelled" },
      { lender: "Liberty Bank", property: "Brookwood Shopping Center", codes: ["2300"], loan: "XXXX592736",
        contact: "Donna Higgins, Escrow & Insurance", status: "done",
        detail: "26-27 certificates sent 11/16/26; lender-placed hazard on 1847 / 1861 Street Rd cancelled" },
      { lender: "Liberty Bank", property: "Neshaminy Interplex (NI LLC), JV III, Parkwood", codes: ["4000", "3600", "7010"],
        status: "open", detail: "Howden asked Liberty 11/16/26 whether Donna Higgins is also the contact for these loans — no certificates on record yet" },
      { lender: "ICA / M&T Realty Capital", property: "Butler & Main (Ambler Station)", codes: ["9000"], loan: "460-2261852",
        contact: "Kathy Detwiler, M&T Realty Capital — (610) 535-6388", status: "open",
        detail: "Confirm the servicer has the 26-27 property and flood evidence" },
      { lender: "M&T Bank", property: "KH Bellaire", codes: ["9800"],
        contact: "Emily Cook, Wilmington Trust (M&T) — ecook@wilmingtontrust.com; or mycoverageinfo.com",
        status: "open", detail: "Proof of insurance requested 12/3/26; Howden to send to Emily Cook — confirm received" },
    ],
    open: [
      { title: "Pay the NFIP policy for 9-19 W Butler Pike",
        detail: "Selective quote of 11/18/26 (customer.myselectiveflood.com/paybill). Coverage starts 30 days after payment; until then the $250,000 Sompo flood deductible applies there." },
      { title: "Liberty Bank certificates — Neshaminy, JV III, Parkwood",
        detail: "Confirm the Liberty contact and that the 26-27 certificates reached them." },
      { title: "M&T proof of insurance — Bellaire",
        detail: "Confirm Emily Cook (Wilmington Trust) received it." },
      { title: "Policies to follow the binders",
        detail: "Howden sends each carrier's policy as issued (Markel terrorism and Lloyd's flood are in), plus a formal Schedule of Insurance." },
    ],
    folder: "Data\\Accounting\\!2026 Year End\\Insurance Renewal 2026-2027",
    folderUrl: "https://kormancommercial.sharepoint.com/sites/KormanCommercialProperties/Shared%20Documents/Data/Accounting/!2026%20Year%20End/Insurance%20Renewal%202026-2027",
  },
};

/** The program in force on a date (a policy year runs 11/1 – 11/1). */
export function programInForce(on: Date = new Date()): Program | null {
  const y = on.getMonth() >= 10 ? on.getFullYear() : on.getFullYear() - 1;
  return PROGRAMS[y] ?? null;
}

export const programPremium = (p: Program) => p.policies.reduce((s, x) => s + x.premium, 0);
