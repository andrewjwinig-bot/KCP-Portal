---
name: trace-a-number
description: Trace one figure in the KCP Portal across every page that shows it (statement, reprojection, T-12, budget draft, bank balances, CAM recon) to find where two pages disagree and why. Use when the owner says two pages show different numbers or a figure looks wrong.
---

# Trace a number across the portal

CLAUDE.md's rule: when two pages disagree, trace it to the ONE source and fix it
there — never patch the page that looks wrong.

1. Name the figure exactly: property code, line (section + label), GL account(s), year, month or YTD.
2. Read it from each page's API (through `/api/data-audit?path=...` when a key is on the environment — see the `audit-flags` skill):
   - Operating statement: `/api/financials/operating-statements?key=&year=&period=` (add `fullYear=1` for the year grid).
   - GL charges: `/api/financials/operating-statements/transactions?key=&year=&mask=&period=&scope=month|ytd`.
   - Reprojection: `/api/financials/reprojections?key=&year=`.
   - Budget draft: `/api/financials/budgets/draft?key=&year=` (a book: `book=`).
   - Bank balances: `/api/financials/bank-balances`.
   - Rent roll: `/api/rentroll` (and `/api/rentroll/history/<YYYY-MM>` for a month).
3. Line them up in one table: page · figure · what it is built from.
4. The first place they part is the bug. Usual causes, in CLAUDE.md:
   - a fund read as its shell vs consolidated (`ownGlFor` vs `combineFundGls`);
   - an account claimed by two lines (`claimMapping` — narrowest mask wins);
   - a stale stored copy (rent roll pointer, kept sweep, kept estimates, AI notes);
   - a posting report vs a full GL month (`actualsThrough`);
   - typed overrides (reprojection months, budget typed months).
5. Fix the source, add a test, update CLAUDE.md, PR + merge.
