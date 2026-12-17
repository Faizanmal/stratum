import { syntheticProbe } from '../../phase-00/src/fixture.js';

interface SyntheticDeltaInput {
  fixture: 'delta';
}

function isSyntheticDeltaInput(payload: unknown): payload is SyntheticDeltaInput {
  return payload !== null && typeof payload === 'object' && !Array.isArray(payload) &&
    Object.keys(payload).length === 1 && 'fixture' in payload && payload.fixture === 'delta';
}

export function evaluateSyntheticDelta(payload: unknown) {
  if (!isSyntheticDeltaInput(payload)) throw new Error('VALIDATION');
  return syntheticProbe();
}
