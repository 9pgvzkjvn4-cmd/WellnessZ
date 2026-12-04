import { describe, expect, it } from "vitest";
import { accessibleBrand, contrast } from "../../src/lib/color";

describe("brand colour contrast", () => {
  it("darkens a light brand colour until it reaches 4.5:1 against white and the page", () => {
    const c = accessibleBrand("#f4c542");
    expect(contrast(c, "#ffffff")).toBeGreaterThanOrEqual(4.5);
    expect(contrast(c, "#f5ecdf")).toBeGreaterThanOrEqual(4.5);
  });
  it("keeps a colour that already passes", () => {
    expect(accessibleBrand("#6e2b22")).toBe("#6e2b22");
  });
  it("all seeded workspace colours pass after adjustment", () => {
    for (const c of ["#7a3e9d", "#1f6f5c", "#2b5ea7", "#c4661a"]) {
      expect(contrast(accessibleBrand(c), "#ffffff")).toBeGreaterThanOrEqual(4.5);
    }
  });
});
