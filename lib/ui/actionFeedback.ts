// BUTTONS SAY WHAT HAPPENED (owner, 12/2026: "its good when theres something
// happening like download, sending, copying, saving etc"). ActionFeedback
// (app/components/) watches the button that was just pressed: while the
// requests it started are out it reads as working, and when they come back it
// says, in one word, what was done. This file decides that word — pure, so it
// is pinned by its test.

export type ActionOutcome = {
  /** Any request it started failed (a 4xx / 5xx, or no answer). */
  failed: boolean;
  /** It wrote something — a POST / PUT / PATCH / DELETE came back ok. */
  wrote: boolean;
  /** A file came back (Content-Disposition: attachment) or was saved by the page. */
  file: boolean;
  /** Something was copied to the clipboard. */
  copied: boolean;
};

/** The one word a button reads for a moment after it finished — or null to
 *  say nothing (a plain read, or a failure the page reports itself). */
export function doneWord(o: ActionOutcome, buttonText: string): string | null {
  if (o.failed) return null;
  if (o.copied) return "Copied";
  if (o.file) return "Downloaded";
  if (!o.wrote) return null;
  const t = buttonText.toLowerCase();
  if (/\b(send|resend|email|mail)\b/.test(t)) return "Sent";
  if (/\b(import|upload|pull)\b/.test(t)) return "Imported";
  if (/\b(delete|remove|revoke|clear|discard)\b/.test(t)) return "Done";
  if (/\b(publish)\b/.test(t)) return "Published";
  return "Saved";
}

/** A request the watcher counts: the portal's own API only — never the
 *  page's own navigation, a CDN asset or an outside site. */
export function countsAsAction(url: string, origin: string): boolean {
  try {
    const u = new URL(url, origin);
    return u.origin === origin && u.pathname.startsWith("/api/");
  } catch {
    return false;
  }
}
