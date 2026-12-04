"use client";
// Randy's research list, on his dashboard (owner: "give him insight on his
// page of things to research/fix"). Reads the LAST Flags to Investigate sweep
// (`snapshot=1` — never a fresh sweep on every load): how many known errors
// are left to fix, the properties carrying them, the first few items with why
// they are flagged, and the printed list. To Look At comes after.
import { useEffect, useState } from "react";
import Link from "next/link";
import { ChevronRight, CircleCheck, Download, Wrench } from "lucide-react";
import { byProperty, type FlagItem } from "@/lib/financials/operating-statements/flagTier";

type Marks = Record<string, { by: string; at: string }>;

const PAGE = "/financials/operating-statements/review";

export default function FlagsToFixCard() {
  const year = new Date().getFullYear();
  const [items, setItems] = useState<FlagItem[] | null>(null);
  const [marks, setMarks] = useState<Marks>({});
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    fetch(`/api/financials/operating-statements/review?snapshot=1&year=${year}`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((j) => { setItems(j.items ?? []); setMarks(j.marks ?? {}); })
      .catch(() => setFailed(true));
  }, [year]);
  if (failed) return null;

  const fix = (items ?? []).filter((i) => i.tier === "fix");
  const open = fix.filter((i) => !marks[i.id]);
  const look = (items ?? []).filter((i) => i.tier === "look").length;
  const groups = byProperty(open);
  const top = open.slice(0, 5);

  return (
    <section className="card" style={{ display: "grid", gap: 12, padding: "18px 22px" }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          <Wrench size={24} strokeWidth={1.75} style={{ color: open.length ? "var(--c-b42318, #B42318)" : "var(--c-067647)" }} />
          <div>
            <div style={{ fontSize: 17, fontWeight: 800 }}>To Fix &amp; To Research</div>
            <div style={{ color: "var(--muted)", fontSize: "var(--fs-14)" }}>
              {items == null ? "Loading…" : <>
                {open.length} known error{open.length === 1 ? "" : "s"} to fix{groups.length ? ` across ${groups.length} propert${groups.length === 1 ? "y" : "ies"}` : ""}
                {fix.length - open.length ? ` · ${fix.length - open.length} marked fixed` : ""} · {look} to look at
              </>}
            </div>
          </div>
        </div>
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
          <a className="btn" style={{ textDecoration: "none" }} target="_blank" rel="noreferrer"
            href={`/api/financials/operating-statements/review/checklist?year=${year}&format=pdf&tiers=fix&snapshot=1`}>
            <Download size={16} strokeWidth={1.75} /> Print List
          </a>
          <Link className="btn primary" style={{ textDecoration: "none" }} href={PAGE}>Open Flags</Link>
        </div>
      </div>
      {items != null && (open.length ? (
        <div>
          {top.map((it) => (
            <div key={it.id} className="task-row" style={{ padding: "11px 2px", borderBottom: "1px solid var(--hairline)", display: "grid", gap: 2 }}>
              <div style={{ display: "flex", justifyContent: "space-between", gap: 12 }}>
                <span style={{ fontWeight: 700 }}>{it.propertyCode} · {it.line}{it.monthLabel ? ` · ${it.monthLabel}` : ""}</span>
                {it.amount ? <span style={{ fontWeight: 700, fontVariantNumeric: "tabular-nums" }}>${Math.round(Math.abs(it.amount)).toLocaleString("en-US")}</span> : null}
              </div>
              <div style={{ fontSize: "var(--fs-13-5)", color: "var(--muted)" }}>{it.why}</div>
            </div>
          ))}
          {open.length > top.length && (
            <Link href={PAGE} className="text-link" style={{ display: "inline-flex", alignItems: "center", gap: 4, marginTop: 10, fontSize: "var(--fs-14)" }}>
              {open.length - top.length} more to fix <ChevronRight size={16} strokeWidth={1.75} />
            </Link>
          )}
        </div>
      ) : (
        <div style={{ fontSize: "var(--fs-14)", color: "var(--muted)", display: "flex", alignItems: "center", gap: 6 }}>
          <CircleCheck size={16} strokeWidth={1.75} style={{ color: "var(--c-067647)" }} />
          No known errors left to fix — {look ? `${look} item${look === 1 ? "" : "s"} to look at on Flags to Investigate` : "nothing to look at either"}
        </div>
      ))}
    </section>
  );
}
