import api, { route } from '@forge/api';
import type { WorkspaceActor } from '@stratum/contracts';
import { StratumError, toPublicError } from '@stratum/foundation';
import { assignWorkspaceRole, getWorkspaceState, initializeWorkspace, listWorkspaceMembers } from './workspace-storage.js';

function actorFromContext(context: { accountId?: string; installContext?: string }): WorkspaceActor {
  if (!context.accountId || !context.installContext) throw new StratumError('FORBIDDEN');
  return { accountId: context.accountId, installationId: context.installContext };
}

async function requireJiraAdministrator(): Promise<void> {
  const response = await api.asUser().requestJira(
    route`/rest/api/3/mypermissions?permissions=ADMINISTER`,
    { headers: { Accept: 'application/json' } },
  );
  if (!response.ok) throw new StratumError('UNKNOWN_CONTEXT');
  const body = await response.json() as { permissions?: { ADMINISTER?: { havePermission?: unknown } } };
  if (body.permissions?.ADMINISTER?.havePermission !== true) throw new StratumError('FORBIDDEN');
}

async function canAdministerJira(): Promise<boolean> {
  try {
    const response = await api.asUser().requestJira(
      route`/rest/api/3/mypermissions?permissions=ADMINISTER`,
      { headers: { Accept: 'application/json' } },
    );
    if (!response.ok) return false;
    const body = await response.json() as { permissions?: { ADMINISTER?: { havePermission?: unknown } } };
    return body.permissions?.ADMINISTER?.havePermission === true;
  } catch {
    return false;
  }
}

export async function readWorkspace(context: { accountId?: string; installContext?: string }) {
  // A Forge SQL database is provisioned per app installation. The install ARI comes only
  // from invocation context and is retained here as a required trust-boundary assertion.
  const actor = actorFromContext(context);
  if (!actor.installationId) throw new StratumError('FORBIDDEN');
  const state = await getWorkspaceState(actor);
  if (state.status === 'UNINITIALIZED') return { ...state, canInitialize: await canAdministerJira() };
  return state;
}

export async function setupWorkspace(context: { accountId?: string; installContext?: string }, input: unknown) {
  const actor = actorFromContext(context);
  await requireJiraAdministrator();
  return initializeWorkspace(actor, input);
}

export async function grantWorkspaceRole(context: { accountId?: string; installContext?: string }, input: unknown) {
  const actor = actorFromContext(context);
  return assignWorkspaceRole(actor, input);
}

export async function readWorkspaceMembers(context: { accountId?: string; installContext?: string }) {
  const actor = actorFromContext(context);
  return listWorkspaceMembers(actor);
}

export async function withPublicWorkspaceErrors<T>(action: () => Promise<T>): Promise<T> {
  try {
    return await action();
  } catch (error) {
    const publicError = toPublicError(error);
    throw new Error(`${publicError.code}: ${publicError.message}`);
  }
}
