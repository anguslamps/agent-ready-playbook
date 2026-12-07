# The agent-ready checklist

Use this as a review aid, not a universal score. Each checkbox needs evidence or a justified not-applicable decision.

## Read

- [ ] Public list/detail/search pages return useful HTML before JS.
- [ ] Real links, labeled controls, pagination, correct statuses and empty/error states.
- [ ] Private content stays private in HTML, metadata, exports and caches.

## Act

- [ ] Every meaningful capability is inventoried, including account/billing/async operations.
- [ ] API schemas and MCP mappings cover the inventory or document exclusions.
- [ ] Shared authorization, tenant boundaries and validation across UI/API/MCP.
- [ ] Stable IDs, receipts, versioning and safe duplicate-write handling.
- [ ] Real authorized clients complete core journeys via API and MCP.

## Recover

- [ ] Failures include stable codes, safe explanations and next steps.
- [ ] 401 is distinguished from 403, including edge/Origin/tenant denials.
- [ ] HTTP problem details and MCP tool/protocol errors are appropriate to each layer.
- [ ] Retries, quota, cancellation, stale state and unknown outcomes are explicit.

## Discover

- [ ] Deployed robots policy is deliberate and preserves intended access preferences.
- [ ] Sitemap/public HTML/agent docs link to real shipped interfaces.
- [ ] API/MCP authorization, setup, versions, limits and recovery are documented.
- [ ] Optional llms index supplements—not replaces—the actual interfaces.

## Observe

- [ ] Server/API/MCP events and available edge logs cover agent traffic.
- [ ] Declared, verified and authenticated identity signals are not conflated.
- [ ] Request/operation outcomes can be correlated without duplicate counting.
- [ ] Secrets, bodies and personal content are excluded; retention/access are defined.
- [ ] Unknowns and instrumentation blind spots are recorded.

Use [the handoff prompt](prompts/agent-audit.md), [capability matrix](templates/capability-matrix.md) and [report template](templates/audit-report.md) to turn this into implementation work.
