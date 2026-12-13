export type PlanId = "free" | "plus" | "plus_max" | "pro";

export const PLAN_QUOTAS_BYTES: Readonly<Record<PlanId, bigint>> = {
  free: 30_000_000_000n,
  plus: 250_000_000_000n,
  plus_max: 500_000_000_000n,
  pro: 1_000_000_000_000n,
};

export interface StorageUsage {
  usedBytes: bigint;
  reservedBytes?: bigint;
}

export function quotaFor(plan: PlanId): bigint {
  return PLAN_QUOTAS_BYTES[plan];
}

/** Returns true only when the requested allocation stays within the plan quota. */
export function canAllocate(plan: PlanId, usage: StorageUsage, incomingBytes: bigint): boolean {
  if (usage.usedBytes < 0n || incomingBytes < 0n) return false;
  const reserved = usage.reservedBytes ?? 0n;
  if (reserved < 0n) return false;
  return usage.usedBytes + reserved + incomingBytes <= quotaFor(plan);
}
