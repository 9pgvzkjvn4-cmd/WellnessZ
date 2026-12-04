import { describe, expect, it } from "vitest";
import { lintText, runCopyLint } from "../../scripts/copy-lint";

describe("copy lint", () => {
  it("finds forbidden claim words", () => {
    expect(lintText("x.tsx", "This will cure your back")).toHaveLength(1);
    expect(lintText("x.tsx", "Healing breath")).toHaveLength(1);
    expect(lintText("x.tsx", "Supports a healthy back")).toHaveLength(0);
  });
  it("passes on the whole product", () => {
    expect(runCopyLint()).toEqual([]);
  });
});
