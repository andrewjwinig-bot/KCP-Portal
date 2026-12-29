"use client";
// WHY ARE YOU DISMISSING THIS? (owner, 12/2026). A dismissal is one tap on a
// reason — the list in `DISMISS_REASONS` — with an optional note. The reasons
// are kept with the dismissal and read in bulk, so a wrong flag is fixed by
// its RULE instead of one at a time.
//
// Render-prop: `children(open)` draws the trigger; `open(e)` places the menu
// at the clicked element (portal, fixed, clamped inside the window, like
// InfoPopover).

import { useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { DISMISS_REASONS, type DismissReasonId } from "@/lib/financials/operating-statements/dismissReasons";

const WIDTH = 300;
const MARGIN = 12;

export function DismissReasonPicker({ children, onPick, title = "Why dismiss it?" }: {
  children: (open: (e: React.MouseEvent<HTMLElement>) => void) => React.ReactNode;
  onPick: (reason: DismissReasonId, note: string) => void;
  title?: string;
}) {
  const [anchor, setAnchor] = useState<DOMRect | null>(null);
  const [note, setNote] = useState("");
  const panel = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ top: number; left: number; width: number } | null>(null);

  useLayoutEffect(() => {
    if (!anchor) { setPos(null); return; }
    const vw = window.innerWidth, vh = window.innerHeight;
    const width = Math.min(WIDTH, vw - MARGIN * 2);
    const left = Math.max(MARGIN, Math.min(anchor.right - width, vw - width - MARGIN));
    const h = panel.current?.offsetHeight ?? 0;
    let top = anchor.bottom + 6;
    if (h && top + h > vh - MARGIN && anchor.top - 6 - h >= MARGIN) top = anchor.top - 6 - h;
    setPos({ top, left, width });
  }, [anchor]);

  const close = () => { setAnchor(null); setNote(""); };
  const open = (e: React.MouseEvent<HTMLElement>) => { e.stopPropagation(); setAnchor(e.currentTarget.getBoundingClientRect()); };

  return (
    <>
      {children(open)}
      {anchor && typeof document !== "undefined" && createPortal(
        <>
          <div onClick={close} style={{ position: "fixed", inset: 0, zIndex: 1100 }} />
          <div ref={panel} role="dialog" aria-label={title}
            style={{ position: "fixed", top: pos?.top ?? -9999, left: pos?.left ?? -9999, width: pos?.width ?? WIDTH, zIndex: 1101, background: "var(--card)", border: "1px solid var(--border)", borderRadius: 12, padding: 12, boxShadow: "var(--shadow-pop, 0 10px 30px rgba(0,0,0,0.15))" }}>
            <div style={{ fontWeight: 700, fontSize: "var(--fs-14)", marginBottom: 8 }}>{title}</div>
            <div style={{ display: "flex", flexDirection: "column" }}>
              {DISMISS_REASONS.map((r) => (
                <button key={r.id} type="button" className="task-row"
                  onClick={() => { onPick(r.id, note.trim()); close(); }}
                  style={{ textAlign: "left", background: "none", border: "none", borderBottom: "1px solid var(--hairline)", padding: "9px 2px", cursor: "pointer", fontFamily: "inherit", color: "var(--text)" }}>
                  <div style={{ fontWeight: 600, fontSize: "var(--fs-14)" }}>{r.label}</div>
                  <div className="muted" style={{ fontSize: "var(--fs-12)" }}>{r.hint}</div>
                </button>
              ))}
            </div>
            <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Note (optional) — e.g. Liberty pays from escrow"
              style={{ width: "100%", marginTop: 10 }} />
          </div>
        </>,
        document.body,
      )}
    </>
  );
}
