"use client";

import PageDrop from "./PageDrop";
import ActionFeedback from "./ActionFeedback";
import { useEffect, useLayoutEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import Sidebar from "./Sidebar";
import GlobalSearch from "./GlobalSearch";
import { useUser } from "./UserProvider";
import { isPathAllowed } from "../../lib/users";
import { applySkin, isSkinReviewer, readSkin } from "./SkinToggle";
import { rememberSkin } from "../../lib/ui/firstPaint";
import TitleTips from "./TitleTips";
import { ScrollSync } from "./ScrollSync";

const useBeforePaintShell = typeof window === "undefined" ? useEffect : useLayoutEffect;

// Routes that render without the portal chrome (no sidebar, no auth gate).
// These are exempt from the site-cookie check in middleware too, so anyone
// can reach them without signing in.
const PUBLIC_PATHS = new Set(["/submit", "/login", "/service", "/reserve"]);

export default function AppShell({ children, website = false }: { children: React.ReactNode; website?: boolean }) {
  const [open, setOpen] = useState(true);
  const [isNarrow, setIsNarrow] = useState(false);
  const sidebarW = isNarrow ? 0 : open ? "var(--sb-w-open)" : 60;
  const pathname = usePathname();
  const router = useRouter();
  const { user, hydrated, loggedInUser } = useUser();
  const [tipsOn, setTipsOn] = useState(false);
  // Public pages render without the internal app chrome (no staff sidebar, no
  // auth gate). The tenant statement/portal links carry their OWN tenant-facing
  // sidebar, so they must never inherit the internal one.
  const isPublic = website || PUBLIC_PATHS.has(pathname) || pathname.startsWith("/statement/") || pathname.startsWith("/portal/") || pathname.startsWith("/investor/") || pathname.startsWith("/credit-apply/") || pathname.startsWith("/budget-review/") || pathname.startsWith("/commissions-review/") || pathname.startsWith("/centers/") || pathname === "/site" || pathname.startsWith("/site/");

  // The new look applies to staff pages only — never the public website,
  // tenant portal or forms, even when a staff member opens one.
  // Every signed-in staff login gets it (classic stays one click away);
  // until we know who is signed in, keep whatever the pre-paint script set.
  // A PUBLIC page never wears the new look — clear it before paint, without
  // waiting for the sign-in check (the server marks <html> for any signed-in
  // request, and a staff member can open a tenant or website page).
  useBeforePaintShell(() => {
    if (isPublic) applySkin("classic", true);
  }, [isPublic]);
  useEffect(() => {
    if (!hydrated) return;
    // Mid sign-in / user switch there is briefly no one signed in: keep the
    // look already on the page rather than flashing classic for a frame. The
    // stored choice is never cleared here — it is the person's, per browser,
    // and the pre-paint script reads it (new look unless "classic").
    if (!loggedInUser && !isPublic) return;
    const skin = readSkin(isSkinReviewer(loggedInUser));
    applySkin(skin, isPublic);
    // Keep the cookie the server draws the first frame from in step with the
    // browser's choice (a "classic" chosen before the cookie existed).
    if (!isPublic) rememberSkin(skin);
    setTipsOn(skin === "studio" && !isPublic);
  }, [isPublic, hydrated, loggedInUser]);

  // Auto-collapse the sidebar to a hidden drawer on narrow viewports.
  useEffect(() => {
    if (typeof window === "undefined") return;
    const mq = window.matchMedia("(max-width: 720px)");
    const apply = () => {
      setIsNarrow(mq.matches);
      if (mq.matches) setOpen(false);
    };
    apply();
    mq.addEventListener("change", apply);
    return () => mq.removeEventListener("change", apply);
  }, []);

  useEffect(() => {
    if (!hydrated || isPublic) return;
    if (!isPathAllowed(user.id, pathname)) {
      router.replace("/dashboard");
    }
  }, [hydrated, pathname, user.id, router, isPublic]);

  // Public pages render raw — no sidebar, no width offset.
  if (isPublic) return <>{children}</>;

  return (
    <div style={{ paddingLeft: sidebarW, transition: "padding-left 0.2s ease", minHeight: "100vh", overflowX: "hidden" }}>
      <TitleTips enabled={tipsOn} />
      <ScrollSync />
      <PageDrop />
      <ActionFeedback />
      {isNarrow && (
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-label="Open menu"
          className="no-print"
          style={{
            position: "fixed", top: 12, left: 12, zIndex: 90,
            width: 40, height: 40, borderRadius: 10,
            background: "var(--card)", border: "1px solid var(--border)",
            boxShadow: "0 2px 10px rgba(2,6,23,0.08)",
            display: "flex", alignItems: "center", justifyContent: "center",
            cursor: "pointer",
          }}
        >
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <line x1="3" y1="6"  x2="21" y2="6" />
            <line x1="3" y1="12" x2="21" y2="12" />
            <line x1="3" y1="18" x2="21" y2="18" />
          </svg>
        </button>
      )}
      {isNarrow && open && (
        <div
          onClick={() => setOpen(false)}
          style={{
            position: "fixed", inset: 0, zIndex: 80,
            background: "rgba(15,23,42,0.45)",
          }}
        />
      )}
      <Sidebar open={open} onToggle={() => setOpen((o) => !o)} />
      <GlobalSearch />
      <div style={{ paddingTop: isNarrow ? 56 : 0 }}>
        {children}
      </div>
    </div>
  );
}
