---
name: build-testfit
description: Build furniture test-fits (2–3 layouts, 2D/3D pictures) for a VACANT office suite in the KCP Portal from its architect's floor plan, so it rolls onto the unit page, the website and the Layouts PDF like the rest. Use when the weekly test-fit routine runs, when Data Health says "vacant suite without test-fits", or when the owner asks for a suite's test-fit.
---

# Build a suite's test-fits

THE ROLL-OVER RULE (owner, 12/2026): every vacant Interplex office suite gets
test-fits, so as tenants roll the space is ready to show in 3D. A suite keeps
its test-fits when it leases, so one that rolls AGAIN needs nothing.

## 1. Find what needs doing

```bash
python3 -I scripts/testfits/vacancies.py /tmp/<scratch>/vac
```
Reads the public Interplex page's Available Space list (the current rent
roll's vacancies) against `TEST_FITS` / `AWAITING_CLEAN_PLAN`
(`lib/testfits/index.ts`) and downloads each missing suite's floor plan:

- `build` — a CAD drawing (hundreds of vector lines): build it (below).
- `scans` — a scan: add it to `AWAITING_CLEAN_PLAN` (if not there) and
  STOP for that suite. Never trace a scan — the walls would be guesses and
  these pictures go to prospects. A suite in `AWAITING_CLEAN_PLAN` that comes
  back under `build` now has a clean PDF: take it out of the list and build.
- `noPlan` — nothing uploaded on its unit page; note it.
- A suite in `TEST_FITS` that is no longer vacant stays — never remove one.

Nothing to build → say so in one line and stop.

## 2. Read the drawing

`pip`/`pymupdf` is installed. With the PDF in a scratch dir (run from there):
- `python3 -I <repo>/scripts/testfits/disp.py <unit> x0,y0,x1,y1 [minWidth]`
  → `<unit>-disp.png`: every line in the box on a pt grid. Read walls, doors,
  windows. A page with `/Rotate` is drawn the right way up.
- Angled wings (Buildings 6–8 turn 45°): `segs45.py <unit> [minLen]` lists the
  lines by direction (H, V, U = x+y constant, W = x−y constant);
  `disp45.py` draws the area turned. Work in u = x+y, w = x−y.
- SCALE (pt per foot): from a labelled room ("12'-0\" x 14'-0\"") or the
  3'-0" doors. Check it against the suite's RSF: the traced area should be
  ~85–90% of RSF (the rest is the load factor). Every suite records it in
  CLAUDE.md's test-fit paragraph.

## 3. Write the plan

Copy `scripts/testfits/examples/s4202.ts` (a plain suite) or `s6600.ts` (a
whole floor with 45° wings) to a scratch `.tf-build/s<unit>.ts`, and change:
- `m(x, y)` — sheet pt → metres off the scale and an origin.
- the SHELL (`shell: true`): the suite outline, its entry door(s) and windows
  (Buildings 5–8 have ribbon windows — `ribbonWindows` does them).
- each ROOM as drawn: offices, conference, break room, closets, restrooms,
  stairs / elevators (kept as rooms, never furnished). A room open on a side
  takes `edges: { <i>: { wall: "none" } }`; glass `{ wall: "glass" }`.
- room furniture: `officeKit` lays every private office the ONE way (exec
  chair's back to the wall opposite the door, 1.0 m behind the desk, desk
  centred, two guest chairs). Kitchens, conference tables, reception by hand.
- Run `npx tsx .tf-build/s<unit>.ts check` → `[]` (nothing in a wall, door
  swing, or overlapping) and it writes `public/site/testfits/<unit>/probe.json`.

## 4. The three layouts

Copy `examples/f4202.ts`: `fill(base, people, style)` fills the OPEN floor
(styles `desks` · `mix` · `cube6` · `cube8` · `pods`), then lounges / plants
where free. Conventions:
- **Open Plan** — the densest, AT OR UNDER the code limit (RSF ÷ 150,
  `codeMaxPeople`). **Balanced** — mixed. **Roomy** — 8×8 cubicles, lounges.
- NEVER add, move or remove a wall (owner: "dont build new offices or add
  walls"). All three layouts carry IDENTICAL rooms.
- No seating data (names, teams, desk numbers). Chairs are black.
- 45° wings: fence them with a temporary room while `fill` runs, remove it,
  then lay benches by hand on the wing's angle (see `f6600.ts`).
- `fill` throws "No workstations fit" when a style can't seat the count —
  lower it or change the style.

Then: delete `probe.json`; `npx tsx scripts/testfits/polish.ts <unit> <art>
<plants>` (executive desks, 6 ft workstations, 3–4 art pieces, ~1 plant per
1,000 RSF); copy open.json's `floors[0].rooms` into balanced/roomy if polish
touched them.

## 5. Pictures

```bash
(cd public && nohup python3 -m http.server 8765 >/dev/null 2>&1 &)
node scripts/testfits/render.cjs <unit>          # *-2d.jpg / *-3d.jpg
node scripts/testfits/shot.cjs <unit> open out.png  # look at it
```
LOOK at each 2D picture: furniture in rooms that make sense, nothing floating.
The desk count `render.cjs` prints is the layout's `desks`.

## 6. Register and ship

- `lib/testfits/index.ts` `TEST_FITS`: label ("Building 6 · Suite 110"),
  `rsf` (the listing's), `usableSf` (traced area), the three layouts' key /
  name / desks / one-line summary.
- `lib/testfits/rooms.ts` `SUITE_ROOMS`: open.json's rooms (with a comment:
  the sheet, the scale).
- CLAUDE.md test-fit paragraph: the suite, its pt/ft, the counts.
- `npx vitest run lib/testfits lib/ui` and `npx tsc --noEmit -p .` green.
- Commit on the session branch, open a PR, squash-merge (CLAUDE.md standing
  approval), wait for the Vercel status.

## 7. Report

Two lines per suite built (counts, anything you named that the drawing did
not label), the suites waiting on a clean plan, nothing else.
