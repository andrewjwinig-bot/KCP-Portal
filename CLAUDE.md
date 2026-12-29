# Workflow preferences

- After pushing a feature branch, always open a PR against `main` and merge it (squash) automatically without waiting for the user to do it. The user has standing approval for this.

# AvidXchange submissions — invoices/statements MUST be PDFs in the shared invoice format

Anything sent to AP for processing (`kormancommercial@avidbill.com`) as the billable **invoice/statement** MUST be a **PDF** and MUST follow the same look and formatting as the portal's other invoice PDFs — one consistent invoice template across every flow (Allocated Expense, Credit Card, Payroll, commissions). Never send a spreadsheet (or any non-PDF) to Avid *as the invoice*. When you add or change anything that emails Avid, the invoice attachment is a PDF built from the shared invoice look — do NOT hand-roll a new invoice layout; reuse/extend the existing invoice PDF builders so all Avid-bound invoices stay visually identical.

- **ALLOCATED EXPENSES SEND THEMSELVES on a 2000 G&A GL import** (owner: "automatically send to avidxchange without review … to save the step and ensure it got sent"). The import stages the month (`prepareAllocation`) and `autoSendAllocation` sends it at once; a daily cron (`/api/cron/allocated-send`, 12:30 UTC) retries anything still staged, oldest month first. HELD for review (never auto-sent): an allocation that doesn't TIE to the GL (`summary.tieOut.ties === false`) and a month staged from a mid-month POSTING REPORT (`glJson`, an interim figure). The invoicer's own Send button stays.
- **THE ALLOCATED EXPENSE INVOICER PAGE IS AN OVERVIEW, NOT AN IMPORT** (`app/allocated-invoicer/InvoicerOverview.tsx`; owner: "the page as it is doesnt really do anything"). Top: the latest month, big and green — "August 2026 has been sent to AvidXchange" — with "Sent <date> by <who> · $ · n invoices · View invoices →" under it; an amber NOT SENT line for a month prepared but not sent. Then **Open Balances by Property** (the carryover ledger: held under $100 per account, expandable to accounts). Then **Monthly History** — every period (`/api/allocation/history`, merged from the staged-send record, the AP send log and the run log), each opening a modal with the split by building and the invoice PDFs. **The PDFs are ARCHIVED AT SEND** (`invoiceArchive.ts`, written by `sendAllocation` on commit) because a sent month can't be regenerated — sending finalizes its carryover. View / download one, or the month as a ZIP (`/api/allocation/invoices`); both API paths are gated to `/allocated-invoicer` (`/api/allocation` itself also serves the Payroll Invoicer, so only these two are). Months sent before the archive say so. The 2000 G&A GL card appears only while a month is loaded for review.
- **EVERY HISTORY ROW SAYS WHETHER IT REACHED AVID, AND AN UNSENT MONTH CAN BE SENT FROM THE ROW** (owner: "if it hasnt been sent you need to let me send it"). `/api/allocation/history` gives each period ONE `status`: `sent` · `sent-in-batch` (a sent `YYYY-MM_to_YYYY-MM` range covers its months, unless a month's OWN staged send is still open — the batch skipped a month already finalized) · `finalized` (every month in the carryover's `committedPeriods` but NO send on record — closed by the old manual Finalize; the row says check AvidXchange) · `not-sent` (staged, open — a **Send to AvidXchange** button on the row, in the modal and in the amber notice, posting `/api/allocation/pending-send`) · `run-only`. **The Send button opens a CONFIRM MODAL, never `window.confirm`** (owner: "totally the wrong style and not quite enough detail"): a DRY RUN of the send (`previewAllocationSend`, `GET …/pending-send?period=&preview=1` — the same `loadSendGl` + `computeMonths` the send runs, no mail, no write) shows Total / Invoices / Buildings tiles, the months covered, every building and its amount, and where it goes, with the button naming the count and total. The figures read are the figures sent. **The manual "Finalize Month & Update Carryover" button is GONE**: it closed carryover without sending, which is how July 2026 read finalized with nothing behind it — the send finalizes carryover itself, after delivery. **A finalize is not a send**: when `sendAllocation` finds every month already committed it records `finalizedAt` (`markPendingFinalized`), never `sentAt`, and the cron skips those.
- **A MONTH OLDER THAN THE NEWEST ONE ALREADY BILLED IS NEVER BILLED, AND A SEND OF MORE THAN ONE NEW MONTH IS HELD** (10/19/26 incident; owner: "once an expense has been allocated already it shouldnt double allocate it"). A trailing-twelve 2000 GL (Oct 2025 – Sep 2026) was imported; Oct–Dec 2025 had been billed BEFORE the portal kept a ledger, so `computeMonths` read them as fresh, billed them, and December's year-end rule swept the held carryover into them — 99 invoices to Avid for what should have been September. Now `computeMonths` baselines and SKIPS any uncommitted month earlier than the latest committed one (`latestCommitted`), and `autoSendAllocation` HOLDS any send billing more than one fresh month (`bills n new months … — review and send`). Pinned by `autoProcess.catchup.test.ts`.
- **THE 10/19/26 REPAIR** (`repair1019.ts`, `GET/POST /api/allocation/repair`, the amber REPAIR card atop the invoicer — `RepairCard.tsx`; owner: "i just kept the september invoices in Avid … proceed fresh"). The 2025 invoices were deleted in Avid and September's kept, so: the ledger is BACKED UP (`backupAllocLedger`), the balances December's sweep billed are put back on hold (`restoreHeld` — Jan–Aug 2026 replayed from the GL from an empty carryover gives what was held at the end of August), the send's record reads "September 2026" with only the `2026-09/` PDFs in its archive, the runs logged for Oct–Dec 2025 that day go, and the AP Outbox entry carries September's count and total. Oct–Dec 2025 STAY committed (billed in 2025). Previewed first, applied once (`alloc-repairs/2026-10-19` marker); the card disappears after.
- **THE 10/20/26 RECOVERY** (`recoverHeld.ts`, `GET/POST /api/allocation/recover-held`, the amber FIX card — `RecoverCard.tsx`; owner: "i dont want to lose the held accounts … pass it through with next month"). The 10/19 repair's premise was wrong: its own backup shows the 10/19 send had NOT swept the January–August holds, so restoring them DOUBLED every account (7200 read $914, several over $100). The recovery puts the ledger's balances back to that backup MINUS every held entry dated 2025 (`withoutYear2025` — Oct–Nov 2025 re-processed by the 10/19 import, billed in 2025), backs the current ledger up, and sets `billAllOnNextSend`: the next FRESH month bills every held balance, as December does (`computeOneMonth` and `finalizeMonth` read it; that finalize clears it). Committed months and baselines untouched. Applied once (`alloc-repairs/recover-held-2026-10-20`). The hold test is PER ACCOUNT, so a property can carry many small accounts under $100 each.
- **SEPTEMBER 2026 — WHAT WAS BILLED** (`septemberCheck.ts`, `GET /api/allocation/september-check`, `SeptemberCheckCard.tsx` on the invoicer; owner: "its showing the charges from prior months that got lumped in"). Read-only: each September PDF AS SENT is read (`pdfText`) for its "incl. $X carried forward" notes (`carriedFromText` ties each to the account total above it), September's own charges = billed − carried, and the part of each carry the 10/19 import created from 2025 months is at most what those months allocated to that account (`from2025Portion`) — billed twice, the amount to credit in AvidXchange.
- **PRIOR-PERIOD CHARGES ARE NEVER AUTO-SENT, AND EVERY ENTRY IS LISTED** (12/3/26 incident; owner: "any post being allocated from a prior period should be called out and explicitly noted"). A YTD 2000 re-import after reclasses auto-billed "November 2026 + late charges (May – Oct)", $59,284 / 30 invoices, with no list of what the late charges were. Now: `autoSendAllocation` HOLDS any send carrying a true-up ("includes $x of prior-period charges … — review and send"); the confirm lists them by month + account (`prior` on the preview). The true-up NETS PER PROPERTY (`buildCatchup` / `applyCatchupToLedger` — a reclass between two 2000 accounts bills nothing) and its invoice shows the real gross and %. Every team email's workbook has a **Transactions** tab (`transactions.ts`): prior-period entries first, each "PRIOR PERIOD — <month>"; each send keeps a per-month snapshot of the entries it billed (`billedTxStore.ts`, `alloc-billed-tx/<YYYY-MM>`) so the next true-up names the exact NEW and REMOVED entries. Each history row's detail window lists the **Charges Allocated** (`ChargesAllocated.tsx`, `GET …/pending-send?period=&transactions=1[&format=json]`), and **New Entries Since Billed (Excel)** (`newEntries.ts`, `GET /api/allocation/history/new-entries?year=`) diffs the newest 2000 upload against every earlier one, entry by entry, split by property. A send with NO invoice (all held) is FINALIZED, never "sent", and never headlines the page.
- **ONE INVOICE PER PROPERTY PER SEND, WITH ITS ENTRIES AS BACKUP** (owner, 12/3/26: "combine them into one invoice per property … indicate on a supplemental page the list of individual transactions as backup so every invoice has the actual charges that its being billed"). `propertyInvoicePlans` / `buildPropertyInvoices` (`autoProcess.ts`): a property's month charges and its New / Reclassed charges (the true-up to months already billed) are SECTIONS of one invoice (`sections` on `buildAllocInvoicePdf`), numbered AE + the month (TU only when there is no new month). After the account table, **SUPPORTING DETAIL** pages list every GL entry behind each billed account — date, account, vendor / description, ref, GL amount, the property's allocation %, its share — then carried-forward balances and a line for anything the entries do not explain ("Rounding", "Other change since billed"), so the backup ALWAYS adds to the invoice (pinned by `combinedInvoice.test.ts`). The entries come from `sendTransactionRows`: the month's own; for a month already billed, the snapshot of what was billed (`billedTxStore`), else the 2000 imports compared entry by entry (`loadNewEntries`). The entry trace (`originOf`) counts only an INCOME / EXPENSE account as where a charge was reclassed from — the 2110 / cash side of an ordinary late bill is not a reclass. AP's register and `invoiceCount` count one invoice per property.
- **AN OLDER CHARGE BILLED LATER SAYS SO, LINE BY LINE, AND A POSSIBLE REPEAT HOLDS THE SEND** (owner, 12/3/26: "very clear if older charges are being invoiced later … that they havent been billed already and why they havent and if they were reclassed where they came from … a lot of protection and safeguarding"). `priorWhy` (`transactions.ts`) prints under every such entry — on the invoice's Supporting Detail and in Charges Allocated — "New posting — not in the GL when Sep 2026 was billed" or "Reclassed from 8000-9900 — …" (the date is in its own column; each account group is headed by its expense line, owner). `flagRepeats` marks an entry whose ref + amount + account ALSO sit in the GL on another date (red "CHECK: … possibly billed twice"); `thinMonths` marks a send month with under `THIN_MONTH_ENTRIES` (10) 2000 entries of its own, shared office aside (probably not posted yet). Either HOLDS the automatic send and leads the confirm. A charge only RE-KEYED between imports (same account, date, amount) is not listed as removed + new. A send's New / Reclassed list reads only the 2000 uploads up to its own send (`loadNewEntries`' `asOf`), so a later re-import never changes it. Sends made before invoices carried backup pages offer a **Backup** PDF per property (`propertyBackupPdf`, `GET /api/allocation/invoices?period=&backup=<code>`): every entry × the property's %, then "Ties to the invoices" against what was billed — a reference, never sent. **A send's detail offers ONE PDF per property** (`GET /api/allocation/invoices?period=&property=<code>`; owner: "put the backup with the invoices … to match what they will be like going forward"): its invoice(s) exactly as sent, then the Supporting Detail — appended only where the invoice carries none (`SUPPORTING DETAIL` in its bytes). The ZIP stays the invoices as sent.
- **A NEW ALLOCATED ENTRY IS TRACED TO 2010 AND THE BALANCE SHEET TOO** (owner, 12/3/26: "add the 2010 and balance sheet trace"; `originOf` / `groupOrigins` in `newEntries.ts`). In order: 2000's income / expense accounts (moved, or the reclass entry's other side), then 2010's income / expense accounts (its uploads up to the send, the same evidence), then 2000's balance sheet — never payables (21xx) or cash. Outside 2000's P&L a match needs the same date or ref, never the amount alone; several entries reclassed by ONE line match it on their total. Reads "Reclassed from 2010 8000-9900", "Reclassed from 1999-0000 Suspense", or "New posting, booked against 1700-0000 Due to LIK" (an intercompany / other balance-sheet account that is not suspense / clearing / prepaid / accrual). Pinned by `newEntries.test.ts`.
- **AN INVOICE WAY OFF ITS BUILDING'S NORMAL HOLDS THE AUTOMATIC SEND** (owner, 12/3/26: "flag specific ones that look way way way off or should be reviewed first … you have enough data here to generally know what a normal cycle and flow looks like"; `outliers.ts`, pinned by its test). Every other hold was added after the incident it stops; this one knows only what normal looks like — each building's invoices on the sends already made (`summary.byProperty` of sent pending sends, up to its last 6): an invoice 3× its median AND $5,000 over, a building with under 3 sends billed $10,000+, and (not in December / a bill-all send) a send with far more invoices (1.5× and 8 more) or a total 2× and $15,000 over a usual send. `autoSendAllocation` holds and names them; the Send confirm leads with a red banner and marks each flagged row "usually ~$x". The invoicer's own Send still sends.
- **THE MONTHLY YTD IMPORT IS PINNED** (`ytdMonthly.test.ts`; owner: "every month im going to run the YTD General Ledger … i dont want to double count things"): Jan → latest each month bills ONLY the new month; a charge posted late to a billed month bills once as a true-up; re-importing the same GL bills nothing.
- **`getAllocLedger` KEEPS `recognized` / `recognizedMonths`.** It returned only balances and committed periods, so every committed month read un-baselined, was backfilled and skipped — the late-charge catch-up (TU invoices) NEVER ran. The 10/19 send saved baselines at that GL's figures, so the first catch-up after the fix bills only charges posted since 10/19.
- **A FULL-YEAR GL READS AS THE MONTH IT BILLS** (owner: "i run the full year GL just to capture any new postings but its generally just the last months GL that we need to label it as"). The 2000 GL is imported Jan → latest month every time, so late postings to finalized months are always in it; `computeMonths` bills only the months never finalized plus the DELTA on finalized ones (the catch-up), never a month twice. So a send is labelled by `billedOf` (`billedLabel.ts`): "July 2026", "August 2026 + late charges (Mar, Jun)" — stored on the pending send (`billedLabel` / `billedMonths`), used for the Avid and team emails (`periodLabel` on `deliverInvoicesToAvid`; `period` stays the dedup key) and the confirm. The history files every send under its GL's LAST month (`monthOf`), one row per month — never a "Jan – Jul" row. A staged send is "not sent" only if its dry run has something to bill.
- **A MONTH SENT BEFORE THE ARCHIVE CAN BE REBUILT FROM THE GL — AS A MARKED COPY** (owner: "something better than nothing … indicate they have been rebuilt … exact invoices are not there"). `reconstructMonth` (`autoProcess.ts`, `POST /api/allocation/invoices/rebuild { months }`) replays the imported full-year 2000 GL from JANUARY through the month from an EMPTY carryover (`replayThrough` — December bills every held balance, so each year starts clean; it refuses a GL that doesn't start in January) through the same compute + $100 hold the send runs, builds the PDFs with `reconstructed: true` (an amber "RECONSTRUCTED FROM THE GL — NOT THE ORIGINAL" band on every page), and saves the archive flagged `reconstructed` with `checks` — each building rebuilt beside what the original RUN recorded (`listAllocationRuns`, catch-up runs excluded). It NEVER overwrites a real archive. The history marks the row **REBUILT**, the modal's table adds an "Original run" column (MATCHES / the original figure in amber with the difference on hover / No record) and an amber note; "Rebuild missing invoices (n)" in the Monthly History header and "Rebuild from the GL" in a month's modal (`rebuildable`: no PDFs, billed, inside the imported GL's year). Differences are expected where a late posting landed in the month since it was sent; the original random invoice numbers can't be recovered. Pinned by `reconstruct.test.ts` (a replay equals month-by-month sends, carry-forward included).
- **THE SHARED LEASING & MAINTENANCE OFFICE RIDES IN WITH THE ALLOCATED
  EXPENSES** (owner, 11/2026: "a portion of our office is leasing and
  maintenance office shared for all the properties … allocate and bill back
  the properties for that space"; `sharedOffice.ts`, `sharedOfficeLoad.ts`).
  Each month, 2010's Office Rental (8110-*: the 4080-400 rent AND its
  electric) × each shared space's SF ÷ suite 4080-400's SF on the rent roll,
  by WHOSE space it is (owner's option b): Nancy's 116 SF → the business parks
  (9301), Harry's 180 → the shopping centres (9302), Greg's 210 and the 96 SF
  conference room → every property (9303). It is laid into the month's GL as
  9301 / 9302 / 9303 lines named "Shared Leasing & Maintenance Office" on
  account 8990, so each property is billed 8990-8501 (Other G&A — on every
  building's General & Administrative line) through the SAME $100 hold,
  invoice, Avid send and late-charge true-up; kept apart from any 2000 8990
  account (`totalsKey`). Months from `SHARED_OFFICE_FROM` (2026-10) only —
  earlier months were billed by the old year-end reimbursement, and adding
  them would true up every finalized month. A PALL import posts 2010 BEFORE
  2000; a 2010 imported on its own re-runs the allocation on the stashed 2000
  GL, so a month already sent gets it as a TU true-up — never twice. 2010's
  **2026's earlier months ride ONCE on NOVEMBER'S invoices as a
  YEAR-TO-DATE TRUE-UP LINE** (`sharedOfficeTrueUp.ts` decides the months,
  `sharedOfficeLoad.ts` lays them in; owner: "true up the year to date … then
  itll be month by month after that" and "minimize the # of invoices … roll up
  into 2000 allocated invoices"): no invoice of its own. January – September —
  plus October when October's send went out WITHOUT the shared office (read off
  the PDFs archived since 11/13/26) — are decided ONCE, the first time a GL
  covering November is computed, and kept (`alloc-repairs/shared-office-trueup-2026`).
  They are laid into November's GL as "Shared Leasing & Maintenance Office
  (January – September 2026 true-up)" EVERY time November is computed
  (`TRUEUP_INTO`), so November's baseline always carries it and a later YTD
  import never bills it again; a month in the true-up never also gets its own
  month line. Shared-office lines are told apart by name prefix
  (`isSharedName`, `totalsKey`). 2010's
  budget books it as **Rent Reimbursement (4230-8501) MONTHLY**, the same
  602 SF of the budgeted Office Rental (locked, ⓘ), replacing the $9,500
  December lump. Pinned by `sharedOffice.test.ts` and `draft.test.ts`.
- **THE HOLD IS $250 PER ACCOUNT, NOT $100** (owner, 11/13/26: "cut down our # of invoices … there is a small fee to send each invoice to avid"; `CARRYOVER_THRESHOLD` in `lib/allocated-invoicer/carryover.ts` AND `lib/expenses/carryover.ts` — Credit Card moved with it). Wherever this file says "$100 hold" read $250; the 10/2026 incident notes describe sends made at $100. The invoicer's **Hold Threshold · What If** card (`thresholdWhatIf`, `GET /api/allocation/invoices/threshold`) replays the year's 2000 GL at $100 / $250 / $500. The logic tests pin chaining at an explicit `T = 100` (`computeMonths` / `finalizeMonth` take an optional threshold); `carryover.test.ts` pins the constant. AP's register lists the properties held this time (`held`), so Tanya isn't looking for an invoice that didn't go.
- **"Processed" is not "sent" — the AP Outbox flags the difference** (`unsentBatches` in `lib/invoicing/unsent.ts`, `unsent` on `/api/avid-sends`). The Allocated Invoicer logs a run when its zip or Excel is DOWNLOADED, and a CC statement / payroll period is logged when SAVED; the dashboard read "Allocated Expenses · Processed Sep 24" while nothing had gone to Avid. Each flow's newest processed batch with no send at or after it (2-day grace) shows in amber, "not sent to AvidXchange". Only batches since the send log began (`SEND_LOG_START`). Drew's Allocated Expenses status card was removed for this — the outbox is the record.
- **No zips, one invoice per email.** AvidXchange cannot open a ZIP and ingests one invoice per email, so NEVER send Avid a `.zip` (or multiple invoices in one file/email). Each invoice PDF goes to `kormancommercial@avidbill.com` as its OWN email with a single PDF attachment. The cc'd team (Marie/Drew/Harry) get ONE separate summary email instead of being copied on every invoice — that email carries the per-building summary + the xlsx references (and may include the full zip, which is fine for them since only Avid can't open it). **The team summary is ONE email for every flow, laid out like Tanya's AP register** (`teamSummaryEmail.ts`, portal look: total, a table by property, the files attached; owner: "same setup … just swap the info"), and it goes ONCE per batch, only after EVERY invoice has reached Avid (a partial send emails no one; the retry that finishes it sends the one summary — owner: Marie books the JE from it), and it is Marie's ONLY payroll email — the old "Payroll Processed" email from `/api/generate-all` sent her the same two files a second time and was removed. Shared helper: `lib/invoicing/avidDelivery.ts` (`deliverInvoicesToAvid`) — all four flows (Allocated, Credit Card, Payroll, Commissions) send through it. **Tanya's AP register** (`sendApRegister`, `lib/invoicing/apRegister.ts`) goes for all four flows too, once every invoice is out — commissions one register per set of invoices sent (office, retail, a single retail entry). **Commissions were the holdout** — every quarter's PDFs rode ONE email, so Avid processed only the first; now `sendQuarterToAvidBill` delivers through the helper (cc Drew + Harry on Marie's summary; the memo + GL files still go to Marie separately).
- **BP COMMISSION TERMS ARE KEYED IN MONTHS** (owner: "nancy need to be able to put in months … like 6 months, or 38 months"). The form's Term is a months field plus quick picks (6 mo, 1–5 yr) that set Lease To from Lease From (`renewalEndISOMonths`); picking Lease To by hand sets the months (`termMonthsBetween`). Stored as `termYears` = months ÷ 12 so nothing downstream changes; shown everywhere by `formatTerm` ("3 yr", "38 mo"). A term between the standard ones takes the HIGHEST TIER REACHED (`incentiveTier` — 38 months earns the 3-year rate; under 6 months none), the rule `internalCommission` already budgets by — it used to give "non-standard term, no rate", which left a 38-month deal with no incentive. The shared `Calendar` now follows its value when it changes from outside, so a Lease To set five years out opens on that month. Pinned by `commissions.term.test.ts`.
- **COMMISSIONS GO TO AVID AUTOMATICALLY — NO APPROVAL STEP** (owner, reversing the earlier review gate: "send the individual invoices to avid automatically without requiring alison to approve. send alison the pdf memo for her records but it shouldnt be a step before"). `runQuarterEnd` (`lib/commissions/quarterReview.ts`; the morning cron for the most recently completed quarter, and each page's **Send to AvidXchange** button with `kind`) sends every invoice not yet at Avid, one per email, billed × 1.2 for office AND retail (retail billed the bare commission until the owner asked for the markup). Once every invoice of a kind is out: **Marie** (mjaster@) gets the memo — office: memo + GL import per fund; retail: the memo, re-sent if the quarter's count changed — and **Alison** gets the memo FOR HER RECORDS (`sendMemoToAlison`, once per quarter per kind; `COMMISSION_REVIEW_TO` overrides her address). The page's send is ONE modal (`SendToAvidBillButton`), shaped like the Allocated send: confirm (tiles, the invoices, who gets what) → a sending sweep → the RESULT, recipient by recipient read off the send's own answer (SENT / NOT SENT / WAITING / n OF m), never a blanket "done". The route has `maxDuration = 300` — a quarter is one email per invoice. **Every memo carries a CONTROL SHEET as page 2** (`controlSheet.ts`): each invoice # / date / tenant / property / suite / commission / billed with a tick box, so Marie can check the invoices against Avid. The `/commissions-review/[token]` page and its approve path still exist so an old link opens; nothing requires it. A quarter sent the OLD way (one email, no per-invoice ledger) is never re-sent — that takes `force`. **Quarter labels are canonical "Q3 26"** (`canonicalQuarter`, `priorQuarterLabel`; `sentRecordFor` finds old long-keyed records). Pinned by `quarterLabel.test.ts`.
- **HARRY'S RETAIL COMMISSIONS GO TO AVID THE MOMENT HE SAVES ONE** (owner: "automatically be sent to avid when he hits add entry. rename that button Send to Avid. still send marie the excel entry … email harry the … $ amount (before the 20% markup) so he can put it on the payroll"). `sendRetailEntry` (`lib/commissions/sendRetailEntry.ts`, `POST /api/commissions/retail/send`): the invoice to Avid (× 1.2) → that commission's GL import .xlsx to Marie (a bare BTCH/INVH/DIST machine import to the centre — never theme it) → Harry (`hfeldman@`, `RETAIL_COMMISSION_PAYEE_TO` overrides) the commission BEFORE markup for payroll. Each step is logged (`retail-entry-log`), so a retry finishes and never repeats; the cron runs it for any retail entry that did not go. The retail page has the same Period select and "Move to…" as the office page.
- **SENT COMMISSIONS ARE KEPT AS SENT** (owner: "store historical records once they're sent to avid so she can reference prior quarters with the detail"). `recordSentInvoices` (`lib/commissions/history.ts`, `commissions/history`) snapshots each invoice when it reaches Avid — the entry, kind, billed amount, invoice # and date. `/api/commissions/avidbill-sent` returns it with `sentByKind` (a quarter reads SENT per page once every entry of that kind is on record); both pages list a sent commission read-only ("Sent <date>", no Edit / delete) and keep it even if its live entry is gone. **"Pending Commissions" holds ONLY quarters not yet at Avid** (owner); a sent quarter moves to its own **Processed Commissions** card below (`renderSections("pending" | "paid")`), and the Pending header totals count only the pending entries.
- **A SENT COMMISSION CAN BE CORRECTED** (owner: "allow user to edit processed commissions" — Fenningham Stevens 4050-315 was keyed 2029–2032 for a 2026–2029 lease). Both pages show Edit beside "Sent <date>" (never delete); saving updates the live entry AND the as-sent record (`updateSentInvoice` via `PATCH /api/commissions/avidbill-sent`), which keeps its quarter, invoice number and send date — the Period select is locked while editing one — takes the corrected details and bills the incentive × 1.2, and is stamped `editedAt` / `editedBy`. Nothing is re-sent to AvidXchange; if the amount changed, Avid needs a manual correction.
- **A quarter's entries can be MOVED in one step** ("Move to…" on an unsent quarter card, both pages) — for a batch keyed under the wrong period.
- **Nancy picks the commission's QUARTER** (owner: "enter them in q4 but process them for q3"): the form's Period is a dropdown of the current and three prior quarters, defaulting to the current one. An entry in a closed quarter goes to AvidXchange the next morning with the rest of that quarter's unsent invoices.
- **Drew's dashboard carries NO commissions reminder** (owner: "it doesnt involve me") and his profile has no `/commissions` — Nancy and Harry keep theirs (Harry's links to `/commissions/retail`, the page he can open).
- **INVOICE NUMBERS SAY WHICH PROCESS AND WHICH MONTH** (owner: "so we can easily see which invoices to the same vendors are for which process … more systematic and traceable"). Prefix + property + MMYY, deterministic — the same building and month always carry the same number, so Avid's duplicate check can catch a resend: **Payroll** `PR` + property + MMYY + the payroll of the month (`lib/payroll/invoiceNumber.ts`, `PR361005261`); **Allocated Expenses** `AE` + property + MMYY of the month billed (`makeAllocInvoiceId`, `AE45000726` — a full-year GL takes its last month); a **late-charge catch-up** is a TRUE-UP of a month already billed, `TU` (`TU23000826`); **Credit Card** `CC` + property + MMYY of the statement (`makeInvoiceId` in `lib/expenses/invoice.ts`, `CC23000826`; the cardholder reimbursement `CCREIMB0826`); **Commissions** `Q326ICom-5-113` (compact — Skyline holds 20 characters, owner; a centre's `Q326ICom-7010-12311` is 19; the ledger still knows invoices sent under every earlier form, `Q3-26 Int Com - 5-113` on, by `priorInvoiceFileNames`; external would be `ECom`) — quarter-year, building (`commissionBuildingLabel`: "Building 5" → `5`, Kor Center A → `KCA`, a shopping centre its code), suite (`commissionInvoiceNumber` in `lib/pdf/renderCommissionInvoicePdf.ts`), DATED THE LAST DAY OF THE QUARTER (`commissionInvoiceDate`), vendor `LIKM4` and account `1940-8501` bold and large at the TOP of the invoice (the VENDOR / ACCOUNT boxes) and of the memo, and the vendor in each Avid email — what the bookkeeper codes from (LIKM4 is NOT repeated under Bill To); a SUITE column sits between Property and Terms; the middle bar heads "INTERNAL COMMISSION" over the TENANT NAME and the line item carries only the lease dates (no tenant headline); the footer reads "Payable to LIKM4 / LIK Management Clearing"; the amount carries a * and a footnote under the TOTAL — "Total reflects the commission ($x) grossed up 20% for property billing" — so it reads as AFTER markup; one invoice per commission per email. It replaced a hashed 8-digit number; the ledger still recognises invoices sent under the old filename (`legacyInvoiceFileName` / `inLedger`) so none is sent twice. The quarterly memo names the fund by its PROPERTY code — FJVIII / FNIPLX (`FUND_PROPERTY_CODE`), labelled "Property", not "Fund" Allocated and Credit Card used to be the property + a RANDOM two digits — no process, no month, and collisions across months. Pinned by `invoiceId.test.ts` in each folder.
- **ALLOCATED EXPENSE INVOICES ARE PAYABLE TO LIKM4** (the LIK clearing
  vendor; owner, 10/2026, again 12/2026: "the vendor needs to be LIKM4, not
  LIKM1 going forward") — `ALLOC_VENDOR_CODE`: a bold VENDOR box at the top of
  every invoice (beside PROPERTY, where "GL EXPENSES" sat — the month is on the
  PERIOD bar), the footer, a "Vendor: LIKM4" line in each Avid email
  (`vendorCode` on `deliverInvoicesToAvid`) and Tanya's register. The
  letterhead "LIK Management Inc" alone read as LIKM1, which Credit Card
  invoices still use.
  **Every invoice payable to the clearing vendor (LIKM4) heads "LIK Management
  Inc - Clearing"** (owner, 12/2026) — Allocated, Payroll and Commissions — and Payroll's footer reads "Payable to LIKM4 / LIK Management
  Clearing", as Commissions' does;
  Credit Card (LIKM1) keeps "LIK Management Inc".
- **CREDIT CARD (and Payroll) INVOICES ARE ARCHIVED AS SENT** (owner: "i see the charges history but i need to see the actual invoices history as well"; `lib/invoicing/sentInvoiceArchive.ts`, written by `/api/avid-send`). Expense History's statement opens with an **Invoices** list — invoice # (`makeInvoiceId`), property, billed, sent, View PDF / download, all as a ZIP (`GET /api/statements/invoices?period=[&file=|&zip=1]`, never for Greg). A month sent before the archive lists the file names the send ledger kept, and each property row offers **View copy** / download (owner: "i cant download or view specific property invoices"): `rebuildPropertyCharges` (`lib/expenses/rebuild.ts`) re-splits the saved, un-split charges with the coder's OWN rule (`lib/expenses/split.ts` — `expandForAllocation`, now shared with `/expenses`) and `buildInvoicePdf` draws it with `reconstructed: true` (an amber "REBUILT FROM EXPENSE HISTORY" band). A balance held from earlier months and billed with it is not in the saved statement, so the copy can be lower than the original — the panel and the hover say so. **Search Charges** (`ChargeSearch.tsx`, `GET /api/statements?charges=1`) leads the page, GROUPED BY BATCH by default (a band per statement with its count, date range and subtotal — owner: "so i can see cut offs for specific batch"): every saved charge in one table — period range (statement month), text search, category / property / card member / amount filters, every column sortable, the total of what shows, an Excel export of the filtered rows (shared theme, live total). Greg sees only his own charges there too.
- **HARRY'S REIMBURSEMENT IS THIS STATEMENT'S CHARGES, ONCE** (`reimbursementForBatch`): every charge on his card, properties held under $100 included — he paid them. A held property's balance bills to the PROPERTY in a later batch as a prior balance and is never in a later reimbursement (`invoiceGroups` only, never priors), so nothing is repaid twice; the held part is LIK's to collect, tracked by the carryover ledger. Held lines read "held, bills property next batch" and the invoice prints the held total under the table (`heldTotal`).
- **A CREDIT-CARD CHARGE IS NON-RECOVERABLE (-8501) UNLESS TICKED CAM**
  (owner, 11/2026: "the default should be 8501 nonrecoverable … a checkbox
  next to charges that says CAM and that would move it to 8502"). Every
  category codes to -8501 (Building Maint. 6220-8501, Office Supplies now
  8930-8501 too) — `ccAccountsFor` in `lib/expenses/invoice.ts`, ONE rule for
  the invoice lines and the page's Acct column. A **CAM** tick (`cam` on the
  charge; `CamToggle` in `app/expenses/ChargeCam.tsx`) moves it to
  `CAM_ACCOUNT` (`lib/expenses/coding.ts`: Building Maint. 6220-8502,
  Landscaping 6380-8502 — the Reimbursable Expenses lines), only where
  `camAllowed` (not 2000 / 2010 / Korman Homes). A CAM charge is NOT coded
  until its **receipt** is attached (`needsReceipt` inside `isRowCoded`;
  owner: "make the user attach a receipt before finishing") — receipts are
  stored in the portal (`/api/expenses/receipt`, direct-to-Blob upload, on
  the charge as `receipt`; the old in-browser PDF attachment column is gone)
  and ride behind every invoice (`appendReceipts`, PDFs copied in, photos
  drawn on a page). **CAM charges get their OWN invoice per property**
  (`CC<prop>CAM<MMYY>`, file `<month> - <prop> CAM.pdf`, "— CAM
  (Recoverable)", receipts attached — the tenants' backup; owner: "a separate
  invoice just for the 8502 CAM items"), kept OUT of the $250 hold (never
  held), in the GL JE, TOP SHEET and Harry's reimbursement. **Nothing is sent
  until every charge is coded**: the page's send banner is replaced by "n
  charges still to code" naming who (`codingProgress`).
- **GREG CODES HIS CHARGES ON HIS OWN PAGE, AND IS EMAILED WHEN THEY ARE IN**
  (owner: "make a credit card page for Greg … make him code all the charges
  with him as the user"; "email greg to let him know … itemize his charges").
  **My Card Charges** (`/expenses/mine`, `MY_CARD_PAGE`, nav `my-card`, sidebar Invoicing) is the
  dashboard's `ChargesToCodeCard` with `page` — every charge on his card, CAM
  tick and receipt included, then **My Past Charges** (`ChargeSearch`, every past batch on his card — `?charges=1` returns only the caller's own card to anyone without `/expenses`); never the `/expenses` grant (that is the whole
  statement). A statement import (`POST /api/expenses/working`
  `action: "import"`) emails each cardholder in `NOTIFY_CARDHOLDERS`
  (`lib/expenses/codingNotice.ts` — Greg, `CC_CODING_GREG_TO` overrides) the
  NEW charges on their card, itemized, with a link to the page.
- **CREDIT-CARD CHARGES ARE ROUTED TO THEIR CARDHOLDER** (owner: "greg
  should see his charges and drew should see the charges from Andrew … assigns
  the right work to the right user"). The statement Harry imports lives on the
  SERVER (`cc-working/current`, `lib/expenses/workingStore.ts`) — it was only in
  his browser. `cardholderOf` (`lib/expenses/coding.ts`) routes each charge by
  Card Member: Greg → Greg, Andrew / Drew → Drew, everyone else → Harry.
  `/api/expenses/working` gives the full statement to anyone with the Credit
  Card page and ONLY their own charges to anyone else (a PATCH on another
  person's charge is 403). Greg and Drew code theirs in the **Charges to Code**
  card at the TOP of their dashboard (`ChargesToCodeCard.tsx`) — no Credit Card
  page for them. Harry's page sends per-row patches (never the whole list, so
  it cannot overwrite theirs), re-reads on focus, says "Greg: x of y coded",
  and moves a browser-held statement up to the server once. The service logins (Greg, Charles, Jay, the
  shared Service one) do NOT have the CC Expense Coder page — it gave them
  FULL statement access and hid Greg's card. Pinned by
  `coding.test.ts`.
- Supporting **xlsx workbooks** (allocation summary, GL Journal Entry, TOP SHEET) are internal references for the cc'd controller/Drew only — they are NOT the Avid invoice. They ride only on the team summary email, never as the thing Avid processes.
- Current invoice PDF builders: `lib/allocated-invoicer/invoice.ts` (`buildAllocInvoicePdf`), `lib/expenses/invoice.ts` (`buildInvoicePdf`), `lib/pdf/renderInvoicePdf.ts` (payroll), `lib/pdf/renderCommissionInvoicePdf.ts`. These should share one consistent look; if they drift, reconcile them rather than adding a fourth style.

- **THE PAYROLL ENTRY FOR SKYLINE GOES TO MARIE AND RANDY WITH EVERY PAYROLL**
  (owner, 12/2026: "this is what we should import into skyline for each pay
  period alongside the invoices … use the allocations we have in the portal";
  `lib/payroll/skylineEntry.ts`, `skylineEntrySend.ts`). The "PR082 – Korman
  Payroll Entry" workbook rebuilt: the SAME Payroll Register Harry imports,
  read by its column HEADINGS (`readRegisterGrid`), becomes the 39-line entry
  on 2000 in the workbook's order — cash (0110) credited for net pay, all
  taxes withheld, 401k, loans, HSA; EE medical to 8000-3100; each pool debited
  salaries / fringe / employer taxes (LIK 8000, NI LLC 8010, JV III 8015, SC
  8020 — those three split Reimb / Non-Reimb and carry commissions on -8500 —
  OW 8050, Marketing 7110, Other 8080). Split by the PORTAL'S allocation
  (`invoicerAllocation`; a budget row carries its entity split as `pools`),
  never the workbook's; Butler & Main gets none; a share with no pool or an
  employee not in the allocation posts to Other and the email says so. Column D
  is "MJ", the date and period (PR + month + payroll of the month) come from
  the register. Built on `/api/parse-payroll`, kept (`payroll-skyline-entry`),
  and emailed (`PAYROLL_SKYLINE_TO`, default Marie + Randy, Bcc Drew) once
  every invoice for the pay date has reached AvidXchange, once — checked
  against those invoices TO THE CENT — as are the register's printed totals,
  debits vs credits and the invoicer's tie-out (owner: "shouldnt be off the
  summary report even by $0.01"). Every payroll invoice figure is rounded to the
  cent ONCE in `buildInvoices` and the leftover pennies go on the LARGEST
  invoice's largest line (owner), so the invoices add to the payroll exactly
  (`buildInvoices.test.ts`) (`invoiceTie`: pay less commissions + 401k match +
  employer taxes × the property share); an entry that doesn't tie goes to Drew
  instead. A MACHINE IMPORT — never theme it, and NO $0 ROW (Skyline refuses the file;
  `importLines` drops a line that came to nothing). Checked against the 8/28/2026
  workbook to the cent; pinned by `skylineEntry.test.ts` (synthetic register).
  **MARKETING IS BILLED ONCE — ON THE ALLOCATED EXPENSES, NEVER ON PAYROLL
  INVOICES** (owner: "i dont want to create a mismatch down the road"): the
  entry posts Alison's Marketing share to 2000's 7110-9301, which the
  Allocated Expenses invoices bill to the properties; the payroll invoices
  skip the "Marketing" column. Budget rows (2027+) keep Marketing as that same
  column (`employeeShares`) — spreading it to the buildings billed it twice —
  and the invoicer's tie-out counts it as `marketingTotal` ("billed on the
  Allocated Expenses"), not unexplained. Pinned by `skylineEntry.test.ts`
  (the entry's `invoiced` equals `buildInvoices` on the same payroll).

- **A PAYROLL THE PAYROLL ACCOUNT CAN'T COVER IS FLAGGED ON IMPORT** (owner,
  12/2026: "say what the bank balance you have is and what the payroll is and
  what the approx shortfall is"; `fundingCheck.ts` pure, `fundingCheckSend.ts`).
  When Harry imports the register, the cash it takes — the Skyline entry's
  0110 credits: net pay, every tax, 401(k), loans, HSA — is compared with the
  last Bank Balances import of Chase x1622 (2000 LIK Clearing). Short → Drew
  and Harry are emailed the balance (as of), the payroll and the approximate
  shortfall (`PAYROLL_FUNDING_TO` overrides), once per pay date unless the
  payroll changes, and the Payroll Invoicer shows a red banner; a balance over
  7 days old says so; no balance on file → a banner asking for one.

- **AND AGAIN THE WEDNESDAY BEFORE PAY DAY** (owner, 12/2026: "a reminder on the wednesday before pay day if the clearing account wont have enough"; `fundingWednesday.ts`, cron `/api/cron/payroll-funding`, weekdays 13:10 UTC, acting only two days before a pay day). The payroll is that pay date's register if Harry has imported it, else the last one kept (the email says "est. from the <date> payroll"), against the last Bank Balances import of x1622. Short → Drew and Harry, once per pay date (`payroll-funding-wednesday`). Pay days are ONE calendar: `lib/payroll/payDays.ts` (every other Friday from 5/8/2026 — invoice numbers read it too). **Drew's Work Queue shows the next pay day beside the date** (owner: "a little pay day icon … as a little treat"): "Pay day Friday", green "Pay day today".

- **No separate "2000 G&A GL" import reminder** (owner): 2000 is one of the GLs the General Ledger row already counts (`outstandingGlUploads`), and importing it there sends the Allocated Expenses on its own.

# Whose job is it — Drew's vs Harry's tasks and imports

**The credit-card statement, the payroll report and the SC commissions are
HARRY'S; the BP commissions are NANCY'S** (owner: "files for HARRY to import
not DREW"; "harry doesnt need to see DRews tasks anymore just his own"; "BP
commissiosn are nancy. harry is SC commissions"). `owner` on a task
(`taskDefs.ts`, `ownerOf`, default Drew) and on an import reminder
(`imports.ts`) decides whose it is: Allocate CC Charges and SC Commissions are
Harry's tasks, BP Commissions Nancy's (on the tracker's All view); the
Credit Card Statement and the biweekly **Payroll Report** (ticked when a pay
period is saved — `recordImport("imp-payroll")` in `/api/periods`) are his
imports. Each person's dashboard (Tasks This Week, the daily digest, Data
Imports, the saved-status card) and the Task Tracker's default view show ONLY
their own — Drew / Harry / Marie / All on the tracker. Drew keeps SEEING what
went out: the **AP Outbox** card lists every Credit Card, Payroll, Allocated
and Commissions batch sent to AvidXchange ("visible so i can see if they went
out … just not on Drew to be the one to do it"). Drew's saved-status card is
Allocated Expenses only; Harry's is Payroll + Credit Card.

**RANDY OWNS TASKS TOO** (`owner: "randy"`; owner, 12/7/26): **Process
Management Fees on Interest** (`dec-mgmt-fee-interest`), every December 6th or
the next work day — steps to come from Drew (add them as `instructions`). Randy
has no Task Tracker page, so his tasks show on his dashboard's Tasks This Week
(ticked in the browser, no server write); the tracker has a Randy view for Drew.

**A TASK DUE ON A WEEKEND IS DUE THE NEXT WORK DAY** (`workday` in
`taskDefs.ts`, applied by `effDay`; owner: "push it to the next work day
usually Monday" — Liberty Bank Report and LHSC Cushman on the 15th). One that
would leave its month (end of month on a Saturday) moves back to Friday.

**Pay Avid Bills appears ON ITS WEDNESDAY, not on Monday** (`showFromDueDay`
on the task; owner: "we dont pay until wednesday each week").
`taskOccurrencesBetween(start, end, now)` leaves such a task off every week
list — Tasks This Week, the daily digest, the Monday email, the sidebar count —
until its due day, then keeps it through the week if not ticked. The Task
Tracker's calendar still shows every Wednesday. Pinned by `taskDefs.test.ts`.

**EVERYONE CHOOSES AND CHANGES THEIR OWN PASSWORD** (owner, 11/2026: "let
users select and change their own passwords without me getting involved").
Security (`/security`) carries a **Password** card (`app/security/PasswordCards.tsx`,
`POST /api/site/password` — current + new, `passwordPolicy.ts`: 10+ characters,
not their name, not a common word, not a shared password). Only a scrypt HASH is
stored, one private doc per user (`lib/passwordStore.ts`, `user-passwords/<id>`).
`checkPassword` is the ONE check, for sign-in and change alike, in order: the
password they set in the portal (then ONLY that one works) → their
`SITE_USER_PASSWORDS` entry in Vercel → the shared tier password
(`SITE_PASSWORD`, `HISTORY_PASSWORD` for admin / Drew). **The shared office
password only gets someone IN** (owner, 11/23/26: "personal passwords is
good"): signing in with `SITE_PASSWORD` gives a `pw` session confined to
`/security` until they choose their own (`sharedPassword` in the login
route) — except the shared SERVICE login (`maint`), which several people use,
and the admin tier. A store that can't be
read fails CLOSED (503), never falls back to the shared password. An admin
issues a **one-time password** from the same page (`/api/site/password/reset`,
admin-cookie only via `ADMIN_PATH_PREFIXES`); signing in with it gives a
session flagged `pw` in the signed cookie (`signSiteToken`'s
`passwordPending`), which the middleware confines to `/security` — like the
2FA enroll gate — until they choose their own. Every change / reset is in the
audit log. Changing a password does not sign out other sessions. Pinned by
`passwordStore.test.ts` and `site-auth.test.ts`.

**RANDY (Randolph Lee) IS THE STAFF ACCOUNTANT, READ-ONLY WHILE ONBOARDING**
(owner: "lets make randy his account"; earlier: "without giving him full access
yet"). His profile (`randy` in `lib/users.ts`, access group `accounting`)
reaches the dashboard, properties, rent roll, units, all of `/financials`
(statements, reprojections, T-12, balance sheet, 1099, Bank Balances, budgets —
payroll stays behind `canSeePayroll`), Monthly Statements and the Report
Center. **Read-only is enforced on the SERVER**: `READ_ONLY_USERS` makes
`authorizeRequest` (called by the middleware with the request METHOD) refuse
every non-GET API call except sign-in / out, 2FA and the assistant — several
`/api/financials` routes trust the page grant alone, and a GL upload there
would also fire the Allocated Expenses send to AvidXchange. No Debt Tracker
(its PUT is open to anyone with the page), bank recs, investors, payroll or
invoicers. To give him real work: widen his profile and take him out of
`READ_ONLY_USERS`. Pinned by `authz.test.ts`.
**HE SEES THE FILING TRACKER** (owner, 12/2026: "he needs to be able to"):
the `tracker` nav key and `/tracker/taxes` exactly — not `/tracker`, the Task
Tracker he does not have — so the Sidebar shows the Filing Tracker to him at
all times (it is otherwise a sub-page shown only inside the Task Tracker). Its
ticks are kept in the browser and the K-1 "sent" read is open to any login, so
he needs no write.
**HE SUBMITS CHECK REQUESTS, AND MARIE IS EMAILED EACH ONE** (owner,
12/2026). `/check-requests` is on his profile, and `READ_ONLY_EXTRA_WRITES`
lets him POST `/api/check-requests` EXACTLY — submit (straight to
AvidXchange, like anyone's) and resend — never the imports, the vendor list,
the duplicate clean-up or a delete (the page hides them). He can change or
resend only requests he submitted (403 otherwise). Each one he submits is
emailed to Marie (`notifyMarie.ts`, `CHECK_REQUEST_NOTIFY_TO` overrides):
the request, its coding, whether it reached Avid, the PDF attached — once per
request (`notifiedMarieAt`).

**MANAGEMENT FEES ON INTEREST — RANDY'S DECEMBER TASK** (owner, 12/2026:
"make this into a page and help automate this process … visible to randy";
`lib/financials/mgmtFeeInterest/`, `/financials/mgmt-fee-interest`, Report
Center → Financial). The "Mgmt Fees on Interest Income" workbook rebuilt: the
seven Liberty Bank accounts (`INTEREST_ACCOUNTS` — the two SD accounts, the
three business money markets, Brookwood, Parkwood), each month's interest
CREDITED (the 3rd–5th), plus the property's U&O discount income READ OFF ITS GL
(9190-8501; typeable over it), × LIK's fee — 6%, 4% on NI LLC's SD account,
none on LIK's own (2010) — payable to KORM1. **Import Credit Interest Report**
reads Liberty's Credit Interest report (PDF, Excel or CSV — a line with the
masked account, a date, "interest" and an amount, `parseCreditInterest`) or
Liberty's monthly statements (the bank-rec parser's Credit Interest line); a
credit REPLACES its account-month. **One Liberty Export covers every account and
month** (owner: tick the seven, Deposit, Description "Credit Interest", custom
range, CSV — 84 credits for 2026, all read), so the month cells are READ-ONLY
(a month due and not imported reads amber "Missing"; a banner names them).
**U&O income applies only to the U&O properties** (`uoProperty` on the account: 7010,
7300, 4500) — the others show "—" and no input. Stored per year (`mgmt-fee-interest`);
2026 is the workbook's figures (`SEED_2026`). Each fee is rounded to the cent,
so the total reads $6,430.15 against the workbook's unrounded $6,430.14. Randy
may POST its API (`READ_ONLY_EXTRA_WRITES`); his task `dec-mgmt-fee-interest`
(December 6th or the next work day, once the December statements are out)
links the page with the steps, and it is on his sidebar under Financials (nav key `mgmt-fee-interest`, Randy's profile only). Excel export with live formulas. **Once every account has all twelve months,
the year becomes MARIE'S EIGHT DRAFT CHECK REQUESTS** (owner, 12/2026: "once its all in
it should make a check request … for that money to go to LIK", then Marie's
additions to the workbook; `checkRequests.ts` pure — `CHECK_PLAN`,
`checkRequestSync.ts`): three INTEREST TRANSFERS to operating — x7216 (2010,
Cash Acc # 3), x7448 (4000, # 2), x8276 (2010, # 4), coded <entity>-0110-0000,
JE DR <entity>-0110-0000 / CR <entity>-0430-0000 — and five MGMT FEE DEPOSITS
to KORM1 — x7448 (4000's second), x6888, x9436, x8177, x8086, all Cash Acc # 1,
coded 6610-8501, LIK's JE DR 2010-0110-0000 / CR 2010-4510-0000. Each request
prints its JE (`journal`) at the foot of its PDF and carries a CALCULATION
BACKUP page (`interestBackup`: the account's twelve months, U&O, income, fee),
saved PENDING — nothing goes to AvidXchange until someone opens it on
Check Requests and presses Send. Made on the page's next read / save; the ids
are kept by `<last4>:transfer|fee` (`mgmt-fee-interest-checks/<year>`; the first per-entity record reads as each entity's fee), a pending draft follows the
figures, a sent one is never touched, a deleted one is not made again. They
carry `origin: "mgmt-fee-interest"`, so Randy (read-only) may change and send
them whoever's login made them. The page's banner links each one. Pinned by
`compute.test.ts` / `export.test.ts` / `checkRequests.test.ts`.

**TAMI PROCESSES THE TENANT RECEIPTS — A NARROW VIEW** (owner, 11/2026:
"she really just needs a constrained narrow view into this process"; "do not
give her access to operating statements or reports either"; "hide rent roll
property info for tami too"). Her profile (`tami` in `lib/users.ts`, access
group `accounting`) reaches ONLY: her dashboard, Receivables (formerly Monthly Statements and Receipt
Reconciliation, which she WORKS — payments, credits, the laser import, tenant
links, receipt emails), and unit pages read-only (for a tenant's contacts). No
Rent Roll, Property Info, Operating Statements or Report Center
(`NO_REPORT_CENTER` — the `/reports` landing is otherwise open to everyone,
and the sidebar hides it). Her writes are confined by `WRITE_SCOPE` to
`/api/tenant-statements` and `/api/cam-recon/tenant-link`. **Her dashboard is
RECEIVABLES** (`app/dashboard/ReceivablesOverview.tsx`, returned for `tami`
the way `maint` gets its own): from the newest laser statement through the
same `/api/tenant-statements/[period]` Monthly Statements reads — Open A/R /
Past due / Open credits / Net credit tiles, Tenants with open credits (the
Open Credit tracker's bands) and Tenants with open A/R (most past due first);
each tenant opens in Receipt Reconciliation (`?period=&unit=`). Pinned by
`authz.test.ts`.

# Known data gaps / accepted exceptions (do NOT re-flag as bugs)

- **Payroll allocation — Harry Feldman is billed 90% shopping centers / 5% 0800 / 5% Eastwick (9200)** (owner, 12/2026: "we cant actually bill middletown … i dont want to have it unrecovered"). His allocation WORKBOOK row still carries 5% Middletown (no property code), reading 94.86%, so `invoicerAllocation` gives any workbook row short of 100% the next year's payroll-budget split instead — only if that split reaches 100% (`fillFromBudget`'s `onlyComplete`; pinned by `fromPayrollBudget.test.ts`). The 2027 budget carries his 90 / 5 / 5; from January the budget allocates everyone anyway. Joe Menard no longer works here — he was only ever in the old PR082 workbook, never the portal.

- **Whitpain Associates (WHIT) and Cherrywood JV (CWD) are NOT budgeted** (owner).
  They carry debt on the Statement of Values (~$47.6M / ~$17.3M) but have no
  budget, no draft and no loan in the Debt Tracker — that is by design, not a
  missing loan. Don't flag them as debt-tracker gaps.

# THE NEW LOOK — the portal's one design system (read before ANY UI work)

Owner, 11/2026: "every page needs a big cleanup and needs to work together";
"restrained and meaningful". The reference is the design canvas "KCP Portal —
Cohesive Dashboard & Style System" (claude.ai artifact 825e41d9-…). It is LIVE
FOR EVERY STAFF LOGIN (owner, 11/2026: "roll this out to everyone";
`isSkinReviewer` in `app/components/SkinToggle.tsx`), each with the switch
back to classic in the sidebar; public pages stay classic. Build EVERY new or
touched UI to it.

- **Color**: navy `#0B4A7D` is the ONLY accent. Green `#067647` / red
  `#B42318` / amber `#B54708` mean done / wrong / needs attention and nothing
  else. Neutrals: canvas `#F4F6F9`, border `#E4E7EC`, hairline `#EAECF0`
  (`var(--hairline)`), ink `#101828`, secondary `#475467`. Violet is AI only.
  No tinted boxes to say status — say it in WORDS in the row's meta column.
- **Type**: Hanken Grotesk; codes (unit refs, GL accounts) in `<code>` — navy
  IBM Plex Mono. Text floor 14px for older readers: small inline sizes are
  written `fontSize: "var(--fs-12)"` (tokens `--fs-9`…`--fs-14`), NEVER a bare
  number under 15 — `lib/ui/noDrift.test.ts` fails the build on one.
  Page title 44px, card titles 17px, tile figures 32px.
- **Shapes**: cards 12px radius, 1px border, no glow. Controls (buttons,
  dropdowns, inputs) 8px, 42–44px tall — never pills. `.btn` / `.btn.sm` /
  `.btn.primary` from globals; never restyle a button inline.
- **NO THICK RAILS** (owner: "i hate that thicker line above net due … when
  theres one thick line on the side i do not like it either"): no 3px+
  coloured bar down a card's side or across its top — cards, callouts, modals
  and tiles all take the 1px border; a total tile (`.pill-total`) is a 1px
  brand outline with a brand label, no inset bar. Say status with an icon and
  words. The ratchet counts them (max 2: `PlanTip`'s colour rail, which the
  owner asked for, and the reservation calendar's events).
- **Checks**: ONE check — `RoundCheck` (`app/components/RoundCheck.tsx`): grey
  circle open, green filled with a white tick done. Native checkboxes are
  drawn the same way by globals. Never hand-build a square checkbox.
- **Lists**: hairline rows (`className="task-row"`, `padding 11px 2px`,
  `borderBottom 1px var(--hairline)`), icon or check on the left, title
  14–16px/600, meta + status on the right. No boxed, tinted rows.
- **Icons**: Lucide only (`lucide-react`), `strokeWidth={1.75}`, sizes
  16 / 20 / 24. NO emoji (✅ ⚠️ 📄 🕗) and NO text arrows or glyphs (→ ▾ ▸ ×)
  in UI — `CircleCheck`, `TriangleAlert`, `ChevronRight`, `ChevronDown`, `X`.
  A link that goes somewhere is `className="text-link"` + `ChevronRight`.
- **Hovers**: always `HoverCard` / `TipCard` (charts: `ChartTooltip`, which
  draws the same card). Sizes come from `--tip-*`; never a native `title=` on
  a figure.
- **Tables**: `th`/`td` from `tableStyles.ts`; 14px caps grey headers, ~48px
  rows, figures right-aligned and tabular, totals bold under a 2px rule; only
  the variance column is coloured, past the $500 floor. Money: no $ in cells,
  $ on totals and tiles, negatives in (parens), zero as an em dash.
- **One Export menu** per page (`DownloadMenu`), expand by clicking the row,
  row actions as a PDF chip + a ⋯ menu.
- **Writing**: LEAN TIGHTER AND CLEANER (owner: "tighter and cleaner is
  usually better way to lean") — short form over sentences ("Snow Removal
  (+$81/mo) — left out of '26 estimate"), one format for every row of a list
  (no % on some lines and not others). Buttons say what happens ("Send $18,327 to AvidXchange");
  errors in plain English; one word per status; names in Title Case ("Harry",
  not "HARRY").
- **A page header is ONE row of controls and ONE meta line** (Operating
  Statements, 11/2026; owner: "the header hero is a little busy and
  cluttered"). Row: the page's pickers — PROPERTY FIRST, then the period —
  as `HeaderSelect` on the LEFT; every action on the RIGHT — the import
  button first, then Display, Open, Export (owner: "grouped with the
  display button"). Meta line, muted 14px: "Imported <when> by <Name>",
  any check that passed in words with its icon ("GL ties" + CircleCheck, a
  `HoverCard` for the detail), and the (i) for import steps. A check never
  floats as a pill in the tile row.
- **EVERY PAGE HEADER IS `PageHeader`** (`app/components/PageHeader.tsx`;
  owner, 11/2026: "keep refining some pages heros … consistent"): the title
  with an (i) holding the page's description (`info` — the paragraph that used
  to sit under the title), the pickers (`HeaderSelect`, property first) on the
  left of the controls row, the `actions` on the right (import first, menus,
  the one primary action last — on the title's row when there are no pickers),
  then ONE `MetaLine`. **A property in a picker, header or option is
  `propertyLabel(code, name)` — "9510 · Shops of Lafayette Hill" — and a
  tenant `tenantLabel(suite, name)` — "104 · Shear Sensation"**
  (`HeaderSelect.tsx`; owner: "a lot of inconsistencies in how we do tenants
  and property dropdowns"). Never "—", never a page's own copy of
  `HeaderSelect` (four pages had one and drifted), never pickers boxed in a
  card under the title — `noDrift.test.ts` fails the build on each and caps
  the pages still hand-building a title (lower `HAND_BUILT_TITLES_MAX` as they
  move). Never a paragraph under a title, a boxed `select-brand`
  beside it, a row of buttons on its own line, or a text "+" on a button (the
  Lucide `Plus`). The KORMAN wordmark is hidden in the new look (the sidebar
  carries it). An Export `DownloadMenu` is a white menu, not navy — `variant`
  defaults to `default`. EVERY STAFF PAGE IS ON IT (sweep 11/19/26). **Every staff header carries an `info` (i)** — one or two sentences on what the page does (owner: "a nice touch"); `noDrift.test.ts` fails a PageHeader without one (the tenant portal aside). The only
  pages that still draw their own title are deliberate: the dashboards (Work
  Queue, the greeting), the property and unit DETAIL pages (hero), embedded
  panels (Monthly Review, the rent-review view) and Bank Balances' hidden GL
  view — `HAND_BUILT_TITLES_MAX` (11) holds them. **The white box holds the
  pickers, actions and meta line (and a page's quote inputs, as NNN Quote);
  KPI tiles sit BELOW it** (owner: "the box should cut after the pickers
  before the … KPI boxes") — NNN Quote is the reference.
- **NO DROP-ZONE CARDS** (owner: "the drop the october 2026 folder here is different than the other import buttons"): an import is the header's `.btn.import` + its (i) (where the files live, as a `FilePath`), and drag-and-drop lands on the header (`PageHeader`'s `dropHandlers` / `dragging`). Bank Recs' dashed "Drop the folder here" box went for this; its folder picker is a button inside the (i).
- **A FILE DROPPED ANYWHERE ON A PAGE GOES TO ITS IMPORT** (owner: "allow user to drag and drop files on all pages instead of having to click import"; `PageDrop`, mounted once in `AppShell`). A page opts an import in by marking its hidden file input `data-import="<Thing>"` ("Laser Statement", "Rent Roll"); the drop is fed through that input (`feedInput`), so the page's own import runs unchanged. An attachment input (receipt, floor plan, check image) is never marked, so it never catches a stray drop; a drop target that handles its own drop wins. A file only one import accepts (by its `accept`) goes straight in; several (Receivables' Laser Statement and Credit Balance Report both read .xls) → "Import this file as…". A NEW import input gets `data-import`.
- **Imports are `.btn.import` with the Lucide `Upload` icon, labelled
  "Import <thing>"** (Import GL, Import Rent Roll, Import Laser Statement,
  Import Credit Balance Report): a SOFT NAVY TINT, so it reads apart from the
  white dropdowns and menus without competing with a primary action (owner:
  "if all the dropdowns are white then should the import button be a color?
  … more subtle but still some sort of contrast"). It sits on the RIGHT,
  FIRST in the action group, before Display, Open and Export — the pickers
  alone on the left read as the page's title (owner, 11/2026, reversing the
  earlier "beside the pickers"). Navy `.btn.primary` is for the page's one forward
  action, never an upload.
- **A page's property / period pickers are `HeaderSelect`**
  (`app/components/HeaderSelect.tsx`; owner: "feels more crisp since its a
  good size without the boxes … put property first before the period"):
  22px / 800 borderless text with a chevron over an invisible native select
  (`.header-select` in globals), the property in ink, the period muted.
  Operating Statements (property · month · year), Reprojections (property ·
  year), Rent Roll and Monthly Statements (month). A boxed `select-brand` is
  for a picker inside a card or form, not the page header. Reprojections has
  no link to Operating Statements (owner).
- **EVERY page's display controls live in ONE Display menu** (`DisplayMenu`
  + `ToggleRow` / `CheckRow` / `MenuSection`, `app/components/DisplayMenu.tsx`;
  owner: "nesting the display controls in a menu to declutter … should apply
  to all pages"): Operating Statements, Reprojections, T-12, Budgets, the
  Move-Out Close-Out, Monthly Statements (show-only filters + order), Units
  (vacant only + columns), Revenue by Tenant ($ · $/SF, contracted /
  speculative). Never a row of segmented toggles across a header. **The header menus
  read as their ICONS at every width** (owner: "only show the text on hover …
  universal decluttering"): sliders for Display, external-link for Open,
  download for Export, ⋯ for Actions — square icon buttons with NO chevron
  (owner: "do we need these down arrows"), opened by a CLICK, never on hover
  (a hover menu opens by accident and closes as you reach for an item);
  `.menu-btn-label` hides the word and
  `.icon-tip` (`data-tip`) shows the name on hover at once; the label stays as
  aria-label. Only the tenant portal keeps the word (`showLabel` on
  `DownloadMenu`). Import buttons and the page's one primary action keep
  their words.
  Settings someone rarely changes go in it too, not on the page: the variance-highlight thresholds, "Import monthly totals only".
  How-to text ("Import the Detailed General Ledger…") lives in the (i).
- **A tile says the figure, and the comparison in words under it**: "NOI ·
  Sep" / "$7,543" / "$6,173 better than budget". Abbreviate a label that
  would wrap (NOI, YTD); never a two-line label pushing the figure down, and
  never a variance as the tile's big number.
- **AI actions are `.btn.ai` with the Lucide `Sparkles` icon**, violet in
  both looks (studio keeps it by its own rule), Title Case ("Explain Flagged
  Lines", "Monthly Brief"). An action that only makes sense when something
  exists (Clear AI Notes) is HIDDEN until it does, not disabled.
- **Names are Title Case wherever a record stored them in caps**:
  `titleName` (`app/components/LastImported.tsx`) — "by DREW" read as a
  shout.
- **ABBREVIATIONS ARE ONE LIST: `lib/ui/abbrev.ts`** (owner: "abbreviate
  Year to Date as YTD to prevent wrapping … NOI, Bud Ann … Maint. … Op Ex …
  TI … LC"). YTD, NOI, CAM, Op Ex, TI, LC, G&A, RE Taxes, Ann. Bud, Reproj,
  Var, Reimb., Maint., Admin, SF, Avg, Debt Svc, Rev. (revenue), TTL (total), Reproj. (reprojected), and "and" → "&". Use them only where space
  is tight — column headers, tile labels, a statement's line column on a
  narrow window — through `<Abbr text=…>` (`app/components/Abbr.tsx`),
  which renders both forms and shows the short one when its `abbr-scope`
  card (under 1100px) or KPI tile (under 230px) is narrow, the full name on
  hover. Titles, section headings at full width and hovers keep the full
  name. Never type a short form inline — add it to the list.
- **EVERY PAGE WORKS IN A NARROWER WINDOW** (owner: "important to be ready to
  function at different size windows"). Check a page at ~900px wide before
  shipping it. The rules that make that hold: KPI tile rows WRAP and their
  figures scale with the tile (`.pills` above 720px); a two-column layout
  stacks rather than squeezing (`.queue-grid`, `.tracker-layout` under
  1280 / 1180px); a form row of many fields drops to four, then two, to a
  row (`.entry-form` / `.entry-grid` container queries); a `display: grid`
  holding a wide table needs `gridTemplateColumns: "minmax(0, 1fr)"` or the
  table pushes it off the page; the header wordmark hides under 1280px.
  **Stacked statement cards scroll TOGETHER**: give each scroller
  `data-scroll-group="statement"` (`ScrollSync` in AppShell keeps them in
  step) and a totals strip `quiet-scroll`, so Total Op Ex / NOI never carry
  their own slider. **A column with nothing in it shrinks**: Operating
  Statements' Notes column collapses to an add-note icon when no line has a
  note, and the tables' sideways floor drops from 1000px to 760px with it.
- **EVERY STATUS CALLOUT IS `StatusBanner`** (`app/components/StatusBanner.tsx`,
  `.status-banner` in globals; owner, 11/2026, holding up "October 2026 has been
  sent to AvidXchange": "i love … the big checkmark its clear what happened …
  the warning card should be the same format … consistent for all warning
  prompts like its time to import the GLs … with the clock icon"). A big
  filled disc, the headline in the tone's colour, ONE meta line (who / when /
  how much, or what to do), actions on the right. `success` (check) = done —
  sent, signed off, ties; `warning` (triangle) = needs attention — not sent,
  ready to send, to review; `warning` + `icon="clock"` = it's TIME to do
  something — post a month, import a fresher file; `danger` = wrong — doesn't
  tie, not posted, failed, an error; `info` = a neutral fact. `compact` is the
  same shape inside a card or modal. Never hand-build a tinted callout box
  again — the Allocated invoicer, Payroll / CC "ready to send", Operating
  Statements (time to post, debt not posted, errors), Receivables freshness,
  T-12 missing months, Bank Recs and Month-End Close sign-off, the move-out
  close-out's GL notices and the K-1 send results all use it — and so does
  every page error ("Something went wrong"), every import / save result, the
  dashboard's reminder notices (bank recs, ACH & wires, option notice dates,
  bank transfers), the morning digest's files to import, and Greg's tenant
  emails due. Public pages (tenant portal, forms, login, the website) keep
  their own look.
- **THE NEW LOOK PAINTS FIRST, NEVER A FLASH OF CLASSIC** (owner: "when i
  refresh the page or switch users sometimes it flashes the old style on the
  sidebar"). The pre-paint script in `app/layout.tsx` turns the new look on
  unless the browser saved "classic"; AppShell never clears that choice and
  does nothing while no one is signed in mid-switch; `useStudioSkin` reads it
  in a layout effect, before paint. **The SERVER draws the real person's
  first frame** (owner, again: "i still see old sidebar when i refresh" — the
  first frame was ADMIN's sidebar and the classic dashboard, swapped once the
  browser asked /api/site/status who was signed in): `app/layout.tsx` reads
  the site cookie (`verifySiteToken`) and passes `initialUser` /
  `initialActive` / `initialSkin` to `UserProvider`. The two browser-side
  choices are mirrored into cookies by `lib/ui/firstPaint.ts`
  (`rememberActiveUser` — the profile admin / Alison are viewing, set by the
  logins and the switcher; `rememberSkin` — only "classic" is recorded).
  Never set `kcp:activeUser` or `kcp:skin` without them.
  **The server also puts `data-skin="studio"` ON `<html>` itself** (signed-in
  staff request, skin cookie not "classic"; `suppressHydrationWarning`), and
  that is what actually stopped the flash (owner, again, 11/16/26): ANY
  hydration mismatch makes React discard the server HTML and redraw from the
  root, resetting `<html>` to its props — the pre-paint script's attribute was
  wiped and the page sat in classic until AppShell re-applied it. The worst
  mismatch was **the Work Queue's date**: the server's today is UTC, so every
  evening after 7pm Eastern it drew "Tuesday" against the browser's "Monday"
  (and different overdue counts). The queue now draws in the browser only
  (`mounted`; the loader on the first frame), and its date / greeting read
  Eastern time. A page that renders TODAY on the first frame must do the same.
  AppShell clears the look before paint on a public page, and keeps the skin
  cookie in step with the browser's choice.
- **BUTTONS ANSWER THE PRESS** (owner, 12/2026: "when the button is pressed
  it's more responsive and dynamic vs static"; globals.css, after `.btn:disabled`).
  Every `.btn` sinks to 96% on press and springs back; its Lucide icon plays
  ONCE on hover / focus — download drops into its tray, upload rises, external
  link heads out, send takes off, copy's back sheet slides out, Display's
  sliders slide, refresh turns, plus turns, sparkles twinkle, ⋯ hops, a
  `.text-link` chevron leans right. Keyed on Lucide's own classes
  (`svg.lucide-<name>` and its children's order), so a button gets it by using
  the icon — nothing to add per page. Never a loop at rest; off under
  reduced motion. A new icon's motion goes in that one block.
  **AND IT SAYS WHAT HAPPENED** (owner, 12/2026: "its good when theres
  something happening like download, sending, copying, saving"; `ActionFeedback`,
  mounted once in AppShell; the word from `doneWord` in `lib/ui/actionFeedback.ts`,
  pinned by its test). The `.btn` just pressed is credited with the `/api/`
  requests it starts (and any started within 450ms of the last, so a batch
  send is one action): still out after ~220ms → `data-working` (its icon keeps
  moving, a soft sheen); all back → `data-done` for 1.6s, the button green
  with a tick and ONE word — Saved / Sent / Imported / Published / Done by the
  button's own words, Downloaded for an attachment or a page-saved file
  (`<a download>` click), Copied for the clipboard; a failure → one shake and
  a red edge (`data-failed`), the page says why. A plain read says nothing. A
  click inside `[data-action-root]` (the Export menu) is credited to its
  button. It only sets state attributes, never what a button does; a button
  that needs nothing new gets it for free.
- **ONE LOADER: `LoadingState`** (`app/components/LoadingState.tsx` — the
  skyline + skeleton; owner: "bank rec loading state is different… should it
  be"). Every page's first load and every long run show it; a long one-request
  run passes its likely stage as `status` and a clock in `context` (Bank Recs'
  `ReconcilingCard`). AI work is the exception (`AnalyzingBar` / `ThinkingCard`).
- **The ratchet** (`lib/ui/noDrift.test.ts`): counts of emoji, text arrows,
  inline hex colours and tinted fills may only go DOWN. When a sweep removes
  some, lower the baseline in that test in the same change.

# Orientation — Randy's onboarding (/onboarding)

Owner, 11/2026: "take this handbook and make like an onboarding orientation
thing that has different modules for him to click through … nothing too
complex or too beginner". Built from the New Accountant Handbook: fourteen
short modules in four parts (`lib/onboarding/modules.ts` — lesson blocks and
the portal pages to open), the handbook's 90-day checklist
(ticked with Drew) and its glossary (searchable). Progress is on the server
(`onboarding-progress/<user>`, `/api/onboarding`) so Drew follows along by
viewing as Randy; `/api/onboarding` is in `READ_ONLY_WRITES_ALLOWED` so Randy,
read-only, can still record it. **The handbook .docx carries EINs and bank
details**, so it lives in PROTECTED STORAGE (`lib/secureFiles.ts`) and is served by
`/api/onboarding/handbook` behind the `/onboarding` grant — never from
`/public`. Randy's dashboard leads with `OrientationCard`; the sidebar's
Orientation item shows only to a profile with the explicit `onboarding` key.
A new hire = add them to `ONBOARDING_LEARNERS` and give their profile the key
and path. A module's content changes in `modules.ts` only; `modules.test.ts`
checks every portal link is a page the learner can open. **Lessons carry no
EINs or full account lists** — the handbook does. **NO QUIZZES** (owner: "i
dont think we need to quiz him but make it an interactive click through
module where the goal is to actually get him to understand … visual and
graphical and engaging"): a module is a STEP-THROUGH LESSON
(`app/onboarding/lessons/`, `interactive` on the module) — a short
explanation beside a stage he plays with, Back / Next, progress segments,
finishing marks it done. The sample is **How Money Moves Between Entities**
(`MoneyMoves.tsx`): pay a bill from 2000, pick the suffix and watch the
buildings light up, slide the amount through the REAL `ALLOC_PCT` with the
$100 hold, build an `AE` invoice, pay 2000 back to zero, the other flows
(6610 vs 4510 tips the scale). Every lesson runs in ONE shell (`app/onboarding/lessons/kit.tsx` — `LessonShell`,
`Node`, `Toggle`, `Pick`, `Panel`, `Recap`) and is registered by module id in
`lessons/index.ts` (`interactive: true` on the module; `modules.test.ts` checks
the registry). ALL FOURTEEN are interactive (11/2026); the Portfolio lesson
shows the Interplex campus map and building photos and each designed centre's
photo and site plan, from the public website assets. Example figures inside a
lesson are labelled "Example". A module's text blocks stay as the fallback
(and "Mark as Done") if its lesson is ever removed from the registry.

**`/quick-links/` is PUBLIC in the middleware matcher**: the logos were gated
like pages, so every login but Drew and admin got a redirect instead of the
images.

# Quick links — the outside systems, on every dashboard

`lib/quickLinks.ts` (`QUICK_LINKS`, `quickLinksFor`; owner, 11/2026: "especially
helpful for Randy to get started"): Skyline (the SS&C Workspace Citrix page),
AvidXchange (invoices), and the bank logins — Chase, M&T, Liberty Bank — which
show ONLY for Drew, Randy, Harry, Alison and admin (`BANKING_USERS`; owner:
"tami, nancy, greg, jay, charles dont need to see bank links"). Drawn by
`app/dashboard/QuickLinks.tsx` as LOGO-ONLY tiles (`.quick-link`: the SHORT
logo mark, 128px squares in `public/quick-links/`; the name on hover via
`data-tip` — owner: "just show the logos … without the app name"), new tab:
a "Quick Links" card at the TOP of Drew's Work Queue's right column (`card`;
owner: "grouped like where Bank Balance task is on the right"), and for
everyone else in the TOP-RIGHT CORNER of the dashboard header (`compact`;
owner: "could quick links go up in the top right corner … for others too";
"drews are good where they are") — the main dashboard, Tami's Receivables and
the service dashboard. A new link is ONE
entry in that list (`quickLinks.test.ts` checks the bank audience and that
every icon exists). The long wordmarks are not used — a tile is too small.

# Month-End Close — /close (Drew + admin while he reviews it)

Owner, 11/2026: "i like the closing checklist … i like to know when i need to
import which files … pending close out progress as well". `/close?month=`
(default last month, Eastern) and a **Month Close** card on Drew's dashboard
(`MonthCloseCard.tsx`). NOTHING IS KEYED: `buildMonthClose`
(`lib/close/monthClose.ts`) reads the GL schedule (`outstandingGlUploads` as of
the 25th of the month after — names each property still owed; a FUND — PJV3 /
PNIPLX, a Skyline portfolio with no GL to export — is posted as far as all its
buildings are), the rent-roll
history, the next month's laser statement, the bank-rec run, the AvidXchange
send log (Allocated, Credit Card, Payroll by pay date — 2 needed —, Commissions
at a quarter end; a `partial` send is not a send) and the move-out queue
(`closeOutStage`: waiting on the GL → ready, send to Nancy / Harry → with them →
approved, charges to Tanya). Flags to Investigate is counted by the PAGE from
the review route (its sweep is too slow for this read) and only counts as clear
once every GL is in. Sign-off (`month-close/<YYYY-MM>`) opens when nothing is
left and the server re-checks before stamping. Pure parts in
`monthCloseMath.ts`, pinned by its test. Next: it becomes the first piece of
the per-person work queue (canvas board "Work Queue").

**DREW'S DASHBOARD IS THE WORK QUEUE in the new look** (`app/dashboard/
WorkQueue.tsx`; owner: "left is what i see vs right when is what you
promised"). Drew + admin, ONLY while the skin is on (`useStudioSkin`) — classic
brings the old cards back. Greeting, Needs me / Waiting on others / Everyone /
Done tabs, Overdue · Today · This week · Later, a detail panel (what's left,
the close-out trail) and the Month Close card on the right. It replaces Tasks
This Week, Data Imports, the Month Close card and Pending Close-Outs for him;
the rest of the dashboard follows. Items come from the tracker tasks + to-dos,
the import reminders (a weekly import that is also a task is listed once), the
close (bank recs, Avid sends, close-outs by `who`), unsent AvidXchange batches
and the month's flags. Approve / Send back / comments in place need the shared
queue store — until then a row opens the page that does it.

# Action items — ONE list for the dashboard AND the sidebar badges

Owner, 11/2026: "audit everyone and make sure their sidebar notifications are
displaying properly when there are action items … any action items should
also appear under Action Items on his dashboard and really anyone who has open
action items". `useActionItems` (`app/components/useActionItems.ts`) builds
each person's open items from the SAME endpoints their pages read; the
dashboard's **Action Items** strip renders them (`StatusBanner compact`) and the
sidebar counts them on the page that does the work (`nav`, `badgesByNav` — the
Dashboard item when the work is on the dashboard). So far: seasonal tenant
emails due and WEATHER emails (Greg, `/communications`), the month's Tenant
Notices to approve (Greg), credit-card charges to code (the cardholder's own —
My Card Charges / the dashboard — or the whole statement on the CC Expense
Coder for Harry), new website tenants to describe (Harry, Dashboard), move-out
close-outs ready (Drew / Nancy / Harry, Dashboard), a batch processed and not
sent to AvidXchange (Allocated → Drew, Payroll / Credit Card → Harry), a
quarter's CAM not sent (Drew, CAM Reconciliation), receipts ready to apply
(Tami, Receivables). Reservations, Requests, the Task Tracker and the imports
due keep their own badges. **A new reminder anywhere goes in this list**, never
as its own dashboard card — the "Tenant Emails to Send" card and
`TenantNoticesReminder` were folded in for this. Drew's dashboard is the Work
Queue (which carries his items); the strip is everyone else's.

**WEATHER → GREG'S WEATHER EMAILS** (owner: "track the weather for … 8
neshaminy interplex trevose PA and if the forecast is predicting extreme cold,
extreme heat, snow, ice or storm … prompt greg … 24-48 hours before"; "if it
drops below 15 degrees prompt extreme cold alert"). `weatherSignals`
(`lib/communications/weather.ts`, pure, pinned by `weather.test.ts`) reads the
National Weather Service forecast and active alerts for the Interplex
(`INTERPLEX_POINT`, gridpoint PHI 56,88; `weatherLoad.ts`, free, no key, cached
30 min) over the next 48 hours: ≤ 15°F → Extreme Cold Alert, ≥ 95°F → Heat
Wave Alert, snow / sleet / freezing rain / ice at 40%+ → Snow & Ice Alert,
severe wording, winds 40+ mph or an NWS severe / wind / flood alert → Severe
Storm & Outage Alert (NWS winter, cold and heat alerts map too). A send of that
template in the 72 hours before clears it (`stillToSend`). **Snow or ice coming also puts
"Line Up Salting & Plowing" on Greg's list** (owner) — read from every signal,
not cleared by the email, one per storm (`plow-<start day>`), ticked **Done**
once he has called (`dismissable`, `markActionDone`, kept per browser). `GET
/api/communications?weather=1`; a forecast that cannot be read shows nothing,
never "all clear".

# Occupancy — ONE property list, ONE rule, everywhere

**THE OFFICE WORKS' SHARED ROOMS ARE COMMON AREA, OUT OF ITS OCCUPANCY** (owner,
12/2026: "these are not tenants … even if there are dates in skyline just
remove it"; "shouldnt count towards office works occupancy";
`lib/rentroll/commonArea.ts`, pinned by its test). A 4900 unit that is shared
space by suite or name (`isSharedSpace` — conference rooms, the courtesy
office, break / lounge areas …) and bills no rent is marked `commonArea` and
taken out of the property's total, occupied and vacant SF — at import
(`parseRentRollExcel`) and on every read (`composeCurrentRoll`, so older
snapshots too). `occupancyOf` skips it, the rent-roll import's changes list
never calls it a new tenant, and the Rent Roll page labels it like an amenity.

Owner, 11/2026 (Alison's dashboard read 74.2% on Portfolio Occupancy and 74.6%
on the Monthly Review: "which one is right … the data needs to be consistent
and correct"). Neither was: the card's hard-coded Retail list had no 9000
Butler & Main, and the review dropped the common rooms from the total while
the rent roll counts them occupied. Now both read `lib/properties/
portfolioGroups.ts` — the group lists (`BUSINESS_PARK_CODES`,
`SHOPPING_CENTER_CODES` with 9000, residential, Office Works, LIK) and
`occupancyOf` (a common room / `amenity` is OCCUPIED SF, as
`parseRentRollExcel` totals it; it is still not a unit to lease). The review
reads the roll with `rollAsOf` (each property as of the month), never the
month's raw upload. Pinned by `portfolioGroups.test.ts`. On the DASHBOARD the
Monthly Review is TRIMMED (`embedded`): no occupancy tiles (the Portfolio
Occupancy card's) and no Financial / Operations cards — one row (NOI · YTD with
its budget variance, open service requests with the month's new / completed),
then By Group; the full view / print keeps everything. **Alison's dashboard
carries Bank Balances under Portfolio Occupancy** (`BankBalancesCard` — the page's tiles and groups
through the SAME `balanceSummary`, `lib/financials/bank-balances/summary.ts`,
which the page's tiles now read too).

**NO IMPORT REMINDER IS DRAWN BEFORE THE IMPORT CHECK ANSWERS** (owner,
12/21/26: "import november GL is on my task list … i see it for like 2-3
seconds then it goes away"). The Work Queue, Tasks This Week and the daily
digest drew the import reminders off empty state, then `/api/tracker/
import-events` came back with the GL coverage saying every property was in.
Each now holds the reminders until that call answers (`importsKnown`), so a
done import never flashes up and an undone one never reads "all imported".

# Every import prompt carries an (i) with its steps

Owner, 11/2026: "next to import prompts should be a little info i icon that has
the steps … to help guide someone to access the report or file". ANY place the
portal asks someone to import a file — the work queue, Data Imports, Files to
Import This Week, the Month Close card, /close — shows `ImportStepsButton`
(`app/components/ImportStepsButton.tsx`) beside the title: click for where the
file comes from (a menu path), the numbered steps, a one-line note, and a link
to the page that imports it. The steps live in ONE place,
`lib/tracker/importSteps.ts` (`IMPORT_STEPS`, keyed by the import reminder's id;
`CLOSE_ITEM_STEPS` maps the close checklist's ids) — never re-type steps on a
page. A new import reminder needs its entry there (`importSteps.test.ts` fails
without one), and a new import prompt anywhere takes the icon. The Credit Card
(AmEx) and Payroll Register entries are a first pass — confirm the source
system's menus with Harry and correct them there.

**EVERY IMPORT BUTTON OPENS IN THE FOLDER IT WAS LAST USED FROM**
(`pickInto(inputRef.current, "<id>")`, `app/components/pickFiles.ts`; owner:
"so it opens to the right folder each time"). A site cannot name a folder
path for the picker, but Chrome / Edge's file picker remembers the last folder
PER id, so each import keeps its own (laser-statement, credit-balance,
rent-roll, general-ledger, bank-balances, credit-card, rent-schedule,
insurance-sov, bank-recs, budget-workbook). The picked files go back through
the page's own hidden input, so its onChange runs unchanged; Firefox / Safari
get the ordinary picker. A new import button calls `pickInto`, never
`ref.current.click()`.

**AN IMPORT CAN PULL ITS NEWEST FILE STRAIGHT FROM THE SHARE DRIVE** (owner,
11/2026: "apply these pull from the share drive for more reports … much
faster and easier"). The folder icon beside an import (`SharePullButton`,
`app/components/`) reads the OneDrive-synced KCP - Documents folder, connected
ONCE per browser (`shareFolder.ts`, `SHARE_ID`, kept in IndexedDB; Chrome /
Edge only, hidden elsewhere) and hands the file to the page's own input
(`feedInput`), so the import runs unchanged. Where each report lives and which
file to take is ONE list, `lib/shareDrive/pullSpecs.ts`: reports are saved
with the MONTH NUMBER in front ("10 PALL.xls", "11 RR.xls"; owner: "i can do NN
for all reports") and the highest wins; the year folder is filled in, falling
back to last year early in January. So far: the General Ledger (newest PALL +
PFUNDS in `!{year} Year End\Reports to Eisner\Monthly GLs` — the
single-property files there predate PALL and are never taken), the Rent Roll
(`Shared\Properties\Monthly Rent Rolls\{year}`), the Credit Balance Report
(`Shared\Monthly Reports\Credits` — no year folder, so the MOST RECENTLY
SAVED file, `newestSaved`), the Laser Statement (`Billings and Statements\{year}
Billing and Statements\<N Month>\Laser Statements` — the newest month folder
with files, `monthFolders`; every PDF, building groups before single-tenant
re-runs), and Marie's bank recs on
Workpapers. A new one is a spec there + the button beside the import.
A browser cannot read a folder without a click; hands-off needs the Graph app.

**A FILE OR FOLDER PATH IS ALWAYS `FilePath`** (`app/components/FilePath.tsx`;
owner: "file paths should have a format too"): a quiet chip with a folder icon,
the path in navy mono, `{year}` filled in, any part still to choose
(`<NN Month YYYY>`) in muted italics, and a Copy button so it pastes straight
into Explorer. Never type a path into a sentence, bold it or put it in a bare
`<code>`. **A path written from the share's top (`Data\\…`) is shown IN FULL from
the C: drive** (owner: "you are missing the full file path"; `fullSharePath` in
`lib/sharePath.ts`): `C:\\Users\\Drew Winig\\OneDrive - Korman Commercial
Properties\\KCP - Documents\\Data\\…` for Drew (`WINDOWS_PROFILE`), and
`%USERPROFILE%\\…` for anyone else, which Explorer expands. Bank recs live in
`Data\\Accounting\\!<year> Year End\\Bank Account Reconciliations\\<NN Month YYYY>`. In the import steps a path is the entry's `path` field
(`{ label: "Save to" | "Find them in", value }`), never step text. Used by the
steps popover, the GL import modal and the Bank Recs drop zone.

**PICKING A TENANT / SUITE IS `UnitSelect`** (`app/components/UnitSelect.tsx`;
owner: "suite should go first before tenant name and then the data $XXX should
go at the end … just show the last part of the unit"): grouped under building
headers ("3610 · Building 1, Neshaminy Interplex"), each option `104 · Tenant ·
$1,234.56` — the suite WITHOUT its property code (`suiteOf`), the tenant, then
the page's figure (negatives in parens); suites in suite order. Receipt
Reconciliation and the Security Deposit form use it; a new tenant picker does too.

# UI consistency — pills, badges, fonts, sizes

The user has flagged repeated drift in pill / chip / badge styling across new pages. Do NOT re-invent chip styles inline. Always use the shared primitives:

- `Pill` + `Badge` + `StatPill` components all live in `app/components/Pill.tsx`. Use `Pill` for colored status/priority chips, `Badge` for tab counters, and `StatPill` for any "label + big number" KPI tile (big number on top, small muted label below). The `.pill` / `.pills` CSS classes in `globals.css` back StatPill — use `<div className="pills">` to wrap a row of them.
- Tone palettes (`maintenanceStatusTone`, `priorityTone`, `reservationStatusTone`, `TONE_BLUE`, `TONE_NEUTRAL`, etc.) live in the same file.
- Canonical pill footprint: `11px / 700 weight`, `padding 2px 8px`, `borderRadius 999`. Canonical badge footprint: `padding 1px 7px`.
- Section labels use `11px / 700 / uppercase / 0.06em letter-spacing / var(--muted)`. Tile big-numbers use `22–28px / 800–900`.
- If a new semantic doesn't fit an existing tone, add a new exported tone helper in `Pill.tsx` — don't inline a new `{bg, fg, border}` tuple in a page.
- When adding a new admin page, reuse the existing tab + filter + table primitives from `/maintenance/page.tsx` or `/reservations/page.tsx` rather than starting from scratch.
- For date inputs, ALWAYS use `Calendar` from `app/components/Calendar.tsx` — never reach for `<input type="date">`. Pass `variant="card"` on admin pages and `variant="underline"` on public-facing tenant forms. Use `disableWeekends` and `minISO`/`maxISO` where the business rule warrants.

**Before building ANY new UI, look at how existing pages already do it and match them — the user has repeatedly flagged that new pages drift from the established look. Reuse the shared component, don't reinvent. Known shared primitives:**
- **Downloads/exports** → `DownloadMenu` from `app/components/DownloadMenu.tsx` (the "Download ▾" dropdown used by Operating Statements, Reprojections, Budgets). Items take `href` (link) or `onClick` (client-side Excel/PDF). Never hand-roll separate per-format download buttons.
- **Collapsible "accounts that didn't fit" lists** → `AccountListCard` from `app/components/AccountListCard.tsx` (collapsed by default, Account/Name/Amount table + total) — shared by Operating Statements ("Non-operating accounts") and the Cash Sheet ("Accounts not mapped to a bucket").
- **Sharing a private link** → `ShareLinkCard` from `app/components/ShareLinkCard.tsx` — a centred MODAL (portal-rendered, since the trigger usually sits in a scrolling table cell that would crop a popover): a link box with Copy, the access PIN with its own Copy, view count, an email action behind a deliberate confirm step, and Revoke. Used by the CAM statement (`TenantShareLink`) and the K-1 roster; a third share flow should use it too rather than growing its own. The component owns the look and interaction; each caller passes its own actions, because a tenant link and a K-1 link are different objects (`pinOptional={false}` for a K-1, whose PIN is mandatory). **Always offer both ways out**: copy the link and send it yourself, or have the app email it — copying mutates nothing, which is how you demo or test a link without touching an investor's stored data.
- **The message is ADDRESSED to whoever is actually being mailed.** Greet by
  FIRST name via `addressAs` (which leaves a company or a trust its full name —
  "Hello Hyman," and "Hello Berton," name something that is not the recipient),
  and when the investor is NOT among the recipients the mail names them as the
  SUBJECT instead of saying "your": "Jeffrey Honickman's 6 Schedule K-1s are
  ready in their secure investor portal". "Your 6 Schedule K-1s" to someone who
  holds none of them is the sentence that makes a recipient check whether the
  mail is real. `onBehalf` is decided by NAME, never by which address was the
  primary — and requires a name to be on file, because with none we cannot tell
  an accountant's address from the investor's own second one. The confirm's
  button names the real recipients too. Both messages of a send are addressed
  identically.
- **Each recipient on the confirm is TICKABLE, so a send can go to some of the
  addresses on file.** "Add my accountant" and "send it to my accountant" are
  different instructions, and the list used to be all-or-nothing. Ticked by
  default (an untouched confirm behaves as it always did) and held as
  EXCLUSIONS, so a recipient arriving late is included rather than dropped. The
  pick is a FILTER applied server-side over that owner's own record
  (`selectRecipients`) — never the address list itself, or a client-supplied
  address becomes a way to mail a K-1 link anywhere. An empty pick reaches
  nobody and is NOT read as "unset"; a real batch ignores the pick, since one
  address list cannot describe many owners.
- **Sending a link to a tenant or investor is ALWAYS behind a confirm that
  names every recipient**, one address per line, and says how the PIN travels
  (for a K-1, as its own separate email). Copying a link and mailing it are one
  click apart in the same dialog, so the send cannot be a click you make by
  accident. **The confirm shows the MESSAGE, not just the recipients**
  (`loadDraft` on `ShareLinkCard`): subject and body as they will send, typed
  IN PLACE with no edit mode to enter, and the PIN follow-up is typed in place
  too — the guard belongs in the code, not in a disabled box, so an edit that
  drops the PIN gets it appended back (`applyK1PinEdit`), exactly as a dropped
  link is. The subject/body controls are deliberately stripped of the global
  input styling — the one place in the app that does that — so the card reads
  as the email rather than as a form; don't "fix" them back to the pill. A send is irreversible —
  you cannot unsend an investor their tax document — so the wording is read
  before, not found in a reply afterwards. `lib/investors/k1ShareEmail.ts`
  composes it and **the send and the preview call the same function**, so a
  preview cannot drift from what goes out — and both compose against the
  PICKED recipients (`addressedAs`), so unticking someone changes the wording
  that is READ, not only the wording that is sent; an edit that drops the signed link
  gets it appended back, and the audit line records `· edited wording`. **Minting a link
  and emailing it must never be the same call**: `useK1`'s investor `send`
  takes an explicit flag, because for a while the By Investor card's "Create
  link" posted `send: true` and emailed the investor with no confirmation at
  all.
- **Dropdowns and text inputs are styled ON THE ELEMENT, in `globals.css`.**
  Not per page, and not by a wrapper component — styling a native control page
  by page never held: an audit found **68 of the app's 78 `<select>`s, across 34
  files, rendering as raw OS dropdowns** next to brand-styled buttons, because
  the next bare `<select>` is always one edit away. So `select`, the text-ish
  `input` types and `textarea` carry the look themselves and nothing has to opt
  in. **Never restyle a control inline**; if one looks wrong, the baseline is
  wrong. Two deliberate tiers:
  - the **quiet neutral pill** is the DEFAULT, so a row of eight filters reads
    as one calm strip rather than eight blue claims on the eye;
  - **`.select-brand`** (or `Select` from `app/components/YearSelect.tsx`, which
    applies it) is the brand-outlined pill for the ONE control a page is driven
    by — the year, the property, the owner. `YearSelect` is the year helper;
    `.select-sm` / `small` is the compact variant for a card header or a row.
  Everything is a pill (`999`), matching `.btn` and the tab controls, so a
  toolbar of buttons, dropdowns and search boxes shares one shape. Gotchas:
  never set `background` (the shorthand) on a select — it paints over the
  chevron the baseline draws; use `background-color`. The chevron is the
  `--select-chevron` / `--select-chevron-brand` token so the dark theme swaps
  its stroke. Controls inside a `td`/`th` are pulled back to dense padding, so
  the baseline can't blow a table row's height open.
- **AUDITED 10/2026** (owner: "everything like that needs to match the master styling of the program"): every local `inputStyle` / `selectStyle` / `INPUT` constant across the admin pages was cut to LAYOUT ONLY (width, flex, alignment) so the `globals.css` baseline draws the control — several used the `background` shorthand and had no chevron; hand-built status chips became `Pill` with the shared tones (`priorityTone`, `maintenanceStatusTone`, `TONE_*`); native `<input type="date">` became `Calendar`; money-bearing `title=` hovers became `HoverCard`; one-off h1 sizes went. Left on purpose: dense in-table cell editors, invisible overlay selects, light-blue input cells, the hidden GL view, and the public token pages. A secondary filter beside a page's brand select is the DEFAULT select, not a second brand one. A scan that matches `<input[^>]*>` misses every control with an arrow handler (`=>`) — match braces.
- **Roster table cells** → `th` / `td` / `thL` / `tdL` from
  `app/components/tableStyles.ts` (`thDetail` / `tdDetail` for a table nested
  inside an expanded row). Ten pages had each re-typed their own, at four
  different paddings, on top of the `globals.css` table base — so two rosters
  side by side never matched. Right-aligned is the DEFAULT because most columns
  here are money; the `L` variants are for the identifying columns that lead a
  row. Investor Info's three tabs all use them, which is what makes By
  Property, By Investor and Statement of Values read as one page.
- **A stored document in a table row** → `DocChip` from `app/components/DocChip.tsx` — a status/year pill plus a document icon, the whole thing a link opening the file in a new tab, wrapped in the shared `HoverCard`. **Never render the filename in the cell**: names range from `k1.pdf` to `2025 Parkwood SC K1P V1 FINAL SIGNED.pdf`, so a cell either truncates to nothing useful or makes every row a different shape. The name is the hover's title, where it can be read whole. The chip has a `minWidth` and pins its icon to the right edge so the icon (and any button after it) lines up down the column whatever the label says. Used by the K-1 cell on Investor Info and the per-investor document list.
- **A roster of things, grouped, each expanding to its detail** → ONE card
  holding ONE table, with a tinted **band row** opening each group (the group's
  label plus its subtotals) and a row that expands in place into a detail row
  (`<td colSpan>`). Reference: the Monthly Statements roster
  (`app/tenant-statements/page.tsx` — `th`/`td`/`thL`/`tdL`, the property band,
  `TenantRows`); Investor Info's By Property list follows it. **Do NOT render a
  card per item.** Investor Info did, with a coloured top rail on each; fifteen
  of them read as a stack of banners, cost a screen of scrolling, and matched
  nothing else in the portal. A band carries only figures that are true of the
  group — a per-item count like "owners" must be left blank there rather than
  summed, since a person holding two stakes would be counted twice.
- **Named things are Title Case in UI copy** — report names included: Laser
  Statement, Credit Balance Report, Rent Roll, General Ledger (owner: "more polished and
  professional") — a line, account, document, report or section keeps its
  proper name: Payroll Budget, Management Fee, Debt Service, Rent Roll,
  Revenue by Tenant, Real Estate Taxes. The sentence around it stays sentence
  case ("This property's share of the 2010 LIK Payroll Budget").
- **PHONE WIDTH (≤720px) lives in ONE block at the END of `globals.css`**
  (owner: "audit and fix mobile view"). It must stay AFTER the base `.pills`
  / `.pill` rules — the older 720px block near the top lost to them at equal
  specificity, which is why tiles overlapped on every phone. There: KPI tile
  rows (`.pills`) become a two-column grid (an odd last tile full width), a
  figure scales (`clamp`) and never breaks mid-number while labels wrap, and
  the page header's KORMAN | COMMERCIAL PROPERTIES wordmark (`.brand-wordmark`,
  on every staff page header) is hidden — it squeezed the title into a
  one-word column. A new page header with the wordmark takes that class; the
  public tenant forms (`/service`, `/submit`, `/reserve`) keep theirs. The
  AppShell clips sideways (`overflowX: hidden`), so a wide table must scroll
  inside its own card (`overflowX: auto`), never widen the page.
- When a section's purpose mirrors something on another page (a download menu, a hidden-accounts list, a KPI row, a tab+filter+table), copy that page's component/markup/spacing rather than approximating it inline.

**DRAFTS — pages still being finished have ONE sidebar item** (owner,
12/2026: "move Prepaids, Bank Recs, Phila U&O to one drafts page since these
pages are still drafts"). `lib/drafts.ts` (`DRAFT_PAGES`: label, href, the nav
key that used to show it, a one-line description and what is left) drives the
`/drafts` landing (open to everyone like `/reports`, listing only the drafts a
person can open) and the sidebar's **Drafts** item (at the BOTTOM, under Reports — owner, 12/17/26): shown to
anyone holding one of those nav keys, lit on any draft page, its badge the
draft pages' action items summed. The pages keep their URLs and access. A
finished page leaves the list and goes back in its group. **Drew's sidebar has
no Receivables or Tenant Notices** (owner) — his profile carries `open-credits`,
not `tenant-statements`; the pages stay open to him.

**The sidebar (`app/components/Sidebar.tsx`)**: within a group the order is
`GROUP_CHILD_ORDER` — Financials: Operating Statements, Reprojections,
Budgets (Balance Sheet, the 1099 Register and **Management Fees** are NOT in
the sidebar — reference reports, reached from the Report Center; owner: "i
dont really actively do anything with it just reference it"); Banking: **Bank
Balances** (the page at `/financials/cash-analysis`, renamed from Cash
Analysis — owner; the URL kept so bookmarks hold), Bank Transfers, Debt Tracker, Security Deposits, Bank Recs. A SUB-PAGE (Flags to Investigate,
Budget Draft, Bank Acc Tracker, and Budget Inputs for anyone who has Budgets)
shows only while you are in its parent (`showFor`) and is listed straight after
it. Past Tenants is off the sidebar (the page does not work). **Reports** sits at
the bottom: the Report Center.

**Operating Expense History and Expense Trends are ONE report page** (owner,
12/2026: "expense trends and history can be combined into one report page";
"theyre just reports"): `/rentroll/base-years` with a History · Trends switch
for the office buildings (`ExpenseTrends.tsx` — the charts), off the sidebar,
in the Report Center as one row; `/rentroll/base-years/trends` redirects to
`?view=trends`. Drew's sidebar also carries no NNN Quote or Website Leads
(Harry / Nancy's).

**The Report Center (`/reports`) lists every report once, from
`lib/reports/catalog.ts`** — name, one-line description, formats, and the page
that produces it — banded by category (Financial, Tenants & leasing, CAM &
recoveries, Banking & debt, Payroll & invoicing, Investors, Custom). It is a
LANDING page: each row opens the page that runs the report, where the Download
menu lives; it does not duplicate them. A new report, or a custom one that exists
only in the center, is ONE catalog entry (`catalog.test.ts` checks every `href`
is a real page). The landing path is open to everyone (`isPathAllowed` allows
exactly `/reports`, not `/reports/*`) and each person sees only the reports whose
page they can open.

**Chart series colours are the `--series-1…6` / `--series-other` tokens in
`globals.css`** (the validated categorical palette, light and dark each checked
against `--card`). Colour follows the ENTITY in fixed order — rank it once per
chart, never cycle, and fold a 7th into `--series-other`. A bar chart's y axis
comes from `tightScale` (`lib/charts/tightScale.ts`): bars start at zero, the
top sits just above the data, and a small credit gets only the room it needs.
Reference: the line-detail modal's stacked **By month** chart
(`app/financials/operating-statements/MonthlyBars.tsx`) — YTD only, one
segment per vendor per month, and it is ALSO the filter (click a month, click a
vendor in the legend) for the charge list below. It replaced the "By tenant /
unit" table in YTD, which only restated that list; the rent-roll suite table
stays, because it is a check rather than a restatement.

**Hovers / tooltips — ALWAYS use the shared rich style, never a plain native `title=` or a tiny SVG `<title>`, whenever the hover conveys real data.** The user wants every data-bearing hover to feel considered: a styled card with a title, colored value rows, and an optional footer/delta line — not a small plain browser tooltip. This is the default for ALL future hovers where applicable; do not ship a plain `title=` tooltip for a value/breakdown and wait to be asked to upgrade it.
- **In an SVG chart** → `ChartTooltip` (+ `HoverBands`) from `app/components/ChartTooltip.tsx`. Track a hovered index in the chart, render `HoverBands` last (full-height hit bands + dashed guide line), enlarge the point(s) on the active index, and render `ChartTooltip` with pre-formatted string rows (title = the x label; one row per series with its color; footer = the delta/variance). Reference implementation: the Management Fees chart (`app/financials/management-fees/page.tsx`).
- **On an HTML element** (a table cell, a chip/pill, an inline callout) → `HoverCard` from `app/components/HoverCard.tsx` — same card look, portal-rendered so table/card overflow never clips it. Pass `title`, `rows`, optional `footer`.
- **A HOVER IS A GLANCE, NOT A REPORT** (audit 11/2026; owner: "some of them
  have way too much info and its so busy and hard to follow"). The shared
  `TipCard` draws the title 15px/800 and values bold, and lists at most
  `TIP_MAX_ROWS` (10) rows before "+ n more". Within that: a list of
  tenants / deals / buildings shows the TOP FIVE and one "n others" row (the
  budget grid's `TOP` / `topN`), with the full list on the click; ONE row per
  item (no indented basis sub-row); no sentences in a value or footer — a short
  phrase ("Re-run across all centres", "Holding over — not a move-out"); never a
  row repeating the cell or the footer. A roll-up's year cell lists only the
  properties OFF their reprojection. Deliberate exceptions the owner asked for:
  the CAM estimates' per-cell calculation (`calcTip` / `CamWorksheet`) and the
  real-estate-tax working (`SourceBadge`).
- **A ROLL-UP'S HOVER GROWS INTO ITS PARTS WHEN HELD** (`HoldBreakdown`,
  `app/components/HoldBreakdown.tsx`, passed as a `HoverCard`'s `body`; owner:
  "on an extended hover … expand to show the bar charts of the supplemental
  buildings/properties … integrate in other areas … where they are rolled up
  by category"). The glance shows first; after `HOLD_MS` (700ms) one small bar
  per part. So far: Portfolio Occupancy's category bars (each property's
  occupancy) and the Bank Balances card's groups (each line's cash). A new
  category roll-up takes it — the parts are the same figures the roll-up sums.
- A bare `title=` is fine ONLY for a trivial action/label affordance (a "Close"/"Download"/"Open in new tab" icon button) — never for numbers, breakdowns, lease terms, variances, or any figure a user would want to read clearly.

# Excel exports — one look, from `lib/excel/theme.ts`

**Every workbook is built with `newWorkbook()` and styled from the shared
theme.** Five ExcelJS exports had each styled themselves from scratch and had
drifted exactly the way pages drift — the same navy re-typed in five files, the
accounting number format re-typed in four and written a fifth way in the TOP
SHEET, `wb.creator` disagreeing, and print setup configured in one workbook out
of five, so a lender who opened a balance sheet and hit Print got whatever Excel
guessed. Two workbooks from the same portal did not read as coming from the same
company. `noDrift.test.ts` now fails the build if an export re-types a brand hex,
re-types a money format, or calls `new ExcelJS.Workbook()` directly.

- **Tokens**: `COLOR` (brand navy `FF0B4A7D`, tints, border, semantic
  positive/negative/warn), `FMT` (accounting money — red parens, em-dash zero —
  plus cents, percent, date, sqft), `FONT_NAME` (Calibri), `PRINT_WIDE` /
  `PRINT_TALL`. A new semantic goes in `theme.ts`, never inline in an export —
  the same rule `Pill.tsx` has for the UI.
- **Primitives**: `titleBlock` (the letterhead — entity, what the document IS,
  as-of, EIN; a workbook is forwarded far more often than it is read in place,
  so it must say what it is without the email it arrived in), `headerBand`,
  `sectionBar`, `totalEmphasis`, `footNote` (the basis of presentation — always,
  on anything that leaves the building), `freezeAbove`, `repeatHeader`.
- **`newWorkbook()` sets `calcProperties.fullCalcOnLoad`, and that is
  CORRECTNESS, not tidiness.** ExcelJS DROPS a cached `result: 0` when it writes
  a formula cell (pinned by a round-trip in `theme.test.ts`), so any total that
  legitimately nets to zero opens BLANK until Excel recalculates. The balance
  sheet found this the hard way: the proof row is the one cell meant to read
  zero, and it was the one cell that opened empty. Every workbook with formulas
  has the same exposure, so the flag belongs to the constructor rather than to
  whoever remembers.
- **The theme is deliberately NOT `server-only`.** The TOP SHEET is built in the
  browser, and the client-side exports still on SheetJS are the ones the theme
  most needs to reach once they migrate.
- **A MACHINE IMPORT IS NOT A DOCUMENT — never theme one.** Several workbooks
  are read back by software, not by a person: they carry no header row, no
  title, data from row 1, and positional columns. A letterhead shifts every row
  and breaks the import on its first line. These stay on SheetJS and stay bare,
  and that is a correctness decision, not an oversight — say so in a comment on
  each so a later migration pass doesn't "finish the job":
  - `lib/payroll/export.ts` → `buildPayrollGLXlsx` ("GL Journal Entry") —
    `JRNL | entity | account | DW | date | description | period | amount`.
  - `lib/commissions/journalEntryExcel.ts` — the JE imported into accounting.
  - `lib/financials/budgets/skylineExport.ts` — its own comment already says it
    deliberately drops the title, header and total rows because Skyline wants
    raw data.
  - `lib/allocation/export.ts` → the **"Upload Template"** SHEET (sheet 1,
    "Allocations", IS themed) — `parseAllocationWorkbook` finds its header by
    scanning for a row carrying both `EmployeeName` and `Recoverable`.
  A file can be mixed, so decide per SHEET, not per file. Each of these is
  pinned by a test asserting row 1 is still data/header.
- **Migration off SheetJS is in progress, a few at a time.** `xlsx@0.18.5`
  community edition **cannot style cells at all** — fills, fonts and borders are
  Pro — so a SheetJS export can only be themed by moving it to ExcelJS.
  **Themed so far**: the per-property **rent roll**, the assistant's **table**,
  the **1099 register** (the three that go to an outsider), the **payroll
  summary**, the allocation template's **Allocations** sheet, and the
  **management fees** grid (a building per row, as the page reads).
  **Still to do**: cash sheet, allocated-invoicer, rent-roll
  trend, plus the inline `aoa_to_sheet` calls in `app/commissions`,
  `app/expenses`, `app/expenses/history`,
  `app/financials/operating-statements/review` and `app/investors`. Don't add a
  second theme for them — migrate them.
- **A very wide sheet gets a ONE-LINE letterhead, not the three-band
  `titleBlock`.** The allocation grid already spends two rows on its own group
  and column headers; a full block pushed the data off the first screen. The
  brand bar carries the wordmark and what the sheet is, on one row.
- **Migrating one means it becomes `async`.** ExcelJS's `writeBuffer()` is a
  promise where SheetJS's `write` was synchronous, so the builder and every
  caller change shape. A client-side export that used `XLSX.writeFile` also has
  to build the Blob and trigger the download itself.
- **A migrated export's test should read the workbook BACK** (`wb.xlsx.load`),
  so the assertions are about the file rather than the builder's bookkeeping.
  Two ExcelJS quirks to expect: a formula cell whose cached `result` was `0`
  comes back with no result at all, and `calcPr` is written but never parsed
  back — so `fullCalcOnLoad` cannot be asserted on a round-trip (it is pinned in
  `theme.test.ts` and, against raw XML, in the balance sheet's
  `exportSmoke.test.ts`).

# Excel exports — totals must be live formulas, never static numbers

The user wants downloaded workbooks to stay accurate and be easy to edit. **Any total, subtotal, or rollup row/column in an .xlsx export MUST be written as a live Excel formula (`=SUM(...)`, cross-references, etc.), NOT a value computed in JS and dropped in as a static number.** Line-item cells carry the source values; every cell that aggregates them is a formula that references the exact source cells above/beside it — so editing a line flows through and the numbers always tie. This applies to both export stacks:

- **ExcelJS** (server-side, styled — `statementExport.ts`, `reprojExport.ts`, `budgetDownload.ts`, `topSheet.ts`): `cell.value = { formula: "SUM(C5:C9)", result: <cachedValue> }`. Always cache the JS-computed `result` so the value shows before Excel recalcs.
- **SheetJS/xlsx** (mostly client-side AoA — `cash-sheet/export.ts`, `payroll/export.ts`, `allocation/export.ts`, `allocated-invoicer/export.ts`): after `aoa_to_sheet`, set `ws[addr] = { t: "n", f: "SUM(D5:D6)", v: <cachedValue> }` (or add `.f` to an existing numeric cell). Address cells with `XLSX.utils.encode_cell` / `encode_col`.

**Safety pattern (follow it):** when a total's relationship to its sources is anything beyond a trivial column sum (rollups, signed differences like `NOI = Rev − Opex`, favorability-signed variance), evaluate the formula's expected value in JS and compare it to the known total; **write the formula only if it reconciles (within ~$0.50), else fall back to a static number** so a displayed value is never wrong on an unusual data shape. **There is ONE implementation — `liveFormula` / `liveSum` / `liveAdd` in `lib/excel/theme.ts`** — and it had been copied into `statementExport.ts` and `reprojExport.ts` separately before that. Call it; don't re-type the tolerance. Each export still builds its own EXPRESSION (a signed multi-group sum, a favorability-signed difference) — that part is export-specific — but the reconcile-or-fall-back decision is shared. `liveAdd` is for a total that sums SUBTOTALS: summing the line items again double-counts, the trap the 1099 register and the balance sheet both document.

Reference points already converted: single-period Operating Statement, Full-Year statement, Reprojection, Budget download (all tabs), Cash Sheet Portfolio Total, Payroll summary + GL offset (`=-SUM(...)` so column H nets to $0), Allocation template, allocated-invoicer. **Exceptions that legitimately have no total row:** the Skyline import (one row per GL, no footer) and the rent-roll trend workbook (its "Total" is a per-period column, and percentages can't be summed). If you build a NEW export, wire its totals as formulas from the start.

# Reply-To goes in Postmark's ReplyTo FIELD, never a header

Postmark REFUSES a `Reply-To` custom header (422 "Header 'Reply-To' not
allowed."). Callers still pass it in `headers`; `buildPayload` in
`lib/mail.ts` lifts it into the top-level `ReplyTo` field for every flow
(pinned by `mail.test.ts`). Until 11/23/26 it did not, and every mail that set
Reply-To was refused: the November tenant notices (all 94 failed on 11/17,
the fallback sender refused the same way), Tami's receipt / balance / credit
emails and the website contact, tour, leasing and space-inquiry forms. Mail
goes out through Postmark, so a sent copy NEVER lands in the From mailbox's
Sent Items (ar@ included) — the record is the portal's correspondence log and
Postmark's activity.

# Storage reads are QUEUED (lib/storage.ts)

**At most `BLOB_READS_AT_ONCE` (16) storage reads are in flight per server,
and a 403 / 429 backs off 0.5s → 4s over five tries** (12/21/26: the JV III
Budget Report fired hundreds of GL reads at once, storage refused them with
403 Forbidden, and `listJSON` dropped the refused GLs — a draft built in that
burst silently lost data). `withBlobSlot` wraps every `fetchBlobJson`; never
read blobs around it. **The Budget Report and book PDFs download by FETCH**
(`fetchDownload` on the draft page): "Building …" while it runs, a red banner
naming the failure, never an error page saved as the PDF.

# Backups — the portal's DATA, copied every night (/backups)

Owner, 11/2026: "some sort of way to back this up regularly … no chance that I
lose this entire program". The CODE is on GitHub; the DATA (every document and
file) lives in ONE Vercel Blob store and had no second copy. `lib/backup/`:
- **Nightly snapshot** (`runBackup`, cron `/api/cron/backup`, hourly 05:07–10:07
  UTC = 1–6am Eastern, CRON_SECRET only): every JSON document, exact bytes, in
  zipped parts (`backups/snapshots/<date>/part-n.zip`) + a `manifest.json` written
  LAST (no manifest = not finished); every FILE copied once per version
  (`backups/files/<uploadedAt>/<path>`, kept forever, so a deleted K-1 or check
  image comes back). A run is RESUMABLE — it stops at its time budget and the
  next call carries on (`backups/state/run-<date>.json`). Kept: 30 nights + the
  first of each month for a year (`snapshotsToKeep`). Nothing under `backups/` is
  ever backed up or restored.
- **If it stops, Drew hears**: the last window emails him once per night when
  the snapshot did not finish (`alert.ts`, `BACKUP_ALERT_TO` overrides), and the
  page goes red after 36 hours (`backupHealth`).
- **The page** (`/backups`, Drew + admin — `BACKUPS_PAGE`; OFF the sidebar, in the
  Report Center under Data & security — owner, 12/17/26): health, Back Up Now (loops until done), each snapshot by folder,
  **Download** (every document as ONE zip, built in the browser from the parts —
  the copy to keep on OneDrive, off Vercel), and **Restore** a document or a
  whole folder behind a confirm. A restore saves what is there NOW to
  `backups/pre-restore/<stamp>/` first and is in the audit log.
- `/api/blob` refuses `backups/` paths to anyone without the Backups page.

# Sensitive files live in PROTECTED STORAGE, not the repo (lib/secureFiles.ts)

Owner, 11/23/26: "whatever is most secure". The payroll allocation workbook
(pay by employee), the 2026 budget workbooks and the New Accountant Handbook
(EINs, bank details) are read ONLY through `readSecureFile(SECURE_FILES.…)` —
private Blob at `secure-files/<name>`, never served by `/api/blob` (not in
`BLOB_FOLDERS`), copied by the nightly backup. All seven were seeded into Blob
11/24/26 and the repo copies DELETED (and `.gitignore`d); the `data/` fallback
in `readSecureFile` now finds nothing, so Blob is the only copy outside the
backups.
A new allocation workbook is uploaded on the Payroll Invoicer (**Replace
Workbook**, `POST /api/allocation`, checked it parses before it is saved,
audit-logged), never committed. NEVER add a sensitive file to `data/` or
`public/` again; put it through this helper.
- NEXT: push each night's snapshot to SharePoint automatically once the
  Microsoft Graph app registration exists.

# The data audit — Claude reads the portal, read-only (/api/data-audit)

Owner, 12/2026: "build a skill or routine audit of all the data here … a whole
team of agents working on this". An audit agent had no way to SEE the data, so
every wrong flag waited on the owner to find it. `GET /api/data-audit?path=
/api/<route>?<query>` with `Authorization: Bearer <key>` reads that portal API
AS DREW'S LOGIN, GET ONLY (`app/api/data-audit/route.ts` signs a session cookie
and fetches the page's own API), so an agent sees exactly what the pages show
and can change nothing. `auditPathAllowed` (`lib/dataAudit/paths.ts`, pinned by
its test) REFUSES security / sign-in, payroll by employee (`/api/allocation`
exactly, `/api/payroll`, the payroll budget), investors (K-1s, ownership, PA
withholding), stored files and backups, scheduled jobs and the public token
pages — add a path there before it can leak. ONE key, created / replaced /
revoked by the admin on **Security → Data Audit Key** (`AuditKeyCard`,
`/api/site/audit-key`, admin cookie via `ADMIN_PATH_PREFIXES`), shown once,
only its SHA-256 kept (`data-audit-key/current`); a wrong key is rate-limited
per IP across servers. The middleware's matcher lets exactly `/api/data-audit`
through to the route's own check. Each read is logged (`[data-audit] GET …`).

**EVERY DISMISSAL CARRIES A REASON** (owner, 12/2026: "I'm doing everything
so inefficient by asking you to fix things one at a time";
`dismissReasons.ts`, pinned by its test; `DismissReasonPicker`,
`app/components/`). Dismissing a flag — the statement's "!" / "?" or Flags to
Investigate's Dismiss — opens a short list: Flag is wrong · Posted elsewhere ·
How it's billed · Timing · Real but fine · Fixed in Skyline, plus an optional
note. The reason, note and who are kept on the dismissal and appended to a log
(`financials-flag-dismiss-log`, one doc per dismissal or undo), read by `GET
/api/financials/operating-statements/dismiss-flag?since=` (a tally by reason
and property + the log). That is the audit's first read: a kind of flag
dismissed again and again as "Flag is wrong" / "Posted elsewhere" is a RULE to
fix. Auto-explain's own dismissals carry no reason.

**REPO SKILLS** (`.claude/skills/`): `audit-flags` (read the sweep and the
dismissal reasons through `/api/data-audit`, group, verify against the GL, fix
by rule), `trace-a-number` (one figure across every page that shows it) and
`property-exception` (the named lists a property fact goes in — cash basis,
escrow-paid taxes, quarterly billing …). Keep them current when a list moves.

# Data Health — the portal checks its own data (/data-health)

Owner, 12/2026: "constantly digging through the data … just fix what's broken"
— and NO email ("I get enough emails"); then: "I don't [want] you to tell me
every day what's broken from my end … ensuring the back end works and
calculations are right and comments are on fresh data". So it is the AUDIT'S
read, not the owner's to-do list: OFF the sidebar (reachable by URL, Drew +
admin, `DATA_HEALTH_PAGE`), read by the audit routine through
`/api/data-audit?path=/api/data-health`, which fixes what is the portal's and
says nothing about the rest. `/data-health` runs the
cross-checks the portal can make on its own stores (`lib/dataHealth/load.ts`,
pure parts in `health.ts`, pinned by its test) and lists what is OFF first,
each with the one thing to do and a link to the page that does it; what holds
folds into one line. Checks: GLs in through the month due
(`outstandingGlUploads`), each property's GL tying to its own balances
(`reconcileGlFiles`), management fees 6610 = 4510 by month
(`loadManagementFees().intercompany`), processed batches not sent to
AvidXchange (`loadUnsent`, `lib/invoicing/unsentLoad.ts` — the AP Outbox reads
the same), bank balances / Laser Statement / Credit Balance Report freshness,
Wawa's quarterly CAM past due (`quarterlyObligations`) and advances out over a
week, and whether the kept Flags to Investigate sweep is on the current
rules and the newest GL (`getReviewSweep`, `REVIEW_RULES_VERSION`). A check
that throws reads "Couldn't run" — never ok. A new check is one
`run(...)` in `load.ts`. Never an email.

**EVERY SCHEDULED JOB IS WATCHED** (owner, 12/2026: "behind the scenes make
sure it's all working properly"; `lib/jobs/`). Each cron route's GET is
wrapped in `recordedJob(path, handler)` (`runStore.ts`): the START is saved
first (`job-runs/<id>`), then the finish, status, error and duration — so a
run cut off at its time limit shows as a start with no finish. `JOBS`
(`schedule.ts`) mirrors vercel.json — `jobs.test.ts` fails when a cron is
added there without being listed AND wrapped. `judgeJob` (`watch.ts`, pure):
missed (not run since it was last due, 20 minutes' grace), cut off, failed,
or SLOW (over 80% of its limit — the next busy day cuts it off); jobs due
before `RECORDED_FROM` read pending. Data Health's **Scheduled jobs ran**.

**SAME NUMBER, EVERY PAGE** (`consistency.ts`, pure, pinned by its test):
Data Health compares two INDEPENDENT computations of one figure —
**Statement = Reprojections** (YTD revenue, op ex and NOI, every monthly
statement), **Occupancy agrees across pages** (the rent-roll parser's totals,
which the Portfolio Occupancy card reads, vs the units by `occupancyOf`, which
the Monthly Review and the rent roll read; and the Review's business-park /
shopping-centre % vs the card's) and **CAM estimates tie to the budget** (each
unlocked property's kept estimate review, `propertyIssues`). A difference is a
bug in one of them, never data entry.

**NO REQUEST RUNS THE WHOLE FLAGS SWEEP** (`sweepStep`,
`reviewRun.ts`): the review page, the checklist download and the checklist
email each take the kept sweep when current, else ONE step of the run; the
page and the import keep asking while `partial`, and the download shows a page
that reloads itself until the file is ready. Vercel's logs showed only the
review route timing out (four times, week of 12/3/26).

# Security rules from the 11/2026 audit — keep them

- **`/api/blob` serves UPLOADED FILES only** (`lib/blobAccess.ts`): a full
  `https://*.blob.vercel-storage.com` URL (never a bare pathname — `get()`
  takes one, and every JSON document sits at a guessable `payroll/<prefix>/
  <id>.json`), only in `BLOB_FOLDERS` (maintenance, suites, centers,
  property-tax-docs, cc-receipts open to staff; cam-attachments, deposits,
  bank-transfers, backups behind their page). A new upload folder goes in that
  list. **Only a PDF or a raster image is served inline**; anything else
  (HTML, SVG, Office) is a sandboxed download (`inlineSafe`) — the CAM
  attachment routes too. The public maintenance form takes images only, by
  type AND extension.
- **Scheduled jobs take `CRON_SECRET` only** (`lib/cronAuth.ts`): no staff
  cookie. A manual run belongs on its page, behind that page's gate.
- **A cross-site write is refused** (middleware): a POST / PUT / PATCH / DELETE
  to `/api/*` whose `Origin` is another host gets 403.
- **Two-factor can't be removed with a session alone**: turning it off or
  re-pairing takes a CURRENT code; a lost phone is the admin's **Reset 2FA**
  on Security (`/api/2fa/reset`, admin cookie).
- **API gates added**: `/api/ownership` → Investor Info; `/api/statements` →
  the Expense pages (Greg's own `?charges=1` only; a whole statement by id
  needs `/expenses` or `/expenses/history`); every `/api/allocation/*` the
  Allocated Invoicer uses → its page; `/api/allocation` (the employee
  workbook), `/api/payroll`, `/api/parse-payroll`, `/api/generate-*` → the
  Payroll Invoicer (`/`); writes to `/api/rentroll` need Rent Roll, to
  `/api/statements` the coder. Pinned by `authz.test.ts` / `blobAccess.test.ts`.
- **Personal passwords are required** (the shared password forces a choice at
  sign-in, above).
- **THE API IS DEFAULT-DENY** (11/24/26): an `/api` route matching no
  `SENSITIVE_API_PREFIXES` entry is REFUSED unless it is on `OPEN_API`
  (`lib/users.ts` — each entry reviewed: public, admin-gated in middleware,
  checks the caller itself, or shared by every staff page). A NEW route goes
  in one list or the other; `apiCoverage.test.ts` fails the build otherwise.
  The sweep gated the routes that checked nothing: status report and rent-roll
  export → Rent Roll, snow / base-year resets / suite summary → Rent Roll or
  Units, past tenants → Deposits, CC carryover → the coder, maintenance
  backfill → Maintenance.
- **Sign-in, password change and both PIN checks are rate-limited ACROSS
  SERVERS** (`checkSharedRateLimit` in `lib/rate-limit.ts`: an hourly counter
  in Blob, `rate-limits/<hashed key>/<hour>.json`, no raw IP stored; falls
  back to the in-memory limit if the store is unreachable). Not backed up
  (`isSkippedPath`); the backup cron prunes counters over a day old. Public
  forms keep the per-instance limit.
- **Commission review links expire after 60 days** (`REVIEW_LINK_DAYS`,
  `e` in the token); links signed before that stop opening 1/31/27
  (`LEGACY_EXPIRES`). Credit-apply links already close after their deadline.
- **SheetJS is 0.20.3 from cdn.sheetjs.com** (npm stops at 0.18.5, which has
  the prototype-pollution / ReDoS CVEs). Never "downgrade" it to the npm tag.
- **STILL OPEN**: the sensitive files are out of the repo (above) but remain
  in git HISTORY until a history rewrite (a force-push of main) — owner's call.

# Bug audit 11/2026 — the automated sends, made idempotent

- **Commissions send only invoices NOT yet at Avid** (`pending`, never every
  row — the helper skips only an exact file-name match, so one sent under an
  earlier name went again), and the as-sent HISTORY (keyed by entry id) counts
  as sent too, so an EDITED sent commission is never re-sent (`sentHistoryIds`).
- **Wawa's quarter is ready only when it is OVER and a FULL GL reaches its last
  month** (`fullGlPostedThrough` — a posting report never makes it ready). The
  send record turns "sent" the moment the mail goes; a record stuck at
  "sending" is NEVER re-sent on its own — a person checks and sends with force.
- **Tenant notices**: one writer at a time (`lib/lock.ts`, `withBatchLock` —
  Send, the cron and a rebuild); `saveBatch` never lets a stored "sent" go back
  to unsent; a notice is saved SENT before its correspondence is recorded; a
  failed read of the batch THROWS (never "no batch").
- **Allocated ledger**: read with `retryOnMiss`, and once any ledger was saved
  (`ledger-exists`) a miss THROWS; the commit runs under ONE global lock
  (`alloc-ledger-commit`) on a fresh read; a ledger that does not save leaves
  the month OPEN and NOT marked sent (the retry commits it; Avid's per-invoice
  ledger stops anything going twice).
- **Avid's per-invoice ledger and the laser statement's month merge read with
  `retryOnMiss`**; the retail commission send takes a per-entry lock and writes
  only its own log entry; the AP register is retried on an "already sent" path
  (it keeps its own record); **payroll invoices are archived as sent**; the U&O
  cron saves only its own stamps onto a fresh read; every long send route has
  `maxDuration = 300`.
- **Tenant notices' automatic send vs the 24-hour rule — DECIDED** (owner,
  11/24/26): 48 hours after Greg's email, on the data he was sent
  (`autoSendFreshness`); a person sending is still held to 24 hours.

# Shared links — the host they are built on

**Every emailed link is built by `linkOrigin(req)` (`lib/linkOrigin.ts`), never
from the request's `Host` header directly.** Five routes each derived it
themselves — CAM tenant links (mint + send), monthly statement links, payment
allocation requests, investor K-1 shares — so a link minted from a preview
deployment carried that preview's hostname forever, and one minted before a
custom domain was attached carried `kcp-portal.vercel.app` forever. A link is
emailed and then lives for months; the host baked into it matters more than the
one that happened to serve the request.

- **Link tracking is OFF on anything carrying a signed portal link**
  (`noLinkTracking` on `sendMail`, → Postmark `TrackLinks: "None"`). Left on,
  Postmark rewrites every URL to `track.pstmrk.it/...`: the investor sees a wall
  of tracking URL on a mail about their tax documents, which is what a phishing
  attempt looks like, and it puts a THIRD-PARTY domain between the sending
  domain and the link domain — the exact separation this section exists to
  avoid. Omitting the field falls back to the server setting, so it must be set
  explicitly on every such send.
- Set **`PORTAL_ORIGIN`** in the Vercel project (e.g.
  `https://portal.kormancommercial.com`). Unset, it falls back to the request
  host, so nothing breaks before the domain exists.
- **This is a deliverability control, not tidiness.** Mail already goes out from
  `@kormancommercial.com` through Postmark, so a link pointing at a `vercel.app`
  host puts the sending domain and the link domain in different organisational
  domains — a heuristic spam filters score against directly, and a recipient
  reads the same way.
- **Changing the host later is safe, with one condition**: the signed token
  carries no hostname, so an old link keeps working as long as the old hostname
  stays attached to the project. Never detach a hostname that has been emailed
  — point it at the app and let it redirect.

# The company website (kormancommercial.com) — rebuilt in the portal at /site

**kormancommercial.com is a frameset around a vendor's Next.js site
(korman-commercial-properties.vercel.app) whose content lived in the vendor's
Sanity CMS.** Neither the code nor the Vercel project was ours, so in 10/2026
it was CLONED into the portal (owner: "lets at least get in our control cloned
as it is now … i want to rethink some pages anyway"). Public, no login
(`middleware.ts` exempts `site(?:/|$)` and `api/website/`; `AppShell` drops the
staff chrome), pinned by `middleware.test.ts`.

- **Content is ours now**: `lib/site/content.ts` — every property (facts,
  portable-text body, gallery, site plan, coordinates, leasing contact),
  category info and all availabilities (`SITE_LISTINGS`, keyed by property
  slug). Photos in `public/site/img/<sanity-hash>.webp` (resized to 2000px
  WebP), the vendor's `/images/*` at `public/site/<same path>`. Edit a property
  by editing its entry. Fort Washington Ave's CMS coordinates were a
  placeholder (1, 1) — kept null.
- **Every internal link goes through `sitePath`** (`lib/site/paths.ts`,
  `SITE_BASE = "/site"`), so serving it at the domain root later is one change.
- **Styling is the vendor's compiled Tailwind, verbatim** (`app/site/site.css`,
  loaded only by `app/site/layout.tsx`; Inter from `public/site/fonts`). There
  is NO Tailwind compiler here — a class not already in site.css does nothing;
  add a scoped rule at the end of site.css instead. The site renders inside
  `.kcs`, and **globals.css skips everything inside it**: its element rules
  (main, h1, tables, inputs, selects, textareas, hr, the dark-theme overrides)
  carry `:where(:not(.kcs *))`, which keeps their specificity unchanged for the
  portal. A new element-level rule in globals.css needs the same guard or it
  will leak onto the website.
- Pages: home (`app/site/page.tsx`, splash + counters), company,
  current-properties, `[category]` (grouped by subcategory), `[category]/[slug]`
  (gallery, facts, Available Space with the $/SF/YR · $/SF/MO · $ Amt switch,
  site plan, keyless Google Maps embed), available-space, contact, maintenance,
  privacy-policy. Header (menu overlay + local property search) and footer in
  `app/site/_components/`.
- **Forms are ours, not the vendor's**: Contact posts to
  `/api/website/contact` (honeypot + 5/hour rate limit, emails
  `SITE_CONTACT_TO`, default info@kormancommercial.com, Reply-To the visitor;
  a failed send is reported, never a false "sent"; pinned by
  `lib/site/contact.test.ts`). Maintenance posts to the portal's own
  `/api/maintenance/submit`, so requests land on the Maintenance page — its
  property list is the portal's buildings and Company is required.
- **kormancommercial.com SERVES IT** (owner, 10/28/26: "make it live today";
  `lib/hostRoutes.ts`, pinned by `hostRoutes.test.ts`): the apex and www are
  attached to the portal's Vercel project, and middleware REWRITES a request on
  those hosts into `/site` (`/company` → `/site/company`, URL unchanged; paths
  already under `/site`, `/api/`, `/_next/` pass through). The site's own links
  still read `/site/...`, which works on both hosts. **The root layout tells
  `AppShell` by HOST** (`website` prop, `hostBase(headers().get("host"))`):
  on a rewritten request the page sees "/", not "/site", so path checks alone
  would draw the staff sidebar around the public website. The portal stays at
  portal.kormancommercial.com. **The Office Works domain** goes in
  `OFFICE_WORKS_HOSTS` (the constant or the env var) and is rewritten into
  `/office-works` the same way — **theofficeworks.com and theofficeworks.net**
  (and their www) are listed there and in the middleware's host regex. The
  Office Works site is ONE page: on its hosts any other path is a plain 404.
  **A designed centre can have its OWN domain** (`CENTER_HOSTS`):
  brookwoodshoppingcenter.com and brookwood-shopping.com serve
  `/centers/brookwood`, parkwoodshoppingcenter.com `/centers/parkwood`,
  graysferryshoppingcenter.com `/centers/grays-ferry` —
  one page like The Office Works. DNS lives at GoDaddy — only the apex A record
  and the www CNAME point at Vercel; MX and the Postmark records are untouched.
- **A WEBSITE DOMAIN SERVES ONLY THE WEBSITE** (owner asked whether the site
  belongs in the portal at all — kept, for the live rent-roll data, but locked
  down; `websiteRoute` in `lib/hostRoutes.ts`). On those hosts: the section,
  `/api/website/*`, `/api/maintenance/submit`, `/api/center-image`, `/_next/`
  the public asset folders (`/site`, `/office-works`, `/centers`) and the
  tenant Service Request forms (`/service`, `/submit`, `/reserve`, with
  `/api/reservations/{submit,tenants}` and `/api/tenants/{lookup,companies}`
  — a 404 there stopped a tenant's request on 10/28/26) pass;
  every other API is 404; any other path is a page OF THE WEBSITE, so `/login`,
  `/dashboard`, `/submit` never reach the portal there. The portal's matcher
  SKIPS its public paths, so a second matcher entry (`has` host, the regex
  ANCHORED — unanchored it matches portal.kormancommercial.com too) makes
  middleware see every request on a website host. A new website host goes in
  that regex AND `hostRoutes.ts`. `/favicon.ico` there is the WEBSITE's icon (`/site/favicon.ico`) —
  the portal has none, so the browser's automatic request used to land on the
  portal's 404, whose metadata says "KCP Portal · internal portal". If the site grows, split it into its own
  Vercel project reading a public availability feed.

# Search visibility — the website's SEO (lib/site/seo.ts)

Owner, 11/2026: "do an SEO audit and improve SEO and traffic drivers for all
pages … this is our site so it should have good visibility". The audit found
no robots.txt or sitemap, no canonical anywhere (every page answers at
kormancommercial.com/x, /site/x and portal.kormancommercial.com/site/x; a
centre at its own domain AND /centers/<slug>), no share cards, no structured
data, no h1 on the home page, no description on the designed pages and
placeholder ones on the categories. Now:

- **One canonical per page** (`canonicalUrl`, `centerCanonical`): the website
  at kormancommercial.com's ROOT (`/site` stripped); Brookwood, Parkwood and
  Gray's Ferry at their own domains; Lafayette Hill and Parkwood Commons at
  kormancommercial.com/centers/<slug>; The Office Works at theofficeworks.com;
  the Interplex at kormancommercial.com/office/neshaminy-interplex.
- **Every Next page** takes `pageMeta` (title, written description from
  `PAGE_DESCRIPTIONS` / `CATEGORY_DESCRIPTIONS` / `propertyDescription`,
  canonical, Open Graph + Twitter card); the site layout sets `metadataBase`,
  index / follow and the default share image. The ROOT layout says noindex, so
  portal pages are never indexed.
- **Designed pages** (centres, The Office Works, the Interplex — served whole
  as HTML) get `designedHead` + `withDesignedHead` at render: a search title
  ("Brookwood Shopping Center — Retail Space for Lease in Bensalem, PA"), the
  description (with the live count of spaces open), canonical, share card and
  JSON-LD; a page with no <html> gets one with lang="en".
- **Structured data**: Organization + RealEstateAgent and WebSite on the home
  page; ShoppingCenter / Place with address, geo and leasing contact on every
  property; BreadcrumbList on property pages and the Interplex.
- **robots.txt and sitemap.xml are by HOST** (`app/robots.txt`,
  `app/sitemap.xml`, `lib/site/sitemap.ts`): a website domain allows all but
  /api/ and names its sitemap; the portal host disallows everything.
  kormancommercial.com's sitemap lists every page at its canonical (never a
  page that redirects); a centre's / The Office Works' domain lists its one
  page. Both paths are public in the middleware matcher and pass on website
  hosts. Pinned by `seo.test.ts`.
- **NEXT (owner's side)**: verify kormancommercial.com, theofficeworks.com and
  the three centre domains in Google Search Console and Bing Webmaster Tools
  and submit each sitemap; claim / update the Google Business Profiles (HQ,
  each centre, The Office Works) with the same names, addresses and these URLs.

# The Office Works website — /office-works

**The Office Works (4900) has its own designed site** (Claude Design handoff,
owner), served whole by `app/office-works/route.ts` → `renderOfficeWorks`
(`lib/officeWorks/render.ts`, HTML `lib/officeWorks/office-works.html`,
assets `public/office-works/assets/`). Public by the middleware's
`office-works(?:/|$)` exemption, ready to sit behind its own domain.
- **"Pick your office" is an INTERACTIVE FLOOR PLAN driven by the 4900 RENT
  ROLL** (third handoff 10/28/26; owner: "dynamic floorplan open office
  selection"). The design draws every office on `assets/plan-ow.webp`
  (`PLAN_OFFICES` in `offices.ts`: rectangle in plan pixels, SF, window /
  interior, month-to-month); `planFromRoll` lays the roll over it — an office is
  OPEN when the roll has it vacant and rentable (`isRentableOffice`), at the
  roll's SF; one the roll does not carry reads leased. **The plan decides what
  IS an office**: a vacant roll unit it does not draw (5-001 / 5-002 at
  reception, 5-206 upstairs) is never offered. No 4900 roll → the design's own
  flags. The hero's size range is over the plan's offices (`planSizeRange`).
  The popover's "Request a tour" pre-fills the form with that office; zero open
  shows the design's waitlist message. **Each office carries its SEATS**
  (`cap` on `PlanOffice`, fourth handoff): a person icon + count on the plan, in
  the popover ("Up to 2 people") and on the Open offices list; leased offices
  read grey. Pinned by `offices.test.ts`.
- **The tour form posts to `/api/website/tour`** (`lib/site/tour.ts`,
  honeypot + 5/hour, emails **Nancy Fox** — `tourRecipients`, nfox@, she
  answers them; `OFFICE_WORKS_TOUR_TO` overrides — with Reply-To; a failed
  send is reported, never a false "sent"). Pinned by `tour.test.ts`.
- Korman footer logo is the full-resolution one; the Office Works logo and the
  phone photos (p-office, p-conf, p-boardroom, p-lounge2, p-coffee) are still
  the handoff's placeholders (keep OUR full-resolution `logo-white.png`, not
  the handoff's). Private offices read "Inquire for pricing", virtual from
  $75/mo, by the hour from $30/hr. A new handoff is re-applied by the same
  edits: absolute `/office-works/assets/` paths, its `OFFICES` array moved
  (with `cap`) into `PLAN_OFFICES` and replaced by `/*@OFFICES@*/[]`, "130–460" →
  `{{OFFICE_RANGE}}`, the tour form's fetch to `/api/website/tour` with the
  `f-web` honeypot and the "your request is in" panel, tel:/mailto: links.

# The Neshaminy Interplex Business Center website — /site/office/neshaminy-interplex

**The business park has its own designed site** (Claude Design handoff, owner:
"put that zip on …/site/office/neshaminy-interplex … call it neshaminy
interplex business center so people know its more than just one building"),
served whole by the STATIC route `app/site/office/neshaminy-interplex/route.ts`
→ `renderInterplex` (`lib/interplex/render.ts`, HTML `lib/interplex/
interplex.html`, assets `public/site/interplex/assets/`). The static route
beats the website's `[category]/[slug]` template for this one slug; the
template's designed-page redirect skips a path that IS the designed page.
`DESIGNED_PAGES` maps `neshaminy-interplex` to it and `isDesignedPath` makes
the site's search do a full load (a route handler is not a Next page).
- **Available Space is the CURRENT RENT ROLL's** (owner: "populate the
  availabilities with our most recent rent roll info"): `spacesFromRoll`
  (`lib/interplex/spaces.ts`, pinned by `spaces.test.ts`) lists every vacant,
  rentable suite in the ten buildings (`INTERPLEX_BUILDINGS`: 1/2/4 = 3610/
  3620/3640, 5–8 = 4050–4080, Kor Center A/B/C = 40A0/40B0/40C0), floor from a
  three-digit suite, at `/*@SPACES@*/[]`; `SAMPLE_DATA` is false. **A vacancy can be kept OFF the website** (`WEBSITE_HIDDEN_UNITS` in `spaces.ts`, by unit ref — **4050-309**, Building 5 suite 309, owner: "dont show it as available"); its floor plan stops being served publicly with it. **All of Building 2 (3620) is kept off the website** (`WEBSITE_HIDDEN_BUILDINGS`, owner 12/21/26) — none of its vacancies list on the park page, Available Space or a space page, and their floor plans / floorplates stop being served; the hero's SF still counts it. Shared space
  and amenities never list (`isSharedSpace`, from The Office Works'
  `offices.ts`); The Office Works (4900) is offered on its own page. The hero's
  SF is the roll's total for the ten, ROUNDED DOWN to 25K with a plus
  (`sfHeadline`, "525K+"; owner: no exact SF) at `{{TOTAL_SF}}` — the
  design's 379,315 with no roll; the count-up animation went with the exact
  figure. Each building's map range is derived from the list by the page.
- **A suite's FLOOR PLAN is the one uploaded on its UNIT PAGE** (Unit Info →
  Floorplan, `suite-information`; owner: "ill add floorplans to the unit pages
  … that should trickle down"): `withFloorplans` lays it on each listed suite
  as `/api/website/floorplan?unit=<ref>` (a PDF as a "View floor plan (PDF)"
  link, an image drawn). That PUBLIC route takes a UNIT, never a blob URL,
  serves ONLY that suite's floorplan (never its other attachments), and only
  while the unit is a vacancy the page lists — the private blob is otherwise
  unreachable from the website.
  A PDF floor plan is DRAWN, full width, in the suite's open panel (owner: "show
  the actual floorplan here as big as you can"): page one rendered by pdf.js
  (`drawPlans`), served from `public/site/interplex/pdfjs/` (pdfjs-dist's
  legacy build — never a CDN), the first time the row opens; a click opens the
  PDF. **ALWAYS THE RIGHT WAY UP** (owner): `planRotation`
  (`lib/suites/floorplanTurn.ts`, its OWN source injected into the page at
  `/*@PLAN_ROTATION@*/null`, so there is one rule) honours the PDF's /Rotate,
  turns real text to read across, and turns a page that displays PORTRAIT a
  quarter COUNTER-clockwise — the Korman / Polek sheets are landscape
  drawings laid on portrait pages, lettering running downward (10 of the 12
  portrait plans on file). A plan the rule gets wrong is turned with ↺ / ↻ on
  the unit page's Floorplan card (drawn there by `FloorplanPdf` exactly as the
  website draws it; `PATCH /api/suites/<ref>/information { floorplanTurn }`,
  stored as `turn` on the attachment, "Auto" clears it); `TURN_SEED` holds the
  two set before the control existed (3610-304 upright, 40A0-204 the other
  way), keyed unit + file name so a new upload goes back to the rule.
  All 42 plans on file checked upright 10/29/26. **A plan can be CROPPED TO THE SUITE** (owner:
  "crop out all the excess stuff and just show the actual suite floorplan
  larger"): "Crop to the suite" on the unit page's Floorplan card, then drag a
  box on the whole sheet; stored as `crop` (`PlanCrop`, fractions of the sheet
  AS DRAWN at its absolute `rotation` — `cropAt` ignores it at any other turn,
  and a turn clears it). The website draws that box large as a PREVIEW (labelled "Preview — suite only") with a
  "Full floor plan (PDF)" button under it — the crop never replaces the PDF
  (owner: "just like preview crop then still have the full info for download"). HAND-DRAWN ON PURPOSE: an automatic crop (the
  plan window found from the grey shading) was tried on all 42 plans and cut
  into the suite on too many. **The Rent Roll's Vacancy Summary rows open the unit page** (where the
  floor plan is uploaded; "+ Add" where none is on file).
- **The leasing form posts to `/api/website/leasing`** (`lib/site/leasing.ts`,
  honeypot + 5/hour, emails **Nancy Fox** — `leasingRecipients`,
  `INTERPLEX_LEASING_TO` overrides — Reply-To the visitor; a failed send is
  reported). Pinned by `leasing.test.ts`. The Office Works section links to
  `/office-works`.
- **The office category is now two listings**: Neshaminy Interplex Business
  Center and The Office Works — the Kor Center and Interplex Drive Office Park
  listings were DELETED from `lib/site/content.ts` (owner), since the park's
  page covers every building.

# Office buildings — FLOOR PLANS coloured from the rent roll

**An office building's property page carries its FLOOR PLANS, coloured like a
centre's site plan** (owner: "show the leased vs occupied space color coded
and filled in … on the property info page as well like the shopping
centers"). Same card (`SitePlanCard` — floor tabs when `plan.floors`), same
colours, hover and click-through; `buildStaffPlan` falls back to
`buildBuildingPlan` for a code with a mapped plan (`lib/buildings/plans`).
- **Mapping is done ONCE per floor by `scripts/floorplans/map_suites.py`**
  (PyMuPDF + numpy, run by hand): the BASE PLAN per floor (walls only — no
  suite numbers) and each suite's own SHEET, whose KEY PLAN is the whole floor
  drawn small with the suite shaded grey. The script finds the key plan (the
  ink cluster with the floor's proportions), closes the grey over interior
  walls into the suite's PERIMETER (owner: "just block out the suite
  perimeter"), maps it by the floor outline onto the base plan, and writes
  `public/buildings/<code>/floor-<n>.png` + `lib/buildings/plans/<code>.json`.
  A new building = its JSON added to `PLANS` in `index.ts`. Look at the floor
  after a run. `plans.test.ts` checks every suite lies on its image.
- **Who and how big are the RENT ROLL's** at request time; the JSON holds
  only geometry. A rent-roll suite no floor maps is listed under the plan
  ("n suites … not mapped yet") and STILL COUNTS in the tiles — the tiles are
  the building's, not the mapped part's. A mapped suite the roll no longer
  carries is drawn uncoloured (`shadow`).
- **EVERY INTERPLEX OFFICE BUILDING IS MAPPED** (Claude Design handoff
  `korman-siteplans`, 11/2026; owner: "implement these office properties …
  using actual data from the portal"): Buildings 1, 2, 4 (3610 / 3620 / 3640)
  and 5, 6, 7, 8 (4050–4080), every floor, every suite on the roll. Imported by
  `scripts/floorplans/import_handoff.py <handoff dir>` (Pillow): per floor a
  SHELL image (`floor-<n>.webp`, what the card draws), a DETAIL image
  (`-detail.webp`, the interiors — drawn ONLY inside the hovered suite, the
  suite's fill lightening so the offices read through) and a greyscale PNG
  (`pdfSrc`, for the status report — pdf-lib cannot read WebP). Retail plans in
  the handoff are skipped (the designed centres carry theirs); its
  `sample-data.js` is NOT imported — figures are the live roll's. The images
  sit in `public/buildings`, which the middleware keeps behind sign-in (it is
  not in the matcher's public list). On a floor each suite reads its TENANT
  (or VACANT) over its number where the name fits (fitted to √area, not the
  bounding box, so the 45° wings of 6 / 7 / 8 don't overlap), else the number.
  Common rooms (4060-217, 3640-112 — the roll's `amenity` rows) are drawn grey
  and named, never counted; a roll line with NO SF (4080's GYM / RT1) is a
  charge, never "not mapped". Pinned by `plans.test.ts` (every suite on its
  image, all three images exist) and `statusReportPages.test.ts` (a page per
  floor). Rebuilding a floor: a new handoff, re-run the script.
- **THE CAMPUS MAP IS ON THE HOLDING ENTITIES' PAGES** (`CAMPUS_PAGES`: 3610A
  JV III Condo, 4000 NI LLC; `CampusPlanCard`, `lib/buildings/campus.ts` →
  `campus` on the siteplan route): the ten Interplex buildings coloured by how
  much is leased (`OCC_BANDS`: 95%+ / 85–95 / 70–85 / under 70), the page's own
  fund solid and the other fund lighter, each labelled with its %; hover for
  leased SF, tenants, vacant suites, WALT, base rent (not the service logins)
  and past due (Monthly Statements only); click for the building's page and its
  floors. Tiles are the page's fund. `campusMath.ts` is pure, pinned by
  `campusMath.test.ts`.
- **The STATUS REPORT draws them too** (`drawFloorPlanPages`,
  `lib/buildings/statusReportPages.ts`): after a building's rent roll, ONE
  landscape page per building with EVERY mapped floor on it (owner: "fit all
  buildings floorplans on to one page … now its like 42 pages"; `floorGrid`
  picks the column count that draws the floors largest; a tenant name shows
  only where the suite is wide enough), each suite filled by the REPORT MONTH'S roll
  (lease-expiry colours, as of the report date) with its number and tenant, a
  legend for the building, and "not shaded = common area or not yet mapped". **A PENDING CLOSE-OUT IS COUNTED VACANT** (owner, 12/2026: GLT Transportation 4070-115, lease ended 11/30/26, moved out, still on the roll until its charges close; `markPendingCloseOuts`, `lib/rentroll/pendingCloseOuts.ts`, pinned by its test): a unit whose Lease To has passed, still naming a tenant and billing NO rent turns VACANT for the whole report — occupancy tables, the building's rent roll ("Vacant"), floor plans — the trailing 6-month occupancy line, each snapshot judged as of its month's last day — and is listed under that building's Totals as PENDING CLOSE-OUTS ("Moved out — space available"). Common areas (amenities, The Office Works' shared rooms — `isCommonArea`) print NO lease dates on the report and never list as expiring. Never an amenity, never The Office Works (4900 — its shared rooms are common area and its offices run month-to-month), never a holdover still paying. There is NO separate close-out section at the end. The images ride
  into the function by `outputFileTracingIncludes` ("/api/status-report").

# Suite test-fits — furniture layouts for a VACANT office suite (lib/testfits)

Owner, 12/2026: "embed this into the unit info page … see how many employees
fit here and what maybe 2-3 layout options could be … if nancy is showing a
space or sending the floorplan she can show it with a few options"; "since
this is for vacancies i dont need … seating assignment features … more just
blocking out the seating and furniture". **BUILDING 8 FIRST** (owner, 12/2026:
"should we roll out to the other vacancies in building 8 first"): 208 (the
pilot), then 218, 301, 105, 106, 103, 300 and 317 — EVERY Building 8 vacancy — each read off its own
architect PDF (the unit page's floorplan; the scale found from labelled rooms
or doors: 218 4.38 pt/ft, 301 2.15 off the hatched area, 105 5.7, 106 6.8,
103 5.75, 300 3.0 — a 1" = 24' sheet), its walls in `SUITE_ROOMS`, three
layouts checked for overlaps and walls in the planner. 105 and 106 were laid by
hand (offices along the windows leave the generator a strip). 103 and 300 sit
where the building turns, so part of each is square to the PAGE, not the wing:
103's two rooms up the ramp and 300's two ends are drawn at 45° in the plan,
their furniture turned to match (r = the page's angle + 45). 300 is the
UNSHADED part of its sheet (the grey is another tenant); its corridor
entrances (owner, 12/14/26: "missing the entrance doors into the suite from
hallway") are on the shell — beside the stair core, into the Team Room, at the
corner and into the Multi-Purpose Room. **317 is nearly a
full floor** (Area A of 301's sheet, 2.15 pt/ft): the wing, its core (stair,
two elevators, the restroom block) and the south rooms are read in the 45°
frame; the north-west block is square to the page, so the layout maker is
FENCED out of it while it runs (a temporary room, removed after) and that
block is filled by hand with desk rows / 8×8 pairs square to its own windows,
split at the column lines. **Building 7 next: 200** (5,816 RSF, 3.12 pt/ft off its labelled offices):
thirteen private offices around a central open area, the stair core and the
round atrium outside the suite, entry at Reception; 34 / 24 / 18. **303 is built FROM ITS SCAN** (owner, 12/17/26: "figure out the dimensions based on … the suites below/around it" — the one exception to "never trace a scan"): J.C. Polek's sheet labelled Suite 315 (9,877 RSF, no dimensions), registered to Building 7's floor-3 plan (`lib/buildings/plans/4070.json`, scaled by Suite 200's measured test-fit below it) — 8.081 px per ft at 200 dpi, ≈ 2.91 pt per ft; rooms traced off the scan's walls (± 1 ft), 8,695 SF inside the walls; 6 private offices, 2 conference rooms, a meeting room, reception, break room; 31 / 21 / 14. **Building 6 next** (owner: "move to building 6 then 5 then 124 … build out all the vacancies"): **110** (8.8 pt/ft; 13 / 8 / 5), **400** (6.0 pt/ft, a 45° lower wing; 19 / 11 / 9) and **101** (3.0 pt/ft, read upright off a turned sheet, most of it at 45°; 36 / 22 / 12); **600** is the whole sixth floor (18,474 RSF, 9 pt/ft): both wings at 45° (read in u = x+y / w = x−y), 32 offices, the stairs / elevators / restrooms / electric room as rooms inside the floor and the corridor and elevator lobby open floor; the layout maker is fenced out of the wings, whose benches and cubicles are laid at 45° by hand (104 / 82 / 52). 310 is a scan. **Building 5, every vacancy: 215** (6.93 pt/ft; 11 / 5 / 4), **119** (6.75; 12 / 8 / 5), **303** (4.75, read upright off a turned sheet; 19 / 14 / 9), **117** (6.93, the stair in the middle and a counter partition across it, drawn as credenzas so layouts keep clear; 20 / 14 / 8), **305** (3.9, turned sheet; 43 / 29 / 16) and **101** (3.68, 14 offices and two training rooms; 46 / 30 / 20). **Building 1: 109** (8.55 pt/ft, turned sheet; 11 / 8 / 6), **201** (12.5, turned; 7 / 5 / 3), **203** (8.6; 7 / 5 / 3) and **310** (9.15; 14 / 10 / 7 — its Team Room is behind a GLASS wall and open on its far side: a room's `edges: { n: { wall: "glass" | "none" } }` draws exactly that, no fake door). **Building 2: 204** (5.35 pt/ft; 16 / 12 / 8), **203** (7.0, turned; 7 offices around a narrow middle where desks are placed by hand; 10 / 9 / 7) and **307** (6.1; the main area runs past the 16' x 12' room to a 6' passage whose top is the entry; 13 / 9 / 6); **301** (5.45; 11 offices along three sides; 24 / 20 / 16) and **201** (Polek Schwartz's 1/8" speculative sheet, 9.0; 48 / 32 / 23). **Building 4: 105** (9.1 pt/ft; 6 / 4 / 3), **202** (5.25; 19 / 15 / 11), **300** (4.95, room sizes marked approximate; 58 / 44 / 30) and **301** (4.95; the stairs, restrooms and elevator lobby in the middle of the floor are outside it; 39 / 32 / 24). **A listing's RSF is the `sf` BEFORE its `unit` in the Interplex page's data** — reading the one after it took the next listing's. A 45° area is furnished by hand in rotated coordinates (u = x+y, v = x−y): a piece's long axis runs along (1,−1) at r 45 and along (1,1) at r 135. Every layout here is checked by the shipped test's
own rules (in a wall, in a door swing, overlapping) for ANY rotation. 103 and
300 were brought up to those rules 12/11/26 (their offices laid out the one
way — the 300 side-door desks had been drawn backwards), then given #2586's
look the same day (executive desks where the office holds one — 5 of 300's
10 are too small and keep the 1.4 m desk; 1.4 m rows stretched to 6 ft / 1.6 m
where a metre's aisle held — none in 103; 3–4 art pieces; a few corner
plants). NEXT: the other
buildings; a "how many people?" matcher on Available Space after that.
- **`TEST_FITS`** (`lib/testfits/index.ts`, pure, pinned by `testfits.test.ts`):
  per unit the label, RSF, SF inside the walls and 2–3 LAYOUTS (key, name,
  desks, one-line summary). "Fits 17–29 people" is the fewest–most desks;
  RSF per person = RSF ÷ desks. `desks` is the PLANNER'S count (workstations,
  private-office chairs, reception).
- **Each layout is its OWN plan file**, `public/site/testfits/<unit>/<key>.json`,
  never a scenario of one plan. **EVERY LAYOUT KEEPS THE SUITE'S EXISTING
  WALLS** (owner, 12/11/26: "dont build new offices or add walls … thats
  obviously a big expense") — only furniture moves; the test fails when a
  layout's rooms differ. **The densest layout is TO CODE**: at most RSF ÷ 150
  people (`codeMaxPeople`, the 2018 IBC business occupant load factor PA
  adopts — 29 for 208's 4,342 RSF), never the old 100. With it, `<key>-2d.jpg` (the plan)
  and `<key>-3d.jpg`, rendered from the same file. NO seating data (people,
  teams, assignments, desk tags) — the test fails on any. Built from the
  suite's architect PDF (CAD vectors, 1/16" = 1'-0", 4.5 pt per foot, checked
  against the labelled rooms; 208 is drawn turned 45° so the wings sit square),
  each layout checked in the planner: no overlaps, nothing through a wall or a
  doorway.
- **LOW-WALL CUBICLES AND SCREENED WHITE DESKS — NOTHING DATED** (owner, 12/16/26: "the higher walled traditional cubicles is dated … show off more high tech high end looking cubicles … definitely not show dated furniture or dated ideas"; "lower and modernize"). Every cubicle panel is **42"** (`/*KQlow*/` — `KQg` for the 8×8 / 6×6, `KQp` for the single / quad / fabric 8×8; fabric to the top, no frosted band; defs `h: 1.07`, tagged "42 in", "low wall"). Every workstation (`yc`) carries a light grey fabric **screen ~16" above its desk on the back edge** (`/*KQscreen*/`), so back-to-back rows read as a modern bench, and the desks are **white** (the benches' too, `M5`) — after the owner's Herman Miller Layout Studio photo. The 65" panel survives ONLY as **"Cubicle 8x8, tall panels (privacy)"** (`cube-8x8-tall`, `KQ81(t, true)`) for a prospect who asks — never in a stock layout or New Layout. Every suite's pictures were re-rendered and `PICTURES_CURRENT_FROM` moved, so saved layouts re-shoot. **And design-forward throughout** (owner: "very high design forward … if its a rendering lets sell the dream", after Herman Miller's Layout Studio images): the task chair (`D2`, every desk and the 8-seat table) is **Aeron-style** — a mesh seat on a graphite frame, no cushion, and a taller mesh back wider at the shoulders (`/*KQaeron*/`); the meeting tables for 6 and 8 are **crisp white rectangles** on slim silver panel legs (`gp(…, { crisp: true })`, `/*KQcrisp*/`; the 8 was a boat shape). The **executive desk** (`KQexec`, `/*KQexecmod*/`; owner: "update the executive desks to be more modern too") is a light oak top on slim white square legs with a fog felt modesty panel and white pedestal / return. **Its chair is a real executive chair** (owner, 12/17/26: "the executive desks … need the executive chairs"; `KQalum`, `/*KQalum*/`, after the Eames Aluminum Group executive chair): high back of ribbed black leather pads on polished side rails, leather arm pads, a five-star chrome base — also the loose "Executive chair, leather" (`seat-exec-leather`). **Guest / dining / meeting chairs** (`KQbennie`, drawn by `kR`, `s5`, `q2` in the portal; `seat-dining` is "Guest armchair, upholstered") are a barrel-back upholstered armchair on four slim chrome legs (`/*KQsaar*/`, after the Saarinen executive armchair) — "upgrade the upholstered dining chairs … especially in executive offices". The **credenza** (`store-credenza`, "Credenza, walnut", `KQnelson`; owner: "classic expensive") is a walnut eight-drawer case — two columns of four flush fronts on a dark reveal, chrome knobs, four tapered chrome legs — after Herman Miller's Nelson Thin Edge, in the SAME 1.8 × 0.45 m footprint so no layout moves. The **lateral file** (`store-file-lateral-2`, "Lateral file, 2 drawer", `/*KQtu*/` TD) is white powder-coated steel, a slightly proud top, flush fronts each with a full-width lip pull, a recessed plinth on glides and a small chrome lock — after Herman Miller's Tu, 0.76 × 0.49 × 0.69 m. The **low bookcase** (`store-bookcase-low`, `KQtub`) is the same white steel family — two open bays, one shelf each, a proud top, a recessed plinth, nothing styled on it — after Herman Miller's Tu bookcase. **Conference-room chairs are a black leather soft-pad chair on a four-star chrome base** (`KQsoftpad`, after the Eames Soft Pad side chair; owner: "fun and different"): the chairs at the meeting tables for 6 and 8 and the catalog's "Conference chair" (`seat-conference`), portal only. **Lounge and reception** (owner: "Lounge and reception"): the **armchair** is back to the slim oatmeal upholstered chair that goes with the track sofa (`KQnook`, "Armchair, slim upholstered" — owner, 12/17/26: "did you remove the armchair that goes with the track sofa? … need more like reception chairs"), and the walnut-and-black-leather lounge chair on a five-star aluminum swivel base (`KQeames`, after the Eames Lounge Chair) is its own piece, `lounge-walnut` "Lounge chair, walnut & leather", in the catalog but in no stock layout; **the two café tables are a tulip pedestal table** (`KQtulip`, after the Saarinen; owner, 12/17/26: "more high design") — Huddle table for 2 an oak top on a black gloss base, Round table for 4 all gloss white — **with oak cord-back armchairs** (`KQklismos`, after the Klismos: oak frame, a wrap-around back rail that becomes the arms, a tan leather cord lattice, a cognac leather cushion); **Bookcase, oak & chrome** (`bookcase-chrome`, `KQcherm`, after the Chermayeff: a chrome frame, an oak two-door cabinet below, glass shelves, an oak top) is a new catalog piece, and the **Open bookcase** is cleaned up (`KQopen`: the rainbow books gone, a few neutral stacks and a white vase); three more catalog pieces: **Coffee table, triple marble** (`coffee-table-triple`, `KQhopper`, after the Grasshopper: three marble rounds at three heights on slim black legs with chrome feet), **Coffee table, oval oak tulip** (`coffee-table-tulip`, `KQtulipLow`) and **Lounge chair, leather & chrome** (`lounge-barcelona`, `KQbarca`, after the Barcelona: tufted cream leather on a chrome X frame) — in no stock layout; and **six LOUNGE SETS sized for the area** (owner, 12/17/26: "different lounge set configurations … for different shapes and sizes areas"; sub "Lounge sets", built from the approved pieces with `t.use` on a plain neutral rug): **compact** (2-seat sofa, oval tulip table, one armchair — 2.75 × 2.15 m), **conversation for 6** (facing sofas, rectangular table, two leather & chrome chairs — 3.4 × 3.15), **L-shaped corner** (3- + 2-seat sofas, nesting tables — 3.2 × 2.55), **row of chairs** (three armchairs with walnut side tables, `KQside`, for a wall or corridor — 3.55 × 0.8, no rug), **four chairs** (walnut lounge chairs angled round the glass table on a round rug — 2.75 square) and **statement** (3-seat sofa, triple marble table, two leather & chrome chairs — 2.9 × 3.45); their seats are `lounge` (never desks), and **four statement-scale wall pieces for big walls** (`/*KQartXL*/`; owner: "even longer scale wall art … expensive but neutral"): Neutral canvas 6 x 4 ft (`art-neutral-72`), Panoramic canvas 8 x 3 ft (`art-panorama-96`), Neutral triptych three 2 x 4 ft panels (`art-triptych-48`) and Fluted plaster relief 5 x 4 ft (`art-relief-60`) — and the STOCK LAYOUTS CARRY THEM where the wall can take them (owner: "yeah"; `scripts/testfits/artscale.ts`): each art piece was swapped for the next size up — a pair → the panorama or triptych, a 4 ft → the 6 ft canvas or the relief, a 3 ft → the relief — only where its wall run stays clear across the wider span (doors 0.3 m off, windows / openings 0.1 m, no wall meeting it, no other art, nothing tall 0.9 m in front), sliding along the wall up to ~1 m to fit; three spots that would cross a wall corner kept their piece. Re-run it on a new suite's layouts after `polish.ts`; the **round coffee table** is a rounded-triangle glass top on two crossed walnut legs (`KQnoguchi`, "Coffee table, glass & walnut", after the Noguchi table — nothing styled on it); both **reception desks** have walnut fluting and bands under their white stone counter (`KQrw`); the **lounge group** sits on a plain neutral rug, the green patterned rug, side drum and bolsters gone. Portal only; same footprints. **Desks** (owner: "Desks and workstations", `/*KQdesk*/`): in the portal every plain and sit-stand desk (`y8` / `u5`) takes a white top unless given one — the maple-look top is gone — and no cable dangles from a desk (`x8` / `g8`'s cable drawn nothing); the single and four-person cubicles (`KQu`, `KQp`) are white desk and pedestal, silver frame, light fog panels, matching the 8×8. A classic piece is modelled from its photos in our own code and catalogued by a plain name, never the brand's. Herman Miller's own downloadable 3D models were not used — the planner draws its furniture in code, and their models carry their own licence. The notes below describe the older 62–65" panels.
- **CUBICLES** (owner, 12/2026, modelled on Uline's Downtown Privacy Workstations, 62" panels): "Cubicle, 1 person" (`cube-single`, 6'1" square, L-desk + pedestal, panels behind and on the return side) and its 8×8 (`cube-single-8x8`, "Cubicle 8x8, fabric panels", owner 12/15/26 — the same grey 62" fabric panels and slate frame, `KQ1(t, 2.44)`) and "Cubicle cluster, 4 people" (`cube-quad`, 12' square, four L-desks around a plus of panels) in the Desks catalog under Cubicles — builders `KQ1` / `KQ4` added to `app.js` beside `yc`. **The 8×8 (owner: "for roomy layouts use the bigger cubicles to give each employee more space"; modelled on Arnold's Sunline Select 8'x8', 65" high)**: "Cubicle 8x8, 1 person" (`cube-8x8`) and "Cubicles 8x8, pair" (`cube-8x8-pair`, sharing a panel) — 65" panels with a frosted-glass top band, walnut L-desk, pedestal, lateral file under the return, dual monitors; builders `KQ81` / `KQ82` (`KQg` panel run, `KQ8u` unit). **Roomy uses the 8×8s, never rows of small desks**; Suite 208's Roomy is 15 of them (the building columns sit between cubes, never under one).
- **NO DESK CLUTTER, AND THE 8×8 READS BRIGHT** (owner, 12/2026: "remove some of the clutter … mugs and stickers on the fridge"; "make the desks white … fresh and bright and high end and upscale" — we lease the space): `tn` (coffee mug) and `Ki` (notebook + bookmark) draw nothing (`return;` at the top of each), the dual-monitor desk's sticky notes, the fridge door's papers / magnets and the café table-4's cups / fruit / paper are gone (`/*KQdeclutter*/` marks the file). The 8×8 cubicle (`KQ8u` / `KQg`) is white laminate desk, pedestal and lateral file, silver frame, light fog panels. Desk plants stay.
- **THE PLANNER SELLS THE SPACE** (owner, 12/2026: "we are selling here need to make it look good"; "not too busy"). Walls are bright white (`iI` body `#ffffff`), and the navy strip at the cutaway height shows ONLY on a wall that is cut low — a full-height wall reads as one clean surface (`/*KQcap*/`, each wall's cap its own mesh toggled in `_updateWalls`; owner, 12/21/26: "i dont like the horizontal line halfway up the wall"); in the portal (`window.__KCP_BRAND`, set in `public/site/designer/index.html` — the artifact copy leaves it unset and keeps its own look) the floor is a pale blue-grey with a faint navy grid, the surround soft blue-grey, wall caps navy, and an Interplex suite (unit `36x0` / `40x0`) has the Neshaminy Interplex logo printed on the floor in front of it (in every 3D render and the Layouts PDF). The View menu is Walls (Cutaway · Up), Light and Room labels only — detail is always Fine, no lens blur (`setOptions` forces it).
- **NEW LAYOUT IS CLEAN BLOCKS AT PUBLISHED CLEARANCES** (owner: "think of clean lines and blocks not cramming into these random impossible to access cubicles"; "reference the internet for optimal layouts"; `lib/testfits/generate.ts`). Every maximal clear rectangle of the open floor is tried and the block that seats the most goes in — every row the same length on the same line, back-to-back rows open OUTWARD from a shared spine, single rows put their back to a wall, 48" in front of desks / pods (95" desk edge to desk edge), 42" in front of cubicles, 42" past a row's end unless it runs into a wall, runs of 3–8 (no two-desk islands), a building column shifts the block or ends the run. Filled as far as the floor goes, then trimmed to the count by whole columns. Loose plants and rolling whiteboards on the open floor are cleared with the desks. Pinned by `generate.test.ts` ("opens onto a clear aisle"). The old packer turned paired rows to face each other with no aisle — never go back to it.
- **CLEARANCES IN THE SHIPPED 4080-208 LAYOUTS**: a 6-seat table in the 10' conference room (the 8-seat left 11" behind the chairs), no bookcase pinching the private office's guest chairs, 38" between reception's waiting chairs and the desk, no pod against a window wall or 24" from another.
- **MIXED LAYOUTS AND THE 6×6 CUBICLE** (owner, 12/2026: "you can also do a mix of like cubicles and desks"; "make a 6x6 cubicle option as well for tighter spaces but still cubicle privacy"). "Cubicle 6x6, 1 person" (`cube-6x6`, 1.83 m) and "Cubicles 6x6, pair" (`cube-6x6-pair`) are the 8×8's own builder (`KQ8u` with a 0.9 m return and no lateral file; `KQ61` / `KQ62`) — white desks, silver frame, 65″ panels with the frosted band — and the generator's 6×6 kit now uses them. New Layout's **Mixed** style (`MIXES` in `generate.ts`: 8×8 + desks, 8×8 + 6×6, 6×6 + desks) lays 1–3 blocks of the roomier kit first and fills the rest with the other, every block on the same turn; trimming to the head count keeps the first kit whole and comes off the second. Best fit and Try Another include the mixes, ranked roomiest first (`rank` on the candidate); the summary counts each kind ("6 8×8 cubicles, 12 desks").
- **THE MONITORS SHOW OUR SITES** (owner, 12/2026): in the portal every monitor, laptop and display in the planner shows kormancommercial.com or the Neshaminy Interplex page in a browser frame — screenshots in `public/site/designer/screens/` (`korman.jpg`, `interplex.jpg`), named in `__KCP_BRAND.screens` (index.html), drawn by the `webk` / `webi` materials in app.js (`/*KQweb*/`; the box keeps its UVs and flips them when mirrored). Re-take the screenshots when either page changes. The artifact copy keeps the generic screens.
- **FEET ONLY** (owner, 12/2026: "will always be feet"): the planner's Units row is gone and every `==="metric"` branch is dead (`__metric_off`), so a plan saved as metric still reads in feet.
- **CHAIRS ARE BLACK, AND THERE IS NO COLOUR OR DESK-NUMBER BOX** (owner, 12/2026: "we arent designers just space planners"): every desk, seating, meeting, reception piece and the café table takes the `black` accent (one line before `var KQA` in `app.js`), and the selection panel no longer offers "Colour" or "Desk number". The shipped renders in `public/site/testfits/4080-208/` were redrawn with them.
- **NEW LAYOUT — TYPE THE PEOPLE, THE PLANNER REFILLS THE FLOOR** (owner, 12/2026: "a button to insert # employees and you create the optimal layout"; "start with bigger cubicles or different layout"; `lib/testfits/generate.ts`, pure, pinned by `generate.test.ts`). On a layout tab, **New Layout** asks People (capped at the code limit, RSF ÷ 150) and Workstations (Best fit · 8×8 cubicles · 6×6 cubicles · Open desks · 4-desk pods). It keeps the walls, every room and its furniture, and the open-floor pieces that are not workstations (lounge, booth, columns); clears the open-floor workstations and refills that floor in rows on aisles, clear of doors, with the ROOMIEST workstation that seats them (sizes from the planner's own catalog, `window.__kcp.def`). The result loads into the planner UNSAVED (handed over in sessionStorage, `&draft=1` on the viewer) — **Try Another** gives the next arrangement (another workstation or the rows turned), Save Changes keeps it (its summary saved with it, `summary` on the saved layout), Discard drops it. People on save are the planner's own count (`__kcp.desks()`), so a tab always says what is on the floor.
- **THE SUITE'S WALLS ARE THE ARCHITECT'S, KEPT ONCE** (owner, 12/2026: "the walls dont match exactly to the floorplan"; `lib/testfits/rooms.ts`, `SUITE_ROOMS` / `withSuiteRooms`): 4080-208 was re-drawn off the architect's PDF (Lunch's chamfered corner, Storage's V-shaped back and its door on the top wall, the 14'×13' office + entry vestibule, the corridor wall with a second entrance). Every layout served for the suite — a saved one too — gets these rooms, since a layout never moves a wall; the shipped layouts are pinned to them by `testfits.test.ts`.
- **RIBBON WINDOWS ON BUILDINGS 5–8** (owner, 12/2026: "the windows are wrap around … a clean ribbon around the building"; `lib/testfits/windows.ts`): every outside wall with windows carries panes end to end, clear of corners and doors, **every pane 5 ft wide** (`PANE`, Nancy: "all windows at the interplex 5678 buildings are 5 feet wide"; as many as fit, the spare length split at the run's ends) — applied to the shipped plans and to every saved plan served for 4050–4080. **Kitchen cabinets are white** (the bundle's sage accent replaced).
- **FILL AND FURNISH, ROOM BY ROOM, TO CODE** (owner, 12/15/26: "if we add 31 seats thats below code minimums"; "let user also furnish one room automatically at a time"; "it put something in front of the door"; "nobody can walk in front of the desk"). In the portal anyone editing a layout can click a ROOM to furnish it — the inspector then shows only Fill with desks, Furnish and Empty (`KF` in `RP`; name, Use, floor, walls, doors and delete stay Drew's / a study's); prospects (`view=1`) select no room. **Fill never seats past the code limit** (`KQcapFill`: RSF ÷ 150 less the work seats already on the floor; the button says "(code limit 28)" or "At the code limit"). **Furnish keeps every doorway clear** (`KQclearDoors`, the 3 ft each side Fill already kept) and lays an office and reception the portal's way (`KQfront`): the desk on a wall away from the door, 1.0 m behind it for the chair, a walkway in front (office ~1.5 m, reception 1.5 m); an office gets the executive desk, two guest chairs and a corner plant. Furnish only offers approved pieces (the office set used to ask for desks not on `KQA` and placed none). **A room's name follows its Use** until someone types one (`nameSet`).
- **IN A STUDY, A NEW ROOM IS A REAL ROOM AND TODAY IS ONE CLICK AWAY** (owner, 12/15/26: "it wont let me auto-furnish new rooms or set their type"; "quickly toggle between existing layout and new layout"). Clicking a room a new wall closed off turns it into a room with no walls of its own (`KQpromote`, `kqnew`, `wall:"none"`, type office) — it takes a Use, a name and furniture, and the spaces table names it. The card's **Today · Study** switch (`__kcp.before`, `KQshow`) draws the suite as it is (`baseRooms`) with the study's colours and labels off and edits refused; Save switches back first. **Today wears the STOCK LAYOUT nearest the study's headcount, never the study's furniture** (owner, 12/15/26: "weird to compare the furniture where there arent walls"; `nearestStockLayout` in `subdivide.ts`, a tie to the larger, no desks → the middle): the switch loads that layout's items (`__kcp.todayItems`, read by `ra` only while Today shows) and says "Today shown as Balanced · 11"; the study PDF's Today page is that layout's own 2D sheet, captioned "Today · As Built · 11 Employees". **Walls drawn a few cm apart render as ONE wall** (`/*KQsnapLine*/` in `a1`: parallel within 6 cm), so a door cuts both sides — 4050-117's Huddle Room door showed on one side only (its wall and its neighbour's sat 2.6 cm apart; 47 such pairs across the suites). **Walls drawn within ~12 cm of each other are one wall** (`KQtol` in `KQspaces`; corners within 9 cm one point) — 4080-300's offices sit 5 cm off their neighbours, which split an office into slivers and read "no entry" beside its own door.
- **THE FLOOR PLATE UNDER THE PLAN** (owner, 12/15/26: "see how it fits into the hallways and hall baths and elevators … opportunities for new doorways or connecting into neighboring suites … or even just a piece of the floorplate"). A suite with `context: true` on its TEST_FITS entry carries `public/site/testfits/<unit>/context.webp` — a crop of its architect's sheet around the suite (title block and notes masked out) — and `context.json` (the image's size and its top-left / top-right / bottom-left corners in PLAN METRES, from the same page → plan transform the test-fit was traced with). `viewerUrl` adds `ctx=1` (never with `view=1` — prospects never see the neighbours), index.html loads the JSON, and app.js draws it faint under the 2D plan, white multiplied away (`/*KQctx*/`, an affine `transform` from three projected corners), behind the card's **Floor Plate** switch (Map icon; `__kcp.context`). The suite's own floor covers its part, so what shows is the corridor, the stairs, elevators, restrooms and the suites next door. **In 3D too** (owner, 12/16/26: "show the floorplates … on 3d as well not just 2d"; `KQctx3D` in app.js): the same sheet and corners laid on the ground just under the suite's floor, its white made clear so only the lines read. **ALL OF BUILDING 8 HAS IT** (12/15/26): 103, 105, 106, 208, 218, 300, 301, 317, each off its own sheet — the page → plan transform is the one the suite was traced with (the 45° `D()` frame for 103 / 218 / 300 / 317, page coordinates for 106 / 301, 105's sheet a quarter turn), 208's FITTED to its sheet (45°, 4.45 pt per foot, 1.4 pt average error over 35 wall corners) since it was built before the scripts. Each crop is ~9 m around the suite, its notes / key plan / title block whitened, light shading faded so only walls read (301 / 317's Floor Three Total Area sheet is colour-filled). **BUILDINGS 5, 6 AND 7 TOO** (12/15/26): 4050-101, 117, 119, 215, 303, 305; 4060-101, 110, 400; 4070-200 — each off the sheet its test-fit was traced from, through the same transform (the disp image's clip and px/pt; 303, 305 and 4060-101 read a quarter turn counter-clockwise), notes / key plans / title blocks and sheet frame lines masked out. 4060-600 has none: it is the whole floor, so the plate would show nothing beyond the suite. **AND BUILDINGS 1, 2 AND 4** (12/15/26): 3610-109, 201, 203, 310; 3620-201, 203, 204, 301, 307; 3640-105, 202, 300, 301 — the same way (3610-109, 3610-201 and 3620-203 read a quarter turn counter-clockwise; 3640-300 / 301 in the sheet's own points). Every suite with test-fits now has one but 4060-600. **With the plate on, the white sheet GROWS to hold it** (owner, 12/15/26: "expand the background when the floor plate view is showing"; `KQpaper` in app.js): the sheet and its grid take the plate's drawn extent — `box` in context.json, the ink's plan-metre bounds (0.4–99.6 percentile, so a stray leader line does not stretch it) — the plate is clipped to the sheet, and switching it re-fits the view. Each context image is trimmed to its ink. A new one: crop the sheet, compute the corners from the suite's transform, check an overlay of the sheet's lines on the shell, set `context: true`; the test checks the files and the link.
- **EVERY SUITE CARRIES ITS STRUCTURAL COLUMNS** (owner, 12/2026: "be sure to include the supports as well since those are structural and shouldnt really be moved easily if at all"; `lib/testfits/columns.ts` / `columns.json`, pinned by `testfits.test.ts`). Read off each suite's architect drawing — the filled squares on the column grid and along the outside walls — into plan metres (`fix-column-square-40` / `-60` by size), 184 columns across 28 suites; 3620-307, 3640-105, 4080-105 and 4080-106 show none inside the suite. Every shipped layout carries the suite's set and nothing stands on one (desks, cubicles, plants and kitchen pieces were slid clear; where none fit a piece went — 4050-305 Max / Balanced lost a desk, 4080-300 Balanced / Roomy an 8×8 pair, and their counts moved). A SAVED layout or study is served with the suite's columns too (`withSuiteColumns` in the API's `walledPlan`), so a column cannot go missing from a plan, like a wall. In the planner a column is LOCKED for everyone but Drew (`/*KQcolLock*/`: it cannot be selected or dragged), Empty leaves it and Furnish keeps clear of it. A new suite's columns go in `columns.json` with its layouts.
- **THE FURNITURE SIDEBAR OPENS COLLAPSED** (owner, 12/2026: "when a floorplan is opened the furniture sidebar should default to collapsed"): a plan loaded in the portal (`__KCP_PLAN`) starts with `U.ui.panel` off — a slim "Furniture" tab on the left edge opens it. One line in `app.js` beside the `__KCP_VIEW` read-only switch. The single-monitor sit-stand (`ws-sitstand-140`) is out of `KQA` — the dual-monitor one is the same size (owner). **22 pieces added back** (owner, 12/11/26, picked off the full 996-piece catalog): assistant desk with reception return, conference chair, huddle table for 2, 1:1 armchairs, pull-down projection screen, chesterfield sofa, swivel chair + ottoman, sling chair, planter divider, 55" / 85" wall displays, tall snake plant, living wall, round moss art, triptych and landscape canvases — and a single-user RESTROOM set for suites with their own bathroom (toilet, wall basin, paper-towel dispenser, round mirror, accessible toilet stall, urinal). The ping-pong table (`ping-pong`) is back too (owner, 12/11/26). **Two more coffee tables** (owner, 12/13/26, after Crate & Barrel's Stuart nesting tables): `coffee-table-nesting` (a 36" and a 23" round, broad drum bases, the small one tucked beside the large) and `coffee-table-rect` (48" x 26", chunky top on two block ends) — both in a light bleached oak (`/*KQcoffee*/`, `KQnest` / `KQrect` in app.js), beside the round walnut one under Low tables. A selected piece's panel has no "+ More" button (owner, 12/11/26: Duplicate beside it does the job). So are the 2-high lateral file (`store-file-lateral-2`), the plan chest (`store-flat-file`) and the paper + mixed recycling station (`store-recycling-station`) (owner, 12/11/26). The artifact's "Missing a piece? Duplicate this artifact" tip (`.remix-note`) is hidden in the portal.
- **ONLY DREW (AND ADMIN) CHANGES A SUITE'S WALLS AND DOORS** (owner, 12/2026: "let only DREW add doors and stuff not like anybody"; `canEditWalls` in `lib/testfits/walls.ts`). The unit page opens his planner with `&arch=1` (`window.__KCP_ARCH`, never with `view=1`), which brings back the Room and Door tools (the rectangle Area tool stays hidden — Measure → Area measures any shape) and lifts the lock; his Save sends `walls: true` and the save route (`/api/suites/<ref>/testfit`, 403 for anyone else) keeps a changed set as the SUITE'S walls (`testfit-walls/<unit>`, `wallStore.ts`, audit `testfit.walls`). `/api/website/testfit` lays them over EVERY layout of the suite — saved or not — ahead of `SUITE_ROOMS` and the shipped plan (`walledPlan`; a never-saved layout is served from its shipped file with the corrected walls). A saved layout of a suite with no `SUITE_ROOMS` entry takes the shipped plan's walls, so a door fixed in the repo reaches it. After correcting a shipped suite's walls in the repo, `node scripts/testfits/syncRooms.cjs <unit>` copies them into `SUITE_ROOMS` (the test pins the two equal). **MEASURE HAS DISTANCE AND AREA** (owner: "click between 2 points and polygon area measure especially helpful when looking at subdividing"; `/*KQarea*/` in app.js): Area clicks corners, closes on the first one, and labels each side and the square feet. **A piece's 2D sprite is centred on its own origin** (`/*KQspr*/`) — the executive chair behind its desk was cropped off at the desk's edge. **4080-105 as walked (owner, 12/15/26)**: the Conference door sits in a 45° corner, and two short wall stubs off the office block hold 2 ft base cabinets (two `kitchen-base-120`) along it — in `SUITE_ROOMS` as `wallOnly` rooms. **A study made before a wall was corrected takes the correction** (owner, 12/15/26, 4080-105's study still drew the old square conference corner; `WALL_REVISIONS` / `withWallRevisions` in `rooms.ts`, applied when a study is served): each correction records the room's shape before it and the rooms / fixtures it added; a study made before it whose room is still the old shape gets the new one, a room the study redrew is left alone. A future wall correction to a suite gets an entry. **4050-101's middle block follows the sheet** (owner, 12/16/26: "put the actual layout of the kitchen cabinetry … overlay the location of toilets and sinks … door in the wrong spot to the toilet"; "follow the walls … as close as possible for the interiors"): a Closet (with the column), the 8' Toilet with its toilet and wall basin on the right wall (`fix-toilet`, `fix-basin-wall` — plan symbols in 2D) and its door at the left end, the pipe Chase, the Lunch Room's counter (base + sink, fridge at the right end) and the Computer / Copy rooms' west wall; a second `WALL_REVISIONS` entry carries it (and the toilet / basin) into older studies. The toilet's door is on its LEFT wall, off the small vestibule beside the closet (owner: "restroom still in the wrong spot the door"). **A `WALL_REVISIONS` correction also reaches walls Drew SAVED before it** (`walledPlan` runs `withWallRevisions` over `testfit-walls` by its `savedAt`; owner: "the double wall by conference room still there" / the study "keeps putting those walls as new when they are existing" — his saved set overrode the fix, and a study compares against it). **4050-101's Reception office meets the Conference wall** (owner, 12/16/26: "remove this extra wall" — it stopped 10" short, a doubled wall; a `WALL_REVISIONS` entry carries it into older studies). **4050-101's two entries are DOUBLE doors, and the room inside the lobby pair is Reception** (owner, 12/17/26: "4050 has double doors and the entry to conference room is angled"): the corridor entry (1.8 m) and the lobby entry (1.55 m, one leaf drawn at 45° on the sheet) are the planner's Double door; Reception (the sheet's "Office 11' x 14'") ends 4'9" higher, at its real bottom wall, with its door into the Conference room, which now takes the open area under it. A `WALL_REVISIONS` entry carries it into older studies and saved walls — a revision can now correct a door IN PLACE by opening id (`doors`). The kitchen counter, sink, fridge, toilet and basin were checked against the sheet again (within ~8"). **4050-119's east wall is solid — no windows** (owner, 12/17/26): the ribbon panes on its shell's edge 5 are gone from the shipped layouts and SUITE_ROOMS, and a `WALL_REVISIONS` entry takes them off older studies and saved walls (a revision's `doors` patch now takes `remove: true`). **The unit page's Subdivide button and wall tools follow the SIGNED-IN login** (`loggedInUser`, as the save route judges it), not the profile being viewed — Drew viewing as Nancy had lost them. **4060-101 has its corridor door into the Training Room** (edge 4, the architect's plan; 12/2026). **AN AREA MEASURE SHOWS THE BALANCE** (owner: "show the balance rather than having to do the subtraction manually"): the label is the area as RENT-ROLL SF — ONE figure, never usable sq ft beside an "RSF" (owner, 12/15/26: "why are there 2 sf … just show the rent roll SF"; `KQsf`: usable × the suite's rent-roll SF ÷ its plan area, `window.__KCP_RSF` from viewerUrl's `sf`) over "Balance …" — the suite less any drawn new suites less the measured area (`KQbal`). **SUBDIVIDE STUDIES** (owner: "ownership wants … a subdivide tool … if we added walls or removed doors and subdivided, what would the new subdivided spaces be … 4060-101 … into 3 suites"; `canSubdivide` — Drew, Alison, admin): the Space card's Subdivide icon makes a STUDY — a custom layout marked `study`, the suite's walls and doors, its kitchen and restroom fixtures and columns (`isFixedFixture` — plumbing and structure are fixed; owner: "keep the restrooms and kitchens since those are fixed"; a study made before that rule is SERVED with the suite's kitchen / restroom fixtures when it carries none — `withStudyFixtures`, and with the suite's columns — `withSuiteColumns`), no other furniture, its own tab — that keeps ITS OWN walls (never the suite's; `walledPlan` skips it, a `walls` save is ignored). Its planner opens with `&study=1` (`__KCP_STUDY`, which also gives the Room and Door tools): Measure → **Draw Suite** clicks each corner of a new suite and closes it into a room marked `sub` ("Suite A", B, C … tinted, walls drawn, labelled in SF), the toolbar reading the unassigned balance. Under it the card's table (`subdivision`, `lib/testfits/subdivide.ts`, pinned by its test): each new suite's usable SF, ≈ RSF, ENTRIES (a door on the suite's outside wall landing on or in it — "No entry" in red) and windows, the unassigned balance and the suite total. **THE STUDY READS ITS SPACES OFF ITS WALLS** (owner: "can i add a wall not just a room? i like to build off existing walls to subdivide"; "show the new spaces areas"; "more than two spaces"): **Wall** (Drew's toolbar and every study) is two clicks snapped to walls and corners (`KQsnapW`); the second click SQUARES UP (owner: "auto straighten walls to 90 angles if im like close") — within ~11° of square to the wall it starts on, or of a 45° multiple, it straightens and runs to the wall it meets, and the preview line shows the straightened wall before the click (`/*KQsquare*/`); Ctrl draws freely and is stored as a two-point room (`wallOnly`, no label — `a1` draws it as one wall); **Remove** (a STUDY only — owner: "delete individual walls ONLY in subdivide … same with doors") takes out the clicked stretch of wall (between the walls it meets; kept as `gone` segments on the floor, read by `a1`) or a door. On the real suite Drew's tools only ADD — selecting a wall, door or room to move or delete it is a study's alone. `KQspaces` (app.js) splits every wall where walls meet (overlapping walls merged, corners within 4 cm one point), finds each enclosed area, joins areas through their doors, folds a doorless scrap under 150 SF into its neighbour, and names each SPACE ("Space 1"…, or a drawn suite's name) — tinted, labelled in SF (red "no entry" when no door reaches the corridor), and handed to the card through `__kcp.spaces()` (`fromSpaces`). **A NEW ROOM IS LABELLED INSIDE ITSELF** (owner, 12/16/26: "new room doesnt need the label outside just the new suites"; `/*KQroomIn*/`): a small orange-edged label — name over SF — at the room's centre; only the spaces (the new suites) take the labels beside the plan. **THE SPACE LABELS SIT BESIDE THE PLAN, NAMED BY SUITE** (owner, 12/15/26: "move this outside of the leased area … make the sfs larger font … Space 1 could be the original suite # and then space 2 could be like xxxxA"; `KQlabels` / `KQspaceName` in app.js): each space's and new room's label is drawn OFF the plan — left or right of the suite by where the space sits, stacked so none overlap, a dashed leader line to a dot in the space — with the SF large (24px) over the name and "fits n · desks · SF/employee"; in a study the sheet widens to hold them (`KQside` in `KQpaper`). The largest space takes the suite's number ("Suite 105"), the rest "Suite 105A", "105B" … (a name typed on the card still wins); the card, the PDF and the table read the same names. **Each space carries its PEOPLE** (owner, 12/15/26: "how many sf/employee for each space … how many people can fit in each one"): the plan label reads "3,637 SF · fits 25" over "20 desks · 182 SF/employee", and the card's table adds Fits (Code) — the space's SF ÷ 150 rounded up, as the suite's own limit (`codeMaxFor`) —, Desks (the work seats placed in it, `KQdesksIn`; red past its limit) and SF / Employee (`sfPerEmployee`); new rooms carry the same. **A STUDY SHOWS WHAT IT CHANGES** (owner: "indicate new walls and doors … in a color so we know what the like level of modifications would be"; `KQdiff` / `KQdiffDraw` in app.js): the server serves a study with the suite's walls AS THEY ARE beside its own (`baseRooms`, `/api/website/testfit`), and the 2D plan draws new walls solid orange, new doors boxed orange, removed walls dashed red and removed doors with a red X; the card totals it ("Changes from the suite · New: 26 ft of new wall · 1 new door · Removed: 3 ft of wall · 1 door", `__kcp.changes()`). **The 3D view marks them too** (`KQdiff3D`: a new wall orange the FULL height — its upper part rides on the wall's own upper group so it drops with the cutaway (`/*KQdiffFull*/`; owner, 12/21/26: "make it cleaner and the full wall"), removed walls a red ghost and floor strip, new / removed doors an orange / red floor patch). **NEW ROOMS SHOW THEIR SF AND EVERY SPACE AND NEW ROOM CAN BE RENAMED** (owner: "allow user to name/modify name of new rooms. new rooms should show sf as well"): a new room is an area a new wall closed off that a door still joins to its space (a face touched by an added wall, not the space's largest) — labelled "New Room n" with its SF in an orange-edged label, and listed indented under its space on the card. The card's pencil renames a space or room through `__kcp.nameAt` (kept on the study as `spaceNames` / `roomNames`, a point inside each, so Save Changes keeps it). **A study COPIES into a new study** (owner, 12/16/26: "copy it into another subdivide study but keeping the existing furniture … just tweak part of it"): on a study the copy button reads Copy Study (Drew / Alison / admin) — `saveAsNew` posts `study: true` with the plan as it stands (its own walls, doors, drawn suites, names, furniture; unsaved edits included) and its spaces, so the new study starts from it and the source is left as saved. **A STUDY CARRIES A FIT-OUT ESTIMATE** (owner, 12/17/26: "show a rough TI cost and payback … is it worth splitting the suite"; Nancy: ~$1/SF paint, ~$6/SF carpet, ~$20,000 a new wall; `lib/testfits/fitoutCost.ts` pure, pinned by its test; `FitoutEstimate.tsx` under the study's table, Drew / Alison / admin only): the study's own measurements — each new wall as a RUN (`newWallRuns` from `KQdiff`, collinear touching pieces one wall, `/*KQruns*/`), walls removed, doors added / removed — × the rates, + paint and carpet on the new suites' usable SF, + a set-up per ADDED suite (HVAC zone, electric, life safety), + contingency. A wall is NOT a flat $20,000: permits / drawings / mobilization once per project ($5,000), then $1,500 a wall + $350/LF — a 40 ft wall alone $20,500, a 10 ft stub $10,000. Defaults: wall removed $500 + $40/LF, new door $3,500, door infilled $1,500, paint $1/SF, carpet $6/SF, added suite $10,000, contingency 10%. Tiles: Est. Cost, Cost / SF (over the suite's rent-roll SF — the TI $/SF), Rent / Yr (the new suites' RSF × the asking rent), Payback (months of that rent). The rates are ONE set for every suite (Rates…, `testfit-fitout/rates`, audit-logged); the asking rent is the suite's (`testfit-fitout-rent/<unit>`), starting from its last tenant's $/SF (the leasing endpoint). Saved through the testfit route (`fitoutRates` / `askingRent`, `canSubdivide`); its GET returns them only to those who make studies. The study PDF carries it as its own page after Proposed Suites. **DEAD SPACE** (owner, 12/16/26: "select 'dead space' as a room type then grey it out since we will intentionally eliminate some space"; `/*KQdead*/`): a room's Use can be **Dead space** (`Qe.dead`) — drawn grey on raw concrete, no Fill or Furnish, and in a study its area is in NO space (`KQspaces` drops faces inside a dead room; `__kcp.dead()` their m²). The card's table and the study PDF list it on its own "Dead space" line, and the suite total still includes it (`fromSpaces(…, deadM2)`). A study is never a prospect's option (not in `withSaved`, capacity or the PDF); anyone with the unit page reads it read-only. **A COMBINATION STUDY JOINS TWO CONTIGUOUS SUITES** (owner, 12/21/26: "a subdivide study for 2 contiguous spaces in the third floor of 4050 as a possible combination of spaces not just a subdivision"; `lib/testfits/combine.ts` pure, pinned by `combine.test.ts`; names in `combineNames.ts`, client-safe; served walls in `servedPlan.ts`): the Space card's **Combine** icon (beside Subdivide, Drew / Alison / admin) lists the suites on the same floor of the same building drawn square to the same grid (`combinePartners` — same `north`), and the server builds the study (`POST …/testfit { layout: "new", study: true, combineWith }` → `newCombinationStudy`). The neighbour is PLACED BY ITS OUTLINE (`findJoin`: the shift laying the most corners on each other with neither suite overlapping — 4050-303 meets 4050-305 on five corners of the stepped demising wall, within ~10 cm), then its coordinates are snapped axis by axis onto the first suite's so the shared wall is one line. The plan's shell is the UNION of the two outlines (`unionOutline`, orthogonal outlines only), each suite's own outline an ordinary room holding its doors and windows, its kitchens / restrooms / columns kept (`withCombinedColumns`), each suite's space pre-named (`spaceNames`). The demising wall is an ordinary study wall — Remove it or add a door. Stored on the suite it was made on with `combines: [partner]`; served with the pair's walls as `baseRooms`; the card, the floor stamp, the fit-out estimate and the study PDF read both suites' SF and "Building 5 · Suites 303 + 305" (`withSuiteStamp`); Today shows the walls only; a long stamp title shrinks to fit (index.html). **ONE STRAIGHT WALL JOINS TOO** (owner, 12/22/26: 4050-117 + 119 "says it doesnt share a wall but it does"): a stepped wall is found by three corners in common, a straight one by its two ends — the longest wall both outlines have, each on its own side, with NO WINDOW on it (`wallJoin`, spliced along it, so an angled corner elsewhere is fine). 117's wall with 119 (and the end of 4080-208's wall with 210) had been drawn as GLASS, which is why it refused: `SOLID_WALLS` (`windows.ts`) takes windows off a demising wall on every plan served, `WALL_REVISIONS` off older studies, `scripts/testfits/relayWindows.ts` off the shipped files. The menu offers ONLY suites that touch on the building's floor map (`combineNames.ts`: 117/119, 303/305, 4080-105/106, 3610-201/203, 3620-301/307 — pinned to `lib/buildings/plans` by `combine.test.ts`); 4080-103/105 and 301/317 touch but are drawn 45° apart, and 3640-300/301 wrap round the building's core (one outline would count it as floor), so none is offered. **A neighbour can be MERGED INTO AN EXISTING study** (owner, 12/21/26: "i did a subdivide study but i want to merge nextdoor in that subdivide study … between the two combined spaces there are a lot more options for subdividing"; `mergeIntoStudy` in `combine.ts`, `studyWithNeighbour` in `servedPlan.ts`, `POST …/testfit { layout: <study>, mergeWith, plan }`): the study as it stands — its walls, doors, drawn suites, removed stretches, names and furniture — stays; the neighbour's walls, kitchens and restrooms are laid beside it on the same join, and it becomes a combination study (`combines`). **ONE study menu on the Space card** (owner: "put the combine in a dropdown with subdivide together"): on a layout, Subdivide Suite 305 / Combine with Suite 303; on a study, Add Suite 303 to this study; on a combination study, **Remove Suite 303 from this study** (owner, 12/21/26: "i want to uncombine the study i just did"; `splitStudy` in `combine.ts`, `POST …/testfit { layout, uncombine: true, plan }`): the union outline goes and this suite's outline is the shell again; the neighbour's walls, doors, kitchens, restrooms and columns go, with anything drawn or placed on its side (walls, removed stretches, furniture, space names); this suite's side — a wall along the demising line included — stays, and `combines` is cleared (`clearCombines`). Undo in the planner cannot reach a merge or an uncombine — both are saved and reloaded on the server. **The planner's tools keep their NAMES at every width inside the portal** (`KQtoolLabels` in index.html): under 860px the bundle hid them, and Remove became a bare ✕ that read as a close button. **REMOVE TAKES ONE STRETCH OF WALL** (owner: "delete individual walls in rooms not just entire rooms"; `/*KQremovePart*/` `KQcut` in app.js): the planner joins a room's edge into one wall even where other walls meet it, so Remove now cuts only the stretch between the walls that meet or cross it at the click, and `a1` breaks a wall at a removed stretch's ends (`/*KQgoneCut*/`). **A study's TODAY is the suite EMPTY — on the card's switch and the PDF's last page** (owner, 12/21/26: "show it empty not with my furniture layout"; "make the Today switch on the card empty too"; `emptyToday` in SpaceCard): its walls, kitchens, restrooms and columns only, never a stock layout's furniture (this replaced "Today wears the nearest stock layout" below). The neighbour's card links it ("Combined with Suite 305 · …", `combinationsWith`), Copy Study keeps the pair, and Space Finder reads "Combination of Suites 303 + 305". **A study downloads as ITS OWN PDF** (owner, 12/15/26: "include the proposed subdivisions but also include the TODAY layout after"; `buildStudyPdf` in `lib/testfits/pdf.ts`, `studyPdf` in SpaceCard, pinned by `studyPdf.test.ts`): the proposed plan (taken from the planner at download, with its title block), a Proposed Suites page — each space and new room with SF, Fits (Code), Desks, SF / Employee, Entries, Windows, the suite total and the changes line — then the suite TODAY (the Today view, taken the same way), each page captioned in the band. It used to filter the layouts PDF by the study key and come out empty. **THE 12/2026 DOOR AUDIT** checked every test-fit's entries against its architect's plan and fixed them (3610-201, 3620-201, 3620-307, 3640-301 — its west corridor leg is building corridor, out of the shell —, 4060-110, 4060-600, 4070-200, 4080-103, 105, 106, 300, 301, 317); pieces in a new door's swing were removed. Still open: 4060-600's elevator lobby and corridor are common space the model leaves open; 4080-103's true corridor entry is a vestibule the shell stops short of; 4080-300's notch-office entry; 3620-201's shell corner over the Work Room.
- **WALLS ARE FIXED, FURNITURE NEVER SITS IN ONE, AND THE PEOPLE COUNT IS LIVE** (owner, 12/11/26: "you made these desk chairs inside the walls"; "dont let users drag walls … i just accidentally moved a whole office"; "the # people shown should change if i delete or add desks … kitchen tables and things dont count but desks do"). In the portal (`__KCP_PLAN`) the planner refuses every architectural edit — `ft` / `zl` return on `arch` with a toast "The walls and doors are fixed — only the furniture moves.", `Qt` never selects a room, wall, door or area (no inspector, no resize handles), dragging a room label pans, and the Room / Door / Area tools are hidden (`#tool-room,#tool-opening,#tool-zone` in index.html); pinned in `testfits.test.ts`. The planner draws a shell wall ~0.22 m and an inside wall ~0.11 m CENTRED on the room outline, so a piece must stay that half-thickness off the line — `testfits.test.ts` "no piece of furniture sits inside a wall" checks every shipped layout against `lib/testfits/footprints.json` (each piece's w × d, from the planner's catalog; add a piece there when a layout uses a new one). Every layout was pushed clear 12/11/26 (desk groups moved together; 208's lunch counter, 2.56 m in a 2.38 m run, lost its base cabinet to the side wall) and its pictures redrawn. **No piece blocks a door** either ("the desk blocking the entrance and the chairs impossibly placed"): the test checks a 3 ft × 3 ft clear swing on both sides of every door inside the suite. **A private office is laid out one way** (12/11/26, every layout): the executive chair's back to the wall OPPOSITE the door, 1.0 m (39") from the wall face to the desk's back edge so the chair pulls out, the desk centred on that wall, the two guest chairs 8 cm off its front. 106's reception desk runs along the copy-room wall (a 36" walkway past it) and its entry armchair and plant went; 106 Roomy lost its lounge (no clear spot — it sat on the office doors); 218's I.T. closet carries a 42U server rack (`tech-rack-42u`, not in the menu) — the 1.8 m storeroom rack could not clear its door. The unit page reads `__kcp.desks()` every 600 ms (desks, cubicles, office and reception chairs — never meeting, lunch or lounge seats) into the header and the tab, and past `codeMaxPeople` (RSF ÷ 150) shows "At the limit" and disables Save.
- **NEUTRAL ART, A FEW PLANTS, A CLEAN SOFA AND BIGGER DESKS** (owner, 12/11/26: "very neutral larger wall art … to help put on big walls"; "add some plants (not too many!) … less sterile"; the West Elm Harris sofa — "a straight clean sofa look"; "a larger more executive desk … larger desks might feel more proportionate and luxurious"). In `app.js`: four wall pieces (`/*KQart*/`, `art-neutral-36` / `-48` / `-framed-48` / `-pair-36`, 3 × 3 and 4 × 4 ft in bone, greige and stone) replace the triptych and landscape canvas in the menu; `sofa-2` / `sofa-3` are rebuilt as a low track-arm sofa (`KQsofa` — same footprints, warm grey, slim black legs, no pillows); `desk-exec-180` (6 ft walnut waterfall desk, white pedestal) and `-r` / `-l` (with a return) (`KQexec`); `ws-sitstand-160-dual` and `-180-dual` (6 ft) workstations. Wall-mounted pieces on a cut-away wall are hidden in the portal (`KQseg` in `setItems`, re-run when a wall cuts) — they floated in the air. The shipped layouts carry 2–4 art pieces on the longest clear walls (no doors, windows or tall furniture in front) and corner plants up to ~1 per 1,000 RSF; private offices with room for it have the executive desk (still the office standard: 39" behind, guests 3" off the front); open-area rows of 1.4 m desks were stretched to 6 ft / 1.6 m where the aisles held. New Layout keeps a plant within 0.8 m of a wall (`wallDistance` in `generate.ts`); a loose one in the floor is still cleared. A room named or typed restroom / toilet / bathroom gets a navy **RESTROOMS** sign with the two figures painted on its floor in 3D, like the Interplex logo outside (`/*KQrestroom*/`, portal only) — owner: "more intentional looking and not like an empty room". It is a white rounded panel with a navy border, sized to the room. **The lounge chair and every dining / meeting / guest chair are upholstered and light** (owner: "all the furniture is neutral and light … coordinated and feels expensive … not with cheap office furniture"): `armchair` is a slim oatmeal upholstered chair on dark wood legs (`KQnook`, after West Elm's Book Nook) and the meeting chair (`s5`), the guest chair (`kR`) and the cafe chair (`q2`) all draw `KQbennie` in the portal — a channel-backed curved upholstered chair on light oak legs (after West Elm's Bennie).
- **THE PLANNER WEARS THE PORTAL'S LOOK** (owner, 12/2026: "make the blue consistent with the rest of the portal … better integrated and embedded"): a KCP block at the end of `index.html`'s styles remaps the bundle's tokens to the new look — navy `#0B4A7D` the one accent (selection a lighter `#1f6fb8`), the portal's greys and borders, Hanken Grotesk, 12px cards / 8px controls. It is ALWAYS LIGHT: the loader sets `data-theme="light"` on `<html>`, because a computer in dark mode drew a black top bar and teal buttons inside the white portal card. The canvas labels' font (`SI` / `tu` in app.js) is Hanken too, and app.js loads only once the font is in. Room labels read "1 desk", not "1 desks".
- **FLOORS ARE THE INTERPLEX'S OWN** (owner, 12/2026, Nancy: Shaw Contract Intent Tile 5T208, colour Sierra 08761 — "except tile in kitchens"): in the portal every room is that carpet (`carpet-sierra`, a 24" quarter-turned loop tile, `kind: "intent"` in `nI`) except kitchens / lunch / break / pantry / café (`tile-kitchen`), restrooms (white `tile`) and elevators / stairs (`concrete`) — decided by the room's NAME (`KQfl` in app.js; restrooms and elevators are typed `storage`), the 2D tint by `KQti`. The colour (#6e675f) is matched from Shaw's spec (L* 41, warm taupe-grey) — Shaw's swatch page could not be loaded; adjust the one hex in `Im` if Nancy says it reads off. A room with its own `floor` keeps it.
- **AN EXECUTIVE DESK COMES WITH ITS CHAIR AND COUNTS AS A SEAT** (owner, 12/14/26: "exectutive desks come with the executvie task chair … so its counted as a workstation"). `KQexec` draws the leather executive chair (`UR`) behind the desk (0.78 m from centre, 0.39 on the return desks — `KQexecZ`) and the three `desk-exec-180*` defs carry one `work` seat, like a workstation. The loose `seat-exec-leather` the shipped plans placed there was removed (514, all at exactly that spot), and `dropDeskChairs` in `index.html` drops it from any older plan as it loads (saved layouts included), so nothing counts twice. `__kcp.desks()` is `KQdesks`: every work seat, plus any desk with no chair of its own and no work seat at it (a bare "Desk, 1.4 m"). **A furniture preview that fails is retried** (`/*KQthumb*/`, up to 3 times on a fresh thumbnail renderer, a lost WebGL context resets it) instead of being cached blank for the session.
- **FURNITURE PREVIEWS ARE PRE-RENDERED IMAGES** (owner, 12/14/26: "none of the furniture previews are loading" — his Chrome had WebGL disabled, `GL_RENDERER = Disabled`, so the planner could draw no preview): every catalog piece's preview is `public/site/designer/thumbs/<id>.webp`, and `c3` in app.js serves it for any id in `KQTH` (`/*KQthumbs*/`) instead of rendering in WebGL; a piece not in the list still renders live. The 2D plan needs no WebGL; the 3D view does. When a piece is added to `KQA` or its look changes, re-run `scripts/testfits/render_thumbs.cjs` (uses `__kcp.thumb` / `__kcp.thumbIds`) and refresh the `KQTH` list.
- **ANY PIECE CAN BE FLIPPED, NOT JUST TURNED** (owner, 12/11/26: "the L shaped desk would be nice to flip as well as rotate"): `m: 1` on a layout item mirrors it left-to-right in its own frame. 3D draws it from a SEPARATE pool keyed `<type>|m` whose geometry is `KQmir` (the part mirrored on X, triangle winding reversed so faces stay outward, a `webk` / `webi` screen's UVs flipped so the website still reads); 2D scales the sprite (`w.m&&a.scale(-1,1)`). The selection panel's Flip button (beside the turn arrows) and the **H** key call `flipSel` — one piece toggles `m`; a group is mirrored across its centre (x → 2·cx − x, r → −r, each `m` toggled). The footprint is unchanged, so the wall / door tests read it as before. Pinned in `testfits.test.ts`.
- **ON THE UNIT PAGE THE PLANNER HAS NO TOP BAR — ONE ROW OF CONTROLS** (owner, 12/2026: "put these all on the same row to integrate it better"): The Space embeds it with `&embed=1` (index.html adds `kcp-embed`, which hides `.top`), and the card's own row carries Undo / Redo (icon buttons calling `window.__kcp.undo` / `redo`, enabled off `canUndo` / `canRedo` in the 600ms poll), New Layout, Reset to Original and Full Screen beside the layout summary. The planner's title, Plan menu and help live only in Full Screen.
- **THE CATALOG IS 59 APPROVED PIECES, NOT 990** (owner, 12/2026: "we can tighten it especially since its just for display purposes"). `KQA` in `app.js` (beside `var Ym`) is the list: the catalog shows only those, and the room's **Furnish** button draws only from them (`p3(t,KQR)` — a registry that answers only for approved ids). For the big suites it carries the face-to-face benches of 6 and 8 and two added beside them, `desk-bench-10` / `desk-bench-12` (same `g5` builder with the cable spine). A piece NOT on it still renders in a saved plan (`I0.get` is untouched). Add a piece = one id in `KQA`; a missing id warns in the console.
- **The viewer is the Office Designer artifact** at
  `public/site/designer/` — `app.js` is the artifact's 2.4 MB bundle with a
  few string patches (plan from `window.__KCP_PLAN`; no welcome, no
  localStorage plan, no autosave; `__KCP_VIEW` → read-only, `__KCP_2D` → plan
  view). Do not hand-edit it beyond that. `index.html` loads `?plan=` (ONLY
  `/site/testfits/<unit>/<key>.json` — the guard is in the page and the test)
  and hides the seating / moves / report modes, the scenario picker, save
  status, status bar, Remix and Plan with Claude; `&view=1` (prospects) also
  hides the catalog, Plan menu and banner. Internal edits are a sketch —
  nothing saves (Plan → Export to keep one). Public under `/site`, noindex.
- **A VACANT UNIT PAGE IS ABOUT LEASING IT UP** (owner, 12/2026: "the vacant
  unit page is altered and more geared towards leasing it up … then once its
  leased it can pivot to the occupied unit page"; `leasingMode` in
  `app/units/[unitRef]/page.tsx` — a vacant suite, not an amenity). Title
  "Suite 208 · Vacant"; tiles Sq Ft, Vacant, Test-Fit capacity; NO Days to
  Expiry, Base Year, Lease Term, Last Increase or Future Escalations. Then:
  - **The Space** (`SpaceCard.tsx`, full width; owner: "combine the floorplan
    and test fit … one large interface … rearrange some of the furniture …
    then save it"): "Floor Plan" FIRST and open by default (the unit's
    uploaded floor plan — `FloorplanCard bare`, drawn as large as the window
    allows, ~80% of its height; owner: "make the plan as big as possible"; a
    suite with no test-fits shows only this), then a tab per test-fit layout
    ("Max · 30"; owner, 12/11/26: the layouts are **Max · Balanced · Roomy**, and the card's tabs, people / SF per employee and every control sit on ONE row, the controls as icons named on hover — no card title) with the PLANNER ITSELF embedded and editable (an
    iframe of `viewerUrl`, the same height). Moving furniture lights
    **Save Changes**: the planner's 2D and 3D pictures are taken
    (`window.__kcp.snap()`), its people count read (the layout's count moved
    by `__kcp.desks()` since load) and the layout saved
    (`POST /api/suites/<ref>/testfit` — `lib/testfits/store.ts`,
    `testfit-layouts` / `testfit-images`, audit-logged). From then on the space
    page, the prospect's 3D view (`/api/website/testfit` serves the saved plan
    and pictures, else redirects to the shipped file) and the Layouts PDF show
    it. **Reset to Original** drops it; Discard reloads. The hook is ONE string
    patch in app.js (`window.__kcp={view,clear,desks,rev,json,snap}`, pinned by
    `testfits.test.ts`). Service logins see it read-only.
  - **THE TABS DRAG LIKE BROWSER TABS** (owner, 12/2026: "allow me to drag the different versions like browser tabs to reorder them"; `lib/testfits/tabOrder.ts`, pinned by its test). Anyone who can edit drags a layout or study tab; the order is kept PER SUITE on the server (`testfit-tab-order/<unit>`, `POST …/testfit { order }`, returned by the GET), so everyone sees it. A layout made since takes its usual place after the ordered ones. Floor Plan stays first. The tabs only — the space page and PDF keep their own order.
  - **CUSTOM LAYOUTS — MORE THAN THE STOCK THREE** (owner, 12/2026: "copy
    and make new versions of floor plans … saved at the top with the 3 stock
    layouts … name custom and delete and share"; "one space can have 5
    different options depending on what people inquire about"). **Save as New
    Layout** (CopyPlus, on any layout tab) copies what is on the floor — unsaved
    edits or a New Layout draft included — into a NAMED layout with its own tab
    after Max · Balanced · Roomy; the source is left as it was. A custom layout
    can be **renamed** (re-takes its pictures, so the title block reads the new
    name) and **deleted** (a confirm modal; a stock one only resets). Stored in
    the same `testfit-layouts` / `testfit-images` stores under a random key
    `c-xxxxxxxx` (`CUSTOM_KEY`, `isCustomKey`, `newCustomKey`), marked `custom`
    with `name`, `createdAt` / `createdBy`, `copiedFrom`; at most
    `MAX_CUSTOM_LAYOUTS` (12) a suite. `POST /api/suites/<ref>/testfit
    { layout: "new", name, from, … }` makes one; a custom key counts only when
    its record exists for THAT unit (`kindOf` in the route). `withSaved`
    appends them (`customLayouts`, oldest first), so the card, the PDF and the
    viewer carry them; the Test-Fit tile's capacity reads the STOCK layouts
    only. **Sharing**: the card's link button, on a layout tab, copies the
    space page `?layout=<key>#layouts`, which opens on that layout; the
    Download menu offers that layout's PDF or all of them. **A custom layout is
    PUBLIC ONLY BY ITS LINK** — its name may be a prospect's, so the space page
    and `/api/website/testfit?meta=1` list the stock three to everyone and a
    custom one only when the link names it (the key is unguessable); its plan /
    pictures are served only while the record exists (no shipped fallback).
  - **Leasing** (`LeasingCard.tsx`, `GET /api/suites/<ref>/leasing` →
    `lib/leasing/vacancyLoad.ts`): Listed / Not listed on the website (View,
    Copy Link, Flyer), website inquiries (no leasing contact — Nancy leases all the office space, owner 12/11/26), for this space
    (Website Leads viewers only), the LAST TENANT and their $/SF off the rent
    rolls (`lastTenantOf`), and the budget's leasing call (budget viewers
    only). Beside it the share-drive folder.
  Once the rent roll shows the suite leased, the page is the occupied layout
  again.
- **Public space page** (`/site/space/interplex-<unit>`): `SpaceLayouts`
  under The space — layout tabs, 3D / Plan, **Explore in 3D** (read-only) and
  **Download layouts (PDF)** — the picture opens on the Plan, and every planner opens on 2D (owner, 12/16/26: "open to 2d by default not 3d"; `viewerUrl` adds `v=2d` unless `plan2d: false`, which only Explore in 3D passes), and a save returns the planner to 2D, with the "conceptual, field verify" note; the
  headline links "See layout options". Styles at the end of `site.css`.
- **EVERY SAVED 2D PLAN CARRIES A TITLE BLOCK** (owner, 12/11/26: "building number, suite number, sf … so if someone saves it its got all the info there"; "format professionally with Korman Commercial and Neshaminy Interplex logos"; `public/site/designer/titleblock.js`, `window.__kcpTitleBlock`): a band under the plan — the Korman logo and, on an Interplex suite, the Interplex logo; "Building 8 · Suite 208"; "4,342 SF · 24 Employees · 181 SF/Employee" (no layout name, never RSF); the caveat in small grey caps, said ONCE — "CONCEPTUAL LAYOUT FOR DISCUSSION. DIMENSIONS ARE APPROXIMATE AND SHOULD BE FIELD VERIFIED; FURNITURE IS ILLUSTRATIVE." (two lines where one won't fit). A tall, narrow sheet (4080-300) is widened with white paper to at least square so the block never crowds. ONE drawing, used by SpaceCard when it saves a layout and by `render.cjs` (`--2d` re-renders only the plans), so the space page, the Layouts PDF and a picture saved off either carry it. A layout saved before 12/11/26 gets it the next time it is saved. **A north arrow ("TRUE N") is drawn only where `north` is set on the suite's TEST_FITS entry** (degrees clockwise from plan-up to true north) — measured, never guessed (12/2026, off the owner's north-up Google Maps screenshots): the Interplex buildings run on a grid **5.5° clockwise of true north** (Buildings 1–8; 6, 7 and 8 add 45° wings; Kor Center is its own grid, ~35.5°). Each floor image's bearing (`lib/buildings/plans`): **4050 = 5.5°** (its round stair tower juts out at the SW, the entry recess is on the north side), **4060 = 275.5°** (image up = west; the notch faces east), **4070 = 185.5°** (image up = south; the sawtooth faces north), **4080 = 50.5°** (the V opens NE; wings N and E). A suite's arrow = −(floor bearing) − (the turn that lays the test-fit on its suite polygon), cross-checked against the sheet's key plan (Korman's 4080 sheets are drawn north-up −5.5°; Polek's and the 4060 / 4070 ones are not). Set on all of Buildings 5–8 (19 suites). **Buildings 1, 2 and 4 have none**: near-symmetric squares whose corridor has doors at both ends, so the roof can't tell north from south. One fact settles each — whether the elevator (bottom of the core on the floor images) is at the Northgate Drive (south) end — then the arrow is (−5.5) or (174.5) minus the test-fit's turn.
- **Layouts PDF** (`lib/testfits/pdf.ts`, pdf-lib, built in the browser from
  the same images): one landscape page per layout — the 2D SHEET (plan + title
  block) as large as the page allows, NO 3D (owner, 12/14/26: "the 3d is kind
  of not helpful … focus on a bigger 2d view"), on a slim navy band with the
  white Korman logo left and "Neshaminy Interplex · Trevose, PA | kormancommercial.com"
  right — NOTHING ELSE on the page (owner, 12/14/26: the title, figures and
  summary repeated the title block under the plan; "make the floorplan image
  larger"). The sheet's own title block carries the suite, the figures and
  the one caveat. NO layout name — Max / Balanced / Roomy are our tabs,
  not the prospect's ("remove Roomy from the deliverable"). A sales sheet, not
  an invoice.
- **EXCEPT A SUBDIVIDED SUITE, WHICH SHOWS USABLE SF AND RSF** (owner, 12/16/26: "put back the RSF for the subdivisions about 10%" → "Usable + RSF"): each new suite's RSF is its usable SF plus a 10% load factor (`LOAD_FACTOR` / `rsfFromUsable` in `subdivide.ts`; `KQsfN` in app.js, `/*KQrsf*/`) — the plan label reads "2,200 RSF" over "2,000 SF usable · fits 15 · …", the card's table and the study PDF carry Usable SF and RSF columns, Fits and SF / Employee are on the RSF, and the suite total keeps the rent roll's RSF. A new room inside a space and the Area measure stay plain SF.
- **SF, NEVER RSF, ON ANY TEST-FIT SCREEN OR DOCUMENT** (owner, 12/14/26: "we
  dont use RSF anywhere in the entire portal … focusing on consistency"):
  "2,305 SF", "9 Employees", "256 SF/Employee", "Fits 7–15 Employees" — the
  card header, the Test-Fit tile, the space page, the PDF and the title block
  alike. `rsf` stays as the field name in code only.
- **THE FLOOR STAMP — A BLUEPRINT COME TO LIFE** (owner, 12/14/26): on an
  Interplex suite the planner prints the Interplex logo, "BUILDING 8 · SUITE
  106" and "2,305 SF" on the floor in front of the suite — the 3D floor print
  (`__KCP_BRAND.logo`, now that composite) AND the 2D sheet (`/*KQstamp*/` in
  `md.draw`, the sheet extended to hold it, `md.fit` includes it) — one box
  (`__kcpStampBox`, index.html) so both agree. Built in index.html from the
  link's `t` / `sf` (`viewerUrl` adds them from TEST_FITS). Off while the unit
  page takes its picture (`__kcp.stamp(false)`) — the saved sheet carries the
  title block instead — and that picture is taken after `__kcp.fit()` (a saved
  2D used to come out cropped wherever the 3D camera last looked);
  `__kcpTitleBlock` cuts the snapshot to its white sheet first.
- **WALK THROUGH — STAND IN THE SUITE** (owner, 12/16/26: "like a google maps
  style drop a pin and see the 3d from a humans perspective from a point
  inside"; `/*KQwalk*/` in app.js, the button in index.html). Every planner —
  the unit page, the space page and Explore in 3D, prospects included — has
  **Walk Through** beside the 2D / 3D switch: click a spot on the plan and the
  3D view stands there at eye height (1.6 m, a 62° lens, facing the suite's
  middle). Drag to look around, click the floor to walk there, arrows or
  W/A/S/D to move (Shift faster), the wheel steps forward / back, Esc or
  Exit Walk-Through to leave; switching to 2D ends it. While walking the walls
  are all full height (`_updateWalls` reads "up") and the planner's overlay
  (labels, handles, outlines) is not drawn — it projects plan points and breaks
  with the eye inside the room. **It stops at the walls** (owner: "stop at the
  walls when walking through"; `KQwalkFree` / `KQwalkTo`): every move is taken
  in 10 cm steps against the planner's own walls (`stage.walls`), keeping
  25 cm off a wall's face, sliding along it on an angle, and passing only
  through a doorway (an opening that is not a window, inside its width); a
  half wall and a window stop you; a wall marked "none" is open. Movement is
  also kept inside the suite's bounds. A picture or save leaves it
  (`view("2d")`).
- **A SAVED LAYOUT'S PICTURES ARE RE-SHOT WHEN THE PICTURE PIPELINE CHANGES**
  (owner, 12/16/26: the space page's 4080-105 Max was cropped and Roomy dark —
  "these all need to be checked"; `PICTURES_CURRENT_FROM` / `picturesStale` /
  `pictureStamp` in `lib/testfits/index.ts`). Pictures saved before the 12/14/26
  title-block change came out cropped (the 3D camera's last view), dark, or with
  the old "RSF / people" block. The unit page re-shoots every stale layout in a
  HIDDEN planner for anyone who can edit (`heal` in SpaceCard — the same
  `capture`, furniture exactly as saved; `POST …/testfit { retake: true, images }`
  → `retakePictures`, which keeps the plan and its save and stamps `picturesAt`).
  Until then the space page draws that layout LIVE (the read-only planner,
  2D) and the Layouts PDF draws its sheet live (`liveSheet` in `pdf.ts`). Move
  `PICTURES_CURRENT_FROM` forward whenever `titleblock.js` or the capture
  changes, and every saved layout is re-shot on its next visit.
- **A TALL WINDOW IS ONE PANE, FLOOR TO THE DOOR HEAD** (owner, 12/16/26: "the tall window should be one pane and should be same height as the door from the floor"; `/*KQtallwin*/` in app.js): the planner's "Tall window" (`bigwindow`) is sill .02 / height 2.1 — its frame tops out level with a door frame — with no middle mullion or transom bar. A stored opening's height and sill come from that type table, so every one already placed changed with it. Ribbon windows (`ribbonWindows`) re-lay only `window`s, never a tall one someone placed, and Walk Through cannot pass through one (`!(o.sill>0)`).
- **A SIDELIGHT IS ITS OWN OPENING** (owner, 12/16/26: "make it a sidelight"; `sidelight` in the opening types, `/*KQsidelight*/` in app.js): the Door tool's **Sidelight** — 18" wide (Width down to 12"), floor to the door head, one pane. Placed within about a metre of a door on that wall it SNAPS flush beside it, on the side the cursor is. It is glass, never an entry: a space's doors, the subdivide "no entry" check and the ribbon windows all pass it by. **A study's tall window beside a door is served AS a sidelight** (owner: "yes swap it"; `withSidelights`, `lib/testfits/sidelights.ts`, in the study branch of `/api/website/testfit`): a `bigwindow` on the same wall line within 1 m of a door's edge becomes a Sidelight at its default width, flush beside the door on its side; one not beside a door is left alone. Pinned by `sidelights.test.ts`.
- **SPACE FINDER** (`/leasing/space-finder`, sidebar Directory; Drew, Nancy,
  Harry, Alison — `SPACE_FINDER_PAGE`, its API `/api/leasing/space-finder`;
  owner, 12/16/26: "search by # offices, # employees … when a prospect calls …
  also have all the subdivided spaces … sort existing spaces first then show
  SUBDIVIDE below"). Type private offices, employees, an SF range, a building:
  **Available Now** lists every vacant Interplex office suite on the current
  rent roll (`isSharedSpace` left out) that fits, then **By Subdividing** every
  space of every saved subdivide study that fits, tagged "Subdivision of Suite
  X · <study>" (RSF, usable under it; "No entry yet" in red). Offices and
  meeting rooms are COUNTED OFF THE WALLS (`countRooms` — Drew's saved walls,
  else `SUITE_ROOMS`; a suite with no plan drawn reads "No plan yet" and drops
  out when offices are asked); people = the test-fits' range and the code's
  SF ÷ 150. Closest first (`matchCandidates`, `lib/leasing/spaceFinder.ts`,
  pinned by its test). A study's spaces are SAVED WITH IT (`spaces` on the
  layout record, `StudySpace`, from the planner's `spaces()` — offices via
  `KQroomsIn`); a study saved before this lists once someone who can edit
  opens it on its unit page (the Space card sends its spaces,
  `spacesOnly`). Open goes to the unit page; a study opens on its tab
  (`?layout=<key>#layouts`). Many studies per suite = many options: EVERY new suite of EVERY study is its own row (a 10,000 SF suite studied three ways can offer 15 suites); a suite left identical in two studies (same usable SF within 1%, offices and meeting rooms) lists once, naming both studies — never two equal suites of ONE study (two halves are two suites).
- **A new suite**: its plan from the PDF, 2–3 layouts checked in the planner,
  the JSON + renders in its folder, one `TEST_FITS` entry.
- **THE ROLL-OVER RULE — every vacant Interplex office suite gets test-fits,
  automatically** (owner, 12/2026: "when an occupied office space becomes
  vacant … make rendered like the rest. So as they roll they'll automatically
  have 3d capabilities"; "do monthly not weekly … or upon rent roll import"). A
  MONTHLY scheduled task on the 4th (the rent roll is due by the 1st; a fresh
  cloud session) runs
  the `build-testfit` skill (`.claude/skills/build-testfit/`):
  `scripts/testfits/vacancies.py` reads the public Interplex page's vacancies
  (the current rent roll), finds any not in `TEST_FITS`, downloads its unit
  page's floor plan and builds it if it is a CAD drawing, then PR + merge. A
  SCAN is never traced — it goes in `AWAITING_CLEAN_PLAN` (8 today) and is
  built the month a clean PDF is on its unit page. The portal cannot start a
  Claude session itself on an import (that needs a Claude account token in
  Vercel), so it is the 4th, not the import. Test-fits are kept when a
  suite leases, so one that rolls again needs nothing. Data Health's **Vacant
  offices have test-fits** (`testFitGaps`) shows the gap. The build tools
  live in `scripts/testfits/` (README there), never scratch.

# Shopping-center pages — DESIGNED pages replace the template one by one

**`/centers/<slug>` was one data-driven template for all five centres
(`app/centers/[slug]`); the owner is now designing each centre's page in Claude
Design (interactive site plan, tenant index, order-online logo row) and handing
it off as ONE self-contained HTML file** (owner: "i want to do these for all
the shopping centers with interactive site plans … ideally sync with the rent
roll"). Lafayette Hill (9510) is the first; **Brookwood (2300,
`/centers/brookwood`, `brookwood.ts`)** the second — suite ids are street
numbers, and its `shadow` suites (Regency Furniture, Ashley — next door, not
the centre's) are never on the roll, so sync leaves them as designed and the
page keeps them out of the tenant index (`shadow` / `rects` on `DesignedSuite`).
**Gray's Ferry (4500, `/centers/grays-ferry`, `graysFerry.ts`)** the third —
its in-line storefronts run on a DIAGONAL, so a suite can be a POLYGON (`pts`,
label at `cx`/`cy` rotated `rot`, logo at `lw/lh/lx/ly`); sync carries the
polygon through a turnover. `rollName`s are fragments of the roll's names
("JP Morgan" = Chase, "Wakefern" = the Fresh Grocer, "Victra" = Verizon, "Pennsylvania LCB" = Fine Wine). Clear Channel's
billboard (3000) is on the roll with no SF and is not drawn. **Parkwood (7010,
`/centers/parkwood`, `parkwood.ts`)** the fourth — Wawa (12301) is TWO polygons
(`pts` may be an array: store + fuel canopy) and is `1230A` on the roll
(`units`); the second-floor office suites 201–218 carry an `addr` STRING
("Suite 210 · Second floor"; `addr: true` still means the street line) and a
label size `fs`; `noRow` keeps Petroski's upstairs suite out of the order row.
**Parkwood Commons (1100)** the fifth — the registry's slug is
`parkwood-professional`, so the page is `DESIGNED["parkwood-professional"]`
(`parkwoodCommons.ts`, `parkwood-professional.html`) served at BOTH
`/centers/parkwood-professional` and `/centers/parkwood-commons`; its assets
live under `public/centers/parkwood-commons/`.
`departedRollName` marks a tenant who has LEFT but is still on the roll — the
former Rite Aid (12311, in bankruptcy) reads AVAILABLE while the roll still
names Rite Aid, not "Coming soon"; once the roll changes, the normal rules apply.
Every designed
page uses the website's full-resolution Korman logo
(`Korman_CORPORATE_logo_WHT.png` copied in as `logo-white.png`), never the
handoff's screenshot crop.

- **EVERY DESIGNED PAGE HAS AN AVAILABLE SPACE TABLE AND ON-DEMAND LEASING
  FLYERS** (Parkwood Commons v2 handoff, rolled to all five; owner: "integrate
  these changes into all the properties … tenancy and everything to pull
  directly from the portal"). ONE implementation in `lib/centers/designed/
  shared/` (`available.css` / `.html` / `.js`), injected by `render.ts` at
  `/*@SHARED_CSS@*/`, `<!--@AVAILABLE@-->`, `/*@SHARED_JS@*/` — never copy it
  into a page. The table is built from SUITES where `status: "available"`, i.e.
  the ROLL's vacancies (a vacant suite appears, a leased one leaves), and hides
  itself when there are none; each row and each available suite's popover offer
  "Download leasing flyer" — a two-page landscape PDF built in the browser with
  jsPDF 2.5.1, SERVED FROM US (`public/centers/_shared/`, with the Barlow
  Condensed fonts), never a CDN. Its `PROPERTY` is filled by `flyer.ts`
  (`propertyFor`): the PUBLIC name and flyer copy per centre (`FLYERS`), but
  GLA live, the "neighbors" the leading tenants on the synced roll
  (`leadingTenants`), and the address + leasing contact from the registry.
  Suite marketing (`spaceName`, `spaceUse`, `details`, `floorplan`, `term`,
  `rate`, `availableWhen`, `condition`, `possession`, `rent`) lives on the
  designed suite and survives sync ONLY while the suite stays available
  (`marketingOf`); the portal's per-suite copy on the property page's Public
  website card (`availDesc`: kind / frontage / notes) is laid over it
  (`withAvailDesc`). `liveDesignedSuites(slug)` is the ONE synced read — the
  page and the website both call it. Pinned by `flyer.test.ts`.
- **A FLOOR PLAN BELONGS TO THE SUITE, NOT THE TENANCY** (owner: "even if
  the tenant vacates that floorplan will still apply"). Uploaded per vacancy
  row on the property page's Public website card (`floorplans` on the centre
  override, keyed `normName(unit ref)`), it is NEVER cleared when the suite
  leases — "Floor plans on file · leased suites" lists the kept ones — and
  `syncSuites` carries a design's `floorplan` with the geometry through every
  turnover (it is no longer a marketing field). `withAvailDesc(suites, desc,
  code, floorplans)` lays it on whatever the status; the table and flyer show
  it when the suite is available. The PUT keeps stored floor plans when a
  caller (DBA card, hero banner) does not send them. That card keys copy by the
  roll's unit ref ("1100-30"), which the designed pages used to look up as the
  bare suite ("30") and so never found — both are tried now.
- **THE WEBSITE'S SHOPPING-CENTRE AVAILABILITIES ARE LIVE TOO**
  (`lib/site/liveListings.ts`, `revalidate = 300` on `/site/available-space`
  and `/site/[category]/[slug]`): the five centres' listings are their designed
  pages' available suites, not the vendor CMS copy (which still listed Ferry
  Good Treats' leased 1,228 SF at 1100 and Petroski's 210 at Parkwood). A CMS
  listing of the same SF lends its photos / details. Properties with no
  designed page keep their CMS listings. Pinned by `liveListings.test.ts`.
- **EVERY OTHER PROPERTY'S AVAILABILITIES ARE THE CURRENT RENT ROLL'S TOO**
  (owner, 11/2026: "sync the available-space page with the vacancies from the
  portal … with most current rent roll"; `lib/site/rollListings.ts`, pinned by
  its test). The Interplex lists every vacant suite in the ten buildings (the
  park page's own `spacesFromRoll`, `WEBSITE_HIDDEN_UNITS` respected), The
  Office Works each open office on its plan (`planFromRoll`), and the
  single-tenant retail (`SITE_ROLL_CODE`: 7200, 5600, 8200 → the Four Seasons
  listing, 1500, 7300) any vacant suite on its roll — all off
  `resolveCurrentRentroll`. The vendor CMS copy is listed only for a property
  neither the designed pages nor the roll covers; a CMS listing of the same
  size lends photos / details. No roll reachable → those properties list
  nothing, never stale copy.
- **TIGHTER SPACING** (owner, 11/2026: "tighten up some of the blank spaces"): the title bands, body sections, contact map, category groups, company collage / chapters and footer take scoped `.site-*` classes at the end of site.css (`site-title-band`, `site-h1`, `site-body`, `site-map`, `site-group`, `site-chapter`, `site-collage`, `site-values`, `site-footer`) — change spacing there, not with new Tailwind classes (there is no compiler).
- **THE AVAILABLE SPACE PAGE FILTERS AND SORTS** (owner: "sort and filter by
  various metrics to be more useful to prospective tenants";
  `app/site/available-space/AvailableSpaceExplorer.tsx`): All / Office /
  Retail, property, size band, a text search (suite, building, use, details)
  and sort by property or size — sorting by size is one table across every
  property, each space led by its property. A live count ("13 spaces · 7,663
  SF across 4 properties") and Clear filters; the filters ride in the URL so a
  filtered view can be sent to a prospect. Styled by scoped `.as-*` rules at
  the end of site.css (no Tailwind compiler here).
- **EVERY AVAILABLE SPACE HAS ITS OWN PAGE** (owner, 11/2026: "does giving
  every vacant space its own page help with SEO? … suggest other similar spaces
  … add to compare up to three … a download flyer for each space";
  `lib/site/spaces.ts`, `app/site/space/[slug]`). `/site/space/<slug>` (the
  slug is the listing id, URL-safe — `spaceSlug`) for every live listing:
  search title + description, RealEstateListing + breadcrumb JSON-LD, in the
  sitemap (the route reads the live listings, so a leased space drops out and
  its address redirects to Available Space). The page: the highlighted plan and
  photos, the facts, the contact call-out, **Download flyer**
  (`spaceFlyer.ts`, one landscape page built in the browser with jsPDF —
  WebP / SVG drawn through a canvas; `?flyer=1` downloads it on arrival),
  **Compare**, the inquiry form, and **Similar spaces** (`similarSpaces`: same
  type, nearest in size by ratio, another property nudged ahead). **Compare up
  to three** (`app/site/_property/compare.tsx`): the shortlist is the
  visitor's own (localStorage), a bar pinned to the bottom of every website
  page (in the site layout), `/site/compare?spaces=a,b,c` side by side
  (noindex). The Available Space table's expanded rows link each space's page
  and carry Compare. The Office / Retail choice leads the page as two photo
  tiles (300px).
- **A PROPERTY'S OWN BRAND ON ITS SPACE PAGES AND FLYERS** (owner, 11/2026:
  "more interplex branding … at least put the logo on the downloads so they know
  thats where it is"; `lib/site/propertyBrand.ts`). CO-BRANDING, not a re-skin —
  the page keeps the website's look so compare / inquiry / similar work across
  every property. For a branded property (the Interplex, The Office Works): a
  BRAND CARD beside the space's headline (owner: "in this box … not on its own
  row to make it more compact"; `.sp-brand-card`, stacks under it below 1024px)
  — its logo, its selling points (the property page's own wording — never new
  claims) and the link back to its page — then "Other suites at the
  Interplex" before Similar spaces (which then looks at other properties), and
  the logo above the space on the downloaded flyer (`downloadSpaceFlyer`'s
  `brand`). A new branded property is one entry in `PROPERTY_BRANDS`.
- **THE INQUIRY FORM ON EVERY SPACE, WITH AN AUTO-REPLY AND A LEAD LOG**
  (owner, #8: "the autoreply can be in the formatting weve built for
  emails"; `lib/site/spaceInquiry.ts`, `POST /api/website/space-inquiry`).
  Honeypot + 5/hour. The SPACE is looked up on the server, so it goes to the
  listing's own leasing contact (Nancy office, Harry retail), never an address
  the form sent; the contact gets it in the website-submission look (Reply-To
  the prospect), the prospect an auto-reply in `portalEmail`'s look ("KORMAN |
  COMMERCIAL PROPERTIES") with the space's facts and a button to the page +
  flyer, signed with the contact's company signature. Every inquiry is kept
  (`website-leads`, `leadStore.ts`) with its channel (`leadChannel`:
  utm_source, else the referrer — google / loopnet / direct …) and whether
  both emails went. **Website Leads** (`/website-leads`, sidebar Directory;
  Drew, Nancy, Harry, Alison — `WEBSITE_LEADS_PAGE`, its API
  `/api/website-leads`, NOT under the public `/api/website/`) lists them with
  the most-asked space and top source. Pinned by `spaceInquiry.test.ts`.
- **PARKWOOD'S SECOND FLOOR IS OFFICE SPACE** (owner: "for office space it
  should also show the second floor of 7010 since thats office";
  `isOfficeSuite` in `liveListings.ts`): a designed suite whose floor line
  reads "Second floor" (or whose use is an office suite) is listed with
  `category: "office"` (`SiteListing.category`, read by `withPropertyInfo`
  over the property's), so it falls under the Office tile, Similar spaces and
  compare as office, and out of the retail landing pages. Parkwood shows in
  the Property picker under both types.
- **SEARCH LANDING PAGES** (owner, #6; `lib/site/landings.ts`,
  `app/site/lease/[slug]`): one page per search a prospect types — Office
  Space in Trevose & Bensalem, Small Office Space & Private Offices in Bucks
  County (≤ 2,500 SF, smallest first), Retail Space in Philadelphia, in
  Bensalem, in Lafayette Hill — each with its own written introduction, the
  LIVE spaces that answer it (`landingListings`: type, properties, size), a
  FAQ (FAQPage JSON-LD), links to the others, and a photo band. In the sitemap,
  linked from Available Space's **Popular searches**. A new search is ONE
  entry in `LANDINGS` (`landings.test.ts` checks its properties exist and
  are its type). Copy states only what is true — no distances or traffic
  counts nobody has checked.
- **EVERY LISTING SHOWS THE SITE PLAN, THEN A PHOTO** (owner: "none of the
  site plans are pulling … if there is not site plan available can you also
  show a property photo"; `withPropertyImages` in `liveListings.ts`): after a
  space's own photo or floor plan, the property's site plan (a designed
  centre's page plan, else the CMS site plan) and a photo (the centre's hero,
  else the property's main image). An Interplex suite shows its building's
  photo and the campus map; an Office Works office the floor plan and an
  office photo. A PDF floor plan is never handed to an <img> — that was why
  the centre listings showed nothing.
- **THE LEASING FLYER CARRIES THE SUITE'S FLOOR PLAN** (owner, 12/17/26: "the leasing flyer needs to have the floorplan as well not just the location on the floor"; `spaceFlyer.ts`): a suite with test-fits puts its layout sheet large on the right, the floorplate (where it is) and the building photo side by side under it, and a "Fits · Up to N employees" row (the layouts as SAVED, read from `/api/website/testfit?meta=1`, so it agrees with the space page).
- **THE PLANNER LOADS ON OUR LOGO** (owner, 12/17/26: "just the interplex or korman commercial logo something more custom to us"; `index.html` `.boot`): the Neshaminy Interplex logo for an Interplex suite, else Korman's, breathing — no "Office Test-Fit / Loading the layout…"; the span under it carries only an error.
- **ON THE WEBSITE A LAYOUT IS ITS HEAD COUNT** (owner, 12/17/26: "balanced implies thats the best one? roomy maybe implies its wasteful … possibly just # employees … Fits 9-17 could just say up to 17 since really there is no minimum … dont need [the summary] either lets just keep it simple"): the space page's tabs read "17 Employees", the header "Up to 17 Employees", no furniture summary or SF/Employee line. Max / Balanced / Roomy stay the unit page's internal tab names.
- **THE SPACE PAGE SHOWS EVERY LAYOUT ONE WAY: THE LIVE PLANNER** (owner, 12/17/26: "its inconsistent how its presented … lets pick one and stick with it"; "default to room labels off to not clutter the layout"; `SpaceLayouts.tsx`): the read-only planner, opening on the 2D plan, with 2D / 3D, Walk Through and zoom — never the saved picture with its own 3D / Plan switch (it showed for current layouts and the live planner for stale ones). A prospect's planner (`view=1`) opens with ROOM LABELS OFF (`/*KQnolabels*/` in app.js; the eye turns them on). The title-block sheets stay the Layouts PDF's and the listing thumbnails'.
- **A SPACE PAGE WITH TEST-FITS OPENS ON THE LAYOUT OPTIONS** (owner, 12/17/26: "show the layout options first … the location within the building is less relevant so it can go to the bottom"; `SpaceView.tsx`): Layout options, then The space (facts), then **Where it is** — the floorplate, building photo and campus map (the layout sheets are not repeated there). A space with no test-fits keeps its gallery first.
- **AN INTERPLEX VACANCY LEADS WITH ITS OWN FLOOR PLAN** (owner, 12/17/26: "the vacancies should show the floorplans first"; `layoutSheets` in `lib/site/rollListings.ts`): each test-fit layout's 2D sheet (title block and all, as last saved on the unit page — `/api/website/testfit?unit=&layout=&image=2d`), the middle layout first, never named; then the floorplate, the building photo and the campus map. `isPlan` draws them whole.
- **AN INTERPLEX LISTING LEADS WITH ITS QUICK FLOORPLATE** (owner: "show it
  on the floorplate with the rest of the area just greyed out … since we have
  that from the portal"; `lib/site/floorplate.ts`, `GET
  /api/website/floorplate?unit=`): the suite's floor from the portal's mapped
  floor plans (`lib/buildings/plans`), the floor greyed, the suite in navy with
  its number — an SVG with the floor image embedded, served only for a vacancy
  the listings carry (public/buildings stays behind sign-in). Then the
  building photo and the campus map; the Interplex and The Office Works take
  NO property extras (the CMS site plan was the campus map twice). **EVERY
  space is highlighted on its plan** (owner: "should it not highlight which
  space it is? … for all properties … office works too"): the same route takes
  `?center=<designed slug>&suite=<id>` (the suite's own shape — rect, rects or
  polygon — over the centre's site plan, `suiteShape` / `centerPlateUrl`) and
  `?office=<id>` (the office on `plan-ow.webp`, `officePlateUrl`), each only
  while that space is available; a centre listing leads with it and drops the
  whole site plan (`propertyImages`), keeping the hero photo. The
  single-tenant retail properties have no mapped plan and keep their photos. A plan
  image is shown whole (`object-contain`), never cropped. **Every listing ends
  in the LEASING CONTACT CALL-OUT** (`ContactCallout` in `ListingsTable.tsx`,
  `.as-contact` in site.css; owner: "make that the big call out"): name, phone
  and email with Call / Email buttons, from `withContact` (liveListings.ts —
  the property's leasing contact; Nancy Fox for office, Harry Feldman for
  retail).
- **THE WEBSITE'S CENTRE LINKS GO TO THE DESIGNED PAGES** (owner: "the new
  pages i built arent loading"): `DESIGNED_PAGES` / `propertyPath` in
  `lib/site/paths.ts` map the website's slug (`brookwood-shopping-center`) to
  `/centers/<slug>` — and The Office Works' listing to `/office-works`; the category grid and search link there (plain `<a>` /
  a full load — the page is a route handler, not a Next page) and the old
  `/site/retail/<slug>` 308s to it. A designed page's header logo links back
  to `/site`. A new designed centre gets its row in that map.
- **A designed page is served WHOLE by a static route that beats the template**
  (`app/centers/lafayette-hill/route.ts` → `renderDesignedCenter`,
  `lib/centers/designed/render.ts`): its own fonts, CSS and script, none of
  the portal's. The HTML lives in `lib/centers/designed/<slug>.html` (traced in
  by `outputFileTracingIncludes` "/centers/**"), its images in
  `public/centers/<slug>/assets/` (absolute paths — the page URL has no
  trailing slash). Public by the middleware's `centers` exemption.
- **The design owns geometry and copy; the RENT ROLL owns who and how big**
  (`syncSuites` in `sync.ts`, pure, pinned by `sync.test.ts`). The handoff's
  `SUITES` array is `lafayetteHill.ts`, and each request lays the live roll
  over it: vacant → available at the roll's SF; occupied where the page said
  available, or by someone other than `rollName` → the roll's tenant (DBA via
  the centre's display names / admin DBA) WITHOUT the old copy, links or logo;
  otherwise the curated suite. GLA and the "available" figures are computed
  from the synced suites. Changes are logged (`[centers/<slug>] rent roll: …`).
- **`rollName` is the ROLL's name for the tenant the copy describes, often a
  legal name** (Toyosu = "Liang Jiang", Miles Pet Grooming = "DKMNK") — it is
  what makes a turnover detectable. A suite without one is never treated as
  turned over, only as vacant / occupied. `units` draws several roll suites as
  one storefront (From The Boot = 400 + 404).
- **A NEW TENANT IS DESCRIBED BY HARRY BEFORE THE PUBLIC SEES IT** (owner:
  "when theres a new retail tenant it could prompt harry to enter the DBA,
  logo, and website … that way its all checked by him"). A suite whose roll
  occupant neither the design (`rollName`) nor a saved profile describes reads
  **"Coming soon"** on the page — NEVER the roll's legal name — and is listed
  by `profilesNeeded` → `GET /api/centers/tenant-profiles` → Harry's
  dashboard card **New Tenants on the Website** (`NewTenantsCard.tsx`; admin
  too). "Add details" takes the store name, what it is, website, online
  ordering / booking link, logo (the centre's `upload-direct`, served through
  `centerImageSrc`) and a short description; "Publish to the website" saves it
  (`POST`, Harry / Drew / Alison / admin, stamped) to `center-tenant-profiles/
  <code>` keyed by DESIGNED suite (`profileStore.ts`). A profile applies only
  while its `rollName` is still the occupant, so the next turnover prompts
  again instead of showing the old logo; a matching profile wins over the
  curated copy. Pinned by `sync.test.ts`.
- **THE PROPERTY PAGE CARRIES THE SAME PLAN, INTERNALLY** (owner: "a nice
  internal tool just for us"; `SitePlanCard` under the KPI tiles of
  `/properties/<code>`, data `GET /api/properties/[id]/siteplan` →
  `buildStaffPlan` in `staffPlan.ts`, colouring in `staffPlanMath.ts`). The
  designed page's own shapes over its own image (`plan` on each `DESIGNED`
  entry — image + viewBox) and `liveDesignedSuites`, so it can never disagree
  with the public page about who is where — but coloured by what WE act on:
  **Lease Expiry** (past term / ≤12 mo / 12–24 / 24+ / vacant), **Rent $/SF**
  (up to five steps, RED lowest → GREEN highest, cut at the quantiles of the
  suites' own rents — `rentBands`, drawn at 85% so nothing reads grey; no base
  rent is a deeper red; the legend opens with what the colours MEAN —
  "Colored by lease expiry" etc. — because a yellow suite in the default
  Lease Expiry view was read as a rent; a straight
  min→max ramp let one outlier make every suite the same shade, owner), **Open A/R** (past due is the exception; this month's open
  charges amber). Hover a suite (`SuiteTip` on the shared `PlanTip` — the
  campus map's building hover uses it too — the tenant big and bold, a colour
  rail in the suite's current colour, then the figures as label-over-value
  TILES two to a row (owner: "fill the space … reduce any empty space"; a tile
  alone in its row spans both, `fill`): Expires / Base rent / $/SF / Gross /
  CAM · RET · Other, A/R under a rule; no lease-from line, no term,
  no dot — owner: "bold and big and clear" like the Management Fees hover) for the roll's own occupant name, lease dates, rent, CAM · RET ·
  Other and A/R; click for the unit page. Tiles: occupied %, vacant SF,
  expiring ≤ 12 mo, past due; the legend filters the plan; a Lease
  Expirations · Next 24 Months table sits under it. **The server decides what
  a viewer sees** (`/api/properties` is open to everyone signed in): rent and
  recoveries never reach the service logins (`accessGroup === "service"`), A/R
  only those who can open `/tenant-statements`, read by suite AND name from
  the newest statement (a re-leased suite never shows the last tenant's
  balance). Labels shrink to fit a narrow bay (`labelSize`). **On ALL FIVE
  designed centres** (`STAFF_PLAN_SLUGS`: Parkwood first, then Brookwood,
  Gray's Ferry, Lafayette Hill and Parkwood Commons — owner: "roll it out to
  the other centers"); Brookwood's `shadow` neighbours are drawn uncoloured
  and do not click. A new designed centre joins by adding its slug once its
  `plan` is set. Pinned by `staffPlanMath.test.ts`.
- **EACH PROPERTY PAGE IS THE PROPERTY'S COMMAND CENTER — the SITE PLAN
  with its current metrics comes FIRST, then PERFORMANCE** (owner: "still put
  site plan w current metrics first"; the charts were "too small to clearly
  read" three across, so they are ONE chart at full width picked by tab —
  NOI by Month (default) · Cumulative NOI · Bank Balance; owner: "each property page should be a dashboard … a graph of
  how were doing this year vs budget"; "i like visuals and graphical displays
  of data"). `PerformanceCard` (`app/properties/[id]/`), data
  `GET /api/properties/[id]/performance` → `performanceOf`
  (`lib/properties/performance.ts`, pure, tested) over the property's
  REPROJECTION, so it says what Reprojections and the statement say. Tiles:
  NOI / Revenue / Op Ex YTD and the full-year NOI reprojection against budget
  (+ cash flow after debt where there is debt), favorable green, a miss within
  2% amber, worse red; charts: **Cumulative NOI** (actual, budget path,
  reprojection), **NOI by Month** (actual bars over dashed budget outlines,
  under-budget months in `--series-2`), and **What's Driving the Variance**
  (the eight largest YTD line variances ≥ $500, diverging green / red).
  Gated on the server to `/financials/operating-statements` (403 → the card
  hides). **Bank Balance** sits beside them: the property's bank line over
  every weekly import (`balanceTrend` / `balanceLineFor` in
  `lib/financials/bank-balances/trend.ts` — a fund building reads its fund's
  account; each date is every account's newest figure, and waits until all
  have one), gated to Bank Balances (`/financials/cash-analysis`) on its own,
  so Harry sees the balance without the statements. More panels belong here (debt, A/R, leasing) — add them to this card
  family, not as new full-width cards elsewhere.
- **THE PLAN CARD IS THE PROPERTY PAGE'S ONE MASTER VIEW** (owner, 11/2026:
  "a lot of like duplicated info that we can really clean up into one master
  interactive comprehensive data page"). Where a site / floor plan (or the
  campus) is drawn: its tiles are the page's ONLY KPI row (the hero strip is
  dropped; Year Built rides in as `extraTiles`), its **Rent Roll** table lists
  EVERY suite the roll carries — drawn ones plus `unmapped` ("not on the
  plan") — narrowed by the legend filter, sorted by the view or a clicked
  column, with totals, and a row hovers its suite on the plan; the page's
  separate Rent Roll card is hidden. **The card opens on PLAIN** (leased in a
  quiet slate, vacant highlighted) with the rent roll in the RENT ROLL PAGE'S
  ORDER (`order` on each suite = its place on the roll); Lease Expiry / Rent
  $/SF / Open A/R sort soonest expiry / highest $/SF / most past due.
  A **Download** menu (`sitePlanExport.ts`): the plain drawing, the plan AS
  SHOWN (colours, filter, legend) as a PNG, and the rent roll as shown in
  Excel (shared theme, live totals). **Occupancy is the RENT ROLL'S**: a
  suite's status on the staff plan comes from its roll rows, never the public
  sync — the sync shows a departed tenant still on the roll (Rite Aid at 7010)
  as available, which made the plan read 72.3% against the roll's 87.6%.
  Removed from the page (owner): the hero photo (`CenterHeroBanner`), the
  plain site-plan upload + vacancies-with-marketing-notes card
  (`PublicWebsiteCard` — its stored floor plans and copy stay in the centre
  override, but there is no longer an upload on the property page). The
  SharePoint folder link is a compact row in the Overview header
  (`ShareFolderCard inline`); units keep their card. **A suite's floor plan is
  the one on its UNIT PAGE** (owner: "individual suite floorplans should be
  on the unit pages"): `withUnitFloorplans` (render.ts) gives each AVAILABLE
  designed-centre suite its Unit Info → Floorplan, served by
  `/api/website/floorplan` (which now also admits a vacancy a designed centre
  page lists); a PDF is a "View floor plan (PDF)" link and is left off the
  flyer; the old centre-level uploads are the fallback.
- **The next centre**: its HTML into `lib/centers/designed/<slug>.html` with
  `const SUITES=/*@SUITES@*/[];` and the `{{GLA}}` / `{{AVAIL_SF}}` /
  `{{AVAIL_DETAIL}}` placeholders, its suites into a `<centre>.ts` with
  `rollName`s, a `DESIGNED` entry in `render.ts`, and a three-line
  `app/centers/<slug>/route.ts`. The template still serves every centre not
  yet designed; its admin photo / availability edits do not reach a designed
  page (DBA does).

# Rent roll — one source

**Read the rent roll through `lib/rentroll/current.ts`** (`resolveCurrentRentroll`,
`composeCurrentRoll`, or `rollAsOf` for "the roll as of month X"), never
`getJSON("rentroll", "current")`. That stored pointer is a COPY that is only
rewritten when someone opens the Rent Roll page, so after a re-import or a
parser fix it can carry figures the Rent Roll page no longer shows — 1100's
Ferry Good Treats read $2,000 on the Rent Roll page and $0 on the operating
statement, which called the correctly billed charge "UNEXPECTED $2,000".
Anything checking a specific month (the operating statement's rent check) uses
`rollAsOf`, so a later import cannot move a past month's expectation.
`lib/rentroll/oneSource.test.ts` fails the build if a new file reads the pointer.

**A charge on a VACANT suite is called out in red on the Rent Roll** (owner:
"if there is rent being shown for a vacancy please highlight the cell in
red"): `billedVacant` / `vacantCell` in `app/rentroll/page.tsx` tint any
$/SF, base rent, CAM, other, RE tax or gross cell that is non-zero on a vacant
row, with a `HoverCard` saying a vacant suite should bill nothing. **9000
Butler & Main is a SHOPPING CENTRE** (owner) — in the Rent Roll's `SC_CODES`
and the copies of that list on the dashboard, the rent-roll snapshot, the
monthly review, the status report and Harry's `SC_INDIVIDUAL` scope.

**The status report's Occupancy Summary ends in a TRAILING 6-MONTH
OCCUPANCY line chart** (owner: "just JV III and NI LLC for the office, not each
individual building"): `occupancyTrend` (`lib/rentroll/occupancyTrend.ts`)
reads the monthly `rentroll-history` snapshots, takes each property from the
newest roll at or before the month (the `composeCurrentRoll` carry-forward), and
leaves a month with no roll that early OFF the line rather than back-filling it.
Occupied SF ÷ total SF, ending at the report's month. Pinned by
`occupancyTrend.test.ts`.

**A MONTH'S ROLL IS EVERY PROPERTY AS OF THAT MONTH, not just what was
imported for it** (owner, again: "do not delete properties that she doesnt
import … its frustrating to make me reimport every time"). The stored data was
never lost — the composed current roll carried retail forward — but the Rent
Roll page opens on the NEWEST MONTH and read that month's RAW snapshot
(`/api/rentroll/history/[month]`), so Nancy's office-only file filed under a
new month made the page (and the status report's month mode) show no retail.
That route now returns `rollAsOf` for the month — each property from its newest
roll at or before it — plus `carriedFrom` (code → month), which the page states
in one muted line under the import instructions. **An import refuses (503)
when it cannot read the month already filed** — the old `.catch(() => null)`
read a failed read as "nothing here" and wrote the import over the month alone.

**THE CURRENT ROLL IS THE MOST RECENT IMPORT, NOT THE LATEST REPORT MONTH**
(`importRank` in `lib/rentroll/snapshot.ts`; 10/28/26: the owner imported
October's full roll twice and the portal kept a November-dated office roll
imported EARLIER — 4900-5002, vacant, still billing $775, and every retail
property "not in this month's import"). A roll cannot be newer than the day it
was imported, so its rank is the EARLIER of its report month and its import
month, then the import time; `composeCurrentRoll` picks each property by it
(`importedAt` stamped per property by `mergeSameMonth`, the snapshot's
`uploadedAt` for older data). A backfill of a past month keeps its own month and
never dethrones the current roll. The Rent Roll page opens on
`currentSnapshotMonth` (`/api/rentroll/history`'s `currentMonth`), and an import
that leaves a later-dated month behind SAYS so (`laterMonths`) — delete it on
the Rent Roll page itself (the trash icon beside the month picker, an inline
confirm, `?all=1`; the bare DELETE had been refusing since months began
merging). **Rent Roll Trends (`/rentroll/trends`) was REMOVED** (owner: "nobody
uses it") — page, its export route, the sidebar's Occ. Trends, the search
entry and the Report Center row; the status report's occupancy line is
`occupancyTrend`, which never read it. **Every rent-roll read of history is
FRESH** (`listJSON(…, { fresh: true })`) and the import composes "current" from
the month it just WROTE, not a re-read: the CDN serves a snapshot's old body
for a minute, and composing from it wrote the pre-import roll back over
"current". Pinned by `composeCurrentRoll.test.ts`.

**ONCE A MONTH, HARRY AND NANCY ARE EMAILED WHAT TO FIX IN SKYLINE**
(owner, 12/2026: "just known things for him to fix in skyline … rather than me
comb through each property"; `lib/rentroll/rollReview.ts` pure, pinned by its
test; `rollReviewEmail.ts`, `rollReviewSend.ts`). The FIRST import of a roll
month that carries a group's properties — and only when that month is the
newest (a backfill never sends) — checks the composed current roll and emails
Harry (shopping centres, Korman Homes, land) or Nancy (office, The Office
Works) in the portal look, FROM Drew, Bcc Drew (`ROLL_REVIEW_COPY_TO`,
`ROLL_REVIEW_SC_TO` / `ROLL_REVIEW_OFFICE_TO` override), a band per property,
each suite linking its unit page. Known Skyline fixes only: vacant but billing;
billing with no lease dates; on the roll with no dates or rent; no expiration;
a lease running with no base rent; a lease ended but still billing rent;
expiring this month; a name that is not a tenant (Tesla); a vacant suite that
is part of an occupied storefront (9510-400 / 404). Month-to-month properties
(4900, residential) get only the money checks. One record per month per group
(`rentroll-fix-emails/<YYYY-MM>-<group>`), kept even when nothing is found, so
a later import that month re-checks only properties not yet checked (`codes`
on the record — Korman Homes imported in its own file still reaches Harry,
as its own short email). **The roll's dates are Skyline's "M/D/YYYY"** — read
by `monthOf` (12/17/26: read as ISO text, every live lease read "ended" and
Nancy and Harry were emailed 182 that had not expired; pinned by
`rollReview.test.ts`). **A list flagging over 40% of the suites checked (and
15+) is HELD** (`rollReviewLooksWrong`): it goes to Drew alone, marked HELD,
and the month is not recorded as sent. **A FIX LIST CAN BE PREVIEWED, THEN SENT, BY HAND** (owner, 12/17/26: "send it to me first so i can review"): the Rent Roll meta line's **Skyline fix lists** (Drew / admin, `FixListModal`, `/api/rentroll/fix-list`) shows each person's count off the CURRENT roll, ****each list opens in the window, item by item (no email)**, and **Send to Harry / Nancy** (an inline confirm) sends that list and records the month — over a record already there. Korman Homes is Harry's (owner: "include the
homes"): a vacant home billing rent is flagged, by the month, no $/SF. No
budget cross-check.

**AN IMPORT POPS UP WHAT IT CHANGED** (owner, 12/2026: "do the same for the
rent roll import", after the Rent Schedule's; `lib/rentroll/importDiff.ts`,
pinned by its test; `RentRollChangesModal`). Each property IN THE FILE
against the roll that was current for it just before (the snapshots as they
stood, the month's earlier body included — so a re-run and next month's roll
both compare with what the page showed), suite by suite: new tenant, vacated,
a tenant swap, a tenant who only moved suites (said so), base rent / CAM / RE
tax / other, SF, Lease To (later = "Renewed") and Lease From; `sameTenant`
name drift is no change; under $1/mo ignored. The route returns it
(`rollChanges`) and keeps the latest (`rentroll-import-changes/latest`,
`GET /api/rentroll?lastChanges=1`); the page opens it after the reload and
from "What changed in the last import" on the meta line. The older "Changes vs
last roll" panel (new / vacated vs the PRIOR MONTH, with its Log commissions /
Close out links) stays.

**An import MERGES into its month, never overwrites it** (`mergeSameMonth` in
`current.ts`, used by `/api/rentroll` and `/api/rentroll/history`). Snapshots
are keyed by report month, and writing an office-only file straight over a
month that already held the full roll erased every retail and residential
property for that month — and, with no older snapshot to carry them forward,
from the current roll too (it happened: Nancy imported the updated office
roll). The import's properties replace theirs; everything else in the month is
kept. Pinned by `composeCurrentRoll.test.ts`.

**A MOVE-OUT IS WHAT THE RENT ROLL SAYS, NEVER A LEASE DATE**
(`confirmedMoveouts` in `lib/leasing/confirmedMoveouts.ts`, behind
`recentlyVacatedTenants`). A tenant is a close-out only when they were on an
earlier roll of their property and are ABSENT from the newest roll covering it.
An expired lease is a chance to renew, and the renewal reaches the portal only
with the next import — so a tenant still on that roll (renewed, or holding over
while it is keyed) is NEVER a move-out, and one with no roll since expiration
waits for it. Owner: "we cant move tenants out who renew" — Regional Cardiology
(6), Search Engines Marketer (4), Reliant Care (8), Land Medical (4) and Julia
Meehan-Haley Eicher (1) sat in Pending Close-Outs on expired lease dates and had
all renewed. The watcher acts only on `kind: "vacated"` candidates and PRUNES
queued waiting/ready entries that no longer qualify (approved ones stay); the
dashboard's GET hides them at once. Name drift ("Consultant"/"Consultants") is
the same tenant (`sameTenant`), a tenant who moved suites has not moved out, and
a property missing from a partial import is not evidence anyone left. Pinned by
`confirmedMoveouts.test.ts`. **The Monthly Review's "Vacating & Expiring" uses
the same rule** (`lib/reports/monthly.ts`): its VACATED rows ARE
`confirmedMoveouts`, its new leases skip a tenant already in the property last
month, and a lease past its date while still on the roll reads **PAST TERM**
(renewal not yet keyed / holdover) with no close-out link — it used to say
EXPIRED · Close out →. **Every other move-out reader follows it too**: the
interim page's candidates ARE `moveoutCandidates` (a lease past its date while
on the roll reads "still on the rent roll", never a move-out), **finalize
refuses anyone not confirmed gone** (409, fails closed), Drew's dashboard
"recently vacated" reads `/api/rentroll/vacated`, and the rent-roll import's
Vacated / New panel, Past Tenants and the Management Fees vacated/commenced
notes judge within the PROPERTY by `sameTenant` and skip a property a partial
import didn't carry. **A CLOSE-OUT IS: REVIEW → SEND TO NANCY → SHE APPROVES → TANYA POSTS THE CHARGES** (owner: "i dont draft the letter. i just sent it to nancy to approve and then tanya processes the charges once approved"). The Final Bill's header is **Download PDF** (to review) and **Send to Nancy for approval** (Harry for retail; it REPLACED "Draft letter") — a confirm modal naming who gets it, then `POST /api/cam-recon/moveout/request-approval`, the SAME `sendApproval` email the daily watcher sends (Final Bill PDF attached), gated ONLY on a confirmed move-out — GL months still to post are a WARNING, not a block (owner: the button "isnt showing for gilson"; the card, the confirm and the email say "posted through <month>"), while Approve & finalize stays disabled until the GL is posted through the move-out month; **"confirmed gone" for ONE tenant looks back TWO YEARS** (`isConfirmedGone` in `lib/leasing/recentlyVacated.ts`, `CLOSEOUT_LOOKBACK_DAYS` — the same rule, by unit AND name) for the page, the send and finalize; the candidate list keeps its ~60 days, so a tenant who left the roll months ago (Gilson 3640-105, gone in July, opened in November) read "Still on the rent roll" and had no Send button; **An emailed link survives sign-in** (`lib/loginNext.ts`, pinned by `loginNext.test.ts`): EVERY link in a portal email carries `from=email` (`fromEmail` in `lib/email/portalEmail.ts`; owner, 12/2026: Greg's "Review and send notices" opened his dashboard), so it lands on its page even on the day's first sign-in, which otherwise goes to the dashboard; the middleware hands `/login` the path WITH its query string, and a record link (one carrying `?`) is honoured even on the day's first sign-in — Nancy's approval link used to drop `?property=…&unitRef=…` at login and land on an empty close-out page (or on the dashboard). `safeNext` keeps `next` on this site. The approver opening her link sees Approve & finalize, not Send to Nancy (`viewerIsApprover`); the queue entry records `notifiedAt` / `notifiedBy`, so the watcher never sends a second, and the card reads "Sent to Nancy <when> by <who>" with Re-send. **Approve & finalize** (Nancy, on the page or the dashboard) emails the CHARGES to **Tanya** (`trovkin@`, `MOVEOUT_CHARGES_TO` overrides; `lib/cam/moveout/recipients.ts`) — each move-out adjustment with its code, amount and effective date, the Skyline CSV and the PDF — cc the approver, stamped `chargesSentTo` / `chargesSentAt`. No personal cc on any of them — the `andrewjwinig@gmail.com` cc was removed (owner). **A close-out reads the departed tenant's OWN row**
(`departingUnit` in `lib/cam/moveout/compute.ts` — the last roll that showed
them) and their own deposit (`pickDeposit`: suite + name first), never the
suite's next tenant. A "Tenants Vacating" entry matches by NAME, so it can't
pass its chip to a suite's next tenant.

**A MOVE-OUT CLOSE-OUT IS THE TENANT'S FINAL BILL, SO IT CARRIES THEIR OPEN
BALANCE** (owner: "this is their final list of charges … indicate somewhere it
includes the 2 unpaid months that have already been billed … but this should
still include that amount"; SEOM 3640-300, 10/2026). `openAr.ts` reads the
departing tenant's newest monthly statement (by suite AND name — a re-leased
suite's newest is the next tenant's) and `moveoutSettlement` (`deposit.ts`)
nets the deposit against the true-up PLUS that open balance (`totalDue`) — it
used to net the true-up alone, so a tenant $31K behind read as owed a refund.
**Escrow is credited AS BILLED, never as paid**: unpaid escrow is still in the
open balance, so crediting only what was paid would bill those months twice.
The settlement says so in words (`escrowNote` — "Includes $800.00 of estimated
charges billed Aug – Sep 2026 and not yet paid…"). A posted move-out
adjustment line is left out of the open balance (it IS the true-up). The move-out
is ONE PDF (owner: "one download PDF for all of it comprehensively"), in the
SETTLEMENT'S OWN ORDER (owner: "keep the detail in the same order as its listed
on the final settlement"): the **Final Settlement** (lines numbered 1–3, ending
in the CAM rec's own amber/green NET BALANCE DUE callout), then 1 the
reconciliation, 2 **Unpaid Charges** (`drawUnpaidDetail`, every charge), 3
**Security Deposit** (`drawDepositDetail` — amount, check #, date, status, and
the CHECK IMAGE when a JPEG/PNG is on file, read from the private blob store
server-side by `depositDetailOf` and through `/api/blob` on the page; a PDF scan
is named, not drawn). The card has no big number of its own — it ends in the
CAM rec's `FinalBalanceRow`, and its rows use the rec's 13px BalanceRow type and
"-$3,144" signs; the page's single Download PDF
sits on the Final Bill card and the emailed final statement is the same. The
settlement page is (`settlementPdf.ts`, shared with the
interim page's download): the true-up, the open charges by category, total
due, less the deposit, the boxed balance; the approval and "finalized" emails
print the same block (`settlementText.ts`), the interim page's close-out card
adds the open balance and total due, and the letter folds it in. The
on-screen statement itself ends in a **Final Bill** block under Total Interim
Balance (reconciliation, unpaid charges by type with the escrow note, total
due, less the deposit, final balance) — the reconciliation above keeps escrow
AS BILLED, which is why it still reads e.g. $3,600; with no monthly statement
on file it says so instead. **A moved-out tenant is on Skyline's Statement
report as `<suite>-FO` (former occupant)** — SEOM printed `3640-300-FO` — and
the import KEEPS that suffix (stripping it would merge a former and a current
tenant of one suite); `pickOpenAr` reads past `-CU` / `-FO`. Skyline can also file a former occupant under a LETTERED suite (Gilson's final statement is `3640-105A-FO` for 3640-105); `pickTenantStatement` takes `<suite><letter>` only on a NAME match. A full run leaves
former tenants off, so run theirs on its own. With no statement under the
roll's name it falls back to the suite's (never the current occupant's) and
says so (`nameMatched: false`). **Importing the tenant's FINAL statement is a
standing close-out step, done ON the close-out page** (owner: "add the option
right in the close out page … a regular task for a close out"): the Final
Bill opens with "Step: final statement from Skyline" and an Import / Re-import
button (`POST /api/cam-recon/moveout/statement`), which takes ONLY that
tenant's statement from the file (`pickTenantStatement` — any file, even a
whole property's, moves no one else) and files it in its newest charge month
or the month already holding the tenant, whichever is later. The approval
email asks for it before approving. **The move-out page is ONE Final Bill
card at the top, answer first** (owner: "i dont even know what the number is
theres too much going on"): the balance due / refund in large type, then three
lines — reconciliation (the statement below is its working), unpaid charges
(hover for the breakdown; the Import / Re-import final statement button sits on
that line), security deposit — and the bottom line. It REPLACED the "Move-out
close-out package" card and the Final Bill block inside the statement, which
showed the same figures twice. The statement's own total now reads
"Reconciliation Balance". **Header hierarchy** (owner: "final bill is the header …
cam would be a subsection"): the page is "Move-Out Close-Out"; **Final Bill**
(22px) is THE header, the tenant name + suite its subline; the reconciliation
card is a SUBSECTION — "CAM / RET Reconciliation" at 17px in brand colour, no
subline (owner deleted it) and no repeated tenant name. **Unpaid charges are ITEMIZED** (`openAr.charges`, Skyline's printed
order, `escrow` marks the billed-and-unpaid estimates with †): "Show the n
charges" on the card, and the PDF's settlement page lists every charge (date /
description / amount, continuing onto further pages) under the summary.
**Its controls are the program's own, never page-made** (owner: "everything
like that needs to match the master styling of the program"): the move-out
picker is the brand `select` IN THE HEADER beside the title, sized to its
contents with no label (as Balance Sheet / Flags to Investigate place theirs),
the account-code switch is Reprojections' `SegToggle` ("GL · Hide / Show"), not
a checkbox, and there is no "← Year-end Reconciliation" link — a close-out is
not part of the year-end recon. **One way to pick a tenant**: the move-out candidate
list; Building / Year / Tenant / As of (and manual entry) open only behind
"Other tenant / as of…" (or with no candidates, a manual worksheet, or an
error). **A deposit with no amount keyed applies nothing** and says so
(`depositSettlement` / the card) — the Deposits form read "25,496" as $0
(`Number` on a comma), which saved SEOM's deposit at $0; it now parses
`amountNum`. **The deposit is keyed ON the Final Bill when missing or wrong**
(owner: "rather than forcing me to go into deposits page"): Add deposit /
Enter amount / Edit opens amount, check # and check date (`Calendar`) in place, saved through the
Deposits API — an existing record is PUT back WHOLE with the new figures (the
PUT replaces every field), a missing one is POSTed under the suite and tenant.
The move-out statement's expense tables
HIDE the Acct column by default (owner: "clean this up and simplify it") — an
"Account codes" checkbox in the statement header shows them, remembered per
browser (`kcp.interim.showAcct`). Pinned by
`openAr.test.ts`.

# Tenant monthly statements (open A/R) — sources of truth

The tenant portal's Statements tab carries TWO statements: the annual CAM/RET
reconciliation (unchanged) and the **monthly statement of account** — every open
charge Skyline is carrying for that tenant, aged, categorized, and paired with
how-to-pay instructions. Sources of truth:

- **The Skyline "Statement" report — Skyline names it the LASER STATEMENT, and every instruction in the app calls it that (owner) — is the only input.** Parser:
  `lib/statements/parseSkylineStatements.ts`. Never hand-key a tenant's open
  balance anywhere.
- **A statement has THREE parts and the amount due is the sum of two of them:**
  the lines above `PREVIOUS MONTH ENDING BALANCE` (already outstanding), then
  `CURRENT CHARGES` … `TOTAL CURRENT` (newly billed this month). **Total Amount
  Due = PREVIOUS MONTH ENDING BALANCE + TOTAL CURRENT.** Reading the first
  subtotal as the amount due understates every tenant with current charges —
  that shipped once and put $1,164.90 in front of a tenant who owed $14,510.98.
  `reportedBalance` is the grand total; `priorBalance`/`currentTotal` are the
  halves; each charge carries its `section`. Each half reconciles to its OWN
  printed subtotal, and `tiesOut` requires both halves and the grand total.
  Two Crystal Reports quirks it also handles (don't "fix" them out): a tenant
  continued across a page break, and a detail group re-rendered 2–4× (deduped
  per section, only when the dedupe reconciles).
- **The Statement report is an OPEN-ITEMS report, and its sections are relative
  to WHEN it was run — not to the statement date.** Run after the 1st, that
  month's charges are already outstanding: they print above `PREVIOUS MONTH
  ENDING BALANCE` and `TOTAL CURRENT` is legitimately 0 for every tenant. A
  tenant who has paid simply has fewer open lines and a smaller balance. None of
  that indicates a bad export — do NOT add a check that refuses a file for
  having empty current-charge sections. That was tried and it blocked every
  real import: the evidence against it is that 53 of 67 tenants in the sample
  export carry September charges (194 rows) in the prior section. It also means
  the portal reflects the last import, so re-import to pick up payments.
- **THE LASER STATEMENT IMPORTS AS PDF TOO** (owner: "read PDFs so i dont
  need to rerun them as excel files"): the PDFs Tanya saves in
  `Billings and Statements\<year> Billing and Statements\<NN Month>\Laser
  Statements` (a building group per file, plus one-tenant re-runs).
  `parseStatementFile` tells PDF from Excel by content; `parseLaserPdf.ts`
  (pure, `laserRowsFromPages`) lays each printed line by POSITION (`pdfPages` in
  `pdfText.ts`) into the Excel export's column slots and runs the SAME
  `statementsFromRows`, plus a check against the Total Amount Due each
  statement printed. A continued page ("See the next page") carries on under the
  same unit. Crystal stamps no creation date, so "data through" is the import.
  **A one-tenant file is a RE-RUN and clears no one** (`wholeExportProperties`:
  only a property with 2+ tenants in the upload reads its absent tenants as paid
  in full). Pinned by `parseLaserPdf.test.ts` (synthetic pages — the real PDFs
  carry tenant contacts). NEXT: read the folder itself once the SharePoint app
  registration exists.
- **AN IMPORT CHECKS FOR ERRORS AND DUPLICATES, THEN SAYS WHAT CHANGED**
  (owner, 12/2026: "do the same for the laser statement import … this is just
  to help catch potential errors and duplicates"; `lib/statements/importDiff.ts`,
  pinned by its test; `LaserStatementChangesModal`). Every tenant in the file
  is checked, and the checks LEAD: a possible DUPLICATE (the same kind of charge
  for the same amount twice in one month, or a suite printed twice in the
  file), DOESN'T TIE, NOT ON THE RENT ROLL (billed this month on a suite the
  roll — `rollAsOf` the period — shows vacant or someone else's; never a `-FO`)
  and OVER THE RENT ROLL (this month's rent / CAM / RET / INS / U&O, year-end
  adjustments aside, $100+ and 10% over the suite's monthly charges — only
  over, since paid charges drop off an open-items report). Then each tenant
  against their statement on file before (this month's earlier import, else
  the latest month before): balance before → now, the lines that came on and
  went, and tenants of a whole-export property who dropped off (paid in full).
  The route computes it from the store as it stood BEFORE the merge (best-effort
  — never fails an import), folds the files of one import together
  (`sameImport`: same person and month within 15 minutes) and keeps it
  (`laser-statement-import-changes/latest`, `GET /api/tenant-statements?lastChanges=1`).
  The import report carries a line ("n tenants to check" / "No duplicates or
  errors found") whose button opens it (`ImportUnlock.onClick`); Receivables'
  meta line reopens it. A check, never a block — the month still publishes on
  its tie-out.
- **Unit refs are stored in the app's canonical form** — Skyline's `-CU` charge
  suffix stripped (`2300-1817-CU` → `2300-1817`), matching the rent roll, the
  recon rosters and the portal token. `skylineUnitRef` keeps the raw value. If a
  portal lookup ever misses, check this first.
- **Storage**: one record per statement period (`lib/statements/store.ts`,
  prefix `tenant-statements`, keyed `YYYY-MM`). Uploading a second export into
  the same month (SC and BP run separately) MERGES by unit ref — it never
  replaces the month. A period is hidden from tenants until **published**;
  re-importing a published month keeps it published.
- **The tie-out is the publish gate** (`shouldAutoPublish` in `store.ts`): a
  month where EVERY tenant reconciles publishes itself on import; a single
  untied tenant holds the WHOLE month back, judged on the merged month so a
  later clean export can't publish over an earlier one's bad tenant. It never
  un-publishes — a tenant that stops reconciling is flagged "under review" on
  their own statement rather than retracting everyone else's. It is ALWAYS on —
  the per-browser "Publish automatically when all tie out" checkbox was removed
  (owner: "i dont think id ever uncheck that"). Because tying out is the
  norm, the roster has NO "ties out" column — only the exception is flagged, as a
  REVIEW pill on the tenant's own row plus a banner that filters to them.
- **Every derived number comes from `lib/statements/summary.ts`** (`summarize`,
  `agingOf`, `statementCharges`) — the portal, the PDF and the admin roster all
  call it, so they cannot disagree. Aging is by CALENDAR MONTH against the
  statement period (this month = Current, last month = 1–30, …), which is how a
  rent ledger actually ages.
- **Order mirrors the laser statement — do NOT re-sort it.** Tenants stay in the
  sequence Skyline printed (which is NOT alphabetical: `1100-34` precedes
  `1100-12330`), and charges stay in printed order (oldest first, the aggregate
  "Open Credits" row last). The store merge preserves that sequence, updating a
  re-imported tenant in place and appending a second export's new tenants after
  the first's. The admin roster defaults to "Statement order" so it reads down
  alongside the paper statements; "Largest balance first" is an opt-in sort.
  Statement order is already property-grouped, so the roster draws a subtotal
  band per property (open A/R, past due, tenant count) plus a clickable
  "Open A/R by property" strip that filters. A tenant's expanded charge list has
  sortable columns (date / description / type / amount) that always default —
  and return on a third click — to the printed order.
- **Payment instructions** (`lib/statements/payment.ts`) are editable data, not
  copy in a component: built-in defaults < the global override < a per-property
  override, edited on the Monthly Statements page. Do NOT hard-code remit-to or
  AR contact details into the portal or the PDF. Bank/routing numbers stay OUT
  of the portal — the ACH note points tenants at AR instead.
- **The PDF** (`lib/statements/monthlyStatementPdf.ts`) deliberately mirrors
  `lib/cam/retail/statementPdf.ts` — same letterhead, tinted section bars, zebra
  rows, boxed balance. If one drifts, reconcile them rather than adding a style.
- **The portal's Statements tab is ONE chronological index, not a toggle.**
  Everything on the account in one timeline, newest first, grouped by year: each
  month's statement of account, with that year's CAM/RET reconciliation sitting
  alongside its December as the document that closes the year. Selecting a row
  opens it below the index. A segmented control between "account balance" and
  "reconciliation" split one timeline into two views of the same account — don't
  reintroduce it.
- **Say "open charges only, as of <date>" wherever a balance appears.** The
  report lists unpaid items, so a tenant who has paid sees their rent drop off;
  without the caveat they read that as "you forgot to bill me". The as-of date
  is the import THIS tenant's figures came from (`statement.importedAt`), not the
  period — a later upload covering other buildings doesn't make their numbers
  newer.
- **The portal does NOT require a year-end reconciliation.** A tenant can have a
  monthly statement and never appear in a recon (5 of the 10 properties in the
  sample export have no recon fixture), so the shell's identity comes from
  `/api/portal/[token]` — unit ref, suite, and a name from the rent roll falling
  back to their latest statement — and the reconciliation is just one more
  document when it exists. Don't reintroduce a hard dependency on it. NOTE: the
  project's tsconfig is non-strict, so a null `data` (the recon) will NOT be
  caught for you — guard it.
- **Portal links are managed from Monthly Statements as well as the recon page.**
  Shared control `app/cam-recon/TenantShareLink.tsx` (mint / copy / email / PIN /
  revoke) — reuse it, don't build a second share flow. Its API authorizes on
  EITHER `/cam-recon` or `/tenant-statements` (the controller has the latter
  only). Roster status comes from the bulk endpoint
  `/api/tenant-statements/links?period=` so 67 rows don't fire 67 requests; the
  link's (year, kind) resolve as existing link → newest recon year → the
  statement's year, so a never-reconciled tenant still gets a working portal.
- **Payment declarations are a remittance advice, NOT a payment.** Nothing in
  `lib/statements/remittance.ts` moves money or marks a charge paid; it records
  which open charges a tenant says their cheque covers, so a partial payment
  isn't applied by guesswork. The tenant selects charges (everything ticked by
  default — paying in full is what we want), and on confirming gets a 6-character
  reference for the cheque memo; AR is emailed the application immediately and it
  shows on the roster. **The amount is always recomputed server-side from the
  stored statement** (`resolveSelection`) — a client-supplied total is ignored,
  because that figure is what a payment gets applied against. The reference
  alphabet excludes I/L/O/U so a handwritten memo line can't be misread.
- **The reverse flow — a payment we hold and can't apply.** Staff record the
  amount on the roster ("Record a payment") and the tenant is emailed a link to
  allocate it against their own open charges. Same selection UI, but the target
  is the amount RECEIVED rather than the whole balance, and it starts with
  nothing ticked so they build up to it. An exact match isn't required — a
  cheque often part-pays a charge — so the gap is recorded and shown to staff as
  "$X of the $Y received is still unapplied" rather than being reconciled away.
  Answering closes the request (`AllocationRequest` → `Remittance.requestId` +
  `receivedAmount`). The request is saved even when the email can't go, so a
  cheque is never lost because sending failed.
- **THE OPEN CREDIT TRACKER AND THE A/R AGING SCHEDULE LEAD THE PAGE**
  (`lib/statements/openCredits.ts`, pure, pinned by `openCredits.test.ts`;
  `OpenCreditsCard.tsx`, `AgingScheduleCard.tsx`; owner: "call out the open
  credits at the top … an open credit tracker", replacing the team's
  Open_Credits spreadsheet). The tracker lists every tenant with a credit on
  the month's laser statement, banded JV III / NI LLC / Shopping Centers /
  Korman Homes / Other / Former tenants (`-FO`), with open charges, net (in
  parens = we hold money for them), **Since** (the unbroken run of imported
  months carrying a credit; amber at 3+) and a **Follow-up** note per UNIT
  (`creditNoteStore.ts`, carried month to month). **The laser statement
  carries only the aggregate "Open Credits" total** (plus any dated negative
  line) — the CAM / RET / INS / OTHER split and the cause are in Skyline's
  tenant ledger, and the row says so. **APPLY** (owner: "click to apply them
  … widdle them down"): pick open charges (oldest first by default, the last
  in part, capped at the credit — `planCreditApplication`, recomputed on the
  server from the stored statement, never the client's figures) and record it
  (`creditApplicationStore.ts`, per period + unit, `POST/DELETE
  /api/tenant-statements/credit-apply`). **It does NOT post to Skyline** — the
  record is the list of entries to key there, and the next import shows the
  credit gone. The aging schedule ages open CHARGES by month, one stacked bar
  for the portfolio and one per property row, with credits in their OWN column
  (never netted into Current — the credit row is undated); a row filters the
  roster. It replaced the "Open A/R by property" tile grid and the small aging
  StatPill card, which said the same thing twice.
- Admin page `/tenant-statements`; portal view `app/portal/[token]/MonthlyStatements.tsx`;
  tenant APIs `/api/portal/[token]/monthly[/pdf]` (published periods only, scoped
  to the token's one unit).

# Receivables — Monthly Statements + Receipt Reconciliation, ONE page

Owner, 11/2026: "i dont really think i do anything with the monthly statements
page itself aside from store the data and feed into the other pages". So
`/tenant-statements` IS Receivables (the old Receipt Reconciliation page,
renamed): both imports in its header (Import Laser Statement —
`useLaserStatementImport`, shared — and Import Credit Balance Report), the
tenant picker, work a payment, the queue, and per tenant the last contact,
**All n emails** (`CorrespondencePanel`) and **Send balance reminder…**. The
old Monthly Statements roster (aging, portal links / publishing, payment
instructions) is **Statements & Tenant Portal** at `/tenant-statements/
statements`, off the sidebar, under Receivables' Open menu — the portal is not
announced to tenants yet. `/tenant-statements/receipts` redirects with its
query. Open Credits stays its own page. Access is unchanged (same
`/tenant-statements` grant). **A tenant's ACCOUNT is on their unit page**
(`app/units/[unitRef]/AccountCard.tsx`; owner: "pull the tenant statements
from the unit info pages … and the A/R"): open charges / credits / net due
from `statementOf` (via the receipts GET), the Statement PDF, correspondence +
reminder, and Work a payment — for Receivables users only. NEXT (owner): the
unit page becomes the tenant's full hub ("house everything for that tenant").

# Receipt Reconciliation — a payment that doesn't match the statement

`/tenant-statements/receipts` (sidebar: Invoicing → Receipt Reconciliation;
anyone with Monthly Statements — Tami's working page; owner: "get in the brain
of the tenant and figure out what charges they meant to apply to … provide
transparency via email"). Pick a tenant on a laser-statement month → open
charges, open credit, net due → type what they paid → the EXPLANATIONS, best
first → the standard email → send. The tenant has TWO BUSINESS DAYS (owner: "give 2 days before we apply the
charges"; `RESPOND_BUSINESS_DAYS`, `respondByFrom`); with no answer the record turns "Ready to apply" on its own
(`receiptStatus`, judged in Eastern time) — the entries to key in Skyline.
"Tenant answered…" re-opens it to confirm a different plan with their note;
"Mark posted" when keyed. Nothing posts to Skyline.

- **The engine is `lib/statements/receiptMatch.ts`, pure, pinned by
  `receiptMatch.test.ts`.** In order: the full balance with the credit taken /
  every charge with the credit ignored → whole months (the current month
  preferred), with or without the credit → one category ("all the rent") →
  everything except one charge (a disputed item) → specific items by exact
  subset (ONLY when nothing natural explains it — a month's charges also "add
  up" with another month's mixed in) → the usual monthly amount → a short /
  over payment near the balance → ALWAYS the master-order fallback.
- **THE MASTER ORDER OF APPLICATION** (owner, 11/2026; `APPLICATION_ORDER`):
  U&O → legal charges (AD) → Electric → Water → YEC (year-end CAM) → RER
  (year-end RET) → YEI (year-end INS) → other charges → monthly CAM → monthly
  RET → monthly INS → Rent LAST, and OLDEST FIRST WITHIN EACH TYPE ("apply all
  electric charges before moving on to applying to rent"). The laser statement
  prints DESCRIPTIONS, not Skyline's codes, so `applicationClassOf` reads the
  wording (Elec / PECO, Water / Sewer, "Year End … Adjustment" /
  "Reconciliation", Legal / Attorney / "AD"). A charge the order does not name
  (gas, trash, late fee) is "other charges", after the reconciliations and
  before the monthly estimates — rent stays last. Wherever WE chose the order
  (the fallback, the usual-monthly reading, a short/over payment) the email
  states it (`ORDER_SENTENCE`) — change the order in that file and the
  explanation follows. The page's Order column numbers each charge in THIS
  TENANT'S sequence (1 = first to take a payment; `byHierarchy`), green where
  the plan applies to it, with its type beside; every column of that table
  sorts (Date = the statement's printed order).
- **CREDITS ARE ALWAYS USED** (owner: "apply the credit to keep them current
  … apply their credits to get them to a $0 balance"; `topUpCredit`): whatever
  a payment was meant for, any credit the plan has not used goes on the charges
  still open after it, in the master order. A credit stays on account only when
  nothing is left open — the one case is a tenant who paid every charge.
- **The server re-derives every plan** (`planById`, a `custom:` id for a
  hand-picked set) from the STORED statement before sending or saving — a
  client figure is never what a payment is applied against.
- **THE EMAIL IS HTML WITH A TABLE** (owner: "make it a table like the open
  charges & credits … very clear about what charges/credits are being
  applied"): an editable OPENING and CLOSING (`receiptEmailParts`) around the
  ACCOUNT TABLE (`receiptTableHtml`) — every open charge and credit, From
  your payment / From your credit / Still open, applied rows tinted green, a
  Total row, then the balance-after sentences. The table is generated from
  the plan and RE-RENDERED on the server at send (`renderReceiptEmail`, HTML
  + a plain-text twin); Tami's text is escaped. Copy email puts the HTML on
  the clipboard so Outlook keeps the table.
- **ONE wording for every tenant** (`composeReceiptEmail`): what we received,
  the open charges, the credit, the balance due, how the payment will be
  applied line by line (payment vs credit), what credit remains or is held,
  the balance after, the deadline, and that it applies as shown if they don't
  answer. Plain lines, no padded columns (proportional fonts). Typed in place
  before sending; a new reading of the payment resets to the standard wording.
  **Sent FROM TAMI** (owner: "set it up to be from
  ttomlinson@kormancommercial.com"; `RECEIPT_FROM` / `RECEIPT_FROM_NAME`
  override): her address is the From, the Reply-To and the Bcc, and she signs
  it "Tami Tomlinson / Accounts Receivable". Postmark sends only from a
  verified sender, so if hers is refused the send RETRIES from `VERIFIED_FROM`
  under her name with replies still to her — never a failed send; the record
  keeps the address it actually went from (`email.from`). To the suite's
  statement contacts (`camRecipientEmails`, tickable), behind a confirm naming
  every recipient.
- **"DATA THROUGH" IS WHEN SKYLINE RAN THE REPORT, NOT THE IMPORT** (owner:
  "needs to reflect last day of data not just the last day it was posted").
  The laser statement prints only a billing "Statement Date: 11/01/2026", so
  the import reads the WORKBOOK'S OWN creation stamp (`exportedAt`,
  `workbookStamp` in `parseSkylineStatements.ts`; Created, else Modified) and
  stamps it per tenant beside `importedAt`. The callout leads with it; an
  import from before it was read says to re-import; a file with no stamp says
  the import date is only the latest it could be. Either way: check the
  tenant's Occupant History in Skyline for anything posted since.
- **The tenant's statement rides along** (owner: "attach the tenants most
  recent laser statement"): the month's statement of account as a PDF — the
  SAME `drawMonthlyStatement` the tenant portal serves — attached by default
  (a checkbox turns it off; `?pdf=1` previews it), and the email says so.
- **EVERY TENANT EMAIL ENDS IN THE COMPANY SIGNATURE** (owner: "add the right
  email signatures. replace the name and phone"; `lib/emailSignature.ts`):
  name (bold), "8 Neshaminy Interplex | Suite 400 | Trevose, PA 19053", the
  sender's phone (Tami `P: 215.638.1050`, Drew `C: 484.470.8655` —
  `SIGNATURES`), and the KORMAN | COMMERCIAL PROPERTIES logo as a hosted PNG
  (`public/site/email/korman-signature.png`, served from kormancommercial.com —
  mail clients don't draw SVG). It is appended AT RENDER after the editable
  closing (which now ends "Thank you,"), so an edit cannot drop it: the receipt
  email, the balance reminder, the open-credit notice and Drew's quarterly Wawa
  email. The drafts show it under the closing, not editable.
- **THE DATA-AGE NOTE NAMES THE NEWEST IMPORT** (owner: "whichever was
  imported last should be the most recent data"; `freshness` on the page): the
  newer of the laser statement and the Credit Balance report covering the
  property (`aging` on the month and tenant responses) — "Most recent data: the
  Credit Balance report, run … · n days old", then one line: import a fresh
  Credit Balance report to get current. Kept short (owner: "tighten it up").
- **The Ready to apply / Waiting on tenant tiles open their receipts**
  (filtered, scrolled to), and every emailed row says when, by whom and to
  whom, with **View email** (the archived send).
- The email step shows from the moment a tenant is picked (it drafts once a
  payment is typed), with **Copy email** for a suite with no email on file.
- Records: `tenant-receipt-recs` (`receiptStore.ts`); API
  `/api/tenant-statements/receipts` (inside Tami's `WRITE_SCOPE`).
- **EVERY RECEIPT EMAIL IS ARCHIVED AS SENT** (owner: "record and save all
  sent emails … a proof and a record in the portal that we did request a
  response from the tenant"; `receiptEmailLog.ts`, `tenant-receipt-emails`):
  at the send, the exact HTML + text, From / To / Bcc / Reply-To, subject,
  the answer-by date, Postmark's message ID and the attached statement PDF
  (base64) — one record per send, written once, never edited, and KEPT when
  the receipt record is deleted. The receipt carries `emailIds` (every send).
  The page's **Sent Emails** card lists them all (and "View sent email" on a
  receipt's row): a modal with the headers, the email rendered in a sandboxed
  iframe, the statement, and **Download .eml** (`toEml` in `receiptEml.ts`,
  `GET …/receipts?email=<id>&format=eml|pdf`) — opens in Outlook as the
  record. Pinned by `receiptEml.test.ts`.
- **EVERY TENANT HAS A CORRESPONDENCE TIMELINE** (owner: "see on the tenants
  page if they have open charges what our last correspondence to them was …
  so we can send another email or just keep better data on when and what we
  sent them"; `correspondence.ts` pure, `correspondenceStore.ts`,
  `/api/tenant-statements/correspondence`). Merged from the log
  (`tenant-correspondence` — written by the portal-link send, the payment
  allocation request and the balance reminder, wording + Message ID kept; a
  portal link's URL is stored as "[private portal link]", never the bearer
  link), the receipt-email archive, and allocation requests sent before the
  log (no wording kept). Shown as a **Last contact** column on the Monthly
  Statements roster and on Tami's dashboard (amber "Never emailed" / a date
  30+ days old when the tenant owes — `needsFollowUp`, `FOLLOW_UP_DAYS`; a
  **Needs follow-up** filter on the roster, a "Longest since last contact"
  sort on the dashboard), every email in the tenant's expanded row (View →
  the shared `SentEmailModal`, .eml download), and a Last contact line in
  Receipt Reconciliation. **Send balance reminder…** (a tenant who owes):
  `balanceReminder.ts` — editable opening / closing around the open-charges
  table re-rendered on the server from the stored statement, the statement
  PDF attached, recipients tickable, FROM TAMI through the same
  `tenantMail.ts` (`sendFromAr`, `statementPdf`, `arSigner`) the receipt
  email uses. Pinned by `correspondence.test.ts`.

# Tenant emails — where they come from, and filling the gaps

**Every tenant email (notices, receipts, balance reminders, statements) reads
the unit page's Contacts** (`suiteRecipients` → `camRecipientEmails`). Nothing
imports them from Skyline. They came from ONE office spreadsheet loaded
5/2026 (`SUITE_CONTACTS_SEED` — the business parks only, ~100 suites) plus
whatever people added since (unit page, tenant portal, service requests), so
the shopping centres, Kor Center C, The Office Works, Butler & Main and
Korman Homes were mostly empty (owner: "we have no email on file for a lot of
tenants"). The CAM recon's own office billing emails (`lib/cam/office/
contacts.ts`) were never copied to the unit pages.

**Tenant Emails to Add** (`/units/missing-emails`, `lib/suites/missingEmails.ts`,
`/api/suites/missing-emails`): every current tenant (not vacant, not an
amenity) with no recipient email — Harry sees Shopping Centers & Residential,
Nancy Office (`contactGroupOf`; 4900 is office), anyone else picks a tab. Type
the email on the row, or Export the fill-in sheet (`missingEmailsXlsx.ts`:
letterhead, blue Email / Contact Name columns, the Credit Balance Report's
contact and phone as a hint), fill it and **Import Filled Sheet** — read back
by its header (Unit Ref + Email), several addresses split on ; or ,. Addresses
are ADDED as statement recipients (`addSuiteEmails`); nothing on file is
removed or overwritten; a unit not on the current rent roll or a bad address is
reported by row. Pinned by `missingEmailsXlsx.test.ts`.

**SKYLINE'S OCCUPANT EMAIL LIST IMPORTS THE SAME WAY** (owner, 11/2026: "i
was able to pull this email list for all our tenants … review and populate").
The same Import button takes Skyline's Email List .xls as it comes out
(`lib/suites/skylineEmailList.ts`, read by SheetJS — ExcelJS cannot open a
BIFF .xls; pinned by `skylineEmailList.test.ts` on synthetic rows, never the
real file): unit ref in column A, `<address>;` along the row, one row per
address kind (main / correspondence / other billing). Every distinct address
per suite, lower-cased (Skyline Proper-Cases the main one), a cell's several
addresses split, phones and "See Main Record" dropped, a malformed address
reported; 2000's intercompany entities are skipped. **A suite nobody sends to
yet gets them as its statement recipients; a suite that already sends
somewhere keeps its recipients and gains the new addresses as CONTACTS only**
(`addSuiteEmails(…, { recipient: false })`, `hasRecipient`) — tick them on the
unit page to use them. Units not on the current rent roll are reported.
**Each address is TAGGED with the kind Skyline lists it under** (owner: "tag
them … general, correspondance, and other billing"; "same email for all … add
multiple tags to the one email address"). The report says the kind ONLY by
FONT COLOUR (black = General, blue = Correspondence, green = Other Billing),
which SheetJS drops, so `xlsFontColors` (`lib/suites/`) reads the .xls's own
FONT / XF / cell records. ONE contact per address, its `skyline` tags merged
(`SuiteContact.skyline`), shown as pills on the unit page's Contacts card. A
re-import of the same file adds no addresses but TAGS the contacts already
there; the banner reports suites tagged and how many tenants still have no
email (`stillMissing`).
**Not every roll line needs an email** (owner: "tesla is not a tenant and rite
aid is in default"; "gym fees and out front media arent suites"): a row's
**No email needed** sets it aside (`emailWaivers.ts` / `emailWaiverStore.ts`,
`tenant-email-waivers`) for THAT tenant in that suite — a new tenant there is
asked about again — listed under No Email Needed with Undo. Seeded: Tesla, Rite
Aid (in default), gym fees, Outfront Media (`SEEDED_WAIVERS`). The Office
Works' shared rooms (reception, admin office, conference, break, mail / copy)
never list — `isSharedSpace`, the website's own rule. Pinned by
`emailWaivers.test.ts`.

# Open credits — Skyline's Credit Balance report, itemized

**The laser statement prints credits as ONE undated "Open Credits" total; the
Credit Balance report itemizes them** (owner, 11/2026: "we dont know if its
the credit from or charge or many. we also dont know how long its been open").
Skyline: the **Delinquency / Aging Report (Detailed)** (the portal now calls it
the Aging Report everywhere), Occupants to Include = **All** — ONE run covers
credits AND balances (12/2026, PRs #2755–2757; it used to be run for "Any
With Open Credits"), Preview, Export →
**Microsoft Excel (97-2003) (.xls)** — the steps are `ImportInstructions
variant="credit-balance"`. Its title prints "Aging Report (Detailed)".

- **Parser** `lib/statements/parseAgingReport.ts` (pure, pinned by
  `aging.test.ts` on a synthetic workbook — the real file holds tenant
  contacts, never commit it). A tenant's lines are MULTI-LINE CELLS (codes,
  descriptions, dates, one cell per aging bucket, top-aligned, trailing blanks
  trimmed); every tenant must tie to Skyline's Balance Due. The run time is
  EASTERN (`etOffset`).
- **Only the FIRST property's header survives the export.** Every later
  property is a run of tenants closed by "PROPERTY TOTALS", so
  `resolveAgingProperties` places each block by VOTE — the codes where the
  rent roll or a laser statement knows `<code>-<suite>` under the same name
  (`sameName`, the report truncates at 30 characters). Never by position; an
  unplaced block is reported on the import, not guessed.
- **Run for ALL occupants, a tenant of a covered property MISSING from it
  owes nothing** — no notice off an older laser statement. A report that lists
  someone who owes with no credit is read as a full run (`coversEveryBalance`);
  an old credits-only run still reads as before (absence ≠ paid). Its detail
  amounts sit one cell left of the AGED headings, so lines are read off the
  cells past the date and aged by date.
- **Store** `tenant-aging`, one doc per as-of date (`agingStore.ts`); a
  same-day re-import merges by property; `composeAging` reads ONLY THE NEWEST
  REPORT for every property any report has covered (12/2026: per property, a
  building with nobody on the newest run kept an older report — December's
  notices showed 11/23 balances).
- **ONE reader for a tenant's account: `lib/statements/currentAccount.ts`**
  (`statementOf`) — the aging lines (as a TenantStatement,
  `statementFromAging`) wherever the report is at least as new as the laser
  statement, else the laser statement. Receipt Reconciliation and the balance
  reminder both read it, so every email lists the credits itemized with their
  dates. A receipt records `agingAsOf`; its later re-derivation reads the
  report it was sent on (`statementForReceipt`), or the laser statement alone.
- **OPEN CREDITS** (`/tenant-statements/credits`, sidebar Invoicing → Open
  Credits, Tami's page; `GET/POST /api/tenant-statements/aging`): import, tiles
  (tenants, total, open 90+ days, not asked in 30 days), one table banded by
  property — credits / charges / net / oldest credit (days open) / last asked —
  each row expanding to its lines (code, date, description, days open), the
  follow-up note (`creditNoteStore`, shared with the Open Credit tracker) and
  "Work a payment". **Email** sends the open-credit notice (`creditNotice.ts`):
  what the credit is and its date, any open charges, and how they want it
  applied — to next month's rent or the open charges; the table re-rendered
  on the server from the stored report, from Tami (`sendFromAr`), recorded as
  correspondence kind `credit-notice`.
- **OPEN CREDITS READS THE SAME ACCOUNT RECEIPT RECONCILIATION DOES** (owner:
  "it should read the same source data"; `laserCreditTenants` in `aging.ts`):
  the Credit Balance report where it covers a property, else the NEWEST LASER
  STATEMENT — every tenant there with a credit is listed (`fromLaser`, "Not
  dated · laser statement", the credit one undated total), can be emailed the
  notice, and the page says which source each comes from. It used to read the
  report alone and said "no report imported" while Receipt Reconciliation
  showed the same tenants' credits.
- **MONTH OVER MONTH** (owner: "see the +/- over previous months to see if we
  are getting things resolved"; `creditHistory.ts`, pure, pinned by
  `creditHistory.test.ts`): each of the last six months read by the page's OWN
  rule as of that month's end — the newest Credit Balance snapshot on or before
  it where it covers a property, else that month's Laser Statement — ending on
  the list shown. A month with no data of its own is left out, never repeated.
  The page shows the **Month over Month** card (tenants, credits, Down / Up in
  green / red, net), a **Resolved since <Mon>** tile, the Resolved / New lists,
  and a **vs <Mon>** column per tenant (New / Down / Up / No change).
- **A credit under $5 is not listed** (`MIN_OPEN_CREDIT`; owner: "we dont
  need to bother emailing the tenant for something that small") — the page
  says how many were left off. Receipt Reconciliation still applies them.
  Tami's dashboard ("Tenants with open credits" and its tiles) and the Open
  Credit tracker on Monthly Statements (`openCredits`, counted in `small`)
  leave them off too.
- **Harry, Alison and Nancy VIEW Open Credits** (owner; `OPEN_CREDITS_PAGE`
  on their profiles, the `open-credits` nav key): the list, the lines, the
  last email — no import, Email or note (`canWorkCredits` = the Monthly
  Statements grant). The server enforces it: `/api/tenant-statements/aging`
  and `/correspondence` answer to `/tenant-statements` OR the Open Credits
  page, every other `/api/tenant-statements` route to Monthly Statements
  alone, and `VIEW_ONLY_API` refuses a write from anyone without Monthly
  Statements. `/api/tenant-statements` had NO gate before this — any signed-in
  login could read tenant A/R through it. Pinned by `authz.test.ts`.
- **The report imports from BOTH pages** — Open Credits and Receipt
  Reconciliation's header (`useCreditBalanceImport`, one flow; the SAME white `.btn` on both) — and the
  Skyline steps sit behind an ⓘ (`InfoPopover`, `app/components/`, shared with
  the CAM recon's year-end exports), never spelled out on the page.

# Tanya — AP and tenant charges, a reading profile

Owner, 11/2026: "tanya needs a user profile … she needs to see the U&O, open
credits and receivables, rent roll and high level property info"; "and
invoicing history since she processes the invoices". `tanya` in
`lib/users.ts` (access group `accounting`): dashboard, Property Info, Rent
Roll, unit pages, Receivables + Open Credits, Philadelphia U&O, and the
invoice archives — CC Expense History (`/expenses/history`, which now returns
the full charge archive to anyone with that page, `/api/statements?charges=1`),
the Allocated Invoicer's history and both Commissions pages, and the
**Management Fees** report (owner; `/api/financials/management-fees` answers
to that page alone, so she reads none of the rest of `/financials`). Her WRITES are
the receivables work only (`WRITE_SCOPE`, as Tami's): the Allocated Send, a
commission edit, a rent-roll import or a U&O filing is refused on the server.
No payroll (salaries). Sign-in: an admin issues her a one-time password on
Security, or her `SITE_USER_PASSWORDS` entry.

- **INVOICE HISTORY** (`/invoices`, sidebar Invoicing → Invoice History,
  `INVOICE_HISTORY_PAGE`; Tanya, Drew, admin; owner: "give tanya all invoice
  history"): every batch in the AP send log, all four flows, newest first,
  filtered by flow and year, each opening into its invoices AS SENT — View /
  download a PDF or the batch as a ZIP (`lib/invoicing/invoiceHistory.ts`,
  `GET /api/invoice-history`). Credit Card + Payroll from the sent-invoice
  archive, Allocated from its archive (a REBUILT copy says so), Commissions
  re-drawn from the as-sent snapshot by the send's own renderer. A batch sent
  before its archive says so. Nothing new is stored.
- **HER DASHBOARD IS PAYABLES & U&O** (`app/dashboard/PayablesOverview.tsx`,
  returned for `tanya` as Tami gets Receivables; owner: "remove portfolio
  occupancy and expiring tenants"): the latest batch per flow + the last eight
  sent, and the month's U&O — stage, Lines 1 / 2–3 / 8 / 11, and the tenants
  whose UO charge no longer matches their share (what she keys in Skyline).
- **NO PAYROLL BY EMPLOYEE** (owner: "make sure she doesnt see any per
  employee payroll allocations"): `NO_PAYROLL_USERS` (Tanya, Tami) are refused
  `/api/allocation` (exactly — the employee allocation workbook; its
  sub-routes are the Allocated Invoicer's), `/api/payroll`, `/api/periods`,
  `/api/parse-payroll`, `/api/generate-*`, the Payroll Invoicer (`/`) and
  `/history`. Those APIs were open to ANY signed-in login (only the pages were
  gated). A payroll INVOICE is per property with no names and stays in Invoice
  History. Pinned by `authz.test.ts`.

# Philadelphia U&O — /uo-tax (the returns, built by the portal)

Owner, 11/2026: "update our U&O calculations for philly … integrate as much as
possible and be as autonomous as possible"; "arnie is now Greg"; "let harry,
nancy, and greg mark as delinquent". It replaces the per-property calculation
workbooks and the "ShopCtrs U&O direct debit" JE sheet. NOTHING IS KEYED:

- **Line 1 = the City's assessed value × 1.21% ÷ 12**, whole dollars
  (`maxTaxOf`, `lib/uo/compute.ts` — ties to every October 2026 return). The
  assessed values are the budget's (`ASSESSED_TAXES` in `assessedTaxes.ts`:
  2026 = `prior`, 2027 = `assessed`); a value the City's form shows differently
  is typed on the page (pencil on Line A, `uo-settings`).
- **A REASSESSMENT IS SAID WHEREVER THE TAX INCREASE IS READ** (owner, 12/17/26, on 7010's RET up 26%: "make a note that it was reassessed … for all properties if there is a big increase in RET due to reassessments make that known because people will ask"; `reassessmentNote` in `assessedTaxes.ts`): the City reassessed Philadelphia for 2027 (7010 $11,292,000 — flat 2025–2026 — → $13,174,000, certified 4/29/2026; the City's property page shows the CURRENT year's value until it turns). A rise of 5% and $50,000 in the parcels in the tenants' pool puts the note on the draft's tax line (`reassessment` on the line → its comment), into the tenants' estimate why (`budgetNoteIndex`) and their PDF (as written, never "budgeted for"), worded short — "RET (+$7,724/mo vs '25) — reassessed for 2027: $11,387,700 → $13,517,700 (+18.7%)"; the tax hover adds a "Reassessed for 2027" row for every Philadelphia parcel whose value moved. An appeal that lowered a value says nothing here.
- **EVERY LATER YEAR READS ITSELF FROM THE CITY — ONCE A YEAR, AND IT SHOUTS
  WHEN IT STOPS** (owner: "update in perpetuity"; "annually, not weekly …
  notify me … i cant miss something like that and proceed with stale data";
  `lib/uo/assessments.ts`, pinned by its test). The U&O cron (daily) reads the
  OPA's certified values (`market_value`, `assessments` on phl.carto.com) only
  when `refreshDue`: from April 1 until NEXT year's value is in for every U&O
  parcel (monthly, weekly from October), then not again until the next April —
  or weekly whatever the month if THIS year's value is missing
  (`uo-assessments/current`; a failed read forgets nothing). A new year or a
  moved value is emailed to Drew with Line 1 before → after. **THE ALARM**
  (`assessmentAlarm`, re-sent every 7 days until it clears, and a banner on the
  U&O page): a WARNING from October 1 while next year is missing, and DANGER
  ("ACTION NEEDED") once a return this year is on an older year's value — the
  last read's failure is named in both. `resolveAssessed`: typed → the budget's
  figure for that exact year → the open data for that year → the latest year
  known (flagged). Where the open data disagrees with a year the budget
  carries, the page says so rather than moving it. "Check now" on the meta line
  (filers) forces a read.
- **THE JANUARY RESET: TANYA KEYS THE NEW UO CHARGES** (owner: "tanya keys
  the U&O charges, code is UO"; `lib/uo/januaryReset.ts`, pinned by its
  test). From December 15th (next business day) the U&O cron emails Tanya
  (`UO_CHARGES_TO`, trovkin@), Drew copied, every taxable tenant whose January
  share differs from today's charge by $1+ (and any not billed U&O at all):
  suite, tenant, today, January, change, with January's U&O by Tenant workbook
  attached — she updates each recurring UO charge effective 1/1. Once a year
  (`uo-resets/<year>`); the January month's Export menu re-sends it. A
  property whose year is not certified yet is named in the email. No Skyline
  import file: the UO charge's sequence number differs by tenant, and a wrong
  one adds a second charge instead of replacing the first.
- **EVERY U&O EMAIL IS PAUSED UNTIL LAUNCH** (owner, 11/23/26: "pause the
  U&O email distributions since were not 100% ready"; `lib/uo/mail.ts`). All
  U&O mail — the review / reminder to Greg & Harry, the returns and overdue
  notice to Drew, the assessment alarm and changes, Tanya's January charges —
  goes through its `sendMailDetailed`, which sends nothing and stamps nothing
  while paused, so each goes out on the next cron run once live. The page, the
  calculations and the cron's reads keep running. **To launch: set
  `UO_EMAILS_LIVE=1` in Vercel.** Pinned by `mail.test.ts`.
- **One return per OPA parcel with a U&O account** (`UO_PROPERTIES` in
  `lib/uo/config.ts`): 1100, 1500, 4500 (centre + the REAR PARCEL, no tenants,
  wholly vacant every month), 5600, 7010, 7200, 7300, 8200. City tax account
  numbers, PINs, tenant EINs and bank details are NEVER in the portal — they
  stay in the share-drive folder.
- **Each suite's monthly U&O = Line 1 × its SF ÷ every SF on the allocation**
  — the rent roll AS OF the month (`rollAsOf`), vacant suites included, plus
  common area the roll omits (7010's 2,227 SF hallway, `commonAreas`), each
  rounded to the dollar as the sheets do. Line 2 vacant, Line 3 exempt +
  common area, Line 8 delinquent, Line 10 the 1% (a per-property tick; the
  October 2026 returns for 7010 and 8200 took no discount).
- **Exempt** = government, credit unions, nonprofits: suggested by the
  tenant's name (`suggestedExemption`), seeded where a return shows it
  (`SEEDED_EXEMPT` — North Inc 7010-12347), and ticked on the page.
- **Delinquents**: PROPOSED from the tenants' OPEN ITEMS — every open U&O
  charge dated the month or before — read per tenant from the **Aging Report
  (Detailed)** wherever it is at least as new as the laser statement, else the
  laser statement (`statementOf`'s rule). That report is what the team always
  circulated for U&O review around the 16th (Skyline's "Delinquency / Aging
  Report (Detailed)", the same report imported as the Credit Balance Report);
  run for every tenant with a balance, not just open credits, it covers every
  tenant who owes. Ticked / confirmed by Greg, Harry or Nancy (Drew, Alison,
  admin too). A tick saves at once; Confirm says the list is final.
  **Tanya's PDF imports as it comes** (owner, 11/2026: "this is the report
  tanya sends to the office to ask who we want to mark delinquent"): Skyline's
  "Delinquency / Aging Report (Detailed)" PRINTED, read by position
  (`parseAgingPdf.ts`, pure, pinned by its test) into the same `ParsedAging`
  the Excel parser gives. Better than the .xls: "Property : 1100" prints on
  EVERY page, so no tenant is placed by vote. A detail group Crystal printed
  twice (7010-201 on 11/19/26 — Skyline's own total counted it twice too) is
  kept once only when one copy ties to the tenant's balance
  (`withoutRepeats`). `parseAgingFile` (`agingFile.ts`) tells PDF from Excel
  by content for every aging import: Receivables / Open Credits (Credit
  Balance Report), the workpapers' Import Aging Reports, and **Import
  Delinquency Report** on the U&O page (shown to whoever has Receivables —
  `canImportAging`), after which the candidates re-read it.
- **The cycle runs itself** (`lib/uo/cycle.ts`, cron `/api/cron/uo` 14:00 UTC):
  the 16th (next business day) Greg + Harry are emailed the candidates
  (`UO_REVIEW_TO`); the 20th a reminder, Drew copied; once confirmed (or the
  21st) Drew (`UO_FILER_TO`) gets every return's lines, the UO3 tenants and
  the Skyline reversals ("REV mm/yy U&O") with the payment JE attached; after
  the 25th an overdue notice. Greg / Harry / Nancy carry an Action Item while
  it waits on them; Drew's tracker task `m-uo` (due the 21st) ticks itself
  when the last property is marked filed.
- **Mark Filed FREEZES a property's figures** (`uo-months/<YYYY-MM>`); Undo
  recomputes. A property no rent roll covers claims nothing and cannot be
  filed until one is imported.
- **The payment JE is a machine import — bare, positional** (`jeWorkbook`):
  `JRNL | property | account | LT | M/25/YYYY | <Month> PHL U&O Pmt | U&O<m> |
  amount` — 2430-0000 Line 9 (+), 0110-0000 Line 11 (−), 9190-8501 Line 10
  (−); nets to zero; no zero lines. Never theme it.
- **Billed vs share**: each taxable tenant's U&O line on their newest
  statement beside their share; a mismatch is amber (update the recurring
  charge in Skyline — every January's new assessment moves them all). "U&O by
  tenant" (Export) is the themed replacement for the "No Exemptions" sheet.
  Pinned by `compute.test.ts` (7010's January 2026 sheet, the October returns
  and JE).

# Monthly tenant account notices — /tenant-statements/notices (Greg approves)

Owner, 11/2026: every tenant with open charges or a credit is emailed once a
month, before statements go out on the 25th. Pure parts in
`lib/statements/monthlyReminder.ts` (the emails), `reminderBatch.ts` (the
batch), `reminderSchedule.ts` (the calendar), `reminderInternalEmails.ts`
(the team's emails); the flow in `reminderBatchStore.ts`.

- **THE 20TH** (moved from the 15th, 12/2026): ANY Aging Report import on or after the 20th
  (`buildOnImport`, from `/api/tenant-statements/aging`; owner: "doesnt have to
  be drew") builds the month's batch — every tenant on the newest laser
  statement (+ the Aging Report), each read through `statementOf` —
  and the FIRST build emails Greg (`TENANT_NOTICE_APPROVER_TO`, gmasciantonio@).
  **The notices REFRESH THEMSELVES — there is no Rebuild button** (PRs
  #2754, #2758): an Aging Report or Laser Statement imported after the batch
  was built rebuilds every notice not yet sent the next time the page, a
  preview, the Send or the automatic send reads it, Greg's unticks kept, no
  email. Drew's monthly task `m-aging` ("Aging Report") is due the 20th or the
  NEXT WORK DAY (`effDay`; the import reminder `imp-aging` matches via
  `nextWorkday`), and only an import on/after the 20th satisfies it — the
  import ticks it.
- **THIS MONTH'S CHARGES ARE LISTED APART** (owner, 12/2026: December charges were "lumped in" — "separate them"; `splitCurrentMonth`): a balance notice's amount due is only what was open BEFORE this month (net of credits), and judged on that; this month's charges are listed under it as "This month's charges — not part of the amount above; if already paid, please disregard" (the Laser Statement behind most accounts is run ~the 5th). A batch built before the split is split as it is read (`withCurrentSplit` in `getBatch`).
- **THREE NOTICES** (`tierOf`): COURTESY (oldest open charge 1–2 calendar
  months — NONE when everything open is this month's: the Laser Statement is
  run ~the 5th and not re-run, so this month's rent may since be paid; owner), PAST DUE (3+ — firm, NO late fees or default language), CREDIT (the
  credit exceeds the charges). Under $5 is not sent; former occupants (`-FO`)
  never. All itemize the account; the balance notices say "Payment already on
  its way? Please disregard"; NO refund offer anywhere (owner); NO phone —
  questions go to Tami's EMAIL, in the footer only.
- **FROM THE COMPANY, NOT A PERSON** (owner): "Korman Commercial Properties"
  at `TENANT_NOTICE_FROM` (default ar@ — falls back to the verified sender until
  Postmark verifies it), Reply-To Tami, her statement PDF attached. Drawn in the
  INTERPLEX NOTICE LOOK (navy hero, two-tone headline, olive panel, blue
  callout, dark Korman footer — `noticeFrame`, palette `NOTICE_COLORS`), live
  HTML not images; an Interplex building carries the Interplex logo.
- **APPLY MY CREDIT**: any notice to a tenant with a credit carries a button
  (`creditPlan`: the credit on the open charges in the MASTER ORDER, then the
  next statement, the rest carried) — "or reply to pick specific charges". The
  big figure on a credit notice is the CREDIT, "Not yet applied" — never "you
  owe $0" before they click (owner). The link (`/credit-apply/<token>`, PUBLIC,
  `creditApplyLink.ts`, domain-separated) opens a CONFIRM page; GET never
  applies (scanners open links). Confirming records `tenant-credit-requests`,
  emails Tami what to post (portal email style) and the tenant a confirmation —
  leading with the credit still on account, itemizing what stays open. Open
  through the 24th.
- **GREG'S PAGE** (`TENANT_NOTICES_PAGE`, sidebar Invoicing → Tenant Notices;
  API `/api/tenant-notices`, NOT under /api/tenant-statements so his writes
  pass): every tenant TICKED BY DEFAULT, untick to hold back (owner), banded by
  notice, Preview each, one Send (a confirm modal). Progress saves per email, so
  a second press never double-sends. Below it, the credits tenants asked for —
  Tami ticks each posted (her WRITE_SCOPE includes `/api/tenant-notices`).
- **IF GREG FORGETS** (owner): `/api/cron/tenant-notices` (hourly, 12:45–23:45
  UTC, `autoSendTick`) reminds him 24 HOURS after he is emailed (`remindAt`)
  and SENDS every ticked notice on its own 48 HOURS after (`autoSendAt`;
  owner, 11/24/26: "tighten the automatic send time to 48 hours … gives him a
  chance but not too much time will pass") — business days at the same time
  of day (`addBusinessHours`, so a Friday email sends Tuesday), said with the
  time in his email and on the page; unticked tenants stay held; the batch
  reads "sent automatically". `autoSendOn` / `remindOn` are their Eastern
  dates (a batch from before the clock carries dates only and is judged by
  them). It also finishes a send that ran out of time.
- **NOTHING SENDS ON DATA MORE THAN 24 HOURS OLD** (owner, 11/2026: "dont
  let anyone send or resend the tenant notices email if the data is more than
  24 hours old"; `dataFreshness` / `NOTICE_MAX_DATA_AGE_HOURS` in
  `reminderBatch.ts`). The clock is the newest Credit Balance Report behind
  the batch (`dataRunAt` — Skyline's run time, else the import). `sendBatch`
  refuses a stale batch (409 on the page; the cron, Send and Retry all go
  through it) — EXCEPT the automatic send, which goes on the data Greg was
  emailed if it was under 24 hours old when he got it (`autoSendFreshness`;
  he has had the 48 hours to look, and a fresh import rebuilds it anyway), the page's Send / Retry are disabled under a clock banner with
  Import Credit Balance Report (for whoever can import — Greg is told to ask
  Drew or Tami), and when the automatic send comes due on stale data Greg is
  emailed once, Drew copied (`staleDataEmail`, `staleNotifiedAt`). **A fresh
  import REBUILDS every notice not yet sent, even after the month was sent**
  (`buildBatch`), so a retry goes on today's figures; a notice already sent is
  kept as sent, even when the tenant has since dropped out of the data. A batch
  built before the gate has no `dataRunAt` and reads stale until re-imported.
- **THE BUSINESS DAY BEFORE THE 25TH** (`creditSummaryDay`; weekends,
  Thanksgiving, Dec 24–25): `/api/cron/credit-summary` (13:30 UTC daily) emails
  Drew + Tami (`CREDIT_SUMMARY_TO`) every credit asked for, unposted first.
- **GREG HAS ONE PAGE** (owner, 12/2026: "confused about going to tenant notices page or Open Credits page"): Tenant Notices carries two tabs — **Notices to Send** and **Open Credits** (`OpenCreditsView embedded`, `app/tenant-statements/credits/OpenCreditsView.tsx`, the same list as the Open Credits page; `?tab=credits`). Open Credits is off Greg's sidebar; the page itself stays for everyone else.
- **Open Credits counts the asks** — "Attempts" beside Last asked: open-credit
  notices + monthly notices. Greg VIEWS Open Credits.
- **GREG IS TOLD WHERE HE LOOKS** (owner: "should also be on his action items
  … there is no icon with # on the sidebar"): while the month's batch is built
  and not sent, his dashboard's Action Items carry **Approve <Month>'s Tenant
  Notices** and the sidebar's Tenant Notices shows the count to send — both
  from `useActionItems` (below).
- **GREG SETS WHO EACH NOTICE GOES TO** (owner: "add or edit the email it sends
  to in case there are multiple recipients or it needs to be updated"): the
  pencil (or + where none is on file) beside Sends to opens Send To —
  addresses added, edited, removed (`setRecipients`, `POST /api/tenant-notices
  { action: "recipients" }`). Saved on the SUITE'S CONTACTS, not the batch
  alone: the addresses become the suite's statement recipients (a new one is
  added as a contact), every other contact stays but is no longer one — so it
  holds next month and for Tami's emails too. At least one address (to send
  nothing, untick the tenant).
- The three staff emails are `portalEmail` (the portal's own look); only the
  tenant-facing notices use the Interplex look. Pinned by
  `monthlyReminder.test.ts`, `reminderBatch.test.ts`, `authz.test.ts`.

# Management fees — the intercompany must tie exactly

**No property or building pays an outside management fee. Every dollar goes to
LIK Management (2010).** Confirmed by the owner — do NOT reintroduce "some
buildings may be managed by a third party" as an explanation for a gap.

- **Account `6610` (fee EXPENSE at each building) and account `4510` (fee
  REVENUE at 2010) are two sides of ONE transaction and must be equal in every
  period.** Because nothing is paid outside, there is no structural reason for a
  variance: any difference is an error of timing or amount, not scope.
- **The two sides are produced completely differently, which is the root cause.**
  6610 is posted per building as part of each building's monthly close, computed
  from that building's actual revenue. 4510 is TWO HAND-KEYED journal entries at
  2010 — "Management Fees - NILLC" and "Mgmt Fees - Other". A manual accrual
  against automatic postings drifts by construction.
- **2026 through July, the evidence:** not one month tied. February carried no
  entry at all ($59,868 billed, $0 booked) and March ran +$55,092 catching up.
  The year netted to $4,424 on ~$410,000 — which is exactly why it went
  unnoticed. **The annual figure looking close is the trap**; check the months.
- **When they disagree, 6610 is the evidence and 4510 is the estimate.** The
  building side is thirteen independent postings the buildings' own statements,
  budgets and CAM recons already rely on. The fix runs one way: make 4510 equal
  the sum of 6610. `suggestedEntry` in `lib/financials/management-fees/intercompany.ts`
  states that figure, split the way the two entries are actually keyed, so the
  manual step is mechanical rather than estimated.
- **The tie-out is judged only through the month BOTH sides have posted**, so a
  building running behind cannot read as 2010 over-booking, and a month neither
  side has posted is `pending` rather than a discrepancy. A missed entry
  (`not-posted`) is reported separately from a wrong one (`off`) — they are
  different problems.
- **The one way this report can manufacture a false gap is its own input.** A
  fee-paying building with no GL loaded contributes nothing to the buildings
  column while 2010 booked its fee, which reads as 2010 over-booking by exactly
  that amount. `missingGl` carries those buildings and the card says the
  comparison is incomplete rather than blaming the ledger. Check it first.
- **The BUDGET banner on the same page is a different check** (property 6610
  budgets vs 2010's 4510 plan) and was the only one that existed. A budget
  agreeing says nothing about whether the entries were made — keep both, labelled
  BUDGET and ACTUAL.
- **Management Fees is a REFERENCE REPORT, off the sidebar** (Report Center →
  Financial). Its **"Actual vs Budget — by month" chart is on ALISON'S
  DASHBOARD** (`app/dashboard/MgmtFeesChartCard.tsx`) — the SAME `LineChart` /
  `feeChartSeries` (`app/financials/management-fees/FeeChart.tsx`) the report
  draws, with the intercompany tie-out as one line under it (the part of the
  report someone acts on) and a "Full report →" link.
- **The page's grid is a BUILDING PER ROW, months across** (grouped BP / SC /
  Other with a subtotal band each, then a Total row), ending in the full-year
  **reprojection**, the budget and the variance ($ and %). A month the building
  has not posted carries its BUDGET in italics, so each row sums to where the
  year should land — the Reprojections page's convention (actual to date +
  budget for the rest). Missing / negative fees keep their amber / red cells,
  explained in a `HoverCard`. The Excel download (`export.ts`, ExcelJS on the
  shared theme) is the SAME layout — subtotals per group, a grand total over
  the SUBTOTALS, reprojection and variance as live formulas — pinned by
  `export.test.ts` reading the file back.
- **`2010`'s "Management Fees" is `4510-*` alone; Rent Reimbursement
  (`4230-8501`, the properties billed for LIK's leasing space — $9,500 in
  December in the 2026 budget, MONTHLY from 2027 as the Shared Leasing &
  Maintenance Office) is its OWN line.** It used to ride inside
  Management Fees, which was cosmetic until the budget replaced that line
  with the buildings' fees (`fee-rollup`) and would have dropped it. `2000`
  (Clearing) still carries the old combined mask.

# Data integrity — every sum counts each dollar once (audit 10/2026)

Owner: "its a little concerning that our data might not be mapped properly".
The rules the audit put in place — keep them:

- **An account is claimed ONCE ACROSS THE WHOLE MAPPING** (`claimMapping` in
  `mask.ts`; narrowest mask wins, ties → the earlier line). Claiming per
  section let 8990-8599 count in G&A (`8*-*`) AND Capital's Extraordinary
  Expense at every property, 6510-8501 on BOTH Insurance lines at the business
  parks, and 9210-0000 in 2000/2010's Interest Expense AND Debt Service. The
  statement, budget lookup, reprojection and expense history all use it, and
  the "?" series, auto-explain and the drill-down read the line's CLAIMED
  accounts (`lineOwnedAccounts`), not the raw mask — the mask lists other
  lines' charges. Pinned by `dataIntegrity.test.ts`.
- **A side-by-side sum over every statement key reads a fund shell's OWN
  figures** (`ownGlFor` / `shellOwnGl` in `fundCombine.ts`): the monthly
  report's portfolio NOI, the assistant's roll-up and ranking, Flags to
  Investigate and the not-posted check. One property's view reads the fund
  CONSOLIDATED (`combineFundGls`), Bank Rec included. Management Fees skips
  fund shells and PHOMES; the 1099 register does not re-read a building its
  fund's transactions already carry.
- **A newer GL upload is the whole truth for the months it covers**
  (`assembleGls`): an account it no longer lists is ZERO there, not the older
  file's figure (a reclass or a void used to leave the old amount behind).
- **Posting reports fill only months after the GL's LAST active month**
  (`actualsThrough`), not its last contiguous one — a quiet property's
  September posting was added on top of the GL's own September.

- **A save never trusts a failed load** (second pass of the audit):
  - **Commissions** (office + retail) save as a MERGE (`mergeEntries` in
    `lib/commissions/mergeEntries.ts`): the page sends its list AND the ids it
    loaded (`baseIds`); an entry is removed only when the page had it and
    dropped it, and one another tab added is kept. Their GET answers 503 on a
    failed read (it used to return an empty list, which the next save wrote
    over every entry), and the page refuses to save after a failed load.
  - **Bank Rec** ticks, statements and comments save per KEY (`{ patch }`),
    not as the whole map; GET answers 503 on a failed read.
  - **Estimate overrides** and the **payroll budget** read for a write with
    `retryOnMiss` and let a failure THROW — a failed read used to become `{}` /
    the seeded document and be saved over the real one.
- **A whole export of a property is the open-items truth for it**
  (`mergeStatements(…, { clearAbsentInProperties })`, the main statement
  import only): a tenant of a property the upload covers who is no longer on
  it PAID IN FULL — they go to $0 with `noOpenItems`, instead of keeping the
  last balance shown. Never a property the upload does not carry, never a
  former occupant (`-FO`, imported on its own), never from the move-out
  page's single-tenant import.
- **One AvidXchange delivery per (source, period) at a time**
  (`takeLock` in `avidDelivery.ts`, `avid-send-locks`, stale after 10 min): a
  double-click or the cron overlapping a button press used to mail every
  invoice twice. A failed save of the sent-ledger STOPS the run — going on
  would mail invoices a retry cannot know were sent.
- **Rent roll**: DELETE of a month takes `?property=CODE` (one import out of
  the merged month) — the whole month only with `?all=1`; a `monthOverride`
  import also stamps `reportTo` to that month, since the roll is read by its
  own date.
- **Revenue / expense accounts on NO line are called out** (`pl` on
  `unmappedAccounts`): their own red card on the statement ("not in NOI"),
  ahead of the expected balance-sheet list, and a section with a live total in
  the single-month Excel and PDF. Every row of both lists OPENS THE ACCOUNT'S GL DETAIL
  (`onOpen` on `AccountListCard` → the statement's `LineDetailModal`, the
  account as the mask), so "what is in the Clearing Account" is one click.
  1100's General & Administrative was a hand-picked list
  (`8190-8501,8330-8501,8400-8501,89*-*`) that dropped Equipment Rental (8120),
  Outside Consultants (8320) and Business Meals (8890) onto this card; it is
  `8*-*` like every other centre (Business Taxes 8210 and Legal 8310 keep their
  own lines — the narrowest mask wins). 9990-0000 Clearing Account stays OFF
  every line on purpose: a clearing account should net to $0, so a balance
  there is something to clear, not an expense. An account active this month that nets to
  zero for the year is listed too.

# Operating statements — ONE GL FILE FOR EVERY PROPERTY (PALL)

**The month's Detailed GL can be run for Skyline's PALL list and imported as
ONE file** (owner: "import all the detail general ledgers in one file … rather
than running each property individually"; run for the MONTH being posted, not
YTD — the file is big). Crystal prints "Property/Company : …" only on the FIRST
page, so every later property is just the next run of accounts. `splitPall`
(`pallSplit.ts`, pure) cuts where the account number goes back down;
`placeSections` names each section by EVIDENCE, never position: its opening
balances to the cent against the portal's own month-end balances for each
property (`balancesThrough` / `balanceFingerprint` — decisive, wins), the one
printed header (section 1), else the codes in its own activity (suite refs, our
PR / AE / TU / CC invoice numbers ×5 — a suite ref can name a landlord), which
are refused where that property's balances contradict them. Disagreement, or
two sections on one property, leaves a section UNPLACED and reported. Each
placed section is laid out as its own file (`sectionAsFile`) and runs the
one-property import (`importGlRows` in the route), so ties-out, the 2000
Allocated send and the 9510 quarterly CAM all fire as before. The report lists
sections not identified and monthly statements NOT IN THE FILE. Pinned by `pallSplit.test.ts`. **A GL over 4 MB goes STRAIGHT TO BLOB from the browser** (owner, 12/2026: a Jan–Nov PALL ran 17 MB; `glUpload.ts`, `…/operating-statements/blob-upload`): the page uploads it to `gl-uploads/`, posts `blobUrl` + `fileName` instead of the file, and the import reads it back and deletes it (`isGlUploadUrl`; never backed up). **An .xls is read on EVERY SHEET** (12/3/26: an 11-month PALL ran past the 65,536-row sheet limit onto Sheet2, and every property after Building 7 was reported "not in this file"); the GL import and `parseGLExcel` concatenate them in order. **Every sheet is read FROM CELL A1** (`allSheetRows`, `lib/excel/sheetRows.ts`; 12/3/26): SheetJS reads a sheet from its own used range, and a continuation sheet with an empty column A came back one column LEFT, so the positional parser read nonsense — nine sections went unplaced ("nothing in it names the property", Buildings 5–7 "balances do not match") and 7010 / 4500 / 9510 kept an older, part-posted October. Never read a sheet without it. **A FUND'S OWN LEDGER IS PLACED BY WHOSE BILLS IT PAYS** (`paidForCodes` / `fundBy`, a pass after the rest; 12/3/26: JV III's section of `11 PFUNDS` went unplaced two imports running — a shell is quiet and names no suite). Skyline prints the building a fund payment was made FOR right after the offset account ("PMT. GT SK 0110-0000 3620"); a still-unplaced section of a FUNDS export (its header a fund code, F…) paying 2+ of ONE fund's buildings, ≥90% of its coded payments and 10+ of them, is that fund — one section per fund, and balances on file that plainly disagree still refuse it. Never on PALL (the holding companies 3600 / 4000 pay the same bills). **A YTD file is placed by its MONTHLY ACTIVITY too** (`activityFingerprint` — the (account, month) cells the portal already holds; a reclass moves a few, the rest match), and an opening the portal cannot know (its earliest file began after the file's start, `coverageStartMonth`) reads as unknown, never as "balances do not match". **The G&A ledger is 2000, or a GL
carrying 10+ -9301/-9302/-9303 accounts** (`ALLOC_LEDGER_MIN_ACCOUNTS`): 4500
carries two -9301 lines, and "any one" read Gray's Ferry as the G&A ledger and
staged an allocation from its books.

# Operating statements — which properties are run monthly

**`monthlyStatements()` (`mappingStore.ts`) is the list of statements run each
month** — every mapping except `NOT_IMPORTED_MONTHLY`, currently **Korman Homes
(PHOMES)**, a rollup of the residential properties that the owner does not
import monthly. The statement picker, the "GL uploads behind" reminders,
Flags to Investigate, the not-posted alerts, the monthly report, Reprojections
and the assistant read it. `availableStatements()` still returns every mapping
for the pages that need PHOMES (Cash Analysis, Budgets, Balance Sheet); the
Skyline month-end consolidation runs in the Task Tracker still list PHOMES.

**The LAND holdings are imported QUARTERLY** (owner, 10/2026: "i dont think we
need to do the land properties every month but every quarter, since there is a
lot less activity"): Interstate (0800), Lincoln (0900), Kosano (2070) and the
two Nockamixon holding partnerships around it (2040, 2080), and Eastwick
JV I / JV XII (1500, 9200; owner: "move eastwick to quarterly") —
`QUARTERLY_STATEMENTS` in `postingSchedule.ts` (client-safe). They stay in
`monthlyStatements()` (picker, Reprojections, flags); only what is OWED changes:
`expectedPostedThroughFor` gives them the last completed quarter end (October–
December still owe September; January–March the prior December) — read by
`outstandingGlUploads` (the dashboard's GL coverage, the weekly digest, the
month-end task auto-tick), the Review's coverage and the statement page's
"Time to post" banner. Pinned by `quarterlyLand.test.ts`.

**A MONTH IS DUE FROM THE 20TH OF THE MONTH AFTER** (owner, 12/2026: "im so
confused why would it tell me its time to post november if it isnt" — PM and
AP are posted ~the 20th, the tracker's own due day). `dueThrough` /
`expectedPostedThroughFor` (`postingSchedule.ts`, `POST_DUE_DAY`): before the
20th the month before the prior one is owed, so "Time to post Nov" first shows
on December 20th — the statement banner, the dashboard / digest GL reminders
and the Review's coverage all read it; a quarterly statement owes the last
quarter end of that. The GL import's month-end tick (m-post / m-close) judges
against the month being POSTED (`postingThroughFor`, `outstandingGlUploads(now,
{ posting: true })`), so posting November on the 15th still completes it.
Pinned by `quarterlyLand.test.ts`.

# Operating statements — the "?" is a signal, so keep it scarce

The amber **"?"** next to a statement line means "this month looks off, go look".
It is only worth anything if it appears where someone would actually spend the
time — and the team does not have time to open the GL over $80.

- **A line's VARIANCE is the last word** (`meetsFlagFloor` / `FLAG_MIN_DOLLARS`
  in `lib/financials/operating-statements/flagRules.ts`, currently **$500**). The
  trend checks in `trends.ts` already ignore a move under $500, but they measure
  a line against ITS OWN recent months or against last year — **not against
  budget** — so a line sitting on budget could still earn a "?" for having
  moved. 9510's July statement is the worked example: Maintenance Salaries 577
  vs 615, Building Maintenance 422 vs 500, Landscaping 212 vs 515 — $38, $78 and
  $303 of variance, each carrying a "?", while the one line that mattered
  (Parking Lot Maintenance, 28,350 vs 592) carried the same mark and no more
  weight. A mark on four lines that means something on one is not a signal.
- **Dollars, not percent.** 577 vs 615 is −6.2%, which looks dramatic and is
  $38. Every floor here is absolute dollars.
- **An UNBUDGETED line passes the floor** and falls back to the trend checks'
  own $500 gate — there is no variance to measure, and suppressing it here would
  mean a line with no budget could never be flagged at all.
- **Both "?" paths share the rule and must keep sharing it**: the per-property
  statement (`/api/financials/operating-statements`, which passes
  `l.periodVariance` into `seasonalTrendFlags`) and the cross-property Review
  (`review.ts`). The Review applies it in its SECOND pass, on purpose — pass 1
  never computes a month's budget, which is what makes scanning every month of
  every property affordable. Pinned by `flagRules.test.ts` against the real 9510
  numbers.
- **AUTO-EXPLAIN RUNS ON IMPORT, and explains exactly the lines carrying a
  "?".** It used to ask first, and asking was the wrong default: the explanation
  is most useful the moment the numbers land, and the person who just imported
  is the person who would have clicked yes. The card is now a status line, not a
  choice. It is cheap by construction — it skips any line already carrying a
  note (manual OR AI, so a re-import costs nothing) and it now runs the SAME
  `seasonalTrendFlags` + variance floor as the "?", where before it ran on the
  raw trend signal and would spend a note on a line the statement had already
  decided not to mark. `analyze/route.ts` must keep passing `l.periodVariance`
  in, or the floor never bites; pinned by `flagRules.test.ts`.
- **The note REACHES A CONCLUSION; it does not describe.** "There is a large
  charge on this line" is worthless — the charge is already on the statement.
  The prompt walks a fixed analysis: find the charge (vendor, date, amount) →
  decide what it IS from the description (repaving / roof / HVAC / build-out
  read as CAPITAL; patching, cleaning, a service call read as repairs) → say
  which of **capital on an operating line / wrong GL account / wrong property /
  missed or doubled bill / genuine unbudgeted one-off** it looks like → say the
  one action. On a CAM-recoverable line it must also say whether the treatment
  changes what tenants are billed, because a capital item left in a reimbursable
  line overstates the CAM pool. 9510's Parking Lot Maintenance — $21,750 against
  a $592 budget — is the shape this exists for.
  - **It sees the ACCOUNT each charge posted to**, plus every account rolling
    into the line (`accountsOnThisLine`). A coding call cannot be made without
    knowing where the charge currently sits — that was missing, and it is why
    notes could only ever say "there is a charge".
  - **A PRIOR MONTH EARNS ITS MENTION BY SIZE, NOT BY RECENCY**
    (`PRIOR_MONTH_MIN_DOLLARS`, $10,000). Two real notes set the boundary.
    NOT worth it: *"March's $745.39 PECO charge is on the wrong GL"* — true, and
    sending someone to look at July for it wastes the trip. WORTH it: *"HDL
    Servicing $121,000 on 1/27 … the redevelopment GC billing to capital
    accounts all year. Capitalize it; left here it grossly inflates tenant
    CAM."* The route splits the payload by the LARGEST SINGLE prior charge —
    never their total, which catches every ordinary recurring line by June — into
    `priorMonthsWorthMentioning` (reportable) or `priorMonthsForContextOnly`
    (comparison material, never the finding). **The key NAME carries the rule**,
    so the model cannot mistake one list for the other.
  - **NEVER "miscoded" WITHOUT A DESTINATION.** *"The $68.90 Termite Proofing
    charges are miscoded here"* is half a finding: it says a charge is wrong and
    not where it belongs, leaving the reader to go hunting — which is the work
    the note existed to do. It could not do better, because the only accounts it
    ever saw were the ones on the line it was looking at. `accountDirectory` now
    carries the property's whole operating chart (account, name, the line it
    rolls into) so a note can say *"move it to 6350-0000 Pest Control, where the
    rest of them post"*.
  - **LENGTH TRACKS WHAT THERE IS TO DO, not what was noticed.** Something to fix
    (recode, capitalize, chase an invoice) earns ~45 words. Nothing to fix — it
    genuinely cost more than planned — is ONE LINE of about twelve words:
    *"Thirteen snow invoices Jan–Mar; a heavy winter, genuinely over."* No
    speculative cross-check, and no re-budgeting advice: they set the budget and
    they know it was low. A possible DOUBLE-PAY is raised only on evidence (same
    vendor, same amount, twice; or a transaction count that broke its pattern),
    never on a hunch.
  - **"NONE" MEANS NOTHING TO DO, AND IT DROPS THE MARK.** A line with a clean
    recurring pattern and a cost simply running above last year does not need a
    note saying so — *"Single Waste Management invoice each month, clean
    pattern; costs running ~8% over last year on rate escalation. No error…"* is
    four lines confirming nothing needs doing. The model returns `NONE` and the
    route DISMISSES the flag (`setFlagDismissed`) rather than writing a note, so
    the "?" goes away and the checklist doesn't carry it. Reversible — the same
    endpoint the ✕ on the statement uses restores it.
  - **SEASONALITY IS NOT A MISSING INVOICE.** Grounds and landscaping post
    roughly April–November (`isGroundsLine` / `GROUNDS_SEASON` in
    `flagRules.ts`), the mirror of the snow rule that existed from the start.
    Without it: *"No grounds spend at all Jan–Apr … chase Sharp's Landscaping
    for missing monthly invoices"* — the observation is a good one, a contract
    that stops invoicing IS worth catching, but it was counting winter as
    evidence. Judge a missing contract only over the months the line should post.
  - **NEVER REPORT THAT A BUDGETED PROJECT HAS NOT HAPPENED.** *"The budgeted
    big project also has not happened"* is speculation dressed as a finding, and
    it contradicts the provision principle above: money set aside for work that
    was not needed is a good outcome. Report what DID post and what looks wrong
    with it.
  - **A CAPITAL / TI LINE'S BUDGET IS NOT A COMMITMENT, AND A $0 BUDGET IS NOT
    A FINDING** (`isCapitalLine` in `flagRules.ts` → the payload key
    `budgetIsNotACommitment_thisIsCapitalOrTI`). Real note: *"July's Exit Design
    $7,000 and J.W. Electrical $6,202/$3,694 are correctly on 1440-0000, but the
    whole year's TI spend sits against a zero budget. Tie it to the tenant
    allowances in the new leases and get the funding approved."* The first
    sentence IS the note. TI is spent because a lease was signed, and a budget
    set a year earlier cannot have known which suites would lease or what
    allowance they would carry — so an unbudgeted TI line describes how the
    business works, not an error, and telling the owner to "get the funding
    approved" tells them to approve what they approved when they signed the
    lease. This does NOT suppress the flag: naming the spend and confirming it
    landed on the right account is the useful half. The line is caught by its
    ACCOUNT (14xx) as well as its label and section role, because a TI line does
    not always sit in a section typed `capital`.
  - **THE NOTE IS ABOUT THE MONTH IT SITS BESIDE.** Two separate lists go to
    the model — `thisMonthsCharges` (where the finding must come from) and
    `priorMonthsForContextOnly` (there only to say whether this month's amount
    is normal, never reportable as the finding). Handing it one merged list is
    how a July note ended up about March's electricity bill, and sending
    someone to look at July for a March charge wastes the trip.
  - **`cls` reads THIS MONTH first, then YTD** — it used to read YTD first, so a
    line surfaced on a year-to-date variance and the note described whatever
    charge was biggest across the year. When only the YEAR is off (`scope:
    "year-to-date"`, this month on budget), the note must OPEN with "Year to
    date:" so it reads as a different kind of statement rather than as this
    month's news.
  - **It runs on Opus**, because the job is a judgement (is this capital? is it
    on the right account?) rather than a summary. Affordable only because the
    variance floor keeps the flagged set small — do not widen the set without
    revisiting the model. Roughly $0.12–0.16 per property-month at Opus 5's
    $5/$25 per MTok, so ~$2 for a thirteen-property import. **Note that Opus 5
    runs ADAPTIVE THINKING when `thinking` is omitted** (unlike 4.8/4.7, where
    omitting it meant none) — that is most of the output spend and most of the
    latency. `output_config: { effort: "medium" }` is the dial if it ever needs
    trimming; quality is why it is on `high` (the default) now.
  - **`max_tokens` MUST HOLD THE THINKING TOO — it is 16,000.** Thinking
    tokens count against the ceiling. At 6,000 a property with a dozen flagged
    lines spent it reasoning, stopped on `max_tokens` before the JSON of notes
    was written, and returned "Couldn't parse the analysis" — and the import
    loop, which never read the response status, showed "Done — every flagged
    line carries a note" with no notes written anywhere. The route now names a
    `max_tokens` / refusal stop, and BOTH callers (the import's auto-explain and
    Flags to Investigate's "Auto-explain all") read each response and list the
    properties that failed, with the reason. Never go back to a `fetch` whose
    result is not checked: a 502 does not throw.
  - **`maxDuration = 300` IS REQUIRED ON THIS ROUTE.** It was never set, which
    was survivable on Sonnet with a 2,000-token ceiling and a small prompt.
    Moving to Opus with 6,000 tokens, adaptive thinking, the account directory
    and the split transaction lists pushed one call past Vercel's short default
    and **every run came back 502 with nothing written** — the same omission
    that made the assistant 504. A model call that fails must also SAY WHY: the
    route now logs and returns the API's own message rather than a bare
    "Analysis failed (502)", and the statement page renders a failure in red
    instead of as a muted status line.
  - Length is "as short as the finding allows": ~20 words for a routine line, up
    to ~45 when a coding or capitalization call needs them. Never padding.
- **Every AI note is editable and a manual edit is permanent.** Auto-explain
  never overwrites a `user` note, and skips its own `ai` notes unless `force`.
  **On the statement page the way back is "Clear AI notes"**
  (`clearAiNotes` → `POST .../clear-notes`), not a checkbox: it deletes that
  month's `ai` notes, keeps anything a person wrote or edited, and restores the
  month's dismissed "?" flags. The old **"re-explain done"** checkbox was
  removed because it could not do the job it was there for — it walks the
  CURRENTLY flagged set, and a note outlives the flag that earned it, so a line
  explained under looser rules keeps its wording and `force` never reaches it.
  That is exactly how "it isn't overriding the comments" happened. The Review
  page keeps its checkbox, since there is no cross-property clear; `force`
  stays on the endpoint either way.
- **KNOWN ERRORS (TO FIX) ARE KEPT APART FROM WHAT ONLY LOOKS OFF (TO LOOK
  AT)** (owner, 11/2026: "separate known errors vs like looks off … its not
  uncommon for things to be off from the budget … a list for randy to fix
  every identified error"; `flagTier.ts`, pinned by `flagTier.test.ts`). TO
  FIX: a known obligation not posted (taxes, insurance, management fee, debt),
  a tenant billed off the rent roll, a GL that doesn't tie to its own
  balances, and a line where AUTO-EXPLAIN concluded a correction is needed —
  the note starts "FIX:", which is stripped and stored as the note's
  `verdict: "fix"` (`saveNote`; a person's edit keeps it). TO LOOK AT:
  everything else (a trend, a negative management fee month). Off budget ALONE
  is never flagged. Every item carries `why` and `todo` in plain words.
  - **Flags to Investigate opens on TO FIX, portfolio-wide** (tabs To Fix ·
    To Look At · By Property; `FixList.tsx`, a band per property). A To Fix
    item is ticked **marked fixed** (`POST …/review/fix`, `flags-fix-marks` —
    Randy, read-only, is allowed it via `READ_ONLY_WRITES_ALLOWED`); a tick
    never hides it — it stays struck through with who and when until the next
    GL import clears the error. Randy sees no Explain / Email / Dismiss / Note.
  - **Errors to Fix PDF** (`fixListPdf.ts`, `…/review/checklist?format=pdf
    &tiers=fix|all`): grouped by property, each item with why, to-do, the
    auto-explain note and a box to tick — the list to hand Randy. The Excel
    checklist leads with GL / MISSING / BILLING / ERROR (to fix), then REVIEW.
  - **Every full sweep is KEPT** (`flagStore.ts`, `flags-review-sweep`), so
    **Randy's dashboard card** (`FlagsToFixCard.tsx`, under his Orientation)
    reads it (`?snapshot=1`) without sweeping: errors left, the first five
    with why, Print List, Open Flags.
    **A kept sweep older than the newest GL upload for its year is NOT served**
    (`getReviewSweep`, 12/9/26: a full-year GL re-import still read "debt not
    posted" off the sweep kept before it) — Randy's card and the Errors to Fix /
    Checklist downloads run a fresh one; only the Flags page (`behind=1`) shows
    it at once while it refreshes behind.
  - **A FUND'S DEBT IS JUDGED CONSOLIDATED** (12/9/26: Flags read PNIPLX May
    "debt not posted" while Reprojections showed $93,058 of interest). The
    Review and the not-posted digest read a fund shell's OWN figures
    (`ownGlFor`), which in a roll-up month subtract the buildings and can zero
    the mortgage lines; the debt check alone runs on `combineFundGls` (what the
    statement shows) and its finding is carried onto the shell's lines.
  - **A $0 MANAGEMENT FEE MONTH IS NOT POSTED** (owner: "if a management fee
    is 0 then its clearly not posted"; `isManagementFeeLine`, `feeMonthMissing`
    in `compute.ts`): LIK bills every building every month, so unlike taxes /
    insurance (missing only when the whole YEAR is $0) a single $0 month is
    `expectedMissing` scope `period` — a red "!", To Fix (`monthly` on the
    review issue), asked for every month in the Review. Only where a fee is
    expected (a month budget, or the fee posted in other months).
  - **A NEGATIVE MANAGEMENT FEE MONTH IS A "?" TO LOOK AT** (owner, 12/2026: "how do we have a negative management fee? that should trigger something to be investigated"; `negativeFeeReason` in `flagRules.ts`, kind `negative` in `flagTier.ts`): a fee month $100+ below zero means more was reversed than billed — often a correction of an earlier month, so a look, never a fix. The statement's amber "?", the Review (every month, off the GL's own nets), Flags to Investigate ("Negative fee") and auto-explain's selection all read it. Management fee only — a negative month on another line (an EisnerAmper refund) is ordinary.
  - **INSURANCE AND RET ARE PREPAID AND BOOKED MONTHLY** (owner: "even
    though it was paid in march we still should be booking the prepaids
    monthly"; `isPrepaidMonthlyLine`, `monthlyEntryMissing` in `compute.ts`):
    a $0 month on an insurance / real estate tax EXPENSE line is a missing
    amortization entry — red "!", To Fix, expected 1/12 of the annual budget —
    and those lines never carry the green "✓ paid <month>" (a year expensed in
    one month is itself the error; `fullyFundedYtd` stays for other annual
    bills). Business taxes are not prepaid and are not matched.
  - **THE PREPAID DECIDES A $0 INSURANCE / RET MONTH** (owner, 12/2026:
    "we only pay those in the month theyre due then have the prepaids
    amoritze the costs … its throwing off like hundreds of errors";
    `prepaidCheck.ts`, pinned by its test; run by the statement route, the
    Review and the not-posted digest). Before the "!" above stands, Prepaid
    Insurance (1910-*) / Prepaid R.E. Taxes (1920-*) are read for the month:
    CREDITED → it was amortized, so the not-posted finding goes and a "?"
    (To Look At) names where the debit landed ("posted to 6220-8502 (Building
    Maintenance), not Insurance"); NOT credited while the prepaid holds a
    balance → the "!" stays, expecting the regular amortization (else what
    was paid in ÷ 12); a prepaid IN CREDIT at month end ($100+) is its own
    "!" (amortized more than paid in, or expensed twice — Building 8's 1910
    read -$6,210), asked at the latest month only. A property with no prepaid
    account keeps the old rule. Flag kind `prepaid`.
    **THE BILL CALENDAR CATCHES A BILL NEVER PAID** (owner: "by going off
    the calendar youll be able to flag it if its expected but missing";
    every property pays its own taxes and is invoiced its own insurance):
    `missingBills` + `billsFor` (`billCalendarLoad.ts`) — each tax bill in
    its due month (`taxBillsFor` in `assessedTaxes.ts`: the year's values,
    2026 at the prior assessments and adopted rates, 2027 at the budget's)
    and the bound premium at the November 1st renewal. Paid = 40% of it into
    the prepaid, or on the expense line, within a month either side; judged
    once the month after is in, at the latest month in the Review, a "!"
    ("The County + Bensalem Township bill (about $12,000) was due in April,
    and nothing was paid … Has it been paid?"). Not on fund shells.
  - **A SWEEP RUNS IN STEPS** (12/10/26, Vercel's errors: the review route
    timed out at 300 s four times in a week, and a timed-out sweep is never
    kept — so the page kept the old list). `reviewStep` reviews properties
    until a deadline (~230 s) and returns `remaining`; the route keeps the
    progress (`flags-review-run/<year>`, continued only under the same rules
    and within 20 minutes) and answers `{ partial, done, total }`; the page
    calls again (up to 12 steps, "n of m" on its meta line) and the step that
    finishes keeps the sweep. `reviewFlaggedLines` is one unbounded step (the
    checklist / email). **A storage read that 404s after the list re-lists**
    (`getJSON`): gone reads as null, still listed and unreadable throws — it
    never reads as empty (`/api/expenses/working` 500'd on a statement
    cleared mid-read).
  - **A SWEEP UNDER OLDER RULES IS NEVER SHOWN** (12/9/26: the Flags page kept
    reading 511 items after the prepaid check shipped — it served the kept sweep
    whatever its rules and refreshed behind, which could fail quietly). The page
    now runs a fresh sweep when the kept one predates `REVIEW_RULES_VERSION`.
    And a $0 insurance / RET line whose same-kind sibling (the other of a
    business park's two lines) carries 90%+ of the month's amortization is not
    "not posted".
  - **ONE ITEM PER LINE, NOT PER MONTH** (`foldMonths` in `flagTier.ts`):
    a line's "not posted" / "not amortized" months fold into one item —
    "Nothing was amortized to Real Estate Taxes in May–Sep (5 months) — about
    $13,138 a month, $65,690 in all" — keyed `…|months`. A prepaid INSURANCE
    in credit only since October is the 11/1 renewal still to be invoiced, not
    an error (`renewalTiming` in `prepaidCheck.ts`).
  - **PREPAID HISTORY** (`/financials/prepaid-history`, Report Center →
    Financial; `prepaidHistory.ts` pure, pinned by its test): each property's
    1910 / 1920 month by month — paid in, amortized, balance — with the months
    credited ("Jul–Jun", "Every month"), the usual credit, months with no
    credit and any credit balance. Read-only; the evidence for how each
    property amortizes before the portal books the prepaids itself.
  - **RECOVERIES OFF THE TENANTS' ESTIMATES ARE TO FIX AT $100** (owner: "if
    the sum of recoveries doesnt match the tenant estimates that would be a !";
    `RECOVERY_BILLING_MIN_DOLLARS` in `rentCheckRun.ts`): the billing check on a
    CAM / RET / insurance line flags $100 of untied estimates (base rent keeps
    `FLAG_MIN_DOLLARS`), and a billing finding is always a "!".
  - **The statement page says the same**: a known error's mark is a red "!"
    (`fixLines` from the statement route — billing or a FIX verdict — plus a
    not-posted obligation), a look-at stays the amber "?", and the header tile
    is "To Fix · <Mon>" with "n to look at" under it.
- **FLAGS TO INVESTIGATE IS A REVIEW-SESSION PAGE, and the goal is an EMPTY
  LIST** (`app/financials/operating-statements/review/page.tsx`). One property
  at a time (brand `Select` + ← / →, rent-roll order, "Next: <property> (n) →"
  once one is clear), its open items YEAR TO DATE in ONE table banded by month,
  January down. A row is line → actual → budget → variance → WHY (the note,
  ✨ AI-tagged, else the rule's reason; BILLING and NOT POSTED pills lead).
  **Every row can be dismissed, missing postings included** — they used to
  ignore dismissals, so the list could never reach zero. A dismissed row stays
  dimmed with Undo until you leave the property. A note written on the row is
  a `user` note (auto-explain never overwrites it). The Excel download is the
  SAME themed workbook the import emails (`review/checklist`), not a second
  export. Don't go back to cards-per-property with nested expanders — three
  clicks to read one variance is what this replaced.
- **THE MONTH'S CHECKLIST IS EMAILED ON IMPORT.** One workbook, every
  property's open items, built server-side on the shared Excel theme
  (`reviewWorkbook.ts`) and sent by
  `POST /api/financials/operating-statements/review/email`. It is one email per
  IMPORT, not per property (several files usually land together), and it fires
  only AFTER auto-explain has finished — otherwise the checklist arrives with
  its most useful column empty. Also on demand from Flags to Investigate
  ("Email checklist"). Recipients: `REVIEW_CHECKLIST_TO` (comma-separated),
  falling back to `VERIFIED_FROM` so it works before anyone configures it.
- **The checklist carries BOTH kinds of item, and MISSING leads.** A line that
  should carry a figure and reads ~$0 (budgeted, or a scheduled debt payment) is
  an error of omission — the statement is not finished — and it sorts above
  every trend flag, tinted, whatever the dollars. The Review page's old Excel
  export dropped these entirely, so the item most likely to be a real error was
  the one missing from the file. Within each kind, largest dollars first, which
  is the order you would work them in.
- **Every row has a real tick box** (a bordered empty cell) and the "What to
  check" column carries the auto-explain note, falling back to the flag reason —
  never blank, or the row is a line item with no question on it. It never mails
  an empty checklist: nothing to resolve means no email.
- **NOT EVERY LINE DESERVES THE SAME BAR.** A budget on Electric is a bill that
  is coming; a budget on Parking Lot Maintenance is money set aside in case the
  lot needs patching. Three kinds, in `flagRules.ts`:
  - **CONTRACTUAL** (utilities, insurance, taxes, payroll, security, cleaning,
    snow, management fee) → the tight `FLAG_MIN_DOLLARS` floor. This sets the
    VARIANCE floor only — see the not-posted rule below, which is narrower.
  - **DISCRETIONARY / as-needed** (repairs, maintenance, paving, painting,
    legal, misc) → the loose `LOOSE_FLAG_MIN_DOLLARS` floor ($1,500), and NO
    not-posted flag at all: a year that needed no repaving is a good year, not
    an unposted charge. This is the same exemption capital already had.
  - **AMBIGUOUS** (landscaping, grounds, pest, window washing) → a contract at
    SOME properties and call-someone at others. The label cannot settle it, so
    **the property's own ledger does**: `postsRegularly(history)` — posted in
    ≥70% of the months so far, needing at least three — picks the tight floor,
    otherwise the loose one. Under three months it declines to guess and takes
    the loose floor, because the direction here is less noise.
  - CONTRACTUAL is checked FIRST because the words overlap: "Maintenance
    Salaries" is payroll and "Parking Lot Cleaning" is a sweeping contract;
    only "Parking Lot Maintenance" is the as-needed one, and the difference is
    one word.
- **"NOT POSTED" NEEDS AN OBLIGATION, NOT A BUDGET** (`isKnownObligation` in
  `flagRules.ts`, applied inside `budgetExpectedMissing`). The signal answers
  one question — is a figure the statement should be carrying simply ABSENT —
  and a budget cannot answer it. A budget is a plan; a plan with nothing
  against it is usually timing (the Electric bill has not been keyed yet) or
  the right outcome (the lot needed no patching). Only four things can be
  accused on a budget alone, because each gets billed whether or not anyone
  acts: **real-estate taxes, insurance, the management fee, and debt**. Debt
  does not come through the budget path at all — `markMissingDebt` writes its
  own finding from the lender's schedule, which IS evidence, and that is the
  shape the whole rule is modelled on. Everything else is left to the variance
  and trend checks, where a line merely running light belongs.
  The earlier rule ("a CONTRACTUAL line with a $0 year IS a missing posting")
  was too wide and the owner said so: a $0 Electric line in March, a
  landscaping contract between seasons and a July snow line each read as "not
  posted to the GL", and the card kept for real omissions filled with lines
  nobody acted on. **The narrow rule already existed** — `isSignificantNotPosted`
  gated the weekly ALERT EMAIL on exactly these four categories and only that
  email, while the dashboard card, the statement's ⚠ and the review checklist
  each showed every budgeted line. One signal meaning two things depending on
  where it is read is the defect; the rule now lives at the point the finding is
  MADE, and `isSignificantNotPosted` delegates to it.
- **THE "NOT POSTED TO THE GL" ALERT IS ONE EMAIL PER IMPORT** (owner,
  11/2026: "i imported and got a bunch of Not posted to the GL emails … roll
  this up into one email"; `notPostedEmail.ts`, words in `notPostedDigest.ts`,
  pinned by its test). A GL import is one request per FILE, so each import only
  STAGES its property's significant lines (`stageNotPosted`, `not-posted-pending`,
  deduped by content against `not-posted-emailed`); the Operating Statements
  page calls `POST …/not-posted/email` once the last file lands and
  `sendNotPostedDigest` mails every staged property as ONE message to Marie, cc
  Drew — biggest dollars first. A tab closed mid-import is caught by the daily
  cron `/api/cron/not-posted` (13:15 UTC), which sends entries over 30 minutes old.
- **DEBT THAT IS SCHEDULED BUT NOT POSTED IS FILLED IN, STILL MARKED**
  (owner: "its just misleading to look at the income when we know theres
  debt"). `markMissingDebt` puts the Debt Tracker's payment for the month on
  the unposted debt lines — interest on the interest line, principal on the
  amortization line (`mortgageSplitsFor`, `anticipatedSplit`) — through
  `addAnticipated` (`compute.ts`), which re-totals the section and the ladder
  (`rollupsOf`), so Total Debt Service and Cash Flow After Debt Service carry
  it on the screen, the Excel and the PDF alike. The line keeps its finding
  (`expectedMissing.anticipated`): `marksPeriodUnposted` stays true, the cell
  shows the FIGURE on the amber fill with "NOT POSTED · EST." (Excel: bold
  italic amber + a note; PDF: amber figure with * and a key line), and it still
  counts as an Item to Investigate. A DISMISSED line gets no figure (the split
  is made across every unposted line first, so a dismissed share is not moved
  to its sibling). Only the selected month is filled — an earlier month that
  never posted stays out of YTD. Pinned by `debtAnticipated.test.ts`.
- **A FUND'S EXPORT IS ITS MEMBERS' GL** (`loadStatement` →
  `assembledGlConsolidated`, budget across the members): the single-month
  Excel/PDF read the fund SHELL alone, which holds only swept cash, so
  PNIPLX's September statement downloaded BLANK while the screen (which
  consolidates) was full.
- **A FUND SHELL UPLOAD CAN BE THE ROLL-UP — then that month is the shell
  ALONE** (`combineFundGls` / `rollupMonths` in `fundCombine.ts`; owner: "the
  JV III fund is like the roll up of the buildings"). Skyline exports the fund
  entity either as the shell (swept cash, fund debt) or consolidated with every
  building; summed with the buildings, the consolidated one doubled PJV3's
  September rent. A shell carrying RENT (`4230-*`) in a month is the roll-up
  for that month — judged month by month, and the drill-down drops the
  members' transactions for it. Every fund consolidation (statement page,
  downloads, reprojections, T-12, balance sheet, budget draft) reads it.
  Pinned by `fundCombine.test.ts`.
- **The ⚠ "not posted" mark: which CELL it belongs on lives in `flagRules`**
  (`marksPeriodUnposted` / `marksYtdUnposted`), shared by the statement page,
  the Excel export and the PDF. All three used to decide it themselves and all
  three were wrong the same way: a budget finding is YTD-scoped ("nothing
  posted all year") and yet painted the MONTHLY cell too, on a month that had
  budgeted nothing — Parking Lot Maintenance read `⚠ | 0` for July. **A month
  that budgeted nothing cannot be missing anything.** A DEBT finding is
  per-month by nature and still marks the month.
- **THE RENT-ROLL CHECK MUST NAME WHICH RENT-ROLL COLUMN IT IS CHECKING**
  (`basisForLine` / `RentCheckBasis` in `rentCheck.ts`). The Skyline rent roll
  bills FOUR things per suite, in four columns — **BASE RENT**, **OPERATING
  EXPENSE** (CAM), **REAL ESTATE TAX** and **OTHER EXPENSE** — and the statement
  has a reimbursement line for each. Every line was being checked against BASE
  RENT. 4500's July Common Area is the worked example: the GL billed $30,030 of
  CAM, the rent roll's OPERATING EXPENSE column says **$30,030 exactly**, and
  the table reported a **$109,301 "billing variance"** plus three NOT BILLED
  pills — because it had compared against $139,331 of base rent. A month that
  ties to the dollar read as the worst billing failure in the portfolio.
  - The map: `4230` → base, `4910`/`4901` → cam, `4920` → ret, `4930`
    (Insurance) → other. **The LABEL is read before the mask**, because the
    masks overlap — Electric is `4710-*,4910-8503` and 4910 is the CAM family.
    `4910-8503` is the ELECTRIC sub-account and is excluded from CAM explicitly;
    the CAM sub-accounts in use are `-0000`, `-8501`, `-8502`, `-8506`.
  - **NULL IS THE IMPORTANT ANSWER.** Electric reimbursement, condo fees,
    percentage rents and the 8502 service-centre lines are billed per suite and
    NONE of them is a rent-roll column, so there is nothing to reconcile
    against. Those lines now show the per-tenant GL summary instead of a table
    asserting a variance it cannot support — which is what they did before,
    against base rent.
  - **The rent roll has NO INSURANCE COLUMN**, so an insurance line is checked
    against OTHER EXPENSE, Skyline's catch-all. That is a real approximation
    and the footnote says so; do not present its difference as a billing error.
  - The column, the KPI tile and the hover all carry `BASIS_LABEL` ("Rent roll
    · CAM"), because a table that does not say which column it compared is how
    this went unnoticed.
- **A "TIES" MARK GOES ONE PER VIEW, NEVER ONE PER ROW OF A LONG LIST**
  (`tiesTone` in `Pill.tsx` — deliberately the SAME green the rent check's TIES
  pill uses, because it is the same claim). A green pill on 66 of 67 tenant
  rows makes the eye filter 66 greens to find the one red, which is exactly why
  the monthly-statements roster has NO ties-out column and flags only the
  exception — do not "improve" that. A single mark at the top of a statement is
  the opposite case: there is one of it, it costs nothing, and it answers a
  question you would otherwise leave the page to ask.
  The worked example is **GL TIES** on the statement header: `reconcileGl` runs
  each account's monthly nets against the ending balance the file reports, and
  it was computed on UPLOAD and then surfaced only on the cross-property Review
  — so the page you work in all month never said whether its own numbers hang
  together. **A file with no ending balances to check against shows NOTHING**,
  not a green pill: "not checkable" is not "fine".
  **It is judged PER UPLOADED FILE (`reconcileGlFiles` in `glAssemble.ts`),
  never on the stitched ledger.** The composite takes its opening balances from
  the earliest upload and its closing balances from the furthest-reaching one,
  and those are not on the same basis — an August-only Skyline GL opens its P&L
  accounts at zero, not at their Jan–Jul total — so a Jan–Jul upload plus an
  August one read **"48 DON'T TIE"** at 4500 on files that each tied on upload.
  Only files still contributing a month are judged, so a bad upload a later
  re-upload replaced does not keep the pill red. The checklist email's "GL
  doesn't reconcile" note reads the same function.
- **THE HEADER CARRIES ONE NUMBER: "Items to Investigate", AND IT TICKS DOWN.**
  It counts the lines still carrying a "?" and is recomputed from the SAME
  `dismissedFlags` state the mark itself reads, so dismissing one drops the
  count with no refetch — which is the whole point: how much is left to do on
  this property, right now. Clicking it filters the statement to those lines.
  `carriesInvestigateMark` is the ONE predicate behind the mark, the count and
  the filter; before it, the header counted **Lines Favorable / Lines
  Unfavorable** — lines whose VARIANCE cleared a threshold, which is a
  different question and not one anyone acts on. 1100's July read `0 / 0`, and
  a favorable-variance count is not a to-do list in any case. `varianceCounts`
  and `lineMatchesClass` went with them rather than being left to rot.
  **A NOT-POSTED KNOWN OBLIGATION COUNTS AS AN ITEM** (taxes, insurance, the
  management fee, a scheduled mortgage payment reading $0). It was excluded
  because it carries its own ⚠ rather than a "?", which meant the to-do count
  skipped the likeliest real error on the page. It counts only where the ⚠ is
  actually drawn for the month in view (`showsUnposted`), carries a red `!` to
  dismiss it, and a dismissal clears the ⚠, the count and the "Debt service not
  posted" banner alike. In the Review, DEBT is asked for EVERY month (the lender
  schedules each payment — a June mortgage never posted used to vanish once
  July's posted); the budget-based three stay latest-month, because they are
  judged year to date and asking every month would repeat one finding.
- **A TENANT NOT BILLED WHAT THEIR LEASE SAYS IS A THIRD KIND OF FINDING, AND
  IT IS INVISIBLE TO EVERY TREND CHECK** (`billingFlagReason` /
  `runRentCheck` in `rentCheckRun.ts`). The same wrong amount posts every
  month, so the GL agrees with last month AND with last year — which is exactly
  how a lease that was never keyed survives a year of statements.
  - **All three consumers call ONE runner.** The statement's "?", the Review /
    emailed checklist, and the drill-down table go through `runRentCheck`; the
    modal's route is a thin wrapper over it. A mark that disagreed with the
    table it opens would be worse than no mark.
  - **WHEN EVERY SUITE TIES IT SAYS NOTHING** — the first test. Otherwise the
    reason NAMES them, worst first: *"3 suites do not tie to the rent roll's
    CAM column: Wawa (not billed $7,917), Lafayette Hill Cleaners (short
    $2,445)…"*. Four names in the statement's hover; **twelve on the
    checklist** (`BILLING_NAMES_ON_CHECKLIST`), because that reader has the
    spreadsheet open and a name they must look up is a trip they should not make.
  - **It is NOT put through the seasonal / variance trend filter.** It is
    evidence, not a signal, and it carries its own floor — `FLAG_MIN_DOLLARS`
    on the TOTAL untied dollars, not per suite, so a rate change that left nine
    suites $60 short each surfaces where a per-suite test would never see it.
    In `review.ts` the trend floor gates the TREND half of a month only.
  - **The Review runs it over EVERY month, not just the ones pass 1 flagged.**
    Restricting it to `flaggedPeriods` would miss precisely the case it exists
    for. Cost is bounded: ≤4 lines per property have a rent-roll column at all,
    and `loadRentCheckShared` reads the rent roll and tenant directory ONCE for
    the whole sweep.
  - **On the checklist it is its own kind, `BILLING`, and a note never
    displaces it.** MISSING and BILLING are errors of FACT and sort above
    REVIEW, a judgement call — $470 of billing error leads $27,758 of variance.
    Where a month has both, `whatToCheck` shows the tenants AND the note.
  - The check never fails the statement or the review: no rent roll imported,
    or anything thrown, and it simply does not run.
- **A CASH-BASIS PROPERTY IS NEVER BILLING-CHECKED** (owner, 12/9/26: 8200
  Trust #4 read "Four Seasons Diner not billed $18,750" — "8200 is a cash basis
  property. The revenue will not be recognized until paid"). `CASH_BASIS_PROPERTIES`
  in `rentCheckRun.ts` (8200): its GL shows what was PAID, so it is never
  judged against the rent roll; the drill-down table still lists the suites.
- **ONLY MONEY ON A VACANT SUITE IS A BILLING FLAG** (owner, 12/9/26:
  "definitely note like differences but not sure we need to call it out as a
  flag … since we take care of that elsewhere"; "the unexpected in vacancy is a
  good call out"). `billingFlagReason` flags `unexpected` alone — billed on a
  suite the roll shows vacant or does not carry ("Billed on vacant"). A charge the roll does not price on an OCCUPIED suite (Petroski renting 7010-210 storage at $750 since 2/2026) is a difference, noted, not flagged. A tenant
  billed SHORT or NOT AT ALL is noted in the line's drill-down (the SHORT /
  NOT BILLED pills), never a flag; over was dropped earlier.
- **A QUARTERLY-BILLED TENANT IS NOT CHECKED AGAINST THE ROLL'S MONTHLY
  COLUMNS** (owner, 12/2026: Wawa at 9510 read "unexpected $16,567" on April's
  Common Area — "wawa is billed quarterly since they have their own quarterly
  CAM rec"; `isQuarterlyCharge` in `lib/cam/retail/quarterly.ts`, by unit or by
  name on the parent property). `billingFlagReason` leaves it out; its quarter
  posts as one charge off the quarterly rec.
- **A NEW LEASE BILLED BEFORE THE ROLL CAUGHT UP IS NOT A FLAG** (Marie,
  12/2026: 9510-428 Boostin' Bowls billed from July, first on the August roll;
  `leasedNext` in `runRentCheck`): a suite billed this month that the NEXT
  month's roll shows occupied is a lease starting, not money on a vacant suite.
- **9510's HOUSE TAX (3051 Edmonds Rd, 6410-8501) IS ITS OWN NON-REIMBURSABLE
  LINE** — "House Taxes (3051 Edmonds Rd)" — not on the reimbursable Real
  Estate Taxes line (6410-*), which is the centre's (6410-8502) and feeds the
  tenants' RET pool (Marie, 12/2026). Named so it is not a prepaid / Budget
  Inputs RET line.
- **THE BILLING CHECK RUNS ON REVENUE / REIMBURSEMENT LINES ONLY** (12/9/26:
  Spectrum Control 4080-401 read "not billed $2,330" every month while Skyline
  billed it monthly). `basisForLine` reads the LABEL first, so the EXPENSE
  line "Real Estate Taxes" (Reimbursable Expenses) was checked against the rent
  roll's RE tax column too — it carries no tenant charges, so every NNN suite
  read "not billed". The statement route and the Review now take only
  sections with role `revenue` / `reimbursement`. A suite billed MORE than
  the roll is not flagged (owner: "some tenants overpay … we keep track of the
  credits") — only not billed, short, or a suite the roll does not carry.
- **THE 12/9/26 RULE AUDIT — classes of wrong flag removed** (owner: "im
  finding a lot of flags that are wrong"; pinned by `auditRules.test.ts` /
  `prepaidCheck.test.ts`): the billing check judges a month only where a rent
  roll carrying the property is dated that month or the one before
  (`checkableProperties`; January only by its own) — `rollAsOf` falls back to
  the EARLIEST roll for a month before any snapshot, so escalations read as
  "short" and departed tenants "unexpected"; year-end recon true-ups (YEC / RER
  / YEI, "Year End … Adjustment") are not monthly billing
  (`YEAR_END_ADJUSTMENT`); debt counts as posted on ANY non-revenue interest /
  mortgage / principal line, and a payment booked a month early (YTD ≥ the
  schedule) is not missing; "paid twice" needs the same DESCRIPTION too (a
  check number pays several bills); a missing bill is never judged in the
  latest month; a $0 RET / insurance line whose sibling carries the month is
  not missing; an EMPTY prepaid is not "not amortized"; a credit-balance
  prepaid is ONE finding, not two; the bill calendar counts a payment up to
  four months EARLY (discount windows), skips a kind the property never pays
  (no prepaid, no expense all year — the tenant pays it), and takes an opening
  prepaid as an early-year bill paid in December. Second pass: no trend "?" on
  the management fee (it follows revenue) or on insurance / RET (the prepaid
  check judges them — only a month at 1.8× its run, "expensed and amortized
  both?", remains); a salary line's jump under 1.6× its run is a third
  payroll, not a flag; a line settled at a new level is not "jumped" every
  month after (`establishedLevel` in `trendFlags`); a $0 management fee line
  whose sibling fee line carries the month is not missing; a payroll posted as
  one charge for its invoice total, or two payrolls posted as one entry, count
  as posted. **THE BILL CALENDAR IS A "?" AND STANDS DOWN ON EVIDENCE OF
  PAYMENT** (owner, 12/9/26: Bensalem school bills at 2300 / 4060 / 4080 read
  "nothing was paid" — "is this saying you think we didnt pay our tax bill?"):
  where a bill posted (a lender's escrow, a fund, another account) can't be
  known from the calendar, so it is skipped when the kind's lines carry half
  their year-to-date share of the year's bills, or the prepaid still holds
  40% of the bill; otherwise it is a To Look At "Worth confirming it was paid",
  never a "!". **Bensalem's tax bills are paid by LIBERTY BANK out of the
  loan escrow** (owner, 12/9/26; the bills sit in "Sent to Liberty" under
  `Data\Shared\Real Estate Tax\<year>\…\Bensalem County Taxes`), so no
  payment posts to those properties' books: `TAXES_PAID_FROM_ESCROW` in
  `billCalendarLoad.ts` takes their tax bills off the calendar — insurance is
  still checked — Liberty's notes escrow ONLY real estate taxes + flood
  insurance, so property insurance is paid directly everywhere. The Debt
  Tracker's five Liberty loans carry their note / allonge terms (maturity,
  prepayment fee by loan year, covenants) in their notes (12/2026); JV III
  and NI LLC MATURE 4/1/2028 per the Seventh Allonges. **Each code-managed loan's
  DOCUMENT TERMS are `LOAN_TERMS` in `lib/debt/terms.ts`** (owner, 12/2026:
  "so each loan is more thorough with the terms and we can keep better
  management"; pure, pinned by `terms.test.ts`): loan #, note / first payment,
  rate (ARM terms in words), escrow, prepayment fee by loan year
  (`prepayOn` / `nextPrepayChange`), late charge, default rate, recourse,
  guarantors, covenants, key dates and the share-drive folder. The loan's
  window shows a Loan Terms section (the fee TODAY and when it steps) and the
  tracker a **Key Dates · Next 24 Months** card (`upcomingDates`: maturities,
  fee steps, excess-cash-flow reports, rate resets). A new managed loan gets
  its entry there (the test fails without one). Per Tanya's 2026 Real Estate Tax Billings Summary (owner,
  12/2026): Liberty pays JV III, NI LLC (incl. Kor Center), 2300, AND in
  Philadelphia 4500 and 7010; 0900 and the JV III condo are paid by CHECK, so
  their bills are looked for. The summary's due / pay-month notes may be
  stale (owner) — the budget's bill months were NOT moved off it.
- **A REVENUE LINE UNDER BUDGET IS NOT FLAGGED — ONLY A SUITE THAT DOES NOT
  TIE** (owner, 12/2026: a CAM line read "?" for $4,490 under budget while every
  suite tied to the rent roll — "theres no real value in me knowing were below
  budget when thats speculative … what there is value in is knowing that
  something is definitely off"). The budget's revenue is leasing ASSUMPTIONS, so
  `revenueShortfallReason` (and the Review's revenue pass, the `shortfall` flag
  kind) was removed. A lease-billed line is judged by the rent-roll check alone:
  a suite off the roll is the red "!" (BILLING); tying is the answer. Don't
  bring a budget-only revenue flag back.
- **RENT IS JUDGED BY THE RENT ROLL, NOT BY LAST YEAR — EXCEPT AN EXTREME
  SWING** (owner, 12/2026: "with rents that is going to happen since tenancy
  changes and there are escalations … sometimes it is good to compare to this
  period last year for extreme outliers"). In `seasonalTrendFlags`: a revenue /
  reimbursement line the rent roll bills (`basisForLine`) carries NO trend "?"
  — its billing check is the "!" — and no revenue line is flagged for ordinary
  year-over-year movement. Only `extremeYoyReason` survives on revenue: $5,000+
  AND half the line or more against the same month last year
  (`EXTREME_YOY_DOLLARS` / `EXTREME_YOY_SHARE`). Callers pass the same month
  last year as the 8th argument.
- **THE CHECKLIST LEADS WITH THE TOP PRIORITIES, ONE ROW PER ISSUE** (owner,
  12/2026: "its not practical to go through 1300 lines … just call out the most
  important stuff"; `groupIssues` / `topIssues` in `flagTier.ts`). A problem
  repeated every month (a suite billed wrong all year, a tax entry never
  booked) is ONE issue — its months ("Jan–Oct (10 mo)") and the dollars across
  them. The workbook (`reviewWorkbook.ts`, downloaded and emailed) opens on
  **Top Priorities** (the 25 issues most worth the time — summed dollars ×
  confidence, known errors ×1.5), then **All Issues** (each once, by property),
  then **Month Detail** (the old month-by-month list, for reference). Flags to
  Investigate's Worth Your Time gives an issue one of its ten slots. **The kept
  sweep carries `REVIEW_RULES_VERSION`** (`flagStore.ts`): a sweep kept under
  older rules is never served — bump it whenever what gets flagged changes, or
  the download keeps reading the old list.
- **SOME LINES ARE LEFT TO FLUCTUATE — NO COMPARISON "?"** (owner, 12/2026,
  trimming the Items to Resolve checklist; `isVolatileLine` in `flagRules.ts`):
  Legal & Accounting (moves with leasing), utilities (Utilities, Electric,
  Water & Sewer, gas — usage and season), General & Administrative / Other G&A /
  G&A Clearing and Marketing (mostly the Allocated Expenses) carry NO trend "?"
  (jumped / dropped / same month last year). **Building and parking lot
  maintenance** (`isAsNeededMaintenance` — "doesnt follow a standard amount")
  carry none either, whatever the size (a big invoice is still "Capital?"), and **snow** carries none in season ("snow
  is unpredictable"; a snow charge outside Nov–Mar is still a miscode "?"). Their GL-detail findings
  (miscoded, paid twice, capital?) still show. **Maintenance lines are never
  held to the same month last year** — only the jump against their own run.
  **A line the rent roll bills is never compared to last year at all** — not
  even the extreme swing (1500 leased up: "this is good that its a lot
  higher!"); its rent-roll check is the test. A revenue line the roll does not
  bill keeps the extreme-swing "?". **A miscode already RECLASSED is cleared**
  (`codingChecks.ts`): the line it landed on carrying a credit for the same
  money, that month or later (one lump or one per charge), drops the "Likely
  miscoded" finding. Pinned by `flagRules.test.ts` / `codingChecks.test.ts`.
- **AN ESTABLISHED NEW LEVEL IS NOT FLAGGED AGAINST LAST YEAR** (owner,
  12/2026, 1100's landscaping: "that Hampton Property Maintenance charge existed
  in October, September, August … clearly the new contract"). `establishedLevel`
  in `trends.ts`: this month within 15% of the three before it, and those three
  steady, drops the same-month-last-year reason — the months the change first
  landed were flagged; a one-off against a steady run still is.
- **THE MARKS ARE SOLID** (`FlagMark` on the statement; owner: "a little
  faint"): a filled red "!" / ORANGE "?" disc (`--c-ea580c` — owner: the ? "can be orange" and the ! "can be red"; the amber read brown beside the red) with a white glyph, 18px, the
  reasons in a `HoverCard` (never a native tooltip), a click dismisses.
- **A "?" SAYS WHAT IT SAW, WITH THE FIGURES** (owner: "more intuitive and
  advanced and specific … so i dont get overwhelmed … unless its a real area of
  concern"). `trendFlags` reads "Jumped: $28,350 vs ~$590 a month before",
  "1 charge this month vs 2 every month before — a bill missing?",
  "$3,000 vs $1,000 the same month last year" — never "amount differs sharply".
- **THE GL DETAIL IS READ FOR MISCODING, AN EMPTY RECURRING LINE AND CAPITAL**
  (`codingChecks.ts` pure, pinned by its test; `codingChecksLoad.ts` keeps the
  result per GL upload + budget in `financials-coding-checks`, so a statement
  reads the transactions only after an import; owner: "all of parking lot
  cleaning for 2300 was coded to parking lot maintenance by mistake … can you be
  smart enough to spot that miscoding … before november comes"). Three findings,
  expense lines only (not capital):
  - **moved** — a vendor that bills one line month after month (3+ months, 75%
    of its months on that line — read off LAST YEAR, else this year's earlier
    months) posts about its usual amount (60–150%) to a DIFFERENT line and
    nothing to its own that month. On the destination line, from the FIRST
    month it happens: "Sharp Sweeping $850 posted to 6360-8502 Parking Lot
    Maintenance — last year it billed Parking Lot Cleaning every month … Likely
    miscoded". A red "!" (To Fix) when the line it belongs on has nothing posted
    this year, else a "?". An extra charge billed beside the usual one, or a
    different amount (different work), is not a move.
  - **unposted** — budgeted in 70%+ of the months (3+), $500+ to date, $0 posted
    all year (taxes / insurance / the fee have their own not-posted finding). It
    says where the charges went when the vendor trail shows it (a "!"), else
    that last year's vendor posted nowhere this year, else a vendor this year
    posting ~the budget's monthly amount to another line, else to check whether
    the service stopped.
  - **capitalize** — one invoice on a repair / maintenance line of $10,000+, or
    $5,000+ when it reads like a replacement / install (roof, paving, RTU,
    build-out…), and not a contract billing that much every month: "Should this
    be capitalized? …" (a "?"; on a recoverable line it says it inflates CAM).
    **An invoice already moved off the line is not asked about** (Randy,
    12/2026: 9510's $121,000 HDL invoice "reclassed. Half to 1430 and half to
    1440"): credits on the line from its month on that add back to it — one,
    or a split of up to three (`sumsTo`) — clear it.
  - **duplicate** — the same vendor, amount ($250+) and account twice: the same
    invoice # (a "!") or within three days (a "?"), with no reversal and not an
    amount the vendor bills every month. Expense and capital accounts.
  - **missing-bill** — a vendor that billed a line every month (3 straight, 90%
    of its months, both years) with nothing from it anywhere one month; not
    snow or grounds lines; skipped when the next month caught it up; and when
    4+ regular vendors miss the same month it reads as a month not posted yet,
    so none are flagged (`MISSING_MONTH_CAP`).
  - **price-change** — a flat fee (one posting a month, the same amount 3+
    months, across the year boundary) that moved 5% / $50+: "Sharp Sweeping
    went from $850 to $1,020/mo in Jan (+20%, ~$2,040 a year)".
  - **payroll** — EVERY SAVED PAYROLL IS LOOKED FOR IN THE GL (owner, 12/2026:
    "4500 maintenance salaries looks like its missing the second pay period …
    tell me if we missed a pay period"; `payrollPosting.ts`, pinned by its
    test). The Payroll Invoicer saves each payroll's per-property invoice
    (number, total, lines by account); `propertyPayrolls` reads them (newest
    save per pay date) and each is found by its INVOICE NUMBER in a charge's
    ref / description (claimed first, for every payroll), else its largest
    line's amount on that account within a month of the pay date — one charge
    per payroll, never a charge naming another payroll's invoice. Not found:
    "Payroll not posted: the Nov 20 payroll (invoice PR…, $1,950) isn't in
    the GL — Nov shows 1 of 2 payrolls (Nov 6 posted)", on the salary line it
    lands on — a "!" for an earlier month, a "?" for the month in view. The
    newest month with NO payroll posted is not flagged (not entered yet). Not
    on fund shells.
  - A **move between a recoverable and a non-recoverable line** says what it
    does to CAM ("keeps $1,200 to date out of what tenants reimburse") and is a
    "!". No "wrong property" check — the properties share vendors (owner).
  Every finding carries a `sig` (its pattern). **A dismissal teaches**: dismiss
  it on its line and month and the same pattern is not flagged again
  (`withoutDismissed` in the loader). **One pattern is one item** on the list:
  a vendor miscoded all year folds into its months and dollars in all
  (`flagItems`). The statement route and the Review both read it; Flags to
  Investigate lists them as **Miscoded?**, **Nothing posted**, **Capital?**,
  **Paid twice?**, **Missing bill?**, **Price change**, each with its own
  to-do (`CHECK_TODO`). A fund shell is skipped in the Review (its buildings
  are reviewed as themselves).
- **AUTO-EXPLAIN STARTS FROM THE GL-DETAIL FINDINGS, ON THE RIGHT MONTH**
  (owner: "i thought we were going to auto explain flagged lines upon
  import … now that you have it more specific"). The analyze route reads
  `loadCodingFindings` for the month, explains every line carrying one (even a
  single-charge line), hands the model `glDetailFindings` (verified — name the
  vendor, amounts, months, account and the exact fix), and never lets the model
  answer NONE on such a line (only a person dismisses it). The month is
  `lastPlMonth` — the import asked for the file's last month, and a YTD file
  with a 12/31 accrual reached December, so it explained an empty December.
- **AI NOTES FROM BEFORE THE 12/9/26 RULE AUDIT READ AS ABSENT** (`AI_NOTES_VALID_FROM` in `statementStore.ts`; owner: a note said "9 suites do not tie" beside a drill-down showing 3): they explained flags under rules since corrected. Auto-explain writes them again; a person's note is kept.
- **AN AI NOTE KNOWS THE FIGURE IT EXPLAINED** (12/3/26; owner: "audit … data that might not have updated from the updated GLs"). Auto-explain stamps each note — and each "nothing to do" dismissal — with the line's month actual (`basis`). Once the line moves $1+ (a month posted in two passes, a GL re-imported whole) the note is STALE: not shown on the statement, the exports or Flags to Investigate (`dropStaleAiNotes`), and rewritten by the next auto-explain (which no longer skips it); a stale auto-dismissal is restored (`restoreStaleAutoDismissals`). A person's note or dismissal never goes stale. Notes written in the broken import's window (12/3/26 17:00–20:20 UTC, before `basis`) read as absent (`BROKEN_IMPORT_WINDOW`). Pinned by `staleNotes.test.ts`.
- **NOTHING IS "NOT POSTED" BEFORE IT IS DUE** (12/3/26: Marie was emailed November and December lines as not posted off a YTD file run in early December). `collectNotPosted` (the import's digest, the weekly alert, the dashboard) and the Review (Flags to Investigate, Randy's list, the checklist) judge each property only through `expectedPostedThroughFor` — the 20th rule, quarter ends for the land — never the file's last month.
- **FLAGS TO INVESTIGATE FILTERS BY TYPE** (owner, 12/2026: "sometimes the same
  error type is one solution across all properties"): a type select beside the
  tabs (Prepaid, Billed on vacant, Paid twice? …, each with its count, most common
  first) narrows Worth Your Time, To Fix and To Look At — and the tiles — to that
  kind across every property, still banded by property.
- **FLAGS TO INVESTIGATE OPENS ON "WORTH YOUR TIME"** (owner: "so i dont get
  overwhelmed … unless its a real area of concern"; "im going to give randy
  all these things … i dont want to waste his time"; `worthYourTime` in
  `flagTier.ts`): the ten items across every property most worth the time —
  dollars × how sure the finding is (`CONFIDENCE`: debt / not posted / billing
  1, a double-pay 0.9, a miscode 0.8 … a trend 0.25), known errors ×1.5, under
  $500 never — one table, each row led by its property. To Fix and To Look At
  hold everything else.
- **THE LEASE TERM IS IN THE HOVER, NOT IN COLUMNS**, and the CAVEATS NAME THE
  DATE. On most rows the lease spans the whole window, so two date columns
  would be noise beside seven others; it decides the rows carrying a pill,
  which is where someone hovers. *"Lease starts 07/15/2026, inside this window
  — the real charge is prorated"* beats "starts or ends inside this window",
  which left the reader to find out which end and when. **Rent still posting
  after a lease ENDED is its own finding** — it read `UNEXPECTED` and said
  nothing, indistinguishable from a charge on the wrong suite, and it does NOT
  require the roll to have marked the suite vacant (a tenant can be gone and
  the suite not yet re-flagged). The mirror too: a lease that has not STARTED
  is owed nothing, so its $0 is not a missed bill.
- **A LINE-DETAIL MODAL SHOWS THE SUITE TABLE OR THE TRANSACTION LIST, NOT
  BOTH.** On a rent or CAM line the two ARE the same data: rent posts one
  charge per suite a month, so the raw GL list under the suite table repeated
  it row for row — same eight tenants, same eight amounts, stacked. The suite
  table wins because it carries the rent roll and open A/R beside the charge.
  The list stays only where it adds something: a suite billed more than once in
  the window (`summarizes`, which is YTD scope by construction) or a charge
  naming NO suite, which the suite table cannot show. Its **Ref** was the one
  column the suite table lacked, so `refByUnit` carries it up — populated only
  where a suite has exactly one charge, since two charges have no single ref.
  The same `summarizes` rule already governed the per-tenant summary ABOVE the
  list; this is it applied in the other direction.
- **The ▲ "driver" mark in the GL drill-down must STAND OUT, not just be big**
  (`drivers.ts`). It tested share alone — a third of the line, or a fifth once
  there were three transactions — but N roughly-equal charges are each 1/N of
  the line, so any set of five or fewer marked EVERY row. Four monthly
  landscaping invoices within 1% of each other lit up entirely. A driver is now
  a meaningful slice AND at least 1.8× the median of the OTHER charges, so a
  recurring series marks nothing. A lone transaction is never marked — it is
  trivially 100% of its line.
- **NOTHING POSTED IS NOT A FAVORABLE VARIANCE** (`nothingPosted`). A $0 actual
  makes the variance exactly the budget and the percentage exactly 100% — by
  arithmetic, not performance — and it rendered as a GREEN "+100.0%", which
  reads as money saved. 9510's July showed three in one section: Insurance 0 vs
  653, Real Estate Taxes 0 vs 1,391, Building Maintenance 1 vs 200 at +99.5%.
  The figure stays (0 against a $653 budget is worth seeing) but loses the green
  and never counts as a "favorable line"; whatever is really going on is already
  said by the ⚠ / ✅ marker in the actual column.
- **THERE IS NO "✓ paid <month>" MARK** (owner, 12/2026, on a November
  statement reading "paid Apr" on Parking Lot Cleaning and "paid Oct" on
  Maintenance Salaries: "paying april parking lot cleaning has no impact on
  novembers … lets remove all the paid flags"). It claimed a $0 month was
  covered because the year's budget was already spent — on a monthly cost that
  only means the line ran over. `fullyFundedYtd` is always null (kept on the
  type for the export rows); `paidMonth.ts` is gone. A $0 month reads as $0.
- **The auto-explain status line says NOTHING on success.** "Explained 9 of 18
  flagged lines · 9 had nothing to investigate" tallies what is already on the
  screen — the notes appeared and nine "?" went away. A run that did nothing
  still has to say why, or it reads as broken.
- **The red/green VARIANCE TINT needs real dollars on the percent route.**
  `cellFlag` fired on `dollar OR percent`, so at the default 10% and a $500
  floor it caught Electric at $689 on a $4,080 budget — true, and not worth a
  red cell. Five of ten rows tinted leaves the eye nowhere to land. `dollar`
  ($5,000) still fires on its own; the PERCENT route now also has to clear
  `LOOSE_FLAG_MIN_DOLLARS`, the same $1,500 an as-needed line is held to.
- **AI work in progress shows `AnalyzingBar`** (`app/components/ai/AiKit.tsx`),
  not a disabled button reading "Analyzing…". Same visual language as
  `ThinkingCard` — twinkling sparkle, shimmer text, pulsing dots — so AI work
  looks like AI work wherever it runs. DETERMINATE with `done`/`total` (the
  cross-property run knows its steps, and names the property being read) and an
  indeterminate sweep without them (one property is one opaque call). Used by
  Flags to Investigate's "Auto-explain all" and the statement page's
  "Auto-explain flagged lines".
- **`countAnomaly` is deliberately NOT gated.** It has no dollar floor, but it
  is inert on both "?" paths (both call `trendFlags` with an empty counts array);
  it only feeds auto-explain's written notes, where a missed or doubled bill is
  worth mentioning whatever the amount.

# NNN Quote — Harry quotes a vacant suite's all-in rent

`/financials/budgets/nnn-quote` (sidebar CAM → NNN Quote; Harry, Drew,
Alison, admin — `nnn-quote` nav key; owner, 11/2026: "select the suite, input
the base rent … populate est CAM, INS, RET … find the 'all in' number"; "right
now he comes to me and asks me what NNNs would be for a specific space").
Pick a centre (the viewer's `budgetScope`) and a suite (vacant first), type the
base rent $/SF/yr; CAM, insurance and taxes are the BUDGET YEAR's recoverable
pools × the suite's SF ÷ the GLA — the budget draft's own "NNN / SF" tile
(`reimbursementEstimate.pools`, the draft's GLA) — plus the CAM admin fee most
of the centre's leases carry (`typicalAdminFee` over `RETAIL_CONFIG_SEED`,
editable). A new lease's own terms (cap, exclusion, stipulated share) are not
applied. Copy Quote puts the lines and the all-in on the clipboard. **NNN Over
the Years** (owner: "so he can talk to them about the trends … some
properties theyve come down"): each reconciled year's actual pools
(`loadRetailRecon`) and the frozen years before it (`RETAIL_EXPENSE_HISTORY`),
THIS year on its REPROJECTION (the draft's basis pools, `basisPools` on the
estimate — owner: "for 2026 can you pull reprojections … almost a full years
expenses in"), then the budget year — every year per SF of TODAY'S GLA, so the change is the
cost. **A current tenant's suite starts from THEIR rent and admin fee**
(owner: "pull their current base rent but allow user to override"): the rent
roll's base rent $/SF and the unit page's CAM admin fee, both typeable, a
"Current $x" / "Lease x%" link puts them back; a vacancy starts blank at the
centre's typical fee. **Parkwood (7010) quotes by POT** (`poolParts` on the
draft's estimate): an office suite (a 7010O recon tenant, or suite 2xx) prices
off the office pool and office GLA, a retail suite off the retail — trend
included. The centre and suite are the HEADER'S pickers (`PageHeader`); Copy Quote is
an icon. The ASSISTANT quotes too (`nnn_quote`, `lib/assistant/nnnQuote.ts`,
for whoever opens the page): the same `loadNnnQuote` + `quoteNnn`, a suite by
number or tenant name. **Export → PDF for the tenant / Print** (`nnnQuotePdf.ts`, jsPDF in the
browser, the tenant statements' letterhead): tiles, the charges, NNN over the
years, the basis and "not an offer to lease". Only centres with CAM recons carry history (1100, 2300, 4500, 7010,
9510); 9000 is gross and says so. Math pure in `lib/leasing/nnnQuote.ts`
(pinned by its test), data in `nnnQuoteLoad.ts` (a centre's draft kept 15 min).

# Budget season — the Expenses step and leasing assumptions

- **Three expense lines are KEYED, not grown** (`lib/financials/budgets/expenseInputs.ts`,
  stored per budget-year + property in `expenseInputStore.ts`). Every other
  expense line is this year's forecast × the book's growth %.
  - **Real estate taxes** (Drew): default this year + 3% (`RET_DEFAULT_GROWTH_PCT`)
    in the months they post; an annual override is spread the same way.
  - **Insurance** (Drew): the renewal premium, annual, spread LIKE THIS YEAR
    (`spreadLike`) — a March lump stays a March lump. Grows with the book until keyed.
  - **Building maintenance** (Greg): twelve months.
  - **Every one of the three takes EITHER twelve months OR a total** — any
    month cell and the total are typeable, and whichever was typed last saves
    (`resolveKind`: typed months are taken as typed; an annual is spread like
    this year, maintenance evenly). A **Spread…** menu re-lays the current total
    (like last year, evenly, quarterly, twice a year, all in one month —
    `spreadPattern`) and the months can then be typed over. The Save / Accept /
    Reset buttons sit UNDER the line name, not in a trailing column: that column
    scrolled off the right edge and nobody could find where to key taxes.
  `expenseInputKindOf` matches EXPENSE sections only — the revenue side carries
  "Real Estate Taxes"/"Insurance" recovery lines with the same names.
- **REAL ESTATE TAXES ARE COMPUTED FROM PUBLIC RECORD** (`assessedTaxes.ts`,
  `ASSESSED_TAXES`): assessed value × each taxing body's millage, on the bill
  that body sends, in the month it is due — laid under the Budget Inputs store
  by `getExpenseInputs` as the `ret` input. **The computed figure WINS over
  anything stored before it shipped** (`COMPUTED_TAX_SINCE`,
  `isDeliberateOverride`): those entries were keyed against "this year + 3%",
  and they made 1100, 4500 and 5600 read ENTERED and 1500 read $0 (a $0
  accepted where no tax had posted beat a real $6,014 bill). Only a non-zero
  tax typed AFTER the cutoff overrides it — `withSeedComparison` then keeps
  the computed pill if it is the same figure, or reads an AMBER "Entered"
  whose hover says typed vs computed and the difference. ↺ just deletes the
  entry, so the line goes back to the computed figure (the old `seedCleared`
  is ignored). The model is JURISDICTION →
  BILLS → LEVIES (`Levy.mills`, `adopted`), and a property is PARCELS.
  - **Philadelphia** (source "Per city", in the ⓘ hover): the OPA's certified budget-year
    assessments from the city's open data (`assessments` on phl.carto.com —
    `phlQueryUrl` rebuilds the query); the six mailed Notices of Valuation
    matched it to the dollar (`notice`). 1.3998% (City 6.317 + School 7.681
    mills, unchanged since 2016), one bill — due March 31, budgeted in
    FEBRUARY because the 1% discount requires payment by the last day of
    February.
  - **Bucks** (source "Per county", in the ⓘ hover): values from the county's parcel layer
    (`Bucks_County_Parcels` on ArcGIS — `bucksParcelUrl`), rates from the
    county's 2026 millage sheet. County + township bill in APRIL, school in
    AUGUST (September where the Tax Tracker says 9/10). Bensalem 231.7815
    mills (the schedule's), Nockamixon 160.064.
  - **Montgomery** (source "Per county", in the ⓘ hover): values from the county's property
    records (`montcoParcelUrl`), whose own per-body tax estimate the figures
    reproduce exactly (9510: $34,727 on 2026 rates — pinned by the test);
    rates from the county's millage table. County + municipal bill in the
    Tax Tracker's month, school in SEPTEMBER.
  - **Outside Philadelphia values move only on APPEAL**, so otherwise only
    rates move. A rate not yet adopted for the budget year is the latest
    adopted + `RET_DEFAULT_GROWTH_PCT` (`adopted: false`), and the source says
    so — replace the mills when the body sets them. **EVERY BILL ASSUMES ITS
    EARLY-PAYMENT DISCOUNT** (`discountPct` on the jurisdiction; owner's
    call — "assume early payment discounts, just make note"): Bucks 2% (as
    the business parks' 2026 reassessment schedule does), Montgomery 2%,
    Philadelphia 1% (REAL — taken only when paid by the last day of
    February; the 2026 bills were paid in March, in full, so the February
    task `feb-phl-ret` reminds Drew to pay 1100 / 1500 / 5600 / 7200 / 7300 /
    8200 / 9200 and ask Liberty to pay 4500 / 7010 by then). The method text, footnote and the dialog's discount
    tile say so. Montgomery's bill months stay the Tax Tracker's; if a
    school discount window closes before September, move the month.
  - **The business parks were reassessed on appeal, effective 1/1/2026** (the
    owner's "Bucks County 2026 RET Reassessments" schedule: JV III $1,399,380
    → $603,580, NI LLC $3,244,570 → $1,978,890) — BILLED FROM 2027: Tanya's 2026 county /
    township bills were on the old values (Building 1 $431,120), and the owner
    confirmed the new values only came in for 2027, so no 2026 refund is owed. The county's records carry
    the new values, and every one matches the schedule (`schedule` on the
    parcel; pinned by the test, which also reproduces the schedule's Building
    1 tax of $40,597.78 at its rates less 2%). **The budget uses the
    SCHEDULE'S rates (27.45 / 23 / 181.3315), held flat, less 2%** (owner,
    10/2026: Buildings 1 / 2 / 4 "should be $40,598 / $42,594 / $53,909"):
    every Bensalem parcel, through `bensalem()` in `assessedTaxes.ts`. The
    county's 2026 sheet reads 29.65 / 23 / 188.9474, which +3% budgeted
    ~7% more; the owner's figures govern. **Kept again 12/22/26** after the 2026 audit
    showed the actual 2026 bills running ~4% higher (~$30,700 across the offices
    and Brookwood) — do not raise it as an error. Nockamixon (2070) still uses the
    county sheet's 29.65 + 3%.
  - **Hover the pill for the working; CLICK it for the trail**
    (`SourceBadge.tsx`). The dialog reads as the CALCULATION: three `StatPill`
    tiles — Assessed value × Millage (− the early-pay discount, its own tile, where one is taken) = the tax (`total` = the brand-bordered
    `.pill-total`) — then a Bills table (each bill's due month, its taxing
    bodies and their mills, an amber "2026 + 3%" pill on a rate not yet
    adopted), a Parcels table (prior / assessed / tax, an In CAM / Not in CAM
    pill), the sources as `btn sm` links, and a one-line footnote. It used to
    open on a paragraph of method text; the owner asked for it simpler and in
    the program's own KPI-tile language. Data: `source.formula`, `.bills`,
    `.footnote` on the input.
    It deliberately does NOT compare against the line's reprojection: most
    months' tax has not posted yet, so the reprojection understates the year
    and the comparison read a false DOESN'T TIE (owner removed it).
  - **Audited 9/28/26**: every coded value re-pulled from the city's open
    data, the Bucks parcel layer and Montgomery's property records — all 33
    parcels match; Montgomery's own per-body bill estimates are reproduced
    within $1 (rounding). 2040 KF Nockamixon and 2080 LKF Nock carry an RET
    line on their mapping but own no Bucks parcel and have no budget of
    record — holding partnerships around 2070's land — so they have no seed.
  - **Parcels**: Building 8 (4080) is TWO parcels (-002 and -002-015); Kor
    Center A/B/C SHARE one parcel (02-001-002-005) at 33/28/39 (`share`, the
    2026 budget's split); Brookwood (2300) is 1861 + 1847 Street Rd; 2070 is
    two Nockamixon parcels; 9820 is 120 + 122 N Spring Garden; the JV III
    condo is PIIICO (02-001-002-016 — its statement key; it was first seeded
    under a made-up 3610A that no budget reads). **8200 is the Four Seasons parcel only —
    McDonald's pays its own bill on 882047229.** 9840 (3044 Joshua Rd) is
    65-00-06280-00-9 (the Tax Tracker listed 9860's number for it; corrected 10/5/26).
    **9000 Butler & Main is three Ambler parcels** (01-00-00538-00-1 9 W Butler,
    01-00-02581-00-1 14-22 N Main, 01-00-02587-00-4 10 N Main — $592,530
    assessed; bought 9/3/2026), all `recoverable: false` since its tenants are
    gross; the county's 2026 estimate ($25,105) is reproduced within $1.
  - **2027 APPEAL DECISIONS** (Bucks Board of Assessment Appeals, 12/2/26,
    effective 1/1/2027; the owner sent the notices 12/7/26): Building 1
    178,730 → 168,000, Building 2 187,520 → 179,200, Building 6 483,450 →
    462,000, Building 8 649,000 → 616,000 (its lot 02-001-002-015 DENIED,
    45,080), 0900's 2-acre lot 45,520 → 27,700. Keyed with `appeal(present,
    next)` in `assessedTaxes.ts` (the 2026 value as prior, the decision named
    on the parcel); the county's records lag the decision. Buildings 4, 5, 7
    and Kor Center keep the 2026 schedule's values. Court appeal deadline
    1/4/2027. **The 2027 reassessments ARE the source** on those properties
    (`reassessed2027` on the parcel): the tax line's pill reads "2027
    reassessment", its title cites the decisions, and a tax stored for one of
    them before they were keyed (`REASSESSED_2027_SINCE`) gives way to the new
    figure (`isDeliberateOverride(stored, seed)`); one typed after stands.
  - **A parcel NOT in CAM** (`recoverable: false`) is taken out of the RET
    recovery pool in draft.ts (`nonRecoverable`, budget AND this year's
    basis) — ALWAYS, even after the taxes are typed over. **4500 Gray's Ferry:
    ONLY the shopping centre (882051606) is in CAM** — proven: the 2025
    recon's RET pool ($159,405) is that parcel's 2025 tax, and Clear Channel's
    flat $3,017 is the billboard parcel's ($215,500). The rear parcel and the
    billboard are on the line, out of the pool. **The rear parcel (874545940)
    was reassessed for 2027**: $14,277.96 of tax before the discount, which is
    $1,020,000 × 1.3998% to the cent (the owner quoted $1,010,000, so confirm on
    the notice). The city's open data still reads $1,642,900.
  - **0800 Bellmawr and 0300 Airport Interplex Two are NOT budgeted** (owner),
    so they have no tax seed and none is owed — do not flag them as gaps.
- **Keying a figure IS completing it.** A saved input ticks its contribution
  on the Expenses step (`deriveContributions`' `entered` map); there is no
  separate tick to remember.
- **EVERY SECTION OF THE DRAFT PAGE HAS ONE HEADER, OUTSIDE ITS CARD** (owner, 12/17/26: "make sure the section headers are consistent … revenues is out of the card but CAM Estimates by Tenant is inside the box"; "its very long and busy"; `SectionHead.tsx`): the 14px caps title, a chevron where it collapses, an (i) for the how-to, a one-line muted summary while collapsed, a status in words, the actions on the right — never a title inside a box. Revenues, CAM Estimates by Tenant / by Property and the Recovery Check OPEN COLLAPSED (summary: imported when / today → year and the change / within range); Expenses & review is the grid and always open; Condo Fees opens on the condo's own tab, collapsed on a building's. **The estimates' sign-off is IN the header** (`EstimateSignoff`: "Not signed off" + Looks good — sign off / "Signed off by Drew · Dec 17" + Reopen); only problems and the recovery-line notes show inside the card. Display switches (PRS, not in yet; Revenue by Tenant's Show / Amounts / Leases) are ONE Display menu each; "To decide" shows only while a call is owed. A new section takes `SectionHead`.
- **THE KPI ROW CARRIES NNN / SF** (`BudgetKpis`, between Operating
  expenses and NOI; owner: "how much each tenant will pay in addition to their
  base rent"): the budget's recoverable pools (`reimbursementEstimate.pools` —
  CAM, INS, RET, non-CAM parcels already out) ÷ the building's rentable SF,
  the sub-line JUST "CAM $x · RET $y · INS $z" (owner — no SF, no caveats).
  An office building's tile reads "Op Ex + RET / SF" (its INS is inside CAM).
  Property tabs only — never a roll-up.
- **ONE MASTER BUDGET PAGE** — `/financials/budgets/draft` is where Drew,
  Harry, Nancy and admin collaborate: the masthead, then a **KPI row**
  (`BudgetKpis` — revenue, operating expenses, NOI, net cash flow after capital
  and debt, each against this year's forecast), then the budget grid
  ("Expenses & review"), then **Revenues BELOW it** — the rent schedule, the
  leasing calls and Revenue by tenant are supplemental data supporting the
  budget's revenue lines, which is the order the owner's own budget workbooks
  use. The headings carry no "Step 1 / Step 2" numbering. The progress
  strip (`BudgetSteps`) was REMOVED at the owner's request — the To-decide
  filter and the review sign-off say what is outstanding; don't bring it back.
  Step 1's count tiles and blurb went with it, and the debt-service loans sit
  in a collapsed `<details>` whose summary line carries the totals. The keyed expenses are typed
  in the grid itself (Step 2); each is still editable only by its owner (the
  route's `canEdit`) — on the draft page that is Drew / admin, and Greg keys
  maintenance on his own page.
  `/api/budget-inputs` is authorized for `/budget-inputs` OR
  `/financials/budgets` (`SENSITIVE_API_PREFIXES` takes a list). Harry was
  granted `/financials/budgets` (scoped to the shopping centres, as Nancy is to
  the parks) — he owns the SC leasing calls and could not open the page. The
  page opens on the viewer's own book, and the strip/Step 1 follow the BOOK's
  category (they were hard-coded to Shopping Centers).
- **(Retired as Greg's link — see "Greg budgets the expenses ON THE DRAFT PAGE".) `/budget-inputs`**
  It renders `ExpenseInputsPanel`, backed by the same store the draft grid types into. He alone of the service logins is granted it; its API returns only the three
  keyed lines, never rents or NOI, and the SERVER checks `canEdit` on every save.
  Drew and admin see and key all three.
- **An existing tenant's leasing dates come from the LEASE, not an
  assumption** (`renewalStartMonth` in `leaseRevenue.ts`). A renewal's new rent
  starts the day after the term expires (11/30/26 → 12/1/26); a vacate is paid
  through the term; a holdover renews, or is gone, from January. Only a VACANT
  space takes an assumed start month. Both a renewal and a lease-up take an
  assumed TERM (`termYears`) — it does not move this year's rent; it
  records the deal for later years and the commission estimate. **The term is
  keyed as YEARS + MONTHS** (owner: "some tenants renew for 4 years and 5
  months"), stored as `termYears` = months ÷ 12 and shown by
  `termYearsMonths` ("4 yr 5 mo"), so the LC % × rent × term reads it as is.

- **2010 IS THE MANAGEMENT COMPANY, NOT A PROPERTY — ONE "EXPENSES" SECTION**
  (owner: "theres no reimbursable vs nonreimbursable expenses its just
  expenses"). Its mapping's two expense sections are one, and LIK Management
  Clearing (8000-*, where payroll posts — 8000-9900 Payroll & Benefits) is
  **Salaries & Benefits**. Every store keyed `section::label` — typed
  reprojection months (the Sep–Dec clearing back-out), typed budget months,
  budget line notes, statement notes, dismissed flags — reads the OLD keys as
  the new ones through `lineRenames.ts` (`withCurrentLineKeys`; a value saved
  under the new key wins). A future rename of any mapping line goes in that
  file, never as a bare edit to `line-mappings.json`.
- **2010'S OFFICE RENTAL IS ITS OWN LEASE: suite 4080-400 at Building 8**
  (`likOfficeRent`, source `office-lease`, locked; owner: "should be locked
  from the rent escalation report for building 8. thats a fixed amount"):
  the suite's months off the SAME projection Building 8's draft budgets as
  revenue (`projectLeaseRevenue(["4080"]…)` with the BP rent schedule and any
  call on the suite), so the two sides of the rent cannot differ. Not grown;
  its ⓘ names the suite, SF and source. It opens into **Base Rent ·
  4080-400** (locked), **May Rent Adjustment** (typeable, `LIK_OFFICE_MAY` —
  the workbook's May bump, $13,724 vs $5,924: +$7,800 in May; owner said keep
  it) and **Electric** (typeable, `LIK_OFFICE_ELECTRIC` $500 a
  month — the 2026 workbook's input, "rates set for three years"): both post
  to 8110, so the GL cannot split them.
- **2010 IS BUDGETED OFF ITS GL** (owner: "this budget should be pretty
  simple and lets make it as accurate as possible based on GL numbers"): the
  trailing twelve months carry the timing (BPT in April, the audit in July,
  Eisner's $10,000 a month), the payroll and the office lease are locked, and
  the 2026 workbook (`LIK_Mgmt_2026.xlsx`) is the reference only. So the job
  is that every account 2010 posts reaches a line: **Employee Training
  (`8330-*`)** had no line at all and is now one, and **Legal & Accounting**
  / **Bank Fees** take their whole families (`8310-*`, `8190-*`) — the
  workbook's own import posts legal to 8310-9800, which the old `8310-8501`
  missed. Two lines were RENAMED to the workbook's labels, by account (owner):
  8980-9800, Skyline's "Auto/ Vehicle", is **G&A Clearing**, and 8990-*
  (the auto lease + gas), Skyline's "Other G&A Expense", is **Auto/ Vehicle
  Expenses** — old keys read through `lineRenames.ts`. Figures unchanged.
  **Business Taxes is the workbook's four filings** (`LIK_BUSINESS_TAXES`,
  source `schedule`; owner: "need to roll up into Business Taxes for 2010"):
  E-collect (Philadelphia BPT) $1,600 and N.J. Div of Revenue $500 in April,
  PA Dept of State $50 in August, NJ Div of Taxation $100 in December — $2,250.
  Each is a typeable row under the line (`section::label#<name>`); the rows
  carry no reprojection column.
  **Outside Consultants is a $10,000-a-month CATCH-ALL in 2027**
  (`SEEDED_LINE_OVERRIDES` "2027-2010", owner, 12/2026: "leave in the budget
  10k/mo … as like a catch all" — Randy notes most consultants post to 2000).
  Seeded under the line's key and its `#@line`, so it holds split or not; ↺
  hands it back to the T-12.
  **Rockwood Wealth Management is $5,000 a quarter on Legal & Accounting**
  (owner, 12/7/26; `LIK_ROCKWOOD` in `draft.ts`): January / April / July /
  October, its own typeable row ADDED to the line's figure off the GL (which
  becomes a row of its own where the line had no GL split). It publishes on
  the line's 8310 account.
  **2010's Expenses run in the LIK workbook's order** (owner: "hard to line up
  and compare since they are out of order"): Salaries & Benefits, Office
  Rental, Bank Fees, Business Taxes, Legal & Accounting, Employee Training,
  Insurance, Auto/ Vehicle Expenses, G&A Clearing, Outside Consultants (Accounting / Consultants), then the
  lines the workbook does not carry. Keep Salaries & Benefits (8000-*) ABOVE
  Auto/ Vehicle Expenses (it carries 8000-0000 too). NOTE: the NARROWEST mask wins, not the first line — `8000-0000` (exact, on Auto/ Vehicle) beats `8000-*`, so 8000-0000 lands on Auto/ Vehicle Expenses.
  **2010's budget has NO Capital section and NO Debt Service** (owner: "delete Capital section
  from 2010 budget"; "there is no mortgage or interest expense" — the Debt
  Service section and the Expenses' Interest Expense line are dropped too) — dropped from the draft only; the statement mapping
  keeps it, so anything posted there still shows on the statement.
- **PAYROLL GOES ONLY WHERE IT IS ALLOCATED** (owner: "we do not allocate to
  every property"): a property with no allocation gets no payroll line, by
  design — never flag that as a gap.
- **4900 THE OFFICE WORKS HAS ITS OWN BUDGET BOOK** (`office-works`, "4900
  Office Works", one property, no roll-up; owner: "4900 office works should
  carry payroll … we need a 4900 budget"). Its statement mapping used to file
  the secretarial EXPENSES (6030-8502 salaries, 6950–6680-8502 postage /
  supplies / phone / copiers / internet, 6220-8502 start-up, 6*-8503) inside
  the REIMBURSEMENTS section with the 48xx income, so no expense line took
  6030-8502; they are now their own **Secretarial Services** section
  (`reimbursable-expense`), as the 2026 Office Works workbook lays them out.
  NOI is unchanged — the expenses were netted against the reimbursements
  before; now they read as expenses.
- **OFFICE CLEANING IS A FORMULA ON OCCUPANCY, NEVER +3%** (owner, 12/2026:
  "all cleaning for the office buildings is a formula tied to our rates not
  just +3% thats wrong and never shouldve happened"; `cleaningRates.ts`,
  pinned by its test). The 2026 JV III / NI LLC workbooks' Allocated Expenses
  method, month by month off the draft's own occupancy (a suite is occupied
  in a month it pays rent, leasing calls included): **Cleaning & Supplies** =
  occupied SF × (cleaning $0.11845 + supply $0.019776 /SF/mo) + the building's
  share of the PBS **porter** ($5,499.17/mo across both parks, by the
  workbooks' Alternate %: JV III 27.41%, NI LLC 72.59%, 40C0 none);
  **Vacancies** = vacant SF × $0.007725/SF/mo. Those are 2026's budgeted rates,
  HELD FLAT in later years (owner, 12/21/26: "i didnt even change the rates")
  — a new PBS rate is typed on the card. A suite we never clean (ISD Renal 3620-110, which cleans its own, and 3620-310 — both dark, owner 12/21/26;
  `SELF_CLEANING_UNITS`) is in neither. **The four input rates are
  editable** (owner: "allow us to edit the input rates"): the line's ⓘ opens
  Cleaning Rates — cleaning, supply, vacant, porter — one set per budget year
  for every office building (`cleaningRateStore.ts`, `budget-cleaning-rates/
  <year>`, `POST /api/financials/budgets/cleaning-rates`, Drew / Alison / admin,
  audit-logged); blank = the default. The buckets stay typeable; the line's
  comment and each month's hover give the working. Security is NOT on it: a
  flat patrol contract ($515/week + $13 tour system × 4 = $2,112/mo for NI
  LLC, split by share; JV III none).
- **SNOW IS BUDGETED AT ITS TRAILING THREE-YEAR AVERAGE, NO GROWTH** (owner,
  11/2026: "lets do snow on a trailing 3 year average and make it very clear
  thats how its calculated"; `snowAverage.ts`, pinned by its test, source
  `snow-avg` in `draft.ts`). Every expense-side snow line: the two complete
  years before the basis year from their GLs (`assembledGlConsolidated`, a
  year whose GL stops short of December is left out) and the basis year's
  REPROJECTION, averaged MONTH BY MONTH so the season keeps its shape; fewer
  than two years → the ordinary +3%. Sub-lines average per account. A typed
  figure still wins (9000's $4,000 × 4). Said in words where it is read: the
  line's comment ("Trailing 3-year average, no growth: 2024 $44,290 · 2025
  $47,294 · 2026 $22,900 (reproj.) = $38,161 a year …"), its ⓘ (each year and
  the average), and on CAM Estimates by Tenant (‡ on the worksheet hover,
  "Budget is the trailing 3-year average" in the breakdown — `CamLineSource`
  `snow-avg`, only while the line is untyped). The 2026 estimates were built
  on 2024's GL with snow zeroed out (the owner's workbooks), which is why
  snow reads as the big driver of 2027's increases.
  **A year whose GL is not in the portal takes its RECONCILED snow**
  (`reconSnowAnnual`, `snowHistory.ts`; owner: "shouldnt it be 3 year average
  … for all properties"): the retail recon year as finalized (7010 = retail +
  office pots), else the retail expense history, else the office buildings'
  expense history — laid on the season the other years show
  (`spreadAnnualSnow`), labelled "(recon)" / "reconciled". A complete GL year
  always wins. 1100 had no GL before 2026, so its snow was +3%; it is now 2025
  reconciled ($21,696) + 2026 reprojection.
  **The TENANTS' ESTIMATES carry only PART of it — 50% in 2027** (owner,
  12/2026: "50% of the 3-year avg to go into the estimates to not burden the
  tenants so much this year … well revisit for 2028 estimates";
  `SNOW_ESTIMATE_SHARE` / `snowEstimateShare` in `snowAverage.ts`). The
  BUDGET'S snow expense stays the full average; `camLineBudgetResolver(lines,
  { snowShare })` hands a `snow-avg` CAM line to the line-by-line estimate at
  the share (`fullBudget` keeps the line's figure), so the monthly estimates,
  the recovery lines, the Skyline import and the tenant PDF all carry half —
  the rest lands at the 2027 reconciliation. A year with no entry takes the
  latest earlier one, so 2028 stays at half until the owner decides; add a
  2028 entry then. The staff Why reads "new in '27, half the 3-yr avg";
  the TENANT PDF says "a portion", never "half", matter of fact (owner: "to
  prevent large sums due at the annual reconciliation … more matter a fact"):
  "Snow removal has always been part of CAM and settled at reconciliation.
  Starting in 2027, a portion of the expected cost is included in your monthly
  estimate, based on the property's three-year average (2024 $x · 2025 $y ·
  2026 $z projected), to reduce the balance due at year-end", and its bullet
  "a portion now included in the monthly estimate". **Only EXPLAINED changes
  reach the tenant** (`explainedOnly`; owner: "just saying parking lot cleaning
  doesnt really explain any changes" — 2300's 2025 cleaning was coded to
  Parking Lot Maintenance, so its 2027 line read as a jump): a bare line name
  is left off the PDF; the staff Why keeps every line. **The PDF is ONE PAGE,
  always** (owner): a slim letterhead, and the chart takes only the room the
  rest leaves (shorter bars, else none) — pinned by `estimateSupportPdf.test.ts`.
  **JV III's snow is the CONDO'S** (owner): it rides in each building's condo
  fee (6990-8502), so `snowInFee` (the condo's snow on `CondoFees.snow`, the
  building's share grossed up for the 3%) is eased off that line in the
  estimate's `accountBudgetsOf` too.
  EVERY snow line, however it was budgeted (the average, +3%, typed) —
  owner: "it applies to parkwood too"; business parks "be consistent": the
  retail line-by-line path (`eased` in the resolver), Parkwood's pool ratio
  (the cut comes off the budget pool `poolRatios` reads, both pots), and
  office tenants' line-by-line base-year math (`accountBudgetsOf(sections,
  snowShare)` — snow figured at half against the base year).
- **2010 GROWS OFF THE LAST TWELVE MONTHS OF ACTUALS, not the reprojection**
  (`T12_BASIS` / `t12Basis` in `draft.ts`; owner: "a lot of 2010 budget is
  just carrying over last years budget"). The reprojection is actual to date
  + this year's BUDGET for the rest, so every unposted month was last year's
  budget +3%. 2010 instead takes the T-12 (`loadT12`, ending at the basis
  year's last posted month) laid out by CALENDAR month — Jan–Aug from this
  year, Sep–Dec from last fall — +3%; a month no GL covers keeps the
  reprojection's figure. Lines, sub-lines (an account seen only last fall is
  added) and the keyed inputs read it; the "26 Reproj" column, the bank
  roll-forward and `basisTotal` stay the reprojection. The line comment says
  "+3% over the last 12 months' actuals (Sep 25 – Aug 26)"
  (`draft.growthBasis`). Pinned by `draft.test.ts`. Add a code to
  `T12_BASIS` to put another property on it.
- **The budget year is NEXT year by default** (2027 in 2026) — the page, Budget
  Inputs and both APIs. It is built from this year's forecast.
- **The draft reads as a FULL-YEAR OPERATING STATEMENT**
  (`app/financials/budgets/draft/BudgetStatementTable.tsx`): a column per month,
  then Budget, this year's Forecast and the change — the same ladder and
  styling as the statement's Full-Year grid. Do NOT go back to a card per
  section showing one annual figure; the monthly shape (taxes in May/Nov, a March
  premium, snow in winter, a lease-up starting in June) IS the budget. There is
  no master growth-% control: every line carries its own basis (entered, tax
  +3%, leases, the recovery estimate), and what is left grows by a fixed 3%.
- **Recoveries (CAM / INS / RET) are IN the draft** (`recoveryMath.ts`,
  `reimbursementEstimate.ts`): each tenant keeps their share from the last
  reconciliation, applied to the BUDGET's own pools (so keyed taxes and
  insurance flow straight to tenants). Retail scales the share by the pool
  change (a capped tenant no faster than its cap); office recomputes the
  increase over each tenant's base year. The leasing assumptions set who pays
  and when — a vacate stops after its term, a retail lease-up pays pro-rata from
  its start month, a suite vacant on the roll pays nothing. The monthly totals
  replace the reimbursement lines by `basisForLine`.
- **The leasing card is visibly the OWNER'S work** — Harry's (SC) or Nancy's
  (BP), in their `contributorTone` colour, "N OF M DECIDED" until every row has a
  decision, then "COMPLETED BY <who> · <timestamp>". Each row carries who made
  that call and when (`updatedBy`/`updatedAt`, set server-side from the signed-in
  user, and the save is checked with `canEdit`). **"Hold current" / "Leave
  vacant" are saved as `kind: "hold"`**, not as nothing — otherwise a space
  someone decided and a space nobody looked at read the same. A saved decision
  completes that suite's vacancy/renewal contribution on the progress rail.

- **Months are TYPED straight into the grid** (Drew / admin — `canEditLines`,
  checked server-side). A typed month replaces ONLY that month
  (`lineOverrides.ts`, stored per year + property in `lineOverrideStore.ts`,
  keyed `section::label`); `null` means "not typed". **DELETING a cell's
  figure saves $0** (`CellInput`, owner: "i keep deleting numbers … but they
  reappear" — blank used to hand the cell back to the computed figure, so the
  number came straight back); ↺ on the line is the way back to computed. Zero
  is a figure someone can mean. Typing into
  the Budget column spreads an annual evenly; Reset clears the line. Typed
  months are tinted. They are laid over the draft BEFORE the recovery pools are
  read (a typed CAM expense moves tenant recoveries) and again after (a typed
  recovery month stands). **The three Budget Inputs lines (taxes, insurance,
  building maintenance) ARE typed in the grid, but they save to the Budget
  Inputs STORE, never to the typed-month overrides** (`editLine`'s `inputKind`
  branch → `POST /api/budget-inputs`): a month saves the KIND's twelve months
  (every line carrying it, with the edit applied), the Budget column saves an
  annual (spread like this year), ↺ clears it back to the default, and
  **Accept** keeps the figure as shown and marks it entered. One store behind
  the grid and Greg's `/budget-inputs` page, so the two cannot disagree. Only a
  CHANGE commits: tabbing across a month leaves it computed.

- **Leasing calls are made IN the Revenue by tenant table** — there is no
  separate Vacancies & renewals card any more. Every suite needing a call
  (expiring, holdover, vacant) carries a pill on its row: amber **DECIDE**, then
  the decision itself ("RENEW $24.00/SF", "HOLD", "LEASE-UP JUN") in the
  owner's colour. The pill opens `DecisionModal` (`LeasingDecision.tsx`): the
  suite's SF, expiring rent ($/mo and $/SF/yr) and expiry (MM-YY, amber for a
  holdover), then decision → rent $/SF/yr → term → TI $/SF → LC % → what it
  does in the budget year, with who decided and when. The TABLE owns which
  window is open (not the row), so a save that re-projects — or filters the row
  out of "To decide" — never closes it mid-edit. A **To decide · n** filter is
  the count (the "N OF M DECIDED" header pill was removed as a duplicate), and
  the table's TIES mark shows only as **DOESN'T TIE** — the exception — never a
  green pill on a table that ties. **Rent is keyed as ANNUAL $/SF**, starting
  at the tenant's current $/SF (so a flat renewal needs no typing); `monthlyRent`
  is derived (× SF ÷ 12) and a renewal left at today's $/SF holds today's rent
  exactly. **TI is $/SF × the suite's SF; the leasing commission is a PERCENT OF THE RENT over the term** (`leasingCommission`: LC % × new annual rent × term years — no term, no commission). Both land on the Capital section's
  Tenant improvements (1440) and Outside Leasing Commissions (1940-8501) lines in
  the month the new rent starts** (`tiMonthly`/`lcMonthly` in `leaseRevenue.ts`);
  **There is no separate HOLD for an expiring lease** (owner's call): a tenant
  staying IS a renewal, its rent box starts at today's $/SF, and a renewal left
  there carries no rent at all so the projection holds today's rent to the
  dollar. It still takes TI, LC % and term. A decision saved as `hold` before
  reads as "RENEW $x/SF" and projects the same; `hold` survives only as
  "Leave vacant" on a vacant suite. **TI, Outside Leasing Commissions AND the internal broker's commission
  (6620-8501) are ONLY what Harry / Nancy key on their calls** — $0 until
  they do, and $0 is a real answer (a year with no deals has no TI or
  commissions). They are NEVER this year's figure grown: 9510's TI read the
  2026 reprojection +3% while no call carried TI, budgeting last year's leases
  a second time. Only a property with no leasing data at all keeps the grown
  figure (`dealLine` in `draft.ts`, pinned by `draft.test.ts`). "Holdover" means the lease has ALREADY ended — 11/30/26 in
  September is a live lease, not a holdover.
- **THE RENT ROLL REVIEW is the page the leasing owner is SENT**
  (`/financials/budgets/review?group=SC|BP&year=`; Harry → SC, Nancy → BP, and
  a bare URL picks the viewer's own group). One card, one table: a row per
  property (calls decided, sign-off), expanding in place into that property's
  Revenue by tenant table with the DECIDE pills, then **"Rent & assumptions look
  good"** — disabled until every call is made. The sign-off is stored per
  budget year + property (`rentReviewStore.ts`, `POST
  /api/financials/budgets/rent-review`, owner / Drew / admin only via
  `canEdit`) and is a statement about the decisions AS THEY STOOD: a decision
  changed afterwards reads **CHANGED SINCE CONFIRMED** rather than keeping the
  tick. The budget draft shows the same status on the property's revenue table
  and links to the review. Decisions save through the SAME leasing-assumptions
  endpoint, so everything flows into the budget as it is made. It is NOT in
  the sidebar (owner's call) — it is reached by the link sent to Harry /
  Nancy and from the sign-off pill on the draft's revenue table.
- **HARRY ALSO MAKES KORMAN HOMES' LEASING CALLS** (owner: "let harry make leasing assumptions for Korman Homes budgets as well … two tabs — one for shopping centers and one for Korman Homes"). The review's groups are `SC` · `KH` · `BP` (`reviewGroups.ts` — `REVIEW_GROUP`, `reviewGroupOf`: a residential property is `KH`; client-safe, ONE definition for pages, routes and links). The review page shows the viewer's groups as TABS (`TabButton`, now shared by Maintenance / Reservations too): Harry → Shopping Centers + Korman Homes, Nancy → Business Parks, Drew / Alison / admin → all three. **A signed link opens every group its PERSON owns** (`linkGroups` / `linkProperties` in `reviewOverview.ts`), so Harry's existing link gained the Korman Homes tab with no re-send, and the public routes refuse anything outside those groups. Korman Homes has no rent-schedule import — its rent is the rent roll's. Harry's `budgetScope` is `SC_AND_RESIDENTIAL`. **A Korman Homes draft has ONE reimbursement line** (owner: "the only reimbursement should be MISC … a blanket line for any" — e.g. tenants reimbursing landscaping): `blanketReimbursements` in `draft.ts` folds the mapping's commercial set (Electric, Common Area, RET, Insurance, Condo Assn) into **Miscellaneous Reimbursements**, carried flat from this year and typed straight onto the line; it matches no recovery category, so the CAM engine never writes over it, and it keeps the one GL account that carried the most so it can publish. **Korman Homes is leased BY THE MONTH** (owner: "dont base it on rent sf yr just do rent per month … no ti, no lc"): `leasedPerMonth(unitRef)` (`LeasingDecision.tsx`) makes a KH call key **Rent $/mo** (saved as `monthlyRent`, never `rentPsf`), hides TI and Outside LC (saved empty), and labels the call "Lease-up Nov · $1,250/mo" / "Renew $1,250/mo". **The internal broker's commission follows the PROPERTY, not the owner** (`owner.group` on the draft's leasing owner): SC $1/SF, BP Nancy's tiers, Korman Homes NONE — `internalCommission` returns 0 for any group but SC / BP (a residential lease used to fall through to Nancy's tiers in the budget while the dialog showed Harry's $1/SF).
- **THE LINK HARRY / NANCY ARE SENT OPENS WITHOUT SIGNING IN**
  (`/budget-review/[token]`, a landing page with the KORMAN band and NO portal
  chrome — excluded in `middleware.ts` and `AppShell` like `/investor/`). The
  token is signed by `lib/financials/budgets/reviewLink.ts`, DOMAIN-SEPARATED
  (`kcp.budget.review.v1:`) from the tenant and K-1 signers so no other token
  opens it (pinned by `reviewLink.test.ts`), and scoped to ONE person, ONE
  group, ONE year. Every public route (`/api/budget-review/[token]/…`)
  re-verifies it, refuses any property outside the group, and stamps decisions
  and sign-offs with that person's name — the SAME `leasingDecisionFromBody`
  the signed-in route uses. The link's draft endpoint returns ONLY what the
  decisions need (rent + recoveries by suite, the leasing calls, the recovery
  tie-out) — never the expense lines, NOI or debt: the link is for making the
  calls, not for reading the budget. Drew / admin get the link IN FULL at the
  top of the signed-in review page (created on first visit, then reused until
  revoked) with Copy, "Open it as Harry sees it" and Revoke — shown inline
  rather than behind a `ShareLinkCard` button, because the owner opened the
  signed-in page (sidebar and all) thinking it was the link. There is no PIN
  and no email step: the owner sends it himself. The page itself is ONE
  component (`RentReviewView`) fed by a `ReviewApi`, so the signed-in page and
  the link cannot drift. Its list comes from `reviewOverview`.
- **THE SHOPPING-CENTRE BUDGET AUDIT, 12/22/26** (owner: "audit the other shopping centers for budget errors … so i can be confident in the numbers"; read live through `/api/data-audit`). Fixed by rule:
  - **A stub month is not closed** (`lastFullMonth`, `glAssemble.ts`, read by both reprojection loaders): GLs exported before November's bills were in carried $6–$3,380 of bank interest there, so November (1100: December too) read as posted — its RENT was $0 in the 2026 reprojection and every +3% line of 2027 was built on a short year. A trailing month with under half the property's usual income / expense accounts takes the budget instead.
  - **A SINGLE TENANT WHO PAYS THE BUILDING'S TAXES REIMBURSES 100% OF THE RET EXPENSE** (owner, 12/22/26; `taxPassThrough`, `assessedTaxes.ts`, source `tax-pass`, tagged Calc): 5600, 7200 and 7300 in March, 8200 half in April and half in September — whatever the budget's own Real Estate Taxes line says, typed or computed. A reimbursement typed before `PASS_THROUGH_SINCE` gives way. 8200 is the Four Seasons parcel ONLY: McDonald's pays its own tax directly to the City. 7200 was first misread as paying "over a base": its $8,824.34 in 2026 was the $31,495.50 bill less a $22,671.16 credit for 2023–2025 overpayments. **7200's tenant also reimburses the PROPERTY insurance** (`insurancePassThrough`; owner: property goes to the INS pool, liability to CAM, as the 2026 workbook's Tenant Recoveries tab lays them out) — the Insurance line's Property bucket, in equal months.
  - **A mid-month rent step exported twice is one rent** (`dropDoubledSteps`, applied on every read of the rent schedule): McDonald's 8200, October 2027 read $37,440.
  - **A backed-out month is not vacant space** for the utilities line where the tenant's rent resumes (7300's January).
  - **A new tenant moving into a reconciled suite is billed monthly** from its start (`reconOnlyParts`: nothing billed today and every paying month assumed) — Tropical Smoothie 2300-1879 read "Settled at recon". A part-year tenant's lines are cut to its months in the why.
  - The draft API with no `growth` read 0% (`Number(null)`); absent is 3%. An audit read of a draft must pass `growth=3` anyway, since building a draft keeps its estimates.
  - **This year's basis is corrected before the budget grows off it** (`basisFixes.ts`, the draft only — the statements show the GL as posted): the office centre's PECO meter at 7010 (1873484000) posted to 6120-8501 / -8502 from March 2026 is read on 6120-8503 (`MISCODED_METERS`; vacant space had read $2.46/SF); an expense line budgeted all year with nothing posted is $0, and an account whose bills post to its sibling (7010 Trash 6270-8502 → -8503) folds into it.
  - **7010's Associated Paving bills of December–March on 6360 are SNOW** (`SNOW_ON_LOT`): out of the Parking Lot Maintenance basis and its invoice hover — the same storms' bills at 2300 are on 6370, and snow has its own line. The snow three-year average still reads the GL as posted, so it is short by them until they are reclassed ($37,094 of Feb–Mar 2026 and $70,449 of December 2025).
  - **4500's September 2026 paving is not repeated in 2027** (owner: "Take paving out"; `ONE_OFF_WORK` in `basisFixes.ts`): Al Horgan's $88,153 comes off the growth basis of Parking Lot Maintenance, so the budget and the tenants' CAM leave it out; the 26 Reproj column still shows it and the Recurring row's note says so. A one-time project the owner takes out is one entry there, for its year. **2026 is never copied into 2027 when it was one-time, an error or a miscode** (owner, 12/22/26; typed Big Projects are the owner's and Greg's and stay): also out are 7010's $14,000 April paving, 1100's Compass Sign, 9510's July paving remainder and tenant floor credits, 2300's reimbursed damage repair, 9000's flood premium on Building Maintenance, the January write-offs, and LIK's June 30 bill at every centre (July at 8200) — the centres' share of 2000's real spend equals LIK's other bills without it.
  - **THE OFFICE AUDIT, 12/22/26**: Kor Center C is never cleaned and Just Children cleans its own (`40C0-CP`, `40B0-1` in `SELF_CLEANING_UNITS` — every other building's PBS bill ties to its occupied SF × the rate); the elevator company changed in April 2026 (TK → Elevator Construction & Repair — `vendorKey` keeps them apart, `newContract` runs its bill all year, its one-time repairs left out); a flat non-monthly vendor's bills a year come from their spacing (`perYear` — LWC's windows are two, not three); an item names its vendor first (Kastle); Roma Power Sweeping moves with Wrightstown; 2026's lot repairs at 4060 / 4070 / 4080 give way to Greg's 2027 Big Projects; an office tenant's insurance is held inside CAM, never beside it (Polymershapes); 9000's HDL and 7300's Ballard Spahr are one-time (owner).
  - **THE U&O DISCOUNT IS ONLY THE CITY PAYMENT'S ENTRIES** (`uoDiscountMonths`): the bank's interest posts to 9190-8501 too, so reading the whole account as the discount counted Gray's Ferry's interest twice (~$26K). Revere (7300) is on its money market (x8177) and shows interest only (owner); Parkwood (7010) is on x9436.
  - **7010's Electric - Office Tenants is calculated** (owner: "shouldnt be hard coded"): the month's budgeted 6120-8503 × the share the office tenants pay back this year (measured — they are sub-metered) × office occupancy ÷ today's. Source `electric-occ`, `electricRecovery.paidBack`.
  - **7010 splits Occupancy % and Rental income into Retail and Office** in the grid (`portion` on every suite, vacant ones too).
  - **A row grown off the GL names its invoices** (`attachInvoices`, `behind`): hover a month of a Recurring bucket, a plain +3% line or a GL-account row for this year's four largest vendors that month.
- **THE ESTIMATES' WHY COMPARES WITH THIS YEAR, NEVER 2025** (owner, 12/22/26: "its misleading to indicate it as a reason behind the increase which is over 2026 not 2025"): `BRow.last` / `lastPool` (each CAM line's reprojection, the INS bucket, RET off this year's tax BILLS — `retThisYear`), "vs '26" on every line; an expense down on this year is never listed. When half or more of the change ($25+/mo) is this year's estimate having been set away from this year's cost, one line says so in 2026's figures — since replaced by a **LOW tag under the '26 amount** (owner, 12/22/26: "just to say something like LOW under the 26 column"; `lowEstimate`): billed $50+/mo and 10%+ below what 2026 is costing. **EVERY '26 amount hovers billed beside the ACTUAL COST** (owner: "even if its not off by a lot or at all still good to know"; `currentCost` / `thisYearCost`, `CurrentEstimate`, on the CAM Estimates card and the Estimates page): retail off this year's reprojection by line, snow left out (the 2026 estimates never carried it); an office tenant its share over the base in force this year (`thisYear` on the office method), snow in, RET off this year's TAX BILLS — never the GL, which Liberty's escrow understates until December (it read 4080's 2026 RET as $33,005 and billed CIMPLIFI, base year 2026, $3,327 for a tax going down). The Why carries no such sentence; the Review Summary, which has no tag, says "'26 billed low — costing $x/mo". The window's columns are 2026 cost · 2026 billed · 2027 · vs 2026. This supersedes "vs '25" anywhere below.
- **BUDGET BUCKETS** (`lineBuckets.ts`) — a few lines are budgeted by KIND of
  spend, as the owner's workbook does: Building / Parking Lot Maint. and
  Landscaping → Contractual · Recurring · Big Projects (non-recoverable
  Building Maint. → Recurring · Big Projects); Insurance → Liability · Property
  · Other; Cleaning & Supplies (business parks) → Cleaning & Supplies ·
  Vacancies. They REPLACE the account split on those lines (a ledger cannot
  tell a contract from a big project). Everything starts COLLAPSED — lines, buckets and items (owner's call). The BASE bucket
  (Recurring / Property / Cleaning) IS the line's existing figure — typed as
  the line was, so insurance and building maintenance still save to Budget
  Inputs — and every other bucket starts at zero and ADDS to the line, stored
  as a typed sub-line (`section::label#<bucket>`). `applyTyped` runs twice, so
  it takes a bucketed line back to its base first; never let it add the
  extras twice. The client's Budget Inputs path reads each line's BASE months.
- **BUCKETED LINES ARE ITEMIZED FROM LAST YEAR'S BUDGET OF RECORD**
  (`lineItems.ts`, `priorBudgetProperty` in `draft.ts`). The workbook's
  "Building Maint" / "INS RET DEBT" tabs budget Building Maintenance as named
  items — Contractual (Sprinkler Inspection, Backflow, Roof Inspections…),
  Recurring (Fire Extinguisher Service, Misc…), Big Projects — and the draft
  used to throw that away and grow one total. Now each item carries forward
  +3% month by month, **Big Projects start at $0** (a project is decided each
  year; last year's figure shows in italics in the prior-year column — items
  have no reprojection), a bucket with no items is budgeted at the bucket, and
  the line is the sum (source `items`; NO pill — the ▸ already says the line opens into items, owner). Typed months key
  **CONTRACTUAL ITEMS ARE PRICED FROM THE GL** (owner, 12/2026: "verizon …
  we get a bill every month and its in the GL so we should seed the
  contractual items with the actual expense amounts … utilize our data";
  `glContractPricing.ts`, pinned by its test). On a line with a Contractual
  bucket, each Contractual / Recurring item is matched BY NAME to the vendor
  billing the line's own accounts (a distinctive shared word, or a service
  alias — Rug Rental → Cintas, Pest Control → Orkin; one vendor prices one
  item) and priced off its last twelve posted months: a FIXED bill (the last
  three within 5% — Verizon, Comcast, Kastle) is the latest bill, held flat,
  every month when billed 9+ months, else × the bills it sent; a vendor whose
  bills VARY (HVAC, elevator) is what it actually billed over the twelve
  months. A non-monthly year keeps the item's own schedule. ITEMS NAMED FOR THE SERVICE ("Exterminator", "Elevator") match by service word (exterminator → Orkin / Terminix …, elevator → Otis / Schindler …, `ALIASES`), else by AMOUNT: the one remaining vendor (3+ bills, same rhythm — monthly ↔ monthly, quarterly ↔ quarterly) whose usual bill is within 20% of the item's budgeted month (`matchByAmount`; two in range → none); its note says "matched to this item by amount". A vendor's key is its first distinctive word with no digits, so invoice / account numbers in the GL text never split one vendor into many. The item's GL note IS its comment in the grid; an item the GL could not price reads "No GL vendor matched — +3% over the prior budget". A figure TYPED on an item before GL pricing went live (`GL_PRICED_SINCE`, 12/18/26 14:43 UTC) gives way to the GL figure on an item the GL now prices (`typedBeforeGlPricing`; owner: "i only typed it because it was wrong before … override it with the actual GL stuff"); one typed after it stands. NO ITEM IS EVER
  REMOVED (owner): one no vendor matches keeps last year +3%. A Recurring item
  billed a flat amount monthly MOVES to Contractual ("Orkin … a better fit"),
  unless something is typed on it. Typed months still win. The item's note
  says how it was priced, and clicking it opens `VendorHistoryModal` — every
  charge from that vendor, every GL year, by month and charge by charge
  (`/api/financials/budgets/vendor-history`).
  `section::label#<bucket>` or `…#<bucket>/<item>` in the ONE typed-month
  store. With no prior workbook the line keeps the base-bucket rule below.
- **INSURANCE RENEWS IN NOVEMBER** (owner; `renewalMonths` in
  `expenseInputs.ts`). Until Drew keys the renewal quote, each policy's
  budget-year January–October is the monthly rate last year's plan carries in
  NOVEMBER / DECEMBER (the renewal already bound — the 2026 workbooks carry
  Jan–Oct at one rate and Nov–Dec at +2%), and only November–December take
  +3% for the next renewal. Growing all twelve months 3% priced ten months of
  a policy whose premium is already known. Applied to the itemized policies
  (GL, Umbrella, Property, D&O — pill "+3% Nov", kept short so the line name fits) and to the
  un-itemized default; a policy with nothing in Nov/Dec (a lump elsewhere)
  still grows month by month.
  **THE BOUND RENEWAL REPLACES THAT GUESS** (owner, 12/2026, the broker's
  "26-27 LIK Management Allocation"; `insuranceRenewal.ts`,
  `INSURANCE_PREMIUMS` by POLICY year, pinned by its test to the workbook's
  $494,834). Where a property is on it, its Insurance line is seeded from it
  (`renewalBuckets` in `lineItems.ts`): **Liability** = General Liability +
  Excess (under last year's item names), **Property** = property +
  terrorism, each Jan–Oct at the policy ÷ 12 and Nov–Dec at the next policy
  (bound, else +3%); Other (D&O, 9000's flood) carries as before; typed
  months still win. The premium is the property's WHOLE — on the
  reimbursable Insurance line where a business park carries two, the other
  at $0. The tenants' estimates follow (retail INS = the Property bucket,
  liability its CAM line, office inside CAM) once each draft is rebuilt
  (CAM / RET Estimates' Refresh). A new year's allocation is one more policy
  year in that table. **Every renewal row CITES the workbook** (`renewalSourceLabel`:
  "26-27 LIK Management Allocation (bound renewal 11/1/26–11/1/27)") on its
  hover, and the line's comment says so — never read as an estimate; a seeded
  row (9000's flood) carries its policy / invoice as `source`. It replaced 9000's $10,000 underwriting placeholder.
  The Office Works carries its contents only ($472) — Building 5's premium is
  NOT shared with it (owner, 12/7/26).
- **ALISON EDITS THE WHOLE DRAFT, AS DREW AND ADMIN DO** (owner's call;
  `isBudgetAuthor` in `contributors.ts` — behind `canEditLines`, `canEdit`
  and `lineEditScope: "all"`): every line, taxes / insurance / maintenance
  inputs, payroll totals, leasing calls and the rent-review sign-off. She
  reviews each draft, and a reviewer who spots a figure should be able to fix
  it. Pinned by `contributors.test.ts`.
- **Greg budgets the expenses ON THE DRAFT PAGE, with Drew** (owner's call).
  His separate `/budget-inputs` link is retired from the sidebar and his
  grant; he has `/financials/budgets`. `lineEditScope` /
  `scopeAllowsLine` (contributors.ts) let him type expense-section lines only
  — never revenue, never real estate taxes or insurance (Drew's) — checked by
  the line-overrides route on every save.
- **A LINE'S SOURCE IS AN ICON, NOT A PILL** (`SourceIcon.tsx`, owner: "the
  pills dont need to take over" — the line names kept getting cut off). ⓘ =
  the working, on hover (a computed tax, the vacant-space utilities rate —
  click to type it — the management fee's %, debt from the loans); ↗ = worked
  out elsewhere, click to go (recoveries, rent / deals, the payroll budget for
  those who may see it). There are NO growth pills either — "+3%", "Flat" and
  "Tax +3%" only restated the Change column beside them (owner); insurance's
  November renewal is an ⓘ on the policy row, since its Change reads ~0.5%,
  not 3%.
  The basis is said as the line's COMMENT instead (owner: "just add it as a
  comment"): `NoteMark`'s `auto` — "+3% over the 2026 reprojection", "2026
  taxes +3%", a seeded item's "+3% over the 2026 budget" — lights the note
  mark while it is still true (nothing typed, something to grow); a person's
  note leads and the basis sits under it. There is NO "Entered" pill — a keyed figure
  already reads bold blue — and no "Items" pill (the ▸ says it). Don't add a
  new text pill to a line; add an icon.
  **EXCEPT ONE SOURCE TAG PER ROW** (owner, 12/18/26: "instead of just being a
  comment … a GL pill or something … same if its calculated … otherwise every
  line has a comment that i have to read"; `lineTag` / `itemTag` /
  `SourceTagPill` in `BudgetStatementTable.tsx`): one short word — **GL** (brand;
  priced from vendor bills; an items line when its items are), **Calc** (a
  formula: fee, cleaning, BPT, taxes, leases, recoveries, loans, payroll, snow
  average…), **+3%** (amber — a stand-in, not a real input), **Flat**, **Typed**
  — the basis on its hover, as plain left-aligned text; a computed tax reads as FIGURES (assessed value, tax rate, discount, each bill's month, the tax), never the method paragraph — the taxing bodies and rates are behind the ⓘ. The basis is no longer the row's auto comment: the
  note mark is left for people's notes (and the reassessment / capex / typed-
  over-as-a-whole callouts).
- **EMPTY ROWS ARE HIDDEN ON THE DRAFT, AT EVERY PROPERTY** (owner, 12/22/26:
  "clean up fully blank rows across the entire portfolio"; `emptyRows.ts`,
  pure, pinned by its test) — the "Empty rows · Hide / Show" setting Operating
  Statements, Reprojections and Budgets carry, in the grid's Display menu,
  hidden by default. A line, row or item is empty at $0 in the budget, this year
  AND last year's budget, judged property by property (the parks' non-reimbursable
  Management Fee, Bad Debt, and Liability / Property / Other beside Allocated LIK
  Policies go; The Office Works keeps its $472). A line with a note stays, as do
  Capital Improvements and a recoverable line's Big Projects, where a plan is
  typed. Display only: it still publishes and adds up. Don't drop a line in
  `draft.ts` just because it is blank.
- **THE CHANGE COLUMN IS PLAIN WITHIN 3% EITHER WAY** (owner, 12/22/26: "it
  shouldnt be red or green … just be black since its like flat … just to catch
  my eye more"; `changeTone.ts`, pinned by its test): green / red only past
  ±3.0% as shown, on every line and total card; a figure from $0 keeps its
  colour.
- **OFFICE ESTIMATES FOLLOW THE BUDGET'S OWN LINES** (owner, 12/22/26: "its
  not good that problems are still turning up when weve audited and gone
  through all these so many times"). Four fixes, and the check that would have
  caught them:
  - **A grossed-up line (cleaning, management fee at 95%) is its budget × 95% ÷
    the BUDGET year's occupancy** (`grossUp`, `rowOccupancy` off the leasing
    calls; this year's off its rent rolls), never 2025's factor — the budget
    already carries the fuller building, so 4080's cleaning read $256K, not $232K.
  - **Insurance is the budget's figure** (`accountBudgetsOf`'s `oneRecoverable`):
    the line is budgeted by bucket over 6510-8501 / -8502 and had fallen back to
    last year's premium × the building's CAM change (4070: $39,838 against a
    $28,476 budget). Not at mixed 7010.
  - **Parking Lot Maint. takes sweeping (6330) AND repairs (6360)**
    (`scheduleAccounts`, `lib/cam/office/glYear.ts`) unless the schedule lists
    both — the accountant is moving sweeping to 6330 (12/2026), and NI LLC's
    schedule names only 6360. The 2026 recon off the GL and the back-test read
    it the same way.
  - **A tenant billed insurance on its own line keeps it** (`insSeparate`, the
    rent roll's Other Expense; owner: "not changing the estimate categories when
    we shouldnt" — Polymershapes 40C0-CP, the only one). Its CAM and INS are held
    at today's billing TOGETHER.
  - **`inputIssues`** (`estimateReview.ts`, in the sign-off's known problems):
    each estimate line against the budget's own lines ADDED UP (grossed-up lines
    and eased snow aside), a reimbursable budget line on no tenant's estimate, a
    charge billed today that the estimate drops. Tried on 40C0's old draft, it
    names all three of its errors.
    The recompute check re-runs the estimate's own math, so a wrong INPUT passed it.
- **AN OFFICE WHY SAYS THE BASE AND THE COST BEHIND EACH LINE** (owner,
  12/22/26: "a little more specific … the base years have so many variables and
  years and sub expenses its hard to keep track"): "Base year '23 · 1.54% share",
  then "Cleaning (+$33/mo) — $207K in '23, $232K in '27 (+12%), both at 95%
  occupied". It replaces "over '23 base". STAFF SCREENS ONLY: the tenant's PDF
  takes `officeNotedLines` — the expense and its note, never the building's cost.
- **NO PARAGRAPH OF KEY UNDER THE GRID** (owner: "way too much text … nobody
  is going to read this"). The legend is ONE quiet ⓘ "How to read the grid"
  with a short hover; each line's own icon explains the line. Don't grow it
  back into prose.
- **The grid ABBREVIATES for width, display only** (`abbrev` in
  `BudgetStatementTable.tsx`): "Reimbursements/Reimbursable" → "Reimb.",
  "Maintenance" → "Maint.", and the reprojection column is "26 Reproj". Keys,
  saves and notes keep the full label — never abbreviate the label itself.
- **The draft grid LOOKS LIKE THE OPERATING BUDGETS PAGE**: a card per
  section under brand group headings, tinted alternate months, fixed
  percentage columns, cross-section totals in brand-bordered cards, occupancy
  in its own card. Match `app/financials/budgets/page.tsx`, not the other way.
- **The grid opens with Occupancy % by month** (a suite is occupied in a
  month it pays rent; the forecast column is today's roll). **There is NO
  recovery-ratio row and NO monthly ratio anywhere** (owner): a month's
  recovery is a flat estimate (the year ÷ months billed) while a month's
  expense is whatever posted (taxes in February, snow in winter), so their
  quotient is timing, not a ratio. The ratio lives ONLY on a recovery line's
  ANNUAL (Budget) cell hover — the tenants' years, the pool and the year's
  ratio. No leased-share flag (tried and removed by the owner). The modal
  (click a month) shows each tenant's year, % of the year's pool and SF
  share (`sfShares`) side by side.
- **Rental income and Occupancy % cells hover their tenants**
  the same way (top eight, "· assumed" on a leasing assumption; occupancy adds
  vacant SF and the month's starts / ends). **Hovers name TENANTS, never suite
  numbers** (owner) — a nameless suite on a leasing assumption is "SPEC Tenant" (`tenantLabel`), any other nameless row "Unnamed tenant".
- **EVERY DEAL ALSO BUDGETS THE INTERNAL BROKER'S COMMISSION**
  (`internalCommission` in `lib/commissions.ts` — the SAME rules the
  Commissions pages pay: Harry $1.00/SF at the shopping centres, Nancy's
  `INCENTIVE_TIERS` $/SF by term at the business parks, a term between the
  standard ones taking the highest tier reached, no term → none). A renewal,
  lease-up or hold that the leasing owner keys puts it on
  **Commissions-Internal Broker (6620-8501)** in the month the new lease
  starts (`commissionMonthly` in `leaseRevenue.ts`) — a derived sub-line of
  the salaries line, not typeable; the outside broker's LC % still lands on
  **Outside Leasing Commissions (1940-8501)** (the mapping's name for it; it
  was "Capitalized Lease Costs"). The decision dialog shows both. A derived
  sub-line (these commissions, a payroll share) never takes a typed month.
- **HOVER A DEAL-DRIVEN CELL FOR ITS DEALS** (`deals` on the draft, from
  `dealCosts` in `leaseRevenue.ts` → `dealTip` in `BudgetStatementTable.tsx`):
  Tenant improvements, Outside Leasing Commissions and the Commissions-Internal
  Broker sub-line are locked (they are Harry's / Nancy's calls), so the month
  cell's hover lists each deal landing that month — tenant · suite, the
  amount, and how it was figured (renewal / lease-up, $/SF × SF, LC % × annual
  rent × term) — and the Budget column's hover lists the year's.
- **Land (1410-0000) and Appliances (1470-0000)** are dropped from Capital
  Improvements' split while they are empty (`HIDE_WHEN_EMPTY`); 6620-8501 and
  1940-8501 are named from `ACCOUNT_NAME_FALLBACK` where the GL leaves them
  unnamed.
- **PAYROLL IS ENTERED ONCE FOR THE BOOK AND ALLOCATED BY SHARE**
  (`payrollPools.ts`, `payrollPoolStore.ts`, `PayrollPoolsCard`,
  `/api/financials/budgets/payroll-pools`). Maintenance Salaries (6030-8502)
  and Salaries & Wages + Marketing Salaries (6010-8501) are one total each for
  the shopping centres ("From 2026 Payroll Budget"), split by each property's
  share — read off last year's budget of record (the workbook's Allocated
  Expenses tab → `line.allocations`, only the blocks whose note says payroll).
  Drew types the total once by clicking the line (it opens at the top of the line's history popup); every
  property's line becomes its share (source `pool`, a ↗ to the payroll budget for Drew / Alison / admin, else an ⓘ "Source: payroll budget", not
  typeable per property — onto the GL's sub-line where the line has several
  accounts). Until entered a block carries last year +3%. Later this links to
  the `lik-payroll` book, which already `feeds` these books.
- **THE PAYROLL BUDGET IS DREW'S AND ALISON'S ALONE** (owner; plus admin —
  `canSeePayroll` in `contributors.ts`). Enforced on the SERVER, never by
  hiding a control: the payroll-pools route refuses GET and POST to anyone
  else; the draft route strips each line's `pool` (the book total and the
  property's share); and the stored-budget routes (`[id]`, its xlsx and PDF
  downloads) strip every allocation whose note says payroll
  (`stripPayrollAllocations`) — the 2026 workbooks carry the book-wide salary
  totals there. A property's own salary LINE keeps its figure (it is part of
  that property's NOI, on its statements already). Greg cannot type a
  salary / wage / payroll line (`scopeAllowsLine`). Anything built for the
  LIK Payroll book (per-employee pay and allocation) goes behind the same
  gate. Pinned by `contributors.test.ts`.
- **THE 2010 LIK PAYROLL BUDGET** (`payrollBudget.ts`, `payrollBudgetStore.ts`
  — `budget-payroll`, one doc per year; `/api/financials/budgets/payroll`
  GET/PUT; `PayrollBudget.tsx`, shown when the Budget Draft's book is "2010 LIK
  Payroll"). The owner's payroll workbook rebuilt as its four sheets, in order:
  **pay & taxes** (salary or per pay × 26, FICA 6.2% to the wage base,
  Medicare 1.45%, UC flat, FUTA on the first $7,000 OF WAGES, work comp,
  401(k) % of salary → gross). **From 2027 the rates are the LAW's** (owner,
  12/2026: "fix the payroll tax rates"; `DEFAULT_RATES` / `withStatutoryRates`):
  Medicare has NO wage cap (a base of 0 = none, "No cap" on the page) and
  FUTA is 0.6% (6% less the 5.4% PA credit — $42 a person, not $420); a
  2027+ document still on the workbook's $200,000 cap / 6% is corrected ONCE
  on read (`statutoryRates`), so a rate typed later stands. 2026 stays as the
  workbook keyed it (`WORKBOOK_RATES_2026`). The FICA wage base is SSA's for
  the year (`FICA_WAGE_BASE`: 2026 $184,500, 2027 $192,300 — add each year's
  when SSA announces it in October); a year still on the prior year's base
  takes the new one, a figure typed otherwise stands,
  **health** (Life/Dental/LTD/STD/Vision annual + monthly medical × 12 = the
  medical column — a POPUP opened from that column, not its own card, since it
  only feeds it), **allocation %** (LIK Operating/Other, JV III, NI LLC, SC,
  Office Works Direct/Indirect, Marketing-All, Interstate, Middletown,
  Eastwick, Butler & Main — must total 100%; Butler & Main (9000) is offered
  with nobody allocated to it yet, owner) and **by building**. **The allocation table
  toggles % · $** (owner: "i need to see the $ allocation to entity/property
  by employee"): % is typed, $ is gross × % per year, read-only; either way a
  cell hovers its dollars per year / month and, for a fund column (SC / NI
  LLC / JV III), the split on to each building on the fund's basis for that
  employee's account (`tipFor`, off `entityDollars` / `fundShares`). **Click a building code under Allocation by building** (or a Misc entity) for every employee's dollars landing there — by account (6010 / 6030 / marketing), annual, monthly and share (`employeesForBuilding`, the same arithmetic per employee, pinned to tie to the building's row).
  - **AUTO ALLOWANCES ARE PAYROLL** (`autoMonthly` on the employee, the
    "Auto / mo" column; owner: "Drew gets $600/mo … it follows his payroll
    allocation as its invoiced alongside payroll"). × 12 into gross, taxed
    as wages (FICA / Medicare / FUTA), not in the 401(k) match, and allocated
    exactly like the salary — so it lands on each property's SALARY lines
    (2010's on Salaries & Benefits), never on an Auto line, but as its OWN
    **Auto Allowance** row under that line (owner: "i dont want it to look
    like we are pushing too much through as salaries"): `payrollTargetsOf`
    splits each property's allowance (with its taxes) out — the doc
    allocated with and without it — `payrollBudgetBlocks` lays those blocks
    LAST, and `applyPools` adds the row (`partOf: <gl>`, not typeable). It
    stays in the SAME account because the Payroll Invoicer bills it with
    payroll ("Other" column) and the properties book it there; Publish folds
    the row back into its account (`foldParts`). Where Payroll Lands lists it
    as its own row. A real reclass to an auto GL would need a property
    account, the mapping and the invoicer changed together — not done. 2010's Auto/
    Vehicle Expenses (8990) is the company's own lease + gas only. Seeded by
    `AUTO_ALLOWANCE_SEED` (Drew $600) onto any doc whose employee never had
    the field (`withAutoAllowances`, in the store); a cleared one stays 0.
  - An employee's GROUP is their account, shown as a **REC** checkbox (owner:
    -8502 is the recoverable account): ticked = Maintenance Salaries 6030-8502
    (Loiseau, Masciantonio, Gosik — their SC share is the 2026 workbook's
    $118,748 to the dollar) or Salaries & Wages 6010-8501 (everyone else).
  - Each (fund, account) takes its building share on the WORKBOOK'S basis:
    PRS (sq ft) or the keyed Alt PRS — SC 6010 + marketing Alt (9510 out),
    6030 PRS; NI LLC 6010 + marketing PRS, 6030 Alt (40C0 out); JV III Alt
    30/35/35. Selectable per column. **Building sq ft is LOCKED and comes from the RENT
    ROLL** (owner) — read-only in the grid; the payroll route lays each
    property's `totalSqft` over the doc (`withRollSqft`), the seed's figure
    only where the roll has none. Marketing-All splits SC 46 / NI 34 / JV 20.
    Misc: 2010 = LIK Operating + Other; 0800 = Interstate + Middletown; 4900 =
    Office Works Direct + Indirect; Eastwick = 9200 (`EASTWICK_CODE`; owner,
    12/22/26 — never 1500, which is a shopping centre and also called
    Eastwick: matching the name put 9200's share of the 12/16/26 payroll on
    1500's invoice). Monthly
    rounds to $10 as the workbook does. Everything allocated must equal gross.
  - A year never saved starts from the year before, else `SEED_2026` (the
    owner's 2026 inputs). Two deliberate differences from the workbook:
    Susan Weissman's FUTA is $326, not a flat $420 (she earns $5,441, under the
    $7,000 wage base); Harry's SC is 85, not the 86 shown beside 5/5/5 (101%).
  - DREW'S AND ALISON'S ALONE (`canSeePayroll`): the route refuses both verbs,
    and the book is left out of everyone else's book list.
  - **THE RAISE PLAN** (`RaisePlanCard.tsx`; `raisePlanImpact`,
    `poolDollars`, `applyRaise` in `payrollBudget.ts`; building context in
    `payrollContext.ts`). The owner asked what metric VALIDATES a raise; the
    answer agreed was that no single building ratio does — whether a person
    deserves it is a market / performance call, and any one raise is noise
    against a building's NOI. What the numbers CAN answer: (1) what it really
    costs us, and (2) where it lands. So the card is a list of raises (% or $ of salary, or a one-time bonus):
    - **No raise budget / pool control** (owner: "i dont know that we need
      the blanket raise budget" — it only took X% of total salaries). The
      tiles are Raises (pay $ — no % of total salaries, owner: not a metric
      they use; raises are decided employee by employee) / Cost / yr /
      net of recoveries (when any). `raisePlan.pool` and `poolDollars` remain
      in the data model, unused by the card.
    - **Net of recoveries — SHOWN ONLY WHEN SOMETHING IS RECOVERED** (owner:
      most salaries recover nothing, so the label implied recoveries that were
      not there): the tile and the where-it-lands column appear only when the
      plan includes a maintenance raise; otherwise the cost is "Cost / yr"
      (fully loaded, annual). The raise table is one cost column (Cost / yr,
      hover: raise + taxes & 401(k) − back from tenants) plus an "Equals"
      column giving the raise in the OTHER unit ($ raise → % of salary, % →
      $); dollar inputs show as $40,000. Maintenance Salaries (6030-8502) are recoverable,
      so each building's maintenance share of a raise is netted by its
      budgeted recovery rate (reimbursements ÷ reimbursable expenses, capped
      100% — close for NNN, rough for office base-year stops; the card says
      so). `RaiseImpactRow.deltaMaintenance` carries the recoverable part.
    - **Where it lands**: every building / entity, banded by fund, with the
      change per year / month, net, its allocation of the cost, and the net
      cost as a % of budgeted NOI and of CASH FLOW AFTER DEBT SERVICE (what a
      raise actually comes out of). The context is the payroll year's budget
      of record, else the one in force before it; the footnote names the year.
      It rides on the payroll GET (`context`), so it is behind `canSeePayroll`.
    - The plan is SAVED on the doc (`raisePlan`, kept by `sanitizePayrollDoc`)
      but is never in the budget's figures. **Apply** sets the salary and
      moves the raise to `raisePlan.applied` — the RECORD (owner: "it just
      disappears without tracing"): employee, raise, salary before → after,
      when and who, each with an Undo that puts the salary back and returns the
      raise to the plan. **Raises Set** on the card is EVERY raise from last
      year to this one, read off the two years' salaries (`raiseRecord`, the
      GET's `prior`; owner: "once a raise is set it should remain in the raise
      plan") — applied, typed into the salary, or applied before the record
      existed — with who got none and who is new named under it. A BONUS is wages for FICA / Medicare /
      FUTA but not the 401(k) match, and is never applied —
      `PayrollEmployee.bonus` exists only for the plan's math.
  - **IT FEEDS EVERY PROPERTY'S DRAFT** (`payrollFlow.ts` →
    `payrollTargets` / `payrollBudgetBlocks`, laid on by the draft's own
    `applyPools`; owner: "2010 budget need work since theres no salary
    allocation but we do allocate Drew Alison and Randy … that needs to
    accurately flow through"). A fund building's office share →
    Salaries & Wages 6010-8501, its share of Alison's Marketing-All → its
    **Marketing line 7110-8501** (as the 2026 workbooks budget it, "From 2026
    Payroll Budget"; owner: "they all need to have their allocations from her
    payroll" — on 6010 it was counted twice, beside Marketing grown off the
    Allocated Expenses actuals), maintenance → Maintenance Salaries
    6030-8502; **2010's LIK Operating + Other → 8000-9900 "Payroll &
    Benefits"** (the 2026 LIK budget's account, inside the statement's LIK
    Management Clearing line — 2010's mapping has no salary line); **4900
    The Office Works: OW Direct (the secretarial staff) → Secretarial
    Salaries 6030-8502, OW Indirect (the supervisor) → Supervisory Salaries
    6010-8501**, as its 2026 workbook budgets them; 0800 / 9000 → 6010 / 6030. The draft reads the doc through
    `payrollDocForBudgets` (rent-roll SF, `withRollSqft`) so a building's
    share is the page's to the dollar. It REPLACED `payrollPools.ts`'s
    last-year +3% blocks, which remain only as the fallback with no payroll
    budget. Such a line is `pool` with `payrollBudget: true` — not typeable,
    no book-total box. Pinned by `payrollFlow.test.ts` (every dollar
    allocated lands) and `draft.test.ts`.
  - **WHERE PAYROLL LANDS** (`PayrollFlowCard`, bottom of the payroll page;
    owner: "worth doing a check that all payroll allocations flow correctly
    to their respective properties budgets"): every allocation by property
    and account beside the budget line it lands on (`payrollFlowCheck` — the
    draft's rule, run on the statement mappings by the payroll GET's
    `landing`), amounts live off the doc. Anything reaching no budget —
    Eastwick (9200, not budgeted), 0800 (no budget book) — is an amber
    pill and the header says how much: "$x REACHES NO BUDGET".
  - **THE PAYROLL INVOICER IS ALLOCATED BY IT** (owner, 12/2026: Randy Lee
    was in the 2027 payroll budget but not the allocation workbook — "follow
    the allocation from the 2027 payroll budget for this payroll now … in
    january use the 2027 budgeted payroll allocation"; `invoicerAllocation`
    in `lib/allocation/`, the ONE loader for parse-payroll, generate-all and
    the Avid send). A pay date in 2027 or later (`BUDGET_ALLOCATION_FROM`)
    takes EVERY employee's split from that year's payroll budget; an earlier one reads the workbook and fills
    anyone on the register it has no row for from next year's budget (else
    this year's) — the page says who. Each row is entity % × the fund's
    building share on the budget's own basis (`employeeShares`, the same
    arithmetic as `employeesForBuilding`), recoverable = maintenance; LIK →
    2010, Office Works → 4900, Interstate → 0800, Butler & Main → 9000,
    Eastwick → 9200 (the workbook's name column re-keyed by
    `withEastwickCode`), Middletown left off (Harry's
    accepted ~95%). Only percentages leave the budget, never pay. Register
    names are matched by first name + surname (`samePerson`). Pinned by
    `fromPayrollBudget.test.ts`.
  - **BUILDING SF IS LOCKED FOR THE YEAR at the first payroll allocated by
    it** (owner: "lets just follow the budgeted line … we rarely change
    allocations midyear"; `sqftForYear` in `payrollFlowLoad.ts`,
    `payroll-alloc-sqft/<year>`): the rent roll's SF then, kept, so a rent-roll
    change never moves anyone's building shares mid-year. The Payroll Budget
    page and the drafts read the same lock (the page says when it was set);
    before it, the live roll. An allocation % changed on the page still takes
    effect on the next payroll.
- **WORKERS COMP IS THE PREMIUM, SPLIT BY PAY — AND LIK'S INSURANCE IS BILLED BACK ONCE A YEAR** (owner, 12/21/26: "let me plug in the premium and divide it across employees by % of payroll … bill it once and recoup it all at once … lump those other policies in as well"; `insuranceBillBack.ts` pure, pinned by its test; `insuranceBillBackPdf.ts`; `InsuranceBillBackCard.tsx` on the ALLOCATED INVOICER (`/allocated-invoicer#insurance`, shown only to `canSeePayroll`; owner: "weird for the payroll budget to be the source of insurance invoice allocations" — the Payroll Budget links there; the card reads the SERVER's split only, never the payroll doc, and typing workers comp's amount there saves the payroll budget's `workCompPremium`); `GET/POST /api/financials/budgets/payroll/insurance`, behind `canSeePayroll`). The payroll doc carries `workCompPremium` (2027 seeded $2,549 — Howden invoice #16580, Sompo MWR30115899600, $2,495 + $54); when set, each employee's Work Comp is the premium × their share of PAY (salary + bonus + auto, `wagesOf` / `spreadWorkComp`, pennies to the highest-paid) and the column is read-only. A footnote under the pay table names the source — invoice, policy and dates (`workCompSource`). Howden's invoice (`INSURANCE_BILL_SEED`, 11/1/26 – 11/1/27: workers comp, professional liability $9,640, EPL $5,394, cyber $2,871.96, fiduciary $1,920 = $22,374.96, booked on 2000) is split ONCE by the same allocation weighted by pay — each employee's share down to the buildings as the payroll budget lands their pay — ONE invoice per property (`IN` + property + MMYY of the policy start, `IN40801126`, payable to LIKM4, the shared teal invoice look): workers comp on the pay accounts (6010-8501 office, 6030-8502 maintenance — recoverable —, 7110-8501 the marketing share; The Office Works' direct staff 6030-8502), the corporate policies on 6510-8501 Insurance, non-recoverable (owner: "put it in their insurance line … call it allocated"). 2010 is INVOICED its own share (owner, 12/22/26: "there should be an invoice for it") — workers comp on 8000-9900, the rest on 6510-8501 — and its invoice takes the rounding; Eastwick is billed to 9200; only a share with no property (Middletown) is not invoiced. 2010's carried-over "Liab" item ($7,236) is the SAME coverage and is seeded to $0 for 2027 (owner, 12/22/26), so the allocated row is 2010's whole Insurance line. The Send button opens a confirm read off the SERVER'S split, then `deliverInvoicesToAvid` (source `insurance`, period `ins-2026-27`, one email per invoice, Marie's summary, Drew copied), archived as sent (Invoice History → Insurance, the AP Outbox); once sent the amounts lock. **Each property's budget carries its share as "Allocated LIK Policies"** — a locked row on its Insurance line (the NON-reimbursable one where there is one, else the residential / reimbursable one), tagged Calc with the working on hover: the corporate policies only (workers comp rides the salaries through payroll), +3% for the next renewal, once in November (`allocatedPoliciesRow`, `insuranceBillBackLoad.ts`, applied in `draft.ts` AFTER the recoveries so no tenant pool or estimate carries it; kept out of the Budget Inputs save and the seeded-insurance comparison). **It publishes on 6510-8501, its own account**: where the Insurance line is another account (a centre's 6510-8502), Publish makes the line two account rows — the property's own figure and the allocation (`convertLine` in `publish.ts`) — so the Skyline import and the statements' Budget column carry it on 6510-8501.
- **A MONEY MARKET'S INTEREST INCOME IS CALCULATED, NOT TYPED** (owner, 12/21/26: Brookwood — "calculate the interest revenue only on this MM account vs typed"; Gray's Ferry the same; `interestIncome.ts`, pinned by its test). `INTEREST_INCOME_ACCOUNTS` names the ONE money market per property — 2300 → Liberty x6888 (3.15%), 4500 → Liberty x8086 (3.00%); its Interest Income (9190-*) is that account's balance — the latest Bank Balances import, else the balance the bank showed with the rate — rolled to January 1 compounded daily, then each month's interest on actual days added back. Locked (source `interest`, tagged Calc, its ⓘ the working). **THE RATES LIVE ON THE BANK ACCOUNT REGISTRY** (owner: "do you save all these interest rates with the bank account infos you should"): `interest` on each interest-bearing account in `lib/bank-rec/accounts.ts` (rate, as of, source, the bank's balance), read by `interestOf` — change a rate there, never in a budget file. **Bank Balances shows it**: each account chip reads "Liberty x8086 · 3.00%", the rate's as-of and source on hover, and the expanded account row carries it too (`rate` on the view's account); the hands-off LK Trust shows its accrual rate. **At a U&O property the line keeps its U&O DISCOUNT row** (9190-8501, Philadelphia's 1% — not the money market's): the interest goes on the line's other account and the two rows add to the line.
- **INCOME THE RENT ROLL DOES NOT CARRY IS READ OFF THE GL** (owner, 12/21/26: "miscellaneous needs to factor in the clear channel rent that is from the GL"; `glIncome.ts`, pinned by its test). Gray's Ferry's billboard (Clear Channel, 4500-3000) is a no-SF charge line with no base rent, so the rent projection never budgets it: its charges are found on ANY revenue account by payer or unit ref, laid over the last twelve posted months by calendar month, and carried FLAT on Miscellaneous as its own row (`partOf` the account it publishes on, tagged GL). What it posted to Miscellaneous's own accounts this year comes off the line first, so it is counted once — and a month NOT POSTED yet is this year's budget, which already carries it, so it comes off there too (`budgetedIncomeOut`; owner, 12/22/26: December showed it twice). **It is MISCELLANEOUS ONLY, never Rental Income** (owner, 12/22/26: "i want it in miscellaneous only … its not a retail tenant"): where the rent schedule / roll carries it (matched by unit OR by name), its rows come OFF the lease projection right after it is built (`movedToMisc` — out of Rental Income, Revenue by Tenant and the rent rows; its recon-only RET still budgets on the recon's full-year fallback), and those months — the schedule's — become its Miscellaneous row; its 2026 postings on Rental Income's accounts move with it in the 26 Reproj column, so both lines compare like with like. With no schedule row, the row is the GL's twelve months. Only when it IS added does a figure typed before `GL_INCOME_SINCE` give way (`glPricedSince` on the line, read by `staleOnGl`). A new one is one entry in `GL_INCOME_SOURCES`.
- **A LEASE IN PLACE CAN BE BACKED OUT** (`kind: "stop"` + `startMonth`,
  applied LAST in `projectLeaseRevenue` over every suite with a tenant). A
  tenant who will not pay — Rite Aid at 7010, in bankruptcy — earns no rent
  from that month, and so no recoveries (they follow rent's months). Every
  in-place lease is listed as `leasing.contracted` and shows a quiet "Back
  out" action on row hover (`.row-quiet-action`); it is NEVER a call owed, so
  it counts toward neither "To decide" nor the review's open calls. **A recon tenant on NO rent-roll suite
  (a recovery-only row — North Inc 7010-12349) is offered as a lease in place
  too** (`recoveryOnlyLeases` in `draft.ts`), so it can be backed out; it had no
  call and so no Edit / Back out at all.
  **A back-out can be ONE MONTH, or a range** (`endMonth` on `stop`, owner:
  "back out january revere rent"): the dialog's "Back out from" + "Through"
  (December = the rest of the year, the default and the old behaviour). Rent
  AND recoveries are out for those months only — `projectLeaseRevenue` and the
  `tenancy` wrapper in `reimbursementEstimate` both read the window. Labelled
  "Backed out Jan only".
  **A lease in place can also have its RENT SET** (`kind: "rent"`,
  `monthlyRent` + `startMonth`, default January; owner: "i need to override
  north inc rent … its a little challenging"): the row action reads **"Rent /
  back out"** → "Set the rent — type the monthly figure", keyed as $/mo (a
  recon-only tenant has no SF). Applied in `projectLeaseRevenue` beside the
  back-out — earlier months keep the lease's rent. A rent set on a unit with NO
  rent-roll suite (North Inc 7010-12349) becomes its own `rentOnly` row, merged
  onto the recon tenant in `combineTenantRevenue`; `rentOnly` rows are skipped
  as tenancy in `reimbursementEstimate`, so the rent never moves its
  recoveries. Not a deal: no TI / LC / commission. Pinned by
  `leaseRevenue.test.ts`.
  **Rite Aid (7010-12311) is backed out from January as a SEED**
  (`SEEDED` in `leasingAssumptions.ts`, every budget year from 2027): the
  owner asked for it when the page's save was refusing "stop" — the route kept
  its OWN list of kinds, which the back-out never reached, and the error
  rendered under the table behind the dialog. Both routes now read ONE list
  (`LEASE_KINDS` / `isLeaseKind`) and the dialog shows a failed save itself. A
  saved decision replaces a seed; undoing one ("Keeps paying") records the unit
  in the doc's `cleared` so the seed stays undone.
  **A back-out also stops RECOVERIES from its month on EVERY path**
  (`tenancy` in `reimbursementEstimate.ts` wraps the lookup): a recon tenant
  that matches no rent row used to fall back to a FULL year and never read the
  back-out, so Rite Aid would have kept paying CAM / INS / RET with no rent.
- **THE MANAGEMENT FEE IS A FORMULA: LAST YEAR'S RATE × THIS BUDGET'S GROSS
  REVENUE, MONTH BY MONTH** (`managementFee.ts`, source `fee`, pill "6% of
  revenue", not typeable). The rate is the one the budget of record's own
  formula carries (`ROUND(E$24*0.06,0)`, row 24 = TOTAL REVENUES = rental and
  other + reimbursements), read by the parser into `feePercent`; a property
  whose workbook has none keeps the grown figure. It is set before the
  recoveries (a business park's fee is RECOVERABLE, 6610-8502, so it sits in
  the CAM pool) and again after; where it is recoverable and moved, the
  recoveries run once more so pool and fee agree.
- **A FEE LINE NO RATE COVERS AND CARRYING A CREDIT IS $0** (owner, 12/21/26: 1100's 2026 reproj read a negative management fee; `clearCreditFeeLines` in `managementFee.ts`, source `fee-elsewhere`, tagged Calc): a reclass or reversal left this year's figure on the other fee account negative, and growing it budgeted a negative fee. The whole fee is on the formula line; a figure typed on the zeroed line still stands. The 2026 reproj column keeps the GL's credit (the two fee lines together tie).
- **2010'S FEE REVENUE (4510) IS THE SUM OF THE BUILDINGS' FEES**
  (`managementFeeRollup` in `draft.ts`, source `fee-rollup`): 2010's draft
  builds each fee-paying building's draft — the Management Fees page's set, so
  not LIK itself and not a fund (a fund's draft consolidates buildings already
  counted) — and totals their 6610 lines. The two sides of the intercompany
  entry therefore tie in the budget by construction. Hover a month for the
  buildings. It was slow by nature (every building's draft, minutes per open —
  owner: "taking a very very very very long time to load"), so the buildings'
  fees are KEPT (`feeRollupStore.ts`, ONE DOCUMENT PER BUILDING —
  `budget-fee-rollup-rows/<year>-<code>`, the old shared `budget-fee-rollup`
  doc read beneath; one shared doc lost a building's row when two drafts were
  built at once): `buildBudgetDraft` writes the building's row each time its
  draft is built, and 2010 reads the rows and builds ONLY the buildings with
  none (it used to build none once any row existed, so a building never opened
  was missing from 4510). A building that will not build is kept at $0. Only
  BUDGETED buildings pay (`paysFee` + `bookForProperty`) — never PHOMES or the
  unbudgeted land. The draft route
  keeps `maxDuration = 300` for that first build.
  **The line opens BY BOOK, as the LIK workbook lays its revenue out**
  (`feeGroups.ts`; owner: "break down the LIK management revenue into JV III,
  NI LLC, Shopping Centers, Residential … click into each"): JV III · NI LLC ·
  Shopping Centers · Residential (shown even at $0) · Other (only when
  something lands there, e.g. 4900). Each row is the sum of its buildings'
  kept fee rows and opens them in `PropertyBreakdownModal` (the roll-up's own
  donut + monthly bars + table). The rows carry no reprojection, and Publish
  sends them as descriptive rows under 4510-0000, as the workbook does.
- **Occupancy % opens Occupancy by Suite** (the Occupancy SF row was removed — owner; the SF lives in the hover and the modal) (`OccupancyBySuiteModal`, the
  Operating Budgets page's view): each suite's occupied SF by month, off the
  draft's own `tenantRevenue` (occupied = pays rent that month), dark green for
  a lease in place, light green for a leasing assumption.
- **A recovery line's month shows its tenants** (`recoveryMakeup.ts`): hover a
  CAM / INS / RET reimbursement cell for the top eight tenants and the YEAR's
  recovery ratio; click for every tenant (`RecoveryMakeupModal`). The category uses `basisForLine`, the same rule that
  put those months on the line. The pool is that category's reimbursable
  expenses: taxes for RET, insurance for INS (inside CAM for office), the rest
  for CAM.
- **Sub-lines carry "+3%" too** (buckets, items, GL accounts) — only while
  the row IS its reference (last year's budget for a seeded item, else the
  reprojection) × 1.03 and nothing on it is typed.
- **A line that is $0 every month carries no "+3%" / "Flat" / "Tax +3%"**
  (`growthOnNothing`, grid and line-history popup) — 3% of nothing is nothing.
  Nor does a line with ANY typed month (`growthOverTyped`), zeroed ones
  included: the grid kept "+3%" on a row someone had cleared.
  Pills naming where a figure COMES from (Leases, Recoveries, Payroll, % of
  revenue) stay even at zero.
- **A NEGATIVE REVENUE OR EXPENSE IS FLAGGED** (`negativeLines.ts`,
  `flagNegative` in `BudgetStatementTable.tsx`): a budget month or total below
  zero on a line (or its sub-lines / items) is filled amber, and a banner above
  the grid names the lines. Not the reprojection column (last year's actuals),
  not subtotals / NOI / cash flow (which can go negative), and not Debt
  Service (loan proceeds are a credit).
- **A LINE BUILT FROM PARTS CAN BE TYPED OVER AS A WHOLE** (owner: "needs to be easier to override and enter data"; `withLineOverride` / `LINE_OVERRIDE` in `draft.ts`, key `section::label#@line` in the typed-month store). A bucketed, itemized or account-split line used to be typeable ONLY through its rows (open ▸, find the right one), and typing the line itself on an ITEMIZED keyed line (9860's insurance) went to Budget Inputs — which an itemized line ignores, so a typed $0 reverted to the items on reload. Now any edit on the line itself (grid month, Budget cell, or the line-history popup) is a whole-line override that wins whatever its parts add to (`editLine` routes it as `account: "@line"`); the note says so, ↺ hands the line back to its parts, and Publish sends the overridden figure without the stale breakdown. Typing a bucket or item still works as before. Pinned by `lineOverride.test.ts`. **A keyed kind on MORE THAN ONE LINE (9860's two Insurance lines) saves PER LINE**: an edit on one of them (the line, or its base bucket) is that line's own typed months (`section::label`, honoured by `typedLine` for keyed lines), never the kind — saving the kind re-split it across both lines by this year's shares, so a $0 typed on one came back as $749. Every edit, an annual included, updates the cell at once (optimistic), before the draft rebuilds.
- **INPUT CELLS ARE LIGHT BLUE** (Excel's input-cell convention, as the old
  draft workbooks did): every cell the VIEWER can type — grid months, the
  Budget column, the line-history 2027 Budget row — carries `--input-cell`;
  a figure someone has typed over is bold `--input-typed` blue on top of it.
  White means calculated. Because it follows `canType` / `lineEditScope`, Greg
  sees only his expense lines in blue. Both tokens swap in the dark theme.
- **THE DRAFT PAGE'S WRITES GO OUT ONE AT A TIME** (`queued` in
  `draft/page.tsx`), and a reload waits for them. The stores rewrite a whole
  document per save, so a Tab across three months fired three saves that each
  read before the others wrote — the last erased the rest, and the typed
  months were gone on refresh (9510's Capital / TI). Never fire a store write
  from this page outside the queue.
- **EVERY BUDGET LINE TAKES A NOTE** (`lineNoteStore.ts`, `budget-line-notes`,
  keyed `section::label` per year + property; `POST
  /api/financials/budgets/line-notes`, anyone signed in, stamped with who and
  when; `LineNote.tsx`). The note's hover names WHO wrote it right under the
  text — "Drew · Nov 30, 2026, 3:12 PM", Title Case (owner: "so we know who
  made which notes"). The mark is invisible until the row is hovered while a
  line has none, and solid brand once it has one — forty icons on a quiet grid
  is the clutter the owner keeps removing. The draft route returns `notes`.
- **A TENANT WHOSE ESTIMATES JUMP CARRIES AN AMBER ▲** (`estimateJump.ts`):
  today's combined monthly CAM + INS + RET billing (rent roll) against the
  budget's, flagged at +15% AND +$100/mo — both floors, like every other flag.
  A tenant billed nothing today (new lease, lease-up, gross) is never flagged.
  It lives ONLY on CAM Estimates by Tenant ("▲ Big jumps" filter) — Revenue by
  Tenant carried a second copy and the owner removed it: estimates are that
  card's subject.
- **CAM / RET ESTIMATES (`/cam-recon/estimates`) IS EVERY PROPERTY, AND ONE
  MASTER SKYLINE IMPORT** (owner, 12/2026: "you only have 2025 and only have
  the office buildings? … all properties can be on one master tenant charge
  import file"). Shopping Centers, JV III and NI LLC, banded by property, each
  tenant's estimate billed TODAY (the year before the budget — what the
  statements / rent roll bill) beside the budget year's, the change and the
  plain-English why. The figures are each budget draft's own, KEPT per property
  (`keptEstimates.ts`, ONE DOC PER PROPERTY `budget-estimate-props/<year>-<code>`
  — the old shared `budget-estimates/<year>` is read beneath) whenever its
  draft is built: the draft route, and THE PAGE ITSELF — it rebuilds every
  property each time it opens (`POST /api/cam-recon/estimates`, three at a
  time, "Updating from the budgets · n of m"), showing the kept figures at
  once. No Build / Refresh button (owner: "why do i have to 'build' cam
  estimates it should trickle down from budget"). **SIGNED OFF IS LOCKED**
  (owner, 12/23/26: "i signed off on all properties estimates so they should
  be locked since thats whats getting imported to skyline"; `estimateLock.ts`,
  pure, pinned by its test). A property's sign-off locks its tenants'
  estimates, charges, reasons and backup in a document of ITS OWN
  (`budget-estimate-locks/<year>-<code>`, `ensureLock` in `keptEstimates.ts`):
  a budget rebuild only ever writes the kept row, so no rebuild and no failed
  read (a lock read THROWS) can move or drop it. A sign-off with a Skyline
  import downloaded since locks THAT FILE'S figures. The page, the master
  import, the budget's CAM Estimates card and its import, the book roll-up and
  the Budget Report all read the lock; what the budget gives now shows amber
  beside it ("budget 650", `driftOf`), a tenant added since is named as not in
  the import, and a locked estimate cannot be set by hand (409). The BUDGET'S
  recovery lines still follow the budget. **Unlock** (Drew / Alison / admin,
  asked first) reopens the sign-off and keeps a copy of the lock
  (`…-locks-released`). Downloading the import stamps each lock
  (`markExported`); the budget year's rent roll billing it (80% of the tenants
  whose CAM / RET moved, `rollShowsImport`) stamps it "in Skyline"
  (`markSeen`). The page stays on the year being imported until July
  (`estimatesYear`) — "next year" dropped it on January 1. Pinned by
  `estimateLock.test.ts`, `keptEstimates.test.ts`, `estimateImportCheck.test.ts`. A row's PDF is the
  `.doc-chip` with the document ICON ONLY (owner: "the standard was just the
  document icon"; the name on hover via `icon-tip`) — on both this
  page and the budget's CAM Estimates card. Export → the master import
  (`masterChargeImport.ts`): the team's workbook Upload box — Unit -CU |
  Seq 2/3/4 | Code | "<year> CAM Estimate" | M | 1/1 | blank | amount — NO
  header, each property's CAM then INS then RET, $0 lines off; a MACHINE
  IMPORT, never themed. **THE UNIT IS COLUMN A**: Skyline reads the first field
  as the unit. There is no Tenant Name column — it sat outside the workbook's
  box as a label, and exporting it put every field one column off (fixed
  12/23/26). **The Skyline steps are ON THE PAGE** (`SkylineLoadSteps.tsx`;
  owner: "add these instructions to the ESTIMATES page"): stop the prior year's
  charges, import, confirm — open until a rent roll shows Skyline billing every
  property shown (`locked.seen`; a sign-off alone does not fold them).
  **Estimates always shows in the sidebar under CAM** (owner, 12/23/26), not
  only while in CAM Reconciliation. **WHOEVER IS NOT IN THE SPACE ON JANUARY 1
  GETS NO 1/1 ESTIMATE** (`speculative` in `estimateWhy.ts`; owner: "there are
  none on vacant suites … we really care about the current tenants charges"):
  a vacant suite, an assumed lease-up, and a tenant **NOT IN YET** — `starts`
  on the row (`estimatesByTenant.ts`): billed nothing today and budgeted only
  from a month after January, the lease assumed or signed. Tropical Smoothie
  (2300-1879), named on the January 2027 roll at $0 and budgeted from August,
  was exported from 1/1: the roll names them, so `now` is zeros, not null.
  Never judge on `now.total` alone — a tenant settled at reconciliation (USPS)
  and a new lease budgeted from January (Salem 4060-500) are billed $0 today
  and stay. Never on this page, in a total or in any import; hidden on the
  budget's CAM Estimates card behind "n not in yet", where the row reads
  "starts Aug, not billed until then"; their charges are added in Skyline when
  the lease begins. Coming off never reopens a sign-off (`notIn` on
  `EstimateReview`, `isNotIn`) and reaches a property ALREADY LOCKED with them
  (`billedAtLock`, wherever a lock is read — the lock itself is not changed).
  Matched by unit AND name: a tenant replaced by one not in yet, or by an
  assumed lease-up of their suite, has LEFT and still reopens it. It replaced
  the office-only page that read one reconciliation. Pinned by
  `masterChargeImport.test.ts`, `estimatesByTenant.test.ts`,
  `estimateReview.test.ts` and `estimateLock.test.ts`.
  **THE REVIEW SUMMARY is the meeting / ownership copy** (owner, 12/2026:
  "scan for big changes and why … sort each property by biggest change … ready
  to share with ownership"; `estimateReviewSummary.ts`, pinned by its test):
  Export → Review summary (PDF / Excel), from the SAME kept figures the page
  shows. Properties in PROPERTY ORDER — shopping centres by code, then the
  office buildings by code (owner) — each property's tenants sorted by the
  SIZE of the monthly change (up or down); each tenant's reconciled actual,
  today, the budget year, the change $ / % (the budget year against TODAY'S
  estimate) and the why. NO sign-off status and NO Flag column (owner: "not
  relevant"; "give the comments more room") — a big change (the jump test,
  15% AND $100/mo, or a new charge) is the row's SHADING, explained in one
  footnote. PDF: landscape, the tenant backup's letterhead, page 1 the
  properties, then a page per property. Excel: a Properties sheet (each
  figure a reference to its subtotal) and a Tenants sheet (live subtotals, a
  grand total over the subtotals).
- **THE CAM ESTIMATES CARD IS SIMPLE — FIVE COLUMNS** (owner, 12/2026: "its
  messy and overengineered and hard to read … make it as simple and easy to
  understand and relay to a tenant"): Tenant (suite under it) · Today / mo ·
  {year} / mo · Change ($ over %) · Why. Three tiles (today, the year, the
  change). No sort / $-SF / filter toggles, no recon column, no recovery-ratio
  row, no CAM/INS/RET columns (the split is the cell's hover). **WHY is plain
  sentences a tenant can be read** (`plainWhy`, `estimateWhy.ts`): up to two
  expenses moving the bill, each with the BUDGET LINE'S NOTE where one was
  left ("Parking Lot Maintenance is up 180% — new parking lot expansion";
  `budgetNoteIndex` finds it by GL account, then name) — new snow first, then
  up to three expenses in all. **It says SPECIFICALLY WHY, not just the
  line** (owner, 12/2026: "it would just be nice to see specifically why not
  just the line item"; `rowsDetail` in `estimateWhy.ts`): a note left on a
  line's bucket, item or account ROW is read too, with its size only
  ("Parking Lot Maint. (+$377/mo vs '25) — $25,000 for new parking lot
  expansion" — no bucket name, no months). **NOTHING IS MADE UP**: with no
  note, no comment at all (owner: "not show comments like that … by not
  showing months and big projects" — the automatic "includes $6,000 Big
  Projects in Apr, Sep" is gone). The CAM / RET Estimates page's kept why
  follows on its next rebuild.
  **A TENANT'S ESTIMATE BACKUP IS ONE PDF** (owner, 12/2026: "pull a pdf
  quickly showing the 3 year history and then the comments for the 2027
  budget if they ask … formatted and professional"; `estimateSupportPdf.ts`,
  pinned by its test): **Download PDF for Tenant** in a tenant's window, and
  **Tenant backup (PDF)** in the card's Export menu for every tenant — and
  on **CAM / RET Estimates** (`/cam-recon/estimates`): "PDF for Tenant" on
  each row, "Tenant Backup PDF" on each property band, every tenant shown in
  Export (the data is kept with the estimate as `support` on `KeptTenant`,
  so a property kept before it reads "Refresh for PDFs"). ONE PAGE, the NNN
  quote's letterhead: the recon year's actual / today's estimate / the budget
  year's as tiles, a table and a BAR CHART by CAM / INS / RET, the Why bullets
  (with the budget notes) and a boxed **About these estimates** — estimates,
  not final; reconciled to actual as every year; a different estimate changes
  when they pay, not what they owe (owner: "they owe what they owe either
  way"), FOUR SENTENCES (owner: "tighten this up"): replaces your current
  estimates from the January <year> statement (the 2027 tile says "Starts
  with your January statement" too); your share of the year's expenses, not
  final charges; reconciled to actual as usual, so you only ever pay your
  share; "Items noted above are budget allowances, not commitments". **IT DOWNPLAYS INCREASES** (owner: "we
  want to downplay any increases"): no Change column, no "+$x a month" tile,
  the three years drawn alike (no highlighted 2027), "Main changes in 2027"
  (owner: a lot more goes into an estimate than its bullets), and the Why
  through `tenantWhy` — no "(+$x/mo)", no figure off our budget, every note
  "budgeted for …" ("Parking Lot Maintenance — budgeted for new parking lot
  expansion"; owner: "so that we arent like promising these things"), and
  snow "now included in the monthly estimate at the 3-year average" — NEVER
  "left out" / "not included" (owner: "it makes it seem like we forgot it");
  the snow paragraph opens "Starting in 2027, snow removal is included in your
  monthly CAM estimate".
  The staff screens keep the dollars. Anything new written for a tenant
  about their estimate follows the same rule. **NO EXPENSE-BY-EXPENSE BREAKDOWN by default** (owner: "thats effectively
  giving away our budget") — it is not in `EstimateSupport` at all; it prints
  only as the page someone asks for with PDF with Breakdown (below). Built from the card's OWN rows
  (`estimateSupportOf` over `plainWhy`), so it cannot disagree with the
  screen. **SNOW IS EXPLAINED
  ONCE, FOR EVERY TENANT** (owner: "snow is now being added into 2027
  estimates and will be estimated on 3 year averages … help spread the
  message so we dont need to redo it every time a tenant asks"): the Why
  reads "Snow (+$x/mo) — new in '27, half the 3-yr avg" (tightened,
  owner 12/2026; `tenantWhy` turns it into the tenant's wording) wherever the line is budgeted on the average, and the
  PDF carries an "About Snow Removal" paragraph with the property's three
  years and the average (the draft line's `snowAverage`).
  **An increase is coloured only past 10% AND $100+ a month** (owner, 12/17/26: "nobody is worried about $20/mo total increase") (owner, 12/2026: "only make it
  red if its over 10% increase"; `tone(n, pct)` on the card and the CAM / RET
  Estimates page): a smaller increase reads in plain ink, a decrease stays
  green, a tenant new from $0 counts as over. Rows, property bands, totals,
  tiles and the breakdown alike.
  **The columns are just "25*" · "26" · "27"** (owner: "we know thats its
  monthly"), a footnote under the table — "A month. * 2025 is the reconciled
  actual; 2026 and 2027 are estimates." — and a PDF icon in the LAST column of
  every row (the property band too, on the Estimates page). The reconciled
  actual beside the estimates shows the catch-up, so the why no longer says
  "this year's estimate was below what 2025 cost"; the same three on the
  Estimates page. A row opens the tenant (everyone): the sentence, today / recon / the
  year by CAM-INS-RET (its columns say the year and what each is — "2026 Estimate · Billed now", "2025 Actual · Reconciled", "2027 Calculated · From the budget", "2027 Estimate · What bills in Jan"; owner: "i dont follow"), and the expense-by-expense breakdown with each line's
  note; Drew / Alison / admin set an estimate by hand there. The recovery
  review banner stays, one line per group. Pinned by `estimateWhy.test.ts`.
- **A TENANT PAYS ON ITS LEASE'S AREA** (`lib/cam/leaseArea.ts`,
  `LEASE_AREA`, pinned by its test; owner, 12/17/26: "make sure youre taking
  their lease language"). Where a reconciliation was keyed on another area
  than the lease states and the share is Leasable Area ÷ Leasable Area (not
  stipulated), the budget re-bases that tenant's shares on the lease's area
  (`withLeaseArea` in `reimbursementEstimate.ts`); a recon already sent is
  never changed. North Inc 7010-12347: lease item 8 "approximately 3,839
  rentable SF" (= the rent roll); the 2025 recon used 3,845 (~$42 on 2025).
  Build the 2026 roster at 3,839. A recon SF that differs from the rent roll is
  a NOTICE ("the estimate follows the reconciliation's"), never a problem —
  small variances noted in the workbooks are expected.
- **A FALLING ESTIMATE IS HELD AT TODAY'S BILLING** (owner, 12/17/26: "if a
  tenants estimates fall below their current estimates it should just keep
  them flat and not reduce"; `estimateRows` in `estimatesByTenant.ts`, pinned
  by its test). EACH CHARGE ON ITS OWN: a CAM / INS / RET estimate the budget
  brings below what the tenant is billed today stays at today's figure
  (`WhyPart.held` = the lower figure the budget came to; one that rises still
  rises) — imported exactly as billed, not rounded to $5. Every tenant,
  office included, EXCEPT Wakefern 4500-3021 (`FOLLOWS_BUDGET_DOWN`); never a
  charge set by hand, collected at recon or billed quarterly, and never a
  tenant with no rent in the budget year or backed out (still $0). The
  BUDGET's recovery lines stay what the budget came to — the extra is billed
  and credited at reconciliation — so the tie-out sets it aside
  (`TiePart.heldFlat`) and the recompute check reads `held`. The window shows
  "held at today · budget $x"; the staff Why leads "Held at '26 CAM
  ($x/mo; budget $y/mo)" (owner's wording, 12/17/26), and lists NO increases under a held charge (owner: the net is lower / flat — only that part's expense lines go; a base-year reset and a part that rises stay); the tenant PDF says it "stays at the
  current monthly amount".
- **CLICK A TENANT FOR THE $ BY EXPENSE, TO SHOW THEM** (owner, 12/28/26: "see
  the $ breakdown by cam expense to show tenants. like of the $65 CAM estimate,
  snow is $X of that"; `estimateSplit.ts` pure, pinned by its test;
  `EstimateBreakdownTable`, one table for the CAM / RET Estimates page's tenant
  window and the budget's CAM Estimates window). Each expense's part of the
  figure BILLED, to the cent: the tenant's share of each line, the admin fee,
  then what stands between them and the bill as its OWN row — the $5 rounding,
  "Kept at your current monthly amount" (held), an adjustment (set by hand) —
  never spread over the expenses. THE TENANT'S OWN DOLLARS ONLY: no building
  cost, no share %, no comparison. **PDF with Breakdown** adds it as page 2 of
  the tenant's backup PDF; every other tenant PDF stays without it. An office
  tenant's lines are what is over its base year. Parkwood (7010), estimated on
  the pool's change, splits by the reconciled lines the pool grew from
  (`reconLines`), its snow named apart. **A LOCKED estimate keeps its
  breakdown**: stored beside the lock (`budget-estimate-lock-splits`, never in
  it) the first time the budget still gives exactly the locked figures; where
  the budget has moved, the difference is "Not in the budget now", with a
  banner, and the PDF is off until it is signed again.
- **SNOW A LEASE BILLS DIRECT IS NOT IN THE MONTHLY ESTIMATE** (owner, 12/28/26:
  "we need to make sure that snow isnt in ther monthly estiamte"). Nancy's 2026
  leases and renewals: Snow Removal Costs "shall be excluded from the
  determination and calculation of Operating Costs", billed at the tenant's
  Proportionate Area "in the month following the Landlord's receipt of
  invoices". Those tenants are Nancy's **Snow Billed Direct** list on the
  Leasing page (`snow-base-exclusions`; `snowOut` on the office method). A base of $0 used to put their FULL share IN the estimate, so
  it would have billed twice; now the snow line is out of both budget and base
  from the effective month (`directSnow` in `reimbursementEstimate.ts`), the why
  says "Snow billed direct per lease, not in the estimate." and the tenant's PDF
  says it too. Pinned by `officeBase.test.ts`.
- **NOR IS IT IN THE YEAR-END RECONCILIATION OR A MOVE-OUT'S FINAL BILL**
  (owner, 12/28/26: the direct snow invoices are "going out"; `snowDirect.ts`
  pure, pinned by `snowExclusion.test.ts`). It used to zero only the BASE year,
  billing the full share again on top of the invoices. From the lease's
  effective month snow leaves BOTH sides of the Snow Removal line
  (`snowInOpex`), NNN and total-stop leases included. In the year the lease
  changes, the snow posted BEFORE that month (the GL's own months,
  `snowMonths` on the pool) is still reconciled, over the WHOLE base year: 2026's
  fell in January–February, before every one of these leases changed, so those
  tenants still owe it. **A direct snow bill is never ESCROW**
  (`isDirectSnowBill`, `direct` on the escrow read): the GL carries Skyline's
  charge CODE ("CAM to 4060-207"), so the charge has to say snow or carry an SN…
  code; keyed as CAM it reads as an estimate and would be credited back. Every
  statement carries `snowDirectNote`; Recoveries by line names the part "Snow
  billed direct". At Buildings 1, 2 and 4 snow is inside the condo fee, which is
  not split.
- **BASE-YEAR RESETS ARE READ FROM THE STORE THE LEASING PAGE WRITES**
  (`base-year-resets-v2`, `loadBaseYearResets`). The recon and the estimates read
  the old single document, which that store's migration deletes, so a reset
  recorded on the page reached neither. The form takes this year or NEXT as the
  new base (S&S Activewear 4060-402: "reset to 2027 effective 12/1/2026").
- **CAM ESTIMATES BY TENANT** (`estimatesByTenant.ts`,
  `EstimatesByTenantCard.tsx`, its own card below Revenues). The REVIEW before
  the estimates are imported into Skyline as each tenant's monthly charges,
  and the answer when a tenant pushes back — NOT tenant letters, and NO base
  rent (owner). Per tenant, monthly: CAM / INS / RET billed TODAY (rent roll),
  the recon year's ACTUAL (amount due ÷ 12, off the engine's `method.recon`),
  the BUDGET (each category averaged over the months billed — the same
  `monthlyEstimate` the ▲ flag reads), the change $ and %, and **WHY**, in
  dollars: the CATCH-UP from today to the reconciled actual, then the BUDGET
  change (pool %, share, cap) — "+$140 to the 2025 actual · +$40 budget (CAM
  pool +6.0%)". A backed-out lease, a lease-up and a newer lease say so.
  - **RETAIL CAM IS BUDGETED LINE BY LINE, AS THE OWNER'S ESTIMATE WORKSHEET
    IS** (`retailCamBudget.ts`, fed `camLines` — the draft's reimbursable
    lines — by `draft.ts`). Each recon CAM line takes ITS OWN 2027 budget
    line (GL account → sub-line or single-account line; else name; Liability
    Insurance → the Insurance line's Liability bucket), then the recon's own
    formula: the tenant's excluded lines struck, the controllable cap grown
    to the budget year, × PRS, + admin % × PRS × the pool less its
    admin-excluded lines. Pinned by `retailCamBudget.test.ts` against the
    Wakefern (4500-3021) worksheet: $386,433 pool → $262,620 + $6,353 =
    $268,973. It REPLACED recon due × (2027 budget ÷ 2026 reprojection),
    which put the 2026 → 2027 swing on the 2025 actual (snow 51K → 87K → 50K
    read as a 43% cut to 51K) — "im getting different numbers". A line with
    no budget match keeps that ratio and is starred (`from: "ratio"`). Not at
    a mixed centre (7010), whose retail pool is an allocation of each line.
    **INS the same way** (`insuranceBucketBudget`): the pool is the Insurance
    line's PROPERTY bucket (liability is a CAM line), × the tenant's INS PRS
    — it was the recon's property premium × the WHOLE Insurance line's change,
    liability included, which put 4500's pool at $16,027 against a $12,192
    property budget. A tenant whose INS is the liability line (Wawa at 2300)
    reads the Liability bucket; no bucket on the line → the old ratio.
    The CAM cell's hover IS the worksheet (`CamWorksheet`): each line's
    2027 BUDGET only (owner: the recon year does not belong on the budget's
    hover), then GLA → SF → PRS → tenant CAM
    expense → admin fee (on its base, † lines excluded) → total → monthly.
    The RECON-YEAR column's cell hovers that year's own working instead
    (`reconTip`, off `method.reconCalc`): each category's pool × PRS
    (+ admin, occupancy) = the amount due, and a month.
  - **EACH 2027 CAM / INS / RET CELL HOVERS ITS OWN CALCULATION** (owner: "i
    need to follow the calculation flow"; `calcTip` in
    `EstimatesByTenantCard.tsx`) — on the cell, not in the Why hover, which
    was "way too busy" with all three stacked in it. For a retail tenant on a
    recon, each category reads: Expense (the budget pool this tenant shares in — after its
    excluded lines and cap) → Applicable GLA → Tenant SF → Tenant PRS (marked
    "stipulated" when it is not SF ÷ GLA) → Tenant est. expense (expense ×
    PRS) → + admin fee / − RET discount → the year → Est. monthly charge
    (year ÷ months billed, to $5). Carried as `method.basis` (`retailBasis`
    in `reimbursementEstimate.ts`): the engine budgets recon due × the pool
    ratio, which IS the recon formula run on recon pool × ratio, so the rows
    add to the budgeted figure to the dollar (admin = year − share). A
    recovery-ratio cap that trimmed the year shows as its own row. An office
    tenant's CAM cell carries its line-by-line base-year working. The Why
    hover keeps only today → recon actual → budget and where today came from.
  - **An estimate can be SET BY HAND** (Drew / Alison / admin, a REASON
    required — the tenant will ask; `estimateOverrides.ts`,
    `estimateOverrideStore.ts` → `budget-estimate-overrides`, `POST
    /api/financials/budgets/estimate-overrides`). The override IS the budget:
    `applyEstimateOverrides` lays it over the reimbursement estimate before the
    recovery lines are read, in the months the tenant is billed, so the lines,
    Revenue by tenant and the import all carry it. The engine's figure is kept
    (`computed`) and shown beside it; "Back to computed" clears it.
  - **CLICKING A 2027 CELL SHOWS WHAT MAKES UP THE ESTIMATE, EXPENSE BY
    EXPENSE, AGAINST LAST YEAR** (owner: "be able to clearly be like 'xxx
    expense increased xxx and thats why your estimate is higher'";
    `breakdownRows` / `EstimateBreakdown` in `EstimatesByTenantCard.tsx`, in the
    set-by-hand modal). One row per CAM line (its budget × the cap scale × the
    tenant's PRS), the admin fee, insurance and taxes, beside the recon year's
    actual for the same line at the same share; the expense's own change % and
    the tenant's change, sorted by change (or size), Annual · Monthly · $/SF
    (`SegChoice`, ReprojTable.tsx), and a sentence to read to the tenant ("Up
    $85 a month from the 2025 reconciliation — mostly Snow Removal up 40%
    (+$52)…"). Both columns tie to the totals: a recovery-ratio trim and the
    recon's cap / occupancy / rounding are their own rows. Office lines show
    budget − base; their recon is one row (not kept by line). The rows live in
    `lib/financials/budgets/estimateBreakdown.ts` (pure, pinned by its test).
  - **THE WHY COLUMN NAMES THE EXPENSES** (owner: "x expense is driving it"):
    for a retail tenant budgeted line by line, `expenseDrivers` / `driverText`
    give "+$185/mo: Snow Removal +$140 (not in today's estimate) · Landscaping
    +$30, line up 50%" — up to three lines moving the bill the same way, each
    $5+ a month, plus any catch-up to the recon actual no line explains. **SNOW
    IS NEW FOR EVERY SHOPPING-CENTRE TENANT IN 2027** (owner, 12/2026: "now were
    adding in a new expense … isnt that part of the sharp increase"): all five
    centres' 2026 ESTIMATED CAM Billings workbooks zeroed Snow Removal
    (6370-8502), so a retail tenant budgeted line by line has its WHOLE snow
    share as a driver (`notInToday`), and `plainWhy` LEADS with it, in dollars:
    "Snow Removal adds $140 a month — it was left out of this year's estimate."
    Every other driver now carries its monthly dollars too.
    **A CAPITAL PROJECT BILLED FOR THE FIRST TIME IS NEW TOO** (`newCapex` —
    a `from: "capex"` line with no recon-year actual; owner: Brookwood's Cap Ex
    Amortization is "a big chunk of the cam estimate increases"): led with
    snow, named with the project and its term ("adds $X a month — your share of
    the capital cost for the parking lot paving (2021), newly amortized into
    CAM, billed 2026–2031"). The breakdown modal carries the project's ⓘ
    (`CapexInfo`). **A CURRENT ESTIMATE SET IN ERROR IS SAID FIRST**
    (`ESTIMATE_ERROR_NOTES` in `estimateWhy.ts`, keyed unit ref → that
    estimate's year): Wawa at Brookwood's 2026 RET / INS were the 2025 recon
    BALANCE ($64 / $116 a month), not the full share — so 2027's ~$1,000 RET
    reads as a correction. The note is BUILT FROM THE ROW'S OWN FIGURES
    (`errorNoteText`: today, the recon year's actual a month and the new
    estimate, part by part), so it can never disagree with the table beside it
    (owner: "more specific and detailed … thats like 600%").
    **A TENANT ON NO RECONCILIATION JUST SAYS "NEW"** (`reconStanding`;
    owner, 12/2026: "can you just say new tenant … like simple … for all the
    new tenants … just say new"): "new tenant" in the row's MUTED META LINE
    after the suite (`metaOf` — no amber badge line; owner: it "doesnt fit any
    of the formatting guidelines"), beside "renewal assumed from <Mon>" (a
    renewal call past the lease's end — it read "assumed lease" under Hunan
    Wok) / "starts <Mon>, not billed until then" (not in yet) / "assumed
    lease-up" / "billed quarterly", and the why leads with one
    line — "New tenant — CAM 4.62% · RET 4.62% · 10% admin per lease" —
    whenever its lease began, and NOTHING ELSE: no line is measured "vs '25"
    for a tenant who was not there in 2025 (owner: "thats so dumb they
    obviously werent even there at the time"). No "Not on
    <year> recon" / "check the recon roster" warning. The tenant's PDF gets a
    neutral line ("Your 2027 estimate is your lease share of the 2027
    budget"). Pinned by `estimateWhy.test.ts`.
    **THE WINDOW TIES TODAY'S BILL TO THE NEW ESTIMATE** (owner, 12/2026:
    Dunkin read "+$318 a month" on the row and "−$32" as the breakdown's
    total — "it feels off sync"). The breakdown measures each expense against
    the recon year's ACTUAL ("vs 2025"); the row against what is billed TODAY.
    A **From today's bill to 2027** bridge under it adds up: billed now · the
    2026 estimate below / above the 2025 actual · expense changes (the table)
    · rounding = the 2027 estimate and the row's change (`Bridge` in
    `EstimatesByTenantCard.tsx`). The 2027 estimate is ALWAYS the tenant's
    share of the 2027 budget; the 2025 actual is only the yardstick (owner:
    "wouldnt the 2027 estimate be built in 2027 budgets???").
    **THE ESTIMATES ARE A GUT CHECK AND ONE SIGN-OFF PER PROPERTY** (owner,
    12/8/26, after a three-way review with per-tenant sign-offs was built and
    pulled back: "its adding work instead of just being a quick gut check and
    sign off … the budgets are made … i dont know why tenant estimates is the
    time to tell me something missing … obviously if theres a known issue then
    say … estimates that will get cleaned up and reconciled";
    `estimateReview.ts`, pinned by `estimateReview.test.ts`). The budget is the
    decision, so NOTHING about it is raised here — no per-tenant exceptions
    (big jump, set by hand, lease share, cap, new tenant, to $0), no "no budget
    line", no "Recoveries to review" banner on the card. Two checks run
    quietly and speak only on a KNOWN problem, one specific line each
    (`propertyIssues`): an estimate that does not follow its own budget (the
    independent recompute — retail lines × PRS + admin, office over base, the
    draft's own figure per GL account / insurance bucket, the roll's SF; off
    $5+/mo) and estimates not adding up to the budget's recovery line ("Real
    Estate Taxes estimates are $1,200 a year short of the budget's … line").
    **A gap between the estimates and a recovery line is a NOTICE, not a problem** (owner, 12/17/26: "indicate thats the cause of the variance as a notice but its not a problem"; `propertyNotes`): an info banner under the sign-off says where it comes from — each tenant whose share of the line its estimate does not bill ("the budget carries $x, the estimate bills $y"), or the part of the line no tenant explains — with reconciliation collections, lease-ups and rounding already set aside. Only an estimate that does not follow its own budget is a problem (`propertyIssues`). **ONE SIGN-OFF**: "Looks good — sign off" on the card (`EstimateReviewPanel`,
    key `PROPERTY_KEY`, Drew / Alison / admin, no note required). **THE FIGURES
    SIGNED ARE KEPT WITH IT, AND IT STANDS UNTIL A TENANT'S OWN ESTIMATE MOVES**
    (`signedFigures.ts`, pinned by its test; owner, 12/22/26, shown "15
    properties not signed off yet": "thats not true … i approved like all the
    properties estimates already"): it had held only while a fingerprint of
    everything matched, budget totals included, so any dollar of change undid
    it. A charge moving more than $25 a month from the SIGNED figure
    (`MOVE_FLOOR`), appearing or disappearing, or a new tenant in the suite
    reopens the property and NAMES the tenant, old figure → new, on the card
    and on CAM / RET Estimates — which signs off there too (Sign Off, Sign Off
    All n). The fourteen made before the figures were kept read
    `signedFigures.json` by fingerprint. A known problem holds the import,
    signed or not. NEVER say "not signed off yet" of a property that was.
    It releases the card's Skyline import and that property on the CAM / RET
    Estimates page's master import (`keptGate`). The tenant row carries no
    review label (its recon standing line stays). **7010 carries no Catch-up
    bullet** (nor the "All other lines & rounding" remainder): a mixed centre
    is estimated on the pool's change, so the catch-up is no specific edit
    (owner; `portion` on the row). A locked (signed off) property is not gated — signing off locks it (`estimateLock.ts`), so the "moved since" rule only speaks for a sign-off that has no lock.
    **7010 NAMES ITS SNOW** (owner: "surprised to see the addition of snow
    isnt one of the call outs"): a mixed centre is estimated on the pool's
    change, so its CAM was one row; `mixedSnow` (the snow in the retail pool,
    eased + full) rides on each retail tenant's `basis.cam.snow` and the
    breakdown splits CAM into **Snow Removal** (share × snow × (1 + admin)) and
    **All other CAM**, adding to the same total. The window's CAM / INS / RET
    table has a **Total** row.
    **A CHARGE RECLASSED BETWEEN TWO LINES IS ONE DRIVER, ITS NET** (owner, 12/21/26, Brookwood: "parking lot cleaning is up but really only because we reclassed it out of parking lot maintenance"; `RECLASS_PAIRS` / `mergeReclassPairs` in `estimateBreakdown.ts`, pinned by its test): where Parking Lot Cleaning and Parking Lot Maintenance move OPPOSITE ways against the recon year they read as one "Parking Lot Cleaning & Maint." line at their net — a pure reclass nets to nothing and leaves the Why; both moving the same way stay two lines. A new reclass pair is one entry there.
    **THE STAFF WHY NAMES THE LINES — NO CATCH-UP** (owner, 12/8/26: catch-up
    lines "arent specific to what the change is and i can compare to 2025
    right there … that will clean it up more too"; pinned by
    `estimateWhy.tieout.test.ts`). Each bullet is a named line with its
    dollars and what it is measured against: a line today's estimate does not
    carry at all (retail snow, a new capital project) is its "full share";
    every other line is "vs '25" (Real Estate Taxes reads **RET**,
    Insurance **INS** and Maintenance **Maint.** on the staff screen — owner — and back in full on the
    tenant's PDF via `tenantWhy`); a charge settled at reconciliation reads
    "Settled at recon — $39,299/yr". There is NO "Catch-up" bullet and NO "All
    other lines & rounding" remainder — the window's 2025 / 2026 / 2027 tiles
    show the gap. A note left on a bucket / item row reads as its size and the
    note — "Parking Lot Maint. (+$377/mo vs '25) — $25,000 for new parking lot
    expansion" (the tenant's PDF drops the figure: "budgeted for …"). The lines run BIGGEST DOLLAR IMPACT FIRST (owner, 12/2026),
    snow and a new capital project included by size. The tenant's PDF still gets the no-figures catch-up sentence
    when it is most of the change ($25+/mo, same direction, half or more). Same audit:
    office snow is never CLAIMED "left out of the '26 estimate" (it was a
    60–160% guess; only retail, where the owner confirmed the 2026 workbooks
    zeroed it); a new tenant's PDF line says how it is ACTUALLY estimated
    (held at today's billing / base year / gross / pro-rata share of the
    budget); Wawa's note no longer claims "in line with 2025"; the tile reads
    "Change vs today" and "up 15% & $100+/mo" (the flag's real test); the
    Tenant backup PDF is described without "the expenses" (it has none). **THE WINDOW READS AT A GLANCE** (owner: "simplify this
    even more … bolder and digestible at a glance"): the change big ("+$318 a
    month", "$1,962 today → $2,280 in 2027"), THREE tiles IN YEAR ORDER
    (owner: "sequential like 2025 2026 2027") — 2025 actual cost, 2026
    estimate · billed now (± vs 2025), 2027 estimate (± vs 2026) — the why
    as bullets, one table by CAM / INS / RET (2025 actual · 2026 now · 2027, a row
    no one pays dropped; no Calculated column — "calculated $x" shows under a
    typed-over figure), and the expense-by-expense table folded under
    "Expense by expense". The reason box and Save appear only once a figure is
    typed over (or it already was). The three tiles replaced the bridge.
    **A TENANT BUDGETED NOTHING SAYS WHY** (owner, 12/2026: Petroski and Hair
    Wizards at 7010 read "Backed out of the budget" — "did someone manually
    back them out?"): the card used to print that for EVERY $0 row. Now
    (`reasonCore`, pinned by `estimatesByTenant.test.ts`) only a real back-out
    call (`RentRow.stopped`, from the `stop` decision) says "Backed out … by
    <who> — <note>"; a lease that ended with no call reads "Lease ended
    MM/YYYY, no renewal call made — no rent, so no recoveries budgeted"; a
    lease that runs on with no scheduled rent points at the schedule import
    (`RentRow.leaseTo`, the roll's Lease To). Recoveries follow rent's months,
    so no rent means no recoveries.
    **"What makes up" carries 2026 TOO** (owner: "should also have 2026 not
    just 2025 and 2027"): Expense · 2025 actual · 2026 now · 2027 · vs 2025,
    GROUPED by CAM / INS / RET. Today's estimate is one figure per category,
    so a category of one row shows it on that row; a category of several
    (retail CAM line by line) gets a bold subtotal row carrying it, its lines
    indented under it with no "now" of their own. An expense's own % move sits
    under its name ("expense +12%") — the Expense change column went. **Brookwood's is NOT new either** (owner, 12/2026): billed
    since 2021 INSIDE Parking Lot Maintenance (2024: $55,597.44 = $46,353.44 +
    $9,244.00 of repairs), 2025 skipped (`recoveredSince`, `missedYears`), so
    2025 NOT billed late — the term runs to 2031 instead of 2030 to add it on (owner); its why reads "billed since 2021 through 2031 … billed at year-end inside
    Parking Lot Maintenance and is now in your monthly estimate". From 2026
    the recon bills it as its OWN line and BACKS the booked journal entry
    (Dr 6360-8502 / Cr the 6360-9999 contra, capped at the year's amount) out
    of Parking Lot Maintenance (`bookedOut` in `loadResult.ts`), so it is
    never counted twice. The 2026 estimates fell because both it and snow
    were left out of the pool ($220,842 vs 2024's $281,567). Lafayette Hill's Parking Lot Cap Ex is NOT new — the same
    $35,571 was in the 2025 recon and the 2026 estimates — so it moves nothing. Office tenants' snow
    is an ordinary line vs the recon year — never claimed as left out.
  - **THE SHARES (PRS) ARE ON THE CARD** (owner, 12/2026: "i need to know
    what the tenants PRS is for these estimates … i should be able to check
    the PRS calculations"): "Show each tenant's share (PRS)" adds CAM / INS /
    RET PRS columns — each hovers SF ÷ the pool's GLA, the lease-stipulated
    share where it differs (amber, *), admin fee and RET discount — and a
    total row adding the shares (red past 100%: billed more than once).
    **The recovery check's CAM pool carries the amortized capex**
    (`capexPool` in `draft.ts`): it is not a budget line, so Brookwood's
    $46,353 of tenant capex recoveries had read as CAM over-recovery.
  - **"RECOVERIES TO REVIEW" NAMES THE TENANTS** — no longer drawn on the CAM
    Estimates card (owner, 12/8/26: too busy; `diagnoseRecovery` stays for
    the Recovery Check) (owner: "call out specific
    tenants paying above their share … or is it from the annual recon";
    `diagnoseRecovery` / `mainCause` in `recoveryDiagnosis.ts`, pinned by its
    test). A group over its ceiling lists each tenant $250+ a year above its
    SQUARE-FOOT share of the pool (pool × SF ÷ the recon's GLA, + its admin fee,
    for the months billed), largest first, with the first cause that fits: set
    by hand · held at today's billing · assumed (lease-up / newer lease) · a
    share the lease STIPULATES above its SF · a pool bigger than the budget's ·
    simply above its share. It says which cause carries most of the excess,
    whether the tenants' CAM shares add up past 100%, and whether the recon
    year ran as high (then it is the leases, not the budget). "Show these n
    tenants" filters the table to them.
  - **"BILLED TODAY" IS READ OFF THE MONTHLY STATEMENTS — ONE SOURCE**
    (owner: "we have to make it work using the monthly statements report";
    `statementBilling.ts` / `statementBillingMath.ts`, `currentBilling`). Every
    statement line carries its DATE and its kind (`classifyCharge`), so each
    tenant's newest statement month (of the last 6 imported) gives rent, CAM,
    INS, RET and U&O charge by charge — dated, owed, not a year-end adjustment
    (`reconYear`), not a credit. It is the only report that splits
    Philadelphia's Other Expense (INS + U&O in one rent-roll figure: Victra at
    4500 $234 = $20 INS + $214 U&O; McDonald's $492 is all U&O).
    A kind the statement month has NO line for falls back — CAM / RET to the
    rent roll's columns; INS to Other Expense, or in Philadelphia to the
    estimate REBUILT THE WAY IT WAS SET — the last recon's INS amount due
    (full-year), to $10, ÷ 12, to $10 (`nextYearEstimate`'s rule): Fresh
    Grocer 4500-3021 $8,336 → $700, what it is billed; JP Morgan, Nail
    Parlor, Hilti and Victra all tie the same way. It used to read last
    year's ESCROW ($7,200 ÷ 12 = $600), a year stale — and the cell
    says so (italic), because the report is OPEN ITEMS: a tenant who has paid
    shows no line. Run the export on the 1st–2nd, before payments, and nearly
    every tenant reads off the statement. The card counts it ("Today from
    statement · n of m", a "Not on statement" filter), and where the statement
    and the rent roll DISAGREE the cell is amber and the hover gives both
    ("Statement ≠ rent roll" filter) — the two sources are checked against
    each other, never silently mixed. U&O is reference only, never an
    estimate, never imported. The ▲ flag on Revenue by tenant reads the same
    function. The operating statement's RENT CHECK does not check a
    Philadelphia insurance line at all (`checkBasisForLine` → null, the
    per-tenant GL summary instead): comparing insurance billed to INS + U&O
    read every U&O dollar as insurance never billed. The budget's recovery
    mapping keeps `basisForLine`, since a line's category does not change with
    the city.
  - **Seeded estimates** (`SEEDED` in `estimateOverrides.ts`) — a billing
    arrangement the engine cannot see, laid under the stored overrides; a
    stored clear keeps the seed undone. (McDonald's $0 RET seed is retired —
    `reconOnlyParts` covers it and keeps the revenue.)
  - **The Skyline import** is the CAM recon's own recurring-charge CSV
    (`SkylineChargeRow` / `chargeRowsToCSV`: unit `<ref>-CU`, CAM seq 2, INS 3,
    RET 4, freq M, effective 1/1) — a computed estimate ROUNDED TO THE NEAREST $5
    (owner: "cleaner and easier", $603 → $605; `round5`, in the table AND the
    import, so the two show one figure; the CAM recon's own Estimates page
    (`nextYearEstimate`) rounds its monthly figure to $5 too), an override
    exactly as keyed. The
    owner may send Skyline's exact format; if it differs, change
    `skylineEstimateRows` only. The review WORKBOOK (`estimatesExport.ts`) is
    a separate themed document with live formulas and the why.
- **THE RECOVERY CHECK IS A REVIEW, NEVER AN ADJUSTMENT** (`recoveryCheck.ts`,
  `RecoveryCheckCard` on a book's "All …" tab; code first, then name). Each
  property's recoveries ÷ its recoverable pool, CAM + INS together and RET
  alone. It used to SCALE a group back to 100% of its pool — the owner removed
  that: a fully leased NNN centre with admin fees legitimately recovers MORE
  than its pool, so a cap cut real revenue. A group is only FLAGGED ("to
  review", amber) above the pool × the higher of the recon year's ratio and
  115% (`ADMIN_ALLOWANCE`, the highest admin fee on any lease). 4500's 2× RET
  is the case it exists for. The card shows the BUDGET YEAR's ratio only — no
  recon-year column beside it (owner: "we need 2027 recovery ratio here not past
  years"); the recon ratio still raises the review ceiling behind the scenes.
- **REVENUE BY TENANT CARRIES ONE PILL: DECIDE** (owner: "this section feels
  very busy"). A call still owed is the amber DECIDE — the exception; a MADE
  call is a quiet "Edit call" row action (like "Back out") because the row
  already shows it — rent starting in November IS the lease-up. The decision
  is named in the month cells' hover ("Leasing call: Lease-up Nov ·
  $15.00/SF"), which also shows the OTHER unit ($/SF annualized in the $ view,
  dollars in the $/SF view). No GROSS pill (the hover says it). ONE total row
  — the view's own (Gross revenue / Total recoveries / Total CAM …), its label
  hovering the split by part and the line each lands on; the red "doesn't tie"
  row still appears for a part that misses its line. `decisionLabel` is
  exported and proper case.
- **A TENANT'S DETAIL IS A CLICK, NOT A HOVER** (`TenantDetailModal.tsx`,
  owner: the hover was "very busy and crowded"). Click the name on Revenue by
  Tenant: Base Rent / Recoveries / Gross tiles (with $/SF), a Monthly billing
  table (today → budget, change, year), and the methodology as a table with a
  column per category (PRS, recon due, pool change) plus one line of facts
  (admin fee, cap, exclusions, part year). The hover keeps only the year by
  part. $/SF is never labelled "annualized" — a $/SF rent is annual by
  convention.
- **Revenue by tenant reads like the Rent Roll**: TENANT first (600 weight,
  a vacancy in muted italics), then the SUITE as a bold brand-coloured code, then its SF (owner), a
  larger row font and rent-roll row height.
- **A LEASING CALL SHOWS THE MOMENT IT SAVES** (owner, 12/22/26: "i hit done and it didnt save my edits … it should populate live" — it had saved; the table waited for the whole budget to rebuild). The save returns the decision AS STORED and `savedCalls.ts` (pure, pinned by its test) lays it over the table — the call, "Saved: Renew $17.50/SF · updating the budget…", and the suite's rent months — until a draft carrying it lands. **Done waits for every save** (a figure still in its typing pause goes at once); a failed one keeps the window open with Try Again / Close Without Saving. The review link works the same.
- **EACH SUITE'S LEASING CALL IS ITS OWN DOCUMENT** (`budget-leasing-units/<year>-<code>/<unit>`,
  `leasingAssumptions.ts`; owner: "i refreshed and it was gone … i am losing
  edits"). It was one document per property, rewritten whole on every save,
  so a save working from an out-of-date copy (another tab, Harry's review
  link, a cached read) wrote back a document WITHOUT a call just made — Drew's
  9510-416 lease-up read "✓ Drew 2:20 PM" and was gone on refresh. A save now
  writes only its suite; the old per-property document is still read beneath
  the suites' own (`loadDoc`), and `listJSON(…, { fresh: true })` reads them
  past the CDN. The dialog says **Saving…** until a save lands, and the page
  asks before a refresh drops one still in flight.
- **Every leasing field the card keys is STORED** (`setLeasingAssumption`):
  `rentPsf`, `tiPsf`, `lcPct` were dropped on save for a while — a lease-up
  saved with no rent projected $0 and no TI/commission ever reached the budget.
  The projection reads rent through `assumedMonthlyRent` (the derived monthly
  figure, else $/SF × SF ÷ 12), so a rent keyed as $/SF always projects. Rent /
  TI / LC save LIVE (~0.7s after typing stops) and saves are QUEUED on the page,
  because the store rewrites a property's whole set of decisions per save.
- **Lines have GL SUB-LINES** (`subLines` on a draft line, from the
  reprojection's per-account `accounts`). A line built from several accounts
  (Building Maintenance = 6220-8502 + 6220-8503, Office Center/Other = 6*-8503)
  opens (▸) into one row per account, each grown on its own months; the line
  is their SUM and is typed THROUGH them (override key `section::label#account`).
  A line whose figure comes from elsewhere (leases, Budget Inputs, recoveries)
  shows its split read-only. **General & Administrative ALWAYS opens** (`ALWAYS_SPLIT` in
  `draft.ts`), even with a single account — it was collapsible at some Korman
  Homes properties and not others only because of how many accounts each had
  posted to (owner). The grid's pills sit on the line's own row
  ("+3%", "Flat") so every row is one row tall.
- **The line-history popup LEADS WITH A MONTHLY TABLE** (`HistoryMonthly`):
  Jan–Dec + Total, rows {year} Budget (this draft), {year−1} Reproj. (actual
  to date, then that year's budget in italics), {year−1} Budget, each prior
  year's Actual, and the average of the complete years. Every actual cell
  opens THAT MONTH'S GL — the operating statements' own `LineDetailModal`,
  moved to `app/financials/operating-statements/LineDetailModal.tsx` so both
  pages open the same drill-down; a row's Total opens the year to date. The
  owner budgets month by month — seasonality and one-offs are read where they
  happen, not flattened into an annual average. `lineHistory` carries
  `budgetMonths` per year for it. **A year imported "Monthly totals only"
  has totals and NO transactions** (`transactionsStored: false`): its row
  carries a TOTALS ONLY pill, and the drill-down says so and how to fix it
  (re-upload without the box) instead of an empty list —
  `transactionDetail()` in `statementStore.ts`, returned as `detail` by the
  transactions route. The bars stay below as the visual aid.
  The {year} Budget row is TYPEABLE there (a month, or the Total to spread an
  annual) through the grid's own `editLine`, for exactly the lines the grid
  lets that viewer type; the popup reads the line LIVE from the draft so a
  save re-renders it. The row carries the line's source pill ("+3%", "Tax
  +3%"…) only while nothing on the line is typed — a pill claiming "+3%" over
  a line someone has edited would be false.
  A PAYROLL line's total is entered at the top of this same popup (click the
  line) — not in a card above the grid, which the owner found too loud.
- **The line-history popup's years are a BAR CHART** (`HistoryBars`): one bar
  per year of actuals, each year's budget a tick across its bar, a dashed
  average of the full years shown, and the CURRENT year taken to a full year
  from its REPROJECTION (the draft line's `basisTotal`, passed as `forecast`)
  — drawn lighter and dashed, because it is a projection. Hover a year for its
  variance. It replaced the Budget / Actual / Variance table.
- **The line-history popup has a COMMENTS box, not a suggestion card**
  (`historyComments.ts`). The "What the history supports" card, its "Use this"
  and the STEADY / TRENDING / AS-NEEDED pill were removed at the owner's
  request — the monthly table's budget row IS the number, and a card that
  disagreed with it read as a contradiction. The comments read the same
  numbers as the table and each says what to do: the history's own reading,
  this year's run-rate against its budget, a month that stood out, the draft
  against the reprojection and against what history supports, and a seasonal
  line spread evenly. Every comparison has a dollar floor ($250 and 3%).
- **Until the rent schedule is imported, the rail's vacancy/renewal items
  come off the RENT ROLL** (`deriveContributions`' `fromRoll`, filled by the
  progress route from `projectLeaseRevenue`) — the same list the leasing card
  works from — so Harry/Nancy are owners in "Who owes what" from day one and
  their step is not "blocked" on an import they don't control.
- **TWO steps, and the cards are numbered to match the rail**: 1
  **Revenues**, 2 **Expenses & review** (the monthly grid, where taxes,
  insurance and building maintenance are keyed too — the separate Budget
  Inputs card was folded into it at the owner's request). Recoveries are NOT a step — nobody does them;
  they are derived — so they live in the Revenues table. **Revenues is ONE
  card** (`InPlaceRevenueCard` with children): the schedule import and its
  tiles, then "Vacancies & renewals" (the leasing decisions, in the owner's
  colour), then "Revenue by tenant". A vacant suite is one the roll marks
  vacant or names "Vacant" — never read that name as a tenant (it put empty
  suites on the expiring list).
- **Once the RENT SCHEDULE is imported (Step 1), it drives rent and Step 2**
  (`projectLeaseRevenue`'s `schedule` argument, read by the draft AND the
  progress route so the rail counts exactly the card's rows). Each suite's
  contracted months are taken as scheduled — steps included; a suite whose
  charges STOP inside the year is an expiring lease (one billed in DECEMBER is
  contracted, whatever $0 months come before — free rent, a mid-year start;
  read as expiring, it took a false DECIDE and dropped its call's TI / LC /
  commission into "month 13"); a tenant with NO charges
  is a holdover; a suite with no tenant is a vacancy. Months after a lease ends
  carry NOTHING until someone decides (the schedule has no rent for them); a
  renew/hold then fills from the month after the term. Before an import it
  falls back to today's rent roll held flat.
  **A RE-IMPORT SAYS WHAT CHANGED** (owner, 12/2026: "i wish it had popped up
  and told me what changed"; `inPlaceDiff.ts`, pinned by its test). A
  re-import replaces the year, so the route compares the run it replaces with
  the new one AT the import — suite by suite, every charge code summed per
  month, under $1 ignored — and keeps it on the record (`lastChange`). The card
  opens `RentScheduleChangesModal` the moment it lands (tiles before / now /
  change / suites; a band per property, the one being worked on first; each
  suite "Jun–Dec $2,000 → $2,100/mo", "New — $1,500/mo Jul–Dec", "Now ends
  after Sep (was through Dec)", "No longer in the schedule", a renamed
  tenant; a property the new export dropped in red), and again from "What
  changed (n)" beside the import line. A first import has nothing to compare.
- **"Revenue by tenant" is ONE table for every suite's income**
  (`RevenueByTenantCard`, rows from `combineTenantRevenue` → `draft.tenantRevenue`).
  A row per suite in the rent side's order — vacancies and gross leases
  INCLUDED, dimmed when they pay nothing, so "who pays nothing" is visible — a
  column per month, totals down and across. Filters: **Gross · Base rent ·
  Recoveries · CAM · INS · RET**, and separately **All · Contracted ·
  Speculative**. DARK green = a lease in place, LIGHT green = a leasing
  assumption. The total rows name the budget line each part lands on, with ONE
  "TIES TO THE BUDGET" mark (`tieRecoveries` → `draft.recoveryTie`); a category
  with money and no line to land on shows in red. It REPLACED two tables
  ("Rent by tenant" and a separate Recoveries card) listing the same tenants —
  do not split them again. Hover a tenant for its methodology. A **$/SF**
  column (the year's total ÷ the suite's SF; totals over the SF in view) sits
  after Total, and a **$ · $/SF** toggle shows the months as ANNUALIZED $/SF
  (× 12 ÷ SF) so a month reads against a lease's quoted rate. It follows the
  view, so Gross gives gross $/SF and Base rent the rent rate.
- **Recoveries**: the recon year's CAM methodology (PRS, admin fee,
  exclusions, cap, gross lease — from the unit page) applied to the budget's
  expense pools. **Recoveries follow RENT's months** (`tenancy: lease.rows` →
  `tenancyMonths`): first rent month to last, so a lease ending with no
  decision stops paying recoveries when it stops paying rent, a renewal/hold
  carries on (assumed), a holdover with no decision pays nothing. A recon
  tenant there part of the recon year (`occPct` < 1) is scaled to a full year;
  one who vacated in the recon year is dropped.
  **A TENANT NOT ON THE RECONCILIATION IS ESTIMATED FROM ITS LEASE** (owner,
  12/2026: "compute it from the lease shares for any tenant dont keep them
  flat … apply the methodology to the 2027 budgeted expenses" — it REVERSED
  the earlier "held at what it is billed today"):
  - **Only a LEASE-UP of a vacant suite takes an ASSUMED NNN pro-rata share**
    (`retailLeaseUp`).
  - **A retail tenant in place but on no reconciliation runs its UNIT PAGE
    methodology on the budget year's pools** (method `new` / `lease`, with a
    `basis` like a recon tenant's — `methodBasis` is the ONE reader for hovers,
    breakdowns and Why): the stipulated share, else its SF over the category's
    GLA (`getCategoryDenominator` / `isTenantExcluded`, as the recon), the
    admin fee, its excluded and admin-excluded lines, cap and RET discount;
    CAM LINE BY LINE through `retailCamBudget` on a recon tenant's schedule
    (a capital project only where `sharesCapex`), INS off the Property bucket
    (none where the recon has no INS pool — 9510), RET off the budget RET.
    A STIPULATED share spanning two suites of one tenant (From The Boot at
    9510, 400 + 404) bills ONCE ("Billed on 9510-400 — one lease"). Seeded
    from the leases: Grays Eye Care 4500-2893, From The Boot 9510-400/404
    (17.34%, 10% admin), Boostin' Bowls 9510-428 (4.62%, 10% admin), North
    Inc 7010-12347 (SF shares, 10% admin). These are the unit pages'
    methodology, so the same shares drive each tenant's reconciliation from
    2026 — add the tenant to that year's recon roster.
  - **A suite RE-ADDRESSED after its recon was keyed is read under its
    rent-roll ref** (`lib/cam/unitRenames.ts`, `currentUnitRef` — read-side
    only): North Inc's 2025 recon row is 7010-12349, its First Amendment
    (1/16/2025) moved it to 12347, so it read as "not on 2025 recon" beside a
    recovery-only row with no rent. The budget maps the recon tenant and any
    leasing call saved under 12349 to 12347 (a call saved under 12347 wins).
  - **A unit marked GROSS on its unit page pays nothing** (`new` / `gross`;
    `getOrEmptyCamConfig`, saved → seed). PLCB at 4500 was budgeted
    $4,800/mo as "NNN" because its recon row was keyed 4500-3009 while the
    suite is 4500-3007 on the rent roll and unit page — re-keyed to 3007. A
    recon unit ref that does not match the rent roll makes a tenant read as
    "on no recon".
  - **A tenant on a reconciliation gets NO MONTHLY ESTIMATE for a category it
    is billed $0 for today** (`reconOnlyParts`): McDonald's RET, USPS's RET,
    Clear Channel's own-parcel RET at 4500 — owed, but collected at
    reconciliation only, as always. The budget keeps the recovery as revenue;
    the monthly estimate, the ▲ flag and the Skyline import carry $0 (the
    cell reads "at recon · $X in May"). A hand-set estimate overrides it.
    **That revenue is booked as ONE MAY ENTRY** (owner: "we have until end of
    April" — the year-end adjustment posts 4/30 and is collected in May;
    `landReconOnlyInMay` in `reconOnly.ts`, run after the overrides), not
    spread over twelve months it is never billed in — spread evenly, every
    month but May read short against the GL and May far over. The total is
    unchanged. The grid's recovery line tags its May cell **AT RECON**, and
    the hover names those tenants and "Includes at-recon collections".
    **It is never read "a month" off its one May entry** (owner, 12/22/26:
    McDonald's RET "+$7,724/mo … that cant be right" — its year, $8,314, less
    2025's month): `monthsOf` reads it over twelve, it is never a driver of the
    monthly change, and the staff Why states it by the year — "RET settled at
    recon — $8,314/yr vs $7,074 in '25; reassessed …". Never on the tenant's PDF.
    **A tenant billed by the QUARTER is not "at recon"** (owner: "wawa is
    billed quarterly"; `isBilledQuarterly` in `lib/cam/retail/quarterly.ts`,
    off `QUARTERLY_BILLINGS`): Wawa at 9510 carries no monthly estimate, its
    why reads "Billed quarterly — $x/yr", and its year lands a quarter at a
    time in March / June / September / December (`QUARTER_END_MONTHS`), never
    in May. Pinned by `reconOnly.test.ts`. (The McDonald's
    $0 RET seed that preceded this removed the revenue too — retired.)
  - An office tenant on no reconciliation takes the BUDGET YEAR as its base
    year (owner's call), so it is listed at zero with that reason — UNLESS its
    lease terms are on file (`OFFICE_LEASE_TERMS`: Salem Financial 4060-500,
    CIMPLIFI 4080-221, base 2026): it is then priced exactly as a reconciled
    office tenant, on the building's own expense lines, at the lease's share
    and base year (method `office` with `newLease`; its "2025 actual" is
    blank, it is never "collected at recon", and it reads "New tenant —
    18.02% over its 2026 base per lease"). Both had been budgeted $0. The unit page's share / gross-up / total stop still wins over the lease file (`getUnitConfig`). A back-out or a hand-set estimate wins as for any tenant.
  - **A back-out WINDOW stops recoveries on every path** — the new-lease
    loops read `tenancy()` (the back-out-aware one), not the raw rent months,
    which filled a Jun–Aug back-out back in as "free rent".
  - **OFFICE: A TENANT PAYS ONLY WHAT IS OVER ITS BASE YEAR, AND NEVER LESS
    THAN $0** (`officeRecovery`). Op Ex is stopped LINE BY LINE, as the recon
    does — a line under its base contributes $0 and never offsets one over it
    (it used to net the total, understating) — unless the lease is an
    `aggregateBaseYear` one. RET is `max(0, budget RET − base-year RET)`: after
    the business parks' 2026 reassessment every building's 2027 RET is below
    every base-year tenant's base, so ONLY the full-NNN tenants (Spectrum
    Control 4080-401, Penn Emblem 40A0-A, Just Children 40B0-1, Polymershapes
    40C0-CP) budget RET.
    **EACH TENANT AGAINST ITS OWN BASE YEAR IN THE BUDGET YEAR** (owner,
    12/2026: "make sure you are accurately calculating the office tenants
    against their stipulated base years"; `effectiveBase` in
    `reimbursementEstimate.ts`, pinned by `officeBase.test.ts`). The base is
    read per line from the recon POOL's own year, not copied off the recon:
    a **base-year RESET** since it (the 2025 renewals 4070-103 / 117 / 201,
    3640-101 / 111, plus any stored reset) moves the base to the NEW year
    whole — they were being budgeted against 2019–2022 bases; a reset inside
    the budget year blends old / new by month. A base year of THIS year
    (4070-115 GLT, 2026) is measured against this year's REPROJECTION,
    account by account (`accountBasis`, `retBasisPool` from the draft) — it
    used to budget $0. Only a base year of the budget year or later recovers
    nothing (`baseUnknown`). The snow base exclusion is taken at the BUDGET
    year's fraction (whole after its effective year). The method carries the
    effective `baseYear` and `reset` (date, from).
    **THE WHY NAMES THE LINES OVER BASE** (owner: "the notes should be about
    specific lines that are above their base year … contributing the most to
    their share"; `officeWhy.ts`): "**Building Maint.** (+$217/mo over '19
    base)", RET in the same list, biggest first, up to three, a budget note
    after; "Base year reset 7/25 from '19 to '25" leads a reset (owner's wording, 12/17/26), in BOLD on the card, the Estimates page and the Review Summary PDF / Excel (owner: a reset explains a dramatic change);
    "Every line at or under its '25 base — nothing to recover"; a stop on the
    total reads "**Op Ex total** (+$x/mo over '20 base; stop on the total) —
    mostly …"; an NNN tenant "($x/mo full share, no base year)". NEVER a
    catch-up or "vs '25" — the catch-up wording is gone from every why, retail
    included. The tenant's PDF says "Your 2027 estimate is your 3.24% share of
    each expense's increase over your 2019 base year — mainly …"
    (`officeTenantWhy`). An office tenant on NO recon still takes the budget
    year as its base (the unit page carries no base year).
    **Each Op Ex line is budgeted off ITS OWN GL account's 2027 budget** (the
    draft's `accountBudgetsOf` → `accountBudgets` → `OfficeLineIn.budget`),
    scaled onto the tenant's basis (a grossed-up "-95" line moves by the same
    factor as its plain account) — not one building-wide rate, because snow
    can fall while electric rises and line by line that decides who crosses
    base. A line with no budget account falls back to the building rate and is
    starred in the hover. The CAM estimates hover shows the working: each line's
    budget − base = over, the lines at/under base, and × the share.
- **THE DRAFT DOWNLOADS AS THE PRESENTATION-READY BUDGET PDF, MARKED DRAFT**
  (`GET /api/financials/budgets/draft/pdf?key=|book=&year=`, the masthead's
  "Download draft" menu). It is the SAME renderer as a published budget's PDF
  (`generateBudgetDownloadPdf` with `{ draft: true }`: a red DRAFT stamp in the
  title band, "DRAFT Operating Budget", "Draft for discussion — subject to
  change", and DRAFT on every page's footer), fed by the publish step's own
  `draftToPropertyBudget` — so it is exactly what publishing would produce
  and matches every other budget report. For investors (owner): JUST THE
  FIGURES — GL, line, Jan–Dec, Total; no reprojection or change columns, and
  NO distributions / bank balance (the draft's cash section is not part of a
  budget). A book is ONE PDF: its roll-up, then each property. The PDF's
  month columns were widened (38pt) and a FIGURE shrinks to fit rather than
  truncating — a roll-up's "$423,…" is a wrong number, not a shorter one.
  The LIK payroll book has no draft PDF.
- **A BOOK'S ROLL-UP READS BY BUILDING, NEVER BY TENANT** (owner: "this is
  the rollup so the detail is more building level not tenant level … showing
  50 tenants isnt as relevant"). On a book's "All …" tab every hover that
  names tenants on a property tab names BUILDINGS (`rollupProps` /
  `byBuilding` in `BudgetStatementTable.tsx`): Occupancy % (each building's %
  and its SF moves), rental income and the CAM / INS / RET recovery cells.
  Clicking Occupancy % opens `OccupancyBySuiteModal` with `buildings` — one
  row per building; a recovery cell does NOT open the tenant list (the line's
  label opens the by-property split). The property's own tab is the drill-down
  to tenants.
  **EVERY CELL hovers its split by property** — each line (from its
  `byProperty`), each section subtotal, and the Total Revenues / Total
  Operating Expenses / NOI / cash-flow cards (`splitOf` signs and sums the
  sections; `RollupCard`'s `tip`). The roll-up is the GLANCE that tells you
  which property to open (owner).
  **The year's hover POINTS AT THE OUTLIER**: a property whose budget sits
  $2,500 AND 10% off its own reprojection (`byProperty[].basisTotal`) is
  amber with "+12% vs 26 Reproj", and the footer counts them. **CAM estimates
  read one row per PROPERTY** on the roll-up (`EstimatesByPropertyCard`:
  today / mo, budget / mo, change, ▲ big jumps; click opens the property's
  tab). **No Revenues card** on the roll-up (no schedule to import, no calls
  to make), and the **Recovery Check sits BELOW the grid**, not above it.
  **Projected Bank Balance shows on a roll-up only where the book banks
  through ONE account** (`sharedBankAccount` on the book: JV III, NI LLC);
  each shopping centre has its own account, so the Shopping Centers roll-up
  shows distributions but no balance or opening (owner). The BUILDING tabs
  inside JV III / NI LLC show none either (`bankAtFund`, set by the draft
  route) — the balance is the fund's. Each Korman Homes property banks on
  its own, so its roll-up shows none and each property tab keeps its own.
- **A BOOK'S "ALL …" TAB IS THE SUM OF ITS PROPERTY TABS** (`consolidate.ts`,
  `GET /api/financials/budgets/draft?book=<id>`, page key `book:<id>`): every
  property's draft built (four at a time) and summed line by line, matched by
  section + label; rollups, occupancy (every suite) and the loans add up. It
  is READ-ONLY — no typing, notes or source pills (a "+3%" cannot describe
  eleven properties) — and a line's detail is its split BY PROPERTY
  (`byProperty` → `PropertyBreakdownModal`: a donut of the six largest on
  `--series-1…6`, the rest folded into Other, beside the full table, which is
  the record since a credit cannot be a slice). Shopping Centers, JV III, NI
  LLC and Korman Homes roll up (`rollsUp`). Above the donut, the line's year MONTH BY MONTH
  stacked by property — the operating statements' own `MonthlyBars` (one
  segment = one property's month, legend = property filter, click a month to
  read that month's figures in the table).
- **9000 BUTLER & MAIN IS BUDGETED IN THE SHOPPING CENTERS BOOK** (owner:
  "build the 9000 budget … using the rent roll and using the shopping center
  budget as a template. i can fill in the expenses"). It was always in the
  book (`allocGroup: "SC"`) but had no statement mapping, so its draft could
  not build; its mapping is now a copy of 7300 Revere's SC ladder. With no GL
  yet, every expense grows off $0 — the owner types them — while rent comes
  from the rent roll (`projectLeaseRevenue`). **Its tenants are budgeted GROSS**
  (owner: "the only CAM that butler and main tenants pay is their own
  utilities … no monthly CAM estimates right now"; `ALL_GROSS_PROPERTIES` in
  `grossProperties.ts`): no recovery estimate runs, the CAM / RET / insurance
  recovery lines are $0 and locked, and CAM Estimates by Tenant lists none of
  them. Take 9000 out of that set once its leases recover. Debt service is the **ICA loan**
  (`BUTLER_MAIN_9000_LOAN` in `lib/debt/amortization.ts`): $1.4M, 6.55%,
  25-yr amortization, $9,496.69/mo, 10-yr term with a year-5 rate reset (held
  flat). Closed 9/3/2026 — anchored at $1,400,000 on 10/1/2026, first
  full payment 11/1/2026; NO ESCROW — the executed Standard Terms (2.g) waive the tax and insurance escrows by side letter, so 9000 pays its own taxes (looked for on the GL like any self-paid property). The mapping also puts 9000
  on the monthly statements, so the GL reminder now asks for its GL.
  **FLOOD INSURANCE** (owner, 11/2026): policy 0006262172, new business
  9/15/2026 at $3,757 — the 2027 renewal ($3,870, +3%) in SEPTEMBER on the
  Insurance line's **Other** bucket, seeded by `SEEDED_LINE_OVERRIDES`
  (`lineOverrideStore.ts`) — laid UNDER the typed months, so a typed figure
  wins; an edit never writes the seed in. **↺ RELEASES a seed** (stored as a
  blank entry, `releaseSeed`) and a seeded WHOLE-LINE figure (`#@line`) steps
  aside once a bucket / item / account of that line is typed (`withSeeds`) —
  it used to beat them, so a Big Project typed into the condo's Landscaping
  moved nothing, and ↺ could never let go of a seed.
  **EXCESS FLOOD** too (Lloyd's DNF002326 via Howden, 9/9/2026–9/9/2027,
  $2,771.78 with tax and fees — invoice 13581): its +3% renewal ($2,855) is in
  the same September cell ($6,725 flood in all). The 9/3/2026 Property / GL
  endorsement adding the Ambler locations ($1,189, Zurich CPO 5638594) was the
  2025-26 policy's last two months — 2026 only; 2027 is the bound 26-27
  allocation's 9000 row.
  **Property + liability are the acquisition UNDERWRITING's $10,000 a year**
  (owner; no premium history yet), split 27 / 73 as the Shopping Centers book
  splits its premium (2026: property $68,592 / liability $190,003), renewing in
  November with the book (Jan–Oct flat, Nov–Dec +3%): property $2,714 as the
  line's Budget Inputs seed (`INSURANCE_SEEDS` in `expenseInputStore.ts`, pill
  "Underwriting", under anything keyed), liability $7,334 on the Liability
  bucket. 2027 insurance $13,918 with flood. Cross-check: the centres budget
  ~$0.70/SF, ≈ $10,500 on 15,045 SF.
  **Parking lot** (owner: sized "between 1100 and 9510 … closer to 1100"):
  sweeping $400/mo ($4,800) and maintenance $6,000 recurring, quarterly, no
  big project — seeded in `SEEDED_LINE_OVERRIDES` (1100 budgets $3,600 /
  $5,000, 9510 $16,583 / $21,378).
  **Business taxes $500 in April** (no Philadelphia BIRT in Ambler — 9510
  budgets $0; the PA annual report + any borough business privilege tax, to
  confirm) and **Legal & Accounting $500/mo** (first full-year return, 8 of 13
  leases expiring 12/31/2027) — both seeded the same way. Snow is the owner's
  own $4,000/mo × 4, typed in the grid.
- **A FUND'S LOANS ARE ALLOCATED TO ITS BUILDINGS** (`FUND_SHELL`,
  `fundDebtShares`, `shareOfDebt` in `debtBudget.ts`). JV III's and NI LLC's
  mortgages are booked on the holding entity (3600 / 4000) and imported into
  the Debt Tracker there; each building's draft carries ITS SHARE of the
  fund's schedule on its Interest / Mortgage Amortization lines, so the "All
  …" roll-up (the sum of the tabs) carries the fund's whole debt service. The
  share is read off LAST YEAR'S BUDGET OF RECORD — the building's own debt
  lines (9210 / 2720 / 2740-8501) over the fund's — so it allocates exactly as
  the workbook did; with none, square footage. The debt card says which. The
  roll-up merges the per-building shares back into one loan row. The fund
  statements (PJV3 / PNIPLX) still carry the loans whole.
- **7010 IS TWO RECOVERY POTS** (`mixedPools.ts`, `officePoolRatios` /
  `mixedOfficeCode` in `reimbursementEstimate.ts`). Parkwood is retail with an
  office centre upstairs, reconciled as two recons — the retail tenants on
  `7010`, the office tenants on `7010O` — and the budget scales each by ITS
  pool. **The -8503 suffix is the OFFICE part of a building (owner)**, so a
  line's office share is read, in order: its -8503 GL sub-lines; wholly office
  if every account is -8503 (water & sewer, office cleaning); else the split
  the CAM recon keeps (`MIXED_7010`, the ONE allocation source); else the
  workbook's 86 / 14. **A Parkwood office suite NOT on the 7010O recon is GROSS** (owner, 12/2026: "these are usually gross leases") — no recoveries unless its unit page sets a share (gross is the default for an office lease-up there too; 201 and 218 are gross on the recon). Each suite recovers in exactly ONE pot — an office suite
  is one on the 7010O recon OR on the second floor (201–218,
  `MIXED_OFFICE_SUITES`, the NNN Quote's rule), so a newer office lease or an
  office lease-up is priced in the OFFICE pot (it was a retail NNN share) — an office suite
  used to be listed again as a retail tenant "on no recon" at a pro-rata NNN
  share of the whole building. Office suites carry the shared `PortionPill`
  (moved into `Pill.tsx` from the CAM recon page) in Revenue by tenant; retail
  is the rest, so only OFFICE is tagged. **7010's mapping**: `4910-8503` (the
  office tenants' CAM recovery) is on "Common Area", and the old "Electric"
  reimbursement line is **"Electric - Office Tenants"** (`4710-*`), the office
  tenants' direct electric billed back. Every other mapping still lists
  4910-8503 on Electric, where nothing posts.
- **OFFICE ELECTRIC REIMBURSEMENT = THE ELECTRIC BILL × OCCUPANCY** (the 2026
  JV III / NI LLC workbooks: 4710-8502 = E6 × E29, "Set to occupancy";
  `electricRecovery.ts`, pinned by its test): every NI LLC and JV III
  building's Electric reimbursement is each month's Electric expense
  (6120-8502) × that month's occupancy (occupied SF ÷ all SF off the draft's
  leasing), locked (source `electric-occ`). The expense itself stays the
  reprojection +3% — the 2026 figures came from ISG's broker estimate
  (`Business Plans - All Entities\2026\ISG Electric data`), which has no 2027
  edition yet.
- **OFFICE LINES THE 2026 WORKBOOKS GREW FROM THE PRIOR BUDGET STILL ARE**
  (owner, 12/2026: "2026 budget +3%" — "i spent a lot of time building
  accurate budget calculations last year so dont break them";
  `priorBudgetBasis.ts`, pinned by its test). At every NI LLC and JV III
  building, Water & Sewer (6130-8502), Trash Removal (6270-8502), Security
  (6350-8502), Bank Fees (8190-8501), Legal & Accounting (8310-8501), Other
  G&A (8990-8501) and Other G&A allocated from LIK (8990-9800) are the budget
  of record's months +3% (source `prior-budget`, or a G&A sub-line's note) —
  never the reprojection. Typed months still win.
- **BUSINESS TAXES ARE CALCULATED, NOT GROWN** (owner, 12/2026: "Calculate
  Business Taxes"; `businessTax.ts`, pinned by its test — it reproduces the
  2026 NI LLC workbook's 4050 April payment, $1,619). At every NI LLC and JV
  III building, and at Brookwood (2300, also Bensalem — `BPT_EXTRA_PROPERTIES`; owner, 12/2026), 8210-8501 is ONE April payment of Bensalem's Business
  Privilege Tax, 2.25 mills on gross receipts (TOTAL REVENUES): last year's
  tax on last year's revenue (the reprojection) − last April's estimate
  (2.25 mills × last year's budgeted revenue) + this year's estimate (2.25
  mills × this budget's revenue). Set after the recoveries, so it reads the
  final revenue; a month typed on the account wins. The working is the G&A
  line's comment.
- **THE OLD "OFFICE RENT" LINE (8110-8501) IS REMOVED FROM EVERY PROPERTY'S DRAFT** (owner, 12/18/26: 4050's $377 "Office Rent" — "if nothing then lets delete it"): it was LIK's office billed the old way, once a year; the same space is the monthly shared office on Other G&A (above), so the line goes and its 2026 figure moves onto the Other G&A line (and its 8990-8501 row) so the 26 Reproj totals still tie. 2010's own Office Rental is untouched.
- **A REAL ESTATE TAX LINE COMPARES WITH THE YEAR'S TAX BILLS, NOT THE GL** (owner, 12/18/26: 4080's RET read +225% — "we had them all reassessed so they should not be increasing"; `withPriorTaxBills` in `draft.ts`, `priorBills` on the line): Liberty pays the Bensalem bills from escrow and the books catch up only in December, so the reprojection under-reads the year. The comparison column (italic, hover "2026 tax bills"), subtotal and totals read `taxBillsFor(code, basisYear)` — the prior values at the adopted rates, less the discount — split across the property's RET lines as 2027 splits them. A property the bill calendar doesn't know keeps its reprojection.
- **AN INSURANCE LINE WHOSE ROWS ARE ALL SEEDED FROM LAST YEAR'S BUDGET COMPARES WITH THEIR SUM** (INSURANCE ONLY — owner, 12/18/26: every other line, Building / Parking Lot Maint. and Landscaping included, compares with its 2026 reprojection, "by now we have enough info posted"; their item rows still show the 2026 budget) (owner, 12/18/26, 4080 Insurance: the line read $18,260 off the GL against rows adding to $71,120 — "its just the sum of the sublines?"; `seededRows` / `lineBasis` in `BudgetStatementTable.tsx`): the line's comparison column (in italics, "2026 budget" on hover), its section subtotal and the totals read the rows' 2026 budget, so the Change % compares like with like. A line with any GL / base row keeps its reprojection.
- **CAPITAL IMPROVEMENTS AND EXTRAORDINARY EXPENSE ARE TYPED, NEVER GROWN** (owner, 12/18/26: "capital improvements doesnt need to be +3% its manually typed"): every capital-section line except TI and Outside Leasing Commissions (the deals' own rule) starts at $0 (source `manual`, account rows zeroed too) and takes what is typed — 2026's projects grown 3% would budget them again.
- **FUND DEBT IS ONE LOAN, SLICED TO THE BUILDINGS** (owner, 12/18/26): NI LLC's loan (amortizing $20,050/mo of principal 4/2026–3/2028, interest on the declining balance) and JV III's (interest only) are budgeted on each building at its share of the fund's schedule, the share read off the 2026 budget's debt lines (9210-*, 9430 / 2720 / 2740-8501) only when that budget gave EVERY building some — else square footage, so no building is left at 0% carrying this year's figure "Flat" (owner, 12/18/26: "id expect 12 months of interest and 12 months of mortgage amortization"); the "All NI LLC" / "All JV III" roll-up adds them back to the one loan.
- **WATER & SEWER IS PRICED OFF THE GL** (owner, 12/2026: "can water and sewer come from GL?"; `applyWaterT12` in `draft.ts`, pinned by `draft.test.ts`). Every property's water / sewer expense line is the last twelve months of what the GL actually billed (`t12Basis`), laid by calendar month, +3% for rates, account by account — it replaced the office buildings' 2026 budget +3% for Water & Sewer (the rest of `PRIOR_BUDGET_ACCOUNTS` stays). Only when all twelve months are in the GL; typed months still win; tagged GL.
- **THE SHARED LEASING OFFICE IS BUDGETED IN EACH PROPERTY'S OTHER G&A, OFF 2010'S LEASE** (owner, 12/2026: "doesnt this get billed back in the 2000 allocation invoices so it could be part of the other G&A non recoverable?"; `sharedOfficeBudget.ts`, pinned by its test; `applySharedOfficeBudget` in `draft.ts`). The Allocated Expenses bill it to 8990-8501 each month, so the draft prices that row the same way: 2010's budgeted Office Rental (4080-400 rent + May adjustment + electric, as 2010's draft lays it, typed changes on 2010's Office Rental included — its May adjustment, Electric or the whole line) × each shared space's SF ÷ the office's SF × the property's `ALLOC_PCT` for the space's group, month by month — the same 602 SF 2010 books as Rent Reimbursement. A row grown off this year's actuals has this year's billed shared office (grown 3%) taken OUT of the months it posted in, so November's January–September catch-up is never budgeted again; a row on last year's budget (the office buildings' 8990-8501) never carried it, so only the share is added. Typed months still win.
- **MARKETING PAYROLL IS CAPPED AT $75K** (owner, 12/2026; `MARKETING_CAP` in
  `payrollFlow.ts`): the funds' share of Alison's Marketing-All lands on each
  building's Marketing line (7110-8501) only up to $75,000 in all, split as
  the marketing is (SC 46% / NI LLC 34% / JV III 20%); anything over the cap
  is LIK's, on 2010's Payroll & Benefits as "Marketing over the $75K cap".
- **OFFICE CENTER/OTHER (6*-8503) IS HIDDEN WHILE EMPTY EVERYWHERE BUT PARKWOOD** (owner, 12/21/26, JV III: "we can remove if nobody has any values"): the office part of a building is Parkwood's alone; any other property's line goes while budget and 2026 are both $0.
- **THE BUSINESS PARKS' NON-RECOVERABLE INSURANCE LINE IS HIDDEN WHILE EMPTY** (owner, 12/2026): the premium sits whole on the reimbursable Insurance line, so the non-reimbursable one is dropped at every park building while budget and this year are both $0.
- **A FLAT CONTRACT BILLED IN SEASON IS BUDGETED IN SEASON** (owner, 12/2026, landscaping): a GL-priced vendor whose skipped months all fall in December–March (`seasonal` in `glContractPricing.ts`) is its latest bill in the months it billed and $0 off season — never spread to twelve months; a month skipped any other time is a missed posting and the contract runs all year. Landscaping items named for the work (Landscape, Lawn, Grounds, Mowing, Tree) find their vendor by alias.
- **A VENDOR'S REGULAR BILL IS ITS CONTRACT, EXTRAS ASIDE** (owner, 12/2026: Sharp's Landscaping at 4050 — "that 668 amount seems consistent … additional charges certain months … at least as a baseline"; Allied Universal's security patrol — "looks solid enough to pull from GL"; `regularBill` / `useRegular` in `glContractPricing.ts`, pinned by its test). One amount recurring (within 2%) in at least four months and three of every four the vendor billed is its REGULAR bill: the contract is that bill every month (in season where it skips only December–March), and a vendor billing several a month (a weekly patrol) is priced at the charge × its average charges a month. The extras are left out of a budget item (the note names them) and, on a plain line, grown 3% in their month as other charges. **A vendor billed every month at a STEADY level with no one recurring amount** (Allied billed monthly for 4 or 5 weeks; owner: security "still says +3%") — 10+ of the twelve months, each within 30% of its usual month (`steadyMonthly`) — is priced at its AVERAGE month, every charge part of the contract.
- **THE GL SAYS WHAT IS A CONTRACT, AT EVERY BUILDING** (owner, 12/18/26: "GL trends tell you whats a contract. applied to all the respective buildings"; `isContractVendor`, `seedBuckets`, `KNOWN_CONTRACTS` in `draft.ts`): a vendor is a contract when it bills a FLAT or REGULAR amount (monthly or in season), or bills 9+ of the last twelve months at a STEADY level (every month within half to double its usual month) — frequency alone is not a contract (owner: "Charles G. Keller, Inc. does electrical repairs but isnt a contract"); Sharp's is named as one (`KNOWN_CONTRACT_VENDOR`). Each GL contract prices the open Contractual item nearest its size and rhythm (within 3×, monthly ↔ monthly); any contract left over is a Contractual row of its own, beside last year's items. **Sharp's is the landscaping contract** — found on ANY account of the property's GL for its Landscaping line, not only the line's own accounts.
- **A BUCKET OF ONE ITEM IS ONE ROW** (owner, 12/18/26: "if sharps is the only contractual landscaping line just replace contractual with sharps"): the grid draws "Contractual · Sharp's Landscaping, Inc." in the bucket's place, typed as the item. With several open Contractual items, the one GL contract left prices the LARGEST of them.
- **MATCHING A GL CONTRACT TO AN ITEM, LOOSENED** (owner, 12/18/26: Sharp's "doesnt seem to carry through all the buildings" — 4080): "Sharp's" in the GL and "Sharps" on an item are one word; where ONE Contractual item is left unpriced and ONE GL contract vendor is left untaken, that vendor prices that item ("the one GL contract left for this item"); and a vendor billing every month in season (April–November, 6+ months) at a steady level with no one repeating amount is a contract at its average month in season (`steadyMonthly`).
- **A GL CONTRACT NO ITEM NAMES BECOMES A CONTRACTUAL ITEM** (owner, 12/2026: "add sharps as a contractual item from the GL"; `isContractVendor`, `contractOnlySeeds` in `lineItems.ts`, pinned by `lineItems.test.ts`). On a Building / Parking Lot Maint. or Landscaping line: where last year's Contractual bucket was one figure with no items, each GL contract vendor (flat or regular bill, monthly or in season) not already pricing an item becomes an item, replacing that figure; where last year's budget never split the line at all, the contracts become Contractual items, Recurring is the rest of the line month by month (never below zero) and Big Projects $0. A Contractual bucket that already has items is left alone, and a line someone typed on keeps its shape. Notes read "… · added from the GL".
- **ONE VENDOR, ONE ROW; A ONE-OFF REPAIR IS NOT THE ITEM'S WORK** (owner, 12/18/26: "Fluidics is all HVAC, budget it on one line"; Mechanical Resource at 4080 — an $850 backflow inspection and one $6,500 repair, "you budgeted too much"; `seedBuckets` in `lineItems.ts`, `pricedItem` in `glContractPricing.ts`, pinned by its test): a second item of the SAME service and vendor ("HVAC Repairs" beside "HVAC Maintenance", both Fluidics — every word of it the primary's or the vendor's) folds into the item the vendor prices, which then carries ALL its GL bills ("includes HVAC Repairs"); a folded item someone typed on stays. Fluidics is an HVAC alias. **LWC Services Inc is the window cleaner** (owner, 12/21/26): the Building Maintenance item "Window Cleaning" (spring and fall) matches it through the `window` / `windows` aliases — it shares no word with the item, and two bills a year are too few to match by amount. **Cintas Corporation is the rug / mat rental** (owner, 12/21/26): an item named Rug(s), Mat(s), Matting or Runner(s) matches it, and Cintas is a KNOWN contract beside Sharp's (`KNOWN_CONTRACT_VENDOR`), so it becomes a Contractual row where no item names it. **THE BUILDINGS SHARE THEIR VENDORS, SO ONE MATCH TEACHES THE REST** (owner, 12/21/26: "most of them share the same vendors … you should be able to find them"; `itemVendorStore.ts`, `ItemVendorLearning` in `lineItems.ts`, pinned by `glContractPricing.test.ts`): each draft keeps the items its GL vendors matched BY NAME (`budget-item-vendors/<BP|SC>-<code>`, one doc per property), and an item no name matches at another building of the same group takes the vendor it has there (most buildings win), when that vendor bills this building too — note "this item's vendor at the other buildings". It learns as drafts are built, so a building opened before its neighbours picks it up on its next open. On a varying vendor, a single charge $2,500+ and over 3× the item's usual monthly budget is a one-off repair, left out of the item and named in its note ("one-off $6,500 (Jun 26) not included").
- **THE BUDGET REPORT — THE BUDGETS AT A GLANCE AND WHY, THEN THE DETAIL** (owner, 12/2026: "a budget report file that summarizes the budgets before showing the detail … big things that sway the budget … tenant estimates … call out crazy increases"; "a few sentence synopsis for each … base year resets and reassessments … TI … multi-year pay off"; for Alison and Greg to review and approve — internal, no investor version; `budgetReport.ts` pure, pinned by its test; `budgetReportPdf.ts`; `GET /api/financials/budgets/draft/report?book=|key=`; the draft's Download menu, "Budget Report"). Page 1 is the book: tiles, a few sentences, NOI by property with occupancy Jan → Dec, the estimates' monthly change and how many tenants to look at, the biggest line moves across the book and the tenants leaving / backed out / leased up. Then a page per property: a SYNOPSIS (a few sentences built from the figures — the NOI move and what drove it, the tenants, the top expense moves with their reason, taxes and base years, what 2027's leasing costs buy, the estimates), a summary table and an NOI bridge, What moved it (lines $2,500+ with the line's note, else what it is built from), the tenants, Taxes & base years (each tax line against its 2026 bills, the tenants' RET recoveries, base-year tenants at $0 RET, office base-year resets with their last recon vs 2027 CAM + RET), Big projects, Leasing costs with term, rent a year and PAYBACK in months, and the tenant estimates (totals, up / down / flat, every tenant up 15% and $100+/mo or new). All measured the way the grid's Change column is (`lineBasis`: tax bills, insurance policies, else the reprojection), so it ties to the full draft budget PDF printed behind it.
- **A BUCKET LINE'S BASE BUCKET IS THE REST OF THE REPROJECTION** (owner, 12/18/26, 4080's non-recoverable Building Maint.: Recurring read $16,560 → $17,052 off the 2026 BUDGET beside a $9,096 reprojection — "shouldnt the circled numbers be the same"; `seedBuckets`' `lineMonths` / `lineBasis`): where the base bucket (Recurring) has no items of its own, it is the line's 2026 reprojection +3% less the other rows' figures (Big Projects aside), and its comparison is the reprojection less theirs — so the rows add to the line in both columns. A line someone typed on keeps its own shape.
- **A LAW FIRM IS NEVER A MAINTENANCE CONTRACT** (owner, 12/18/26: "Blank Rome LLP is a law firm they should not be in building maintenance"; `NOT_A_CONTRACTOR` in `draft.ts`): on a bucketed line (Building / Parking Lot Maint., Landscaping) a law firm, accountant, bank, insurer or appraiser is left out of the vendors that price or become Contractual / Recurring items — its posting there is a miscode to reclass; Legal & Accounting and other plain lines still price it.
- **A LINE PRICED OFF THE GL DROPS A STAND-IN TYPED BEFORE IT** (owner, 12/18/26: Parking Lot Cleaning still read Typed after the Wrightstown move; `GL_LINES_PRICED_SINCE` / `staleOnGl` in `draft.ts`): on a `glPriced` line, months typed (the line, its account rows or `#@line`) before that time give way to the GL figure; typed after still wins; a seed never gives way.
- **A VENDOR POSTED TO THE WRONG LINE IS BUDGETED WHERE IT BELONGS** (owner, 12/18/26: Wrightstown General Contractor is the office parks' parking lot SWEEPING, miscoded to Parking Lot Maintenance; `MISCODED_VENDORS` / `applyVendorMoves` in `draft.ts`): until the GLs are reclassed, its bills on the `from` line's accounts price the `to` line (with that line's own bills, `stablePricing`, tagged GL, note "includes Wrightstown General Contractor's bills …"), and come OFF the `from` line — its last twelve months ×1.03 by calendar month off the line's figure, and never one of its GL vendors. After the reclass nothing is moved. A new miscoded vendor is one entry there.
- **PLAIN LINES WITH A STEADY VENDOR ARE PRICED OFF THE GL TOO** (owner, 12/18/26: "anything thats like stable we should utilize"; `stablePricing` in `glContractPricing.ts`, `applyStablePricing` in `draft.ts`). An expense line still on a blanket +3% (source `reproj-growth` or `prior-budget`; never bucketed / keyed / formula, snow, taxes, insurance, the fee, payroll or utilities) is priced ACCOUNT BY ACCOUNT where flat contracts (last three bills within 5%, every month or every month in season) carry 60%+ of the account's last twelve months: each contract at its latest bill, anything else that posted there +3% in its month. Tagged GL, the working on hover / on the account row. Typed months still win. Parking Lot Maintenance and Landscaping were already priced item by item (their Contractual / Recurring buckets).
- **A COMPUTED TAX OR A BOUND INSURANCE RENEWAL TAGS "Calc", NOT "Typed", AND IS NOT DRAWN IN TYPED BLUE** — both are stored as Budget Inputs (source "entered"); only the amber "Entered" pill (typed over the computed figure) reads Typed and draws bold blue (`typedInput` in the grid).
- **ONLY JV III HAS CONDO LINES** (owner, 12/2026: "nothing but JVIII should
  have condo related lines on the budget … hide these from any other
  properties not in JV III"): every draft outside JV III (3610 / 3620 / 3640,
  PJV3) and the condo itself drops any line named "condo" — NI LLC's Condo
  Expense Reimbursement / True up / Other-Condo Fee, everyone else's Condo
  Assn — while it is empty (budget and this year $0).
- **Shopping centres have no condo association**: the mapping's "Condo Assn"
  recovery line (4970-*) — the Electric REIMBURSEMENT line (4710-*, $0 at
  every centre — owner) — Bad Debt ($0 at every centre — owner) — and the REIMBURSABLE section's Management Fee (6610-8502; the
  centres' fee is non-reimbursable, 6610-8501) — and, at every centre but
  7010, **Cleaning & Supplies** and **Office Center/Other** (6*-8503, the
  office part of a building; only Parkwood has an office centre) — are
  dropped from every SC budget draft — only while it
  is empty (budget AND forecast $0), so a centre that ever posts to it keeps
  the line and no money is hidden.
- **The budget is WHOLE DOLLARS, everywhere.** Each suite's rent month is
  rounded at the source (`leaseRevenue.ts`) and the rent line is the SUM of
  those rounded suites, so the Revenue table and the line tie to the dollar;
  recoveries, keyed inputs, debt and TI/LC were already whole. Only RATES
  keep decimals ($/SF, PRS %, change %).
- **Derived lines are NOT typeable in the grid**: the recovery lines
  (`cam-estimate`) and rent and the deals' TI / commissions (`leases`), all
  Step 1. `applyTyped` ignores any stored override on them, the grid offers
  no edit, and the line-history "Use this" is hidden; a small quiet ↗ icon (`SourceIcon`, the source named on hover — not a pill, owner) links back to
  Step 1. (The Budget Inputs lines are typeable, but into their own store —
  see above; "Use this" stays hidden on them.) Typing over them would
  break the tie to the tenants' methodology and the leasing decisions.
- **Debt service comes from the LOANS, not this year's figure** (`debtBudget.ts`):
  each loan's `buildSchedule` gives the budget year's interest (→ the Interest
  line) and principal (→ Mortgage Amortization) month by month — interest falls
  and principal rises as it amortizes. Holding-entity loans route to their fund
  statement (`LOAN_TO_STATEMENT`: 3600 → PJV3, 4000 → PNIPLX, as the Cash Sheet
  does). A loan maturing before/during the year is ASSUMED REFINANCED on the
  same terms and the Debt service card says so — a budget that silently stops
  paying a mortgage overstates cash flow. No loans on file → the lines keep
  this year's figure.
  **Brookwood's and Parkwood's 3.50% Liberty loans (both mature 9/1/2027) renew
  at an ESTIMATED 6.75%, 25-year amortization, from October** (owner, 12/22/26:
  "put the new estimated rate in … indicate in a note the renewal estimated
  rate"; `RENEWAL_ASSUMPTIONS` in `debtBudget.ts` — replace the rate and its
  basis with Liberty's quote; pinned by its test). The note sits on the Interest
  and Mortgage Amortization lines (`renewalNote`), in the debt working and the
  Budget Report.
- **BROOKWOOD'S $250,000 ROOF IS CAPITAL, NOT BUILDING MAINTENANCE** (owner,
  12/22/26). It was typed under Big Projects, an operating expense;
  `FIGURE_MOVES` (`movedFigures.ts`, pinned by its test) carries a figure typed
  before the move, and its note, to its new line — here Capital Improvements'
  Buildings (1430-0000). A new move is one entry there.
  **The loan-driven lines are LOCKED** (owner: "it just doesn't seem like a
  line that should be a manual input") — `typedLine` ignores any override on
  source `loans`, the grid and line-history popup offer no edit, and change
  happens in the Debt Tracker's terms. Their ⓘ (`DebtIcon` in
  `DebtDetail.tsx`) hovers each loan's share and opens the working the way the
  taxes' does: Balance Jan 1 → Interest + Principal = Debt Service tiles, then
  the loans (rate, maturity, balances, Interest Only / Refinance Assumed). The
  same `DebtDetail` sits in the line's history popup; the collapsed debt card
  under the grid it replaced is gone.
- **NO DEBT, NO DEBT SERVICE GROUP** (owner): a property whose debt-service
  lines are $0 in the budget AND the reprojection shows no Debt Service group,
  and the grid ends in a single "Cash Flow" rollup instead of before / after
  debt service. Only while empty — a loan paid off this year still shows.
- **NOI excludes capital.** Total Operating Expenses is the operating sections
  only (`EXPENSE_ROLES`); capital and debt sit below NOI. It used to count
  capital as an operating expense, understating NOI by the year's TI and
  improvements — and the grid then took capital off a second time for cash flow.
- **THE PROJECTED BANK BALANCE OPENS ON THE IMPORTED BANK BALANCE** (owner:
  "unhide the live bank balances on the budgets … using current balance plus
  reprojections"; `BANK_BALANCE_SHOWN = true`). The opening is the property's
  Cash Analysis line (`bankCashFor` / `cashByLine` in
  `lib/financials/bank-balances/lineCash*.ts` — security deposits never
  counted, the oldest account's as-of dates the figure), rolled to Dec 31 by
  `rollFromDate`: the rest of the as-of month by days left, then each later
  month, on the reprojection's cash flow less planned distributions (a
  distribution planned in the as-of month is still to come unless the GL shows
  it paid). A FUND (JV III, NI LLC) opens on ITS one account: each building
  carries `bankRoll` (its roll from the fund's as-of), and `withFundBank` in
  `consolidate.ts` sets the roll-up's opening to the fund's balance plus the
  rolls. In the grid a balance of $1M or more reads `$3.06M` and one of
  $100K or more `$974K`, to the nearest thousand (owner — big figures overlap
  a month column); the hover keeps the dollars.
  With no bank imported for the line it falls back to the GL's cash
  rolled forward, as before; a typed opening still wins. The hover lists the
  accounts and the roll.
- **THE PROJECTED BANK BALANCE SITS AT THE TOP, WITH OCCUPANCY %; THE
  DISTRIBUTIONS STAY AT THE BOTTOM** (owner): the grid's first card reads the
  property at a glance (Occupancy %, then the balance — Budget = Dec 31, Now =
  the opening, each month hovering last month + cash flow − distributions), and
  the Distributions card below cash flow is where they (and the opening) are
  keyed. (`cashForecast.ts`, `draft.cash`.) Below cash flow after debt service, a
  typeable **Distributions** row (typed months save as `Cash::Distributions`
  in the typed-month store; Drew / admin only — Greg's scope excludes it), then
  **Projected Bank Balance** = last month's + cash flow − distributions. The
  opening is the imported bank balance (above); without one, the GL's operating cash (every `isCashAccount` except security
  deposits — that is tenants' money) at its last posted month, ROLLED TO DEC 31
  on the reprojection's cash flow less the plan's remaining distributions;
  typeable over (`Cash::Opening Balance`, month 0). Null openings on the GL →
  no balance claimed ("no GL opening balances on file"). **The owner's plan is
  seeded** (`DISTRIBUTION_PLAN`): Gray's Ferry (4500) $500K, Revere (7300)
  $300K, Parkwood (7010) $200K, Trust #4 (8200) $200K = $1.2M a year, paid
  half in APRIL and half in OCTOBER; a typed month replaces the plan's. **4500's distributions are NOT BUDGETED** (owner, 10/2026 —
  `NOT_BUDGETED_DISTRIBUTIONS` / `budgetedDistributions`): its draft starts at
  $0, while this year's plan still rolls its bank balance to Dec 31. The
  prior-year column shows what the GL's distribution accounts (<4000, named
  "distribut…") paid this year. A book roll-up sums each property's
  distributions and balance (`consolidateCash`).
  **Not every property distributes** (owner): with nothing budgeted, typed or
  paid this year the Distributions row is hidden behind a "Distributions ·
  none this year" CHECKBOX; tick it to key some. Once a figure exists the row
  always shows (it moves the bank balance) — ↺ clears it back. No stored flag:
  the figures themselves decide.
- **NON-REIMBURSABLE UTILITIES ARE THE VACANT SPACE'S** (owner;
  `vacancyUtilities.ts`, source `vacancy`, not typeable by month): each month
  is vacant SF × a $/SF/yr rate ÷ 12, a suite being vacant in a month it pays
  no rent — so a lease-up takes its suite off the line from its start month,
  and a backed-out lease (Rite Aid) puts its space on it. The rate is the
  line's ⓘ (the rate and its working on hover), clicked to type a new one (stored as CENTS under
  `<section>::Utilities#@psf`, month 0 — the typed-month store keeps whole
  numbers); untyped it defaults to this year's line ÷ today's vacant SF.
  **Every SHOPPING CENTRE is on it and shares ONE rate** (owner): typed at any
  centre it saves under the pseudo property `book:shopping-centers`
  (`SC_RATE_SCOPE`) and applies to all of them. **Untyped, the centres'
  rate is a fixed $1.00/SF/yr** (`SC_DEFAULT_RATE_PSF`, owner: a vacant space
  draws minimal power). "This year ÷ today's vacant SF" read $2.01 at 1100
  because its empty bank was still drawing ~1,000 kWh/mo (PECO 9/2026:
  $74.66/mo fixed + ~$0.205/kWh); minimal use there is ~$1,500/yr ≈
  $1.20/SF, less on bigger spaces — so $1.00. **The business parks work
  the same way** (owner): their own shared rate (`BP_RATE_SCOPE`,
  `book:business-parks`), the same $1.00 default, and a fully leased building
  at $0 — `sharedRateFor(allocGroup)` picks the group. **The business parks' untyped rate is now each building's OWN ACTUAL $/SF of vacant space** (owner, 12/18/26: the $1.00 read "way higher than 2026"; "tied to actual projected occupancy … dynamic based on leasing"; `BP_RATE_FROM_ACTUALS`, `averageVacantSf`): its 2026 line (the reprojection) ÷ its AVERAGE vacant SF over 2026's monthly rent rolls, the $1.00 only where it had no vacancy or no charges; each 2027 month is that rate × the month's projected vacant SF off the leasing calls. A typed shared parks rate still wins. **The shopping centres are on actuals too** (owner, 12/18/26), $1.00 only as their fallback. Other properties keep a per-property rate, and with no vacancy and no
  typed rate keep their grown figure.
- **THE JV III CONDO BUDGET SETS THE CONDO FEES** (owner, 12/2026: "Greg
  just set the expenses and then it calculated the quarterly condo fees ..
  those should trickle down to … the respective building budgets … building 3
  which we dont own but we still need to invoice"; `condoFees.ts`, pure,
  pinned by `condoFees.test.ts`). The Condo book's one tab (3610A in the
  books, PIIICO / statement CONDO in the GL — `statementCodeOf` /
  `bookCodeOf` in `books.ts`; the tab never opened before this) is the
  Neshaminy III Condominium Association's budget. Greg types its expense lines
  in the grid as on any draft; `applyCondo` (draft.ts) then sets the year's
  ASSESSMENTS = (expenses + the capital-reserve contribution) ÷ (1 − 3%), the
  3% management fee on them, split by each building's share of the
  association's SF (`CONDO_UNITS`: 3610 43,742 · 3620 / 3630 / 3640 49,538 —
  the workbook's, not the rent roll's; money on the EXACT share, the 4-place
  % shown), billed monthly (below). On the condo: 4970-8502 = the
  assessments, the true-up $0, Management Fee = 3% (source `condo`, locked).
  On Buildings 1 / 2 / 4: their quarterly fee on Other-Condo Fee (6990-8502,
  reimbursable — in the CAM pool) in those months, set BEFORE the recoveries
  run, locked, ⓘ with the share. **Building 3 (3630) is not ours** — the
  Condo Fees card (`CondoFeesCard.tsx`, leading the condo's own tab, and UNDER THE GRID on each
  building's — owner, 12/17/26: "the condo chunk [doesn't] need to be at the very top") shows its fee, billed monthly like the others. The reserve contribution is
  typed on that card (`POST /api/financials/budgets/condo-fees`, Drew /
  Alison / admin / Greg; `budget-condo-settings/<year>`). The condo's draft
  KEEPS its result (`budget-condo-fees/<year>`, `condoFeeStore.ts`) each time
  it is built; a building reads it, else builds the condo's draft once.
  **The condo's 2026 budget of record is a CODE SEED** (`condoBudget2026.ts`, owner, 12/17/26: the 2027 draft was blank) — the 2026 Condo Operating Budget workbook's Monthly Cash Flows, each line on its Skyline account, laid under the stored budgets by `listBudgets` / `getBudget` only while none carries PIIICO for 2026; so the statement's Budget column, the reprojection (actual to date + this budget) and the 2027 draft's +3% basis read it. **The 2027 condo draft STARTS FROM FIXED FIGURES** (owner, 12/17/26: "plug in fixed 2027 figures instead"; `condoDraftSeeds2027`, seeded in `SEEDED_LINE_OVERRIDES` "2027-PIIICO"): every 2026 expense line HELD FLAT month by month (owner, 12/18/26: "keep the 2027 condo budget flat from 2026"), under the line's key and its `#@line`; Greg types over them, ↺ hands a line back. Real estate taxes stay the parcel's computed bill and the management fee 3% of the assessments. 2026's quarterly fees (`CONDO_FEES_PRIOR`) were typed in the workbook at a
  6 : 7 : 7 : 7 split, not SF — 2027 is SF.
  **SPLIT 6 : 7 : 7 : 7, NOT SF** (owner: "use the 6 7 7 7 i think thats like a
  loosely rounded version of sq feet"; `parts` on `CONDO_UNITS`) — 2026's
  fees were exactly 6/27 and 7/27. **Greg types the reserve contribution**
  (the card's input). **THE CONDO BUDGET IS PAID QUARTERLY** (owner,
  12/21/26, reversing 12/4/26's "billed monthly"): each building's fee and the
  condo's assessments sit in JANUARY, APRIL, JULY and OCTOBER
  (`quarterMonths`, `CONDO_PAY_MONTHS`); the management fee stays MONTHLY, a
  twelfth each month (`mgmtFeeMonths`; owner: "keep the management fee monthly"). **A JV III building's empty expense
  lines the condo pays for read INCLUDED IN CONDO DUES** (owner: "so we know
  that its not $0 its just included in the dues … trash is part of that"):
  the condo's draft keeps the labels of its budgeted opex lines
  (`paidLines` on `CondoFees`, management fee and condo fee aside); a
  building line of the same label with $0 budget and $0 reprojection is
  `condoPaid`, and the grid draws those lines at the foot of the section with
  their figures one merged band in faint brand letters (`CondoPaidRows`). A
  line with money on it is never grouped. **Parking Lot Cleaning, Landscaping and Trash Removal are the condo's at every JV III building, WHATEVER the building's GL shows** (owner, 12/21/26; `CONDO_PAID_AT_BUILDINGS` in `condoFees.ts`): `applyCondo` budgets them $0 on Buildings 1 / 2 / 4 BEFORE the recoveries run (the cost is in the 6990 fee, so neither the budget nor the tenants' CAM counts it twice), `applyTyped` leaves them alone, and they sit under the band — a line the building's GL carried this year keeps its 2026 reprojection beside the band (italic) so the section still adds up. **The portal
  sends NO condo invoice**: the quarterly Building 3 invoice to Drew
  (`condoInvoice.ts` / `condoInvoiceSend.ts`) is OFF — removed from
  `/api/cron/quarterly-cam` after its first run emailed Q4 2026 (dated 10/1,
  already billed) on 12/4/26 — because beside Tanya's monthly billing it would
  bill Jefferson twice (check this against the quarterly schedule before
  turning it back on). If it is ever turned back on it starts at
  `CONDO_INVOICE_FROM` (Q1 2027) and a late one says so (`daysLate`).
- **EVERY PROPERTY'S SKYLINE BUDGET IMPORT IS THE TEAM'S OWN LAYOUT**
  (owner, 12/2026: "the area inside the box is what gets imported to skyline
  … everything outside the shaded box is to help me verify … they need to
  match the budgeted figures exactly"; `skylineImportSheet.ts`). One sheet
  per Skyline property: "Budget Import - <code>", Expense name, then the
  SHADED BOX — Account + months 1–12, VALUES not formulas, revenue negative —
  then (outside it) a live Total, the BUDGET'S own figure for that account
  (`budgetByGl`, read off the budget's SECTIONS, independent of the import
  rows), a Check that reads "-" when it ties, a Net row under the box and its
  check against −1 × Cash Flow After Debt Service. Served for a published
  budget (`/api/financials/budgets/[id]/skyline`) and straight from a draft
  (`/api/financials/budgets/draft/skyline?key=|book=`, the Download menu's
  "Skyline Import"), the draft through Publish's own `draftToPropertyBudget`.
  **The condo's import is a sheet per building** (3610A / 3620A / 3630A /
  3640A, `condoSkyline.ts`): its own assessment on 4970-8502 (a credit) and
  its share of every expense MONTH BY MONTH to the cent, Building 4 taking the
  rounding, so the four add back to the condo budget for every account and
  month — proven on a "Condo - Ties to Budget" sheet. `isIncomeSection`:
  "Reimbursable Expenses" is NOT income (a bare /reimburs/ test flipped it,
  in `build.ts` too). It is a machine import — never theme the box.
- **PUBLISH TO BUDGETS** (`publish.ts`, `POST/GET/DELETE
  /api/financials/budgets/publish`, `PublishCard` on a book's roll-up tab or a
  one-property book's own tab; Drew / Alison / admin — `isBudgetAuthor`). The
  draft is a WORKSPACE; publishing writes a BOOK's drafts into the budget
  store as one `BudgetWorkbook` (`kind: "published"`, `status: "final"`, id
  `published-<book>-<year>`, the book roll-up as `CONSOLIDATED`) — the SAME
  shape a staff workbook parses into, so the statements' Budget column and
  "?" flags, the Cash Sheet, management fees, the monthly report, the Budgets
  page, its downloads and the Skyline import all read it unchanged.
  - **The GL account on every line is the whole job** (the statements find a
    budget by account): a line built from several accounts publishes AS its
    GL sub-lines (parent carries none, so nothing counts twice); else the one
    account the reprojection found (`glAccounts` on the draft line); else last
    year's budget line of the same name; else an exact mask; else last year's
    Skyline import. Anything left is reported UNMAPPED (amber pill), never
    guessed. Buckets / items stay descriptive rows with no account, as the
    workbook keeps them. Skyline: revenue a credit, the rest a debit.
  - **A PUBLISHED FUTURE YEAR TAKES EFFECT ON JANUARY 1** (owner: "2026 still
    reigns until 1/1/27"). Every reader asks for the budget of the year it is
    looking at; the ones that used to take "the newest year on file" (opex
    summary, search KPIs, cash-sheet fee rates, reserves, the Budgets page's
    default tab, the crosswalk's fallback) now take the year IN FORCE
    (`inForce.ts` — `pickBudgetYear`: that year, else the latest before it).
  - **A book is built by its STATEMENT codes and published WHOLE**
    (`buildBookDraftsChecked`): the condo (3610A in the books, PIIICO in the
    GL) had no drafts and could not be published; and a property whose draft
    fails now stops the publish (422, naming it) — it used to delete the old
    workbook and save one without that property.
  - **ONE workbook per property per year** (`preferredWorkbooks`: published,
    then final, then newest) — the crosswalk used to SUM every workbook of a
    year carrying the property, so a published draft beside a staff workbook
    would have doubled every budget figure. A publish over another workbook
    for the same year asks first (409 → confirm) and replaces it.
  - The card says "CHANGED SINCE PUBLISHED" when the draft has moved
    (`draftFingerprint` — every line's months PROPERTY BY PROPERTY, so moving
    money between buildings counts). Republish / Unpublish.
  - `+ Create Live Budget` (`build.ts`) is the older parallel builder; retire
    it once 2027 is published from the draft.

# Bank Balances (formerly Cash Analysis) — the page's view

**Bank Balances (`/financials/cash-analysis`, renamed from Cash Analysis) is a BANK-BALANCE view now** (owner: "pivot from our more
complex cash sheet thats harder for management to follow … current balance and
then another column for reserves to show net available cash"). The GL
cash-flow view is still in `app/financials/cash-analysis/page.tsx`, HIDDEN
behind `GL_VIEW_SHOWN = false` — kept intact, not deleted.

- **Import**: each bank's accounts page saved as a PDF — Chase ("Accounts –
  chase.com": Present balance), Liberty ("Account Summary": Current Balance),
  M&T Treasury Center ("Previous Day Deposit Accounts": Closing Ledger, dated).
  `lib/financials/bank-balances/parse.ts`, pure and tested on the exports'
  shapes; the LEDGER figure is the balance, available is kept for the hover. An
  import updates only the accounts it carries (`store.ts`, `latest` + a dated
  `snap-YYYY-MM-DD`); an older export never replaces a newer balance.
- **A PDF printed through the "Adobe PDF" printer is READ BY OCR, IN THE
  BROWSER** (owner, 11/2026, after Chase 11/9/26): PScript5 + Acrobat Distiller
  embeds the page's fonts as Type 3 with no character map, so every text
  extractor gets control characters. The page checks each PDF's text layer with
  pdf.js (`pdfTextLayer`, `unreadablePdfText`); an unreadable one is drawn at
  3× and read by tesseract.js (`ocrPdfs`, `lib/ocr/pdfOcr.ts`) and its TEXT is
  posted as an `ocr` field — no OCR binary exists on Vercel. Every OCR asset
  (worker, wasm core, English model) is SERVED FROM `public/site/ocr`, never a
  CDN; pdf.js is the website's copy. The route parses it with the SAME
  `parse.ts`, `{ ocr: true }`: `normalizeOcrText` + layout-tolerant Chase /
  Liberty readings ("S"/"§" for "$", "." for ",", "X7216", the chevron, a
  wrapped name's figures above its account number, Liberty's labels after
  their figures) — opt-in, so a real export is read as strictly as ever. **One
  misread digit is a wrong balance, so OCR must PROVE itself**: the accounts are
  summed against the total the page prints (Chase's Total available balance,
  Liberty's Total Current Balance — `totalCheck`), and a file that doesn't tie
  is REFUSED, never imported (the import can send ownership the cash
  position). The report row reads "Read by OCR — ties to the bank's printed
  total" (or "check the figures" where the page prints none, M&T). Pinned by
  `parse.ocr.test.ts` (synthetic OCR text). Only if OCR fails too does the
  import say to re-save from Chrome (`UNREADABLE_PDF_MESSAGE`).
- **The import takes ANY file name and checks it is a PDF by CONTENT**
  (`%PDF`), not extension: Chrome names "Save as PDF" after the page title, so
  Chase's export saves as `Accounts - chase.com` and Windows reads `.com` as
  its type — the `.pdf`-only picker refused it, which is why the owner fell
  back to the Adobe PDF printer above. **A negative balance prints with a
  typographic minus** (U+2212, "−$381.46"); `AMT` / `money` read it — before,
  an overdrawn account (2010 LIK Mgmt x9629) silently dropped out.
- **THE HEADER TILES OPEN THEIR TREND OVER TIME** (owner: "click the header
  KPI pills … to see line charts over time"). Cash in bank, Security deposits
  and Net available are clickable (`StatPill`'s `onClick` — a brand border on
  hover) and open `BalanceTrendModal`, a tab per metric over the weekly import
  snapshots (`portfolioTrend` in `trend.ts`, returned as `trend` by the GET):
  each account's newest figure at each date, a date counted only once every
  bank is in, the hands-off trust accrued to the date. **Reserves have no
  history** (the budget's Big Projects, next three months), so Net available is
  OPERATING CASH over time against today's reserves as a dashed line — the gap
  at the right edge is today's net available; Reserves and Debt service tiles
  are not clickable. The chart is `BalanceTrendChart`
  (`app/components/`), the property page's Bank Balance chart lifted out so
  the two read the same. Pinned by `trend.test.ts`.
- **Accounts → lines** come from the Bank Rec Tracker's registry
  (`UNIQUE_BANK_ACCOUNTS`) plus `EXTRA_ACCOUNTS` (M&T's Eastwick x4031, which
  the tracker does not reconcile) — `entities.ts`. Funds are ONE line (JV III
  x5631 → `PJV3`, NI LLC x2190 → `PNIPLX`). An imported account matching
  nothing is listed NOT MAPPED and kept out of the totals, never dropped.
- **Reserves** are the Cash Sheet's own (budget Big Projects, this month + the
  next two, or the figure typed over it — saved through the same
  `/api/financials/cash-sheet` `reserves` edit, keyed by the line's key), so the
  two views cannot disagree. **TENANTS' NET OPEN CREDITS ARE HELD IN RESERVE
  TOO** (`tenantCredits.ts`; owner: "take the net open credits as reserves …
  net credits only … on a hover show breakdown between credits and capex …
  keep bank balances simple"; "say somewhere what total credits are just so
  alison knows"): a tenant's credit beyond their own open charges (former
  tenants in full, under $5 left off), read by `openCreditTenants`
  (`lib/statements/openCreditTenants.ts` — the SAME read as Open Credits:
  the Credit Balance report, else the newest laser statement), summed onto
  each line by its `reserveCodes` (a fund's buildings). ONE Reserves column
  still: `reserves` = Big Projects (`reservesCapex`) + credits, the cell's
  hover splits them and names the top five tenants; typing the cell stores the
  Big Projects part (typed − credits), so the credits keep moving with the
  reports. The total is said on the Reserves tile, the PDF's figure row and the
  Monday ownership email ("incl. $x tenant credits"). **Security deposits (x7216, x7448, and Liberty x8276 — LIK Management (SD) MM, owner) are tenants'
  money**: their own group, reserved in full, never in Net available.
- **Debt is shown MONTHLY** (owner: "debt outstanding should be monthly view
  not total"): the column, tile, PDF, Excel and email carry each line's
  `debtService` — every loan's next payment incl. escrow (`monthlyOutlay`) —
  and the principal outstanding (`debt`, `summarizeLoan`) moves to the hover
  and the tile's sub-line. 3600 → JV III, 4000 → NI LLC. Context only — NOT
  netted out of available cash.
- **Week over week** (owner: "show if the accounts gone up or down"): each
  account against its NEWEST dated snapshot at least `MIN_GAP_DAYS` (5) before
  its current as-of (`priorFor`, `weekOverWeek.ts`) — so a second import the
  same week is never the baseline. A line shows a change only when EVERY one
  of its imported accounts has a baseline (`change` / `priorBalance` on the
  row); with none it shows "—", never a guess. The column sits after Current
  balance (▲ green / ▼ red, hover = last week → now and the %); the Cash in
  bank tile says the total move. Excel adds Last Week + a live `=C−D` change;
  the PDF a signed, coloured column. The account chips sit UNDER each name
  (no Accounts column) so the six columns fit a laptop screen.
- **THE CASH POSITION PDF GOES TO OWNERSHIP EVERY MONDAY**
  (`ownershipEmail.ts`; owner: "email the cash position pdf to ownership every
  monday"). It goes ONCE A WEEK and only on fresh numbers: the import that
  brings the LAST bank in for the week (`freshThisWeek` — every bank imported
  since Monday, Eastern) sends it at once (`maybeSendCashPosition`), so
  ownership has it the moment the balances land. The Monday 4pm ET cron
  (`/api/cron/cash-position`, `0 20 * * 1`) is the fallback: fresh → send;
  not → it does NOT send last week's figures, it reminds Drew (once a week).
  Recipients are kept in the app (`ownership-email`) — Drew and Alison by
  seed. The page's "Monday Email to Ownership" card was REMOVED (owner:
  "delete this"); the email itself still goes. To change who gets it, edit
  `SEEDED_RECIPIENTS` (or POST `/api/financials/bank-balances/email`, which
  remains, as does its `{send:true}`). Each send is Bcc'd to Drew (`CASH_POSITION_COPY_TO`).
- **A LASER STATEMENT IMPORT TICKS THAT MONTH'S "Laser Statements" TASK** (owner: imported Oct–Dec and November still read overdue): `/api/tenant-statements` marks `m-stmts` complete for the statement's own PERIOD, and `/api/tracker/completions` counts a period already in the statement store (last / this / next month) as done, so months imported before the tick count too. The task reads "November Laser Statements" (`labelFor`), and the Work Queue lists it once (`TASK_IMPORT` maps it to `imp-stmts`).
- **The monthly "Operating Statements" task is GONE** (`m-opstmt` / `drew-m-opstmt`; owner: "now that i import them that really is the task") — the General Ledger import reminder (`imports.ts`) is the task.
- **The monthly "Cash Analysis Report" task is GONE** (`m-cash` in `taskDefs.ts`, `drew-m-cash` in `marie-tasks.ts`; owner: "now i just import the weekly bank balances instead"). The weekly Bank Balances import below replaces it.
- **"Bank Balances" is also a WEEKLY TASK on Drew's tracker, every Monday**
  (`w-bank` in `taskDefs.ts`, `everyMonday`; `drew-wkly-bank` in
  `marie-tasks.ts`; owner: "add bank balances to my weekly tasks on mondays").
  The import TICKS that week's occurrence itself (`bankTaskOccurrence` — the
  Monday of the import's week in Eastern time, bucketed under that Monday's
  month — → `markTaskComplete`), as the AP report ticks Pay Avid Bills.
- **Harry VIEWS Bank Balances** (owner): the `bank-balances` nav key (the
  sidebar item's own key now, not `financials-statements`) and
  `/financials/cash-analysis` on his paths; `/api/financials/bank-balances`
  answers to that page, so he reads it without the rest of `/financials`.
  View-only — `canEditCashSheet` keeps the import and reserves to Drew /
  admin. Pinned by `lib/bankBalancesAccess.test.ts`.
- **The weekly import reminder is "Bank Balances", Mondays** (`imp-bank`,
  ticked by the import) — it REPLACED the AP Selection Report (owner: "swap my
  task"). The AP upload route still works; it just no longer has a reminder.
- **Chase x1622 (2000 LIK CLEARING) is its own "LIK Clearing" line just under LIK Management** (owner), so clearing money isn't read as LIK's cash.
- **Lines that read as one** (owner, 10/2026): Chase x6088 (9500 LH LLC) sits on **9510's** line (it had been its own line under Land & Other); Liberty x8276 (LIK Management SD money market) joins x7216 as **Security Deposits — All but NI LLC** (`SD_LINE`); M&T x6127 (KF Nockamixon / LKF Nock) joins x6119 as **Kosano Associates LP (Nockamixon)** (2070).
- **THE LEONARD KORMAN TRUST (Liberty x9245) IS ON BANK BALANCES WITHOUT AN IMPORT** (owner: "i just wont import the balance weekly … take the monthly balance and do the interest rate … hands off but still should be shown as LIK money"). `lib/financials/bank-balances/accrued.ts` (`LK_TRUST`, `accruedBalance`): the last statement balance compounded DAILY at 3.15% nominal on actual days, less the $2 monthly charge — the SAME anchor the GL view's `INTEREST_ACCOUNTS` reads, so re-anchoring to a new statement is one edit there. It sits in the Management group (`handsOff` on the row), its whole balance in Reserves so Net available is $0 for it (not editable), the balance italic with the accrual on hover, and week over week is a week's interest. An export that does carry x9245 wins over the estimate.
- **The Monday email starts with Drew and Alison on it** (`SEEDED_RECIPIENTS`; a seed someone removes stays removed — `removedSeeds`), and Drew gets no Bcc when he is already on the To line.
- **The table uses the Rent Roll's type**: 13px cells, the line name at 600, account numbers as 12px `<code>` in muted text, a 700-weight Total under a 2px rule.
- **A line with ONE account has no ▸ and does not expand** (owner: "keep it
  clean simple and bold and clear") — the line IS the account.
- **The import runs through the SHARED import modal** (`useImport().startImport`,
  one `uploadAll` request): the uploading animation, a row per bank (accounts,
  total) and a completion report whose last tile says whether the Monday cash
  position emailed — "Sent to n" or "Not sent · <reason>" (it waits for every
  bank this week, once a week). It had its own inline "Importing…" button text
  and a green line, so an import gave no animation and no confirmation (owner).
- **THE CASH FORECAST · DEC 31 card** (`CashForecastCard.tsx`, `GET
  /api/financials/bank-balances/forecast`, `lib/financials/cash-forecast/`;
  owner: "how much can we distribute, and when"): every bank line's balance
  today rolled MONTH BY MONTH to Dec 31 on its reprojection's cash flow after
  debt service, less the distributions still planned — the Reprojections
  tile's roll (`rollFromDate`) kept by month, one row per line with the
  remaining month-ends, distributions and Dec 31. A fund line reads its
  consolidated statement, Eastwick sums 1500 + 9200, 3610A reads CONDO;
  clearing, the parent, TKD and the hands-off trust are carried FLAT and say
  why (italic, hover); security deposits are left out. A reprojection that
  fails to read is retried once, then the line says so — never a silent flat.
  Needs Reprojections as well as Bank Balances (403 hides the card — Harry
  does not see it). Pinned by `forecast.test.ts` (ties to `rollFromDate`).
  NEXT: payables waiting in AvidXchange.
- **Downloads** (`export.ts`, `GET /api/financials/bank-balances/export?format=pdf|xlsx`,
  the page's `DownloadMenu`) are built from the SAME `buildBalanceView` the page
  renders. Excel is on the shared theme: each line's Net available is a live
  `=C−D`, each group a `SUM` of its lines, the grand total ADDS THE SUBTOTALS
  (`liveAdd`), plus an Accounts sheet; the PDF is one page in the cash sheet's
  look (brand band, tinted group bars, KPI tiles). Both carry `BASIS_NOTE`.
  Pinned by `export.test.ts` reading the workbook back.
- **Every server PDF read goes through `pdfText` (`lib/pdf/pdfText.ts`)** — never
  `new PDFParse` in a route. pdfjs needs a `DOMMatrix` at load and on Node takes
  it from the native `@napi-rs/canvas`, which Vercel does not package: imports
  died "DOMMatrix is not defined" in production while working locally. Text
  extraction renders nothing, so `pdfText` installs a minimal stand-in when none
  exists. Pinned by `pdfText.test.ts` (DOMMatrix deleted, text still read).
- **`experimental.serverComponentsExternalPackages: ["pdf-parse"]`** in
  `next.config.mjs` is what makes every server PDF read work on Next 14 — the
  top-level `serverExternalPackages` is Next 15's key and is ignored, which
  left pdf-parse bundled and failing ("Object.defineProperty called on
  non-object"), the AP Selection PDF import included.

# Bank Recs — MARIE'S PROCESS, account by account (/bank-rec)

Owner, 12/2026 (with Marie's "Instructions for Bank Reconciliations": "rework
the bank rec page to match this … i feel like it doesnt really work right
now"). Skyline does the reconciliation; the portal follows her steps and
checks them. `/bank-rec` (sidebar Banking → Bank Recs; the Bank Acc Tracker is
FOLDED IN and gone from the sidebar; `/bank-rec/reconcile` redirects) shows a
row per account — TENANT-DEPOSIT accounts first (`TENANT_DEPOSIT_ACCOUNTS`,
her "start with statements with Tenant Deposits"), then the rest, then those
not on Skyline — with **Statement → Rec1 → Rec2**, read from the files she
saves in the month's folder (Import, drag-and-drop, or the folder icon's Pull
from Share Drive — `…\Bank Account Reconciliations\<NN Month YYYY>`, every PDF
under it, through the SAME `ingestFile`). Done = an in-balance Rec1 and a Rec2
(a quiet account's single **Rec1&2** counts for both), or a hand tick
(`bank-rec/checked`, the old tracker's store). The portal's own checks, in
words on the row: the statement's beginning = last month's ending (her step
2), the statement balance typed into Skyline = the bank's ending, a Rec1 saved
out of balance (with the $), a Rec2 without an in-balance Rec1, items
unreconciled 60+ days. Her steps are the page's (i) (Skyline menu paths, the
REC1 / REC2 naming). Once every account is done, **Tell Tanya — Management
Fees** (a button, owner's choice — never automatic) emails Tanya
(`BANK_RECS_DONE_TO`, trovkin@), Marie copied (`BANK_RECS_DONE_CC`), recorded
per month (`bank-rec-tanya/<YYYY-MM>`). **It reads Marie's folder ON ITS OWN once connected** (owner, 12/17/26: "can i just link it to the folder where marie saves all the statements"): **Pull from Share Drive** (labelled, Chrome / Edge) connects KCP - Documents once; after that, opening a month reads that month's folder silently whenever the browser still grants it (`grantedFolder` — Chrome's "Allow on every visit", never a prompt), uploading only files the page hasn't read. Month Close's Bank Recs item reads the
same checklist. Pure logic `lib/bank-rec/checklist.ts` (pinned by its test),
loader / email `checklistLoad.ts`, API `/api/bank-rec/checklist`. The Checking
Account Report and the portal's own line-by-line engine below are no longer
on the page (the lib and routes remain).

# Bank Recs — the portal's own reconciliation engine (RETIRED from the page 12/2026)

`/bank-rec/reconcile` (sidebar Banking → Bank Recs; owner: "build an automated
bank rec to let me know if all are in balance and call out inbalances … track
any open items from prior periods to carry through … store the history"). It
REPLACED the Chase-CSV reconcile page.

- **Three inputs, all from Marie's SharePoint folder**
  (`!<year> Year End/Bank Account Reconciliations/<NN Month YYYY>/<Bank>/`,
  dropped on the page as a folder, re-dropped as the month fills in):
  the **bank statements** (Chase / M&T / Liberty PDFs), **Skyline's Checking
  Account Report** (.xls — every checking account's register, balance and
  "Account Ownership by Property/Company"; INACTIVE accounts ignored), and
  Marie's **Skyline Statement Reconcile Reports** (Rec1 cleared detail, Rec2
  what is open, Rec2B re-run once cleared, Rec1&2 combined) where filed. The
  GL is already in the portal. **Files are matched by CONTENT, never the name**
  (owner): the account number printed on the statement (`last4FromStatement`),
  the "Checking Account Key" on a Skyline rec (`last4ForSkylineKey`), the
  report by its layout and filed under its AS-OF month. The name is only a
  fallback, and the row says so. `ingestFile` (`lib/bank-rec/month.ts`) is the
  ONE door every file comes through — the future SharePoint reader must call it.
- **Every statement is ITEMIZED and must PROVE itself** (`statementItems.ts`):
  Chase by each summary section's count and total, M&T by the running balance
  on every line, Liberty by beginning + lines = ending. One that does not prove
  is "not itemized" and the account is checked on balances only — never a
  confident list missing a line. The parsers were written on the SharePoint
  reader's text of the September files; pdfText's own text of a real statement
  is the thing to check when a bank changes layout (`textHead` is kept on any
  file that fails).
- **The engine** (`engine.ts`, pure, pinned by `engine.test.ts`): BOOK =
  Skyline's register + last month's open book items; BANK = the itemized
  statement + carried bank lines. Matched by CHECK NUMBER (AvidPay lines carry
  "Ck001632"), then same amount / nearest date, then GROUPS (receipt batches
  into a lockbox deposit, one batch into several deposits, a day's totals).
  Laid out as the Skyline Statement Reconcile Report reads: Statement Balance
  ± Unreconciled = Adjusted Statement Balance vs Check Book Balance ± bank lines
  not on the books = Adjusted Check Book Balance. **A check whose number
  matches at a different amount is OUT OF BALANCE**, listed with check #,
  payee, date and both amounts (owner: "we need to know the specific detail …
  so we can reference and fix"). Statuses: IN BALANCE · REVIEW (bank lines not
  on the books, items over 60 days, statement not itemized, Skyline's opening ≠
  last month's closing) · OUT · NO STATEMENT / NOT IN SKYLINE REPORT · NOT ON
  SKYLINE (x5623, not managed by LIK).
- **Open items CARRY** (`carryForward`): book items not cleared, bank lines
  not on the books, and an off-cycle statement's lines after month end (Liberty
  money markets run 5th → 5th). Each keeps its ORIGIN month and a stable id.
  The first month seeds from Marie's prior-month Skyline rec (its Unreconciled
  Transactions), trimmed to the items that still explain the opening gap
  (`trimSeed` — an item since cleared in Skyline drops). An item can be
  **Cleared** by hand with a reason (`bank-rec-resolutions`): it stops carrying.
- **Skyline vs the GL, by property** (`glChecks`): each company's share of
  every active checking account vs the cash accounts (`isCashAccount`) on its
  GL at month end (FJVIII → PJV3, FNIPLX → PNIPLX, FIIICO → PIIICO). Off → the
  month's GL cash lines no Skyline line accounts for, and the reverse.
- **HISTORY** (owner: "store the history of bank recs"): each month is kept
  (`bank-rec-runs/<YYYY-MM>`, files under `bank-rec-files/<YYYY-MM>/`), listed
  on the page. **Sign off** (only when nothing is out or unfiled) FREEZES the
  month — a later import cannot change it; Reopen to re-run.
- **It ticks the Bank Acc Tracker** (additive only): a filed statement ticks
  Statement, an account IN BALANCE ticks Reconciled.
- Skyline's checking keys ↔ tracker last-fours live in `SKYLINE_KEY_BY_LAST4`
  (`monthFiles.ts`). JPM 6010 "LIK Sold Properties" ($500) is active in Skyline
  and on no tracker — listed, not reconciled.

**NEXT (owner, 11/2026): THE PORTAL READS THE SHARE DRIVE ITSELF** — "so the
portal can pull the data from our sharedrive and not require imports for all
of our reports". Needs a Microsoft Entra app registration (Graph
`Sites.Read.All` / `Files.Read.All`, an admin consent on the tenant) and its
id / secret in Vercel; then a daily job lists each report folder and feeds
every new file through its existing import door (`ingestFile` here; the GL,
rent roll, laser statement and bank balance imports likewise).

# Prepaids — RE tax and insurance amortized by the BILL (/financials/prepaids)

Owner, 12/2026: "a prepaids page to track and calculate the RET and INS
prepaids based on the invoices received … randy would need access"; "auto-run
once the bills that are being amortized come in". How it WAS done (the
SharePoint workbooks "2024 Prepaid and 2025 Est and Std Entry" and "4000 RE
Tax Calc 6410&1920 12.31.25"): a monthly RECURRING entry set at
ROUND(expected ÷ 12 × growth, −2) — an estimate — trued up at year end (2025:
Building 6 −$26,042, Building 7 +$23,125, Building 8 −$22,897). Now the
schedule IS the bills (`lib/financials/prepaids/`):
- **A bill** (`schedule.ts`, pure, pinned by `schedule.test.ts` — it rebuilds
  Building 8's 2025 expense from its bills): amount, paid on, the months it
  covers (`defaultCoverage`: school July–June, county / township / city the
  calendar year, insurance from 11/1, 12 months), expense and prepaid
  accounts; spread to the cent (`amortizationOf`, the remainder on the last
  month). One doc per statement key (`store.ts`, `prepaid-bills/<key>`).
- **IT RECORDS ITSELF**: every GL payment into 1910 / 1920 ($250+) not yet a
  bill becomes one (`autoRecordPrepaids` — named off the bill calendar,
  expensed to the account the property already amortizes to), on every GL
  import (operating-statements route) and every read of the page. NOBODY
  CHECKS IT (owner: "cant you tell from the GL if it ties?") — the payment is
  the bill. A bill deleted stays deleted (its payment is set aside,
  `dismissed`); Edit corrects its months or account.
- **EACH MONTH TICKS ITSELF OFF** (`MonthStrip` on the page): a posted month
  the GL amortized to the schedule's figure within $1 is ticked green; one it
  booked differently shows the GL's figure in amber, both on hover; a month to
  come shows what it will carry. Tiles: Months Amortized / Months Off.
- **THE PAGE READS KEPT VIEWS, NEVER EVERY GL ON A READ** (owner: "taking
  forever to load"): each property's view is kept (`prepaid-view/<year>-<key>`,
  `refreshPrepaidView`) and rebuilt on its GL import, when a bill on it
  changes, and on the header's Refresh (`staleBefore`); a read builds only
  what is missing, four at a time, within a time budget, and the page asks
  again until `remaining` is 0. `assembledGl` / `assembledTransactions` take
  ONE `listFullGls()` listing (`allGls`) — each call used to list every GL
  body again, ~3 times per property.
- **The tie-out** per kind: the GL's amortization (paid in − the prepaid's net)
  against the schedule through the posted month → the TRUE-UP (≥ $100). A
  true-up sent is pending until a GL upload newer than the send.
- **Skyline Import** (`POST …/prepaids {action:"export"}`): a MACHINE IMPORT,
  bare and positional like the U&O JE — JRNL | property | account | initials |
  month-end | description | ref | amount: each property's true-up, then every
  bill's months after the posted month (DR expense / CR prepaid). Bills keep
  `exportedThrough`, so nothing is booked twice; changing a bill's amount or
  months re-opens it. It replaces the recurring entry — end that in Skyline.
  Future months must be open in Skyline to take them. ONE file for every
  property — the header button only (owner: "we can do one import for
  everything"); no per-property import.
  **TWO IMPORTS, TWO JOBS** (owner: "isnt there a difference between … the
  prepaid schedule vs … the true ups"): the header's Skyline Import menu
  offers the **Amortization Schedule** (`part: "schedule"` — every recorded
  bill's months still to come, run when new bills come in) and the
  **True-ups** (`part: "trueups"` — posted months the GL booked off schedule).
- **The flag check reads the schedule** (`scheduledAmortization`,
  `scheduled.ts` → `applyPrepaidCheck`'s 4th argument, in the statement
  route, the Review and the not-posted digest): a month the schedule leaves
  empty is not missing; a missing one expects the schedule's figure.
- **PULL BILLS reads the tax bills from the share drive** (owner, 12/2026:
  "should it pull Real estate tax bills from this folder … as automated and
  smart and accurate as possible"; `billFiles.ts`, pure, pinned by its test).
  The header's **Pull Bills** (Chrome / Edge, the connected share folder)
  reads `Data\Shared\Real Estate Tax\<year>` and every folder under it: a PDF
  is placed by the PARCEL in its file name (`parcelOf` — the budget's own
  parcels in `ASSESSED_TAXES`, a whole run of digits so Building 8's
  02-001-002 never matches inside Building 1's), its body by the name
  (School → July–June; a Philadelphia OPA number → the city bill; else county
  + township, the calendar year), its amounts off the page — the PDF's text,
  else OCR in the browser — as the discount / face / penalty that AGREE
  (2% / 10% in the counties, 1% in Philadelphia; `pickBillAmounts`), else the
  figure nearest the budget's tax, else "amount not readable", never a guess. An amount reads grouped ("33,770.57") OR plain ("33770.57" — the Bensalem bills print no commas; `moneyIn`). The Bensalem COUNTY + TOWNSHIP bills print the cents after a vertical RULE ("10280|19"), which OCR reads as | } ] / ! ( { \ — or as a "1", and a leading "1" as a "4" (12/2026: every office building's county bill read no amount); `ocrVariants` reads those, and TWO of a bill's three figures agreeing (discount 2% / face / penalty 10%) is the bill, a discount + penalty pair standing in for a face that did not scan. Such a bill prints each body's three AND the total's: the TOTAL (a face that is two others added) is the bill. BILL_READER_VERSION 5 re-reads every bill.
  A shared parcel (Kor Center) is a bill per property at its share; "Sent to
  Liberty" marks escrow; assessments / appeals are skipped; a file already
  read is skipped. Kept on the property's record (`invoices`), matched to the
  GL payment it was paid by (`matchInvoices`: discount, face or penalty to the
  dollar, or two bills paid by one check; a payment within 40% at none of
  them is "paid at the wrong amount"); an automatic bill takes the bill's
  name and months, and one payment for two bills SPLITS (`applyInvoicesToBills`,
  `withInvoices` on the read and on auto-record) — a bill a person saved is
  left alone. Each bill reads Paid at discount / Paid at the wrong amount /
  Paid by Liberty from escrow / Not paid — due <month> (past due with the GL
  posted past it) / Due. Insurance invoices next.
- **ONE TABLE** (owner: "simplify and clean up the prepaids page … its a lot
  to process"): three tiles (Months Tied, True-ups Due, Tax Bills), then a row
  per property — each kind's twelve months as DOTS (green the GL booked the
  schedule, amber it didn't, grey still to come; the months off in the
  hover), ONE status in words (Bill not paid · Paid at the wrong amount ·
  True-up $x · No bill on file · On schedule), worst first; a click opens the
  bills, the tax bills not yet settled and the tie-out line. **The opened
  detail is the SCHEDULE SPELLED OUT, month by month** (owner: "spell it out
  more clearly what the pieces are and the subtotals and the breakdown of each
  bills amortization"): per kind, a row per bill (`billTitle` — "School taxes",
  "County + township taxes", "Insurance 25–26", its raw GL text on hover;
  under it "$x paid 7/21/25 · Jul 25 – Jun 26 · $y/mo") with what it puts
  into each month of the year and its year total (`amortizationOf`), then
  **Schedule** (the bills added up), **GL booked** (posted months) and
  **Difference** (a tick where it ties, amber where not; the year's
  differences ARE the true-up), a sentence under it saying so, and the bills
  not yet on the schedule (unpaid / expected / escrow) below. Edit / Remove
  show on hover.
- **Randy works it** (`prepaids` nav key, `READ_ONLY_EXTRA_WRITES` exactly
  `/api/financials/prepaids`), his monthly task `m-prepaids` (the 22nd) and an
  Action Item (true-ups due) off the kept summary
  (`prepaid-summary/<year>`). Drew has it too. Report Center → Financial.
- **A LIBERTY-PAID BILL IS NOT IN 1920, SO ITS MONTHS WAIT, NEVER A
  TRUE-UP** (owner, 12/2026: the Bensalem buildings read over-booked from
  July — the 2026–27 school bill, paid by Liberty from escrow, was missing,
  so the schedule ran out with last year's in June). For an escrow-paid
  property (`TAXES_PAID_FROM_ESCROW`) each calendar tax bill (this year's
  and last year's school bill) whose months no bill OF THE SAME BODY covers
  is `pending` on the kind (`pendingMonths` in `schedule.ts`, pinned by its
  test): those months read grey "Waiting" (dots, the Difference row, a line
  under the grid naming the bill), are left OUT of the true-up, and the
  property reads "Waiting on bill". **The share drive names a bill "<property>
  P# <parcel>[ - SCL]"** (owner, 12/2026): "SCL" is a SCHOOL bill (July–June),
  as is a bill whose text says "SCHOOL REAL ESTATE TAXES" (`bodyOf`); a parcel
  typed by hand with an extra zero (3620's "02001002-004-0002") is placed by
  the property code the name starts with, where that property has ONE parcel
  (`parcelOf`). A bill read by an older reader (`BILL_READER_VERSION` on the
  invoice) is read again on the next Pull Bills. **A bill's SAVED DATE is
  when it was received** (owner: "the date they were saved … generally ties
  with when we received them"): Pull Bills sends each file's last-modified
  date (`receivedOn` on the invoice), shown as "received <date>", and a
  Liberty-paid bill on the schedule is dated by it. A Liberty bill Pull Bills READ (an
  amount) goes ON the schedule at its discount (face where none reads) as an
  `escrow` bill — judged like any other, never edited / removed / sent in
  the schedule import (Marie books the escrow into 1920 in December). Kept
  views carry `VIEW_VERSION` (bump it when a view's shape changes — every
  property rebuilds once).

# Quarterly Workpapers — the balance sheet, proven (/financials/workpapers)

Owner, 11/2026: the accountants' year-end workpapers (`Data\Accounting\<year>
Year End\Workpapers`, e.g. "4500 Grays Ferry Partners LP Workpaper
12.2025_Tax.xlsx") take a lot of billable time; "automate what we can … make
that cleaner and easier and faster". A workpaper is one support schedule per
BALANCE-SHEET account — opening, every entry, total, per trial balance,
difference, TRUE — each proven by something independent (bank rec, tenant
aging, vendor aging, lender schedule, deposit register, partner contributions).
The portal builds it every QUARTER from the GL it holds, so problems surface
while fresh — the balance sheet's Flags to Investigate. Reached from the Report
Center (Financial), not the sidebar.
- **Engine** `lib/financials/workpapers/compute.ts` (pure, pinned by
  `compute.test.ts` on the 4500 shapes): `kindOf` (finer than the sheet's
  groups — suspense, unbilled, U&O tax payable, clearing incl. P&L 9990),
  schedules from `gl.beginning` + transactions ≤ the quarter end, `tbRows` (the
  Trial Balance Detail Report). FLAGS: red — Suspense / clearing not $0, entries
  that don't explain the balance, mortgage ≠ Debt Tracker, cash ≠ bank rec;
  amber — unbilled CAM/RET credit ("were these billed?"), trade receivables net
  in credit, an asset below zero / a payable reading as owed to us, a possible
  duplicate (same amount + description twice within 120 days, not recurring),
  deposits ≠ the Security Deposits register; info — no activity all year,
  a duplicate already reversed.
- **Sources** `load.ts`: `assembledGlConsolidated` + `assembledTransactions`,
  Debt Tracker (`scheduleBalanceAt`, every loan or none), deposits (`heldAmount`
  over the fund's members), the quarter-end bank-rec run's GL check.
- **Excel** `export.ts`: the firm's layout cleaned up — Summary (every account,
  proven by, status in one word, what to check), Trial Balance (live
  `=C+D−E`, `SUM` totals), then a tab per section with an account block each
  (live `SUM` Total, Per trial balance, live Difference, the findings in words
  under it). No COA / raw GL tabs.
- **ACCOUNTS PAYABLE TIES TO SKYLINE'S AP AGED TRIAL BALANCE** (`apAging.ts`
  pure, `apAgingStore.ts` — `workpaper-ap-aging`, one record per as-of date, a
  re-import merges by property; `POST /api/financials/workpapers/ap-aging`, the
  page's **Import AP Aging**). Run for PALL, AS OF the quarter end. **Prefer the
  PDF**: it prints the property under the title on EVERY page
  (`apAgingFromPdfPages`, items by position), so each section is named. The
  Excel export prints only the FIRST property, so `placeApSections` places the
  rest by evidence — the exact 2110 balance at the as-of date, else the
  vendors on the property's 2110 account weighted by rarity, else unplaced and
  reported. Every section must add to its printed Company Total. The tie is on
  2110-* only; a fund sums its buildings' sections. **A re-run picks up bills
  DATED before the quarter end but ENTERED after it** (the aging buckets by
  invoice date): 4500's 12/31/2025 aging run 11/2026 read $109,509.80 against
  the books' $109,359.63 — two PGW bills dated 12/6/25 entered in 2026.
  `invoicesNotInBooks` finds the aging's invoices the year's 2110 credits never
  carried; a gap that equals them exactly is info ("Timing, not an error"),
  anything else is amber. Pinned by `apAging.test.ts` (synthetic files).
- **TRADE RECEIVABLES TIE TO SKYLINE'S TENANT AGING AT THE QUARTER END**
  (`arAging.ts` pure, `arAgingStore.ts` — `workpaper-ar-aging`, one record
  per as-of date, a re-import merges by property). The report is the Aging
  Report (Detailed) Open Credits imports as the Credit Balance report, run for
  PALL AS OF the quarter end for EVERY tenant with a balance (not "Any With
  Open Credits"), former occupants included. The Laser Statement cannot prove a
  quarter — it lists what is open the day it is run. It comes through the SAME
  "Import Aging" button as the AP aging (the route tells them apart by content)
  and is stored APART from Open Credits' `tenant-aging`: an import there builds
  the month's tenant notices and ticks Drew's task, which a backdated
  quarter-end report must never do. Tenants are placed by `resolveAgingProperties`
  against the roll AS OF the report's month plus today's roll and the newest
  laser statements. The tie is on 042x only (unbilled is the recon's); a fund
  sums its buildings; a gap that is exactly one tenant's balance names them;
  when it ties, the "tenants net in credit" review is cleared. Pinned by
  `arAging.test.ts`.
- **THE PAGE CARRIES A "REPORTS FOR Qn YYYY" CHECKLIST** (owner: "a checklist
  of reports to import to make sure we have them all"; `checklist` from
  `loadWorkpapers`, `WpSourceItem`, `ReportChecklist` on the page): General
  Ledger through the quarter end, Tenant Aging (the Skyline Credit Balance
  report — Skyline titles it "Aging Report (Detailed)", which is why the owner
  looked for a "credit balance" button), AP Aged Trial Balance, the Bank Rec
  for the quarter-end month (signed off), the Debt Tracker reaching the date,
  and the Security Deposits register — each In / Finish / Needed / Not needed
  (a ledger with no such account), judged by the SAME sources the tie-outs
  read. The two agings import from their rows (one picker, the route tells
  them apart); the rest Open their page. The header button reads "Import
  Aging Reports".
- **THE TENANT AGING IS READ FROM WHEREVER IT WAS IMPORTED** (owner: "pull
  as much as possible from existing imports on other pages"): the
  workpaper's own import first, else a Credit Balance report imported on
  Receivables / Open Credits dated EXACTLY the quarter end — but only when it
  was run for every balance (`coversEveryBalance`: some tenant owes with no
  credit line; a credits-only run cannot prove what tenants owe, and the
  checklist row says so). A group of tenants the names cannot place goes to
  the ONE property whose 042x balance equals its total to the cent
  (`placeByBalance`), as the AP aging does; the import banner names the
  tenants still unmatched and warns on a credits-only report.
- **WITH NO AGING, THE LASER STATEMENT IS AN APPROXIMATE A/R CHECK** (owner,
  11/2026: the Credit Balance report offers only "Any With Open Credits" /
  "Credit Balances Only", so it can never prove 0420; "focus on getting
  accurate info going forward" — past years are the accountants' and are not
  rebuilt). The month AFTER the quarter end's Laser Statement, run within 31
  days of it, sums every tenant's open items for the property; the 0420 row
  shows it as "Laser Statement run <date> — approximate" with `ties: null`
  and an info note (the new month's billing and payments to the run date are
  in it) — NEVER a tie, so the net-credit review stays. An aging as of the
  quarter end always wins. Pinned by `arAging.test.ts`.
- **CASH IS PROVEN BY MARIE'S OWN SKYLINE RECS, NOT THE BANK RECS PAGE**
  (owner: that page "is still a draft and not complete to be used by our
  team"; `bankRecs.ts` pure, `bankRecStore.ts` — `workpaper-bank-recs`, one
  record per month). Her Statement Reconcile Report PDFs (Rec1&2 / Rec2 /
  Rec2B, under Bank Account Reconciliations\<NN Month YYYY>\<Bank>) import
  through the same button, several at once, read by the bank-rec parser
  (`parseSkylineRec`); the account comes from the report's checking key, a
  later run replaces an earlier one, and a money market's 5th-of-the-month
  statement files under the month before (`recMonth`). `REC_ACCOUNTS` maps
  each account to its ledger as operating (01xx) or restricted (02xx); shared
  accounts (TKD x6063, Eastwick x5303, Nockamixon x6127) are left out. The GL's
  cash must equal her Adjusted Check Book Balance (red if not), an account
  still to import is amber, a rec not In Balance is red, items open over 90
  days are asked about. It wins over the portal's Bank Recs run. Labelled
  "Bank Recs: Statement Reconcile Report (PDF)" — the owner didn't know the
  Skyline name. Pinned by `bankRecs.test.ts`. **"Pull from Share Drive"**
  on that row (Chrome / Edge; owner: "a lot to manually import each one")
  reads the synced folder itself: connected ONCE (`app/components/
  shareFolder.ts` — the handle kept in IndexedDB, `resolvePath` walks down
  from whichever folder was picked, KCP - Documents or lower), then each click
  reads `!<year> Year End\Bank Account Reconciliations\<NN Month YYYY>\<Bank>`
  and imports one rec per account (`pickRecFiles`: Rec2B > Rec1&2 > Rec2 >
  Rec1, never a statement) for EVERY property at once. A browser can't read a
  folder without a click — truly hands-off needs the Microsoft Graph app.
- NEXT: unbilled vs the CAM recon's year-end
  charges, partner contributions by name from the roster, sign-off per quarter
  on Month-End Close, then all entities. Checked against the 2025 package.

# T-12 — trailing twelve months of actuals

`/financials/t12`, reached from the Report Center (Financial), NOT the
sidebar. The twelve months ending at a posted month (default: the latest the
property's GL reaches; any of the 24 before it can be picked) — **actuals
only, nothing from the budget**.

- **It is the Reprojections engine on stitched months** (`lib/financials/t12/`):
  a GL is stored a calendar year at a time, so `stitchMonthly` lays the two
  years' nets end to end (Sep–Dec of 2025, Jan–Aug of 2026) and `reproject`
  runs on them with `actualThroughMonth: 12` and no budget lines. The ladder,
  rollups and sub-lines are therefore the statement's own; do not build a
  second engine.
- **The grid is the Reprojections page's**, extracted to
  `app/financials/reprojections/ReprojTable.tsx` (with `HeaderSelect` /
  `SegToggle`) and given `labels` ("Sep 25"…), `totalLabel` ("T-12") and
  `plain` (no green actual shading — every month is an actual). Both pages
  render it; keep them on one component.
- **REPROJECTIONS DRILL TO THE GL IN PLACE** (owner: "view the detail without
  having to redirect to operating statements"): a POSTED month's cell opens
  that month's GL transactions and the year column opens the year to date —
  the operating statements' own `LineDetailModal`, via `ReprojTable`'s
  `onDrill` (budget months have nothing to open). The T-12 passes no
  `onDrill`: its columns span two years.
- **A PROJECTED REPROJECTION MONTH CAN BE TYPED OVER** (owner: 2010 carried
  ~$100K of LIK Management Clearing Sep–Dec from the budget that "i need to
  override … to back it out"). Drew / Alison / admin (`isBudgetAuthor`, checked
  by `POST /api/financials/reprojections/overrides`) click a projected month
  (light blue, `EditCell` in `ReprojTable`) and type; blank hands it back to
  the budget, ↺ on the line clears all its typed months. Stored per statement
  key + year (`overrideStore.ts`, `reprojection-overrides`, the budget draft's
  `applyEdit` shape) and applied in `reproject` (`overrides`) to months AFTER
  the actuals only — a posted month is the GL's. The line's accounts are
  scaled to the typed month so its sub-lines still add up. Because
  `loadReprojection` reads it, the downloads AND the budget draft's
  "26 Reproj" column (and the +3% growth off it) carry the override too.
  Typed cells are bold blue with a hover naming the budget figure replaced and
  who typed it. Pinned by `compute.test.ts`.
- **A month no GL covers reads $0, and the page SAYS which** (`missingMonths`)
  in an amber banner — a short T-12 must never pass for a full one.
- **Excel** is the Reprojections sheet writer with `meta.t12`
  (`buildT12Xlsx`): the trailing month headings, a live `=SUM` T-12 column,
  no Ann Bud / Var. Pinned by `t12/export.test.ts` reading the file back.

# Conference room reservations — staff MODIFY & BOOK

**A request can be moved and confirmed in one step** (owner, 11/2026: "let
her select a time … on the calendar to send back to tenant and actually
override their booking"). **Modify & Book** in a reservation's modal
(`app/reservations/ModifyBooking.tsx`) picks the room, the day (`Calendar`,
weekdays) and the time (15-minute steps, 8–6, the tenant form's own rules);
the day's timeline shows what else that room holds (approved grey, pending
dashed — click an open spot to move there) and a clash with an APPROVED
booking blocks the button. Saving (`PATCH /api/reservations/[id]
{ reschedule }`) REPLACES the room / date / time, approves it, keeps the
tenant's first request on `original` (set once), notes the change, and emails
the tenant `reservationModifiedEmail` — the new time, "You asked for", and
staff's optional note. The server re-runs `slotError` / `slotConflicts`
(`lib/reservations/reschedule.ts`, pinned by `reschedule.test.ts`). The old
"suggest alternates" email is still there ("Email alternates instead").

# Staff emails to tenants — ONE signature

**A staff message (service request reply, reservation approve / modify /
custom) is signed by the letter's own block — name + Korman Commercial
Properties — so the body ends at "Thanks,"** (owner: "delete this repetitive
row … on outgoing emails"). The default drafts no longer type the name and
"Korman Commercial Operations" / "KCP Property Management" under it, and
`withoutTypedSignature` (`lib/maintenance/confirmationEmail.ts`, inside
`staffMessageEmail`) strips a trailing typed name or company line at render,
so an older draft cannot print it twice. Pinned by `typedSignature.test.ts`.

# Tenant Communications — Greg's Interplex tenant emails (/communications)

**The portal does NOT send them — it builds an OUTLOOK DRAFT** (owner,
11/2026: "dont let greg send the emails from the portal but make it a draft
email in his outlook to add his custom distribution lists to send from
there"). "Draft in Outlook" downloads an `.eml` carrying `X-Unsent: 1`
(`draftEml` in `lib/communications/draftEml.ts`, built in the browser from the
SAME `renderTenantEmail` HTML the preview shows): Outlook opens it as a NEW
email with the subject and graphic, an empty To and no From, so it goes from
his own mailbox to his distribution lists. Afterwards he clicks "I sent it —
mark sent" (`POST /api/communications { action: "sent" }`), recorded as
`viaOutlook` so the seasonal dashboard prompt clears and the history keeps it.
The API refuses any other action — there is no send or test path any more. **A download lands silently and a web page cannot launch Outlook** (Greg: "nothing happened"), so after the click the modal SAYS where the file went, and **Copy Email** puts the same HTML on the clipboard to paste into a New Email — the path that works in the new Outlook for Windows and Outlook on the web, which do not open an `.eml` as a draft.
**OPEN IN OUTLOOK IS THE PRIMARY WAY** (Greg, 12/2026: the winter notice "didnt open a draft"): it copies the email (HTML, hosted graphic) to the clipboard, then opens Outlook on the web's new-message window (`outlook.office.com/mail/deeplink/compose?subject=`) in his own mailbox with the subject filled — he pastes the body with Ctrl+V. Clipboard first, then the tab (a page that has lost focus cannot write the clipboard). Download .eml and Copy Email stay as the other ways. Pinned by `draftEml.test.ts`. Tenant Emails sits in the sidebar's Service
group.

# Bank Transfers — a confirmation PDF fills the transfer in

**Import Confirmation** on `/bank-transfers` (owner, 12/2026: "could i just
import the transfer confirmation and you can populate the info
automatically?"; `lib/bankTransfers/confirmation.ts`, pure, pinned by its
test). The bank's confirmation PDF (dropped on the page, picked from the
header, or chosen in a new transfer's Confirmation PDF field) opens a NEW
transfer with it attached and its fields filled: date, the From / To accounts
— found by LAST FOUR in the bank-rec registry (`accountByLast4`), so the label
is the dropdown's own — the amount and the "Note to self" as the description.
Read in the browser: the PDF's text, else OCR (an "Adobe PDF" print has
unreadable fonts — `lib/ocr/pdfOcr.ts`). Only the confirmation block is read,
never the "Transfer Activity" table under it; the headline's amount must agree
with the Amount row; an account not on the registry, a missing field or a
same-day / same-amount / same-accounts transfer already logged is said in a
banner. Nothing saves until Save. The New Transfer window (760px) OPENS on a "Start with the bank's confirmation" prompt with Import Confirmation, until a PDF is chosen (owner: "prompt user to just import the confirmation first").

**ADVANCES MUST COME BACK** (owner, 12/2026: "if you see the word Advance or
ADV … prompt a reminder to me in like a week … no advances get forgotten";
"start going forward today and not look in the past"; `lib/bankTransfers/
advances.ts`, pure, pinned by its test). A transfer whose description says
advance / adv, dated from `ADVANCE_FROM` (11/19/26, so the 11/19 $40K payroll advance is
caught — earlier ones are never chased), is OPEN until any later transfer goes back the other way between the
same two accounts (oldest first, in part if need be — the repayment needs no
label), or it is **Mark repaid** on the page (`advanceSettled`, kept on every
save). Due a week after it went out: the page's banner lists every open one,
Drew's Work Queue carries it (red once overdue) and his sidebar badge counts
an overdue one (`useActionItems`), and `/api/cron/advances` (13:20 UTC,
weekdays) emails Drew (`ADVANCE_REMIND_TO`) every week it stays out
(`advanceReminder.ts`, `bank-transfer-advance-reminders`). `GET
/api/bank-transfers` returns `advances`. **Every transfer records WHO LOGGED IT**
(`createdBy`, owner: "log the user who makes the advance … DREW vs HARRY"):
set once on the server from the session, kept on every edit, shown in the
transfer's modal, on each open advance (banner, Work Queue) and in the
reminder email's By column. Transfers logged before 12/2/26 carry none. **THE BANNER LEADS WITH THE NET OUTSTANDING BY ENTITY** (owner, 12/2026:
"net amount due to due from 2010 and 2000 for the advances";
`netAdvancesByEntity` / `entityOfLabel` in `advances.ts`, pinned by its test):
each open advance's accounts read as their ENTITY (the two clearing accounts,
x1622 and x6055, are 2000's — the bank-rec registry files them under 2010),
netted per pair — "2010 LIK Management owes 2000 LIK Clearing $30,000", with
what went out each way under it. An advance between two accounts of one
entity is not a balance between entities. **PAYROLL FUNDING FROM 2010 IS AN ADVANCE** (owner, 12/2026;
`isAdvanceTransfer`): "Payroll funding" out of a 2010 account counts as an
advance without the word, and is repaid like any other. **A DESCRIPTION SAYING "RETURN" IS A REPAYMENT** (owner, 12/2026: "in
the description i say ADV or advance or return"; `isReturnText` — return /
repay / reimburse): it is never itself an advance (so "ADV return" is not a
new one), and it repays across the two ENTITIES' accounts, not just the same
two accounts — 2010's Liberty account returning what went out of its Chase.
An undescribed transfer back still repays only between the same accounts.

# Check Requests — /check-requests (the "Request for Check" form)

Owner, 12/2026: "can we add check requests as a feature? … improve it to fit
the style of our other deliverables"; "our vendor info and # comes from skyline
and we have like thousands … for now maybe just let user hard code the info …
ideally … type a vendor name and the list can populate to autofill". Sidebar
Invoicing → Check Requests; Drew, Marie, Harry, Greg, admin (`CHECK_REQUESTS_PAGE`,
its API gated to it). A request: the entity paying, the vendor (# / name /
address), due date, coding lines (invoice # or reference, entity, account,
sub, amount), purpose, prepared by (the session). No PO # field (owner) — a
past request's PO # is kept and still prints. **Each request names its CASH ACCOUNT** (owner, 12/2026): a Cash account dropdown beside Entity paying, Cash Acc # 1 (default) – 4 (`cashAccount`, `cashAccountOf`), printed small under SKY CHECK REQUEST on the PDF ("Cash Acc # 1"); an imported past request has none and prints none. Numbered
like the other invoices — `CR` + entity + MMYY + a two-digit sequence,
`CR7010122601` (`nextRequestNumber`; it IS each coding line's INVOICE # —
locked, previewed on a new request, never typed; a line has NO description
of its own — the Purpose says what it is for (owner: "seems like the same
thing"); text saved on a line before (`invoice`) still prints; owner: "follows the other invoice number
formulas"); older ones keep the hyphenated `CR7010-1226-01` they were issued
under. **A NUMBER IS NEVER ISSUED TWICE, AND IT CAN BE TYPED OVER** (owner, 12/2026: Randy voided a request, deleted it, and the resubmit got the same number back — "it shouldnt duplicate the same check number … allow him to override or just put an A at the end"). The sequence runs on the requests on file, and a number already used — DELETED (`retireNumber`, `check-request-numbers/retired`) or sent to Avid (the send log's check-request periods), `usedRequestNumbers` in `store.ts` — comes back with A, B … on the end (owner: "instead of changing the number put an A … so we know its like a redo"): a voided CR7010122601 resubmitted is CR7010122601A. The form's **Request #** field (beside Entity paying) shows that number and can be typed over (`cleanRequestNumber`: letters, digits, hyphens, ≤ 20); a number already used is refused (409) and offered with A, B … on the end (`freeVariant`, "Already used — use CR7010122601A"). Pinned by `types.test.ts`. **SAVING SENDS IT STRAIGHT TO AVIDXCHANGE — approval happens IN Avid**
(owner, 12/2026, after an in-portal Drew / Greg approval step was built and
dropped: "remove the approval process and just send them right to avid to
follow that workflow of approvals in avid"; `lib/checkRequests/send.ts`).
"Send $x to AvidXchange" (an inline confirm) saves and delivers the PDF through
`deliverInvoicesToAvid` (source `check-request`, period = the request #, one
PDF, one email, `Vendor:` the Skyline vendor #) — it shows in the AP Outbox
and Invoice History. `status`: pending → sent; one that did not reach Avid
reads "Not sent" and the same button sends it again. A sent request is LOCKED
(409 on edit, no delete) — it is the record; corrections are made in Avid.
**The PDF carries a SKYCHECK
band across its top** ("Paid by check or already paid", owner), SUBMITTED BY
(the signed-in user, `preparedBy`) and date, "Approved in AvidXchange"; titled SKY CHECK REQUEST (owner); the request's text is labelled **Description** (stored as `purpose`; owner: "PURPOSE is random"), and the list's columns SORT by clicking the header (the shared `SortTh`, `app/components/SortTh.tsx` — Receivables uses it too), and the Avid email reads "Sky Check Request — <vendor>". **The list keeps every request** (owner: "store all
the historical requests and let users search and filter"): text search
(vendor, #, invoice, account, purpose, PO, submitter) plus property, submitted
by (owner), status,
date range and amount range, with the count and total of what
shows. Saved, it is a PDF in the
invoice look (`lib/checkRequests/pdf.ts` — the condo invoice's teal bands,
PAY TO with the vendor #, purpose, coding table, sign-off lines, TOTAL box),
`GET /api/check-requests?id=&pdf=1`. **Vendors are typed or FOUND**: the
form's vendor search (`searchVendors` — vendor #, then name, then a word of
the name) reads Skyline's vendor list, imported on the page (**Import Vendor
List** — Excel / CSV, read by its HEADINGS, a vendor # and a name column,
address / city / state / zip joined; `vendorsFromRows`) and kept as ONE
document replaced whole by each import (`check-request-vendors/skyline`),
plus every vendor typed on a saved request (`check-request-vendors-typed`,
by vendor #) — a typed vendor fills a missing address but never renames a
Skyline one (`mergeVendors`). The search box shows only once there is a vendor to
find (`hasVendors` — the list imported or one typed before). **The import reads Skyline's "AP
Vendor Listing Report" as it exports** (`vendorsFromApListing`: a block per
vendor — key + name, the address down the name column — columns by their
headings). **The list is COMPANY-WIDE**: FNIPLX's and PFUNDS' runs carried the
same 874 vendors, identical — run it for any ONE property, never PALL (PFUNDS'
was three copies, deduped by key). Each vendor keeps its phone, Skyline's
DEFAULT ACCOUNT (fills any uncoded line when picked), Got W-9, one-time class
and whether a Tax ID is on file — **the Tax ID itself is never read or
stored** (only its shape is tested, `TIN_SHAPE`; taxpayer IDs stay out of the
portal, as the 1099 Register says). Shown in words: "W-9 on file · Default
6990-8502". **The entity is the portal's property
dropdown** (`EntitySelect`: grouped Office / Retail / Residential / LIK &
Other, `propertyLabel` options — owner: "does not match our dropdown
formatting … a major issue"), and every coding line's entity is LOCKED to it
(owner: "dont do another dropdown for ENTITY at the bottom") — shown as its
code, saved as the paying entity. **An account left BLANK is allowed** (owner: "if the account code is unknown it can be left blank and then avid will assign it … we should still try our best to populate") — the PDF prints "To be coded"; the vendor's Skyline default account still fills an uncoded line. **The account is ONE
search box** (`AccountPicker`; owner: "type the code or the code name ex
(building maint or 6220-8502)"): the chart is every account any imported GL
names (`mergeAccountNames` — codes are the same at every property, `GET
/api/check-requests/accounts?entity=`), the paying entity's own accounts
first (`searchAccounts`), picked or typed ("62208502" → 6220 / 8502,
`splitAccount`), the name under the code; its list is drawn in a PORTAL at
the input (`position: fixed`), so the coding table's scroller and the modal
never cut it off. Nothing is emailed yet. Pinned by
`lib/checkRequests/types.test.ts`.

**MARIE'S PAST REQUESTS IMPORT AS READ-ONLY RECORDS** (owner, 12/2026:
"prepopulate the check requests page with these should she want to reference
from the past"; `lib/checkRequests/legacy.ts`, `POST /api/check-requests/import`).
**Import Past Requests** takes Marie's Excel files (a multi-file picker, `.xls` / `.xlsx`, or dropped on the page — `data-import`), and the folder icon beside it takes the whole `Data\Accounting\Check Requests`
folder (a folder picker greys files out, which read as "Excel not accepted"); its workbooks go up 25 at a time and EVERY SHEET that
is a "REQUEST FOR CHECK" (a workbook can hold several) is read by its LABELS —
ENTITY #, VENDOR # / NAME / ADDRESS, DUE DATE, the INVOICE# table to PO # /
TOTAL, PURPOSE, PREPARED / APPROVED BY, DATE — into a request with status
`past`: locked, never sent to AvidXchange, its PDF headed "PAST REQUEST" with
Marie's own invoice text and approver, its OWN invoice number (`legacyInvoiceNumber` — the INVOICE # on its lines, as Skyline knows it; `withKnownNumber` applies it to records stored with a CR number, so no re-import is needed; a CR number only where the sheet has none), and
`importedFrom` (folder / file / sheet). Keyed by path + sheet, so a re-import
refreshes, never duplicates. W-9s, vendor masters and blank templates are
skipped and counted. No "past" label anywhere (owner: "what does PAST RECORD have to do with anything?") — the list's Status reads "—", the window shows only View PDF / Download, and its PDF is the same SKY CHECK REQUEST as any other (band and title); it is still locked and never sent. The list has no Status column (an unsent request reads "Not sent" under its number) and Request # is only as wide as its number, with the date under it (the column sorts by date; an imported one with several invoice numbers shows the first + "+n"); PROPERTY / VENDOR reads "4900 · The Office Works" over "BOB · Bob Electric" (each code beside its own name; sorts property then vendor), each column sizing to its text and wrapping rather than truncating, the table filling the width with no sideways scroll; the entity is always the PORTAL'S name for it (`withPortalEntityName`, `lib/checkRequests/entityName.ts`, applied by the API on read — Marie's sheets typed "OFFICE WORKS PARTNERSHIP"), the PDF included; the PDF's SUBMITTED BY reads the person's FULL name (`submitterFullName` — new requests store it, an older first name maps to it); **A request is stamped as the profile being VIEWED** (`actingUser` / `actingAsUser` — Drew or admin switched to Randy submit as "Randy Lee", RL, and Marie is emailed as for Randy; owner, 12/2026), while what is allowed stays the signed-in user's; "By" reads two INITIALS (`submitterInitials`, `lib/checkRequests/initials.ts`; owner: "M. Jaster … MJ and K Henry to KH … for consistency") — a portal request's first name maps to the person (Drew → DW, Marie → MJ); display, filter and sort only, the stored name unchanged. **Vendor names read one way** (`vendorDisplayName`, `lib/checkRequests/vendorName.ts`, pinned by its test; owner: "so much variation … make them all title case"): Title Case for a name keyed in all caps, acronyms kept (LIK, LLC, PECO …), a note in parentheses ("(Castor-5600)") and stray brackets dropped — DISPLAY only; the stored request and its PDF keep the name as keyed. **A click on a LOCKED request (past or sent) opens its PDF** in a new tab — there is no PDF column; an unsent one opens to edit (owner). **EVERY REQUEST IS CHECKED AGAINST EVERY OTHER for a possible duplicate** (`possibleDuplicates`, `lib/checkRequests/duplicates.ts`, pinned by its test; owner: "its hard for me to know if its like right or not"): same vendor and total to the cent AND an invoice number in common or dated within a week — the same check keyed twice a little differently, which the import's exact fingerprint misses. Nothing shows when there are none (owner: "you can remove this"); otherwise an amber "n possible duplicates" with Show them (filters to the pairs, grouped) and an amber "Possible duplicate · <why>" under each flagged row's description. **Remove all n duplicates** (the banner's primary button, shown whenever there is something to remove; owner: "just delete the duplicates") opens a confirm listing each group — the one that stays, the ones that go — and `POST /api/check-requests/duplicates` removes only what the server's own `duplicatePlan` agrees on: imported PAST records only (a portal request, pending or sent, is never removed), keeping the portal request in a group, else the past record imported first. Audit-logged; the nightly backup still holds each one. **NO DUPLICATES** (owner: "make
sure no duplicate check requests get logged since that would throw us off"):
a request is identified by what it SAYS — `requestFingerprint` (entity,
vendor, day, total to the cent, purpose, every coding line) — never its path,
so a copy under another name or folder is skipped, and each import first
collapses duplicate past records already stored to the first imported (a
portal request is never removed). The import runs through the SHARED import
modal (`useImport().startImport`, batches of 25 in one `uploadAll`; tiles
Imported / Already here / Duplicates skipped). **The list's filters live in the
page's ONE Display menu** (`DisplayMenu`, the sliders icon every page uses,
with a `badge` of active filters; owner: "its now just looking a little
crowded") — only the
search box stays on the row. Pinned by `legacy.test.ts` (synthetic sheets in
both layouts).

**A REQUEST CARRIES ITS BACKUP** (owner, 12/2026: "allow user to attach
files to check request submissions"): **Attach files** on the form (PDF, JPEG,
PNG, up to 25 MB, several) uploads straight to Blob (`check-requests/`,
`/api/check-requests/blob-upload`, read through `/api/blob` behind the Check
Requests page — `BLOB_FOLDERS`), the request saves them as `attachments`, and
`checkRequestPdf` (`lib/checkRequests/withAttachments.ts`) APPENDS them to the
request's PDF — PDFs page by page, images on their own page, an unreadable one
as a page saying so — so AvidXchange, Marie's copy, the page's PDF and Invoice
History all get ONE PDF with its backup (Avid takes one PDF per email). Randy
may upload (`READ_ONLY_EXTRA_WRITES`). Send waits while a file is uploading.

**The vendor list is re-imported EVERY QUARTER** (owner) — "Vendor List
Import", a quarterly task on Drew's tracker (`q-vendors`, Jan / Apr / Jul /
Oct, due the 15th; `drew-q-vendors`), ticked by the import itself
(`vendorTaskOccurrence` — any import in the quarter completes it).

# Security deposits — check images

- **PARTIAL REFUNDS ARE A DATED TIMELINE AND COME OFF WHAT WE HOLD** (Nancy,
  10/2026: Data Systems Analysts 4070-209, $12,615.45 with $4,405.45 returned
  per the 5th Amendment still read $12,615 on the NI LLC table). Each deposit
  carries `refunds` (date / amount / note, oldest first; the form's "Partial
  Refunds" list with "Add partial refund"); `partialRefund` /
  `partialRefundAmount` are kept in step (true when any, the sum) for older
  readers, and a record saved before the timeline is read as one undated
  refund (`refundsOf`). **What is held is `heldAmount`** — the check less every
  refund, $0 once refunded in full or forfeited — and EVERY reader uses it: the
  page's AMOUNT column ("$7,710.00 / of $12,615.45", refunds on hover) and
  tiles, the unit card, the status report, Drew's dashboard and the Monthly
  Review (which had read a partly refunded deposit as $0 held), and the
  move-out settlement (which had applied the FULL check). Money boxes format
  with commas on blur. Pinned by `deposits.test.ts`.

- **The Office Works' tenants (4900) are their OWN section** (owner: "nancy
  records their tenants security deposits so need to have a section"):
  `office-works` in `DEPOSIT_ACCOUNTS` (M&T x3777, the Office Works
  Partnership account — the only one the bank registry has for 4900),
  between NI LLC and All but NI LLC (`DEPOSIT_ACCOUNT_ORDER`). The section is
  read from the PROPERTY (`depositAccountOf`), never the stored `account`, so
  a 4900 deposit saved before the section existed moves without a re-save —
  the page, the unit card and the status report all read it. A section shows
  only where the viewer's scope reaches it or it holds a deposit.

- **A check image or scan goes STRAIGHT TO BLOB from the browser**
  (`/api/deposits/blob-upload`, `upload` from `@vercel/blob/client`, then
  `POST /api/deposits/[id]/check-image` with `{ url, name, contentType, size }`
  to attach it). A scanned PDF of a check is often over the 4.5 MB a request to
  the app can carry, and the platform rejected it before the route ran, with no
  message (Nancy, SEOM 3640-300, 10/2026). Up to 25 MB, PDF or image. The old
  multipart path still works for small files.
- **A SUITE CAN LIST TWO TENANTS, AND THE PICKER KEEPS THEM APART** (Nancy,
  12/2026: 4900-5027 lists the former tenant beside the new one; picking the
  new one saved the deposit to the former). `UnitSelect` keys each option by
  suite AND tenant (its value was the unit ref alone, so the browser chose the
  first match) and hands back the choice; `DepositForm` keeps `unitTenant` and
  resolves its unit by both. A grouped dropdown's options read at the
  control's size (`select optgroup option` in globals.css — they had inherited
  the group heading's 11px).
- **An existing deposit keeps ITS OWN tenant** (`DepositForm`'s `unit`): a
  departed tenant's suite may be re-leased, and taking the first option on the
  suite handed the deposit the NEW tenant's name on the next save. It matches
  the option for this suite AND this tenant, else falls back to the deposit's
  own record.

# Shadow properties — held, not managed

**`SHADOW_PROPERTIES` (`lib/properties/shadowProperties.ts`) holds land we OWN
but do not MANAGE**, kept OUT of `PROPERTY_DEFS` on purpose (owner: "they dont
need to appear in all our dropdowns … i just need one spot for it in the
property info page"). Everything that lists properties reads `PROPERTY_DEFS`;
only Property Info adds the shadows (its Land group, a dashed "Not managed"
card), and `/properties/<id>` opens `ShadowLandDetail` — the parcel schedule
banded by region, with acreage totals and the Statement of Values equity —
instead of the managed-property detail. First entry: **The Korman Co Land**
(`LAND`, the entity code the SoV and beneficiary map already use), keyed from
The Korman Co's Schedule of Vacant Land: 164.62 acres across Philadelphia,
Middletown (Bucks), Whitemarsh (Montgomery) and New Jersey. Pinned by
`shadowProperties.test.ts` (the region totals tie to the schedule; no shadow id
is in `PROPERTY_DEFS`). A new held-only holding goes here, never in `data.ts`.

# Insurance Schedule of Values — sources of truth

`/insurance`, in the Report Center under **Insurance** (Drew, Alison, admin).
The broker sends a Statement of Values each year for the insurance
applications; the page imports it, matches each location to a property, and
writes the portal's data back into it (`lib/insurance/sov.ts`).

- **The workbook is THE BROKER'S FORM, not our document.** The download is
  their own file with cells written in — layout, formulas (Price per SF, Total,
  the totals row), the Vacant Land tab all untouched, and a formula cell is
  never overwritten. Do NOT theme it. It loads through `newWorkbook()` only for
  `fullCalcOnLoad`, so the formulas recompute over the new areas.
- **Each parcel's ACREAGE shows beside it on the property page** (`PARCEL_ACRES` in `app/tracker/tax-data.ts`, keyed by parcel number): from the public record — Philadelphia OPA `total_area` ÷ 43,560, the Bucks parcel layer's `DEED_AREA`, Montgomery's parcel layer `LAND_ACRES` (pulled 10/5/26). Kor Center A/B/C show the whole shared parcel. Bellmawr's Block 173.01 Lot 1 is 5.6 ac per NJ's parcel composite (`CALC_ACRE`); `data.ts` says 13 acres and the owner thought ~14 — if 0800 holds more lots, add them to `PARCEL_INFO`.
- **Property info is the source; the form is the output.** The descriptive
  columns come from each property's **Building Facts** (`lib/properties/facts.ts`)
  — ONE list, no separate "insurance" group (owner's call). They are SEEDED
  from the broker's 2026 form (`factsSeed.ts`, laid under anything keyed — an
  edit wins, a cleared field stays cleared). **Floor area, units and occupancy
  are NOT facts**: they are the rent roll's, shown in the property's header
  tiles, and the form reads them from the rent roll — never a second keyed
  copy. "Fill property info from this sheet" seeds only EMPTY facts from a
  later year's form.
- **Rows are LOCATIONS, not properties.** Trust #4 (8200) is two rows and
  Butler & Main (9000) three; a property-level figure cannot be split across
  them, so those rows are left as the form has them. Matching is an explicit
  rule list (`LOCATION_RULES`) — a new row matches nothing and is surfaced,
  never guessed. Office Works (4900) shares Building 5's address and is matched
  by name first.
- **The yearly job is: open, download, send — no upload.** The broker's 2026
  form ships with the app (`data/insurance/sov-template.xlsx`, traced into the
  routes by `outputFileTracingIncludes` in `next.config.mjs`); `getSovForm`
  uses the last IMPORTED form if there is one, else that. Import only when the
  broker sends a new or changed form; "Use the built-in form" undoes an
  import. The Task Tracker's August "Insurance Applications" opens `/insurance`.
- **BI values are opt-in** (12 × the rent roll's monthly billings): BI is a
  coverage decision (18 months, percentage rent), so the page offers the figure
  rather than imposing it.

# Balance Sheet — sources of truth

`/financials/balance-sheet`, gated with the other statement pages
(`/api/financials` → `/financials`). It exists because a lender's annual
**Borrower Certification** asks for four things — balance sheet, detailed income
and expense statement, rent roll, and each guarantor's financial statement — and
the portal produced three of them.

- **The Statement of Values is NOT a balance sheet and must never be sent as
  one.** `entityValues.ts` is a market-value net-asset statement: real estate at
  NOI ÷ cap rate, two asset lines, one liability, equity as a single figure,
  hand-keyed and frozen at `STATEMENT_AS_OF`. Nothing forces it to balance and
  it will not tie to the income statement filed beside it. It is the right
  document for "what is my interest worth" and the wrong one for a lender. The
  two are on different bases and are **not expected to agree** — the page says
  so, in `BasisNote`.
- **Every figure is a GL account balance — nothing is keyed.** The GL importer
  has always captured `beginning` (the year's opening), twelve monthly nets and
  `ytdTotal` per account with no P&L filtering; what was missing was any notion
  of what an account IS. Balance = opening + the nets through the as-of month
  (`balanceAt`), so ANY month can be asked for, not just December. Never read
  `summaryForPeriod()` for this — it drops dormant accounts, and a balance-sheet
  account with a real balance and no activity is exactly that.
- **The sheet proves itself; it is never plugged.** A ledger is double-entry, so
  every signed balance sums to zero. Assets are debit-normal (positive as the GL
  signs them); liabilities and capital credit-normal and flipped for
  presentation. **"Net income (loss) for the period" is the P&L accounts' own
  net, not a plug** — including it is precisely what makes assets equal
  liabilities plus capital. `proof.difference` is displayed either way, and on a
  balanced ledger the gap is EXACTLY what the sheet failed to place, which is
  why unclassified accounts are surfaced rather than dropped.
- **Account classification is INFERRED and correctable, in that order**
  (`classify.ts`): an explicit per-property override → the account-number range
  map → a keyword rule on the GL's own account name → unclassified and surfaced.
  **Ranges beat names deliberately**: "Security Deposits" names both the
  restricted-cash asset (`0250-*`) and the liability owed back to the tenant
  (`2130-0000`), so reading the name first puts one of them on the wrong half of
  the sheet. `1940` splits on its SUB-account — `-0000` is accumulated
  amortization, `-8501` the capitalized cost.
- **This chart of accounts is offset from the usual convention**: balance sheet
  is roughly **0110–3799**, revenue and expense **4000 up** (`isProfitAndLoss`).
  The ranges were reconstructed from three artifacts describing the same CoA —
  `cash-analysis/accountCodes.ts`, `data/operating-statements/line-mappings.json`
  and the names the GL parser captures. They are an inference, which is why
  overrides exist (`overrideStore.ts`, per property) and why the proof is shown.
  Do NOT reuse `ACCOUNT_EXCLUDED`'s `"Depn"` tag to hide depreciation: it marks
  those accounts non-cash for CASH-FLOW purposes, and accumulated depreciation
  is essential here.
- **It refuses to be confidently wrong.** A GL with no Beginning Balances yields
  activity, not balances — cash would read as the year's cash flow and the
  mortgage as principal paid, numbers that look plausible and are not balances.
  That case warns and sets `usable: false` rather than rendering. Same for a
  partial-year GL and an as-of month past coverage.
- **The mortgage is cross-checked against the debt schedule.** The GL comes from
  Skyline and `lib/debt/` from the lender's own statements, so agreement is real
  evidence for a figure being certified, and a gap usually means a principal
  payment posted to the wrong month.
- **Excel totals are live formulas** per the export rule — a group total sums
  its own accounts, a section total sums the GROUP totals (summing accounts
  again double-counts), and the workbook carries its own proof row. **Keep
  `wb.calcProperties.fullCalcOnLoad`**: ExcelJS drops a cached `result: 0`, and
  the proof is the one cell meant to read zero, so without it the evidence the
  sheet balances opens blank. Pinned by `exportSmoke.test.ts` against the file's
  XML, because ExcelJS writes `calcPr` but does not parse it back.
- **Say the basis on anything that leaves the building.** Books-basis, real
  estate at cost less accumulated depreciation, unaudited, not reviewed or
  compiled. A market-value statement that looks like audited cost-basis is the
  thing that causes trouble.

# 1099 Register — sources of truth

A worksheet for the accountants, NOT a filing. `/financials/ten99`, gated with
the other statement pages (`financials-statements` → Drew, Alison, admin).

- **It reads CASH accounts, never expense accounts** (`lib/financials/ten99/register.ts`).
  A 1099 reports what was PAID in the calendar year, so an accrued-but-unpaid
  invoice must not appear and a prior-year invoice paid this year must. Money out
  of the cash account is that figure by construction, and reading the one side
  also means a check split across five expense lines counts once. Payments are
  cash rows with a NEGATIVE amount; deposits are ignored. `isCashAccount` lives in
  `lib/financials/cashAccounts.ts` — ONE definition shared with the bank-rec book
  side, so a payment can't reconcile on one page and be invisible on the other.
- **Vendors total per FILING ENTITY (EIN), not per property.** `filingEntityFor`
  maps a GL key → entity via `PROPERTY_DEFS.ein`; fund shells (PJV3 / PNIPLX)
  resolve through their member buildings, which is where the EIN lives. This is
  the whole point of the page: the eight Neshaminy Interplex buildings are one
  filer, so a vendor paid $250 by each of four of them is $1,000 to the filer and
  reportable — invisible if you look building by building. Equally, one vendor
  paid by two different EINs is two sub-threshold vendors, NOT one reportable
  one. Don't "helpfully" sum across entities.
- **Vendor grouping is an EXACT match after case/punctuation folding
  (`foldVendor`) — never fuzzy.** "ABC Landscaping" and "ABC Landscaping LLC"
  stay two rows. They may well be one vendor, but merging is a guess, and a guess
  here silently moves money onto the wrong person's form. Two rows the accountant
  can combine beats one row nobody can take apart. (Same reasoning as the K-1
  matcher that was removed.)
- **Payments with no vendor name are counted and surfaced, never dropped** — they
  land in the entity's `unnamed` bucket and a banner says so, because a silently
  discarded payment is how a vendor goes missing from the register.
- **Exclusions are global and permanent, not per-year** (`exclusionStore.ts`,
  keyed by the folded name): a utility is a corporation in every year and for
  every building that pays it, so the expensive first pass is meant to carry
  forward. Marking records a REASON, it does not make a determination — the
  corporation exemption is the accountant's call and the page says so. An
  excluded vendor still counts in `scannedTotal`; the exclusion is about
  reportability, not about pretending the payment didn't happen.
- **`scannedTotal` is the sanity check.** If it reads $0 the GL is missing or was
  imported as monthly totals only (no transaction detail) — the page says which
  rather than showing a confident empty list.
- **The export is two sheets** (`export.ts`): the register by entity, and every
  payment behind it so a figure traces to a check. Per the Excel rule, subtotals
  are `=SUM()` over their own vendor rows and the grand total sums the SUBTOTALS
  (not the rows again, which would double-count). Payment Detail's total must
  equal the register's grand total — if it ever doesn't, a payment is being
  counted in one place and not the other.
- **Deliberately out of scope: TINs, W-9s, addresses, box classification, and
  e-filing.** No taxpayer IDs are stored anywhere in this feature. If that
  changes it is a security decision on the order of the K-1s (encrypted at rest,
  its own access key), not an incremental feature.

# The portal assistant — breakdowns by property type

**`portfolio_breakdown`** (`lib/assistant/breakdown.ts`, a tool on
`/api/search/agent`; owner: "give me the breakdown in % of revenue by property
type … it could not"). The assistant could rank properties and roll up a BOOK,
but nothing grouped by property TYPE, so a share / mix question had no tool.
It groups a year's revenue, op ex, NOI or cash flow by `property_type`
(Office / Retail / Residential / Land — `propertyTypeOf`: PROPERTY_DEFS' type,
fund shells and The Office Works read Office), `book` or `property`, and returns
each group's total and `sharePct` computed in code. **LIK Management (2000 /
2010) is left out by default** — its revenue is the fees the properties pay it,
so counting it beside them doubles those dollars. `rank_properties` rows carry
`type` too. Pinned by `breakdown.test.ts`.

**`rent_roll_breakdown`** (`lib/assistant/rentRollBreakdown.ts`; owner: "also
make it handle occupancy and rent per SF by type"): the CURRENT rent roll
grouped the same three ways — SF, occupancy %, units, annual base and gross
rent and **rent per SF = annual rent ÷ the SF of PAYING tenants** (amenity
space counts as occupied, carries no rent), plus each group's share of the
portfolio's SF and rent. Occupancy for everyone; the rent columns only where
the user may see financials. `get_occupancy` also takes a property type.
**`calculate`** (`lib/assistant/calculate.ts`; owner: "make it smarter"): sum /
average / difference / ratio / percent / percent change / share on numbers the
model copies from tool results — the prompt forbids it doing math itself, so
questions needing two tools combined ("NOI per SF by type") had no way to
finish. The system prompt now carries a "HOW TO THINK" map (books → statement
tools, space and rent → rent-roll tools, combine with `calculate`, never refuse
what a combination can answer). Pinned by `rentRollBreakdown.test.ts`.

**`get_open_ar`** (`lib/assistant/openAr.ts`): tenant open A/R from the newest
imported laser statement — total open, past due, over 90, tenants past due, by
property / type / book with each group's share of past due, and the top tenants —
through the SAME `summarize` the Monthly Statements page uses. Offered only to
users who can open `/tenant-statements` (`canSeeAr`), checked again in the tool.
**`portfolio_breakdown` takes `compare_year`**: the prior year over the SAME
months each property has posted this year (`computeYearFinancials`' forcePeriod),
with priorValue / change / changePct per group. **Every answer can carry 2–3
`followups`** (`validateFollowups` — short, distinct, never the question just
asked; none on a clarify or a letter), shown as "Ask next" chips
(`FollowupChips` in `AiKit.tsx`) under the LATEST answer only. Pinned by
`openAr.test.ts`.

# PA nonresident withholding on distributions — the property page

**Elbridge (7200) and Revere (7300) carry a PA NR WITHHOLDING calculator on
their property page** (`PaWithholdingCard`, under Ownership; owner: "so we
know how much to withhold when making distributions"). The owner's "2026
Distribution PA NR WH" workbooks rebuilt: type the TOTAL DISTRIBUTION; each
partner's gross = roster % × it, withholding = the prior year's PA NR payment
+ this year's estimate the partnership paid on their behalf, net = gross −
withholding (`computeWithholding` in `lib/investors/paNrWithholding.ts`, pure —
the card, the API and the Excel all call it). Ownership % is the ROSTER's
(`ownership.ts`), never re-keyed. Payments are typed in the light-blue cells
and stored per property per distribution year (`pa-nr-withholding`,
`<code>-<year>`); a year never saved starts from `WITHHOLDING_SEEDS` (2026 =
the workbooks), any later year with the distribution and $0 payments. Gated on
the server to `canEditOwnership` (`/api/properties/[id]/pa-withholding` — the
`/api/properties` prefix is open to everyone signed in). Excel: shared theme,
the distribution an input cell, every gross / withholding / net and total a
live formula. **Revere's seed leaves out Brendan K. Isard** (redeemed 10/2026):
his $285 + $285.86 are not recovered, and the gross uses the post-redemption
%s, not the workbook's. A new partnership = one entry in `WITHHOLDING_SEEDS`.
Pinned by `paNrWithholding.test.ts` (Elbridge ties to the workbook to the cent).

# Investor K-1 delivery — sources of truth

Schedule K-1s carry taxpayer IDs, income allocations and capital accounts. This
is the most sensitive data in the app; the rules below are safety rules, not
preferences.

- **The two ownership maps are at DIFFERENT LEVELS OF THE CHAIN. Never derive
  one from the other.** `PROPERTY_OWNERSHIP` (`ownership.ts`) is the **legal
  partner** list — who receives a K-1. `BENEFICIARY_STAKES`
  (`beneficiaries.ts`) is a **look-through** map: it resolves each partnership
  down to the ultimate human/trust beneficiaries, which is what a Statement of
  Values needs and what a K-1 is NOT. Corporate partners are dissolved on the
  way through and appear nowhere in it — 2300's legal partners are Hyman Korman
  Co. (47.5%) and The Korman Co (52.5%), and neither name occurs in its 30
  beneficiary rows; same for GRAYS FERRY SC ASSOC. INC at 4500. Both maps sum to
  100% of the same property, which is exactly why one looks like a substitute
  for the other. **It is not.** This was tried: 0800's 38 beneficiary rows were
  rolled into a 32-owner "partner" roster that totalled a convincing 100.0000%
  and was wrong — Hyman Korman Co. holds a real 0800 interest and gets a real
  K-1, and it was absent, because the map had already fragmented it out to the
  end investors. It shipped and was reverted. A missing property's K-1 roster
  can only come from the partnership's own K-1 set or partnership agreement,
  hand-keyed like every other entry.
- **A property's ownership table SECTIONS when a partner is itself a
  partnership** (`app/investors/ownerSections.ts`, pinned by its own test).
  The entity heads a band carrying its share of the property — and its own K-1
  cell, because 0800 issues one to Hyman Korman Co. as much as to the fourteen
  trusts — with its investors alphabetically beneath it; then the partners who
  hold the property directly follow under an "Other investors" band carrying
  their combined share. That is how the K-1 schedule prints, and a corporate
  partner read in alphabetical order between two individuals loses the fact
  that twenty-four people sit behind it. Where every partner is a person, the
  table stays one flat list — nothing else changed.
  **Two layout traps, both hit while building this:** the detail `<td>` needs
  `maxWidth: 0` or a wide inner table stretches the roster above it off the
  card instead of scrolling in its own wrapper; and the sections render is the
  `<tbody>`'s contents, not a `<tbody>` — nesting a second one makes the
  browser hoist the rows out and the whole column model collapses (the select
  column went to 779px).
- **Ownership is TIERED, and the roster models both tiers.** A partner can
  itself be a partnership: `PropertyOwner.subOwners` carries that entity's own
  partners, and **their `ownerPct` is a share of THAT OWNER, not of the
  property** — an investor's effective interest is `sub.ownerPct ×
  owner.ownerPct`. 0800 is the worked example: Hyman Korman Co. holds 80% and
  has 24 partners of its own; fourteen trusts hold the other 20% directly. On
  By Property the entity is the row, with a "N investors in <entity>" control
  that opens the tier beneath it — each sub-row showing its effective % of the
  property and the resulting $ (the net individual value), plus its share of
  the entity as context. **Sub-owners are NOT K-1 upload targets**: their K-1
  is issued by the entity above, not by the property, and the row says so. Only
  the property's own partners (HKC + the 14) can take an upload — 15 rows, not
  38.
- **`PROPERTY_OWNERSHIP` does not cover the whole portfolio, which is why a
  property can be missing from Investor Info.** A property in the beneficiary
  map but not the partner roster renders on Statement of Values and is invisible
  to By Property / By Investor, so it can take no K-1 uploads. Still
  partner-roster-less: 0900, 1500, 2040, 2080, 3600, 4000, 4900, 5610, 9200,
  CWD, LAND, WHIT. **Key each from the property's own K-1 schedule** — the
  two-column "partner / beneficiary / % / $" sheet Drew has per property. Its
  entity subtotals (e.g. "TOTAL HYMAN KORMAN COMPANY: 100.000%") are the tier
  boundary: rows under a heading are that entity's `subOwners`, and rows under
  "OTHER INVESTORS" are direct partners of the property.
- **When an interest is ASSIGNED to a new entity, change the NAME, never the
  ID.** An id is a K-1 upload target and a Filing Tracker key, so renaming it
  orphans every document already filed against it — the member changed, the
  interest did not. Worked example: the Berton E. Korman 2012 Family Trust
  assigned its 23.13% of The Korman Co to **BEK 2012 LLC** (EIN 42-2968946,
  410 Lancaster Ave Suite 5A, Haverford PA 19041); `-bk2012` kept its id, took
  the new name, and records the predecessor in `detailedName` so the row's
  history reads off the page. The percentage does NOT move to the assignment's
  rounded "23.13%" — the schedule's 23.1333% is the real figure and the tier
  has to keep totalling 100%. One edit to `kormanCoInvestors` propagates to all
  seven rosters that compose it, which is the point of defining it once.
- **A REDEEMED partner is REMOVED and the rest take the schedule's "after closing" interests** — 7300 Revere, 10/2026: Brendan K. Isard's 3.130% was redeemed; the other eight move to Schedule 1's figures (Sohn 38.6911%, Langsfeld / Honickman 19.3455%, Amy / Michael / Alexander 3.2311%, Carol / Lawrence 6.4623% — 100.0000%) in BOTH maps (`ownership.ts` and `beneficiaries.ts`, which for Revere name the same people). Removing his row (`k1-7300-bkisard`) leaves any K-1 already filed against it in storage, reachable through its link until revoked — the right outcome for his final-year K-1.
- **A directly held property issues SCHEDULE Es, not K-1s** (`taxForm:
  "schedule-e"` on its `PROPERTY_OWNERSHIP` entry → `lib/investors/taxForm.ts`).
  0900 Lincoln BLS (land, no EIN, five co-owners keyed from the preparer's
  schedule — the same five as 0300) is the first. It rides the SAME upload, link,
  PIN and send; `taxFormFor` / `taxFormNoun` name it "Schedule E" in the portal
  and both emails, and a link holding both kinds says "tax documents". The
  preparer's attachment is ONE PDF — a summary page with every owner's figures,
  then a page per owner — so it is split and each owner gets only their page;
  the summary is never sent.
- **The owner roster is `lib/properties/ownership.ts`** (`PROPERTY_OWNERSHIP`).
  Nothing about who holds an interest is re-keyed for K-1s. `hasK1Distribution`
  marks the partnerships that actually distribute; 7010 Parkwood was added to
  that set (21 owners).
- **ONE table, not two.** The K-1 columns live in the property card's existing
  ownership table (`app/investors/page.tsx`), which already carries owner,
  vendor code, held-as and share — a separate "Schedule K-1s" roster underneath
  repeated all of it and made the card enormous. `K1Panel.tsx` now exports the
  pieces that render inside that table (`K1Header` band, `K1SelectCell`,
  `K1Cell`, `K1PortalCell`, `K1ShareResults`); don't reintroduce a second table.
  K-1 state is held by `useK1Registry` (`useK1.ts`) ONE level up, because the
  table is built inside a `.map` where a hook can't be called; it loads lazily
  per open card. **By Investor works the same way** — `investorSlice` /
  `K1InvestorCells` add the same two columns to that table (uploads happen on
  the property since a batch arrives per partnership, but a re-send belongs
  there, because "Carol called, she can't find hers" starts from her name). On a person holding several stakes the roll-up row shows
  "N separate K-1s" and carries no cell — the interest rows below do, because
  those are separate documents.
- **A K-1 is uploaded ONTO an owner — nothing reads the filename.** The roster
  IS the workflow: one row per owner on the property card, drop that owner's PDF
  on their row (`POST /api/investor-k1` takes an `ownerId`). Choosing the row is
  the assignment, so there is no matching step and no confirm step. **Do NOT
  reintroduce filename matching.** An earlier version scored vendor code → trust
  name → plain name and it could not resolve the case that actually matters: **6
  of Parkwood's 21 owners share a name with another owner** (Alison Korman
  Feldman holds both a GST trust interest and a personal one), so the file most
  in need of routing was exactly the one it refused. Picking the row is faster
  than confirming a guess and cannot be wrong in a way nobody notices.
- **ONE LINK PER INVESTOR — across every partnership, not per property.** An
  investor in four partnerships holds ONE link and ONE PIN; the portal lists
  every K-1 they have, each row led by its PROPERTY (without it, four K-1s read
  identically). `personGroup` therefore matches by name across ALL of
  `PROPERTY_OWNERSHIP`, the same identity the By Investor view has always used.
  **The link is DURABLE**: a send reuses the person's existing live link and
  widens its `ownerIds`, so releasing a second partnership never invalidates the
  link (or PIN) they already have. Only Revoke kills a link. **A SEND RELEASES
  THE WHOLE PERSON** — every K-1 they hold for that year, across every
  partnership, not just the one it was sent from. It was scoped to a single
  partnership so a finished 7010 K-1 could not also expose an unfinalised 9510
  draft, and that broke the promise in the place it is felt: an investor in
  fifteen partnerships opened their link and saw the one K-1 sent last, with
  the other fourteen uploaded, covered by the link, and invisible — nothing
  telling them or us that the rest existed. The draft risk is upstream instead:
  don't upload a draft onto an owner's row (the row IS the assignment, and a
  second upload for the same year is refused). The scope a send publishes is still
  computed by `releases` on the draft endpoint, but the confirm NO LONGER lists
  those partnerships — for an investor holding eleven interests it ran to eleven
  names and pushed the message itself off the screen. Do not reinstate the list;
  the send is still bounded by that scope and `releases` still reports it. Later uploads still appear on the same link with no
  re-send, once sent.
- **A link's coverage is resolved through the PERSON at read time**
  (`lib/investors/linkCoverage.ts`, `coveredOwnerIds`), never from the
  `ownerIds` snapshot alone. `ownerIds` is written once at mint from
  `personGroup`, so a link minted before an interest existed does not list it:
  when 0800 was keyed in, every link already issued silently stopped covering
  its holders' new 0800 rows — the roster read "no link" for people who hold
  one, and the portal would have omitted a K-1 they should see. It applies the
  SAME rule as `personGroup` (normalised name across the roster), just later,
  so it widens only to interests the mint would have included had they existed
  and never groups people the mint would have kept apart. Used by the roster,
  the portal, the file route and the share route's existing-link lookup — they
  must agree, or a link shows in one place and not another. **Widening coverage
  does not widen what is readable**: a document is visible only once PUBLISHED,
  and publishing is per owner per year as part of a deliberate send.
- **`InvestorLink.propertyCode` is PROVENANCE — where the link happened to be
  minted — and nothing user-facing may be derived from it.** The link belongs
  to the investor: the portal lists every published K-1 across every
  partnership they hold, the roster indexes a link under every covered owner
  id, and `shareOne` widens an existing link to cover interests added since. So
  the portal's header describes its DOCUMENTS, never `link.propertyCode` —
  which it used to, and which labelled a lone K-1 with the wrong partnership
  whenever an investor's only document came from somewhere other than where
  their link was first created.
- **The group is always derived server-side** in `personGroup()`, never from a
  client-supplied set, or a caller could mint a link onto a co-owner's K-1. Each
  document is labelled with its `heldAs` too, since a trust interest and a
  personal one in the same partnership are separate K-1s. A batch collapses to
  one entry per person (two ticked interests would otherwise mint a link then
  immediately revoke it), and `linkOwnerIds()` covers links minted before
  `ownerIds` existed. Index links under every covered id — keying on `ownerId`
  alone made the person row read "NO LINK" for a link it owned.
- **The share control is the SAME card everywhere** — `ShareLinkCard`
  (`app/components/ShareLinkCard.tsx`), extracted from the tenant statement
  share flow so a link is minted, copied, emailed and revoked identically on
  both. It sits on the property card's Portal column AND on the By Investor
  card header (`K1InvestorShare`), because one link per investor means the
  person's own row is the natural place to reach for it. The email address
  lives INSIDE the card under "Sends to" (`recipientSlot`) rather than as a
  table column — it is only relevant where you send from. There is no "NO LINK"
  pill: the button already reads `Share` when there is no link and `Link` when
  there is.
- **`/investor/preview` renders a page with no side effects** — `?owner=<id>`
  shows what a REAL investor would see (staff-only, `canManageK1`), minting
  nothing, publishing nothing and recording no view, so you can check a link
  before anyone gets one. Bare `/investor/preview` shows a fictional investor
  with a generated PDF (`lib/investors/k1Preview.ts`).
- **An investor's contact details live in ONE place: the contact card on their
  own row in By Investor** (`app/investors/InvestorContactCard.tsx`, stored in
  `ownerContactsStore`). Email, additional recipients, phone, mailing address,
  notes. Statement of Values renders the SAME component, so there is one editor
  and one store — do not add a second contact form. They had grown into three
  (an address on the SoV tab, a K-1 email inside the share popover, a trustee
  directory nobody thought of as contact info) and there was no phone field at
  all.
- **EVERY address carries a NAME, the primary included** (`recipientNames` on
  `resolveOwnerEmail`, keyed by lowercased address; `lib/investors/mailAddress.ts`).
  The primary was assumed to be the investor's and went out with no addressee
  at all — but plenty of investors have only their accountant's or their
  trustee's address on file, and that person is who the mail should greet. It
  defaults to whoever the address resolved THROUGH (the trustee, when it came
  from the trustee directory), falling back to the investor, and `emailName` on
  the contact record sets it outright. ONE map over every address, so no
  consumer has to know which one was the primary.
  The send confirm is the one place a bare `cborgmann@gmmsfoundation.com` is
  read before mailing somebody a tax document, and the outgoing mail addresses
  them by name — a K-1 link arriving with no addressee reads like something
  that leaked. The ADDRESS stays the source of truth for who receives; a name
  is a label over it, and the extras' names are pruned to the live addresses so
  a removed recipient's name can't reattach to a later one. `formatAddress` always quotes and escapes
  it, and strips CR/LF — a name is user input reaching a mail header.
- **`alsoEmail` is a list of ADDITIONAL RECIPIENTS — an accountant, a manager,
  a trustee — and every one of them receives the investor's K-1 link.** That is
  the point (investors ask for it), and it means adding an address here lets
  that person open this investor's K-1. So it is edited one row at a time
  rather than as a comma-separated field, `sentTo` records the full list, and
  the results panel names everyone who was mailed. The per-owner-id override
  deliberately does NOT carry extra recipients: it exists to redirect one
  interest's mail, not to widen who can see it.
- **The contact map and the ownership roster use DIFFERENT NAMING SYSTEMS**, and
  `ownerContact()` bridges them. `ownerContacts.ts` is keyed by the
  Statement-of-Values beneficiary name ("CAROLYN JACOBS"); the roster — and so
  Investor Info — uses the fuller legal name ("Carolyn Korman Jacobs"). Without
  the bridge the hub offered "+ Add contact info" for people whose details were
  already on file. The reduction (first + last word, single letters dropped) is
  indexed once and a short key reached by TWO contacts is dropped rather than
  resolved to either. `ownerContactExact()` is the un-reduced lookup, used
  where the answer must be REPORTED: `resolveOwnerEmail` labels an exact hit
  "Owner contacts" and a reduced one "Matched on name — check it".
- **Emails come from `resolveOwnerEmail`**, which reads the beneficiary contacts
  AND the trustee directory and takes a per-OWNER-ID override on top
  (`ownerEmailStore`). Keyed by owner id, the override needs no name matching at
  all. The relaxed name match counts ONLY where it resolves to exactly one
  address across both sources, and a relaxed hit is surfaced as "Matched on
  name — check it": a wrong address here mails one investor's K-1 link to
  another investor. Never make this fuzzier. On the roster, **By Property shows
  EMAIL** (nothing is physically mailed from there) and **By Investor shows
  ADDRESS**.
- **Where two rows share a name, "Held as" is the disambiguator** — it renders
  "Held personally" rather than a dash on those rows, plus a SHARED NAME pill
  whose hover shows the trust name and vendor code. Keep that; a dash there
  makes two rows look identical.
- **One K-1 per owner per year, enforced on upload.** A second upload onto the
  same owner is refused (409) rather than silently replacing — delete the
  existing one first, so a document is never swapped out from under a link
  that's already shared.
- **AN UPLOAD IS VISIBLE ON THE INVESTOR'S LINK AS SOON AS IT LANDS.** Visibility
  is *uploaded-unless-withheld* (`K1Document.withheld`), not hidden-until-sent.
  Catherine Altman held eleven interests, opened her link and saw the one K-1
  from Grays Ferry — the other ten uploaded, covered by her link, and invisible,
  with nothing on the page saying they existed. `visibleK1sForOwner` is the ONE
  rule, read by the portal, the file route and the zip; a list route and a file
  route that disagree means an investor sees a K-1 and gets a 404 on clicking
  it. `withheld` is written as the EXCEPTION so it is absent on every existing
  document and they all became visible with no migration — had it been
  `visible === true`, the whole store would have gone dark on deploy. It is
  also the retraction path: a K-1 dropped on the wrong row is pulled straight
  back by unpublishing, which sets it. `published` survives but now records
  only that a SEND happened, which is what the roster pill and the tax tracker
  mean by "sent" — an upload must never tick either.
- **SENDING is what publishes. There is no separate publish step** — do not
  reintroduce one. It was the second half of a two-step check whose first half
  (confirming a filename match) no longer exists, and the link is the real gate:
  nothing is reachable without a signed token AND a PIN. `shareOne` publishes
  that owner's K-1 for the year as part of minting the link, which also makes
  publishing PER OWNER rather than the old all-or-nothing per year. The thing
  this protects is real though: an investor holding a live link from a prior
  year would otherwise see a new upload the instant it landed, including one
  dropped on the wrong row — so an upload stays invisible until someone
  deliberately sends it. The PATCH publish/unpublish endpoint remains as the
  retraction path; it is just not a step in the normal flow.
- **A send is RECORDED ON THE LINK, and the Portal pill reports it.**
  `InvestorLink.sentAt` / `sentTo` / `pinSentAt` / `sendCount` are written by
  `shareOne` after the email actually goes. Before this, a link EXISTING and a
  link having been EMAILED were the same pill ("SHARED"), and the only places
  that knew the difference were the results panel that disappears, `/audit`
  (behind a second admin password), and Postmark — so "did this investor's K-1
  go out?" was unanswerable from the roster. The pill now reads `SENT <date>`
  (green) / `OPENED n×` (green) / `LINK ONLY` (amber, created but never
  emailed), and the hover carries the full stamp — `Sep 9, 2026 at 3:47 PM
  EDT` — plus recipients and whether the PIN email went, because a send is a
  thing you quote back to an investor on the phone.
  **`sendCount` null means UNKNOWN, not never** — links minted before tracking
  carry no record, and claiming "never emailed" for a K-1 that was emailed is
  the worse error, so those read a neutral `SHARED`. New links are minted with
  `sendCount: 0` explicitly so "known never sent" is distinguishable from
  "predates the record". The three states live in `app/investors/sendState.ts`
  and are pinned by `sendState.test.ts`; By Property and By Investor render the
  SAME `SendPill`, since two views disagreeing about whether a K-1 was sent
  would be worse than either alone.
- **The K-1 cell says whether the FILE is there, not whether it was sent** —
  green `VIEW` (opens it) or red `MISSING` (which is also the drop target).
  Sent-ness is the Portal column's job (`NO LINK` / `SHARED` / `OPENED n×`);
  carrying it in both columns was redundant.
- **Access is its own gate — deliberately NOT the `/investors` prefix.** The
  K-1 UI lives INSIDE `/investors` (`K1Panel` on the property card,
  `K1InvestorDocs` on the By Investor card) but is gated on `canManageK1` — the
  `investor-k1` capability key — never on `canEditOwnership`. The API enforces
  the same rule server-side. `/investor-k1` is no longer a page; the key
  outlived it.
  **Granted to Drew, Harry, Alison and admin.** Alison was deliberately excluded
  for a while: she is herself a Parkwood owner, so the grant shows her
  co-owners' taxpayer IDs, income allocations and capital accounts. The owner
  granted it knowing that — she is an executive of the business, not an outside
  investor. There is NO finer grain: the capability is one thing (upload,
  delete, send, revoke, preview), so "view and send" carries the rest; a
  half-applied split across every K-1 route would be worse than none.
  **The two lists now coincide** — everyone who can reach Investor Info can also
  manage K-1s — so keeping the key separate is now about the MECHANISM: the next
  person granted the ownership page must not receive tax documents with it.
  `k1.test.ts` pins that `/investors` cannot prefix-match `/investor-k1` (the
  same shape as the middleware trap where bare `investor` matches `/investors`).
- **The tax tracker's K-1 ticks sync from actual sends.**
  `/api/investor-k1/sent?year=` returns booleans keyed by owner id — no names,
  no filenames — and `isTaskEffectivelyDone(task, checked, sent)` merges them
  over the manual localStorage ticks. **Additive only**: a K-1 handed over on
  paper or emailed outside the portal still counts, so this never un-ticks what
  a person set. A portal-sent investor's box is disabled with a SENT badge —
  revoking their link is the way to undo it, and doing so reverts the task,
  because "sent" means a published K-1 AND a live link. NOTE the year offset:
  the tracker's year is the DEADLINE year, so a task due March 2026 asks for
  tax year **2025** — fetch `viewYear - 1`.
- **K-1 tasks derive from `hasK1Distribution`.** The hand-written list in
  `tax-data.ts` stays (its `entity` strings key `PARCEL_INFO` through
  `baseEntityName`), but any flagged partnership without one gets a task
  appended automatically. 7010 was missing entirely — 21 owners, actively being
  distributed, invisible to the tracker. Flag a partnership in `ownership.ts`
  and its task appears.
- **Investor links are domain-separated from tenant links** (`lib/investors/k1Link.ts`,
  HMAC prefixed `kcp.investor.k1.v1:`). Both fall back to `SITE_AUTH_SECRET`, so
  without that prefix a tenant token could open a K-1. Pinned by
  `k1Link.test.ts` — don't collapse the two signers into one.
- **Bulk send goes through the SAME per-owner function.** `POST
  /api/investor-k1/share` takes `ownerId` (single, unchanged shape) or
  `ownerIds[]`; both call `shareOne`, so the checks that matter — a published
  K-1 exists, any earlier link for that owner is revoked first, a fresh PIN per
  owner, the email carries a LINK not the K-1 — cannot drift between the two
  paths. Never add a second implementation for the batch. Ids are de-duplicated
  (a repeat would revoke the link just minted and email twice), the batch is
  capped at 50, it runs sequentially because the link store is
  read-modify-write, and one owner failing (no published K-1, no email on file)
  is reported on that owner's row rather than aborting the rest. Only owners
  with a PUBLISHED K-1 are selectable in the UI.
- **`/investor/preview` is the demo, not a test send.** `lib/investors/k1Preview.ts`
  fabricates a two-document payload (a trust interest and a personal one, which
  is the case worth showing) and a minimal real PDF, rendered by the ACTUAL
  portal page so it cannot drift from what investors see. Gated on
  `canManageK1`, checked BEFORE any token logic in all three
  `/api/investor/[token]*` routes — it must never become a path to real
  documents — and carries a banner saying nothing on it is real. Testing by
  emailing yourself works too, but it publishes a K-1, mints a live link and
  ticks the tax tracker; the preview does none of that.
- **Every linked row has a Revoke.** It is how you undo a test send or a link
  that went to the wrong address: the link dies immediately, the K-1 stops being
  readable, and because "sent" means a published K-1 AND a live link, the tax
  tracker reverts too. The endpoint existed from the start but had no control.
- **The PIN is emailed automatically, as its OWN message** — a second email
  sent right after the link email, to the same recipient list. It used to be a
  manual hand-off ("send the PIN separately — a text or a call"), and a
  delivery step that depends on someone remembering is a step that gets missed:
  the investor is left holding a link they cannot open. **The two messages are
  DISJOINT and `k1ShareEmail.test.ts` pins that** — the link email carries no
  PIN, the PIN email carries no link. That is the whole value of the split now
  that both go to one mailbox: a forwarded link email does not hand over
  access, and neither message alone opens the document. **Do not "simplify"
  this into one email.** It was considered and rejected: a K-1 carries taxpayer
  IDs and capital accounts, and one message holding both makes the PIN
  decoration. The genuinely separate channel is SMS to the contact card's phone
  — `composeK1PinEmail` is the function that would be replaced if a provider is
  ever added. The PIN email goes to `alsoEmail` too, because an additional
  recipient who cannot open the document is not an additional recipient.
- **The additional recipients are Cc'd by default, and that is addressing
  only.** A checkbox in the confirm switches between the investor on To with
  their accountant visibly Cc'd (the default — it is how that relationship
  actually works) and everyone addressed together on To. **It never changes WHO
  receives the mail**, and `lib/investors/recipients.test.ts` pins exactly that:
  `addressRecipients` must reach the same set under both settings. Both the link
  email and the PIN email are addressed identically — a PIN arriving To when the
  link arrived Cc reads as a different conversation. With no primary address on
  file nobody is Cc'd onto a mail with no addressee; whoever we have is
  addressed directly. The confirm tags each recipient TO / CC, because the
  header is a detail but the LIST is the thing the confirm exists to state.
- **Both emails are BLIND-copied to the team** (`shareCopyTo()` in the share
  route → `sendMail`'s `bcc`, default `dwinig@kormancommercial.com`, overridden
  or switched off with `K1_SHARE_COPY_TO` and no deploy). It is the record that
  both halves actually left Postmark — copying only the link email would
  confirm the half that was never in doubt. **Blind, not a visible Cc**: a Cc
  puts an internal address on an investor's tax-document email and invites a
  reply-all onto it. The confirm names who is copied, because a copy the UI
  never mentions is what surprises someone later. `lib/mail.test.ts` pins the
  Bcc reaching the Postmark payload — without it the copies would stop
  arriving with nothing going red.
- **The PIN is still shown to staff, and a failed PIN send is shouted about.**
  The results panel lists one row per investor with their own PIN and the
  interest label (`heldAs`) beneath the name — without it two rows reading
  "Alison Korman Feldman" carry different PINs and staff can't tell which is
  which. Each row says `EMAILED` / `NOT EMAILED`, and a link that went out
  without its PIN gets its own red banner naming those investors: that is the
  one outcome that leaves someone holding an unopenable link. The heading
  reflects what actually happened (`Links created` when mail isn't configured),
  not what was requested.
- **The PIN is mandatory** (unlike the tenant portal, where it's optional), PDFs
  live in private blob storage and are streamed through an authorized route that
  re-checks `published && ownerId === link.ownerId`, and the share email carries
  a LINK, never the K-1 as an attachment. The portal deliberately shows only the
  documents — no percentages, no co-owners, no capital accounts.
- `/investor/[token]` is public (token+PIN gated), so it's excluded in
  `middleware.ts` and `AppShell`. NOTE the middleware exclusion is written
  `investor/` with the slash: bare `investor` also prefix-matches `/investors`
  and would make the whole ownership page public.

# CAM / RET reconciliation — sources of truth (do not duplicate data)

The user has repeatedly flagged data living in the wrong place / pages drifting. These are the canonical sources — read/write here, never re-key the same value somewhere else:

- **Per-tenant CAM methodology** (admin fee %, stipulated PRS per CAM/INS/RET category, expense-line exclusions, admin-fee exclusions, CAM cap, gross-lease flag) lives in `lib/cam/retailConfigSeed.ts` (`RETAIL_CONFIG_SEED`). This is what the **unit page** (`app/units/[unitRef]/CamConfigCard.tsx`, via `/api/cam-config/[unitRef]`) reads and edits, and what the reconciliation resolves. The unit page IS the source of truth. When a tenant's admin/PRS/exclusion is wrong or missing, fix it here — NEVER hard-code it on the roster.
- **Roster seeds** (`lib/cam/retail/seed/<code>.ts`) carry ONLY rent-roll facts: `sqft`, `camEscrow`/`insEscrow`/`retEscrow` (billed during the year), and partial-year `occPct`. Do NOT put `camPrs`/`insPrs`/`retPrs`/`adminFeePct`/exclusions on the roster — they belong in the config seed above.
- **A tenant on a reduced CAM pool** (e.g. a pad excluded from some expense lines) is modeled as real **expense-line exclusions** in the config seed (`excludedCamLines`), NOT a flat pool override. That way the excluded lines render struck-through on the statement, checked on the unit page, and listed in the Notes — and the effective pool falls out of the line math. Never back into a pool total with an override.
- **Reconciliation field precedence** (`lib/cam/retail/assemble.ts`): roster override → config stipulated/seed → computed-from-SF. Because methodology is in the config seed, the recon and the unit page always agree.
- **Property-wide insurance pool** is a single building figure (`RetailExpensePool.insAmount`). Recon-time corrections to it are PROPERTY-WIDE and live in `lib/cam/retail/poolStore.ts` (keyed by `<property>-<year>`), edited as the **Property Insurance row inside the Final Expense Summary** on the CAM Reconciliation page — NOT per tenant. Insurance is edited ONLY at the property level. The per-tenant `CamConfig.insAmountOverride` is no longer exposed on the unit page (the "Manual Insurance" UI was removed). **Wawa at Brookwood (`2300`) is a hardcoded special case** in `lib/cam/retail/assemble.ts`: its INS is billed on the building's **Liability Insurance** CAM line (~$40K), not the property INS pool (~$9K) — forced off the pool line so it holds regardless of saved config, and footnoted in the Tenant CAM Methodology table. Don't re-add a per-tenant insurance UI without revisiting this.
- **Retail Final Expense Summary** (the property-level editable expense table on the retail recon page, mirroring the office one): one card with every CAM operating-expense line, then **Property Insurance**, then **Real Estate Taxes**. CAM-line + RET FINAL overrides (CAM keyed by label, RET by key `"RET"`) live in `lib/cam/retail/finalStore.ts`; the insurance row is stored separately in `poolStore.ts` (key `insAmount`) but edited in the same card. All keyed by `<property>-<year>` and applied to the seeded pool in the retail GET so every tenant's CAM/INS/RET recomputes. The workbook seed (`seed/<code>.ts`) is the default; the stores only hold changed values. To the right of FINAL the card shows a **moving 3-year expense-history** trend (years before the recon year), separated by a vertical divider: retail from `lib/cam/retail/expenseHistory.ts` (code seed, per property), office from `lib/rentroll/baseYearExpenses.ts` (the same source as the Operating Expense History page). A **"Full Expense History →"** button deep-links to the property's full year-by-year page — both office and retail now live on the one **Operating Expense History** page `/rentroll/base-years?property=<code>` (office shows the base-year tools; retail shows a simple year-by-year table via `RetailHistoryCard`). `lib/cam/retail/expenseHistory.ts` holds only the **frozen prior years**; the **recon year column is pulled LIVE** from the reconciliation FINAL (effective pool + Final Expense Summary overrides) via the retail recon API, so it always reflects the actual finalized amount. When a recon year closes, move its finalized figures into `expenseHistory.ts` as the next frozen year.
- **AMORTIZED CAPITAL PROJECTS ARE ONE LIST: `lib/cam/retail/capex.ts`**
  (`CAPEX_AMORTIZATIONS`; owner, 11/2026). Each is a CAM line billed a FIXED
  amount a year over a term: 9510's **Parking Lot Cap Ex** (the 2022–2024
  parking lot & ADA work — $551,188.28 of invoices less $17,622.74 engineering
  & fence = $533,565.54 over 15 years, $35,571/yr; billed $8,152 in 2023 and
  $35,571 in 2024, $489,842.54 left at the start of 2025, the last $27,419.54
  in 2038 — the team's schedule; Wawa's lease excludes it) and 2300's **Cap Ex
  Amortization (2021 Project)** — parking lot paving completed 12/10/2021 ($46,353.44/yr, billed since 2021 — 2021–2024 inside Parking Lot Maintenance, 2025 skipped and added on at the end, its own line 2026–2031: ten years, $463,534.40; the ⓘ schedule reads from 2021 with 2025 "Not billed" — `recoveredSince` / `missedYears` in `capexSchedule`; a lease beginning after 12/10/2021 does not share it, nor does a tenant whose lease excludes Parking Lot Maintenance — `billedInside` / `excludedByLease`, so Wawa 2300-1883 is out; its $3,764 share had sat in the 2027 CAM recovery line). **Only tenants in
  their space during the project share it**: `sharesCapex` reads the rent
  roll's ORIGINAL lease-from date (owner: the roll shows original start
  dates) against `occupiedBy`, so a lease that began after it — and every
  budgeted lease-up — is excluded. The recon adds the line for a year inside
  the term (`loadRetailRecon`, struck through for a later tenant); the budget's
  CAM estimates take it as a FIXED amount for the budget year (`from:
  "capex"`, never grown or scaled). An ⓘ on the line (`CapexInfo.tsx`) shows
  the project, cost and schedule. **Its backup attachment CARRIES FORWARD
  through the term** (`attachmentsFor` in `lib/cam/attachments/store.ts`;
  owner: "so i dont need to reattach it each year") — filed once, it shows on
  every later year's line until `lastYear`, viewed / deleted where it was filed.
  Pinned by `capex.test.ts`. **A project with a `jeReminder` emails its JOURNAL
  ENTRY reminder every year of the term** (`capexJeReminder.ts` /
  `capexJeReminderSend.ts`, run by the daily `/api/cron/quarterly-cam`; owner:
  "an annual reminder for the length of the amortization schedule to not
  forget"): 2300's goes to Randy, Marie and Drew every December 1st, 2026–2031,
  with the year's amount and "year n of 6"; once a year (`capex-je-reminders`),
  a missed day caught up that December only. Pinned by `capexJeReminder.test.ts`.
- **Mixed-center expense allocation** (e.g. 7010 retail+office) has ONE source: `lib/cam/retail/allocation.ts` (`MixedCenter` / `MIXED_7010`). The retail pool, office pool, and the on-screen allocation breakdown are all DERIVED from it — add or change an expense line there once, never edit the derived pools directly.
- **Quarterly-billed tenants** (e.g. Wawa @ 9510) get their own dropdown entry **below the parent property** on the recon page (a pseudo-property keyed like `9510-WAWA-Q`), defined in `lib/cam/retail/quarterly.ts` (`QUARTERLY_BILLINGS`) and rendered by the `QuarterlyBilling` worksheet. Staff manually enter each quarter's eligible CAM expenses + RET; the lease share applies per quarter and the **YTD balance backs out billed/paid YTD** (`balance = due YTD − billed YTD`). Entered figures persist in `lib/cam/retail/quarterlyStore.ts` (`cam-retail-quarterly`, keyed `<key>-<year>`) via `/api/cam-recon/quarterly`. Their quarterly payments are NOT escrow (the annual recon roster keeps escrow 0). The eligible expenses pull live from the parent property's GL (`loadQuarterly`, `quarterlyLoad.ts` — ONE read for the worksheet, the send and the trigger).
- **THE QUARTER SENDS ITSELF** (owner: "once we get the last month of the quarter's GL imported, similarly to allocated expenses that should trigger this … basically a fully automated process"; `quarterlySend.ts`). Importing the parent's GL (or a posting report) through the quarter's LAST month — March / June / September / December — calls `autoSendQuarterly`; the daily cron `/api/cron/quarterly-cam` (12:45 UTC) retries. It goes FROM Drew (`Drew Winig <VERIFIED_FROM>`) to `sendTo` (Wawa: santiago.betancourt@wawa.com) in the owner's own wording (`quarterlyEmail`: "Attached is the second quarter's CAM and TAX amounts for store #97 in Lafayette Hill, PA."), the PDF attached (`quarterlyPdf.ts`, the CAM statement's letterhead; the page's 📎 opens the same bytes), Bcc Drew — the confirmation. Recorded per quarter (`cam-retail-quarterly-sends`), shown under the worksheet's Quarterly Statement (SENT / HELD / NOT SENT), and it ticks the tracker's "LHSC Wawa Quarterly CAM". **HELD, never auto-sent** (Drew emailed once per reason; the page's Send releases it): a line over $5,000 AND 2× the SAME QUARTER LAST YEAR (no prior year: the year's other quarters, never for snow / landscaping / taxes) — `quarterSpikes`, the July 2026 $21,750 parking-lot charge is the shape — and a quarter totalling $0 or a credit. **Automatic from Q4 2026** (`autoFrom`): Q1 / Q2 2026 were emailed by hand (`SENT_OUTSIDE`); Q3 2026 is sent from the page once its parking-lot line is checked. The page's **Send Qx to Wawa** opens the Allocated-style confirm (tiles, the email as it goes, the PDF, a re-send warning). `years` runs from 2025 to the current year. **A quarter before `portalFrom` (Q3 2026) was billed by hand: it reads SENT and the send refuses it, even with force** (`isBeforePortal`), and the page opens a quarterly billing on its NEWEST year, never the recon year remembered from another property — on 11/2/26 the page sat on 2025 and Q3 2025 went to Wawa a second time. **The Send bar sits at the TOP of the Quarterly Statement** (primary button until sent) and the statement OPENS on the earliest complete quarter not yet sent — it used to open on the quarter the GL reached into (Q4 with October posted), hiding Q3's Send. **GL Detail (PDF)** beside it (`quarterlyDetail.ts`, `?detail=1`; owner: "save the GL charges detail … to send him if he asks"): every charge on each eligible account in the quarter, subtotals tied to the statement (a typed-over line says so), FROZEN on the send record at the send so the backup matches what Wawa received; not attached to the email. Pinned by `quarterlySend.test.ts` / `quarterlyDetail.test.ts`.
- **A QUARTER CANNOT SIT UNSENT UNSEEN** (owner, 11/16/26: "this didnt go out on time and it wasnt even brought to my attention on my dashboard … we cannot have things forgotten like this" — Q3 2026, due Oct 31, was still unsent mid-November). `quarterlyObligations` (`quarterlySend.ts`, `GET /api/cam-recon/quarterly/due`) lists every CLOSED quarter from `portalFrom` not yet sent, with its due date (`quarterDueISO`: the last day of the month after the quarter) and what is in the way (waiting on the GL / held / ready to send by hand). Drew's Work Queue shows each from the day the quarter closes, RED once past due, in place of the tracker's "LHSC Wawa Quarterly CAM" row; the daily cron emails Drew "OVERDUE: …" weekly until it goes (`remindOverdueQuarters`, its own `cam-retail-quarterly-overdue` store, never the send record).
- **THE WORK QUEUE CARRIES MISSED TASKS FORWARD — THIS MONTH'S ONLY**: it used to list only this week and next, so an unticked task fell off the Monday after it was due. Now an unticked task due earlier THIS CALENDAR MONTH stays as Overdue until ticked (owner, 11/17/26: "it could show overdue this month but not like that far back" — a 75-day carry dug up September's done-but-unticked tasks); a daily or weekly one only from last week; a ticked earlier one is not listed. A quarter's CAM has its own overdue row and does not rely on this.
- **A TICK IS ACKNOWLEDGED, AND A QUEUE TASK OPENS ITSELF ON THE TRACKER** (owner, 11/17/26: "a little animation where the check loads and it disappears"; "take me to that specific task in the task tracker not just the page"). `RoundCheck` pops with a green ring and draws its tick on the change from open to done (everywhere it is used; still when a list loads ticked). A Work Queue row ticked done holds a beat reading Done, then slides away (`completing`, `.queue-row.completing`). A tracker task's **Open in Task Tracker** links `/tracker?task=<id>&date=YYYY-MM-DD&owner=<who>`: the tracker opens that month, day and owner's list and marks and scrolls to the row (`focusId`, `.task-focus`). **A task whose work has a page opens THAT PAGE instead** (owner, 11/23/26: "tasks to open on the page where they are to be imported/uploaded/completed … only things that dont have pages … should open in task tracker"): the queue's main button is the task's `link` named for the page ("Go to Receivables", "Open Chase" — `pageAction`, an outside site in a new tab) and **Open in Task Tracker** is the second button; a task with no `link` (Post PM and AP, Close, Skyline-only work) opens on the tracker. A new task whose work happens on a portal page gets its `link`. Reduced motion skips the animation.
- **Office recon** config/expenses come from the office seeds + `/api/cam-recon/office`; same principle — one source.
- **RECOVERIES BY LINE — office AND shopping centres** (owner, 11/2026: "show as a $ and % of each line item what the recoveries were … by building … and even by tenant … somewhere more accessible with the year end data"). ONE shape (`lib/cam/recoveries.ts`: `RecoveryRow` / `RecoveryGroup`, `combineGroups`), filled by `office/lineRecovery.ts` (share × max(0, actual − base) × proration; parts Under base years / Vacant & not billed / Gross-up to 95%, a total-stop lease spread by how far each line rose) and `retail/lineRecovery.ts` (PRS × the line × cap scale × occupancy + its slice of the admin fee; parts Excluded by lease / Lease caps / RET discount / Gross leases / Admin fees / Vacant & not billed; a tenant whose INS rides the Liability line — Wawa at 2300 — is counted there). The parts always add back to the expense (a negative part ADDS). Loaded by `recoveryLoad.ts` off the recon's own `loadOfficeRecon` / `loadRetailRecon` (which now return their `pool`), for a building, a fund (PJV3 / PNIPLX), a centre (7010's retail + office pots together) or a book (`all-bp` / `all-sc`); `GET /api/cam-recon/recoveries?key=&year=` (answers to `/cam-recon`, `/financials/operating-statements` or `/rentroll/base-years`), a year not yet reconciled showing the latest that is. Drawn by `RecoveriesCard` (`app/components/`): FULL WIDTH UNDER THE OPERATING STATEMENTS FULL YEAR TABLE (the statement's own key) and on Operating Expense History (with a scope picker) — tiles (Recoverable expenses, Recovered, Recovery ratio, Not recovered), By Line · By Building · By Tenant tabs, and a line's MODAL (where the rest went, the line by building, every tenant's share). Only years with a recon fixture (2025 so far). Pinned by `office/lineRecovery.test.ts` and `retail/lineRecovery.test.ts` (each tie to the recon totals).
- **A base-year stop on the operating-expense TOTAL** (`aggregateBaseYear`) is set per tenant: in the office seed (4070-201; **ISD Renal 3620-110**, per the tenant 10/2026 — its 2025 total $228,251 sits under its 2017 base $243,871, so nothing is due and the $10,800 escrow is credited, where line by line it owed $3,100) and editable on the unit page's CAM / RET card ("Base-Year Stop": Line by line / Total Op Ex, `OfficeUnitConfig.aggregateBaseYear`, honoured by `loadOfficeRecon`). The statement and PDF already present that method (no per-line net increase; total actual − total base).
- **A CLOSED YEAR'S OFFICE EXPENSES ARE SEED-ONLY — corrections go through
  code, not the page** (`ADJUSTMENTS_FROM_YEAR = 2026` in
  `lib/cam/office/loadResult.ts`). From 2026 the Final Expense Summary's FINAL
  overrides drive the recon; **2025 and earlier read the seeded
  expense-history pool directly**, so that card renders read-only and an
  override would not be read even if one existed. Deliberate: a year closes
  under the figures its statements went out on, and a later edit must not
  retroactively move it. So a pre-2026 office expense fix is an edit to
  `SEED_EXPENSES` in `lib/rentroll/baseYearExpenses.ts` — and when you change a
  LINE you must move `opEx` / `opExGrossedUp` for that year with it, because
  those totals are the sum of the property's own lines. (The recon itself reads
  `lines` through `poolFromSeedExpenses` and never the totals; the Operating
  Expense History page reads the totals.) Worked example: 40C0's 2025 Security
  was Parking Lot Maint.'s $2,756 copied down and is $1,952 — fixed in the seed
  precisely so the History page, which base-year stops are computed from, stops
  reporting the wrong figure. **BUILDING 8's 2022 BASE YEAR IS THE YEAR-END BOOKS** (owner,
  12/22/26: "Correct 2022 base year"): the team's 2024 and 2025 billing
  workbooks carried one budget as both 2022 and 2023, and 2022's occupancy was
  never entered, so 2025 costs grossed up to 95% were billed over a base that was
  not. Each 2022 line is 4080's column of the 12/31/2022 trial balance, its
  occupancy the twelve 2022 leasing status reports (57.0%). The 2025 recon as
  re-run now reads LOWER than the statements sent: Reliant Care 4080-102 $2,822
  (billed $6,278), BEK Trans 4080-217 $1,973 (billed $4,390); on 2024 the same
  books would have billed them $660 and $462 more. **CHECKED AGAINST THE BOOKS
  BY BUILDING**: Buildings 1 / 2 / 4 tie for 2021–2024 and Buildings 5, 7 and Kor B
  for 2022–2024 (insurance a few hundred dollars aside); NI LLC's 2024 ties, and
  2020 but for cleaning, which the workbook lowered on purpose (Building 8's
  formula takes $56,299 out). **CORRECTED FOR 2026 ON** (owner, 12/22/26: "Correct for 2026 on"): 4060's
  2022 (every line) and 2023 (salaries, snow), 4080's 2023 and 40A0's 2023 are
  the books in `SEED_EXPENSES`, so the 2026 reconciliation, the estimates and
  the history page read them (about $4,400 a year more from eleven tenants);
  a reconciliation already billed keeps its old columns — `poolForYear`
  (`lib/cam/office/billedBases.ts`, years ≤ `BILLED_THROUGH` 2025; pinned by
  its test), and the budget measures every base year on the books, never on
  the recon's own pool. Their tax bases were left alone: 2026–27 taxes are far
  under every one. Not checked: NI LLC 2021 by building,
  and 2019 and older. `lib/rentroll/baseYearExpenses.test.ts` fails when a year
  repeats the one before it or a 95% line does not follow its own occupancy.
  **ESCROW is the exception and IS editable on the
  page in any year** (`configStore.ts` office / `escrowStore.ts` retail — the
  inline Escrow cells on the Building Summary), because escrow is "what was
  actually billed" and staff correct it at recon time; it does not appear in
  the expense history, so nothing else drifts.
- **ESCROW BILLED IS READ OFF THE GL** (owner, 12/2026: "Escrow billed should
  be pulled … don't you have everything you need?"; `lib/cam/escrowGl.ts` pure,
  pinned by its test; `escrowGlLoad.ts`). Every CAM / RET / INS estimate posts to
  the reimbursement accounts (the statement mapping's Common Area / Real Estate
  Taxes / Insurance lines, `basisForLine`) with the tenant's suite in the charge
  — the rent check's own evidence (`identifyTx`, never a name-matched payer). A
  tenant's escrow = the year's charges on their suite inside their lease months
  (`leaseWindow`: retail `rcd` / `vacatedISO`, office `leaseFrom` / `movedOut`),
  LESS the 4/30 true-ups (YEC / RER / YEI). Charges naming no suite are reported,
  never guessed; a quarterly-billed tenant (Wawa) is left out; 8200 (cash basis)
  is never read. **From 2026 (`ESCROW_FROM_GL_YEAR`) the recon USES it**
  (`loadRetailRecon` / `loadOfficeRecon`; office op ex = CAM + any 4930), when the
  GL has a full year WITH transaction detail — a figure typed on the recon page
  still wins. **2025 is compared, never changed** (its statements went out on
  the workbook): the recon page's **Escrow vs GL** check (`EscrowGlCheck.tsx`,
  `GET /api/cam-recon/escrow-gl`, `escrowCheck.ts`) puts each tenant's keyed
  escrow beside the GL's, under the Building Summary. No GL, a totals-only GL
  (re-import with detail) or a partial year say so. The Skyline activity report
  is no longer needed for it.
- **THROUGH 2025, NOTHING IMPORTED ESCROW BILLED** (from 2026 it is the GL, above). Every `opexEscrow` / `retEscrow` /
  `camEscrow` / `insEscrow` is hand-keyed into a seed from the reconciliation
  workbook, then optionally corrected through the stores above. It is the one
  input in this engine with no ingestion path, which is how the same figure
  lands in two rows. The roadmap already wants final expenses fed from the
  operating statements; escrow billed could come from the GL or rent roll the
  same way.
- **Tie-out tests** (`lib/cam/retail/compute.*.test.ts`) are the guardrail. After any seeding/mapping change, run them; they must stay green (per-tenant balances tie to the workbook within a few dollars).

# CAM / RET reconciliation — a coming year's METHODOLOGY REVIEW, and closed years LOCKED

Owner, 12/17/26: "since the final december statements have gone out can we draft 2026 cam rec statements? … nancy asked if she could review the fixed items already to confirm base year resets, lease terms, the snow exclusions".
- **A CLOSED YEAR READS THE METHODOLOGY IT WAS SENT ON** (`lib/cam/methodologyLock.ts`, `CLOSED_RECON_THROUGH = 2025`): the unit page's CAM settings (retail `cam-config`; office unit config — share, gross-up, total stop), the base-year resets and the snow exclusions are ONE live setting for every year, so a 2026 correction would re-run a statement already sent. A year ≤ `CLOSED_RECON_THROUGH` reads a frozen copy (`cam-methodology-locks/<key>-<year>`), taken the first time it is read and never rewritten (a failed read throws). Move the constant forward once a year's recons go out. Year-keyed recon-page figures (escrow, FINALs, per-year overrides) were already per year.
- **ONE office loader** (`officeReconInputs` in `lib/cam/office/loadResult.ts`): the recon route used to rebuild the inputs itself and had drifted from the statements (it ignored the unit page's total stop and the GL escrow). Both read it now.
- **THE METHODOLOGY REVIEW** (`/cam-recon/review`, "Methodology Review" on the CAM Reconciliation header; `GET/POST /api/cam-recon/review`): every office and centre recon, a band per building, a row per tenant on ANY of the year's rent rolls (`tenantsForYear` in `draftYear.ts` — each month read as its own roll, so a tenant who left in June is reconciled for January–June; a pending close-out is gone from its lease end; prorated by days) with the terms the recon will apply (`reviewYear.ts`): office share, base year in force (a reset by Jan 1 moves it, one inside the year splits it), stop (line / total / none), gross-up, snow; retail CAM / INS / RET share (stipulated, last year's share scaled to the new SF, or SF ÷ GLA), admin fee, excluded lines, admin exclusions, cap, RET discount, flat RET, quarterly billing. Each is compared with last year's recon roster (`carryForward`): same suite + same tenant carries; anyone else is NEW and needs its lease — a new tenant in a suite whose unit-page settings are still the LAST tenant's says so (settings are keyed by suite). Tick a tenant checked; "Terms look good — sign off" per building against a fingerprint of every term (`reviewStore.ts`, `cam-methodology-review/<year>-<code>`) — a term changed later reopens it. Export → the review sheet PDF (`reviewPdf.ts`, all or one building, a box per tenant, a Reviewed by / Date line). No expenses or escrow on it: those settle with the year's GLs.
- **A new office tenant's terms are READ FROM ITS LEASE** (`OFFICE_LEASE_TERMS`, `lib/cam/office/leaseTermsSeed.ts`, each citing the lease): Salem Financial 4060-500 (18.02%, base 2026, 18,474 RSF) and CIMPLIFI 4080-221 (2.84%, base 2026, 3,449 RSF; management fee capped at 4% of gross rent). Both leases: line-by-line stop, 95% gross-up, base-year snow may be averaged over 3 years, and the TAX BASE RESETS DOWN when an appeal lowers taxes (Buildings 6 and 8 won 2027 appeals). A unit-page figure still wins.
- **Where the leases are** (owner): office — `Data\Shared\Properties\Business Parks`; centres — `Data\Shared\Properties\Shopping Centers\<NN-Name>\Tenants` (e.g. `45-Grays Ferry\Tenants`).
- **THE OFFICE DRAFT YEAR IS BUILT, OFF THE ROLLS AND THE GL** (owner, 12/17/26: "go ahead with the office GL expenses for 2026"). `CLOSED_RECON_THROUGH` lives in `lib/cam/reconYears.ts` (client-safe; `isDraftRecon`). The year after it is offered on the CAM Reconciliation page for every office building (`draftYear` on the route's list) and built by `loadDraftOfficeYear` (`office/draftYear.ts`): the roster is every tenant on the year's rolls (movers dated), a continuing tenant carries last year's terms (a reset by Jan 1 → its new base year; one dated in the year stays a reset), a new one takes `OFFICE_LEASE_TERMS`, else the unit page's share + base year, else none (the page's missing-config warning); lease-level exclusions carry. Escrow is the GL's. **Expenses are the GL's** (`office/glYear.ts` pure, `glYearLoad.ts`; `OFFICE_GL_FROM_YEAR = 2026`): each schedule account and RET summed for the year, only where the pool keyed nothing for it; the "-95" gross-up lines (Management Fee, Cleaning — the workbooks' one factor per building-year) = actual × 95% ÷ the year's AVERAGE OCCUPANCY off its monthly rolls (40C0 never, `NO_GROSS_UP`). The Final Expense Summary lists them (`officeExpenseSummary`: keyed rows, else the pool's) and FINALs still win. The page shows an info banner (GL through month, the factor and occupancy); every statement reads "DRAFT ·" with a DRAFT stamp (`draftStamp`); a tenant link for a draft year is refused (409) and the tenant portal offers only fixture years. **THE BACK-TEST PROVES IT** (owner, 12/17/26: "make sure were really doing it all right and moving forward and not backwards … easier faster and more accurate than ever before"; `office/backtest.ts` pure, `backtestLoad.ts`, `/cam-recon/backtest`, `GET /api/cam-recon/backtest`, Data Health's **Automated CAM recon reproduces the sent year**): the last closed year re-run the automated way — expenses off its GL (`poolWithGlYear(…, { replace: true })`), the gross-up off its occupancy, escrow off the GL — with the SENT tenants and terms held fixed, beside the statements as sent: each building ties (every tenant and line within $5) or lists the tenants that differ with why (escrow, CAM due, RET due), the expense lines the GL and workbook disagree on, both gross-up factors, and the tenant list the year's rolls would have built. A building with no full-year GL reads "can't test" — never "ties". **THE CAM RECON YEAR IS ON DREW'S TRACKER, EVERY YEAR** (owner, 12/17/26: "this process should repeat every year"; `taskDefs.ts` + `marie-tasks.ts`): `dec-cam-review` (Dec 18, Methodology Review — Nancy / Harry), `jan-cam-gl` (Jan 25, the final full-year GL with detail, then the back-test and Escrow vs GL), `feb-cam-avid` (Feb 15, the Avid invoice detail per property against the GL — the expense cross-check the team always did; Avid export importer to be built from the first real file), `mar-wak` (Wakefern), `apr-cam` (Apr 30, statements; once sent, move `CLOSED_RECON_THROUGH` forward so the year locks). **THE CAM POOL TRACKER — CHECKED ALL YEAR** (owner, 12/17/26: "build the CAM checks"; `lib/cam/poolTracker.ts` pure, `poolTrackerLoad.ts`, `/cam-recon/pool` — "Pool Tracker" on the CAM Reconciliation header — `GET /api/cam-recon/pool`, Data Health's **CAM pools on track**): every reconciled building (office fixtures + the five centres) off its reprojection's reimbursable-expense lines — pool YTD and recoveries billed YTD, NEVER against the budget (owner, 12/17/26: "i dont know that we need to compare the cam recs to the budgets … its very important they tie to avid since thats where we keep the scanned invoices. without the scanned invoice as backup how can we justify our expense"); the JOURNAL-ENTRY lines against their own schedule, never an invoice (`feeCheck`: each month's management fee against the year's rate on total revenue, $100+ and 15% off; `condoCheck`: 6990 against `CONDO_FEES_PRIOR[year]` ÷ 3 a month; insurance / RET: the kept prepaid view's true-up and unpaid bills); and the kept flags sweep's items on recoverable lines (miscoded, capital, paid twice, missing bill, payroll). Status: no GL / to check (a failed schedule or a known error) / on track. **EVERY RECOVERABLE DOLLAR NEEDS BACKUP**: an invoiced expense ties to its scanned invoice in AvidXchange (the Avid invoice import — each account's invoices against the GL, plus cutoff: invoices dated in the year that arrive after close — waits on a sample export in January); a journal-entry line has no Avid invoice, so its backup is its schedule (the checks above, and the payroll invoices). **CAM CHECKS — ONE STATUS PER BUILDING** (owner, 12/17/26: "fold the CAM checks into one view … clean and simple … abbreviated but still specific"; `lib/cam/checks.ts` pure, pinned by its test; `/cam-recon/checks`, `GET /api/cam-recon/checks`): ONE "CAM Checks" button on the CAM Reconciliation header replaced Methodology Review + Pool Tracker. A row per building, banded Business Parks / Shopping Centers: Terms ("Signed off by Nancy" / "2 tenants to settle" / "Not reviewed") · Expenses ("On track through Nov" / "3 items to fix" / "No GL yet") · ONE status — Ready / Needs a Look / Waiting — with the next step in a few words; a row opens to at most three specific lines per side and a link to the page that fixes them (the review and the pool tracker stay, reached from here). The back-test stays on Data Health (a one-time proof). NEXT: the retail draft year.

# CAM / RET reconciliation — page consistency

Office and retail recon pages + the per-tenant statement must look/behave the same. Reuse, don't reinvent:

- Shared building blocks already exist — use them: `OccCallout` (occupancy callout + hover lease term), `PortionPill` (RETAIL/OFFICE tag), `ImportInstructions` (`app/components/ImportInstructions.tsx`, Skyline steps; `stop` adds the double-charge warning), `BalanceRow` + `FinalBalanceRow` (statement waterfall + boxed balance), `CARD_TITLE` (large card titles).
- **Occupancy**: assume 100%; only flag tenants < 100% with the amber `(NN% occ)` callout (hover shows lease term). Tenant statements ALWAYS show the `× Occupancy` step so every calc to the amount due is visible.
- **Building Summary is always the top content card.**
- **Tenant statements**: one card with side-by-side columns (CAM/INS/RET for retail, CAM/RET for office), colored section labels, `BalanceRow` rows, `FinalBalanceRow` boxed balance — no per-block bordered cards. For retail, each column stacks its expense schedule (`ColumnSchedule` — Acct/Expense/Actual) above its reconciliation, so the single-line INS/RET pools sit beside the longer CAM schedule rather than each taking a near-empty full-width card.
- **Schedules + allocation tables** lead with an `Acct` (GL account) column on the far left.
- **Year-end**: exactly two compiled exports — "SC Year-End Adjustments" (shopping centers) and "BP Year-End Adjustments" (business parks) — as header buttons next to "All Tenant PDFs", with an ⓘ popover for the import steps. No per-building year-end. Posting date is fixed at 4/30 of the following year (no date picker).
- **Estimates** live on the dedicated `/cam-recon/estimates` page with the full import steps incl. the STOP-current-charges warning.
- Unit refs render as a `<code>` element (12px, default monospace) matching the Rent Roll. Building summary tables use whole dollars (`money0`); detail statements use cents (`money`). Gross-lease rows are dimmed (opacity) with a `(Gross)` marker. The recon page remembers the last-viewed property/year via `localStorage`.

When the user reports a value mismatch between pages, trace it to the shared source above and fix it there once — don't patch the symptom on one page.

# CAM / RET reconciliation — planned capabilities (roadmap / TODO)

Not built yet — captured so we build to them. The recon engine is a pure
function (pool + tenant inputs → CAM/INS/RET result) and fixtures are keyed
`byYear`, so these layer on top rather than requiring a rewrite. Near-term
sequence the user is following: finish the **9510** CAM/RET rec → the **condo
budget** → then stand up **monthly operating statements**. Long-term vision:
this program eventually replaces **Skyline** (the accounting system); until
then the user imports Skyline reports, so keep ingestion paths import-friendly.

- **Annual new-year reconciliations (all properties).** A 2026 rec runs early
  2027 (and so on each year). Add `byYear[<year>]` per fixture; methodology
  (PRS/admin/exclusions/cap/discount/gross lease) carries forward from the
  unit-page config automatically. The new-year work is sourcing that year's
  **final expenses** + **tenancy** (below).
- **Final expenses ← monthly operating statements.** Once operating statements
  exist, pull each year's CAM/INS/RET expense actuals from them (YTD during the
  year, finalized at year-end) instead of hand-seeding `seed/<code>.ts`; the
  Final Expense Summary becomes the reconcile-and-finalize step. Also drives a
  real-time **budget vs. actual** comparison.
- **Full-year tenancy roster (don't drop mid-year vacates).** Build the roster
  from the **whole year's** rent-roll snapshots + move-out/leasing data, NOT
  just the December rent roll — a tenant who vacated mid-year must still be
  reconciled for their occupied time. The engine already prorates partial years
  via `occPct` / `rcd` / `vacatedISO`.
- **On-demand YTD move-out reconciliation.** Close out a departing tenant on
  command (don't wait for the annual run): feed the engine YTD expense pools
  (from operating statements), the tenant's YTD escrow billed, and occupancy
  through the move-out date → `balance = YTD due − YTD escrow`. An interim/
  move-out statement layered on the existing per-tenant compute + PDF.
- **ESCROW BILLED ← the GL (built — see above), and the statement carries the
  account** (owner, 11/2026 — decided, not built; needs one real export to
  write the parser). Run Skyline's itemized activity report once all twelve
  months have billed — as soon as December's statements go out (owner: no
  adjustments are keyed after; re-import before the recon if one ever is); each tenant's CAM / RET /
  INS escrow billed is the sum of its charges by type, LESS the prior year's
  year-end adjustments dated 4/30 (YEC / RER / YEI — last year's true-up, not
  this year's escrow). It also lists tenants who left mid-year. Cross-check
  each tenant against the summed rent rolls (`sumRentRollEscrow`) and flag
  disagreements. The recon still credits escrow AS BILLED; the statement
  continues the waterfall: reconciliation balance → **plus billed estimates
  still unpaid** (CAM / RET / INS open charges DATED IN THE RECON YEAR only —
  owner: a January 2027 estimate never shows on the 2026 rec — from the newest
  laser statement / Credit Balance report, as of a stated date) → **less open credits,
  APPLES TO APPLES only** (owner): a CAM credit (YEC) against CAM, RET (RER)
  against RET, INS (YEI) against INS — never across categories, and only credits
  dated on or before the recon year's Dec 31; a leftover
  stays on account. A credit whose category is unknown (the laser
  statement's undated "Open Credits" total) is shown, not applied — run the
  Credit Balance report first. Only the reconciliation balance posts to
  Skyline as the year-end charge (the unpaid estimates are already on the
  account); the credits to apply go to Tanya as a list beside it.
  GUARDRAILS (owner agreed): the recon section stays the lease's own math
  (share − escrow billed); the open charges and credits sit in a SEPARATE
  "Your account as of <date>" block under it, so the recon stands alone in a
  dispute and a tenant can pay the undisputed part. Every credit the statement
  applies, Tanya applies in Skyline the same week — the statement and the next
  laser statement must agree. A lease that requires an overpayment REFUNDED
  (some nationals) gets a flag on its unit CAM config; its credit is shown,
  never applied.
- **Per-year methodology snapshot.** Retail methodology is currently "current
  state" (the unit page), shared across years. For correct multi-year + mid-year
  close-outs, freeze each recon year's methodology when it closes (like office
  base years) so later edits don't retroactively change a closed year.
