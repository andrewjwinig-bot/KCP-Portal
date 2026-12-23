"use client";
import type { ReactNode } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import { STEP_LABEL } from "./stepStyles";

/**
 * ONE section heading for the master budget page (owner, 12/17/26: "make sure
 * the section headers are consistent like how revenues is out of the card but
 * CAM Estimates by Tenant is inside the box"). The heading sits OUTSIDE its
 * card — a chapter break in the page — with an optional chevron (collapsed
 * sections show a one-line `summary` beside the title), an (i), a `status`
 * slot (e.g. the estimates' sign-off) and the actions on the right.
 */
export function SectionHead({ title, open, onToggle, info, summary, status, actions, id }: {
  title: ReactNode;
  /** Omit (with onToggle) for a section that does not collapse. */
  open?: boolean;
  onToggle?: () => void;
  info?: ReactNode;
  /** One muted line shown while collapsed. */
  summary?: ReactNode;
  status?: ReactNode;
  actions?: ReactNode;
  id?: string;
}) {
  const collapsible = !!onToggle;
  const label = <span style={STEP_LABEL}>{title}</span>;
  return (
    <div id={id} style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", marginTop: 6, minHeight: 36 }}>
      {collapsible ? (
        <button type="button" onClick={onToggle} aria-expanded={open}
          style={{ display: "inline-flex", alignItems: "center", gap: 8, background: "none", border: 0, padding: 0, cursor: "pointer", color: "inherit" }}>
          {open ? <ChevronDown size={20} strokeWidth={1.75} aria-hidden /> : <ChevronRight size={20} strokeWidth={1.75} aria-hidden />}
          {label}
        </button>
      ) : label}
      {info}
      {(!collapsible || !open) && summary && <span className="muted small">{summary}</span>}
      {status}
      <span style={{ flex: 1 }} />
      {actions && <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>{actions}</div>}
    </div>
  );
}
