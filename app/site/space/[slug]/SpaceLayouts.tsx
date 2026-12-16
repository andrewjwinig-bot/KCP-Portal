"use client";

import { useEffect, useState } from "react";
import { capacityText, imagePath, isCustomKey, pictureStamp, picturesStale, rsfPerDesk, viewerUrl, withSaved, type SavedLayoutMeta, type TestFit } from "@/lib/testfits";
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
  const [view, setView] = useState<"3d" | "2d">("2d");
  const [busy, setBusy] = useState(false);
  const l = tf.layouts.find((x) => x.key === key) ?? tf.layouts[0];
  const pdf = async () => { setBusy(true); try { await downloadTestFitPdf(tf, saved); } finally { setBusy(false); } };

  return (
    <div className="sp-card sp-layouts" id="layouts">
      <div className="sp-lay-head">
        <h2 className="sp-h2">Layout options</h2>
        <span className="sp-lay-fit">{capacityText(tf)}</span>
      </div>
      <div className="sp-lay-tabs" role="tablist" aria-label="Layouts">
        {tf.layouts.map((x) => (
          <button key={x.key} type="button" role="tab" aria-selected={x.key === l.key} className={x.key === l.key ? "on" : ""} onClick={() => setKey(x.key)}>
            <b>{x.name}</b><span>{x.desks} {x.desks === 1 ? "Employee" : "Employees"}</span>
          </button>
        ))}
      </div>
      <p className="sp-lay-sum">{l.summary} · {rsfPerDesk(tf, l).toLocaleString("en-US")} SF/Employee</p>
      <div className="sp-lay-img">
        {picturesStale(saved[l.key]) ? (
          // A layout saved before the pictures were taken the way they are
          // now (picturesStale) — cropped, or dark — is drawn LIVE until its
          // unit page re-shoots them.
          <iframe
            key={`${l.key}-${view}`}
            src={viewerUrl(tf.unit, l.key, { view: true, plan2d: view === "2d" }) + "&embed=1"}
            title={`${l.name} layout, ${view === "3d" ? "3D view" : "plan"}`}
            className="sp-lay-live"
          />
        ) : (
          <img src={imagePath(tf.unit, l.key, view, pictureStamp(saved[l.key]))} alt={`${l.name} layout, ${view === "3d" ? "3D view" : "plan"}`} />
        )}
        {!picturesStale(saved[l.key]) && <div className="sp-lay-switch">
          <button type="button" className={view === "3d" ? "on" : ""} onClick={() => setView("3d")}>3D</button>
          <button type="button" className={view === "2d" ? "on" : ""} onClick={() => setView("2d")}>Plan</button>
        </div>}
      </div>
      <div className="sp-lay-actions">
        <a className="as-contact-btn primary" href={viewerUrl(tf.unit, l.key, { view: true, plan2d: false })} target="_blank" rel="noreferrer">
          <ExternalLink className="h-4 w-4" /> Explore in 3D
        </a>
        <button type="button" className="as-contact-btn" onClick={pdf} disabled={busy}>
          <Download className="h-4 w-4" /> {busy ? "Building PDF…" : "Download layouts (PDF)"}
        </button>
      </div>
      <p className="sp-lay-note">Conceptual layouts for discussion. Dimensions are approximate and should be field verified; furniture is illustrative. We can lay the space out for your team.</p>
    </div>
  );
}
