import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { StratumError, WorkspaceRepository, workspaceMigrations, type SqlExecutor } from '@stratum/foundation';
import { createProbeReceipt } from '../src/migration.js';
import { withPublicWorkspaceErrors } from '../src/workspace.js';

class SqliteExecutor implements SqlExecutor {
  constructor(private readonly db: DatabaseSync) {}

  async execute<Row extends Record<string, unknown> = Record<string, unknown>>(
    statement: string,
    parameters: readonly (string | number | null)[] = [],
  ): Promise<{ readonly rows: readonly Row[] }> {
    const query = this.db.prepare(statement);
    if (/^\s*SELECT\b/i.test(statement)) {
      return { rows: query.all(...parameters) as Row[] };
    }
    query.run(...parameters);
    return { rows: [] };
  }
}

test('withPublicWorkspaceErrors redacts internal errors and preserves StratumError codes', async () => {
  await assert.rejects(
    withPublicWorkspaceErrors(async () => {
      throw new Error('SELECT * FROM secret_table WHERE token = xyz');
    }),
    (error: unknown) =>
      error instanceof Error &&
      error.message === 'INTERNAL: The workspace request could not be completed.' &&
      !error.message.includes('secret_table'),
  );

  await assert.rejects(
    withPublicWorkspaceErrors(async () => {
      throw new StratumError('FORBIDDEN');
    }),
    (error: unknown) =>
      error instanceof Error && error.message === 'FORBIDDEN: You do not have access to this workspace action.',
  );
});

test('synthetic fixture tables and workspace tables remain isolated across migrations and rollbacks', async () => {
  using installA = new DatabaseSync(':memory:');
  using installB = new DatabaseSync(':memory:');

  for (const db of [installA, installB]) {
    db.exec(createProbeReceipt);
    for (const migration of workspaceMigrations) {
      for (const statement of migration.up) db.exec(statement);
    }
  }

  // Insert a synthetic Phase 00 probe receipt into install A only.
  installA
    .prepare('INSERT INTO phase_zero_run VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .run('synthetic-run-a', 'actor-a', 2, 1, 1, null, 1, 0, 1, 0);

  const repoA = new WorkspaceRepository(new SqliteExecutor(installA));
  const repoB = new WorkspaceRepository(new SqliteExecutor(installB));

  // Workspace in install A is still UNINITIALIZED despite synthetic probe data.
  assert.deepEqual(await repoA.state('actor-a'), { status: 'UNINITIALIZED', canInitialize: false });

  await repoA.initialize('actor-a', {
    name: 'Install A Workspace',
    currency: 'USD',
    timeZone: 'UTC',
    defaultProjectKey: 'SYNTHA',
  });
  await repoB.initialize('actor-b', {
    name: 'Install B Workspace',
    currency: 'EUR',
    timeZone: 'Europe/Berlin',
    defaultProjectKey: 'SYNTHB',
  });

  // Two installations hold completely independent workspace records and membership lists.
  const stateA = await repoA.state('actor-a');
  const stateB = await repoB.state('actor-b');
  assert.equal(stateA.status, 'ACTIVE');
  assert.equal(stateB.status, 'ACTIVE');
  assert.equal(stateA.workspace.currency, 'USD');
  assert.equal(stateB.workspace.currency, 'EUR');
  await assert.rejects(repoA.state('actor-b'), (error: unknown) => error instanceof StratumError && error.code === 'FORBIDDEN');
  await assert.rejects(repoB.state('actor-a'), (error: unknown) => error instanceof StratumError && error.code === 'FORBIDDEN');

  // Rolling back Phase 01 workspace migrations in install A preserves the synthetic probe table.
  for (const migration of [...workspaceMigrations].reverse()) {
    for (const statement of migration.down) installA.exec(statement);
  }
  const probeRow = installA.prepare('SELECT run_id FROM phase_zero_run WHERE run_id = ?').get('synthetic-run-a') as { run_id?: string } | undefined;
  assert.equal(probeRow?.run_id, 'synthetic-run-a');
  // Install B workspace remains completely unaffected by install A rollback.
  const stateBAfter = await repoB.state('actor-b');
  assert.equal(stateBAfter.status, 'ACTIVE');
});
