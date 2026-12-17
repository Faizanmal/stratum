import { requireProbeOwner } from './authorization.js';
import { syntheticProbe } from './fixture.js';

export function evaluateFromRovo(payload: unknown, context: { installContext?: string; principal?: { accountId?: string }; accountId?: string }) {
  requireProbeOwner(context.installContext, context.principal?.accountId ?? context.accountId);
  if (!payload || typeof payload !== 'object' || !('fixture' in payload) || payload.fixture !== 'delta') {
    throw new Error('VALIDATION');
  }
  return syntheticProbe();
}
