"use client";
// Space Finder — for Nancy when a prospect calls (owner, 12/16/26: "search by
// # offices, # employees … show her/them spaces that fit their needs … also
// have all the subdivided spaces as well (indicated as subdivisions) … sort
// existing spaces first then show SUBDIVIDE below"). Every vacant office suite
// as it is, then every space of every subdivide study that answers the same
// call (lib/leasing/spaceFinder.ts).

import { Fragment, useEffect, useMemo, useState } from "react";
import { ChevronRight } from "lucide-react";
import { PageHeader } from "@/app/components/PageHeader";
import { MetaLine } from "@/app/components/LastImported";
import { StatusBanner } from "@/app/components/StatusBanner";
import LoadingState from "@/app/components/LoadingState";
import { th, td, thL, tdL } from "@/app/components/tableStyles";
import { matchCandidates, type Candidate } from "@/lib/leasing/spaceFinder";
import { combinedSuites } from "@/lib/testfits/combineNames";

type Data = { candidates: Candidate[]; asOf: string | null; buildings: string[]; studiesWithoutSpaces: { unit: string; name: string }[] };

const n = (v: number | null | undefined) => (v == null ? "—" : v.toLocaleString("en-US"));
const numOrNull = (s: string) => (s.trim() === "" ? null : Math.max(0, Number(s.replace(/[^\d]/g, "")) || 0));

