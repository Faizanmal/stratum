import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { stratumErrorCodes, workspaceRoles } from '@stratum/contracts';
import { hasPermission, parseWorkspaceRoute, requirePermission, StratumError, toPublicError,
  validateRoleGrant, validateWorkspaceSetup, WorkspaceRepository, workspaceMigrations, type SqlExecutor } from '../src/index.js';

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

class LoseRoleUpdateResponse implements SqlExecutor {
  private didLose = false;
  constructor(private readonly inner: SqlExecutor) {}

  async execute<Row extends Record<string, unknown> = Record<string, unknown>>(
    statement: string,
    parameters: readonly (string | number | null)[] = [],
  ): Promise<{ readonly rows: readonly Row[] }> {
    const result = await this.inner.execute<Row>(statement, parameters);
    if (!this.didLose && /^\s*UPDATE stratum_workspace_member\b/i.test(statement)) {
      this.didLose = true;
      throw new Error('simulated lost acknowledgement');
    }
    return result;
  }
}

function migrate(db: DatabaseSync): void {
  for (const migration of workspaceMigrations) for (const statement of migration.up) db.exec(statement);
}

test('roles enforce least privilege and deny missing or unrelated role grants', () => {
  assert.equal(hasPermission('administrator', 'roles:manage'), true);
  assert.equal(hasPermission('requester', 'commitments:request'), true);
  assert.equal(hasPermission('requester', 'approvals:review'), false);
  assert.equal(hasPermission('planner', 'execution:manage'), false);
  assert.equal(hasPermission('auditor', 'reservations:manage'), false);
  assert.equal(hasPermission(undefined, 'workspace:read'), false);
  assert.throws(() => requirePermission(undefined, 'workspace:read'), (error: unknown) =>
    error instanceof StratumError && error.code === 'FORBIDDEN');
});

test('public errors cover every standard code without revealing underlying service or database detail', () => {
  for (const code of stratumErrorCodes) {
    const mapped = toPublicError(new StratumError(code));
    assert.equal(mapped.code, code);
    assert.ok(mapped.message.length > 0);
  }
  assert.equal(toPublicError(new StratumError('TIMEOUT')).code, 'TIMEOUT');
  assert.equal(toPublicError(new StratumError('TIMEOUT')).retryable, true);
  assert.equal(toPublicError(new StratumError('RATE_LIMITED')).retryable, true);
  assert.equal(toPublicError(new StratumError('INFEASIBLE')).retryable, false);
  assert.equal(toPublicError(new StratumError('FORBIDDEN')).retryable, false);
  const publicError = toPublicError(new Error('secret database hostname and SQL text'));
  assert.deepEqual(publicError, {
    code: 'INTERNAL', message: 'The workspace request could not be completed.', retryable: true,
  });
});

test('non-administrator roles are denied roles:manage and workspace:configure', () => {
  for (const role of workspaceRoles) {
    const isAdmin = role === 'administrator';
    assert.equal(hasPermission(role, 'roles:manage'), isAdmin);
    assert.equal(hasPermission(role, 'workspace:configure'), isAdmin);
    if (!isAdmin) {
      assert.throws(() => requirePermission(role, 'roles:manage'),
        (error: unknown) => error instanceof StratumError && error.code === 'FORBIDDEN');
    }
  }
});

test('only declared product-foundation routes resolve', () => {
  assert.equal(parseWorkspaceRoute('settings'), 'settings');
  assert.throws(() => parseWorkspaceRoute('../admin'), (error: unknown) => error instanceof StratumError && error.code === 'VALIDATION');
  assert.throws(() => parseWorkspaceRoute('execution'), (error: unknown) => error instanceof StratumError && error.code === 'VALIDATION');
});

