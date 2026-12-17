import assert from 'node:assert/strict';
import { test } from 'node:test';
import { inspectTransition, type Capacity } from '../src/race-state.js';

const first = { winner: 'first', reserved: 60 };
const second = { winner: 'second', reserved: 60 };
const emptyOutbox = [undefined, undefined];

test('requires exactly one matching outbox for a concurrent reservation or approval', () => {
  const settled: Capacity = { epoch: 1, available: 0, winner: 'first' };
  assert.equal(inspectTransition(settled, [first, undefined]), 'COMMITTED');
  assert.equal(inspectTransition(settled, [first, second]), 'UNKNOWN');
  assert.equal(inspectTransition(settled, [undefined, second]), 'UNKNOWN');
  assert.equal(inspectTransition(settled, emptyOutbox), 'UNKNOWN');
});

test('distinguishes untouched, retryable and committed states when a delivery is replayed', () => {
  const ready: Capacity = { epoch: 0, available: 60, winner: 'unassigned' };
  assert.equal(inspectTransition(undefined, emptyOutbox), 'EMPTY');
  assert.equal(inspectTransition(ready, emptyOutbox), 'READY');
  assert.equal(inspectTransition(ready, [first, undefined]), 'UNKNOWN');
  assert.equal(inspectTransition(undefined, [first, undefined]), 'UNKNOWN');
  assert.equal(inspectTransition({ epoch: 1, available: 0, winner: 'second' }, [undefined, second]), 'COMMITTED');
});
