import assert from 'node:assert/strict';
import { test } from 'node:test';
import { requireProbeOwner } from '../src/authorization.js';

test('sandbox probes require the configured actor and installation', context => {
  const installationKey = 'STRATUM_SPIKE_INSTALL_CONTEXT';
  const actorKey = 'STRATUM_SPIKE_ACTOR';
  for (const key of [installationKey, actorKey]) {
    const original = process.env[key];
    delete process.env[key];
    context.after(() => {
      if (original === undefined) delete process.env[key];
      else process.env[key] = original;
    });
  }
  assert.throws(() => requireProbeOwner('synthetic-install', 'synthetic-owner'), /FORBIDDEN/);
  process.env[installationKey] = 'synthetic-install';
  process.env[actorKey] = 'synthetic-owner';
  assert.doesNotThrow(() => requireProbeOwner('synthetic-install', 'synthetic-owner'));
  assert.throws(() => requireProbeOwner('other-install', 'synthetic-owner'), /FORBIDDEN/);
  assert.throws(() => requireProbeOwner('synthetic-install', 'other-actor'), /FORBIDDEN/);
  assert.throws(() => requireProbeOwner('synthetic-install', undefined), /FORBIDDEN/);
});
