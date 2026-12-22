// SUITE TEST-FITS — furniture layouts for a VACANT office suite, to show a
// prospect how many people fit and what the space could look like (owner,
// 12/2026: "embed this into the unit info page … see how many employees fit
// here and what maybe 2-3 layout options could be … if nancy is showing a
// space or sending the floorplan she can show it with a few options"). Vacancies
// only, so there is NO seating: no people, teams or desk assignments — just the
// rooms and the furniture blocked out (owner: "more just blocking out the
// seating and furniture").
//
// Building 8 first: 208 (the pilot), then 218, 301, 105, 106, 103, 300 and
// 317 — every Building 8 vacancy (12/2026); then Building 7 (200), Building 6
// (110, 400, 101, 600), Building 5 (215, 119, 303, 117, 305, 101), Building 1 (109, 201,
// 203, 310), Building 2 (201, 203, 204, 301, 307), Building 4 (105, 202, 300, 301), the rest and a
// "how many people?" matcher on Available Space.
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
  /** Degrees clockwise from the top of the plan to TRUE north, for the title
   *  block's arrow. Measured, never guessed (12/2026): the building's roof on
   *  north-up satellite imagery (the Interplex grid runs 5.5° clockwise of
   *  true north) matched to its floor plan, the suite matched to the floor,
   *  and checked against the sheet's key plan. Left unset, no arrow is drawn —
   *  Buildings 1, 2 and 4 are near-symmetric squares, so their 180° can't be
   *  read off the roof yet. */
  north?: number;
  /** The FLOOR PLATE around the suite (owner, 12/2026: "see how it fits into
   *  the hallways and hall baths and elevators … or even just a piece of the
   *  floorplate"): `public/site/testfits/<unit>/context.json` + `context.webp`,
   *  a crop of the architect's sheet lined up to the plan (the corners of the
   *  image in plan metres), drawn faint under the 2D plan behind the card's
   *  Floor Plate switch. Portal only — never on the prospect's viewer. */
  context?: boolean;
  layouts: TestFitLayout[];
};

