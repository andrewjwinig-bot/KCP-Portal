"use client";

// Drafts — the pages still being finished (lib/drafts.ts), off their sidebar
// groups until they are done. A landing page like the Report Center: each row
// opens the page; a person sees only the drafts they can open.

import { useMemo } from "react";
import { ChevronRight } from "lucide-react";
import { PageHeader } from "@/app/components/PageHeader";
import { useUser } from "@/app/components/UserProvider";
import { isPathAllowed } from "@/lib/users";
import { DRAFT_PAGES } from "@/lib/drafts";

export default function DraftsPage() {
  const { user } = useUser();
  const mine = useMemo(() => DRAFT_PAGES.filter((d) => isPathAllowed(user.id, d.href)), [user.id]);

  return (
    <main style={{ display: "flex", flexDirection: "column", gap: 14, maxWidth: 1100, width: "100%" }}>
      <PageHeader title="Drafts"
        info={<>Pages still being finished. They work, but their figures and emails are still being checked — once one is done it moves back to its place in the sidebar.</>} />

      <div className="card">
        {mine.map((d) => (
          <a key={d.href} href={d.href} className="task-row" style={{ display: "flex", alignItems: "center", gap: 14, padding: "11px 2px", borderBottom: "1px solid var(--hairline)", textDecoration: "none", color: "var(--text)" }}>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontWeight: 600, fontSize: "var(--fs-14)" }}>{d.label}</div>
              <div className="muted" style={{ fontSize: "var(--fs-13)", marginTop: 2 }}>{d.description}</div>
            </div>
            <span className="muted" style={{ fontSize: "var(--fs-13)", whiteSpace: "nowrap" }}>{d.status}</span>
            <ChevronRight size={16} strokeWidth={1.75} aria-hidden />
          </a>
        ))}
        {!mine.length && <div className="muted" style={{ padding: 12 }}>No draft pages for you right now.</div>}
      </div>
    </main>
  );
}
