import assert from 'node:assert/strict';
import { test } from 'node:test';
import { stratumErrorCodes, workspacePermissions, workspaceRoles, workspaceRoutes } from '../src/index.js';

test('workspace contracts enumerate every product role, permission, error code and foundation route', () => {
  assert.deepEqual(workspaceRoles, [
    'administrator', 'requester', 'planner', 'delivery-owner', 'finance-legal-reviewer', 'auditor',
  ]);
  assert.ok(workspacePermissions.includes('reservations:manage'));
  assert.deepEqual(workspaceRoutes, ['workspace', 'settings', 'synthetic-validation']);
  assert.deepEqual(stratumErrorCodes, [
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
  ]);
});
