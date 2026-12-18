// WHO MAY CHANGE A SUITE'S WALLS AND DOORS (owner, 12/2026: "let only DREW add
// doors and stuff not like anybody"). Everyone else moves furniture only; the
// unit page opens the planner with &arch=1 for these logins, and the save route
// checks again before a wall change is kept. Client-safe.
export const WALL_EDITORS: readonly string[] = ["drew", "admin"];
export const canEditWalls = (user: string | null | undefined) => !!user && WALL_EDITORS.includes(user);

// SUBDIVIDE STUDIES (owner, 12/2026: "ownership wants … a subdivide tool to see
// … if we added walls or removed doors and subdivided, what would the new
// subdivided spaces be"): a what-if copy of the suite whose walls are its own —
// never the suite's. Drew, Alison (ownership) and admin make and edit them;
// anyone with the unit page reads them.
export const SUBDIVIDE_EDITORS: readonly string[] = ["drew", "alison", "admin"];
export const canSubdivide = (user: string | null | undefined) => !!user && SUBDIVIDE_EDITORS.includes(user);
