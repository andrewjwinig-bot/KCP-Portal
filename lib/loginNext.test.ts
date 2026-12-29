import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { safeNext, loginDestination } from "./loginNext";

const approval = "/cam-recon/interim?property=3640&unitRef=3640-105&year=2026&asOf=6";

describe("sign-in keeps an emailed link", () => {
  it("the middleware hands /login the query string, not just the path", () => {
    const src = readFileSync(join(__dirname, "..", "middleware.ts"), "utf8");
    expect(src).toMatch(/searchParams\.set\("next", pathname \+ req\.nextUrl\.search\)/);
  });
  it("a record link survives even the day's first sign-in", () => {
    expect(loginDestination(approval, true)).toBe(approval);
    expect(loginDestination("/rentroll", true)).toBe("/dashboard");
    expect(loginDestination("/rentroll", false)).toBe("/rentroll");
  });
  it("never redirects off the site", () => {
    expect(safeNext("https://evil.example")).toBe("/dashboard");
    expect(safeNext("//evil.example")).toBe("/dashboard");
    expect(safeNext("/\\evil.example")).toBe("/dashboard");
    expect(safeNext(null)).toBe("/dashboard");
    expect(safeNext(approval)).toBe(approval);
  });
});

describe("every link in a portal email opens its page, even on the day's first sign-in", async () => {
  const { fromEmail, portalEmail } = await import("./email/portalEmail");
  it("marks the link and keeps any query or #fragment", () => {
    expect(fromEmail("/tenant-statements/notices")).toBe("/tenant-statements/notices?from=email");
    expect(fromEmail("/bank-rec?period=2026-11")).toBe("/bank-rec?period=2026-11&from=email");
    expect(fromEmail("/units/4080-105#layouts")).toBe("/units/4080-105?from=email#layouts");
    expect(fromEmail("/x?from=email")).toBe("/x?from=email");
  });
  it("so Greg's Review and send notices lands on Tenant Notices", () => {
    const m = portalEmail({ subject: "s", eyebrow: "e", title: "t", rows: [], link: { label: "Review and send", path: "/tenant-statements/notices" } });
    const href = m.html.match(/href="https?:\/\/[^"/]+(\/tenant-statements\/notices[^"]*)"/)?.[1] ?? "";
    expect(loginDestination(href.replace(/&amp;/g, "&"), true)).toBe("/tenant-statements/notices?from=email");
  });
});
