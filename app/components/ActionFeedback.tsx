"use client";
// BUTTONS SAY WHAT HAPPENED (owner, 12/2026: "its good when theres something
// happening like download, sending, copying, saving etc"). Mounted ONCE in
// AppShell, so every `.btn` in the portal gets it with nothing added per page:
//
//  - the button just pressed is remembered for a moment;
//  - the portal API requests it starts (`/api/…`, see countsAsAction) are
//    counted against it, and while any is still out after a beat it carries
//    `data-working` — its icon keeps moving (globals.css);
//  - when they are all back it reads, for a moment, what was done
//    (`data-done` — "Saved", "Sent", "Downloaded", "Copied"; doneWord), or
//    shakes once if one failed (`data-failed`) — the page says what went wrong;
//  - copying (navigator.clipboard) and a file the page saves itself (a
//    programmatic <a download> click) count too.
//
// A click inside a `[data-action-root]` (the Export menu) is credited to that
// root's own button. Only state attributes are set — never the page's props —
// so React keeps rendering the button as before. Nothing here changes what a
// button does.
import { useEffect } from "react";
import { countsAsAction, doneWord, type ActionOutcome } from "@/lib/ui/actionFeedback";

type Session = ActionOutcome & {
  el: HTMLElement;
  pending: number;
  last: number;
  busyTimer?: number;
  endTimer?: number;
};

/** How long after a press (or the last request of its run) a new request
 *  still belongs to it — a send that fires its requests one after another
 *  stays one action. */
const ATTRIBUTE_MS = 450;
/** A request answered faster than this never shows as working. */
const BUSY_AFTER_MS = 220;
const DONE_MS = 1600;
const FAILED_MS = 900;

let lastPress: { el: HTMLElement; at: number } | null = null;
let current: Session | null = null;

function ownerOf(target: EventTarget | null): HTMLElement | null {
  if (!(target instanceof Element)) return null;
  const root = target.closest("[data-action-root]");
  if (root) return root.querySelector<HTMLElement>(".btn");
  const btn = target.closest<HTMLElement>(".btn");
  if (!btn || btn.hasAttribute("disabled") || btn.getAttribute("aria-disabled") === "true") return null;
  // A link that only goes to another page is navigation, not an action.
  if (btn instanceof HTMLAnchorElement && btn.href && !btn.hasAttribute("download") && !btn.pathname.startsWith("/api/")) return null;
  return btn;
}

function now() { return performance.now(); }

function textOf(el: HTMLElement): string {
  return `${el.getAttribute("aria-label") ?? ""} ${el.getAttribute("data-tip") ?? ""} ${el.textContent ?? ""}`;
}

function sessionFor(): Session | null {
  const t = now();
  // A fresh press starts its own action, even while another is still running.
  const fresh = lastPress && lastPress.el.isConnected && t - lastPress.at < ATTRIBUTE_MS;
  if (!fresh && current && current.el.isConnected && (current.pending > 0 || t - current.last < ATTRIBUTE_MS)) {
    current.last = t;
    return current;
  }
  if (fresh && lastPress) {
    if (current && current.el === lastPress.el && current.pending > 0) { current.last = t; lastPress = null; return current; }
    const el = lastPress.el;
    clear(el);
    current = { el, pending: 0, last: t, failed: false, wrote: false, file: false, copied: false };
    lastPress = null;
    return current;
  }
  return null;
}

function clear(el: HTMLElement) {
  el.removeAttribute("data-working");
  el.removeAttribute("data-done");
  el.removeAttribute("data-done-compact");
  el.removeAttribute("data-failed");
}

function flash(el: HTMLElement, word: string) {
  clear(el);
  el.setAttribute("data-done", word);
  // An icon-only button has no room for the word — just the tick.
  if (el.getBoundingClientRect().width < 72) el.setAttribute("data-done-compact", "");
  window.setTimeout(() => {
    if (el.getAttribute("data-done") === word) { el.removeAttribute("data-done"); el.removeAttribute("data-done-compact"); }
  }, DONE_MS);
}

