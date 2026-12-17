import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isJiraIssueReference } from '../src/jira-reference.js';

test('accepts Jira numeric IDs and project-key references', () => {
  assert.equal(isJiraIssueReference('5210113'), true);
  assert.equal(isJiraIssueReference('STRATUM-1'), true);
  assert.equal(isJiraIssueReference('TEAM_2-31'), true);
});

test('rejects path syntax and malformed Jira references', () => {
  for (const value of ['', '0', 'stratum-1', 'STRATUM', '../STRATUM-1', 'STRATUM-1/props', 'STRATUM-0']) {
    assert.equal(isJiraIssueReference(value), false, value);
  }
});
