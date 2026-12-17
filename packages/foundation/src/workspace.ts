import { workspaceRoles, type WorkspaceMember, type WorkspaceRecord, type WorkspaceRole, type WorkspaceRoleGrantInput,
  type WorkspaceRoleGrantReceipt, type WorkspaceSetupInput, type WorkspaceState } from '@stratum/contracts';
import { StratumError } from './errors.js';

export interface SqlExecutor {
  execute<Row extends Record<string, unknown> = Record<string, unknown>>(
    statement: string,
    parameters?: readonly (string | number | null)[],
  ): Promise<{ readonly rows: readonly Row[] }>;
}

export interface WorkspaceRow extends Record<string, unknown> {
  workspace_key: string;
  name: string;
  currency: string;
  time_zone: string;
  default_project_key: string | null;
  status: 'BOOTSTRAPPING' | 'ACTIVE';
  created_by: string;
  schema_version: number;
}

export interface MemberRow extends Record<string, unknown> {
  account_id: string;
  role: WorkspaceRole;
  granted_by: string;
  version: number;
  last_action_id: string | null;
}

interface RoleChangeRow extends Record<string, unknown> {
  action_id: string;
  actor_id: string;
  target_account_id: string;
  role: WorkspaceRole;
  expected_version: number;
  status: 'PENDING' | 'COMMITTED' | 'REJECTED';
}

export const workspaceMigrations = [
  {
    id: 'phase-one-workspace-v1',
    up: [
      `CREATE TABLE IF NOT EXISTS stratum_workspace (
        workspace_key VARCHAR(32) PRIMARY KEY NOT NULL,
        name VARCHAR(120) NOT NULL,
        currency CHAR(3) NOT NULL,
        time_zone VARCHAR(80) NOT NULL,
        default_project_key VARCHAR(16),
        status VARCHAR(20) NOT NULL,
        created_by VARCHAR(128) NOT NULL,
        schema_version INT NOT NULL
      )`,
      `CREATE TABLE IF NOT EXISTS stratum_workspace_member (
        account_id VARCHAR(128) PRIMARY KEY NOT NULL,
        role VARCHAR(40) NOT NULL,
        granted_by VARCHAR(128) NOT NULL,
        version INT NOT NULL,
        last_action_id VARCHAR(36)
      )`,
      `CREATE TABLE IF NOT EXISTS stratum_workspace_role_change (
        action_id VARCHAR(36) PRIMARY KEY NOT NULL,
        actor_id VARCHAR(128) NOT NULL,
        target_account_id VARCHAR(128) NOT NULL,
        role VARCHAR(40) NOT NULL,
        expected_version INT NOT NULL,
        status VARCHAR(20) NOT NULL,
        created_at VARCHAR(32) NOT NULL
      )`,
    ],
    down: [
      'DROP TABLE IF EXISTS stratum_workspace_role_change',
      'DROP TABLE IF EXISTS stratum_workspace_member',
      'DROP TABLE IF EXISTS stratum_workspace',
    ],
  },
] as const;

export function validateWorkspaceSetup(value: unknown): WorkspaceSetupInput {
  if (!value || typeof value !== 'object') throw new StratumError('VALIDATION');
  const input = value as Record<string, unknown>;
  const name = typeof input.name === 'string' ? input.name.trim() : '';
  const currency = typeof input.currency === 'string' ? input.currency.trim().toUpperCase() : '';
  const timeZone = typeof input.timeZone === 'string' ? input.timeZone.trim() : '';
  const projectValue = input.defaultProjectKey;
  const defaultProjectKey = projectValue === null || projectValue === '' ? null
    : typeof projectValue === 'string' ? projectValue.trim().toUpperCase() : undefined;

  if (name.length < 2 || name.length > 120 || !/^[A-Z]{3}$/.test(currency) ||
      typeof defaultProjectKey === 'undefined' ||
      (defaultProjectKey !== null && !/^[A-Z][A-Z0-9_]{1,15}$/.test(defaultProjectKey))) {
    throw new StratumError('VALIDATION');
  }
  try {
    new Intl.DateTimeFormat('en', { timeZone }).format(0);
  } catch {
    throw new StratumError('VALIDATION');
  }
  return { name, currency, timeZone, defaultProjectKey };
}

function toRecord(row: WorkspaceRow): WorkspaceRecord {
  if (row.status !== 'ACTIVE') throw new StratumError('UNKNOWN_CONTEXT');
  return {
    name: row.name,
    currency: row.currency,
    timeZone: row.time_zone,
    defaultProjectKey: row.default_project_key,
    status: 'ACTIVE',
    createdBy: row.created_by,
    schemaVersion: row.schema_version,
  };
}

