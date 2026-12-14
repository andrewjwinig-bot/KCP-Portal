// WHO MAY CHANGE A SUITE'S WALLS AND DOORS (owner, 12/2026: "let only DREW add
// doors and stuff not like anybody"). Everyone else moves furniture only; the
// unit page opens the planner with &arch=1 for these logins, and the save route
// checks again before a wall change is kept. Client-safe.
export const WALL_EDITORS: readonly string[] = ["drew", "admin"];
export const canEditWalls = (user: string | null | undefined) => !!user && WALL_EDITORS.includes(user);