export default function SpaceFinderPage() {
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [offices, setOffices] = useState("");
  const [people, setPeople] = useState("");
  // The dashboard's Space Finder card opens here with ?offices=&people= —
  // read after mount, so the first frame matches the server's.
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    if (q.get("offices")) setOffices(q.get("offices")!);
    if (q.get("people")) setPeople(q.get("people")!);
  }, []);
  const [minSf, setMinSf] = useState("");
  const [maxSf, setMaxSf] = useState("");
  const [building, setBuilding] = useState("");

  useEffect(() => {
    fetch("/api/leasing/space-finder", { cache: "no-store" })
      .then((r) => r.json())
      .then((j) => { if (!j.ok) throw new Error(j.error ?? "Could not load the vacancies."); setData(j); })
      .catch((e) => setError(e instanceof Error ? e.message : String(e)));
  }, []);

  const q = { offices: numOrNull(offices), people: numOrNull(people), minSf: numOrNull(minSf), maxSf: numOrNull(maxSf), building: building || null };
  const found = useMemo(() => (data ? matchCandidates(data.candidates, q) : []), [data, offices, people, minSf, maxSf, building]); // eslint-disable-line react-hooks/exhaustive-deps
  const existing = found.filter((c) => c.kind === "suite");
  const subdivisions = found.filter((c) => c.kind === "subdivision");
  const asked = !!(q.offices || q.people || q.minSf || q.maxSf || q.building);
  const field: React.CSSProperties = { display: "grid", gap: 4, fontSize: "var(--fs-13)", color: "var(--muted)" };

  return (
    <main style={{ display: "grid", gap: 14, gridTemplateColumns: "minmax(0, 1fr)" }}>
      <PageHeader
        title="Space Finder"
        info={<>Every vacant office suite as it is, then every space a saved subdivide study would make — searched by the private offices and people a prospect needs. Offices are counted off each suite&rsquo;s walls; people are the test-fit layouts&rsquo; and the code&rsquo;s limit (SF ÷ 150).</>}
        meta={data ? <MetaLine>
          <span>{data.candidates.filter((c) => c.kind === "suite").length} vacant suites · {data.candidates.filter((c) => c.kind === "subdivision").length} subdivision options</span>
          {data.asOf && <span>Rent roll through {new Date(`${data.asOf.slice(0, 10)}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}</span>}
        </MetaLine> : undefined}
      >
        <div style={{ display: "flex", gap: 12, flexWrap: "wrap", alignItems: "end" }}>
          <label style={field}>Private offices
            <input inputMode="numeric" value={offices} onChange={(e) => setOffices(e.target.value)} placeholder="e.g. 4" style={{ width: 120 }} /></label>
          <label style={field}>Employees
            <input inputMode="numeric" value={people} onChange={(e) => setPeople(e.target.value)} placeholder="e.g. 12" style={{ width: 120 }} /></label>
          <label style={field}>SF from
            <input inputMode="numeric" value={minSf} onChange={(e) => setMinSf(e.target.value)} placeholder="Any" style={{ width: 120 }} /></label>
          <label style={field}>SF to
            <input inputMode="numeric" value={maxSf} onChange={(e) => setMaxSf(e.target.value)} placeholder="Any" style={{ width: 120 }} /></label>
          <label style={field}>Building
            <select value={building} onChange={(e) => setBuilding(e.target.value)} style={{ width: 160 }}>
              <option value="">Any building</option>
              {(data?.buildings ?? []).map((b) => <option key={b} value={b}>{b}</option>)}
            </select></label>
          {asked && <button className="btn" onClick={() => { setOffices(""); setPeople(""); setMinSf(""); setMaxSf(""); setBuilding(""); }}>Clear</button>}
        </div>
      </PageHeader>

      {error && <StatusBanner tone="danger" title="Something went wrong">{error}</StatusBanner>}
      {!data && !error && <LoadingState status="Reading the vacancies" columns={6} rows={8} />}

      {data && (
        <div className="card" style={{ padding: 0 }}>
          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", minWidth: 760 }}>
              <thead><tr>
                <th style={thL}>Space</th><th style={th}>SF</th><th style={th}>Offices</th><th style={th}>Conference</th><th style={th}>Employees</th><th style={thL} />
              </tr></thead>
              <tbody>
                <Band title="Available Now" sub={`${existing.length} ${existing.length === 1 ? "suite" : "suites"}`} />
                {existing.map((c) => <Row key={c.id} c={c} />)}
                {!existing.length && <Empty text={asked ? "No vacant suite fits as it is." : "No vacant suites."} />}
                <Band title="By Subdividing" sub={`${subdivisions.length} ${subdivisions.length === 1 ? "option" : "options"} from saved subdivide studies`} />
                {subdivisions.map((c) => <Row key={c.id} c={c} />)}
                {!subdivisions.length && <Empty text={data.candidates.some((c) => c.kind === "subdivision") ? "No subdivision option fits." : "No subdivide studies saved yet — make one on a suite's Unit page (the Space card's Subdivide)."} />}
              </tbody>
            </table>
          </div>
          {data.studiesWithoutSpaces.length > 0 && (
            <div className="muted" style={{ padding: "10px 18px 14px", fontSize: "var(--fs-13)" }}>
              {data.studiesWithoutSpaces.length} {data.studiesWithoutSpaces.length === 1 ? "study was" : "studies were"} saved before the Space Finder and will list once opened on its unit page ({data.studiesWithoutSpaces.map((s) => `${s.unit} · ${s.name}`).join(", ")}).
            </div>
          )}
        </div>
      )}
    </main>
  );
}

function Band({ title, sub }: { title: string; sub: string }) {
  return (
    <tr style={{ background: "var(--tint-brand-bg, rgba(11,74,125,0.07))" }}>
      <td colSpan={6} style={{ ...tdL, fontWeight: 800 }}>{title} <span className="muted" style={{ fontWeight: 500, fontSize: "var(--fs-12)" }}>· {sub}</span></td>
    </tr>
  );
}

function Empty({ text }: { text: string }) {
  return <tr><td colSpan={6} className="muted" style={{ ...tdL, fontSize: "var(--fs-13)" }}>{text}</td></tr>;
}

function Row({ c }: { c: Candidate }) {
  const fits = c.fitsMin != null && c.fitsMax != null
    ? `${c.fitsMin === c.fitsMax ? c.fitsMin : `${c.fitsMin}–${c.fitsMax}`} · code ${c.codeMax}`
    : `Up to ${c.codeMax}`;
  return (
    <Fragment>
      <tr className="task-row" style={{ borderTop: "1px solid var(--hairline)" }}>
        <td style={{ ...tdL, whiteSpace: "normal" }}>
          <span style={{ fontWeight: 600 }}>{c.building} · {c.name}</span>
          <div className="muted" style={{ fontSize: "var(--fs-12)" }}>
            <code>{c.unit}</code>
            {c.kind === "subdivision" ? <> · {c.combines?.length ? `Combination of ${combinedSuites([c.unit, ...c.combines])}` : `Subdivision of Suite ${c.unit.split("-").slice(1).join("-")}`} · {c.studyName}{c.entries === 0 ? <span style={{ color: "var(--c-b42318, #B42318)" }}> · No entry yet</span> : null}</> : null}
          </div>
        </td>
        <td style={td}>{n(c.sf)}{c.kind === "subdivision" ? <div className="muted" style={{ fontSize: "var(--fs-12)" }}>RSF · {n(c.usable)} usable</div> : null}</td>
        <td style={{ ...td, fontWeight: 600 }}>{c.offices == null ? <span className="muted" style={{ fontWeight: 400 }}>No plan yet</span> : n(c.offices)}</td>
        <td style={td}>{c.meeting == null ? "—" : n(c.meeting)}</td>
        <td style={td}>{fits}</td>
        <td style={tdL}><a className="text-link" href={c.href}>Open <ChevronRight size={16} strokeWidth={1.75} aria-hidden /></a></td>
      </tr>
    </Fragment>
  );
}
