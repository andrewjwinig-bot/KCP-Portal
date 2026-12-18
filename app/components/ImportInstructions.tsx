import { StatusBanner } from "@/app/components/StatusBanner";
import { ChevronRight } from "lucide-react";
// Skyline steps shown alongside a Skyline hand-off. Two directions:
//   variant "charges" (default) — pushing CAM/RET charges INTO Skyline (the
//     year-end + estimate exports). `stop` adds the prominent "stop the current
//     charges first" warning so tenants aren't double-charged.
//   variant "statements" — pulling the tenant Statement report OUT of Skyline
//     for the monthly statement import.

const LABEL: React.CSSProperties = {
  fontSize: "var(--fs-11)", fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.06em", color: "var(--muted)",
};

export function ImportInstructions({ stop, variant = "charges" }: { stop?: boolean; variant?: "charges" | "statements" | "budget-rent" | "credit-balance" }) {
  // variant "budget-rent" — pulling next year's SCHEDULED rent out of Skyline
  // for the budget. The two warnings are not decoration: both were handwritten
  // notes in the margin of the 2026 workbook, which is to say both have
  // already gone wrong once and neither checked itself.
  if (variant === "budget-rent") {
    return (
      <div style={{ marginTop: 14 }}>
        <div style={LABEL}>Skyline Export Steps</div>
        <ol style={{ margin: "8px 0 0", paddingLeft: 18, fontSize: "var(--fs-12-5)", color: "var(--muted)", lineHeight: 1.7 }}>
          <li>
            Skyline → <strong>General Ledger</strong> <ChevronRight size={16} strokeWidth={1.75} aria-hidden style={{ verticalAlign: "-3px", flexShrink: 0 }} /> <strong>G/L Information</strong> <ChevronRight size={16} strokeWidth={1.75} aria-hidden style={{ verticalAlign: "-3px", flexShrink: 0 }} /> <strong>Budget Rent Increase Calculation</strong>.
            <div style={{ fontSize: "var(--fs-12)", marginTop: 2 }}>
              This report — not the rent roll. The rent roll carries <em>today&rsquo;s</em> rate, so it cannot know a step that has not happened yet; this one carries the scheduled charge for every month of the budget year.
            </div>
          </li>
          <li>Run it for <strong>every</strong> centre in the group, then export to Excel.</li>
          <li>
            Upload the file here as it comes out.
            <div style={{ fontSize: "var(--fs-12)", marginTop: 2 }}>
              If you paste it into another workbook first, <strong>convert Charge Amount to a number</strong> — Skyline pastes it as text, and text sums to zero.
              You do not need to here: the importer reads text amounts, and says so when it cannot read one.
            </div>
          </li>
          <li>
            <strong>Check the coverage line after importing.</strong>
            <div style={{ fontSize: "var(--fs-12)", marginTop: 2 }}>
              The export can quietly leave a centre out — the 2026 workbook was missing 1100 and 1500 and it was caught by eye. The importer names any centre it did not receive, and any unit whose rent came through blank.
            </div>
          </li>
        </ol>
      </div>
    );
  }

  // variant "credit-balance" — Skyline's Delinquency / Aging Report run for ALL
  // occupants (owner, 12/18/26): every tenant's open charges and credits,
  // itemized, for the notices, Receipt Reconciliation and Open Credits.
  if (variant === "credit-balance") {
    const step = <ChevronRight size={16} strokeWidth={1.75} aria-hidden style={{ verticalAlign: "-3px", flexShrink: 0 }} />;
    return (
      <div style={{ marginTop: 14 }}>
        <div style={LABEL}>Skyline Export Steps</div>
        <ol style={{ margin: "8px 0 0", paddingLeft: 18, fontSize: "var(--fs-12-5)", color: "var(--muted)", lineHeight: 1.7 }}>
          <li>Skyline <ChevronRight size={16} strokeWidth={1.75} aria-hidden style={{ verticalAlign: "-3px", flexShrink: 0 }} /> <strong>Property Management</strong> {step} <strong>Reports</strong> {step} <strong>Financial Reports</strong> {step} <strong>Delinquency / Aging</strong>.</li>
          <li>When it opens, set <strong>Occupant Type</strong> to <strong>Current</strong>, <strong>Occupants to Include</strong> to <strong>All</strong>, <strong>Form of History</strong> to <strong>Detail</strong> and <strong>Report Date</strong> to today. All lists every tenant&rsquo;s open charges and credits in one report; Detail itemizes each with its date. Then hit <strong>Preview</strong>.</li>
          <li>Once it has run: <strong>Export</strong> {step} the third option from the top, <strong>Microsoft Excel (97-2003) (.xls)</strong>, and save.</li>
          <li>Upload the .xls here <strong>unmodified</strong>. Every charge and credit comes in with its description and date, and every tenant is checked against the balance Skyline printed.</li>
        </ol>
      </div>
    );
  }

  if (variant === "statements") {
    return (
      <div style={{ marginTop: 14 }}>
        <div style={LABEL}>Skyline Export Steps</div>
        <ol style={{ margin: "8px 0 0", paddingLeft: 18, fontSize: "var(--fs-12-5)", color: "var(--muted)", lineHeight: 1.7 }}>
          <li>Use the <strong>Laser Statement PDFs</strong> Tanya saves each month (in Billings and Statements, under the month, Laser Statements), or run Skyline&rsquo;s Laser Statement to <strong>Excel</strong>.</li>
          <li>Upload them here <strong>as saved</strong> — select every PDF in the folder at once. Each tenant is checked against the Total Amount Due Skyline printed.</li>
          <li>Each file merges into the same month; a tenant in two files keeps the later one. A one-tenant re-run updates only that tenant.</li>
          <li>Nothing to publish: once <strong>every tenant ties out</strong> (their charges add up to the balance Skyline printed), the month goes to the tenant portal on its own. A tenant that doesn&rsquo;t carries a <strong>REVIEW</strong> pill and holds the month back — re-run and re-import that tenant to clear it.</li>
        </ol>
      </div>
    );
  }
  return (
    <div style={{ marginTop: 14 }}>
      <div style={LABEL}>Skyline Import Steps</div>
      {stop && (
        <StatusBanner compact tone="danger" style={{ marginTop: 8 }} title="Stop the current year’s charges before importing">
          Otherwise tenants are double-charged. Property Management → Additional Functions → Universal Charges → Stop CAM, INS &amp; RET.
        </StatusBanner>
      )}
      <ol style={{ margin: "8px 0 0", paddingLeft: 18, fontSize: "var(--fs-12-5)", color: "var(--muted)", lineHeight: 1.7 }}>
        <li>Paste values into a blank workbook — <strong>do not paste headers</strong>.</li>
        <li>Clear all blank or $0 rows once pasted.</li>
        {stop && <li><strong style={{ color: "var(--c-b91c1c)" }}>Stop the current year&rsquo;s charges</strong> (Universal Charges → Stop CAM, INS &amp; RET) so they aren&rsquo;t charged twice.</li>}
        <li>Upload new data — Skyline → Other Modules → Data Import → <strong>Unit Charges → Tenant Monthly Charges</strong>. Report Destination: <strong>Screen</strong>.</li>
      </ol>
    </div>
  );
}
