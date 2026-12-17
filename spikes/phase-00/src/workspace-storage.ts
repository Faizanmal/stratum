import { migrationRunner, sql } from '@forge/sql';
import type { WorkspaceActor } from '@stratum/contracts';
import { StratumError, requirePermission, WorkspaceRepository, workspaceMigrations } from '@stratum/foundation';

const workspaceMigrationRunner = workspaceMigrations.reduce((current, migration) => {
    return migration.up.reduce((next, statement, index) =>
      next.enqueue(`${migration.id}-${index + 1}`, statement), current);
  }, migrationRunner);

export async function migrateWorkspaceSchema(): Promise<void> {
  // Forge SQL chooses the database from the current installation context. Only static
  // migration definitions live at module scope; no installation data is cached here.
  await workspaceMigrationRunner.run();
}

const repository = new WorkspaceRepository({
  async execute<Row extends Record<string, unknown>>(statement: string, parameters: readonly (string | number | null)[] = []) {
    const result = await sql.prepare<Row>(statement).bindParams(...parameters).execute();
    return { rows: result.rows as readonly Row[] };
  },
});

export async function getWorkspaceState(actor: WorkspaceActor) {
  await migrateWorkspaceSchema();
  return repository.state(actor.accountId);
}

export async function initializeWorkspace(actor: WorkspaceActor, input: unknown) {
  await migrateWorkspaceSchema();
  return repository.initialize(actor.accountId, input);
}

export async function assignWorkspaceRole(actor: WorkspaceActor, input: unknown) {
  await migrateWorkspaceSchema();
  const state = await repository.state(actor.accountId);
  if (state.status !== 'ACTIVE') throw new StratumError('UNKNOWN_CONTEXT');
  requirePermission(state.role, 'roles:manage');
  return repository.grantRole(actor.accountId, input);
}

export async function listWorkspaceMembers(actor: WorkspaceActor) {
  await migrateWorkspaceSchema();
  const state = await repository.state(actor.accountId);
  if (state.status !== 'ACTIVE') throw new StratumError('UNKNOWN_CONTEXT');
  requirePermission(state.role, 'roles:manage');
  return repository.members();
}
