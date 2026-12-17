export const workspaceRoles = [
  'administrator',
  'requester',
  'planner',
  'delivery-owner',
  'finance-legal-reviewer',
  'auditor',
] as const;

export type WorkspaceRole = (typeof workspaceRoles)[number];

export const workspacePermissions = [
  'workspace:read',
  'workspace:configure',
  'roles:manage',
  'commitments:read',
  'commitments:request',
  'plans:evaluate',
  'reservations:manage',
  'approvals:review',
  'execution:manage',
  'audit:read',
] as const;

export type WorkspacePermission = (typeof workspacePermissions)[number];

export interface WorkspaceActor {
  readonly accountId: string;
  /** Supplied by the trusted Forge invocation context; never accepted from UI input. */
  readonly installationId: string;
}

export interface WorkspaceSettings {
  readonly name: string;
  readonly currency: string;
  readonly timeZone: string;
  readonly defaultProjectKey: string | null;
}

export type WorkspaceSetupInput = WorkspaceSettings;

export interface WorkspaceRecord extends WorkspaceSettings {
  readonly status: 'ACTIVE';
  readonly createdBy: string;
  readonly schemaVersion: number;
}

export interface WorkspaceMember {
  readonly accountId: string;
  readonly role: WorkspaceRole;
  readonly grantedBy: string;
  readonly version: number;
}

export interface WorkspaceRoleGrantInput {
  readonly targetAccountId: string;
  readonly role: WorkspaceRole;
  readonly expectedVersion: number;
  readonly idempotencyKey: string;
}

export interface WorkspaceRoleGrantReceipt {
  readonly targetAccountId: string;
  readonly role: WorkspaceRole;
  readonly version: number;
  readonly idempotencyKey: string;
  readonly status: 'COMMITTED';
}

export type WorkspaceState =
  | { readonly status: 'UNINITIALIZED'; readonly canInitialize: boolean }
  | { readonly status: 'ACTIVE'; readonly workspace: WorkspaceRecord; readonly role: WorkspaceRole };

export const stratumErrorCodes = [
  'FORBIDDEN',
  'VALIDATION',
  'CONFLICT',
  'STALE_VERSION',
  'UNKNOWN_CONTEXT',
  'INFEASIBLE',
  'TIMEOUT',
  'RATE_LIMITED',
  'UNCERTAIN_WRITE',
  'INTERNAL',
] as const;

export type StratumErrorCode = (typeof stratumErrorCodes)[number];

export interface PublicError {
  readonly code: StratumErrorCode;
  readonly message: string;
  readonly retryable: boolean;
}

export const workspaceRoutes = ['workspace', 'settings', 'synthetic-validation'] as const;
export type WorkspaceRoute = (typeof workspaceRoutes)[number];
