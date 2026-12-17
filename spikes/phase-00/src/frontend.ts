import { makeInvoke } from '@forge/bridge';
import { workspaceRoles, type WorkspaceMember, type WorkspaceRecord, type WorkspaceRole, type WorkspaceRoute, type WorkspaceSetupInput, type WorkspaceState } from '@stratum/contracts';
import { parseWorkspaceRoute } from '@stratum/foundation';
import type { Definitions } from './resolver.js';

const invoke = makeInvoke<Definitions>();
function element<T extends Element>(selector: string): T {
  const match = document.querySelector<T>(selector);
  if (!match) throw new Error('Workspace UI is incomplete');
  return match;
}

const routeSections: Record<WorkspaceRoute, HTMLElement> = {
  workspace: element<HTMLElement>('#workspace-route'),
  settings: element<HTMLElement>('#settings-route'),
  'synthetic-validation': element<HTMLElement>('#synthetic-validation-route'),
};
const workspaceMessage = element<HTMLParagraphElement>('#workspace-message');
const formMessage = element<HTMLParagraphElement>('#workspace-form-message');
const workspaceSummary = element<HTMLDListElement>('#workspace-summary');
const settingsSummary = element<HTMLDListElement>('#settings-summary');
const setupLink = element<HTMLAnchorElement>('#setup-link');
const form = element<HTMLFormElement>('#workspace-form');
const saveButton = element<HTMLButtonElement>('#workspace-save');
const roleManagement = element<HTMLElement>('#role-management');
const roleForm = element<HTMLFormElement>('#role-form');
const roleMessage = element<HTMLParagraphElement>('#role-message');
const memberList = element<HTMLUListElement>('#member-list');
const grantRoleButton = element<HTMLButtonElement>('#grant-role');
const memberRoleSelect = element<HTMLSelectElement>('#member-role');
for (const option of Array.from(memberRoleSelect.options)) {
  if (!workspaceRoles.includes(option.value as WorkspaceRole)) option.remove();
}

