// Check requests and the vendor list behind the page's vendor search.
// Requests: one record each (`check-requests`). Vendors: Skyline's list as ONE
// document (thousands of rows, replaced whole by each import —
// `check-request-vendors/skyline`), plus the vendors people typed on a saved
// request, one record per vendor # (`check-request-vendors-typed`).

import "server-only";
import { createMapStore } from "@/lib/collectionStore";
import { getJSON, storeJSON } from "@/lib/storage";
import { mergeVendors, type CheckRequest, type Vendor } from "./types";

export const requests = createMapStore<CheckRequest>({ prefix: "check-requests" });
const typed = createMapStore<Vendor>({ prefix: "check-request-vendors-typed" });

type SkylineDoc = { vendors: Vendor[]; importedAt: string; importedBy: string | null; fileName: string };

export async function skylineVendors(): Promise<SkylineDoc | null> {
  const d = (await getJSON("check-request-vendors", "skyline").catch(() => null)) as SkylineDoc | null;
  return d && Array.isArray(d.vendors) ? d : null;
}

export async function saveSkylineVendors(doc: SkylineDoc) {
  await storeJSON("check-request-vendors", "skyline", doc);
}

export async function allVendors(): Promise<Vendor[]> {
  const [s, t] = await Promise.all([skylineVendors(), typed.all().catch(() => ({}))]);
  return mergeVendors(s?.vendors ?? [], Object.values(t));
}

/** Remember the vendor on a saved request, so it comes up next time. */
export async function learnVendor(r: CheckRequest) {
  const code = r.vendorCode.trim();
  if (!code || !r.vendorName.trim()) return;
  await typed.set(code.toUpperCase(), { code, name: r.vendorName.trim(), address: r.vendorAddress.trim(), source: "typed" });
}
