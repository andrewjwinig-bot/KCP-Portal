// SUITE TEST-FITS — furniture layouts for a VACANT office suite, to show a
// prospect how many people fit and what the space could look like (owner,
// 12/2026: "embed this into the unit info page … see how many employees fit
// here and what maybe 2-3 layout options could be … if nancy is showing a
// space or sending the floorplan she can show it with a few options"). Vacancies
// only, so there is NO seating: no people, teams or desk assignments — just the
// rooms and the furniture blocked out (owner: "more just blocking out the
// seating and furniture").
//
// PILOT: one suite (4080-208) until it has been used on a real showing; then
// the vacant suites, then a "how many people?" matcher on Available Space.
//
// Each LAYOUT is its OWN plan file (public/site/testfits/<unit>/<key>.json),
// never a scenario of one plan. EVERY LAYOUT KEEPS THE SUITE'S EXISTING WALLS
// (owner: "dont build new offices or add walls … thats obviously a big
// expense") — only furniture moves, so the rooms are the same in each file.
// The densest layout is held TO CODE: no more people than the suite's RSF ÷
// 150, the 2018 IBC business occupant load factor PA follows. The plan was built from the
// suite's architect PDF (walls to scale, 1/16" = 1'-0"), the layouts placed and
// checked in the planner (no overlaps, nothing through a wall or a door). Each
// has a 2D and a 3D image rendered from the same file, for the card, the space
// page and the PDF. `desks` is the planner's own count of workstations,
// private-office chairs and the reception desk.
//
// The viewer is the Office Designer artifact (public/site/designer — a 2.4 MB
// bundle we do not edit by hand). Its page loads `?plan=` and hides the seating,
// scenario, saving and Claude controls; `&view=1` is the prospect's read-only
// view; `&v=2d` opens on the plan. Edits on the unit page's editor are SAVED
// (lib/testfits/store.ts) and become what every view shows; Reset to Original
// goes back to the shipped file.
//
// Everything here is client-safe and pure; pinned by testfits.test.ts.

export type TestFitLayout = {
  key: string;
  name: string;
  /** Workstations + private-office chairs + reception, as the planner counts them. */
  desks: number;
  /** One short line a prospect reads. */
  summary: string;
};

export type TestFit = {
  /** The rent roll's unit ref. */
  unit: string;
  /** "Building 8 · Suite 208" — how a prospect reads it. */
  label: string;
  /** The suite's rentable SF on the plan sheet (the rent roll's figure at the time). */
  rsf: number;
  /** Floor area inside the walls, measured off the plan. */
  usableSf: number;
  layouts: TestFitLayout[];
};

export const TEST_FITS: Record<string, TestFit> = {
  "4080-208": {
    unit: "4080-208",
    label: "Building 8 · Suite 208",
    rsf: 4342,
    usableSf: 3443,
    layouts: [
      { key: "open", name: "Open Plan", desks: 29, summary: "27 desks, private office, conference for 8, lounge" },
      { key: "balanced", name: "Balanced", desks: 24, summary: "22 desks, private office, conference for 8, team table" },
      { key: "roomy", name: "Roomy", desks: 17, summary: "15 private 8×8 cubicles, private office, team table, lounge" },
    ],
  },
};

export function testFitFor(unit: string | null | undefined): TestFit | null {
  if (!unit) return null;
  return TEST_FITS[unit.toUpperCase()] ?? null;
}

/** A layout as last SAVED on the unit page (lib/testfits/store.ts): its
 *  people count moves with the furniture. */
export type SavedLayoutMeta = { savedAt?: string; savedBy?: string; desks?: number; summary?: string };

/** The test-fit with each saved layout's people count laid over the original. */
export function withSaved(tf: TestFit, saved: Record<string, SavedLayoutMeta | undefined> | null | undefined): TestFit {
  if (!saved) return tf;
  return { ...tf, layouts: tf.layouts.map((l) => {
    const s = saved[l.key];
    const d = s?.desks;
    return { ...l, ...(d != null && d > 0 ? { desks: d } : {}), ...(s?.summary ? { summary: s.summary } : {}) };
  }) };
}

/** The 2018 IBC business occupant load factor (gross SF per person), which
 *  Pennsylvania's UCC adopts — the densest layout stays at or under it. */
export const CODE_SF_PER_PERSON = 150;
export const codeMaxPeople = (tf: TestFit) => Math.ceil(tf.rsf / CODE_SF_PER_PERSON);

/** "Fits 17–29 people" — the fewest and most desks across the layouts. */
export function capacity(tf: TestFit): { min: number; max: number } {
  const n = tf.layouts.map((l) => l.desks);
  return { min: Math.min(...n), max: Math.max(...n) };
}

export const capacityText = (tf: TestFit) => {
  const { min, max } = capacity(tf);
  return min === max ? `Fits ${max} people` : `Fits ${min}–${max} people`;
};

/** Rentable SF per desk, rounded — the comparison that holds across suites. */
export const rsfPerDesk = (tf: TestFit, l: TestFitLayout) => Math.round(tf.rsf / l.desks);

const folder = (unit: string) => `/site/testfits/${unit.toLowerCase()}`;
/** The ORIGINAL layout, as built from the architect's PDF (shipped files). */
export const planPath = (unit: string, key: string) => `${folder(unit)}/${key}.json`;
export const staticImagePath = (unit: string, key: string, view: "2d" | "3d") => `${folder(unit)}/${key}-${view}.jpg`;

/** The layout's picture as last SAVED on the unit page (owner, 12/2026: "allow
 *  me to rearrange some of the furniture … and then save it"), else the
 *  original — served by /api/website/testfit. `t` busts the cache after a save. */
export const imagePath = (unit: string, key: string, view: "2d" | "3d", t?: string | null) =>
  `/api/website/testfit?${new URLSearchParams({ unit, layout: key, image: view, ...(t ? { t } : {}) }).toString()}`;

/** Is `key` one of the unit's layouts? (The API's guard.) */
export const isLayoutOf = (unit: string, key: string) => !!testFitFor(unit)?.layouts.some((l) => l.key === key);

/** The planner on that layout, as last saved. `view` = the prospect's
 *  read-only view; `embed` = the unit page's editor (its own toolbar). */
export function viewerUrl(unit: string, key: string, opts: { view?: boolean; plan2d?: boolean } = {}): string {
  const q = new URLSearchParams({ unit, layout: key });
  if (opts.view) q.set("view", "1");
  if (opts.plan2d) q.set("v", "2d");
  return `/site/designer/index.html?${q.toString()}`;
}

/** The suite's public space page (lib/site/spaces.ts) — the link Nancy sends.
 *  Interplex listings are `interplex-<unit>`; the page carries the layouts. */
export const spaceSlugFor = (unit: string) => `interplex-${unit.toLowerCase()}`;

/** The listing id → its test-fit, for the public space page. */
export function testFitForListing(listingId: string): TestFit | null {
  const m = /^interplex-(.+)$/i.exec(listingId);
  return m ? testFitFor(m[1]) : null;
}