export const TEST_FITS: Record<string, TestFit> = {
  "3620-201": {
    context: true,
    unit: "3620-201",
    label: "Building 2 · Suite 201",
    rsf: 7474,
    usableSf: 6447,
    layouts: [
      { key: "open", name: "Max", desks: 48, summary: "40 desks, 7 private offices, break room, work room, reception" },
      { key: "balanced", name: "Balanced", desks: 32, summary: "24 desks, 7 private offices, lounge, break room, work room, reception" },
      { key: "roomy", name: "Roomy", desks: 23, summary: "15 private 8×8 cubicles, 7 private offices, lounge, break room, work room, reception" },
    ],
  },
  "4060-600": {
    unit: "4060-600",
    label: "Building 6 · Suite 600",
    rsf: 18474,
    usableSf: 16083,
    north: 84.5,
    layouts: [
      { key: "open", name: "Max", desks: 103, summary: "70 desks (benches along the wings), 32 private offices, conference for 8, break room, file room, reception" },
      { key: "balanced", name: "Balanced", desks: 80, summary: "43 desks + 4 8×8 cubicles, 32 private offices, lounge, conference for 8, break room, file room, reception" },
      { key: "roomy", name: "Roomy", desks: 52, summary: "19 private 8×8 cubicles, 32 private offices, lounge, conference for 8, break room, file room, reception" },
    ],
  },
  "3640-105": {
    context: true,
    unit: "3640-105",
    label: "Building 4 · Suite 105",
    rsf: 1157,
    usableSf: 989,
    layouts: [
      { key: "open", name: "Max", desks: 6, summary: "2 desks, 3 private offices, conference for 6, supplies, reception" },
      { key: "balanced", name: "Balanced", desks: 4, summary: "1 desk, 2 private offices, conference for 6, files, supplies, reception" },
      { key: "roomy", name: "Roomy", desks: 3, summary: "2 private offices, lounge, conference for 6, files, supplies, reception" },
    ],
  },
  "3640-202": {
    context: true,
    unit: "3640-202",
    label: "Building 4 · Suite 202",
    rsf: 3678,
    usableSf: 3088,
    layouts: [
      { key: "open", name: "Max", desks: 19, summary: "12 desks, 6 private offices, conference for 16, break room, server, storage, reception" },
      { key: "balanced", name: "Balanced", desks: 15, summary: "Two 4-desk pods, 6 private offices, lounge, conference for 16, break room, reception" },
      { key: "roomy", name: "Roomy", desks: 11, summary: "4 private 8×8 cubicles, 6 private offices, conference for 16, break room, reception" },
    ],
  },
  "3640-300": {
    context: true,
    unit: "3640-300",
    label: "Building 4 · Suite 300",
    rsf: 9561,
    usableSf: 8345,
    layouts: [
      { key: "open", name: "Max", desks: 58, summary: "43 desks, 14 private offices, conference for 16 and for 8, break room, work room, reception" },
      { key: "balanced", name: "Balanced", desks: 44, summary: "21 desks + 8 8×8 cubicles, 14 private offices, lounge, two conference rooms, break room, reception" },
      { key: "roomy", name: "Roomy", desks: 30, summary: "15 private 8×8 cubicles, 14 private offices, lounge, two conference rooms, break room, reception" },
    ],
  },
  "3640-301": {
    context: true,
    unit: "3640-301",
    label: "Building 4 · Suite 301",
    rsf: 7400,
    usableSf: 6534,
    layouts: [
      { key: "open", name: "Max", desks: 39, summary: "19 desks, 19 private offices, conference for 8, show room, break room, production room, reception" },
      { key: "balanced", name: "Balanced", desks: 32, summary: "8 desks + 4 8×8 cubicles, 19 private offices, conference for 8, show room, break room, reception" },
      { key: "roomy", name: "Roomy", desks: 24, summary: "4 private 8×8 cubicles, 19 private offices, lounge, conference for 8, show room, break room, reception" },
    ],
  },
  "3620-301": {
    context: true,
    unit: "3620-301",
    label: "Building 2 · Suite 301",
    rsf: 5671,
    usableSf: 4766,
    layouts: [
      { key: "open", name: "Max", desks: 24, summary: "12 desks, 11 private offices, conference for 8, work room, reception" },
      { key: "balanced", name: "Balanced", desks: 20, summary: "8 desks, 11 private offices, lounge, conference for 8, work room, reception" },
      { key: "roomy", name: "Roomy", desks: 16, summary: "4 private 8×8 cubicles, 11 private offices, lounge, conference for 8, work room, reception" },
    ],
  },
  "3620-203": {
    context: true,
    unit: "3620-203",
    label: "Building 2 · Suite 203",
    rsf: 2100,
    usableSf: 1711,
    layouts: [
      { key: "open", name: "Max", desks: 10, summary: "3 desks, 7 private offices, lunch room, tele/data" },
      { key: "balanced", name: "Balanced", desks: 9, summary: "2 desks, 7 private offices, lounge, lunch room, tele/data" },
      { key: "roomy", name: "Roomy", desks: 7, summary: "7 private offices, lounge, meeting table for 6, lunch room, tele/data" },
    ],
  },
  "3620-204": {
    context: true,
    unit: "3620-204",
    label: "Building 2 · Suite 204",
    rsf: 2761,
    usableSf: 2336,
    layouts: [
      { key: "open", name: "Max", desks: 16, summary: "10 desks, 5 private offices, conference for 8, file room, reception" },
      { key: "balanced", name: "Balanced", desks: 12, summary: "6 desks, 5 private offices, conference for 8, file room, reception" },
      { key: "roomy", name: "Roomy", desks: 8, summary: "2 private 8×8 cubicles, 5 private offices, lounge, conference for 8, file room, reception" },
    ],
  },
  "3620-307": {
    context: true,
    unit: "3620-307",
    label: "Building 2 · Suite 307",
    rsf: 2067,
    usableSf: 1549,
    layouts: [
      { key: "open", name: "Max", desks: 13, summary: "10 desks, 3 private offices, conference for 8" },
      { key: "balanced", name: "Balanced", desks: 9, summary: "6 desks, 3 private offices, lounge, conference for 8" },
      { key: "roomy", name: "Roomy", desks: 6, summary: "3 private 8×8 cubicles, 3 private offices, lounge, conference for 8" },
    ],
  },
  "3610-109": {
    context: true,
    unit: "3610-109",
    label: "Building 1 · Suite 109",
    rsf: 1759,
    usableSf: 1559,
    layouts: [
      { key: "open", name: "Max", desks: 11, summary: "9 desks, 2 private offices, meeting table for 6, work room" },
      { key: "balanced", name: "Balanced", desks: 8, summary: "6 desks, 2 private offices, lounge, meeting table for 6, work room" },
      { key: "roomy", name: "Roomy", desks: 6, summary: "4 private 8×8 cubicles, 2 private offices, lounge, meeting table for 6, work room" },
    ],
  },
  "3610-201": {
    context: true,
    unit: "3610-201",
    label: "Building 1 · Suite 201",
    rsf: 1429,
    usableSf: 1219,
    layouts: [
      { key: "open", name: "Max", desks: 7, summary: "3 desks, 3 private offices, conference for 8, reception, supply room" },
      { key: "balanced", name: "Balanced", desks: 5, summary: "2 desks, 2 private offices, meeting room, conference for 8, reception, supply room" },
      { key: "roomy", name: "Roomy", desks: 3, summary: "2 private offices, meeting room, lounge, conference for 8, reception, supply room" },
    ],
  },
  "3610-203": {
    context: true,
    unit: "3610-203",
    label: "Building 1 · Suite 203",
    rsf: 1311,
    usableSf: 1155,
    layouts: [
      { key: "open", name: "Max", desks: 7, summary: "6 desks, private office, meeting table for 6" },
      { key: "balanced", name: "Balanced", desks: 5, summary: "4 desks, private office, lounge, meeting table for 6" },
      { key: "roomy", name: "Roomy", desks: 3, summary: "2 private 8×8 cubicles, private office, lounge, meeting table for 6" },
    ],
  },
  "3610-310": {
    context: true,
    unit: "3610-310",
    label: "Building 1 · Suite 310",
    rsf: 2251,
    usableSf: 1933,
    layouts: [
      { key: "open", name: "Max", desks: 14, summary: "10 desks, 3 private offices, reception" },
      { key: "balanced", name: "Balanced", desks: 10, summary: "6 desks, 3 private offices, lounge, team table for 6, reception" },
      { key: "roomy", name: "Roomy", desks: 7, summary: "3 private 8×8 cubicles, 3 private offices, lounge, team room, reception" },
    ],
  },
  "4050-101": {
    context: true,
    unit: "4050-101",
    label: "Building 5 · Suite 101",
    rsf: 9434,
    usableSf: 8260,
    north: 354.5,
    layouts: [
      { key: "open", name: "Max", desks: 45, summary: "32 desks, 13 private offices, reception, two training rooms, conference for 8, lunch room, copy room" },
      { key: "balanced", name: "Balanced", desks: 29, summary: "16 desks, 13 private offices, reception, two training rooms, conference for 8, lunch room, copy room" },
      { key: "roomy", name: "Roomy", desks: 19, summary: "6 private 8×8 cubicles, 13 private offices, reception, two training rooms, conference for 8, lunch room, copy room" },
    ],
  },
  "4050-117": {
    context: true,
    unit: "4050-117",
    label: "Building 5 · Suite 117",
    rsf: 3637,
    usableSf: 3107,
    north: 354.5,
    layouts: [
      { key: "open", name: "Max", desks: 20, summary: "14 desks, 6 private offices, two huddle rooms for 8, small huddle, kitchenette" },
      { key: "balanced", name: "Balanced", desks: 14, summary: "8 desks, 6 private offices, lounge, two huddle rooms for 8, small huddle, kitchenette" },
      { key: "roomy", name: "Roomy", desks: 8, summary: "2 private 8×8 cubicles, 6 private offices, lounge, two huddle rooms for 8, small huddle, kitchenette" },
    ],
  },
  "4050-303": {
    context: true,
    unit: "4050-303",
    label: "Building 5 · Suite 303",
    rsf: 2877,
    usableSf: 2334,
    north: 354.5,
    layouts: [
      { key: "open", name: "Max", desks: 19, summary: "17 desks, private office, lunch room, reception" },
      { key: "balanced", name: "Balanced", desks: 14, summary: "6 desks, 6 8×8 cubicles, private office, lounge, team table, lunch room, reception" },
      { key: "roomy", name: "Roomy", desks: 9, summary: "7 private 8×8 cubicles, private office, team room, lunch room, reception" },
    ],
  },
  "4050-305": {
    context: true,
    unit: "4050-305",
    label: "Building 5 · Suite 305",
    rsf: 6422,
    usableSf: 5349,
    north: 354.5,
    layouts: [
      { key: "open", name: "Max", desks: 40, summary: "35 desks, 4 private offices, two conference rooms, meeting room, lunch room, reception" },
      { key: "balanced", name: "Balanced", desks: 28, summary: "23 desks, 4 private offices, lounge, two conference rooms, meeting room, lunch room, reception" },
      { key: "roomy", name: "Roomy", desks: 16, summary: "11 private 8×8 cubicles, 4 private offices, lounge, two conference rooms, meeting room, lunch room, reception" },
    ],
  },
  "4050-119": {
    context: true,
    unit: "4050-119",
    label: "Building 5 · Suite 119",
    rsf: 1850,
    usableSf: 1636,
    north: 354.5,
    layouts: [
      { key: "open", name: "Max", desks: 12, summary: "9 desks, 2 private offices, training room for 8, break room, reception" },
      { key: "balanced", name: "Balanced", desks: 8, summary: "5 desks, 2 private offices, meeting table, training room for 8, break room, reception" },
      { key: "roomy", name: "Roomy", desks: 5, summary: "2 private 8×8 cubicles, 2 private offices, lounge, training room for 8, break room, reception" },
    ],
  },
  "4050-215": {
    context: true,
    unit: "4050-215",
    label: "Building 5 · Suite 215",
    rsf: 1707,
    usableSf: 1360,
    north: 354.5,
    layouts: [
      { key: "open", name: "Max", desks: 11, summary: "6 desks, 4 private offices, break room, reception" },
      { key: "balanced", name: "Balanced", desks: 5, summary: "4 private offices, conference for 8, break room, reception" },
      { key: "roomy", name: "Roomy", desks: 4, summary: "3 private offices, conference for 8, lounge, break room, reception" },
    ],
  },
  "4060-101": {
    context: true,
    unit: "4060-101",
    label: "Building 6 · Suite 101",
    rsf: 5643,
    usableSf: 4899,
    north: 84.5,
    layouts: [
      { key: "open", name: "Max", desks: 36, summary: "30 desks, 6 private offices, conference for 8, training room, break room, workroom" },
      { key: "balanced", name: "Balanced", desks: 22, summary: "12 desks, 4 8×8 cubicles, 6 private offices, lounge, conference for 8, training room, break room" },
      { key: "roomy", name: "Roomy", desks: 12, summary: "6 private 8×8 cubicles, 6 private offices, 2 lounges, conference for 8, training room, break room" },
    ],
  },
  "4060-110": {
    context: true,
    unit: "4060-110",
    label: "Building 6 · Suite 110",
    rsf: 1992,
    usableSf: 1653,
    north: 39.5,
    layouts: [
      { key: "open", name: "Max", desks: 13, summary: "12 desks, private office, break room, mail room" },
      { key: "balanced", name: "Balanced", desks: 8, summary: "4 desks, 3 8×8 cubicles, private office, meeting table for 6, break room, mail room" },
      { key: "roomy", name: "Roomy", desks: 5, summary: "4 private 8×8 cubicles, private office, lounge, meeting table for 6, break room, mail room" },
    ],
  },
  "4060-400": {
    context: true,
    unit: "4060-400",
    label: "Building 6 · Suite 400",
    rsf: 3047,
    usableSf: 2407,
    north: 39.5,
    layouts: [
      { key: "open", name: "Max", desks: 19, summary: "14 desks, 5 private offices, conference for 6" },
      { key: "balanced", name: "Balanced", desks: 11, summary: "2 desks, 4 8×8 cubicles, 5 private offices, lounge, team table, conference for 6" },
      { key: "roomy", name: "Roomy", desks: 9, summary: "4 private 8×8 cubicles, 5 private offices, lounge, meeting table, conference for 6" },
    ],
  },
  "4070-200": {
    context: true,
    unit: "4070-200",
    label: "Building 7 · Suite 200",
    rsf: 5816,
    usableSf: 4950,
    north: 219.5,
    layouts: [
      { key: "open", name: "Max", desks: 33, summary: "19 desks, 13 private offices, conference for 8, meeting room, break room, reception" },
      { key: "balanced", name: "Balanced", desks: 22, summary: "6 desks, 2 8×8 cubicles, 13 private offices, conference for 8, meeting room, break room" },
      { key: "roomy", name: "Roomy", desks: 16, summary: "2 private 8×8 cubicles, 13 private offices, lounge, conference for 8, meeting room, break room" },
    ],
  },
  // Its only plan is a SCAN with no dimensions (J.C. Polek, labelled Suite 315): traced and
  // scaled by registering it to Building 7's floor-3 plan — Suite 200's scale, ± 1 ft
  // (owner approved building from the scan, 12/17/26).
  "4070-303": {
    unit: "4070-303",
    label: "Building 7 · Suite 303",
    rsf: 9877,
    usableSf: 8695,
    north: 174.5,
    layouts: [
      { key: "open", name: "Max", desks: 31, summary: "24 desks, 6 private offices, 2 conference rooms, meeting room, break room, reception" },
      { key: "balanced", name: "Balanced", desks: 21, summary: "10 desks, 4 8×8 cubicles, 6 private offices, 2 conference rooms, meeting room, break room, reception" },
      { key: "roomy", name: "Roomy", desks: 14, summary: "7 private 8×8 cubicles, 6 private offices, 2 conference rooms, meeting room, break room, reception" },
    ],
  },
  "4080-208": {
    unit: "4080-208",
    label: "Building 8 · Suite 208",
    context: true,
    rsf: 4342,
    usableSf: 3443,
    north: 309.5,
    layouts: [
      { key: "open", name: "Max", desks: 29, summary: "27 desks, private office, conference for 6, lounge" },
      { key: "balanced", name: "Balanced", desks: 24, summary: "22 desks, private office, conference for 6, team table" },
      { key: "roomy", name: "Roomy", desks: 17, summary: "15 private 8×8 cubicles, private office, team table, lounge" },
    ],
  },
  "4080-103": {
    unit: "4080-103",
    label: "Building 8 · Suite 103",
    context: true,
    rsf: 6254,
    usableSf: 5192,
    north: 219.5,
    layouts: [
      { key: "open", name: "Max", desks: 36, summary: "32 desks, 3 private offices, conference for 8, break room, reception" },
      { key: "balanced", name: "Balanced", desks: 24, summary: "20 desks, 3 private offices, training room for 16, conference for 8, break room" },
      { key: "roomy", name: "Roomy", desks: 18, summary: "14 private 8×8 cubicles, 3 private offices, conference for 8, break room" },
    ],
  },
  "4080-300": {
    unit: "4080-300",
    label: "Building 8 · Suite 300",
    context: true,
    rsf: 8569,
    usableSf: 6487,
    north: 264.5,
    layouts: [
      { key: "open", name: "Max", desks: 56, summary: "45 desks, 10 private offices, multi-purpose room, reception" },
      { key: "balanced", name: "Balanced", desks: 37, summary: "22 desks, 4 8×8 cubicles, 10 private offices, team room, multi-purpose room" },
      { key: "roomy", name: "Roomy", desks: 21, summary: "10 private 8×8 cubicles, 10 private offices, team room, multi-purpose room" },
    ],
  },
  "4080-317": {
    unit: "4080-317",
    label: "Building 8 · Suite 317",
    context: true,
    rsf: 17723,
    usableSf: 16850,
    north: 264.5,
    layouts: [
      { key: "open", name: "Max", desks: 116, summary: "112 desks, 3 private offices, training room for 16, conference for 8, break room, reception" },
      { key: "balanced", name: "Balanced", desks: 80, summary: "52 desks, 24 8×8 cubicles, 3 private offices, training room for 16, conference for 8, break room" },
      { key: "roomy", name: "Roomy", desks: 54, summary: "50 private 8×8 cubicles, 3 private offices, training room for 16, conference for 8, break room" },
    ],
  },
  "4080-218": {
    unit: "4080-218",
    label: "Building 8 · Suite 218",
    context: true,
    rsf: 3375,
    usableSf: 2862,
    north: 309.5,
    layouts: [
      { key: "open", name: "Max", desks: 22, summary: "20 desks, private office, conference for 8, break room, reception" },
      { key: "balanced", name: "Balanced", desks: 17, summary: "15 6×6 cubicles, private office, conference for 8, break room, reception" },
      { key: "roomy", name: "Roomy", desks: 12, summary: "10 private 8×8 cubicles, private office, conference for 8, lounge" },
    ],
  },
  "4080-301": {
    unit: "4080-301",
    label: "Building 8 · Suite 301",
    context: true,
    rsf: 3124,
    usableSf: 2786,
    north: 309.5,
    layouts: [
      { key: "open", name: "Max", desks: 20, summary: "20 desks, meeting table for 8, lounge, café, phone booths" },
      { key: "balanced", name: "Balanced", desks: 18, summary: "18 6×6 cubicles, meeting table for 8, lounge, café" },
      { key: "roomy", name: "Roomy", desks: 12, summary: "12 private 8×8 cubicles, meeting table for 8, lounge, café" },
    ],
  },
  "4080-105": {
    unit: "4080-105",
    label: "Building 8 · Suite 105",
    context: true,
    rsf: 2447,
    usableSf: 2008,
    north: 264.5,
    layouts: [
      { key: "open", name: "Max", desks: 15, summary: "Two 6-desk benches, 2 private offices, conference for 8, lunch room, reception" },
      { key: "balanced", name: "Balanced", desks: 11, summary: "8 desks at the windows, 2 private offices, conference for 8, lunch room, reception" },
      { key: "roomy", name: "Roomy", desks: 9, summary: "6 private 8×8 cubicles, 2 private offices, conference for 8, lunch room, reception" },
    ],
  },
  "4080-106": {
    unit: "4080-106",
    label: "Building 8 · Suite 106",
    context: true,
    rsf: 2305,
    usableSf: 1929,
    north: 264.5,
    layouts: [
      { key: "open", name: "Max", desks: 15, summary: "7 private offices, 8-desk bench" },
      { key: "balanced", name: "Balanced", desks: 12, summary: "7 private offices, reception, 4-desk pod, round table" },
      { key: "roomy", name: "Roomy", desks: 9, summary: "5 private offices, small meeting room, reception, two 8×8 cubicles" },
    ],
  },
};

