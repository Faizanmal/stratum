import { asUser, route } from '@forge/api';
import { kvs } from '@forge/kvs';
import { isJiraIssueReference } from './jira-reference.js';

function configuredIssue(): string {
  const id = process.env.STRATUM_SPIKE_JIRA_ISSUE_ID;
  if (!id || !isJiraIssueReference(id)) throw new Error('UNKNOWN_CONTEXT');
  return id;
}

export async function readSyntheticContext(actor: string) {
  const issueId = configuredIssue();
  const pageId = process.env.STRATUM_SPIKE_CONFLUENCE_PAGE_ID;
  if (!pageId || !/^\d+$/.test(pageId)) throw new Error('UNKNOWN_CONTEXT');

  const user = asUser();
  const [jira, confluence, graph] = await Promise.all([
    user.requestJira(route`/rest/api/3/issue/${issueId}?fields=summary`),
    user.requestConfluence(route`/wiki/api/v2/pages/${pageId}`),
    user.requestTeamworkGraph(`query Stratum_AssignedWork($userId: ID!) {
      atlassianUserAssignedJiraWorkItems(userId: $userId, first: 25) {
        edges { node { ... on JiraWorkItem { issueId key } } }
      }
    }`, { userId: `ari:cloud:identity::user/${actor}` }, 'Stratum_AssignedWork'),
  ]);
  type WorkItemEdge = { node?: { id?: string; issueId?: string; key?: string } } | null;
  const graphBody: { errors?: unknown[]; data?: { atlassianUserAssignedJiraWorkItems?: { edges?: WorkItemEdge[] } } } =
    graph.ok ? await graph.json() : {};
  const graphEdges = graphBody?.data?.atlassianUserAssignedJiraWorkItems?.edges;
  const jiraBody: { id?: unknown; key?: unknown } = jira.ok ? await jira.json() : {};
  const jiraId = typeof jiraBody.id === 'string' ? jiraBody.id : undefined;
  const jiraKey = typeof jiraBody.key === 'string' ? jiraBody.key : undefined;
  const graphErrors = Array.isArray(graphBody?.errors) ? graphBody.errors : [];
  const firstGraphError = graphErrors[0];
  const rawMessage = typeof firstGraphError === 'object' && firstGraphError !== null &&
      'message' in firstGraphError && typeof firstGraphError.message === 'string'
    ? firstGraphError.message : '';
  const message = rawMessage.toLowerCase();
  const graphErrorMessage = rawMessage
    .replace(/ari:[a-z0-9:/.%_-]+/gi, '[redacted-ari]')
    .replace(/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/gi, '[redacted-email]')
    .replace(/\b\d{6,}\b/g, '[redacted-id]')
    .slice(0, 180);
  const graphErrorKind = graphErrors.length === 0 ? null :
    message.includes('cannot query field') ? 'FIELD_NOT_IN_SCHEMA' :
      message.includes('permission') || message.includes('scope') ? 'PERMISSION_OR_SCOPE' :
        message.includes('validation') ? 'QUERY_VALIDATION' : 'GRAPHQL_ERROR';
  return {
    jira: jira.status,
    confluence: confluence.status,
    graph: graph.status,
    graphQueryAccepted: graph.ok && graphErrors.length === 0 && Array.isArray(graphEdges),
    graphErrorKind,
    graphErrorMessage: graphErrorMessage || null,
    graphFixtureMatched: graph.ok && graphErrors.length === 0 && Array.isArray(graphEdges) &&
      graphEdges.some(edge => edge?.node?.issueId === jiraId || edge?.node?.key === jiraKey),
  };
}

const marker = 'STRATUM_PHASE_ZERO_SYNTHETIC_V1';

export async function writeSyntheticJiraMarker(actor: string, installContext: string) {
  if (process.env.STRATUM_SPIKE_ALLOW_JIRA_WRITE !== 'true') throw new Error('FORBIDDEN');
  const issue = configuredIssue();
  const endpoint = route`/rest/api/3/issue/${issue}/properties/stratum-phase-zero-synthetic`;
  const user = asUser();
  const existing = await user.requestJira(endpoint);
  if (existing.ok) {
    if ((await existing.json())?.value !== marker) throw new Error('CONFLICT');
    return { put: null, readBack: existing.status, verified: true };
  }
  if (existing.status !== 404) throw new Error('UNKNOWN_CONTEXT');
  const fixture = await user.requestJira(route`/rest/api/3/issue/${issue}?fields=summary`);
  if (!fixture.ok || typeof (await fixture.json())?.fields?.summary !== 'string') throw new Error('UNKNOWN_CONTEXT');

  await kvs.set(`phase-zero-jira-authorization-${issue}`, { issue, actor, installContext, marker, observedAt: new Date().toISOString() });
  let put: number | null = null;
  try {
    put = (await user.requestJira(endpoint, {
      method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(marker),
    })).status;
  } catch {
    // Reconcile by reading the idempotent marker following an unacknowledged write.
  }
  const readBack = await user.requestJira(endpoint);
  if (!readBack.ok || (await readBack.json())?.value !== marker) throw new Error('UNCERTAIN_WRITE');
  return { put, readBack: readBack.status, verified: true };
}
