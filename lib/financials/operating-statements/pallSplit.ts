// A Detailed General Ledger run for MANY properties at once — Skyline's "PALL"
// property list (owner: "could I import all the detail general ledgers in one
// file … rather than running each property individually?").
//
// The export is one property after another, each running its accounts from
// 0110-0000 up, but Crystal prints the "Property/Company : …" header ONCE, on
// the first page: every later property is just the next run of accounts. The
// same quirk as the Credit Balance report (`resolveAgingProperties`). So:
//
//   1. SPLIT where the account number goes back down (a new property starts).
//   2. IDENTIFY each section by EVIDENCE, never by position:
//      - its opening balances against the month-end balances the portal already
//        holds for each property (`balanceFingerprint`) — to the cent, across
//        every account, which no two properties share;
//      - the codes in its own activity (`activityCodes`): unit refs on the
//        charges ("RNT to 3610-101"), and our own invoice numbers
//        (PR / AE / TU / CC + property + MMYY);
//      - the first section only: the header Crystal did print.
//      Evidence that disagrees, or two sections claiming one property, leaves
//      the section UNPLACED and says so — never a guess.
//   3. Each placed section becomes a single-property GL (the original preamble
//      with its Property/Company line rewritten), so it goes through exactly
//      the import a one-property file does.
//
// Pure (no I/O); pinned by `pallSplit.test.ts`.

type Cell = string | number | boolean | Date | null | undefined;
export type Row = Cell[];

const ACCOUNT_RE = /^\d{4}-\d{4}$/;
const INVOICE_WEIGHT = 5;
const PROPERTY_LINE_RE = /Property\/Company\s*:/;

/** The account a row opens (its header row), else null. */
function accountOf(row: Row): string | null {
  for (let c = 0; c < Math.min(row.length, 4); c++) {
    const v = row[c];
    if (typeof v === "string" && ACCOUNT_RE.test(v.trim())) return v.trim();
  }
  return null;
}

export type PallSection = {
  /** 0-based position in the file. */
  index: number;
  /** Row the section's first account opens on (for the import report). */
  firstRow: number;
  /** The section's own rows (no preamble). */
  rows: Row[];
  /** Accounts the section lists. */
  accounts: number;
};

export type PallSplit = { preamble: Row[]; sections: PallSection[] };

/** Cut a GL into its property sections. One section = a normal single-property
 *  file; two or more = a multi-property export. */
export function splitPall(rows: Row[]): PallSplit {
  const firstAcct = rows.findIndex((r) => accountOf(r) !== null);
  if (firstAcct < 0) return { preamble: rows, sections: [] };
  const preamble = rows.slice(0, firstAcct);
  const starts: number[] = [];
  let prev = "";
  for (let i = firstAcct; i < rows.length; i++) {
    const a = accountOf(rows[i]);
    if (!a) continue;
    if (!starts.length || a < prev) starts.push(i);
    prev = a;
  }
  const sections = starts.map((s, k) => {
    const end = k + 1 < starts.length ? starts[k + 1] : rows.length;
    const body = rows.slice(s, end);
    return { index: k, firstRow: s, rows: body, accounts: body.filter((r) => accountOf(r) !== null).length };
  });
  return { preamble, sections };
}

/** The code the file's one printed header names ("0300"), else null. */
export function headerCode(preamble: Row[]): string | null {
  for (const r of preamble) for (const v of r) {
    if (typeof v !== "string" || !PROPERTY_LINE_RE.test(v)) continue;
    const m = v.match(/Property\/Company\s*:\s*([A-Za-z0-9]+)/);
    if (m) return m[1];
  }
  return null;
}

/** A section as a single-property file: the preamble with its Property/Company
 *  line naming THIS property, then the section's rows. */
export function sectionAsFile(preamble: Row[], section: PallSection, code: string, name: string): Row[] {
  const head = preamble.map((r) => r.map((v) => (typeof v === "string" && PROPERTY_LINE_RE.test(v) ? `Property/Company : ${code} - ${name}` : v)));
  return [...head, ...section.rows];
}

