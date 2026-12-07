# The agent-ready checklist

Use this as a review aid, not a universal score. Each checkbox needs evidence or a justified not-applicable decision.

## Read

- [ ] Public list/detail/search pages return useful HTML before JS.
- [ ] Real links, labeled controls, pagination, correct statuses and empty/error states.
- [ ] Main controls expose an accurate role, name and state in the accessibility tree, for browser agents and assistive tech alike.
- [ ] Structured data (JSON-LD) matches visible content and doesn't replace it.
- [ ] Public pages send a validator (`ETag`/`Last-Modified`); personalized responses are never share-cached.
- [ ] Private content stays private in HTML, metadata, exports and caches.

## Act

- [ ] Every meaningful capability is inventoried, including account/billing/async operations.
- [ ] API schemas and MCP mappings cover the inventory or document exclusions.
- [ ] Shared authorization, tenant boundaries and validation across UI/API/MCP.
- [ ] Stable IDs, receipts, versioning and safe duplicate-write handling.
- [ ] Idempotency-key rules are documented: retention, and distinct errors for a missing key, a reused key with different input and an in-flight duplicate.
- [ ] Updates that must not clobber newer state use `ETag` + `If-Match` (`412`/`428`).
- [ ] Lists use opaque cursors over a stable sort, with a documented page-size limit and end signal; MCP adapters pass cursors through.
- [ ] Rate limits are documented per credential/operation and reported in responses.
- [ ] The MCP protocol revision(s) and SDK version are pinned, documented and tested with the clients you claim.
- [ ] Remote MCP validates `Origin`, uses HTTPS and validates token audience; protected servers publish RFC 9728 metadata.
- [ ] Real authorized clients complete core journeys via API and MCP.

## Recover

- [ ] Failures include stable codes, safe explanations and next steps.
- [ ] 401 is distinguished from 403, including edge/Origin/tenant denials; every 401 carries a `WWW-Authenticate` challenge.
- [ ] HTTP problem details and MCP tool/protocol errors are appropriate to each layer; MCP input-validation and business failures are `isError` tool results.
- [ ] `429` (and `503` where known) sends `Retry-After`; gateways and adapters preserve rate-limit headers.
- [ ] Retries, quota, cancellation, stale state and unknown outcomes are explicit.

## Discover

- [ ] Deployed robots policy is deliberate and preserves intended access preferences.
- [ ] `/robots.txt` is `text/plain` and never returns `5xx` in normal operation (crawlers treat that as disallow-all).
- [ ] Any AI usage-preference signals (Content Signals, aipref) are a deliberate decision and documented as preferences, not enforcement.
- [ ] Sitemap/public HTML/agent docs link to real shipped interfaces.
- [ ] API/MCP authorization, setup, versions, limits and recovery are documented.
- [ ] Optional llms index supplements—not replaces—the actual interfaces.

## Observe

- [ ] Server/API/MCP events and available edge logs cover agent traffic.
- [ ] Declared, verified and authenticated identity signals are not conflated.
- [ ] Request/operation outcomes can be correlated without duplicate counting; trace context crosses the MCP adapter.
- [ ] Metric labels are bounded: route templates, not raw URLs or user-agent strings.
- [ ] Secrets, bodies and personal content are excluded; retention/access are defined.
- [ ] Unknowns and instrumentation blind spots are recorded.

Use [the handoff prompt](prompts/agent-audit.md), [capability matrix](templates/capability-matrix.md) and [report template](templates/audit-report.md) to turn this into implementation work.
