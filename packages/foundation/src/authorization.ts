import type { WorkspacePermission, WorkspaceRole } from '@stratum/contracts';
import { StratumError } from './errors.js';

const grants: Record<WorkspaceRole, ReadonlySet<WorkspacePermission>> = {
  administrator: new Set([
    'workspace:read', 'workspace:configure', 'roles:manage', 'commitments:read', 'commitments:request',
    'plans:evaluate', 'reservations:manage', 'approvals:review', 'execution:manage', 'audit:read',
  ]),
  requester: new Set(['workspace:read', 'commitments:read', 'commitments:request', 'plans:evaluate']),
  planner: new Set(['workspace:read', 'commitments:read', 'plans:evaluate', 'reservations:manage']),
  'delivery-owner': new Set(['workspace:read', 'commitments:read', 'execution:manage']),
  'finance-legal-reviewer': new Set(['workspace:read', 'commitments:read', 'approvals:review', 'audit:read']),
  auditor: new Set(['workspace:read', 'commitments:read', 'audit:read']),
};

export function hasPermission(role: WorkspaceRole | undefined, permission: WorkspacePermission): boolean {
  return role !== undefined && (grants[role]?.has(permission) ?? false);
}

export function requirePermission(role: WorkspaceRole | undefined, permission: WorkspacePermission): void {
  if (!hasPermission(role, permission)) throw new StratumError('FORBIDDEN');
}
