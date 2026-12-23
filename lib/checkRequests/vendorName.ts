/**
 * A vendor's name as the Check Requests list shows it (owner: "so much
 * variation in this column … make them all title case and try to clean it
 * up"). Marie's sheets and Skyline typed names every way — "LIK MANAGEMENT -
 * CLEARING", "Hyman Korman CO (Castor-5600)", "The Korman Co) Parkwood
 * Professional". DISPLAY ONLY: the stored request and its PDF keep the name
 * as it was keyed; the vendor # beside it is what AvidXchange codes from.
 *
 * - a word typed ALL CAPS or all lower goes to Title Case; a word already
 *   mixed ("McDonald's", "eBay") is left as typed;
 * - known acronyms and entity suffixes stay upper (LIK, LLC, PECO …);
 * - a note in parentheses is dropped, and a stray bracket with it;
 * - small joining words are lower except first.
 */
const UPPER = new Set([
  "LIK", "LLC", "LLP", "LP", "PC", "PA", "NJ", "NY", "USA", "US", "UPS", "PECO", "PGW", "PSEG", "HVAC",
  "JV", "KCP", "SC", "BP", "II", "III", "IV", "ADT", "ATT", "AT&T", "CPA", "IRS", "TD", "PNC", "BMW", "DBA", "MT", "M&T",
]);
const SMALL = new Set(["of", "and", "the", "for", "a", "an", "at", "by", "in", "on", "to", "&"]);

function word(w: string, first: boolean): string {
  const core = w.replace(/[^A-Za-z&]/g, "");
  if (!core) return w; // numbers, punctuation
  if (UPPER.has(core.toUpperCase())) return w.toUpperCase();
  const lower = w.toLowerCase();
  if (!first && SMALL.has(lower)) return lower;
  const mixed = /[a-z]/.test(core) && /[A-Z]/.test(core);
  if (mixed) return w;
  // Title-case each part of a hyphen / slash / dotted join; after an
  // apostrophe only in an O'Brien (one letter before it) — never "Joe'S".
  return lower
    .replace(/(^|[-/.])([a-z])/g, (_, p, c) => p + c.toUpperCase())
    .replace(/^([a-z])'([a-z])/i, (_, a, b) => `${a.toUpperCase()}'${b.toUpperCase()}`);
}

export function vendorDisplayName(raw: string): string {
  let s = (raw ?? "").replace(/\s*\([^)]*\)\s*/g, " ");    // (Castor-5600)
  s = s.replace(/[()]/g, " ").replace(/\s+/g, " ").trim();  // a stray bracket
  s = s.replace(/\s+-\s*|\s*-\s+/g, " - ").replace(/\s+-\s+$/, "");
  if (!s) return (raw ?? "").trim();
  return s.split(" ").map((w, i) => word(w, i === 0)).join(" ");
}
