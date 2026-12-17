import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkAllocation } from '../src/checker.js';
import { syntheticProbe } from '../src/fixture.js';
import { solve, type Scenario } from '../src/planning.js';
import { solveVerified, solveWithLeases } from '../src/verified-planning.js';

const scenario: Scenario = {
  tasks: [
    { id: 'review', skill: 'design', minutes: 25, deadlineWeek: 1, after: [] },
    { id: 'handoff', skill: 'delivery', minutes: 20, deadlineWeek: 2, after: ['review'] },
  ],
  buckets: [
    { id: 'early', worker: 'a', week: 1, minutes: 30, skills: ['design', 'delivery'], costPerMinute: 5 },
    { id: 'late', worker: 'a', week: 2, minutes: 30, skills: ['delivery'], costPerMinute: 6 },
    { id: 'alternate', worker: 'b', week: 2, minutes: 30, skills: ['delivery'], costPerMinute: 3 },
  ],
  budget: 200,
};

test('evaluates the synthetic commitment collision and staged alternative', () => {
  const receipt = syntheticProbe();
  assert.equal(receipt.requested.status, 'INFEASIBLE');
  assert.equal(receipt.staged.status, 'FEASIBLE');
  assert.ok('checkerAccepted' in receipt.staged);
  assert.equal(receipt.staged.cost, 792_000);
});

test('chooses the cheapest valid allocation and independently checks it', () => {
  const result = solve(scenario);
  assert.equal(result.status, 'FEASIBLE');
  assert.equal(result.cost, 185);
  assert.equal(result.optimal, true);
  assert.equal(checkAllocation(scenario, result.allocation, result.cost), true);
  assert.equal(checkAllocation(scenario, result.allocation, result.cost - 1), false);
  assert.equal(checkAllocation(scenario, new Map([['review', 'early'], ['handoff', 'early']]), 225), false);
});

test('detects a skill bottleneck even when total capacity fits', () => {
  const buckets = scenario.buckets.map(bucket => ({ ...bucket, skills: ['delivery'] }));
  assert.equal(solve({ ...scenario, buckets }).status, 'INFEASIBLE');
});

test('evaluates simultaneous commitments against shared qualified capacity', () => {
  const shared: Scenario = {
    budget: 1_000,
    buckets: [{ id: 'shared', worker: 'engineer', week: 1, minutes: 60, skills: ['delivery'], costPerMinute: 2 }],
    tasks: [
      { id: 'commitment-one', skill: 'delivery', minutes: 40, deadlineWeek: 1, after: [] },
      { id: 'commitment-two', skill: 'delivery', minutes: 30, deadlineWeek: 1, after: [] },
    ],
  };
  for (const task of shared.tasks) assert.equal(solveVerified({ ...shared, tasks: [task] }).status, 'FEASIBLE');
  assert.equal(solveVerified(shared).status, 'INFEASIBLE');
  const enough = solveVerified({ ...shared, buckets: shared.buckets.map(bucket => ({ ...bucket, minutes: 70 })) });
  assert.equal(enough.status, 'FEASIBLE');
  assert.equal(enough.checkerAccepted, true);
});

test('enforces held capacity and expiry at the exact server clock boundary', () => {
  const lease = { bucket: 'early', minutes: 10, expiresAt: 1_000, status: 'HELD' } as const;
  assert.equal(solveWithLeases(scenario, [lease], 999).status, 'INFEASIBLE');
  const available = solveWithLeases(scenario, [lease], 1_000);
  assert.equal(available.status, 'FEASIBLE');
  assert.equal(available.checkerAccepted, true);
  assert.equal(solveWithLeases(scenario, [{ ...lease, status: 'APPROVED' }], 1_000).status, 'INFEASIBLE');
  assert.equal(solveWithLeases(scenario, [{ ...lease, minutes: 31 }], 999).status, 'UNKNOWN');
  assert.equal(solveWithLeases(scenario, [{ ...lease, bucket: 'missing' }], 999).status, 'UNKNOWN');
});

test('rejects dependencies that cannot finish before a deadline despite available hours', () => {
  const tasks = scenario.tasks.map(task => ({ ...task, deadlineWeek: 1 }));
  const buckets = scenario.buckets.map(bucket => ({ ...bucket, minutes: 100 }));
  assert.equal(solveVerified({ ...scenario, buckets, tasks }).status, 'INFEASIBLE');
});

test('fails closed on duplicate capacity and exhausted search', () => {
  const bucket = scenario.buckets[0]!;
  const buckets = [...scenario.buckets, { ...bucket, id: 'duplicate-capacity' }];
  assert.equal(solve({ ...scenario, buckets }).status, 'UNKNOWN');
  assert.equal(solve(scenario, 1).status, 'UNKNOWN');
  const incumbent = solve(scenario, 3);
  assert.equal(incumbent.status, 'FEASIBLE');
  assert.equal(incumbent.optimal, false);
  assert.equal(checkAllocation(scenario, incumbent.allocation, incumbent.cost), true);
});

test('matches exhaustive enumeration on a seeded sample of small instances', () => {
  let seed = 90423;
  const next = (modulus: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed % modulus;
  };
  for (let index = 0; index < 64; index++) {
    const candidate: Scenario = {
      buckets: scenario.buckets.map(bucket => ({ ...bucket, minutes: next(40), costPerMinute: next(7) })),
      tasks: [
        { id: 'x', skill: next(3) === 0 ? 'design' : 'delivery', minutes: next(30) + 1, deadlineWeek: 2, after: [] },
        { id: 'y', skill: 'delivery', minutes: next(25) + 1, deadlineWeek: 2, after: next(3) === 0 ? ['x'] : [] },
      ],
      budget: next(150),
    };
    const [first, second] = candidate.tasks;
    assert.ok(first && second);
    let minimum = Infinity;
    for (const a of candidate.buckets) {
      for (const b of candidate.buckets) {
        const assignment = new Map([[first.id, a.id], [second.id, b.id]]);
        const cost = first.minutes * a.costPerMinute + second.minutes * b.costPerMinute;
        if (checkAllocation(candidate, assignment, cost)) minimum = Math.min(minimum, cost);
      }
    }
    const result = solve(candidate);
    if (minimum === Infinity) assert.equal(result.status, 'INFEASIBLE');
    else {
      assert.equal(result.status, 'FEASIBLE');
      assert.equal(result.cost, minimum);
      assert.equal(checkAllocation(candidate, result.allocation, result.cost), true);
    }
  }
});
