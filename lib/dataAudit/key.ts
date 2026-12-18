// The DATA AUDIT key — ONE key, created by the admin on Security and shown
// once; only its SHA-256 is stored (`data-audit-key/current`). Replacing it
// or revoking it stops the old one at once (a cached read can lag a minute).
import "server-only";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { getJSON, storeJSON, deleteJSON } from "@/lib/storage";

const PREFIX = "data-audit-key";
const ID = "current";

export type AuditKeyRecord = { hash: string; last4: string; createdAt: string; createdBy: string };

const sha = (s: string) => createHash("sha256").update(s, "utf8").digest("hex");

export async function auditKeyStatus(): Promise<Omit<AuditKeyRecord, "hash"> | null> {
  const r = (await getJSON(PREFIX, ID).catch(() => null)) as AuditKeyRecord | null;
  return r?.hash ? { last4: r.last4, createdAt: r.createdAt, createdBy: r.createdBy } : null;
}

/** A new key (replacing any before it) — the value is returned ONCE. */
export async function createAuditKey(by: string): Promise<{ key: string; record: Omit<AuditKeyRecord, "hash"> }> {
  const key = "kcpa_" + randomBytes(32).toString("base64url");
  const record: AuditKeyRecord = { hash: sha(key), last4: key.slice(-4), createdAt: new Date().toISOString(), createdBy: by };
  await storeJSON(PREFIX, ID, record);
  return { key, record: { last4: record.last4, createdAt: record.createdAt, createdBy: record.createdBy } };
}

export async function revokeAuditKey(): Promise<void> {
  await deleteJSON(PREFIX, ID);
}

/** True only for the current key, compared in constant time. */
export async function auditKeyValid(presented: string | null | undefined): Promise<boolean> {
  const key = String(presented ?? "");
  if (!key.startsWith("kcpa_") || key.length < 40) return false;
  const r = (await getJSON(PREFIX, ID).catch(() => null)) as AuditKeyRecord | null;
  if (!r?.hash) return false;
  const a = Buffer.from(sha(key), "hex");
  const b = Buffer.from(r.hash, "hex");
  return a.length === b.length && timingSafeEqual(a, b);
}