function requireAccountId(value: unknown): asserts value is string {
  if (typeof value !== 'string' || value.length < 2 || value.length > 128 || /[\s\u0000-\u001f]/.test(value)) {
    throw new StratumError('VALIDATION');
  }
}

export function validateRoleGrant(value: unknown): WorkspaceRoleGrantInput {
  if (!value || typeof value !== 'object') throw new StratumError('VALIDATION');
  const candidate = value as Record<string, unknown>;
  requireAccountId(candidate.targetAccountId);
  if (typeof candidate.role !== 'string' || !workspaceRoles.includes(candidate.role as WorkspaceRole) ||
      typeof candidate.expectedVersion !== 'number' || !Number.isSafeInteger(candidate.expectedVersion) ||
      candidate.expectedVersion < 0 ||
      typeof candidate.idempotencyKey !== 'string' ||
      !/^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i.test(candidate.idempotencyKey)) {
    throw new StratumError('VALIDATION');
  }
  return {
    targetAccountId: candidate.targetAccountId,
    role: candidate.role as WorkspaceRole,
    expectedVersion: candidate.expectedVersion,
    idempotencyKey: candidate.idempotencyKey,
  };
}

export class WorkspaceRepository {
  constructor(private readonly db: SqlExecutor) {}

  async state(accountId: string): Promise<WorkspaceState> {
    requireAccountId(accountId);
    const result = await this.db.execute<WorkspaceRow>(
      'SELECT workspace_key, name, currency, time_zone, default_project_key, status, created_by, schema_version FROM stratum_workspace WHERE workspace_key = ?',
      ['install'],
    );
    const row = result.rows[0];
    if (!row) return { status: 'UNINITIALIZED', canInitialize: false };
    const member = await this.member(accountId);
    if (!member) throw new StratumError('FORBIDDEN');
    return { status: 'ACTIVE', workspace: toRecord(row), role: member.role };
  }

  async initialize(accountId: string, raw: unknown): Promise<WorkspaceRecord> {
    requireAccountId(accountId);
    const input = validateWorkspaceSetup(raw);
    const initial = {
      ...input,
      workspaceKey: 'install',
      status: 'BOOTSTRAPPING',
      createdBy: accountId,
      schemaVersion: 1,
    } as const;

    try {
      await this.db.execute(
        'INSERT INTO stratum_workspace (workspace_key, name, currency, time_zone, default_project_key, status, created_by, schema_version) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        [initial.workspaceKey, initial.name, initial.currency, initial.timeZone, initial.defaultProjectKey, initial.status, initial.createdBy, initial.schemaVersion],
      );
    } catch {
      const existing = await this.readWorkspace();
      if (!existing) throw new StratumError('UNCERTAIN_WRITE');
      if (existing.created_by !== accountId) throw new StratumError('FORBIDDEN');
      if (existing.status === 'ACTIVE') return toRecord(existing);
      // The creator may retry an interrupted bootstrap; the original input remains authoritative.
    }

    const existingMember = await this.member(accountId);
    if (existingMember && existingMember.role !== 'administrator') throw new StratumError('CONFLICT');
    if (!existingMember) {
      try {
        await this.db.execute(
          'INSERT INTO stratum_workspace_member (account_id, role, granted_by, version) VALUES (?, ?, ?, ?)',
          [accountId, 'administrator', accountId, 1],
        );
      } catch {
        const winner = await this.member(accountId);
        if (!winner || winner.role !== 'administrator') throw new StratumError('UNCERTAIN_WRITE');
      }
    }

    await this.db.execute(
      'UPDATE stratum_workspace SET status = ? WHERE workspace_key = ? AND created_by = ? AND status = ?',
      ['ACTIVE', 'install', accountId, 'BOOTSTRAPPING'],
    );
    const result = await this.readWorkspace();
    if (!result || result.created_by !== accountId || result.status !== 'ACTIVE') throw new StratumError('UNCERTAIN_WRITE');
    return toRecord(result);
  }

  async listMembers(): Promise<readonly MemberRow[]> {
    const result = await this.db.execute<MemberRow>(
      'SELECT account_id, role, granted_by, version, last_action_id FROM stratum_workspace_member ORDER BY account_id',
    );
    return result.rows;
  }

  async members(): Promise<readonly WorkspaceMember[]> {
    const rows = await this.listMembers();
    return rows.map(row => ({
      accountId: row.account_id,
      role: row.role,
      grantedBy: row.granted_by,
      version: row.version,
    }));
  }

