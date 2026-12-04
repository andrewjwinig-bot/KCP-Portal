"use client";

// THE PORTFOLIO LIST — every open item across every property, in one table,
// tier by tier (owner: "the flags to investigate could also be portfolio-wide
// too for the known errors … a list for randy to fix every identified error").
// A band per property, then each item: what and when, WHY it is flagged and
// WHAT TO DO in words, the dollars, a tick for "fixed" and the way to its
// statement. A tick strikes the row through with who and when; the row only
// leaves the list when the next GL import clears the error itself.

import { Fragment } from "react";
import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { RoundCheck } from "@/app/components/RoundCheck";
import { th, td, thL, tdL } from "@/app/components/tableStyles";
import { byProperty, KIND_LABEL, TIER_HELP, type FlagItem, type FlagTier } from "@/lib/financials/operating-statements/flagTier";

export type FixMarks = Record<string, { by: string; at: string }>;

const money = (n: number) => `$${Math.round(Math.abs(n)).toLocaleString("en-US")}`;
const when = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "America/New_York" });

export function FixList({ items, tier, year, marks, busy, onMark }: {
  /** "top" = the ranked short list, given already in order, one table. */
  items: FlagItem[]; tier: FlagTier | "top"; year: number; marks: FixMarks; busy: Set<string>;
  /** Present when the viewer may tick items fixed. */
  onMark?: (id: string, fixed: boolean) => void;
}) {
  const ranked = tier === "top";
  const list = ranked ? items : items.filter((i) => i.tier === tier);
  const groups = ranked
    ? [{ propertyKey: "top", propertyCode: "", propertyName: "", items: list, amount: 0 }]
    : byProperty(list);
  const kindColor = (it: FlagItem) => it.tier === "fix" ? "var(--c-b42318, #B42318)" : "var(--c-b54708, #B54708)";
  if (!list.length) {
    return (
      <div className="card" style={{ padding: 18 }}>
        <span style={{ fontWeight: 700, color: "var(--c-067647, #067647)" }}>{tier === "fix" ? "No known errors to fix." : ranked ? "Nothing that needs your time." : "Nothing to look at."}</span>
        {!ranked && <span className="muted" style={{ marginLeft: 8 }}>{TIER_HELP[tier]}</span>}
      </div>
    );
  }
  return (
    <div className="card" style={{ padding: 0, overflowX: "auto" }}>
      <table style={{ width: "100%", borderCollapse: "collapse", minWidth: 900 }}>
        <thead>
          <tr>
            {onMark && <th style={{ ...thL, width: 44 }} aria-label="Fixed" />}
            <th style={thL}>Line</th>
            <th style={thL}>Why it&rsquo;s flagged · what to do</th>
            <th style={th}>Amount</th>
            <th style={th} />
          </tr>
        </thead>
        <tbody>
          {groups.map((g, gi) => {
            const done = g.items.filter((i) => marks[i.id]).length;
            return (
              <Fragment key={g.propertyKey}>
                {!ranked && <tr style={{ background: "var(--tint-brand-bg, rgba(11,74,125,0.07))", borderTop: gi ? "2px solid var(--border)" : "none" }}>
                  <td colSpan={onMark ? 5 : 4} style={{ ...tdL, paddingTop: 10, paddingBottom: 10 }}>
                    <span style={{ fontWeight: 800 }}>{g.propertyCode} · {g.propertyName}</span>
                    <span className="muted" style={{ fontSize: "var(--fs-12)", marginLeft: 10 }}>
                      {g.items.length} {tier === "fix" ? "to fix" : "to look at"}{done ? ` · ${done} marked fixed` : ""}
                    </span>
                  </td>
                </tr>}
                {g.items.map((it) => {
                  const mark = marks[it.id];
                  const href = it.period
                    ? `/financials/operating-statements?key=${encodeURIComponent(it.propertyKey)}&year=${year}&period=${it.period}`
                    : `/financials/operating-statements?key=${encodeURIComponent(it.propertyKey)}&year=${year}`;
                  return (
                    <tr key={it.id} style={{ borderTop: "1px solid var(--hairline)", verticalAlign: "top", opacity: mark ? 0.55 : 1 }}>
                      {onMark && (
                        <td style={{ ...tdL, paddingTop: 12 }}>
                          <RoundCheck done={!!mark} label={mark ? "Mark not fixed" : "Mark fixed"}
                            onToggle={() => !busy.has(it.id) && onMark(it.id, !mark)} />
                        </td>
                      )}
                      <td style={{ ...tdL, whiteSpace: "normal", minWidth: 170 }}>
                        {ranked && <div style={{ fontWeight: 800, fontSize: "var(--fs-12-5)" }}>{it.propertyCode} · {it.propertyName}</div>}
                        <div style={{ fontWeight: 700, textDecoration: mark ? "line-through" : "none" }}>{it.line}</div>
                        <div className="muted" style={{ fontSize: "var(--fs-12)" }}>{[it.monthLabel, it.section].filter(Boolean).join(" · ")}</div>
                        <div style={{ fontSize: "var(--fs-11)", fontWeight: 700, letterSpacing: "0.04em", textTransform: "uppercase", color: kindColor(it), marginTop: 3 }}>{KIND_LABEL[it.kind]}</div>
                      </td>
                      <td style={{ ...tdL, whiteSpace: "normal", maxWidth: 620, lineHeight: 1.45, fontSize: "var(--fs-13-5)" }}>
                        <div>{it.why}</div>
                        <div style={{ color: "var(--brand)", marginTop: 4 }}><b>To do:</b> {it.todo}</div>
                        {it.note && it.kind !== "verdict" && (
                          <div className="muted" style={{ marginTop: 4, fontSize: "var(--fs-12-5)" }}>
                            <b>{it.noteSource === "user" ? "Note" : "Auto-explain"}:</b> {it.note}
                          </div>
                        )}
                        {mark && (
                          <div style={{ marginTop: 4, fontSize: "var(--fs-12)", color: "var(--c-067647, #067647)", fontWeight: 700 }}>
                            Marked fixed by {mark.by}, {when(mark.at)} · drops off once the GL is re-imported
                          </div>
                        )}
                      </td>
                      <td style={{ ...td, fontWeight: 700 }}>{it.amount ? money(it.amount) : "—"}</td>
                      <td style={{ ...td, whiteSpace: "nowrap" }}>
                        <Link href={href} className="text-link" style={{ fontSize: "var(--fs-12-5)" }}>
                          Statement <ChevronRight size={16} strokeWidth={1.75} aria-hidden style={{ verticalAlign: "-3px" }} />
                        </Link>
                      </td>
                    </tr>
                  );
                })}
              </Fragment>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
