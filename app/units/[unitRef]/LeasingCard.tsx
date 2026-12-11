"use client";

import { useEffect, useState } from "react";
import { ChevronRight, CircleCheck, Download, Link2, Mail, Phone, TriangleAlert } from "lucide-react";
import { SectionLabel } from "@/app/properties/PropertyDetail";
import type { VacancyLeasing } from "@/lib/leasing/vacancyLoad";

// The vacant suite's LEASING card (owner, 12/2026: "the vacant unit page is
// altered and more geared towards leasing it up"): is it on the website (and
// its flyer), who answers for it, the inquiries it has drawn, what the space
// last earned, and the leasing call the budget makes for it. Read from
// /api/suites/<ref>/leasing; a part the viewer may not see is simply absent.

const ICON = { size: 16, strokeWidth: 1.75, "aria-hidden": true } as const;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="task-row" style={{ display: "grid", gridTemplateColumns: "120px minmax(0, 1fr)", gap: 12, padding: "11px 2px", borderBottom: "1px solid var(--hairline)", alignItems: "baseline" }}>
      <span style={{ fontSize: "var(--fs-13)", color: "var(--muted)", fontWeight: 600 }}>{label}</span>
      <div style={{ fontSize: "var(--fs-14)", color: "var(--text)", minWidth: 0 }}>{children}</div>
    </div>
  );
}

const Meta = ({ children }: { children: React.ReactNode }) => (
  <div style={{ fontSize: "var(--fs-13)", color: "var(--muted)", marginTop: 2 }}>{children}</div>
);

function fmtDate(s: string | null) {
  if (!s) return "—";
  const d = new Date(s.length === 10 ? `${s}T12:00:00` : s);
  return Number.isNaN(d.getTime()) ? s : d.toLocaleDateString("en-US", { month: "numeric", day: "numeric", year: "numeric" });
}
function fmtMonth(m: string) {
  const [y, mo] = m.split("-").map(Number);
  return y && mo ? `${MONTHS[mo - 1]} ${y}` : m;
}

export default function LeasingCard({ unitRef }: { unitRef: string }) {
  const [data, setData] = useState<VacancyLeasing | null>(null);
  const [failed, setFailed] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let alive = true;
    fetch(`/api/suites/${encodeURIComponent(unitRef)}/leasing`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((j) => { if (alive) setData(j); })
      .catch(() => { if (alive) setFailed(true); });
    return () => { alive = false; };
  }, [unitRef]);

  const copy = async (url: string) => {
    try { await navigator.clipboard.writeText(url); setCopied(true); setTimeout(() => setCopied(false), 2500); } catch { /* the link still opens */ }
  };

  const l = data?.listing;
  const b = data?.budget;
  return (
    <div className="card">
      <SectionLabel>Leasing</SectionLabel>
      {failed ? (
        <div style={{ fontSize: "var(--fs-13)", color: "var(--muted)" }}>The leasing details could not be read.</div>
      ) : !data ? (
        <div style={{ fontSize: "var(--fs-13)", color: "var(--muted)" }}>Loading…</div>
      ) : (
        <div>
          {l && (
            <Row label="Website">
              {l.listed && l.url ? (
                <>
                  <span style={{ display: "inline-flex", alignItems: "center", gap: 6, fontWeight: 700, color: "var(--c-067647)" }}>
                    <CircleCheck {...ICON} /> Listed
                  </span>
                  {(l.rate || l.available) && <Meta>{[l.rate, l.available].filter(Boolean).join(" · ")}</Meta>}
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 8 }}>
                    <a className="btn sm" href={l.url} target="_blank" rel="noreferrer">View Listing <ChevronRight {...ICON} /></a>
                    <button type="button" className="btn sm" onClick={() => copy(l.url!)}>
                      {copied ? <><CircleCheck {...ICON} /> Copied</> : <><Link2 {...ICON} /> Copy Link</>}
                    </button>
                    {l.flyerUrl && <a className="btn sm" href={l.flyerUrl} target="_blank" rel="noreferrer"><Download {...ICON} /> Flyer</a>}
                  </div>
                </>
              ) : (
                <>
                  <span style={{ display: "inline-flex", alignItems: "center", gap: 6, fontWeight: 700, color: "var(--c-b54708)" }}>
                    <TriangleAlert {...ICON} /> Not listed
                  </span>
                  <Meta>Not on Available Space — check the rent roll shows it vacant and rentable.</Meta>
                </>
              )}
            </Row>
          )}

          {l?.contactName && (
            <Row label="Leasing contact">
              <div style={{ fontWeight: 700 }}>{l.contactName}</div>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 14, marginTop: 4, fontSize: "var(--fs-13)" }}>
                {l.contactPhone && <a className="text-link" href={`tel:${l.contactPhone}`}><Phone {...ICON} /> {l.contactPhone}</a>}
                {l.contactEmail && <a className="text-link" href={`mailto:${l.contactEmail}`}><Mail {...ICON} /> {l.contactEmail}</a>}
              </div>
            </Row>
          )}

          {data.leads && (
            <Row label="Inquiries">
              {data.leads.count === 0 ? (
                <span style={{ color: "var(--muted)" }}>None yet from the website</span>
              ) : (
                <>
                  <div style={{ fontWeight: 700 }}>{data.leads.count} from the website</div>
                  {data.leads.recent.map((x) => (
                    <Meta key={x.at}>{fmtDate(x.at)} · {x.name}{x.company ? `, ${x.company}` : ""}{x.source ? ` · ${x.source}` : ""}</Meta>
                  ))}
                  <a className="text-link" href="/website-leads" style={{ fontSize: "var(--fs-13)", marginTop: 4, display: "inline-flex", alignItems: "center", gap: 2 }}>
                    All leads <ChevronRight {...ICON} />
                  </a>
                </>
              )}
            </Row>
          )}

          <Row label="Last tenant">
            {data.lastTenant ? (
              <>
                <div style={{ fontWeight: 700 }}>{data.lastTenant.name}</div>
                <Meta>
                  {data.lastTenant.rentPsf != null ? `$${data.lastTenant.rentPsf.toFixed(2)}/SF/yr · ` : ""}
                  {fmtDate(data.lastTenant.leaseFrom)} – {fmtDate(data.lastTenant.leaseTo)} · last on the {fmtMonth(data.lastTenant.lastSeen)} rent roll
                </Meta>
              </>
            ) : (
              <span style={{ color: "var(--muted)" }}>No tenant on any rent roll on file</span>
            )}
          </Row>

          {b && (
            <Row label={`${b.year} budget`}>
              <div style={{ fontWeight: 700 }}>
                {b.kind === "leaseup" ? `Lease-up from ${b.startMonth ? MONTHS[b.startMonth - 1] : "—"}` : b.kind === "hold" ? "Left vacant" : b.kind}
              </div>
              <Meta>
                {[
                  b.rentPsf != null ? `$${b.rentPsf.toFixed(2)}/SF/yr` : b.monthlyRent != null ? `$${Math.round(b.monthlyRent).toLocaleString("en-US")}/mo` : null,
                  b.termYears ? `${Math.round(b.termYears * 12)} mo term` : null,
                  b.tiPsf ? `TI $${b.tiPsf.toFixed(2)}/SF` : null,
                  b.by ? `by ${b.by}` : null,
                ].filter(Boolean).join(" · ") || "No terms keyed"}
              </Meta>
            </Row>
          )}
        </div>
      )}
    </div>
  );
}
