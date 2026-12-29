// A General Ledger file over what a request to the app can carry (Vercel's
// 4.5 MB body limit — a year-to-date PALL runs ~17 MB) goes straight to Blob
// from the browser, and the import reads it from there by URL. Client-safe.

export const GL_UPLOAD_PREFIX = "gl-uploads/";
export const GL_UPLOAD_MAX_BYTES = 100 * 1024 * 1024;
/** Above this, the page uploads to Blob first (leaves room for the form). */
export const GL_DIRECT_LIMIT_BYTES = 4 * 1024 * 1024;

/** A blob URL the GL import will read: our store, the GL upload folder only. */
export function isGlUploadUrl(url: unknown): url is string {
  return typeof url === "string" && /^https:\/\/[a-z0-9.-]+\.blob\.vercel-storage\.com\/gl-uploads\/[^?#]+$/i.test(url);
}
