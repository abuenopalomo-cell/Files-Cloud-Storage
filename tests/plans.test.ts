import { describe, expect, it } from "vitest";
import { canAllocate, quotaFor } from "../src/plans.js";

describe("plan quotas", () => {
  it("defines the agreed decimal storage limits", () => {
    expect(quotaFor("free")).toBe(30_000_000_000n);
    expect(quotaFor("plus")).toBe(250_000_000_000n);
    expect(quotaFor("plus_max")).toBe(500_000_000_000n);
    expect(quotaFor("pro")).toBe(1_000_000_000_000n);
  });

  it("allows an allocation exactly up to the quota", () => {
    expect(canAllocate("free", { usedBytes: 29_000_000_000n }, 1_000_000_000n)).toBe(true);
  });

  it("rejects allocations above quota and negative values", () => {
    expect(canAllocate("free", { usedBytes: 30_000_000_000n }, 1n)).toBe(false);
    expect(canAllocate("free", { usedBytes: 0n }, -1n)).toBe(false);
  });

  it("accounts for reserved upload space", () => {
    expect(canAllocate("free", {
      usedBytes: 29_000_000_000n,
      reservedBytes: 1_000_000_000n,
    }, 1n)).toBe(false);
  });
});
