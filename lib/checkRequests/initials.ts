/**
 * Who submitted a check request, as two initials (owner: "if it says
 * M. Jaster just change to MJ and K Henry to KH … for consistency"). Marie's
 * sheets typed the preparer every way; a portal request carries the
 * signed-in person's first name, so the staff who can open the page are
 * mapped to their surnames. DISPLAY only — the stored name is unchanged.
 */
/** Full names of the staff who can open Check Requests — the session only
 *  carries a first name ("Drew"), and the PDF's SUBMITTED BY should name the
 *  person (owner: "should it say submitted by USER not just initials"). */
export const STAFF_NAMES: Record<string, string> = {
  drew: "Drew Winig", marie: "Marie Jaster", harry: "Harry Feldman", greg: "Greg Masciantonio",
  randy: "Randy Lee", alison: "Alison Feldman",
};

/** The submitter as a full name: a lone staff first name becomes the person;
 *  anything else (Marie's sheets, "M. Jaster") is left as keyed. */
export function submitterFullName(raw: string | null | undefined): string {
  const s = (raw ?? "").trim();
  return STAFF_NAMES[s.toLowerCase()] ?? s;
}

const STAFF: Record<string, string> = {
  drew: "DW", marie: "MJ", harry: "HF", greg: "GM", alison: "AF", randy: "RL", admin: "Admin",
};

export function submitterInitials(raw: string | null | undefined): string {
  const s = (raw ?? "").trim();
  if (!s) return "";
  const words = s.replace(/[^A-Za-z'\s.-]/g, " ").split(/[\s.]+/).map((w) => w.replace(/['-]/g, "")).filter(Boolean);
  if (!words.length) return s;
  if (words.length === 1) {
    const w = words[0];
    const known = STAFF[w.toLowerCase()];
    if (known) return known;
    // Already initials: "MJ" stays; three ("JAM", a middle initial) → first + last.
    if (w.length <= 3 && w === w.toUpperCase()) return w.length === 3 ? w[0] + w[2] : w;
    return w.slice(0, 2).toUpperCase();
  }
  return (words[0][0] + words[words.length - 1][0]).toUpperCase();
}
