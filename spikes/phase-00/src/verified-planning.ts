import { checkAllocation } from './checker.js';
import { solve, type Scenario } from './planning.js';

export interface CapacityLease {
  bucket: string;
  minutes: number;
  expiresAt: number;
  status: 'HELD' | 'APPROVED';
}

export function solveVerified(scenario: Scenario, nodeLimit?: number) {
  const result = solve(scenario, nodeLimit);
  if (result.status !== 'FEASIBLE') return result;
  if (!checkAllocation(scenario, result.allocation, result.cost)) return { status: 'UNKNOWN' as const, visited: result.visited };
  return { ...result, checkerAccepted: true as const };
}

export function solveWithLeases(scenario: Scenario, leases: readonly CapacityLease[], now: number) {
  const invalid = { status: 'UNKNOWN' as const, visited: 0 };
  if (!Number.isSafeInteger(now) || now < 0) return invalid;
  const reserved = new Map(scenario.buckets.map(bucket => [bucket.id, 0]));
  for (const lease of leases) {
    if (!reserved.has(lease.bucket) || !Number.isSafeInteger(lease.minutes) || lease.minutes <= 0 ||
        !Number.isSafeInteger(lease.expiresAt) || lease.expiresAt < 0 ||
        (lease.status !== 'HELD' && lease.status !== 'APPROVED')) return invalid;
    if (lease.status === 'HELD' && now >= lease.expiresAt) continue;
    const minutes = (reserved.get(lease.bucket) ?? 0) + lease.minutes;
    if (!Number.isSafeInteger(minutes)) return invalid;
    reserved.set(lease.bucket, minutes);
  }
  return solveVerified({ ...scenario, buckets: scenario.buckets.map(bucket => ({
    ...bucket, minutes: bucket.minutes - (reserved.get(bucket.id) ?? 0),
  })) });
}