/** Property codes a section's own activity names, with how often: unit refs on
 *  its charges ("RNT to 3610-101", "40A0-A") and our invoice numbers
 *  ("PR080009262", "AE45000726"). An account number ("0110-0000") is not one. */
export function activityCodes(rows: Row[]): Map<string, number> {
  const out = new Map<string, number>();
  const add = (c: string) => out.set(c, (out.get(c) ?? 0) + 1);
  for (const r of rows) {
    for (const v of r) {
      if (typeof v !== "string") continue;
      const unit = /\b(\d{4}|\d{2}[A-C]0)-([A-Z0-9]{1,6})\b/g;
      let m: RegExpExecArray | null;
      while ((m = unit.exec(v))) {
        if (/^\d{4}$/.test(m[2])) continue;           // an account number, not a suite
        add(m[1]);
      }
      // Our own invoice number is billed TO this property — it outweighs a
      // suite ref, which can name a landlord (2010 pays rent on 4080-400).
      const inv = v.trim().match(/^(?:PR|AE|TU|CC)(\d{2}[0-9A-C]0)\d{4}/);
      if (inv) for (let k = 0; k < INVOICE_WEIGHT; k++) add(inv[1]);
    }
  }
  return out;
}

/** Account → balance at the END of `throughMonth` (0 = the year's opening),
 *  from a stored GL: its opening plus its monthly nets. */
export function balancesThrough(gl: { beginning?: Record<string, number>; monthly: Record<string, number[]>; coverageStartMonth?: number }, throughMonth: number): Record<string, number> | null {
  // The stored opening is the balance at the START of the earliest file the
  // portal holds (`coverageStartMonth`), not necessarily January's. Before
  // that month the portal cannot know the balance — read as unknown, never as
  // a mismatch (a Jan–Nov PALL was refused for 4050–4070, 12/3/26, against an
  // opening from a file that began later in the year).
  const start = Math.max(1, gl.coverageStartMonth ?? 1);
  if (throughMonth < start - 1) return null;
  const out: Record<string, number> = {};
  const accts = new Set([...Object.keys(gl.beginning ?? {}), ...Object.keys(gl.monthly)]);
  for (const a of accts) {
    let v = gl.beginning?.[a] ?? 0;
    const m = gl.monthly[a];
    if (m) for (let i = start - 1; i < throughMonth; i++) v += m[i] ?? 0;
    out[a] = Math.round(v * 100) / 100;
  }
  return out;
}

/** How a section's opening balances compare with a property's month-end ones:
 *  accounts carrying a balance ($1+) on either side that both list, and how
 *  many agree to the cent. */
export function balanceFingerprint(opening: Record<string, number>, stored: Record<string, number>): { compared: number; matched: number } {
  let compared = 0, matched = 0;
  for (const [a, v] of Object.entries(opening)) {
    if (!(a in stored)) continue;
    const s = stored[a];
    if (Math.abs(v) < 1 && Math.abs(s) < 1) continue;
    compared++;
    if (Math.abs(v - s) < 0.011) matched++;
  }
  return { compared, matched };
}

export type Placement = {
  index: number;
  key: string | null;
  /** What placed it — or, unplaced, why not. */
  how: "balances" | "activity" | "header" | null;
  note: string;
};

export type SectionEvidence = {
  index: number;
  /** Opening balances the section printed. */
  opening: Record<string, number>;
  activity: Map<string, number>;
  /** The section's own monthly nets (account → 12 months). */
  monthly?: Record<string, number[]>;
  /** The property codes its payments were made FOR (`paidForCodes`). */
  paidFor?: Map<string, number>;
};

/** The property a transaction was made FOR: Skyline prints it right after the
 *  offset account on a fund's payment rows ("PMT. GT SK 0110-0000 3620") — the
 *  fund shell pays its buildings' bills. Counted per code. */
