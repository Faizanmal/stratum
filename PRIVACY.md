# STRATUM Workspace privacy notice

Effective date: 22 December 2026

## What this app does

STRATUM Workspace is a Jira demonstration that checks synthetic delivery-capacity examples. It does not read Jira issues, write to Jira, or connect to Confluence.

## Information processed by the app

When you run a check, the app receives the selected synthetic scenario and the proposed and staged hour values from the form. It returns a solver result and a checker result. The app does not save those values or results in its own database or send them to an external service.

The Forge resolver checks the Atlassian account and installation context supplied by the platform to authorize the request. The app does not persist those identifiers. The current release declares no Jira or Confluence OAuth scopes.

Atlassian operates Jira and the Forge platform. Atlassian may process service, security, and operational information under its own privacy terms. See the [Atlassian Privacy Policy](https://www.atlassian.com/legal/privacy-policy).

## App logs

Atlassian Forge makes app logs available to the app owner for troubleshooting by default after installation. Logs may contain invocation details, error messages, and stack traces. This app does not intentionally write scenario or hour values to logs. Forge logs are available in Developer Console for up to 30 days. A site administrator can disable the app owner's access to logs or view and download them from Atlassian Admin. See Atlassian's [Forge app log documentation](https://developer.atlassian.com/platform/forge/view-app-logs/) and [logging guidelines](https://developer.atlassian.com/platform/forge/logging-guidelines/).

## Retention and contact

The app does not retain demo inputs or results. Questions or privacy requests can be submitted through [STRATUM repository support](https://github.com/Faizanmal/stratum/issues/new/choose).

## Scope of this notice

This notice describes the current synthetic demonstration release. It must be updated before a release that reads product data, stores user-linked information, adds external services, or changes its data handling.
