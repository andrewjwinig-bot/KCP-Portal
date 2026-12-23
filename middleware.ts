import { NextResponse, type NextRequest } from "next/server";
import { HISTORY_COOKIE, verifyHistoryToken } from "./lib/history-auth";
import { SITE_COOKIE, verifySiteTokenFull } from "./lib/site-auth";
import { ALL_USERS, authorizeRequest, isPathAllowed, type UserId } from "./lib/users";
import { websiteRoute } from "./lib/hostRoutes";

// Two layers:
//  - Site auth (SITE_PASSWORD / SITE_AUTH_SECRET): gates every page + API
//    except the login route itself, redirecting to /login when missing.
//  - Admin auth (HISTORY_PASSWORD / HISTORY_AUTH_SECRET): keeps the existing
//    elevated gates on payroll / history / generation endpoints.
//
// If the SITE env vars aren't set, site auth is treated as not configured and
// pages stay open (useful for local dev without a password).
export const config = {
  // Catch everything except static asset routes and the public endpoints.
  // EVERY public entry ends at a path boundary ("statement/", "api/tenants/
  // lookup") — the list is matched by PREFIX, and "api/statement" once also
  // matched /api/statements (the credit-card statements) and "api/tenants" the
  // internal /api/tenants/past archive, so both answered with no login.
  // Pinned by middleware.test.ts.
  matcher: [
    "/((?!_next/static|_next/image|_next/data|favicon.ico|robots\\.txt|sitemap\\.xml|images|quick-links/|login|submit|service|reserve|centers|office-works(?:/|$)|site(?:/|$)|api/website/|statement/|portal/|investor/|credit-apply/|api/credit-apply/|budget-review/|api/budget-review/|commissions-review/|api/commissions-review/|api/statement/|api/portal/|api/investor/|api/site/login|api/site/logout|api/maintenance/inbound|api/maintenance/submit|api/tenants/lookup|api/tenants/companies|api/reservations/submit|api/reservations/tenants|api/leasing-inquiry|api/center-image|api/commissions/avidbill-quarter|api/cron/weekly-tasks|api/cron/moveout-closeouts|api/cron/allocated-send|api/cron/cash-position|api/cron/quarterly-cam|api/cron/not-posted|api/cron/advances|api/cron/payroll-funding|api/cron/credit-summary|api/cron/tenant-notices|api/cron/uo|api/cron/backup|api/data-audit(?:/?$)).*)",
    // The website domains (lib/hostRoutes.ts): EVERY request, so a portal
    // page the line above leaves public (/login, /submit…) is never served
    // there. A new website host goes in this regex AND in hostRoutes.ts.
    // ANCHORED: unanchored it would also match portal.kormancommercial.com
    // and run the login check on the portal's public token pages.
    {
      source: "/((?!_next/static|_next/image).*)",
      has: [{ type: "host", value: "^(www\\.)?(kormancommercial\\.com|theofficeworks\\.(com|net)|brookwoodshoppingcenter\\.com|brookwood-shopping\\.com|parkwoodshoppingcenter\\.com|graysferryshoppingcenter\\.com)$" }],
    },
  ],
};

// Admin-only paths: viewing/managing saved payroll snapshots. The compute
// endpoints used by Payroll Invoicer (/api/parse-payroll, /api/allocation,
// /api/generate-all, /api/generate-pdf) are read-only / one-shot and sit
// behind site auth + per-user nav-key access — no extra admin gate so
// Harry can run his payroll without sharing the admin password.
const ADMIN_PATH_PREFIXES = [
  "/history",
  "/api/periods",
  "/audit",
  "/api/audit",
  // Managing who is REQUIRED to use 2FA is admin-only. Enrolling your own 2FA
  // (/security, the rest of /api/2fa) is self-service for every signed-in user.
  "/api/2fa/required",
  // Clearing SOMEONE ELSE's 2FA (lost phone) is admin-only.
  "/api/2fa/reset",
  // Issuing someone a one-time password is admin-only; changing your OWN
  // (/api/site/password) is self-service.
  "/api/site/password/reset",
  // Creating / revoking the read-only DATA AUDIT key is admin-only.
  "/api/site/audit-key",
];

function isAdminPath(pathname: string): boolean {
  return ADMIN_PATH_PREFIXES.some((p) => pathname === p || pathname.startsWith(p + "/"));
}

