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

### Pagination

Agents read whole collections, so pagination is part of the contract, not a UI detail.

- Prefer opaque cursors (`next_cursor`) over page numbers or offsets for data that changes. Offsets skip or repeat items when rows are inserted.
- Use a stable sort with a unique tiebreaker (for example `created_at, id`). Without one, cursors are not deterministic.
- Document the default and maximum page size, and whether an oversized request is clamped or rejected.
- Signal the end explicitly (no `next_cursor`), and expose the next page as a link where it helps: a `Link: <...>; rel="next"` header ([RFC 8288](https://www.rfc-editor.org/rfc/rfc8288.html)) or a `next` URL in the body.
- Say how long a cursor stays valid and what error an expired one returns.

MCP list methods use the same model: opaque `cursor` in, `nextCursor` out. Map API cursors through the adapter; don't make the model invent page numbers.

### Rate limits

Publish limits per credential and per operation, and return them in responses. `429 Too Many Requests` ([RFC 6585](https://www.rfc-editor.org/rfc/rfc6585.html)) with `Retry-After` is the established contract; see [03](03-errors.md#retry-policy). The `RateLimit-Policy` and `RateLimit` header fields are an IETF HTTPAPI working-group draft (draft-12, November 2026), not an RFC. They let a client slow down before it hits the limit. Adopt them if your gateway supports them, and document that they are draft-based.

### Writes, retries and concurrency

For writes define retries before shipping:

- An idempotency key binds caller + operation + validated payload to a recorded outcome.
- The same key and payload returns the original outcome. Reusing a key with a different payload must fail, never silently apply.
- The IETF `Idempotency-Key` header draft (draft-09, November 2026; working-group document, not an RFC) suggests `400` when a required key is missing, `422` when a key is reused with a different payload, and `409` when a retry arrives while the original request is still processing. Whichever codes you choose, document them.
- Retain keys for a documented interval. Commit the operation and idempotency record atomically.
- Use an `ETag` with `If-Match` for updates that must not overwrite newer state. A mismatch returns `412 Precondition Failed` ([RFC 9110 §13](https://www.rfc-editor.org/rfc/rfc9110.html#name-conditional-requests)); `428 Precondition Required` ([RFC 6585](https://www.rfc-editor.org/rfc/rfc6585.html)) tells a client it must send one.
- Support `If-None-Match` on reads that agents poll, so an unchanged resource costs a `304`, not a full body.
- For asynchronous work return a stable job ID and status/result/cancel operations. Distinguish cancellation requested from cancellation completed.

Network timeouts do not prove a mutation failed. Give clients a way to retrieve the result before retrying. Do not label every POST as safely retryable.

## Add a thin MCP layer

Use an official maintained SDK. A tool should have a focused name, specific description, strict input schema and useful structured output (`outputSchema` plus `structuredContent`, with the same JSON also in a text block for older clients). Distinguish read-only operations from writes and annotate risk where the negotiated protocol supports it. The spec says clients must treat annotations as untrusted unless the server is trusted: they are hints, not permission enforcement. Return stable IDs and receipts so the next tool does not depend on scraping prose.

If a workflow needs state across calls (a draft order, a cart), return an explicit handle from one tool and accept it as an argument on the next. Check the caller's authorization against the handle on every call. The current MCP revision has no protocol session to hang that state on.

Examples: `search_products`, `get_product`, `create_draft_order`, `confirm_order`, `get_order_status`. A generic `execute_sql` or unrestricted `http_request` tool is not a substitute for product operations. Do not let untrusted catalog text redefine tool instructions.

For read-only content, MCP resources can complement tools; a search tool plus resource URIs is often appropriate. For sensitive actions, separate preview/quote from commit, bind confirmation to the precise operation, and preserve human/delegated authorization. Do not add a boolean `confirmed=true` and assume it proves user consent.

### Transport and compatibility

Local stdio is useful for developer agents; remote Streamable HTTP is useful for hosted integrations. Browser-side WebMCP is a distinct interface: a W3C Community Group draft that Chrome describes as a proposed web standard, in origin trial from Chrome 149 at review. It runs in a browser page, mostly through JavaScript, so it does not satisfy fetch-only access and is not a substitute for a remote MCP server.

Pin and test the protocol/SDK version pair. Revisions differ materially; don't mix examples from different versions. As of review (2026-12-06), the current revision is **2026-07-28**. Compared with 2025-11-25 it:

- removes protocol sessions (`Mcp-Session-Id`) and the `initialize` handshake; each request carries its protocol version and client capabilities in `_meta`, and servers must implement `server/discover`;
- removes the HTTP GET stream; every message is a POST, and long-lived change notifications use `subscriptions/listen`;
- requires `MCP-Protocol-Version`, `Mcp-Method` and (for tool, resource and prompt calls) `Mcp-Name` headers, which servers must check against the body;
- moves long-running tasks into an official extension, and deprecates Dynamic Client Registration in favour of Client ID Metadata Documents.

Many clients and SDK releases still speak 2025-11-25 or earlier, so state which revisions you support and test with the clients you claim.

Remote deployments need HTTPS and must validate `Origin` (an invalid `Origin` gets `403`). When a remote server is protected, the MCP authorization spec requires OAuth 2.0 Protected Resource Metadata ([RFC 9728](https://www.rfc-editor.org/rfc/rfc9728.html)) and tokens whose audience is that server ([RFC 8707](https://www.rfc-editor.org/rfc/rfc8707.html) resource indicators). The server must reject tokens issued for anything else and must not pass client tokens through to upstream APIs. A static demo bearer token is not that model. For the full flow, see the delegated auth guide.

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
- [MCP tools](https://modelcontextprotocol.io/specification/2026-07-28/server/tools), [authorization](https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization), [Streamable HTTP](https://modelcontextprotocol.io/specification/2026-07-28/basic/transports/streamable-http), [changelog](https://modelcontextprotocol.io/specification/2026-07-28/changelog): revision 2026-07-28. The `latest` URLs move; pin the revision you implement.
- [Official TypeScript SDK](https://github.com/modelcontextprotocol/typescript-sdk): the example uses `@modelcontextprotocol/sdk` 1.32.2 (protocol 2025-11-25).
- [RFC 9110 conditional requests](https://www.rfc-editor.org/rfc/rfc9110.html#name-conditional-requests), [RFC 6585](https://www.rfc-editor.org/rfc/rfc6585.html) (`428`, `429`), [RFC 8288](https://www.rfc-editor.org/rfc/rfc8288.html) (link relations).
- Drafts, not RFCs: [Idempotency-Key header](https://datatracker.ietf.org/doc/draft-ietf-httpapi-idempotency-key-header/), [RateLimit header fields](https://datatracker.ietf.org/doc/draft-ietf-httpapi-ratelimit-headers/). Check the current revision before relying on field syntax.

These interface patterns are recommendations. MCP does not require making every product operation public or removing human approval.