/** Vacant suites whose only floor plan is a SCAN (no CAD lines, no
 *  dimensions), so their walls cannot be traced to the standard the others
 *  are. They get test-fits the moment a clean PDF is on their unit page —
 *  the monthly test-fit routine (`scripts/testfits/vacancies.py`) checks. */
export const AWAITING_CLEAN_PLAN: Record<string, string> = {
  "3610-207": "scan",
  "3610-301": "scan",
  "3610-304": "scan",
  "3610-306": "scan",
  "3620-208": "scan",
  "3640-203": "scan",
  "4060-310": "scan",
  "40A0-204": "scan",
};

/** THE ROLL-OVER RULE (owner, 12/2026: "when an occupied office space becomes
 *  vacant … make rendered like the rest"): every vacant Interplex suite should
 *  have test-fits. Splits the vacancies into done / waiting on a clean plan /
 *  still to build. A suite keeps its test-fits when it leases, so one that
 *  rolls again shows them with no work at all. */
export function testFitGaps(vacantUnits: string[]): { done: string[]; awaiting: string[]; missing: string[] } {
  const out = { done: [] as string[], awaiting: [] as string[], missing: [] as string[] };
  for (const u of vacantUnits) {
    const k = u.toUpperCase();
    if (TEST_FITS[k]) out.done.push(k);
    else if (AWAITING_CLEAN_PLAN[k]) out.awaiting.push(k);
    else out.missing.push(k);
  }
  return out;
}