test('onboarding validates currency, timezone, project key and bounded workspace name', () => {
  assert.deepEqual(validateWorkspaceSetup({
    name: 'Delivery Ops', currency: 'usd', timeZone: 'Asia/Kolkata', defaultProjectKey: 'stratum_1',
  }), { name: 'Delivery Ops', currency: 'USD', timeZone: 'Asia/Kolkata', defaultProjectKey: 'STRATUM_1' });
  assert.throws(() => validateWorkspaceSetup({ name: 'x', currency: 'US$', timeZone: 'Mars/Phobos', defaultProjectKey: null }),
    (error: unknown) => error instanceof StratumError && error.code === 'VALIDATION');
});

test('schema migration is idempotent, rolls back cleanly, and re-applies on an isolated test database', () => {
  using db = new DatabaseSync(':memory:');
  migrate(db);
  db.prepare(`INSERT INTO stratum_workspace
    (workspace_key, name, currency, time_zone, default_project_key, status, created_by, schema_version)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)`).run('install', 'Test', 'USD', 'UTC', null, 'ACTIVE', 'admin', 1);
  // Repeat migration up: existing row must be preserved.
  migrate(db);
  const preserved = db.prepare('SELECT name FROM stratum_workspace WHERE workspace_key = ?').get('install') as { name?: string } | undefined;
  assert.equal(preserved?.name, 'Test');
  // Roll back all workspace migrations.
  for (const migration of [...workspaceMigrations].reverse()) for (const statement of migration.down) db.exec(statement);
  const tables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 'stratum_workspace%'").all();
  assert.equal(tables.length, 0);
  // Re-apply cleanly after rollback.
  migrate(db);
  const recreated = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 'stratum_workspace%'").all();
  assert.equal(recreated.length, 3);
});

test('workspace bootstrap is installation-local and non-members are denied', async () => {
  using installA = new DatabaseSync(':memory:');
  using installB = new DatabaseSync(':memory:');
  migrate(installA);
  migrate(installB);
  const repositoryA = new WorkspaceRepository(new SqliteExecutor(installA));
  const repositoryB = new WorkspaceRepository(new SqliteExecutor(installB));
  const setup = { name: 'Synthetic Delivery', currency: 'USD', timeZone: 'UTC', defaultProjectKey: null };

  assert.deepEqual(await repositoryA.state('owner-a'), { status: 'UNINITIALIZED', canInitialize: false });
  const saved = await repositoryA.initialize('owner-a', setup);
  assert.equal(saved.status, 'ACTIVE');
  assert.equal((await repositoryA.state('owner-a')).status, 'ACTIVE');
  await assert.rejects(repositoryA.state('owner-b'), (error: unknown) => error instanceof StratumError && error.code === 'FORBIDDEN');
  assert.deepEqual(await repositoryB.state('owner-a'), { status: 'UNINITIALIZED', canInitialize: false });
});

test('bootstrap creator can retry after the initial row is written', async () => {
  using db = new DatabaseSync(':memory:');
  migrate(db);
  const executor = new SqliteExecutor(db);
  await executor.execute(`INSERT INTO stratum_workspace
    (workspace_key, name, currency, time_zone, default_project_key, status, created_by, schema_version)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)`, ['install', 'Synthetic Delivery', 'USD', 'UTC', null, 'BOOTSTRAPPING', 'admin-a', 1]);
  const repository = new WorkspaceRepository(executor);
  const result = await repository.initialize('admin-a', {
    name: 'Synthetic Delivery', currency: 'USD', timeZone: 'UTC', defaultProjectKey: null,
  });
  assert.equal(result.status, 'ACTIVE');
  await assert.rejects(repository.initialize('admin-b', {
    name: 'Other Workspace', currency: 'USD', timeZone: 'UTC', defaultProjectKey: null,
  }), (error: unknown) => error instanceof StratumError && error.code === 'FORBIDDEN');
});