function settle(s: Session) {
  window.clearTimeout(s.endTimer);
  // Wait a beat: a run that fires its next request right after this one is
  // still the same action.
  s.endTimer = window.setTimeout(() => {
    if (s.pending > 0) return;
    window.clearTimeout(s.busyTimer);
    s.el.removeAttribute("data-working");
    if (current === s) current = null;
    if (s.failed) {
      clear(s.el);
      s.el.setAttribute("data-failed", "");
      window.setTimeout(() => s.el.removeAttribute("data-failed"), FAILED_MS);
      return;
    }
    const word = doneWord(s, textOf(s.el));
    if (word) flash(s.el, word);
  }, 260);
}

function startRequest(s: Session) {
  s.pending += 1;
  window.clearTimeout(s.endTimer);
  if (!s.busyTimer) {
    s.busyTimer = window.setTimeout(() => {
      if (s.pending > 0) { s.el.removeAttribute("data-done"); s.el.setAttribute("data-working", ""); }
    }, BUSY_AFTER_MS);
  }
}

function endRequest(s: Session, outcome: { ok: boolean; write: boolean; file: boolean }) {
  s.pending = Math.max(0, s.pending - 1);
  s.last = now();
  if (!outcome.ok) s.failed = true;
  else {
    if (outcome.write) s.wrote = true;
    if (outcome.file) s.file = true;
  }
  if (s.pending === 0) settle(s);
}

/** Copy / a page-saved file: credited straight to the button just pressed. */
function instant(kind: "copied" | "file") {
  const t = now();
  const el = current?.el.isConnected && (current.pending > 0 || t - current.last < 4000)
    ? current.el
    : lastPress && lastPress.el.isConnected && t - lastPress.at < 4000 ? lastPress.el : null;
  if (!el) return;
  if (current && current.el === el) {
    current[kind] = true;
    if (current.pending === 0) settle(current);
    return;
  }
  flash(el, kind === "copied" ? "Copied" : "Downloaded");
}

let installed = false;

export function installActionFeedback() {
  if (installed || typeof window === "undefined") return;
  installed = true;

  document.addEventListener("click", (e) => {
    const el = ownerOf(e.target);
    if (!el) return;
    lastPress = { el, at: now() };
    // A menu link that is itself a download (an Export item pointing at
    // /api/…) has no request we can watch — the browser takes it.
    const a = e.target instanceof Element ? e.target.closest("a") : null;
    if (a && a.closest("[data-action-root]") && a.pathname?.startsWith("/api/")) {
      window.setTimeout(() => flash(el, "Downloaded"), 350);
    }
  }, true);

  const origFetch = window.fetch.bind(window);
  window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    const method = (init?.method ?? (input instanceof Request ? input.method : "GET")).toUpperCase();
    const s = countsAsAction(url, window.location.origin) ? sessionFor() : null;
    if (!s) return origFetch(input, init);
    startRequest(s);
    try {
      const res = await origFetch(input, init);
      const cd = res.headers.get("content-disposition") ?? "";
      endRequest(s, { ok: res.ok, write: method !== "GET" && method !== "HEAD", file: res.ok && /attachment/i.test(cd) });
      return res;
    } catch (err) {
      endRequest(s, { ok: false, write: false, file: false });
      throw err;
    }
  };

  const clip = navigator.clipboard;
  if (clip) {
    for (const name of ["writeText", "write"] as const) {
      const orig = clip[name]?.bind(clip) as ((...a: unknown[]) => Promise<void>) | undefined;
      if (!orig) continue;
      try {
        Object.defineProperty(clip, name, {
          configurable: true,
          value: async (...args: unknown[]) => { await orig(...args); instant("copied"); },
        });
      } catch { /* a browser that will not let it be wrapped just goes without */ }
    }
  }

  const origClick = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function (this: HTMLAnchorElement) {
    if (this.hasAttribute("download")) instant("file");
    return origClick.call(this);
  };
}

export default function ActionFeedback() {
  useEffect(() => { installActionFeedback(); }, []);
  return null;
}