export function testFitFor(unit: string | null | undefined): TestFit | null {
  if (!unit) return null;
  return TEST_FITS[unit.toUpperCase()] ?? null;
}

/** A layout as last SAVED on the unit page (lib/testfits/store.ts): its
 *  people count moves with the furniture. */
export type SavedLayoutMeta = {
  savedAt?: string; savedBy?: string; desks?: number; summary?: string;
  /** A layout someone MADE on the unit page (owner, 12/2026: "copy and make
   *  new versions … saved at the top with the 3 stock layouts … that user can
   *  name custom and delete and share"): its name, who made it and when, and
   *  the layout it was copied from. Absent on the stock three. */
  custom?: boolean; name?: string; createdAt?: string; createdBy?: string; copiedFrom?: string;
  /** A SUBDIVIDE STUDY (lib/testfits/walls.ts): a custom layout whose walls are
   *  its own and whose new suites are rooms marked \`sub\`. Never a prospect's
   *  option: not in withSaved, the capacity or the PDF. */
  study?: boolean;
  /** When its PICTURES were last taken, if after the plan was saved — a
   *  picture re-shot on its own (picturesStale). Absent = taken with the save. */
  picturesAt?: string;
  /** A study's new suites as last saved — what the Space Finder lists as a
   *  suite this one could be subdivided into (lib/leasing/spaceFinder.ts). */
  spaces?: StudySpace[];
  /** A COMBINATION study (combine.ts): the neighbouring suite(s) laid beside
   *  this one, which it is two suites with (owner, 12/21/26). */
  combines?: string[];
};

