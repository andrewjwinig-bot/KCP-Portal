"use client";

import { useEffect, useState } from "react";
import { isCustomKey, viewerUrl, withSaved, type SavedLayoutMeta, type TestFit } from "@/lib/testfits";
import { downloadTestFitPdf } from "@/lib/testfits/pdf";
import { Download, ExternalLink } from "../../_components/icons";

// A space's LAYOUT OPTIONS (lib/testfits) on its public page — the link Nancy
// sends a prospect: how many people it fits, the furniture layouts as a 3D view
// and a plan, the planner read-only, and the layouts as a PDF.
// A link with `?layout=<key>` opens on that layout — and is the ONLY way a
// CUSTOM layout made on the unit page shows here (its key is unguessable and
// its name may be a prospect's).

export default function SpaceLayouts({ tf: shipped }: { tf: TestFit }) {
  // A layout edited on the unit page shows as edited (its people and pictures).
  const [saved, setSaved] = useState<Record<string, SavedLayoutMeta>>({});
  const [key, setKey] = useState(shipped.layouts[0].key);
  useEffect(() => {
    let want = "";
    try { want = new URLSearchParams(window.location.search).get("layout") ?? ""; } catch { /* no query */ }
    const q = new URLSearchParams({ unit: shipped.unit, meta: "1", ...(isCustomKey(want) ? { layout: want } : {}) });
    fetch(`/api/website/testfit?${q.toString()}`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : { saved: {} })).then((j) => {
        const s = j.saved ?? {};
        setSaved(s);
        if (want && (shipped.layouts.some((l) => l.key === want) || s[want])) setKey(want);
      }).catch(() => {});
  }, [shipped]);
  const tf = withSaved(shipped, saved);
  const [busy, setBusy] = useState(false);
  const l = tf.layouts.find((x) => x.key === key) ?? tf.layouts[0];
  const pdf = async () => { setBusy(true); try { await downloadTestFitPdf(tf, saved); } finally { setBusy(false); } };

  return (
    <div className="sp-card sp-layouts" id="layouts">
      <div className="sp-lay-head">
        <h2 className="sp-h2">Sample layouts</h2>
        {/* No minimum (owner: "really there is no minimum"): up to the most it seats. */}
        <span className="sp-lay-fit">Up to {Math.max(...tf.layouts.map((x) => x.desks))} Employees</span>
      </div>
      <div className="sp-lay-tabs" role="tablist" aria-label="Layouts">
        {tf.layouts.map((x) => (
          <button key={x.key} type="button" role="tab" aria-selected={x.key === l.key} className={x.key === l.key ? "on" : ""} onClick={() => setKey(x.key)}>
            {/* Each option is its head count — never Max / Balanced / Roomy,
                which read as a recommendation (owner, 12/17/26). */}
            <b>{x.desks} {x.desks === 1 ? "Employee" : "Employees"}</b>
          </button>
        ))}
      </div>
      <div className="sp-lay-img">
        {/* ONE way to show a layout (owner, 12/17/26: "its inconsistent how its
            presented … lets pick one and stick with it"): the planner itself,
            read-only, opening on the plan — always the layout as saved, with
            2D / 3D and Walk Through. The title-block sheets stay the PDF's. */}
        <iframe
          key={l.key}
          src={viewerUrl(tf.unit, l.key, { view: true, plan2d: true }) + "&embed=1"}
          title={`${l.name} layout`}
          className="sp-lay-live"
        />
      </div>
      <div className="sp-lay-actions">
        <a className="as-contact-btn primary" href={viewerUrl(tf.unit, l.key, { view: true, plan2d: false })} target="_blank" rel="noreferrer">
          <ExternalLink className="h-4 w-4" /> Explore in 3D
        </a>
        <button type="button" className="as-contact-btn" onClick={pdf} disabled={busy}>
          <Download className="h-4 w-4" /> {busy ? "Building PDF…" : "Download sample layouts (PDF)"}
        </button>
      </div>
      <p className="sp-lay-note">Examples only, to show what the space can hold. We can lay it out any way that suits your team. Dimensions are approximate and should be field verified; furniture is illustrative.</p>
    </div>
  );
}
