import assert from 'node:assert/strict';
import { test } from 'node:test';
import { evaluateSyntheticDelta } from '../src/index.js';

test('returns the deterministic synthetic conflict evaluation and checked alternative', () => {
  const receipt = evaluateSyntheticDelta({ fixture: 'delta' });
  assert.equal(receipt.data, 'synthetic');
  assert.equal(receipt.requested.status, 'INFEASIBLE');
  assert.equal(receipt.staged.status, 'FEASIBLE');
  assert.ok('checkerAccepted' in receipt.staged);
  assert.equal(receipt.staged.cost, 792_000);
  assert.deepEqual(evaluateSyntheticDelta({ fixture: 'delta' }), receipt);
});

test('rejects every input except the named synthetic fixture', () => {
  for (const payload of [null, [], {}, { fixture: 'other' }, { fixture: 'delta', project: 'SECRET' }]) {
    assert.throws(() => evaluateSyntheticDelta(payload), { message: 'VALIDATION' });
  }
});