/** One space of a subdivide study: usable SF, RSF (usable + 10%), its private
 *  offices and meeting rooms, the code's limit and its entries. */
export type StudySpace = { name: string; usable: number; rsf: number; offices: number; meeting: number; codeMax: number; entries: number };

/** A study's spaces from the client, cleaned: at most 12, sane numbers. */
export function cleanStudySpaces(v: unknown): StudySpace[] | null {
  if (!Array.isArray(v)) return null;
  const n = (x: unknown) => (Number.isFinite(Number(x)) ? Math.max(0, Math.round(Number(x))) : 0);
  return v.slice(0, 12).map((s) => {
    const o = (s ?? {}) as Record<string, unknown>;
    return { name: String(o.name ?? "Space").replace(/[\u0000-\u001f<>]/g, "").slice(0, 40), usable: n(o.usable), rsf: n(o.rsf), offices: n(o.offices), meeting: n(o.meeting), codeMax: n(o.codeMax), entries: n(o.entries) };
  }).filter((s) => s.usable > 0);
}

/** Pictures taken before this read wrong: cropped to wherever the 3D camera
 *  last looked, drawn in the dark theme, or with the old title block ("RSF",
 *  "people", no caveat) — the title-block change of 12/14/26 (#2628) is the
 *  last change to how a picture is taken. Move this forward whenever the
 *  picture pipeline changes (titleblock.js, SpaceCard's capture): every saved
 *  layout older than it is re-shot the next time its unit page opens.
 *  12/16/26: the furniture itself changed — low-wall cubicles and screened
 *  white desks ("lower and modernize"), so every saved picture is re-shot.
 *  12/22/26: the windows drawn on two demising walls came off (SOLID_WALLS). */
