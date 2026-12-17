/** Accept only numeric Jira IDs or ordinary project-key issue references. */
export function isJiraIssueReference(value: string): boolean {
  return /^(?:[1-9]\d*|[A-Z][A-Z0-9_]{0,9}-[1-9]\d*)$/.test(value);
}