function currentRoute(): WorkspaceRoute {
  try {
    return parseWorkspaceRoute(window.location.hash.replace(/^#\/?/, '') || 'workspace');
  } catch {
    window.location.hash = '#workspace';
    return 'workspace';
  }
}

function showRoute(route: WorkspaceRoute): void {
  for (const [key, section] of Object.entries(routeSections)) {
    section.classList.toggle('hidden', key !== route);
  }
}

function renderSummary(target: HTMLDListElement, workspace: WorkspaceRecord, role?: string): void {
  target.replaceChildren();
  const entries: Array<[string, string]> = [
    ['Workspace', workspace.name], ['Currency', workspace.currency], ['Time zone', workspace.timeZone],
    ['Default Jira project', workspace.defaultProjectKey ?? 'Not configured'],
    ...(role ? [['Your workspace role', role] as [string, string]] : []),
  ];
  for (const [term, detail] of entries) {
    const dt = document.createElement('dt');
    dt.textContent = term;
    const dd = document.createElement('dd');
    dd.textContent = detail;
    target.append(dt, dd);
  }
  target.classList.remove('hidden');
}

let activeState: WorkspaceState | undefined;
let activeMembers: readonly WorkspaceMember[] = [];
let pendingGrant: { readonly fingerprint: string; readonly idempotencyKey: string } | undefined;

function renderMembers(members: readonly WorkspaceMember[]): void {
  memberList.replaceChildren();
  for (const member of members) {
    const item = document.createElement('li');
    item.textContent = `${member.accountId} — ${member.role} (v${member.version})`;
    memberList.append(item);
  }
}

async function refreshMembers(): Promise<void> {
  try {
    activeMembers = await invoke('listWorkspaceMembers');
    renderMembers(activeMembers);
  } catch {
    activeMembers = [];
    memberList.replaceChildren();
  }
}

async function refreshWorkspace(): Promise<void> {
  workspaceMessage.textContent = 'Loading this installation’s workspace…';
  workspaceSummary.classList.add('hidden');
  try {
    activeState = await invoke('getWorkspaceState');
    if (activeState.status === 'UNINITIALIZED') {
      workspaceMessage.textContent = activeState.canInitialize
        ? 'This installation has no workspace yet. Configure it to begin resolving commitment conflicts.'
        : 'This installation has no workspace yet. Ask a Jira global administrator to complete setup.';
      setupLink.classList.toggle('hidden', !activeState.canInitialize);
      saveButton.disabled = !activeState.canInitialize;
      return;
    }
    workspaceMessage.textContent = 'Workspace is ready for commitment planning.';
    setupLink.classList.add('hidden');
    roleManagement.classList.toggle('hidden', activeState.role !== 'administrator');
    renderSummary(workspaceSummary, activeState.workspace, activeState.role);
    renderSummary(settingsSummary, activeState.workspace);
    if (activeState.role === 'administrator') await refreshMembers();
  } catch {
    activeState = undefined;
    setupLink.classList.add('hidden');
    roleManagement.classList.add('hidden');
    saveButton.disabled = true;
    workspaceMessage.textContent = 'Access denied or workspace status unavailable. Ask a workspace administrator for access.';
  }
}

window.addEventListener('hashchange', () => showRoute(currentRoute()));
showRoute(currentRoute());
void refreshWorkspace();

form.addEventListener('submit', async event => {
  event.preventDefault();
  if (!form.reportValidity()) return;
  const formData = new FormData(form);
  const input: WorkspaceSetupInput = {
    name: String(formData.get('name') ?? ''),
    currency: String(formData.get('currency') ?? ''),
    timeZone: String(formData.get('timeZone') ?? ''),
    defaultProjectKey: String(formData.get('defaultProjectKey') ?? '').trim() || null,
  };
  saveButton.disabled = true;
  formMessage.textContent = 'Saving this installation’s workspace…';
  try {
    const workspace = await invoke('initializeWorkspace', { input });
    formMessage.textContent = 'Workspace initialized.';
    activeState = { status: 'ACTIVE', workspace, role: 'administrator' };
    renderSummary(workspaceSummary, workspace, 'administrator');
    renderSummary(settingsSummary, workspace);
    workspaceMessage.textContent = 'Workspace is ready for commitment planning.';
    setupLink.classList.add('hidden');
    roleManagement.classList.remove('hidden');
    await refreshMembers();
    window.location.hash = '#workspace';
  } catch {
    formMessage.textContent = 'Setup was not confirmed. Verify Jira administrator permission and refresh before retrying.';
    saveButton.disabled = false;
  }
});

roleForm.addEventListener('submit', async event => {
  event.preventDefault();
  if (!roleForm.reportValidity()) return;
  const formData = new FormData(roleForm);
  const targetAccountId = String(formData.get('targetAccountId') ?? '').trim();
  const role = String(formData.get('role') ?? '') as WorkspaceRole;
  if (!workspaceRoles.includes(role) || !targetAccountId) return;
  const confirmation = `Grant the ${role} role to this Atlassian account for this STRATUM installation?`;
  if (!window.confirm(confirmation)) return;
  const existing = activeMembers.find(member => member.accountId === targetAccountId);
  const expectedVersion = existing?.version ?? 0;
  const fingerprint = `${targetAccountId}\u0000${role}\u0000${expectedVersion}`;
  if (!pendingGrant || pendingGrant.fingerprint !== fingerprint) {
    pendingGrant = { fingerprint, idempotencyKey: crypto.randomUUID() };
  }
  grantRoleButton.disabled = true;
  roleMessage.textContent = 'Recording the role grant…';
  try {
    const receipt = await invoke('grantWorkspaceRole', {
      targetAccountId, role, expectedVersion, idempotencyKey: pendingGrant.idempotencyKey,
    });
    roleMessage.textContent = `Role granted. Authorization receipt status: ${receipt.status}.`;
    pendingGrant = undefined;
    roleForm.reset();
    await refreshMembers();
  } catch {
    roleMessage.textContent = 'No grant was confirmed. Refresh and check current workspace access before retrying.';
  } finally {
    grantRoleButton.disabled = false;
  }
});

// Phase 00 synthetic validation tools remain available as an explicitly separate route.
type DirectProbe = 'readSyntheticContext' | 'writeSyntheticJiraMarker' | 'readSetupIdentifiers';
function bindProbe(id: string, key: DirectProbe, output: HTMLPreElement) {
  const button = document.querySelector<HTMLButtonElement>(id);
  if (!button) throw new Error('Missing synthetic validation control');
  button.addEventListener('click', async () => {
    button.disabled = true;
    output.textContent = 'Running the synthetic validation probe…';
    try {
      output.textContent = JSON.stringify(await invoke(key), null, 2);
    } catch {
      output.textContent = 'No verified receipt. Check the sandbox configuration and permissions.';
    } finally {
      button.disabled = false;
    }
  });
}

const evaluate = document.querySelector<HTMLButtonElement>('#evaluate');
const result = document.querySelector<HTMLPreElement>('#result');
if (!evaluate || !result) throw new Error('Missing feasibility controls');
evaluate.addEventListener('click', async () => {
  evaluate.disabled = true;
  result.textContent = 'Evaluating the synthetic request and staged alternative…';
  try {
    result.textContent = JSON.stringify(await invoke('evaluateSynthetic'), null, 2);
  } catch {
    result.textContent = 'Unable to obtain a feasibility result from Forge.';
  } finally {
    evaluate.disabled = false;
  }
});

const queueButton = document.querySelector<HTMLButtonElement>('#queue');
const receiptButton = document.querySelector<HTMLButtonElement>('#receipt');
const replayButton = document.querySelector<HTMLButtonElement>('#replay');
const persistence = document.querySelector<HTMLPreElement>('#persistence');
const contextResult = document.querySelector<HTMLPreElement>('#context-result');
const setupResult = document.querySelector<HTMLPreElement>('#setup-result');
if (!queueButton || !receiptButton || !replayButton || !persistence || !contextResult || !setupResult) {
  throw new Error('Missing synthetic validation controls');
}
let activeRun: string | undefined;
queueButton.addEventListener('click', async () => {
  if (activeRun) return;
  const run = crypto.randomUUID();
  activeRun = run;
  queueButton.disabled = true;
  try {
    await invoke('queueSyntheticPersistence', { run });
    persistence.textContent = 'Queued. Read the stored receipt to verify the result.';
  } catch {
    persistence.textContent = 'No queue acknowledgement. Check for a stored receipt before retrying.';
  } finally {
    receiptButton.disabled = false;
    replayButton.disabled = false;
  }
});
replayButton.addEventListener('click', async () => {
  if (!activeRun) return;
  replayButton.disabled = true;
  try {
    await invoke('queueSyntheticPersistence', { run: activeRun });
    persistence.textContent = 'Replay queued. Check the stored receipt and consumer log for the result.';
  } catch {
    persistence.textContent = 'No replay acknowledgement. Check the stored receipt before retrying.';
  } finally {
    replayButton.disabled = false;
  }
});
receiptButton.addEventListener('click', async () => {
  if (!activeRun) return;
  receiptButton.disabled = true;
  try {
    const receipt = await invoke('readSyntheticReceipt', { run: activeRun });
    persistence.textContent = receipt ? JSON.stringify(receipt, null, 2) : 'No stored receipt yet.';
  } catch {
    persistence.textContent = 'Could not read the receipt. Confirm installation, actor and migration status.';
  } finally {
    receiptButton.disabled = false;
  }
});
bindProbe('#read-context', 'readSyntheticContext', contextResult);
bindProbe('#write-marker', 'writeSyntheticJiraMarker', contextResult);
bindProbe('#setup', 'readSetupIdentifiers', setupResult);
