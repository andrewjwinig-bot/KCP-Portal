---
name: property-exception
description: Add a per-property or per-tenant exception to the KCP Portal's checks (cash basis, lender pays taxes from escrow, billed quarterly, gross leases, not imported monthly, quarterly land statements). Use when the owner says a property or tenant works differently and a flag or figure is wrong because of it.
---

# Add a property / tenant exception

The owner's explanations ("8200 is cash basis", "Liberty pays Bensalem's taxes",
"Wawa is billed quarterly") are FACTS about a property. Each belongs in ONE named
list, read by every check — never an `if (code === "8200")` inside a check.

Existing lists — add to one before making a new one:

| Fact | List | File |
|---|---|---|
| Cash basis — revenue only when paid, no billing check | `CASH_BASIS_PROPERTIES` | `lib/financials/operating-statements/rentCheckRun.ts` |
| Taxes paid by the lender from escrow — no tax bill check | `TAXES_PAID_FROM_ESCROW` | `lib/financials/operating-statements/billCalendarLoad.ts` |
| Tenant billed by the quarter off its own CAM rec | `QUARTERLY_BILLINGS` | `lib/cam/retail/quarterly.ts` |
| All tenants gross — no recovery estimates | `ALL_GROSS_PROPERTIES` | `lib/financials/budgets/grossProperties.ts` |
| Not imported monthly | `NOT_IMPORTED_MONTHLY` | `lib/financials/operating-statements/mappingStore.ts` |
| Imported quarterly (land) | `QUARTERLY_STATEMENTS` | `lib/financials/operating-statements/postingSchedule.ts` |
| Vacancy kept off the website | `WEBSITE_HIDDEN_UNITS` | `lib/interplex/spaces.ts` |

Steps:
1. Confirm the fact with the owner's own words and say it back in one line.
2. Add the entry with a comment quoting the owner and the date.
3. Add a test that the check now leaves that property / tenant alone — and still checks the others.
4. If it changes what gets flagged, bump `REVIEW_RULES_VERSION` (`flagStore.ts`).
5. Note it in CLAUDE.md next to the rule it changes; PR + merge.
