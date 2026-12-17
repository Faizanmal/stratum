import type { Allocation, Scenario } from './planning.js';

export function checkAllocation(scenario: Scenario, allocation: Allocation, claimedCost: number): boolean {
  if (allocation.size !== scenario.tasks.length || !Number.isSafeInteger(claimedCost) ||
      !Number.isSafeInteger(scenario.budget) || claimedCost < 0 || scenario.budget < 0) return false;
  const buckets = new Map(scenario.buckets.map(bucket => [bucket.id, bucket]));
  if (buckets.size !== scenario.buckets.length ||
      new Set(scenario.tasks.map(task => task.id)).size !== scenario.tasks.length) return false;
  const workerWeeks = new Set(scenario.buckets.map(bucket => JSON.stringify([bucket.worker, bucket.week])));
  if (workerWeeks.size !== scenario.buckets.length) return false;
  const used = new Map<string, number>();
  let cost = 0;
  for (const task of scenario.tasks) {
    const bucket = buckets.get(allocation.get(task.id) ?? '');
    if (!bucket || !bucket.skills.includes(task.skill) || bucket.week > task.deadlineWeek ||
        !Number.isSafeInteger(task.minutes) || task.minutes <= 0 ||
        !Number.isSafeInteger(bucket.minutes) || !Number.isSafeInteger(bucket.costPerMinute) ||
        bucket.costPerMinute < 0 || !Number.isSafeInteger(bucket.week) || bucket.week < 1 ||
        !Number.isSafeInteger(task.deadlineWeek)) return false;
    const minutes = (used.get(bucket.id) ?? 0) + task.minutes;
    if (!Number.isSafeInteger(minutes) || minutes > bucket.minutes) return false;
    used.set(bucket.id, minutes);
    for (const predecessor of task.after) {
      const previous = buckets.get(allocation.get(predecessor) ?? '');
      if (!previous || previous.week >= bucket.week) return false;
    }
    cost += task.minutes * bucket.costPerMinute;
    if (!Number.isSafeInteger(cost) || cost > scenario.budget) return false;
  }
  return cost === claimedCost;
}
