export interface Bucket {
  id: string;
  worker: string;
  week: number;
  minutes: number;
  skills: readonly string[];
  costPerMinute: number;
}

export interface Task {
  id: string;
  skill: string;
  minutes: number;
  deadlineWeek: number;
  after: readonly string[];
}

export interface Scenario {
  tasks: readonly Task[];
  buckets: readonly Bucket[];
  budget: number;
}

export type Allocation = ReadonlyMap<string, string>;
export type Result =
  | { status: 'FEASIBLE'; allocation: Allocation; cost: number; visited: number; optimal: boolean }
  | { status: 'INFEASIBLE' | 'UNKNOWN'; visited: number };

function validInteger(value: number, minimum: number): boolean {
  return Number.isSafeInteger(value) && value >= minimum;
}

function supported({ tasks, buckets, budget }: Scenario): boolean {
  if (tasks.length > 32 || buckets.length > 128 || !validInteger(budget, 0)) return false;
  const prior = new Set<string>();
  let totalEffort = 0;
  for (const task of tasks) {
    if (!task.id || !task.skill || prior.has(task.id) || !validInteger(task.minutes, 1) ||
        !validInteger(task.deadlineWeek, 1) || task.after.some(id => !prior.has(id))) return false;
    prior.add(task.id);
    totalEffort += task.minutes;
  }
  const ids = new Set<string>();
  const workersByWeek = new Map<number, Set<string>>();
  let maxRate = 0;
  for (const bucket of buckets) {
    if (!bucket.id || !bucket.worker || ids.has(bucket.id) || !validInteger(bucket.week, 1) ||
        !validInteger(bucket.minutes, 0) || !validInteger(bucket.costPerMinute, 0)) return false;
    ids.add(bucket.id);
    const workers = workersByWeek.get(bucket.week) ?? new Set<string>();
    if (workers.has(bucket.worker)) return false;
    workers.add(bucket.worker);
    workersByWeek.set(bucket.week, workers);
    maxRate = Math.max(maxRate, bucket.costPerMinute);
  }
  return validInteger(totalEffort, 0) && validInteger(totalEffort * maxRate, 0);
}

/** Exact cost minimization for synthetic tasks occupying one worker-week each. Tasks arrive in topological order. */
export function solve(scenario: Scenario, nodeLimit = 100_000): Result {
  if (!supported(scenario) || !validInteger(nodeLimit, 1)) return { status: 'UNKNOWN', visited: 0 };
  const { tasks, buckets, budget } = scenario;
  const candidates = tasks.map(task => buckets.filter(bucket =>
    bucket.skills.includes(task.skill) && bucket.week <= task.deadlineWeek && bucket.minutes >= task.minutes
  ).sort((left, right) => left.costPerMinute - right.costPerMinute));
  const remaining = new Map(buckets.map(bucket => [bucket.id, bucket.minutes]));
  const assigned = new Map<string, Bucket>();
  let best: { allocation: Allocation; cost: number } | undefined;
  let visited = 0;
  let exhausted = false;

  function search(index: number, cost: number): void {
    if (visited >= nodeLimit) {
      exhausted = true;
      return;
    }
    visited++;
    if (cost > budget || (best && cost >= best.cost)) return;
    const task = tasks[index];
    if (!task) {
      best = { allocation: new Map(Array.from(assigned, ([id, bucket]) => [id, bucket.id])), cost };
      return;
    }
    for (const bucket of candidates[index] ?? []) {
      if (exhausted) break;
      const available = remaining.get(bucket.id) ?? 0;
      if (available < task.minutes || task.after.some(id =>
        (assigned.get(id)?.week ?? Infinity) >= bucket.week)) continue;
      assigned.set(task.id, bucket);
      remaining.set(bucket.id, available - task.minutes);
      search(index + 1, cost + task.minutes * bucket.costPerMinute);
      remaining.set(bucket.id, available);
      assigned.delete(task.id);
    }
  }

  search(0, 0);
  if (best) return { status: 'FEASIBLE', ...best, optimal: !exhausted, visited };
  return { status: exhausted ? 'UNKNOWN' : 'INFEASIBLE', visited };
}
