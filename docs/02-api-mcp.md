# 02 · Capability-complete APIs, with MCP on top

## Start with business capabilities

Map what people can accomplish, not every UI event. “Create a project,” “upload an attachment,” “export results,” “cancel a job” and “delete my account” are capabilities. Opening a menu or animating a card generally is not. A saved preference may be; a local hover state is not.

A useful inventory follows the UI *and* the code: forms, fetch calls, server actions, API routers, websocket events, background jobs and external redirects. Include account, billing, invitations, sharing, search, pagination, downloads and destructive operations. Record unavailable features rather than giving them fictional endpoints.

Use [the capability matrix](../templates/capability-matrix.md). Every capability needs an API and MCP mapping or a specific, justified exclusion. “We have `/mcp`” is not a coverage argument.

## Keep one business and permission model

```mermaid
flowchart LR
  Human[Human UI / HTML] --> Service[Business services + authorization]
  Agent[Agent] --> MCP[MCP adapter]
  MCP --> API[Documented API]
  API --> Service
  Service --> Data[(Data / jobs / external services)]
```

The adapter authenticates the caller, validates typed input, invokes the API as that caller and translates the result. It must not bypass owner/tenant checks using an all-powerful service token. If in-process adapters share service functions instead, preserve exactly the same policy and audit boundaries.

Keep the API usable independently of MCP. OpenAPI describes HTTP operations; MCP exposes discoverable tools/resources in an agent protocol. Neither replaces the other. Generate contracts from shared schemas where tooling supports it, but manually review tool names, descriptions and risk boundaries.

## Design the API contract

For each operation define input/output schemas, stable identifiers, pagination, authentication, required scopes, validation errors, rate limits and examples. Prefer deterministic operations with explicit effects. Use amounts with currency and units, precise timestamps and documented enums. Avoid ambiguous success strings or opaque HTML errors on JSON endpoints.

For writes define retries before shipping:

- An idempotency key binds caller + operation + validated payload to a recorded outcome.
- The same key and payload returns the original outcome; a changed payload yields a conflict.
- Retain keys for a documented interval. Commit the operation and idempotency record atomically.
- Use a resource version/ETag precondition for updates that must not overwrite newer state.
- For asynchronous work return a stable job ID and status/result/cancel operations. Distinguish cancellation requested from cancellation completed.

Network timeouts do not prove a mutation failed. Give clients a way to retrieve the result before retrying. Do not label every POST as safely retryable.

## Add a thin MCP layer

Use an official maintained SDK. A tool should have a focused name, specific description, strict input schema and useful structured output. Distinguish read-only operations from writes and annotate risk where the negotiated protocol supports it; annotations are hints, not permission enforcement. Return stable IDs and receipts so the next tool does not depend on scraping prose.

Examples: `search_products`, `get_product`, `create_draft_order`, `confirm_order`, `get_order_status`. A generic `execute_sql` or unrestricted `http_request` tool is not a substitute for product operations. Do not let untrusted catalog text redefine tool instructions.

For read-only content, MCP resources can complement tools; a search tool plus resource URIs is often appropriate. For sensitive actions, separate preview/quote from commit, bind confirmation to the precise operation, and preserve human/delegated authorization. Do not add a boolean `confirmed=true` and assume it proves user consent.

### Transport and compatibility

Local stdio is useful for developer agents; remote Streamable HTTP is useful for hosted integrations. Browser-side WebMCP is a distinct interface and still depends on a browser environment. It does not satisfy fetch-only access.

Pin and test the protocol/SDK version pair. Current MCP transport revisions differ materially from older revisions; don't mix examples from different versions. Remote deployments need HTTPS, appropriate Origin validation, documented authorization discovery, token audience validation and client compatibility tests. MCP's HTTP authorization specification provides the relevant OAuth model; a static demo bearer token is not that model.

The reference app uses the installed official SDK's stdio transport. Its tests negotiate through a real SDK client. This repo does not claim that the stdio sample is a production remote OAuth server.

## Capability parity acceptance tests

For each critical matrix row:

1. Invoke the API as a test user; verify the durable business result.
2. Invoke the corresponding MCP tool as the same user; verify equivalent results and boundaries.
3. Repeat with no credentials, insufficient scope and a different tenant/owner.
4. Retry a timed-out/duplicate write; verify one effect, not two.
5. Supply invalid input; verify actionable errors through both interfaces.
6. Exercise status/cancel/result for async operations and downstream failure where relevant.

Billing, email, payments and deletion tests belong in isolated fixtures or explicit sandbox integrations—not production accounts. A capability may be intentionally human-mediated; publish its continuation/status contract and mark that boundary honestly.

## Sources and reuse

- [OpenAPI](https://spec.openapis.org/oas/latest.html): HTTP description format. Use a version supported by your toolchain.
- [MCP tools](https://modelcontextprotocol.io/specification/latest/server/tools), [authorization](https://modelcontextprotocol.io/specification/latest/basic/authorization), [Streamable HTTP](https://modelcontextprotocol.io/specification/latest/basic/transports/streamable-http): pin the revision you implement.
- [Official TypeScript SDK](https://github.com/modelcontextprotocol/typescript-sdk): used by the runnable example.

These interface patterns are recommendations. MCP does not require making every product operation public or removing human approval.