export function paidForCodes(rows: Row[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const r of rows) {
    // The row's words from column 2 on, empty cells skipped and a cell holding
    // several words split ("PMT. GT SK 0110-0000 3640" can be one cell or
    // several, with blank columns between), so the layout does not matter.
    const words: string[] = [];
    for (let c = 2; c < r.length; c++) {
      const v = r[c];
      if (typeof v === "number") { if (Number.isInteger(v)) words.push(String(v)); else words.push("#"); }
      else if (typeof v === "string") words.push(...v.trim().split(/\s+/).filter(Boolean));
    }
    const at = words.findIndex((w) => ACCOUNT_RE.test(w));
    if (at < 0) continue;
    const code = words[at + 1] ?? "";
    if (/^(?=.*\d)[0-9A-Z]{4}[A-Z]?$/.test(code)) out.set(code, (out.get(code) ?? 0) + 1);
  }
  return out;
}

/** A FUND'S OWN LEDGER, from a funds export (12/3/26: JV III's section of
 *  "11 PFUNDS" went unplaced two imports running — a shell is quiet, so its
 *  balances and activity give too little to match, and it names no suite). Its
 *  payments are made for its buildings: two or more of ONE fund's buildings,
 *  ≥90% of its coded payments and 10+ of them. Only ONE section may claim a fund. */
export function fundBy(paidFor: Map<string, number> | undefined, funds: Record<string, string[]>): { fund: string; members: string[] } | null {
  if (!paidFor?.size) return null;
  const total = [...paidFor.values()].reduce((a, b) => a + b, 0);
  const hits: { fund: string; members: string[] }[] = [];
  for (const [fund, members] of Object.entries(funds)) {
    const seen = members.filter((m) => (paidFor.get(m) ?? 0) >= 3);
    const n = members.reduce((s, m) => s + (paidFor.get(m) ?? 0), 0);
    if (seen.length >= 2 && n >= 10 && n >= total * 0.9) hits.push({ fund, members: seen });
  }
  return hits.length === 1 ? hits[0] : null;
}

/** How a section's MONTHLY ACTIVITY compares with what the portal holds for a
 *  property, over the months both cover: (account, month) cells carrying $1+
 *  on either side, and how many agree to the cent. A reclass or a late entry
 *  moves a few cells; the rest still match — so a year-to-date file placed by
 *  this stays placed after the books were adjusted, where an opening balance
 *  moved by a prior-year adjustment does not. */
export function activityFingerprint(section: Record<string, number[]>, stored: Record<string, number[]>, months: number[]): { compared: number; matched: number } {
  let compared = 0, matched = 0;
  for (const [a, nets] of Object.entries(section)) {
    const st = stored[a];
    if (!st) continue;
    for (const m of months) {
      const v = nets?.[m - 1] ?? 0, w = st[m - 1] ?? 0;
      if (Math.abs(v) < 1 && Math.abs(w) < 1) continue;
      compared++;
      if (Math.abs(v - w) < 0.011) matched++;
    }
  }
  return { compared, matched };
}

/**
 * Place each section. `candidates` = every statement key with the balances the
 * portal holds for it at the month before the file starts (null = no GL on file,
 * so only activity can place it). `resolve` maps a code to a statement key.
 */