export const PICTURES_CURRENT_FROM = "2026-12-22T18:00:00Z";

/** When a saved layout's pictures were taken — the cache-buster for its images. */
export const pictureStamp = (m?: SavedLayoutMeta | null): string | undefined => m?.picturesAt ?? m?.savedAt;

/** A saved layout whose pictures predate PICTURES_CURRENT_FROM (owner, 12/16/26:
 *  "doesnt show the full suite … these all need to be checked"). A study has
 *  no pictures to show. */
export function picturesStale(m?: SavedLayoutMeta | null): boolean {
  const at = pictureStamp(m);
  return !!at && !m?.study && at < PICTURES_CURRENT_FROM;
}

/** A custom layout's key: `c-` and eight letters / digits, made on the server.
 *  The stock layouts' keys (open / balanced / roomy) never match it. */
export const CUSTOM_KEY = /^c-[a-z0-9]{8}$/;
export const isCustomKey = (key: string) => CUSTOM_KEY.test(key);
/** The most custom layouts one suite keeps. */
export const MAX_CUSTOM_LAYOUTS = 12;
/** A layout name as typed: one line, no markup, at most 40 characters. */
export const cleanLayoutName = (name: unknown) =>
  String(name ?? "").replace(/[\u0000-\u001f<>]/g, "").replace(/\s+/g, " ").trim().slice(0, 40);

