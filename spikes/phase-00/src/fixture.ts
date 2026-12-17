import type { Scenario, Task } from './planning.js';
import { solveWithLeases } from './verified-planning.js';

const build = (id: string, hours: number, deadlineWeek: number, after: string[] = []): Task =>
  ({ id, skill: 'delivery', minutes: hours * 60, deadlineWeek, after });

// Each worker has 40 hours per week. Existing allocations are fixed synthetic work.
const occupied = ['Alpha', 'Alpha', 'Alpha', 'Alpha', 'Beta', 'Beta', 'Beta', 'Gamma', 'Gamma'];
const residual = Array.from({ length: 12 }, (_, index) => ({
  id: `pool-${index + 1}`,
  worker: `worker-${index % 3 + 1}`,
  week: Math.floor(index / 3) + 1,
  minutes: occupied[index] ? 0 : 40 * 60,
  skills: ['delivery'],
  costPerMinute: 100 + 10 * (index % 3),
}));

export function syntheticProbe() {
  function evaluate(deltaHours: number) {
    const scenario: Scenario = {
      buckets: residual,
      budget: 3_500_000,
      tasks: Array.from({ length: deltaHours / 20 }, (_, index) => build(`Delta ${index + 1}`, 20, 4)),
    };
    const result = solveWithLeases(scenario, [], 0);
    if (result.status !== 'FEASIBLE') return result;
    const { allocation, ...receipt } = result;
    return { ...receipt, allocation: Array.from(allocation.entries()) };
  }
  return { data: 'synthetic', requested: evaluate(200), staged: evaluate(120) };
}
