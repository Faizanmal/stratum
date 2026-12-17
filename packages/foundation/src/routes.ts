import { workspaceRoutes, type WorkspaceRoute } from '@stratum/contracts';
import { StratumError } from './errors.js';

const routeSet: ReadonlySet<string> = new Set(workspaceRoutes);

export function parseWorkspaceRoute(input: unknown): WorkspaceRoute {
  if (typeof input === 'string' && routeSet.has(input)) return input as WorkspaceRoute;
  throw new StratumError('VALIDATION');
}
