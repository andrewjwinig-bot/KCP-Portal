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

const squash = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "");

/** The property code whose portal name a sheet's entity name matches. */
export function entityCodeForName(name: string): string | null {
  const n = squash(name);
  if (!n) return null;
  const hit = Object.entries(EXTRA).find(([, v]) => squash(v) === n)?.[0]
    ?? PROPERTY_DEFS.find((p) => squash(p.name) === n)?.id;
  return hit ? hit.toUpperCase() : null;
}

/** A sheet whose ENTITY # was blank was imported with the next label
 *  ("ENTITY NAME:") as its code — read it as no code. */
const isLabel = (code: string) => /:\s*$/.test(code.trim()) || /^ENTITY\b/i.test(code.trim());

export function withPortalEntityName<T extends CheckRequest>(r: T): T {
  let out = r;
  if (isLabel(r.entity)) out = { ...out, entity: entityCodeForName(r.entityName) ?? "" };
  const name = portalEntityName(out.entity);
  return name && name !== out.entityName ? { ...out, entityName: name } : out;
}
