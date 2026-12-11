"use client";

import { useState } from "react";
import { CircleCheck, Download, ExternalLink, Link2, Users } from "lucide-react";
import { SectionLabel } from "@/app/properties/PropertyDetail";
import { StatusBanner } from "@/app/components/StatusBanner";
import { canonicalUrl } from "@/lib/site/seo";
import { spacePath } from "@/lib/site/spaces";
import { capacityText, imagePath, rsfPerDesk, spaceSlugFor, viewerUrl, type TestFit } from "@/lib/testfits";
import { downloadTestFitPdf } from "@/lib/testfits/pdf";

// The unit page's TEST-FIT card (lib/testfits): how many people the vacant
// suite fits and its 2–3 furniture layouts — open one in 3D, copy the space
// page link to send a prospect (it shows the same layouts, read-only), or
// download them as a PDF. Shown only for a suite that has test-fits.

const ICON = { size: 16, strokeWidth: 1.75, "aria-hidden": true } as const;

export default function TestFitCard({ tf }: { tf: TestFit }) {
  const [key, setKey] = useState(tf.layouts[0].key);
  const [view, setView] = useState<"3d" | "2d">("3d");
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const l = tf.layouts.find((x) => x.key === key) ?? tf.layouts[0];
  const prospectUrl = canonicalUrl(spacePath({ id: spaceSlugFor(tf.unit) }));

  const copy = async () => {
    setError(null);
    try {
      await navigator.clipboard.writeText(prospectUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      setError(`Copy didn't work in this browser — the link is ${prospectUrl}`);
    }
  };
  const pdf = async () => {
    setBusy(true); setError(null);
    try { await downloadTestFitPdf(tf); } catch (e) { setError(e instanceof Error ? e.message : "The PDF could not be built."); }
    finally { setBusy(false); }
  };

  return (
    <div className="card">
      <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
        <SectionLabel>Test-Fit</SectionLabel>
        <span style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: "var(--fs-14)", fontWeight: 700, color: "var(--text)" }}>
          <Users {...ICON} /> {capacityText(tf)}
        </span>
      </div>

      {error && <StatusBanner compact tone="danger" style={{ margin: "0 0 8px" }} title={error} />}

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 340px), 1fr))", gap: 18, alignItems: "start" }}>
        <div>
          {tf.layouts.map((x) => {
            const on = x.key === l.key;
            return (
              <button key={x.key} type="button" className="task-row" onClick={() => setKey(x.key)} aria-pressed={on}
                style={{
                  display: "grid", gridTemplateColumns: "1fr auto", gap: 8, width: "100%", textAlign: "left",
                  padding: "11px 2px", border: 0, borderBottom: "1px solid var(--hairline)", background: "none", cursor: "pointer",
                }}>
                <span>
                  <span style={{ display: "block", fontSize: "var(--fs-14)", fontWeight: 700, color: on ? "var(--brand)" : "var(--text)" }}>{x.name}</span>
                  <span style={{ display: "block", fontSize: "var(--fs-13)", color: "var(--muted)" }}>{x.summary}</span>
                </span>
                <span style={{ textAlign: "right", whiteSpace: "nowrap" }}>
                  <span style={{ display: "block", fontSize: "var(--fs-14)", fontWeight: 700, color: "var(--text)" }}>{x.desks} people</span>
                  <span style={{ display: "block", fontSize: "var(--fs-13)", color: "var(--muted)" }}>{rsfPerDesk(tf, x)} RSF each</span>
                </span>
              </button>
            );
          })}
          <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 12 }}>
            <a className="btn sm" href={viewerUrl(tf.unit, l.key)} target="_blank" rel="noreferrer"><ExternalLink {...ICON} /> Open in 3D</a>
            <button type="button" className="btn sm" onClick={copy}>
              {copied ? <><CircleCheck {...ICON} /> Link Copied</> : <><Link2 {...ICON} /> Copy Prospect Link</>}
            </button>
            <button type="button" className="btn sm" onClick={pdf} disabled={busy}><Download {...ICON} /> {busy ? "Building PDF…" : "Layouts PDF"}</button>
          </div>
          <div style={{ fontSize: "var(--fs-13)", color: "var(--muted)", marginTop: 8 }}>
            {tf.rsf.toLocaleString("en-US")} RSF · {tf.usableSf.toLocaleString("en-US")} SF inside the walls · conceptual, field verify
          </div>
        </div>

        <div>
          <a href={viewerUrl(tf.unit, l.key, { plan2d: view === "2d" })} target="_blank" rel="noreferrer" aria-label={`Open ${l.name} in the planner`}>
            <img src={imagePath(tf.unit, l.key, view)} alt={`${tf.label}, ${l.name} layout`}
              style={{ width: "100%", maxHeight: 380, objectFit: "contain", display: "block", borderRadius: 10, border: "1px solid var(--border)" }} />
          </a>
          <div style={{ display: "flex", justifyContent: "flex-end", marginTop: 6 }}>
            <button type="button" className="text-link" style={{ background: "none", border: 0, cursor: "pointer", padding: 0 }}
              onClick={() => setView(view === "3d" ? "2d" : "3d")}>
              {view === "3d" ? "Show the plan" : "Show 3D"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
