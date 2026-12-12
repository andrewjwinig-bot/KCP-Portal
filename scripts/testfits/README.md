# Test-fit build tools

The scripts behind every suite's test-fits (`public/site/testfits/<unit>/`).
The workflow is the `build-testfit` skill (`.claude/skills/build-testfit/`),
which the monthly test-fit routine follows.

- `vacancies.py` — which vacant suites still need test-fits, and whether each floor plan is buildable.
- `disp.py`, `segs45.py`, `disp45.py` — read a CAD floor plan's walls.
- `lib.ts` (plan, `fill`, `write`), `lib2.ts`, `lib3.ts` (`checkAll` — the shipped test's rules), `fixwalls.ts` (`officeKit`, `nudgeBlockers`).
- `polish.ts` — executive desks, 6 ft workstations, art, plants.
- `render.cjs`, `shot.cjs` — pictures from the planner (serve `public/` on :8765).
- `defs.json` — each catalog piece's size (`defs.cjs` regenerates it from the planner).
- `examples/` — Suite 3640-202 (plain) and 4060-600 (whole floor, 45° wings).