/** The unit's custom layouts, oldest first, as layouts the card can tab to. */
export function customLayouts(saved: Record<string, SavedLayoutMeta | undefined> | null | undefined): (TestFitLayout & { meta: SavedLayoutMeta })[] {
  return Object.entries(saved ?? {})
    .filter(([k, m]) => isCustomKey(k) && m?.custom)
    .map(([k, m]) => ({
      key: k, name: m!.name || "Custom layout", desks: m!.desks ?? 0,
      summary: m!.summary || (m!.copiedFrom ? `Copied from ${m!.copiedFrom}` : "Custom layout"), meta: m!,
    }))
    .sort((a, b) => String(a.meta.createdAt ?? a.meta.savedAt ?? "").localeCompare(String(b.meta.createdAt ?? b.meta.savedAt ?? "")));
}

/** The test-fit with each saved layout's people count laid over the original,
 *  then the unit's CUSTOM layouts after the stock three (oldest first) — so
 *  the unit page, the space page, the capacity and the PDF all carry them. */
export function withSaved(tf: TestFit, saved: Record<string, SavedLayoutMeta | undefined> | null | undefined): TestFit {
  if (!saved) return tf;
  const stock = tf.layouts.map((l) => {
    const s = saved[l.key];
    const d = s?.desks;
    return { ...l, ...(d != null && d > 0 ? { desks: d } : {}), ...(s?.summary ? { summary: s.summary } : {}) };
  });
  const custom = customLayouts(saved).filter((l) => l.desks > 0 && !l.meta.study).map(({ meta: _m, ...l }) => l);
  return { ...tf, layouts: [...stock, ...custom] };
}

