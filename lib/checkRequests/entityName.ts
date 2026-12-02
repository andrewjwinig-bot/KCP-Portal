// A request's paying entity by the PORTAL'S name for it (owner: "cant it just
// say The Office Works to match the 4900 property info card name?"). Marie's
// past sheets typed it their own way — "OFFICE WORKS PARTNERSHIP" — so the
// list, the window and the PDF read the property's own name instead.
import { PROPERTY_DEFS } from "@/lib/properties/data";
import type { CheckRequest } from "./types";

const EXTRA: Record<string, string> = { "2000": "LIK Clearing" };

export function portalEntityName(code: string): string | null {
  const c = code.trim().toUpperCase();
  return EXTRA[c] ?? PROPERTY_DEFS.find((p) => p.id.toUpperCase() === c)?.name ?? null;
}

export function withPortalEntityName<T extends CheckRequest>(r: T): T {
  const name = portalEntityName(r.entity);
  return name && name !== r.entityName ? { ...r, entityName: name } : r;
}
