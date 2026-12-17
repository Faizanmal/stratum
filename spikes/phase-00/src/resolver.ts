import { makeResolver } from '@forge/resolver';
import { requireProbeOwner } from './authorization.js';
import { readSyntheticContext, writeSyntheticJiraMarker } from './context-probe.js';
import { syntheticProbe } from './fixture.js';
import { loadReceipt, queuePersistence } from './persistence.js';
import { grantWorkspaceRole, readWorkspace, readWorkspaceMembers, setupWorkspace, withPublicWorkspaceErrors } from './workspace.js';
import type { WorkspaceRoleGrantInput, WorkspaceSetupInput } from '@stratum/contracts';

export type Definitions = {
  readSetupIdentifiers: () => { actor: string; installContext: string };
  evaluateSynthetic: () => ReturnType<typeof syntheticProbe>;
  queueSyntheticPersistence: (request: { run: string }) => Awaited<ReturnType<typeof queuePersistence>>;
  readSyntheticReceipt: (request: { run: string }) => Awaited<ReturnType<typeof loadReceipt>>;
  readSyntheticContext: () => Awaited<ReturnType<typeof readSyntheticContext>>;
  writeSyntheticJiraMarker: () => Awaited<ReturnType<typeof writeSyntheticJiraMarker>>;
  getWorkspaceState: () => Awaited<ReturnType<typeof readWorkspace>>;
  initializeWorkspace: (request: { input: WorkspaceSetupInput }) => Awaited<ReturnType<typeof setupWorkspace>>;
  listWorkspaceMembers: () => Awaited<ReturnType<typeof readWorkspaceMembers>>;
  grantWorkspaceRole: (request: WorkspaceRoleGrantInput) => Awaited<ReturnType<typeof grantWorkspaceRole>>;
};

export const handler = makeResolver<Definitions>({
  readSetupIdentifiers: ({ context }) => {
    if (!context.accountId || !context.installContext) throw new Error('FORBIDDEN');
    return { actor: context.accountId, installContext: context.installContext };
  },
  evaluateSynthetic: ({ context }) => {
    if (!context.accountId || !context.installContext) throw new Error('FORBIDDEN');
    return syntheticProbe();
  },
  queueSyntheticPersistence: async ({ context, payload }) => {
    const { accountId, installContext } = context;
    if (!accountId) throw new Error('FORBIDDEN');
    requireProbeOwner(installContext, accountId);
    return queuePersistence(payload?.run, accountId);
  },
  readSyntheticReceipt: async ({ context, payload }) => {
    const { accountId, installContext } = context;
    if (!accountId) throw new Error('FORBIDDEN');
    requireProbeOwner(installContext, accountId);
    return loadReceipt(payload?.run, accountId);
  },
  readSyntheticContext: async ({ context }) => {
    const { accountId, installContext } = context;
    if (!accountId) throw new Error('FORBIDDEN');
    requireProbeOwner(installContext, accountId);
    return readSyntheticContext(accountId);
  },
  writeSyntheticJiraMarker: async ({ context }) => {
    const { accountId, installContext } = context;
    if (!accountId || !installContext) throw new Error('FORBIDDEN');
    requireProbeOwner(installContext, accountId);
    return writeSyntheticJiraMarker(accountId, installContext);
  },
  getWorkspaceState: ({ context }) => withPublicWorkspaceErrors(() => readWorkspace(context)),
  initializeWorkspace: ({ context, payload }) => withPublicWorkspaceErrors(() => setupWorkspace(context, payload?.input)),
  listWorkspaceMembers: ({ context }) => withPublicWorkspaceErrors(() => readWorkspaceMembers(context)),
  grantWorkspaceRole: ({ context, payload }) => withPublicWorkspaceErrors(() => grantWorkspaceRole(context, payload)),
});