export async function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;
  let signedInUser: string | null = null;

  // ── Public website domains ──────────────────────────────────────────
  // kormancommercial.com serves the rebuilt company site (/site) and the
  // Office Works domain its page — public, no login (lib/hostRoutes.ts).
  const website = websiteRoute(req.headers.get("host"), pathname);
  if (website?.kind === "pass") return NextResponse.next();
  if (website?.kind === "notFound") return new NextResponse("Not found", { status: 404, headers: { "content-type": "text/plain" } });
  if (website?.kind === "rewrite") {
    const url = req.nextUrl.clone();
    url.pathname = website.path;
    return NextResponse.rewrite(url);
  }

  // ── Cross-site writes ───────────────────────────────────────────────
  // A change (POST / PUT / PATCH / DELETE) to the portal's API must come from
  // the portal's own pages. The session cookie is SameSite=Lax, which the
  // website (same site: kormancommercial.com) and any page that tricks a
  // browser could otherwise ride on (security audit 11/2026). A browser sends
  // Origin on every cross-origin write; server-to-server calls (Vercel cron,
  // Blob upload callbacks, Postmark) send none and are not affected.
  if (pathname.startsWith("/api/") && !["GET", "HEAD", "OPTIONS"].includes(req.method.toUpperCase())) {
    const origin = req.headers.get("origin");
    if (origin) {
      const hosts = [req.headers.get("host"), req.headers.get("x-forwarded-host"), req.nextUrl.host].filter(Boolean);
      let from = "";
      try { from = new URL(origin).host; } catch { /* "null" or malformed */ }
      if (!from || !hosts.includes(from)) {
        return NextResponse.json({ error: "Cross-site request refused." }, { status: 403 });
      }
    }
  }

  // ── Site-wide auth ──────────────────────────────────────────────────
  const sitePassword = process.env.SITE_PASSWORD;
  const siteSecret = process.env.SITE_AUTH_SECRET;
  // Fail closed on any deployed (Vercel) environment when auth isn't
  // configured — a financial app should never serve open on a public URL,
  // including preview deployments. Local dev (no VERCEL env) stays open.
  if (!(sitePassword && siteSecret) && process.env.VERCEL) {
    const msg = "Site authentication is not configured (SITE_PASSWORD / SITE_AUTH_SECRET).";
    return pathname.startsWith("/api/")
      ? NextResponse.json({ error: msg }, { status: 503 })
      : new NextResponse(msg, { status: 503, headers: { "content-type": "text/plain" } });
  }
  if (sitePassword && siteSecret) {
    const siteToken = req.cookies.get(SITE_COOKIE)?.value;
    const full = await verifySiteTokenFull(siteToken, siteSecret);
    if (!full) {
      if (pathname.startsWith("/api/")) {
        return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
      }
      const url = req.nextUrl.clone();
      url.pathname = "/login";
      // Keep the query string: an emailed link names its record there (the
      // move-out approval link is /cam-recon/interim?property=…&unitRef=…),
      // and a sign-in that kept only the path landed on an empty page.
      url.search = "";
      url.searchParams.set("next", pathname + req.nextUrl.search);
      return NextResponse.redirect(url);
    }
    const siteUser = full.userId;
    signedInUser = siteUser;

    // ── Forced 2FA enrollment ─────────────────────────────────────────
    // An enroll-pending session may only reach the 2FA setup page + its APIs
    // (and logout / the status checks the shell needs). Everything else is
    // funneled to /security until enrollment completes.
    // A ONE-TIME password (an admin reset) is confined the same way until the
    // person chooses their own on /security (`/api/site/password`).
    if (full.enrollPending || full.passwordPending) {
      const allowed = pathname.startsWith("/security") || pathname.startsWith("/api/2fa")
        || pathname === "/api/site/password"
        || pathname === "/api/site/logout" || pathname === "/api/site/status" || pathname === "/api/history/status";
      if (!allowed) {
        if (pathname.startsWith("/api/")) {
          return NextResponse.json({ error: full.passwordPending ? "Choose your own password first" : "Two-factor setup required" }, { status: 403 });
        }
        const url = req.nextUrl.clone();
        url.pathname = "/security";
        url.search = "";
        return NextResponse.redirect(url);
      }
    }
    // ── Per-user authorization (server-side) ──────────────────────────
    // The signed cookie carries the real logged-in user; enforce their page
    // access + sensitive-API access here (not just client-side in AppShell).
    // Switchers (admin/drew/alison) keep broad access via their own profile.
    if (!(ALL_USERS as readonly string[]).includes(siteUser) || !authorizeRequest(siteUser as UserId, pathname, req.method)) {
      if (pathname.startsWith("/api/")) {
        return NextResponse.json({ error: "Forbidden" }, { status: 403 });
      }
      const url = req.nextUrl.clone();
      url.pathname = "/dashboard";
      url.search = "";
      return NextResponse.redirect(url);
    }
  }

  // ── Admin auth for elevated paths ───────────────────────────────────
  if (isAdminPath(pathname)) {
    // Always allow the admin login screen + its API; site auth above already
    // gated whether you can reach them.
    if (pathname === "/history/login" || pathname.startsWith("/api/history/")) {
      return NextResponse.next();
    }
    // The pay-period COLLECTION (save one, list their names and totals) belongs
    // to whoever runs the Payroll Invoicer ("/") — Harry. It sat behind the
    // admin password, so his Save failed, the dashboard's Payroll row read
    // "Nothing saved yet" and the Payroll Report import never ticked. A saved
    // period's full detail (/api/periods/<id>) stays admin-only.
    if (pathname === "/api/periods" && signedInUser && (ALL_USERS as readonly string[]).includes(signedInUser)
      && isPathAllowed(signedInUser as UserId, "/")) {
      return NextResponse.next();
    }
    const adminSecret = process.env.HISTORY_AUTH_SECRET;
    if (!adminSecret) {
      return NextResponse.json(
        { error: "Admin auth not configured: set HISTORY_PASSWORD and HISTORY_AUTH_SECRET env vars." },
        { status: 503 },
      );
    }
    const adminToken = req.cookies.get(HISTORY_COOKIE)?.value;
    const adminOk = await verifyHistoryToken(adminToken, adminSecret);
    if (!adminOk) {
      if (pathname.startsWith("/api/")) {
        return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
      }
      const url = req.nextUrl.clone();
      url.pathname = "/history/login";
      url.searchParams.set("next", pathname);
      return NextResponse.redirect(url);
    }
  }

  return NextResponse.next();
}
