import type { PublicError, StratumErrorCode } from '@stratum/contracts';

const publicMessages: Record<StratumErrorCode, string> = {
  FORBIDDEN: 'You do not have access to this workspace action.',
  VALIDATION: 'Check the workspace values and try again.',
  CONFLICT: 'The workspace changed. Refresh and try again.',
  STALE_VERSION: 'This workspace value is out of date. Refresh and try again.',
  UNKNOWN_CONTEXT: 'Workspace data is not available yet.',
  INFEASIBLE: 'The requested plan does not fit current constraints.',
  TIMEOUT: 'The workspace request timed out before completing. Refresh and try again.',
  RATE_LIMITED: 'Too many requests were sent. Wait briefly and try again.',
  UNCERTAIN_WRITE: 'The save result is uncertain. Refresh before retrying.',
  INTERNAL: 'The workspace request could not be completed.',
};

const retryableCodes: ReadonlySet<StratumErrorCode> = new Set([
  'CONFLICT',
  'STALE_VERSION',
  'TIMEOUT',
  'RATE_LIMITED',
  'UNCERTAIN_WRITE',
  'INTERNAL',
]);

export class StratumError extends Error {
  constructor(readonly code: StratumErrorCode) {
    super(publicMessages[code]);
    this.name = 'StratumError';
  }
}

export function toPublicError(error: unknown): PublicError {
  const code = error instanceof StratumError ? error.code : 'INTERNAL';
  return {
    code,
    message: publicMessages[code],
    retryable: retryableCodes.has(code),
  };
}