  async grantRole(actorId: string, rawInput: unknown): Promise<WorkspaceRoleGrantReceipt> {
    requireAccountId(actorId);
    const input = validateRoleGrant(rawInput);
    let change = await this.roleChange(input.idempotencyKey);
    if (change) {
      if (change.actor_id !== actorId || change.target_account_id !== input.targetAccountId || change.role !== input.role ||
          change.expected_version !== input.expectedVersion) throw new StratumError('CONFLICT');
      if (change.status === 'COMMITTED') return this.roleReceipt(change);
      if (change.status === 'REJECTED') throw new StratumError('STALE_VERSION');
    } else {
      try {
        await this.db.execute(
          'INSERT INTO stratum_workspace_role_change (action_id, actor_id, target_account_id, role, expected_version, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
          [input.idempotencyKey, actorId, input.targetAccountId, input.role, input.expectedVersion, 'PENDING', new Date().toISOString()],
        );
      } catch {
        change = await this.roleChange(input.idempotencyKey);
        if (!change) throw new StratumError('UNCERTAIN_WRITE');
        if (change.actor_id !== actorId || change.target_account_id !== input.targetAccountId || change.role !== input.role ||
            change.expected_version !== input.expectedVersion) throw new StratumError('CONFLICT');
        if (change.status === 'COMMITTED') return this.roleReceipt(change);
        if (change.status === 'REJECTED') throw new StratumError('STALE_VERSION');
      }
    }

    let current = await this.member(input.targetAccountId);
    if (current?.last_action_id !== input.idempotencyKey) {
      const currentVersion = current?.version ?? 0;
      if (currentVersion !== input.expectedVersion) {
        await this.markRoleChange(input.idempotencyKey, 'REJECTED');
        throw new StratumError('STALE_VERSION');
      }
      if (current?.role === 'administrator' && input.role !== 'administrator') {
        const admins = (await this.listMembers()).filter(member => member.role === 'administrator');
        if (admins.length <= 1) {
          await this.markRoleChange(input.idempotencyKey, 'REJECTED');
          throw new StratumError('CONFLICT');
        }
      }
      try {
        if (!current) {
          await this.db.execute(
            'INSERT INTO stratum_workspace_member (account_id, role, granted_by, version, last_action_id) VALUES (?, ?, ?, ?, ?)',
            [input.targetAccountId, input.role, actorId, 1, input.idempotencyKey],
          );
        } else {
          await this.db.execute(
            'UPDATE stratum_workspace_member SET role = ?, granted_by = ?, version = ?, last_action_id = ? WHERE account_id = ? AND version = ?',
            [input.role, actorId, input.expectedVersion + 1, input.idempotencyKey, input.targetAccountId, input.expectedVersion],
          );
        }
      } catch {
        current = await this.member(input.targetAccountId);
        if (current?.last_action_id !== input.idempotencyKey) throw new StratumError('UNCERTAIN_WRITE');
      }
      current = await this.member(input.targetAccountId);
      if (current?.last_action_id !== input.idempotencyKey || current.role !== input.role) {
        if ((current?.version ?? 0) !== input.expectedVersion) await this.markRoleChange(input.idempotencyKey, 'REJECTED');
        throw new StratumError((current?.version ?? 0) === input.expectedVersion ? 'UNCERTAIN_WRITE' : 'STALE_VERSION');
      }
    }

    await this.markRoleChange(input.idempotencyKey, 'COMMITTED');
    const committed = await this.roleChange(input.idempotencyKey);
    if (!committed || committed.status !== 'COMMITTED') throw new StratumError('UNCERTAIN_WRITE');
    return this.roleReceipt(committed);
  }

  private async member(accountId: string): Promise<MemberRow | undefined> {
    const result = await this.db.execute<MemberRow>(
      'SELECT account_id, role, granted_by, version, last_action_id FROM stratum_workspace_member WHERE account_id = ?', [accountId],
    );
    return result.rows[0];
  }

  private async readWorkspace(): Promise<WorkspaceRow | undefined> {
    const result = await this.db.execute<WorkspaceRow>(
      'SELECT workspace_key, name, currency, time_zone, default_project_key, status, created_by, schema_version FROM stratum_workspace WHERE workspace_key = ?',
      ['install'],
    );
    return result.rows[0];
  }

  private async roleChange(actionId: string): Promise<RoleChangeRow | undefined> {
    const result = await this.db.execute<RoleChangeRow>(
      'SELECT action_id, actor_id, target_account_id, role, expected_version, status FROM stratum_workspace_role_change WHERE action_id = ?',
      [actionId],
    );
    return result.rows[0];
  }

  private async markRoleChange(actionId: string, status: RoleChangeRow['status']): Promise<void> {
    await this.db.execute(
      'UPDATE stratum_workspace_role_change SET status = ? WHERE action_id = ? AND status = ?',
      [status, actionId, 'PENDING'],
    );
  }

  private roleReceipt(change: RoleChangeRow): WorkspaceRoleGrantReceipt {
    return {
      targetAccountId: change.target_account_id,
      role: change.role,
      version: change.expected_version + 1,
      idempotencyKey: change.action_id,
      status: 'COMMITTED',
    };
  }
}