/** The 2018 IBC business occupant load factor (gross SF per person), which
 *  Pennsylvania's UCC adopts — the densest layout stays at or under it. */
export const CODE_SF_PER_PERSON = 150;
export const codeMaxPeople = (tf: TestFit) => Math.ceil(tf.rsf / CODE_SF_PER_PERSON);

/** "Fits 17–29 Employees" — the fewest and most desks across the layouts. */
export function capacity(tf: TestFit): { min: number; max: number } {
  const n = tf.layouts.map((l) => l.desks);
  return { min: Math.min(...n), max: Math.max(...n) };
}

export const capacityText = (tf: TestFit) => {
  const { min, max } = capacity(tf);
  return min === max ? `Fits ${max} ${max === 1 ? "Employee" : "Employees"}` : `Fits ${min}–${max} Employees`;
};

/** SF per employee, rounded — the comparison that holds across suites. Shown
 *  as "SF/Employee", never "RSF" (owner: the portal says SF everywhere). */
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
  // The suite and its SF, stamped on the floor of the plan (index.html).
  const tf = testFitFor(unit);
  if (tf) { q.set("t", tf.label); q.set("sf", String(tf.rsf)); }
  if (opts.view) q.set("view", "1");
  else if (tf?.context) q.set("ctx", "1");
  // Opens on the 2D plan (owner, 12/16/26: "open to 2d by default not 3d");
  // only "Explore in 3D" on the website asks for 3D.
  if (opts.plan2d !== false) q.set("v", "2d");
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