export function placeSections(
  sections: SectionEvidence[],
  candidates: { key: string; balances: Record<string, number> | null; monthly?: Record<string, number[]> | null; months?: number[] }[],
  resolve: (code: string) => string | null,
  firstHeader: string | null,
  /** Fund shell → its buildings. Read ONLY on a funds export (its header names a
   *  Skyline fund code, F…), where a section paying one fund's buildings' bills
   *  is that fund's own ledger (`fundBy`). */
  funds?: Record<string, string[]>,
): Placement[] {
  const placed = placeSectionsCore(sections, candidates, resolve, firstHeader);
  if (!funds || !firstHeader || !/^F[A-Z]/.test(firstHeader)) return placed;
  const taken = new Set(placed.filter((p) => p.key).map((p) => p.key!));
  const claims = new Map<string, number[]>();
  const found = new Map<number, { fund: string; members: string[] }>();
  const refused = new Map<number, string>();
  for (const p of placed) {
    if (p.key) continue;
    const s = sections.find((x) => x.index === p.index)!;
    const f = fundBy(s.paidFor, funds);
    if (!f || taken.has(f.fund)) continue;
    // Balances on file that plainly disagree still refuse it.
    const bal = candidates.find((c) => c.key === f.fund)?.balances;
    if (bal) {
      const fp = balanceFingerprint(s.opening, bal);
      if (fp.compared >= 2 && fp.matched < fp.compared * 0.5) { refused.set(p.index, `${f.fund}'s balances on file disagree (${fp.matched} of ${fp.compared})`); continue; }
    }
    found.set(p.index, f);
    claims.set(f.fund, [...(claims.get(f.fund) ?? []), p.index]);
  }
  return placed.map((p) => {
    const f = found.get(p.index);
    if (!f || claims.get(f.fund)!.length !== 1) {
      if (p.key) return p;
      // Say what its payments were for, so a miss explains itself in the log.
      const paid = [...(sections.find((x) => x.index === p.index)?.paidFor ?? new Map<string, number>())].sort((a, b) => b[1] - a[1]).slice(0, 6);
      const why = refused.get(p.index);
      return paid.length ? { ...p, note: `${p.note}; its payments are for ${paid.map(([c, n]) => `${c}×${n}`).join(", ")}${why ? ` — ${why}` : ""}` } : p;
    }
    return { index: p.index, key: f.fund, how: "activity" as const, note: `its payments are made for ${f.members.join(", ")} — ${f.fund}'s buildings` };
  });
}

