import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { createProbeReceipt } from '../src/migration.js';

test('receipt DDL is repeatable and preserves the existing row and uniqueness constraint in SQLite', () => {
  using db = new DatabaseSync(':memory:');
  db.exec(createProbeReceipt);
  const insert = db.prepare('INSERT INTO phase_zero_run VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
  insert.run('synthetic-id', 'synthetic-actor', 2, 1, 1, null, 1, 0, 1, 0);
  db.exec(createProbeReceipt);
  assert.equal(db.prepare('SELECT COUNT(*) AS rows FROM phase_zero_run').get()?.rows, 1);
  assert.throws(() => insert.run('synthetic-id', 'duplicate-actor', 2, 1, 1, null, 1, 0, 1, 0), /UNIQUE constraint/);
});