test('role grants record the authorizer, enforce expected versions and replay idempotently', async () => {
  using db = new DatabaseSync(':memory:');
  migrate(db);
  const repository = new WorkspaceRepository(new SqliteExecutor(db));
  const owner = 'workspace-admin';
  await repository.initialize(owner, { name: 'Synthetic Delivery', currency: 'USD', timeZone: 'UTC', defaultProjectKey: null });
  const input = {
    targetAccountId: 'planner-account', role: 'planner' as const, expectedVersion: 0,
    idempotencyKey: 'a5e4a7d5-b1aa-4b87-b923-32af7d25faaa',
  };
  const first = await repository.grantRole(owner, input);
  const replay = await repository.grantRole(owner, input);
  assert.deepEqual(first, replay);
  assert.equal(first.version, 1);
  const member = (await repository.listMembers()).find(value => value.account_id === input.targetAccountId);
  assert.equal(member?.granted_by, owner);
  await assert.rejects(repository.grantRole(owner, { ...input, role: 'auditor' }),
    (error: unknown) => error instanceof StratumError && error.code === 'CONFLICT');
  await assert.rejects(repository.grantRole(owner, {
    ...input, expectedVersion: 9, idempotencyKey: 'b9d8c7e6-f5a4-4b32-9123-abcdefabcdef',
  }), (error: unknown) => error instanceof StratumError && error.code === 'STALE_VERSION');
});

test('role grant recovers a database write whose acknowledgement was lost', async () => {
  using db = new DatabaseSync(':memory:');
  migrate(db);
  const base = new SqliteExecutor(db);
  await new WorkspaceRepository(base).initialize('workspace-admin', {
    name: 'Synthetic Delivery', currency: 'USD', timeZone: 'UTC', defaultProjectKey: null,
  });
  const repository = new WorkspaceRepository(new LoseRoleUpdateResponse(base));
  const receipt = await repository.grantRole('workspace-admin', {
    targetAccountId: 'planner-account', role: 'planner', expectedVersion: 0,
    idempotencyKey: '64e90f9b-f340-4c52-8e90-f270c2e11362',
  });
  assert.equal(receipt.status, 'COMMITTED');
  assert.equal((await repository.listMembers()).find(value => value.account_id === 'planner-account')?.last_action_id,
    receipt.idempotencyKey);
});

test('malformed role grants fail closed with VALIDATION and sole administrator cannot be demoted', async () => {
  for (const badPayload of [null, undefined, 'bad', {}, {
    targetAccountId: 'a', role: 'planner', expectedVersion: 0, idempotencyKey: 'not-a-uuid',
  }, {
    targetAccountId: 'valid-user', role: 'superadmin', expectedVersion: 0,
    idempotencyKey: 'a5e4a7d5-b1aa-4b87-b923-32af7d25faaa',
  }, {
    targetAccountId: 'valid-user', role: 'planner', expectedVersion: -1,
    idempotencyKey: 'a5e4a7d5-b1aa-4b87-b923-32af7d25faaa',
  }]) {
    assert.throws(() => validateRoleGrant(badPayload),
      (error: unknown) => error instanceof StratumError && error.code === 'VALIDATION');
  }

  using db = new DatabaseSync(':memory:');
  migrate(db);
  const repository = new WorkspaceRepository(new SqliteExecutor(db));
  await repository.initialize('sole-admin', {
    name: 'Synthetic Delivery', currency: 'USD', timeZone: 'UTC', defaultProjectKey: null,
  });
  await assert.rejects(repository.grantRole('sole-admin', {
    targetAccountId: 'sole-admin', role: 'auditor', expectedVersion: 1,
    idempotencyKey: '11111111-2222-4333-8444-555555555555',
  }), (error: unknown) => error instanceof StratumError && error.code === 'CONFLICT');

  // Once a second administrator exists, the first can be updated cleanly.
  await repository.grantRole('sole-admin', {
    targetAccountId: 'second-admin', role: 'administrator', expectedVersion: 0,
    idempotencyKey: '22222222-3333-4444-8555-666666666666',
  });
  const demoted = await repository.grantRole('second-admin', {
    targetAccountId: 'sole-admin', role: 'auditor', expectedVersion: 1,
    idempotencyKey: '33333333-4444-4555-8666-777777777777',
  });
  assert.equal(demoted.role, 'auditor');
  assert.equal(demoted.version, 2);

  const members = await repository.members();
  assert.equal(members.length, 2);
  assert.equal('last_action_id' in (members[0] as unknown as Record<string, unknown>), false);
});
