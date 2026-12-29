"use client";

// LOADING THE ESTIMATES INTO SKYLINE — the steps, on the page itself (owner,
// 12/23/26: "add these instructions to the ESTIMATES page"). Stop this year's
// charges, import next year's, confirm. The screens and settings are Skyline's
// own: Universal Charges as the team ran it in 2019 (and as it looks today),
// Data Import from Anton's Korman training. Open until every property shown is
// imported, then folded to its heading.

import { useState } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import { StatusBanner } from "@/app/components/StatusBanner";

const icon = { size: 16, strokeWidth: 1.75, "aria-hidden": true } as const;

/** A Skyline menu path: Property Mgmt > Additional Functions > … */
function Path({ parts }: { parts: string[] }) {
  return (
    <strong>
      {parts.map((p, i) => (
        <span key={p}>{i > 0 && <ChevronRight {...icon} style={{ verticalAlign: "-3px", margin: "0 2px", color: "var(--muted)" }} />}{p}</span>
      ))}
    </strong>
  );
}

/** The fields to set on a Skyline screen, label then value. */
function Settings({ rows }: { rows: [string, React.ReactNode][] }) {
  return (
    <div style={{ display: "grid", gridTemplateColumns: "auto minmax(0, 1fr)", columnGap: 14, margin: "6px 0 2px" }}>
      {rows.map(([k, v]) => (
        <div key={k} style={{ display: "contents" }}>
          <span className="muted" style={{ padding: "4px 0", borderBottom: "1px solid var(--hairline)" }}>{k}</span>
          <span style={{ padding: "4px 0", borderBottom: "1px solid var(--hairline)", fontWeight: 600 }}>{v}</span>
        </div>
      ))}
    </div>
  );
}

function Part({ n, title, children }: { n: number; title: string; children: React.ReactNode }) {
  return (
    <div style={{ minWidth: 0 }}>
      <div style={{ fontSize: 16, fontWeight: 700, marginBottom: 6 }}>{n}. {title}</div>
      <ol style={{ margin: 0, paddingLeft: 20, display: "grid", gap: 8 }}>{children}</ol>
    </div>
  );
}

export function SkylineLoadSteps({ year, totals, done }: {
  /** The budget year being imported. */
  year: number;
  /** Rows in the master import and what they add to a month — null while the
   *  page is still rebuilding them from the budgets. */
  totals: { charges: number; monthly: number } | null;
  /** Every property shown is already imported. */
  done: boolean;
}) {
  const [picked, setPicked] = useState<boolean | null>(null);
  const open = picked ?? !done;
  const check = totals
    ? `${totals.charges} charges, $${totals.monthly.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} a month`
    : "every charge in the file";
  return (
    <section className="card">
      <button type="button" onClick={() => setPicked(!open)} aria-expanded={open}
        style={{ display: "flex", alignItems: "center", gap: 8, width: "100%", border: 0, background: "none", padding: 0, cursor: "pointer", color: "var(--text)", font: "inherit", textAlign: "left" }}>
        {open ? <ChevronDown size={20} strokeWidth={1.75} aria-hidden /> : <ChevronRight size={20} strokeWidth={1.75} aria-hidden />}
        <span style={{ fontSize: 17, fontWeight: 700 }}>How to Load the {year} Estimates into Skyline</span>
      </button>
      {open && (
        <div style={{ display: "grid", gap: 16, marginTop: 14, fontSize: 15, lineHeight: 1.5 }}>
          <StatusBanner compact tone="warning" icon="clock" title={`Stop the ${year - 1} charges before importing ${year}`}>
            An import only adds charges, it never replaces them. Skip the stop and tenants are billed for both years. Wait until December&rsquo;s charges have posted, and back up Skyline first.
          </StatusBanner>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 320px), 1fr))", gap: 24 }}>
            <Part n={1} title={`Stop the ${year - 1} Charges`}>
              <li>Open <Path parts={["Property Mgmt", "Additional Functions", "Universal Charges"]} />.</li>
              <li>Set the screen, leaving everything else as it is:
                <Settings rows={[
                  ["Group Name", "The property group, or None and pick units"],
                  ["Occupant Type", "Current"],
                  ["Do You Wish to", "Stop Recurring Charges"],
                  ["Charge Code", "CAM"],
                  ["Start Date", "Earliest"],
                  ["Stop Date", `12/31/${year - 1}`],
                  ["Report Destination", "Preview"],
                ]} />
              </li>
              <li>Preview. Every line should be the right code, a {year - 1} amount and a 12/31/{year - 1} stop date, with no tenant missing. The stop can miss a charge that was entered by hand, so compare against the rent roll and stop any it missed on the tenant&rsquo;s own charge schedule. Then accept.</li>
              <li>Repeat for <strong>INS</strong> and <strong>RET</strong>, and for each property group.</li>
            </Part>
            <Part n={2} title={`Import the ${year} Charges`}>
              <li>On this page: Export, Master Skyline import (.xlsx). Don&rsquo;t add a header row or move a column: the unit must stay in column A. Vacant suites are left out, and so is a tenant who starts later in the year: add their charges in Skyline when the lease begins.</li>
              <li>Open <Path parts={["Other Modules", "Data Import", "Unit Charges"]} />.</li>
              <li>Choose the saved Tenant Monthly setup. If it is gone, number the fields: Seq. Num. 1, Charge Code 2, Description 3, Freq. 4, Start Date 5, Stop Date 6, Amount 7. Leave Charge Type blank. The unit is not on the screen: Skyline reads it from column A.</li>
              <li>Save, then set:
                <Settings rows={[
                  ["Import File Type", "Excel"],
                  ["File to Import From", "The master import"],
                  ["Duplicate Records", "Ignore"],
                  ["Property Number", "Leave blank"],
                  ["Report Destination", "Screen"],
                ]} />
              </li>
              <li>The Good Records report should list <strong>{check}</strong>, with no exceptions. Only then answer Yes to import, and only once: a second import bills everyone twice.</li>
              <li>If Skyline crashes, export the unit charges (step 3) to see whether any {year} charges got in before you try again. Then import from another computer: the file is usually not the problem.</li>
            </Part>
            <Part n={3} title="Confirm It Worked">
              <li>Open <Path parts={["Other Modules", "Data Export", "Unit Charges"]} /> and export current occupants to Excel, earliest to latest dates.</li>
              <li>No {year - 1} CAM, INS or RET line should have a blank stop date.</li>
              <li>Each tenant should have one {year} line per charge, starting 1/1/{year}.</li>
              <li>Before the January statements go out, look through them for a CAM, INS or RET charge that isn&rsquo;t labelled {year}, or one billed twice. An old charge with a different description is easy to miss.</li>
              <li>Import the January {year} rent roll on the Rent Roll page. Each property here then reads &ldquo;in Skyline&rdquo;.</li>
            </Part>
          </div>
        </div>
      )}
    </section>
  );
}
