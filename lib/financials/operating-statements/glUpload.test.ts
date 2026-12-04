import { describe, it, expect } from "vitest";
import { isGlUploadUrl } from "./glUpload";

describe("GL upload URLs", () => {
  it("takes only our blob store's GL upload folder", () => {
    expect(isGlUploadUrl("https://abc.private.blob.vercel-storage.com/gl-uploads/11%20PALL-x1y2.xls")).toBe(true);
    expect(isGlUploadUrl("https://abc.private.blob.vercel-storage.com/deposits/x.pdf")).toBe(false);
    expect(isGlUploadUrl("https://evil.example.com/gl-uploads/x.xls")).toBe(false);
    expect(isGlUploadUrl(null)).toBe(false);
  });
});