function placeSectionsCore(
  sections: SectionEvidence[],
  candidates: { key: string; balances: Record<string, number> | null; monthly?: Record<string, number[]> | null; months?: number[] }[],
  resolve: (code: string) => string | null,
  firstHeader: string | null,
): Placement[] {
  const out: Placement[] = sections.map((s) => {
    // Activity cells: the candidate whose stored months agree with this
    // section's, if decisive (5+ cells, 60%+ of what it could compare, and
    // clearly ahead of the next).
    const byCells = (() => {
      if (!s.monthly) return null;
      const sc = candidates
        .filter((c) => c.monthly && c.months?.length)
        .map((c) => ({ key: c.key, ...activityFingerprint(s.monthly!, c.monthly!, c.months!) }))
        .sort((a, b) => b.matched - a.matched);
      const [b, n] = sc;
      return b && b.matched >= 5 && b.matched >= b.compared * 0.6 && (!n || n.matched * 2 <= b.matched) ? b : null;
    })();
    // Balances: the candidate that agrees on the most accounts, if it is
    // decisive (most of what it could compare, ≥2 accounts, and clearly ahead).
    const scored = candidates
      .filter((c) => c.balances)
      .map((c) => ({ key: c.key, ...balanceFingerprint(s.opening, c.balances!) }))
      .sort((a, b) => b.matched - a.matched);
    const [best, second] = scored;
    const byBalance = best && best.matched >= 2 && best.matched >= best.compared * 0.8 && (!second || second.matched * 2 <= best.matched) ? best : null;

    // Activity: the code its own charges and invoices name most, if decisive.
    const codes = [...s.activity].map(([c, n]) => ({ key: resolve(c), n })).filter((x): x is { key: string; n: number } => !!x.key);
    const tally = new Map<string, number>();
    for (const c of codes) tally.set(c.key, (tally.get(c.key) ?? 0) + c.n);
    const ranked = [...tally].sort((a, b) => b[1] - a[1]);
    const byActivity = ranked[0] && ranked[0][1] >= 3 && (!ranked[1] || ranked[1][1] * 2 <= ranked[0][1]) ? ranked[0][0] : null;

    const byHeader = s.index === 0 && firstHeader ? resolve(firstHeader) : null;

    // Balances to the cent are near-proof and win over activity; the printed
    // header is proof too, so the two must agree. Activity alone places a
    // section only when nothing else speaks.
    const strong = [byBalance?.key, byHeader, byCells?.key].filter((k): k is string => !!k);
    if (new Set(strong).size > 1) {
      return { index: s.index, key: null, how: null, note: `the evidence disagrees (${[...new Set(strong)].join(" / ")})` };
    }
    const key = strong[0] ?? byActivity;
    if (!key) {
      const note = s.index === 0 && firstHeader && !byHeader ? `the header names ${firstHeader}, which has no operating statement` : "nothing in it names the property";
      return { index: s.index, key: null, how: null, note };
    }
    // Its charges can name a neighbour (a parent paying a subsidiary's card
    // bill). Where the portal holds that property's balances and they plainly
    // do not match, the charges are not enough.
    if (!byBalance && !byHeader && !byCells) {
      const fp = scored.find((c) => c.key === key);
      if (fp && fp.compared >= 2 && fp.matched < fp.compared * 0.5) {
        return { index: s.index, key: null, how: null, note: `its charges name ${key}, but its balances do not match ${key}'s` };
      }
    }
    if (!byBalance && byHeader && byActivity && byActivity !== byHeader) {
      return { index: s.index, key: null, how: null, note: `the evidence disagrees (${byHeader} / ${byActivity})` };
    }
    const how = byBalance ? "balances" : byHeader ? "header" : byCells ? "balances" : "activity";
    const note = byBalance
      ? `opening balances match ${byBalance.matched} of ${byBalance.compared} accounts`
      : byHeader ? "named in the report header"
      : byCells ? `its monthly activity matches ${byCells.matched} of ${byCells.compared} amounts the portal holds for ${key}`
      : `its charges name ${key} ${tally.get(key)} times`;
    return { index: s.index, key, how, note };
  });

  // One property, one section. Two sections claiming one property: if exactly
  // one of them is placed by its BALANCES it keeps it (the other only named it
  // in its charges — 2000's G&A ledger names the properties it bills);
  // otherwise neither is placed.
  const byKey = new Map<string, Placement[]>();
  for (const p of out) if (p.key) byKey.set(p.key, [...(byKey.get(p.key) ?? []), p]);
  const first = out.map((p) => {
    const rivals = p.key ? byKey.get(p.key)! : [];
    if (rivals.length <= 1) return p;
    const proven = rivals.filter((r) => r.how === "balances");
    if (proven.length === 1 && proven[0] === p) return p;
    return { ...p, key: null, how: null, note: `two sections look like ${p.key}` };
  });

  // Second pass, over what is left: a section whose balances agree with ONE
  // property nobody else took. The first pass asks for 2+ accounts and 80% —
  // a quiet property (one cash account) or a busy clearing ledger with a few
  // late postings to the prior month fell short and went unplaced, though no
  // other property came close (2000 and 9860, October 2026).
  const taken = new Set(first.filter((p) => p.key).map((p) => p.key!));
  const second = first.map((p) => {
    if (p.key) return p;
    const s = sections.find((x) => x.index === p.index)!;
    const scored = candidates
      .filter((c) => c.balances && !taken.has(c.key))
      .map((c) => ({ key: c.key, ...balanceFingerprint(s.opening, c.balances!) }))
      .filter((c) => c.matched > 0)
      .sort((a, b) => b.matched - a.matched);
    const [best, next] = scored;
    if (!best) return p;
    const agrees = best.matched === best.compared || (best.matched >= 3 && best.matched >= best.compared * 0.5);
    const clear = !next || next.matched * 2 <= best.matched;
    if (!agrees || !clear) return p;
    return { index: p.index, key: best.key, how: "balances" as const, note: `opening balances match ${best.matched} of ${best.compared} accounts, and no other property's do` };
  });
  // The second pass can itself land two sections on one property.
  const counts = new Map<string, number>();
  for (const p of second) if (p.key) counts.set(p.key, (counts.get(p.key) ?? 0) + 1);
  return second.map((p, i) => (p.key && counts.get(p.key)! > 1 && !first[i].key
    ? { ...first[i] }
    : p));
}
