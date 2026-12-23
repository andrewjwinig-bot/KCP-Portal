---
name: audit-flags
description: Audit the KCP Portal's Flags to Investigate against the live data and fix wrong flags BY RULE. Use when the owner says flags are wrong, asks for an audit of the flags or the data, or when the weekly audit routine runs.
---

# Audit the flags — find the wrong RULES, not the wrong rows

The owner's complaint that started this: "I'm doing everything so inefficient by
asking you to fix things one at a time." The job is to find every CLASS of
wrong flag and fix the rule once, so every flag of that kind clears.

## 0. Production errors first

Vercel's own logs need no key: `mcp__Vercel__get_runtime_errors` (project
prj_4Dwj6zM3FwIsqvCqRAFCOCLFt6Ak, team team_e5MBJJ0SMIRKNXW0ppg1ydmK,
`since: "7d"`). Every error group is a portal bug — fix the cause (a timeout
→ make the work resumable or cheaper; a crash → the read or input it
didn't expect), never just retry. Then read `/api/data-health` through the
audit endpoint: anything "off" that is the PORTAL'S (a stale kept result, a
check that can't run) is fixed; data still to be imported is left to the
existing reminders — the owner does not want a list.

**Slow pages** (owner: "important if thats the cause of a lot of stale and
broken data"): `mcp__Vercel__get_runtime_logs` with `query: "Task timed
out"`, `level: ["error"]`, `since: "7d"`, `group_by: "requestPath"` (wider
windows time out — step back a week at a time). A route that timed out never
saved its result, so whatever it builds goes stale: make the work run in
steps (`sweepStep` in `reviewRun.ts` is the pattern) or cheaper. Data
Health's **Scheduled jobs ran** check names any job that missed, failed, was
cut off, or used over 80% of its limit (`lib/jobs`).

**Same number, every page**: Data Health's "Statement = Reprojections",
"Occupancy agrees across pages" and "CAM estimates tie to the budget" checks
compare two independent computations; a difference is a bug in one of them —
trace it (trace-a-number) and fix that page.

## 1. Read the data (read-only)

Everything goes through the portal's own APIs, as Drew's login, GET only:

```
GET https://portal.kormancommercial.com/api/data-audit?path=<url-encoded /api/... path + query>
Authorization: Bearer <key>   ← injected by the environment's network secret; never ask for it in chat
```

`GET /api/data-audit` with no path says whether the key works and lists what is
refused. No key on the environment → stop and tell the owner to create one on
Security → Data Audit Key and save it as a network secret for that host
(header Authorization, Bearer). Never ask for the key in chat.

Reads that matter:
- `/api/financials/operating-statements/review?year=<Y>&snapshot=1` — the kept sweep (every flag, every property).
- `/api/financials/operating-statements/dismiss-flag?since=<YYYY-MM-DD>` — every dismissal WITH ITS REASON. Start here: "Flag is wrong", "Posted elsewhere" and "How it's billed" are the owner telling you a rule is wrong.
- `/api/financials/operating-statements?key=<code>&year=<Y>&period=<m>` — one statement as the page shows it (lines, flags, notes).
- `/api/financials/operating-statements/transactions?key=<code>&year=<Y>&mask=<acct mask>&period=<m>&scope=month` — the GL charges behind a line.
- `/api/financials/operating-statements/rent-check?...` — the suite-by-suite billing table.

## 2. Group, then verify a sample of each group

1. Group the sweep's items by KIND (not posted, prepaid, billing, miscoded, missing bill, paid twice, price change, trend "?", payroll, debt) and by property.
2. Fold in the dismissals: any kind with several "Flag is wrong" / "Posted elsewhere" / "How it's billed" reasons is a suspect rule.
3. For each kind, check 3–5 items against the GL detail. A flag is WRONG when the books are right and the rule misread them (posted on another line, paid by a lender or the fund, billed quarterly, cash basis, timing the rule doesn't know).
4. Write down the cause in one line per wrong class — that is the rule to change.

## 3. Fix by rule

- Rules live in `lib/financials/operating-statements/` (`flagRules.ts`, `rentCheckRun.ts`, `prepaidCheck.ts`, `billCalendarLoad.ts`, `codingChecks.ts`, `payrollPosting.ts`, `compute.ts`, `review.ts`, `flagTier.ts`). A per-property fact goes in the property-exception lists (see the `property-exception` skill).
- Every fix gets a test reproducing the wrong flag (synthetic data — never commit real tenant or GL data).
- Bump `REVIEW_RULES_VERSION` in `flagStore.ts` whenever what gets flagged changes, or the kept sweep keeps serving the old list.
- Record the rule in CLAUDE.md under the operating-statements flag sections.
- Run `npx tsc --noEmit -p .` and `npx vitest run lib/financials/operating-statements`, then PR + squash-merge (CLAUDE.md workflow).

## 4. Report to the owner

Short: how many flags, how many were wrong, the classes found and fixed ("Bensalem taxes paid by Liberty from escrow — 40 flags"), and what is left that looks REAL, worst first. Never claim a flag is real without having looked at its GL detail.
