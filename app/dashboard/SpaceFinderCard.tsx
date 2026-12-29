"use client";
// Space Finder on Nancy's dashboard (owner, 12/16/26: "add a link to Space
// Finder on Nancy's dashboard"). A prospect calls: type the offices and the
// people, and the Space Finder opens on that search — the vacant suites that
// fit, then the subdivisions that would.

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ChevronRight, Search } from "lucide-react";

const SECTION: React.CSSProperties = { fontSize: "var(--fs-12)", fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.06em", color: "var(--muted)" };

export default function SpaceFinderCard({ order = 0 }: { order?: number }) {
  const router = useRouter();
  const [offices, setOffices] = useState("");
  const [people, setPeople] = useState("");
  const go = () => {
    const q = new URLSearchParams();
    const o = offices.replace(/[^\d]/g, ""), p = people.replace(/[^\d]/g, "");
    if (o) q.set("offices", o);
    if (p) q.set("people", p);
    router.push(`/leasing/space-finder${q.toString() ? `?${q}` : ""}`);
  };
  return (
    <div className="card" style={{ order }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 6 }}>
        <div style={SECTION}>Space Finder</div>
        <a className="text-link" href="/leasing/space-finder" style={{ fontSize: "var(--fs-13)" }}>Open <ChevronRight size={16} strokeWidth={1.75} aria-hidden /></a>
      </div>
      <div className="muted" style={{ fontSize: "var(--fs-13)", marginBottom: 10 }}>
        A prospect calling? Vacant suites that fit, then the ones you could make by subdividing.
      </div>
      <form onSubmit={(e) => { e.preventDefault(); go(); }} style={{ display: "flex", gap: 10, alignItems: "end", flexWrap: "wrap" }}>
        <label style={{ display: "grid", gap: 4, fontSize: "var(--fs-13)", color: "var(--muted)" }}>Private offices
          <input inputMode="numeric" value={offices} onChange={(e) => setOffices(e.target.value)} placeholder="e.g. 4" style={{ width: 110 }} /></label>
        <label style={{ display: "grid", gap: 4, fontSize: "var(--fs-13)", color: "var(--muted)" }}>Employees
          <input inputMode="numeric" value={people} onChange={(e) => setPeople(e.target.value)} placeholder="e.g. 12" style={{ width: 110 }} /></label>
        <button type="submit" className="btn primary"><Search size={16} strokeWidth={1.75} aria-hidden /> Find Space</button>
      </form>
    </div>
  );
}
