# Research and design decisions

Reviewed **2026-12-06** (see the [changelog of evidence](#changelog-of-evidence)). Protocols, SDKs and tools evolve; re-check the exact version before implementation. This is primary-source research plus original engineering recommendations, not a standards certification or a literature survey claiming exhaustive coverage.

## Evidence hierarchy

1. Normative specifications for protocol requirements.
2. Official framework/SDK/platform documentation for implementation behavior.
3. Maintainer repositories for existing tool capabilities.
4. Product-specific deployed responses and runnable tests for claims about a product.

Do not elevate a community proposal or our preferred filename to a universal standard. Do not treat maintainer feature claims as a benchmark. This repository contains no audit findings or production data from private products.

## Sources by requirement

| Requirement | Primary source | Decision here |
|---|---|---|
| HTML without JS | [HTML](https://html.spec.whatwg.org/multipage/), [Next.js rendering](https://nextjs.org/docs/app/getting-started/server-and-client-components) | Test actual meaningful markup, not framework labels |
| Browser-agent readability | [WAI-ARIA 1.2](https://www.w3.org/TR/wai-aria-1.2/), [WCAG 2.2](https://www.w3.org/TR/WCAG22/), [Playwright MCP](https://github.com/microsoft/playwright-mcp) | Treat accessibility-tree quality as a readability signal; no agent-specific standard exists |
| Caching, preconditions, pagination | [RFC 9110](https://www.rfc-editor.org/rfc/rfc9110.html), [RFC 9111](https://www.rfc-editor.org/rfc/rfc9111.html), [RFC 6585](https://www.rfc-editor.org/rfc/rfc6585.html), [RFC 8288](https://www.rfc-editor.org/rfc/rfc8288.html) | Validators, `If-Match`/`412`/`428`, opaque cursors with `rel="next"` |
| Rate limits, idempotency | [RateLimit draft](https://datatracker.ietf.org/doc/draft-ietf-httpapi-ratelimit-headers/), [Idempotency-Key draft](https://datatracker.ietf.org/doc/draft-ietf-httpapi-idempotency-key-header/) | `429` + `Retry-After` as the baseline; drafts adopted only where labeled |
| API description | [OpenAPI](https://spec.openapis.org/oas/latest.html) | Preserve current API; describe and test capabilities |
| Agent tools | [MCP tools](https://modelcontextprotocol.io/specification/2026-07-28/server/tools), [SDK](https://github.com/modelcontextprotocol/typescript-sdk) | Thin official-SDK adapter over the product API |
| Remote access | [MCP authorization](https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization), [transport](https://modelcontextprotocol.io/specification/2026-07-28/basic/transports/streamable-http), [RFC 9728](https://www.rfc-editor.org/rfc/rfc9728.html), [RFC 8707](https://www.rfc-editor.org/rfc/rfc8707.html) | Delegate per-user authority; pin protocol compatibility. Depth lives in the delegated auth guide |
| HTTP errors | [RFC 9457](https://www.rfc-editor.org/rfc/rfc9457.html), [RFC 9110](https://www.rfc-editor.org/rfc/rfc9110.html), [RFC 6750](https://www.rfc-editor.org/rfc/rfc6750.html) | Standard envelope, documented application recovery fields |
| Tool errors | [MCP tool errors](https://modelcontextprotocol.io/specification/2026-07-28/server/tools#error-handling), SDK guidance ([v1](https://ts.sdk.modelcontextprotocol.io/server.html#error-handling), [v2](https://ts.sdk.modelcontextprotocol.io/v2/servers/errors)) | Business and input-validation failures as `isError` tool results; protocol failures as JSON-RPC errors |
| Crawl rules | [RFC 9309](https://www.rfc-editor.org/rfc/rfc9309.html) | Use real crawler policy; never treat it as auth |
| Usage preferences | [Content Signals](https://contentsignals.org/), [IETF aipref drafts](https://datatracker.ietf.org/doc/draft-ietf-aipref-vocab/) | Optional, deliberate, labeled as preferences |
| API discovery | [RFC 9727 api-catalog](https://www.rfc-editor.org/rfc/rfc9727.html) | Optional; link real APIs from the agent guide first |
| URL inventory | [Sitemap protocol](https://www.sitemaps.org/protocol.html) | List public canonical resources, not secrets or action endpoints |
| Agent guide | [llms.txt proposal](https://llmstxt.org/) | Optional short index alongside real HTML/docs |
| Observability | [OpenTelemetry](https://opentelemetry.io/docs/specs/semconv/http/http-spans/) | Extend existing telemetry, capture outcomes server-side |
| Operator identity | [IETF webbotauth](https://datatracker.ietf.org/wg/webbotauth/documents/), [RFC 9421](https://www.rfc-editor.org/rfc/rfc9421.html), [Cloudflare verification](https://developers.cloudflare.com/bots/concepts/bot/verified-bots/) | Separate declaration, verification and user authorization |

## Standards versus conventions

HTTP, HTML, bearer-token semantics, problem details, protected-resource metadata and robots matching have published RFCs or living standards. OpenAPI and MCP have versioned specifications; use supported versions. `/llms.txt` explicitly describes itself as a proposal. Our `/agents`, `next_steps`, capability matrix, retention suggestion and readiness statuses are project conventions. None are required for every website by a standards body.

Status at review, so readers can tell them apart:

| Item | Kind | Status on 2026-12-06 |
|---|---|---|
| RFC 9110, 9111, 9309, 9457, 6750, 6585, 8288, 8707, 9421, 9727, 9728 | IETF RFCs | Published |
| MCP | Versioned spec | Current revision 2026-07-28 |
| OpenAPI | Versioned spec | Latest 3.2.1 (10 September 2026); example uses 3.1.0 |
| RateLimit header fields | IETF WG draft | draft-ietf-httpapi-ratelimit-headers-12, 2026-11-20 |
| Idempotency-Key header | IETF WG draft | draft-ietf-httpapi-idempotency-key-header-09, 2026-11-21 |
| Web Bot Auth protocol | IETF WG draft | draft-ietf-webbotauth-httpsig-protocol-01, 2026-10-29 |
| AI usage preferences | IETF WG drafts | draft-ietf-aipref-vocab-08, draft-ietf-aipref-attach-05 |
| OAuth 2.1 | IETF WG draft | draft-ietf-oauth-v2-1-17 (MCP cites -13) |
| Content Signals | Vendor-published policy, CC0 | Not a standard |
| llms.txt | Community proposal | Proposed September 2024 |
| WebMCP | W3C Community Group draft | Chrome origin trial from Chrome 149; not a W3C standard |
| OpenTelemetry HTTP spans / MCP conventions | Semantic conventions | Stable / Development |

MCP's online documentation resolves `latest` to revision 2026-07-28. That revision makes the protocol stateless: no `initialize` handshake, no `Mcp-Session-Id`, no GET stream, per-request version and capabilities in `_meta`, required `MCP-Protocol-Version`/`Mcp-Method`/`Mcp-Name` headers and a new `server/discover` method. Tasks moved to an extension. Dynamic Client Registration is deprecated in favour of Client ID Metadata Documents.

The example pins `@modelcontextprotocol/sdk` 1.32.2, the latest 1.x release at review. It uses stdio and advertises protocol 2025-11-25, and the tests check compatibility with that installed package only. The SDK's v2 line ships as separate packages (`@modelcontextprotocol/server` 2.4.0 at review) with renamed error classes. We did not verify which release fully implements 2026-07-28; the v2 core package contains 2026-07-28 types but its exported `LATEST_PROTOCOL_VERSION` was still 2025-11-25. The example OpenAPI document uses 3.1.0 for broad tooling compatibility.

## Existing-solutions preflight

Before adding our checker, we reviewed maintainer sources for:

- [Chrome DevTools/Lighthouse](https://developer.chrome.com/docs/devtools/agents/use-cases/lighthouse-audit): browser-runtime and agentic browsing audits.
- [Canonry/agent-readiness](https://github.com/Canonry/agent-readiness): an existing audit library/tool, including built-HTML workflows.
- [ForkPoint/agent-lighthouse](https://github.com/ForkPoint/agent-lighthouse): a broader readiness auditing project.
- [Official MCP TypeScript SDK](https://github.com/modelcontextprotocol/typescript-sdk): protocol implementation, used here rather than reconstructed JSON-RPC.
- [parse5](https://github.com/inikulin/parse5) and [robots-parser](https://github.com/samclarke/robots-parser): HTML parsing and crawler-policy matching, reused here.

These projects were inspected via their published documentation, not installed and benchmarked as competitors. Check their licenses, current releases and suitability before adopting. No paid service is necessary to use this playbook.

## Why a new repository?

The requested deliverable is an open-source, agent-handoff implementation playbook. Existing scanners are complementary. This repo focuses on connecting five layers to complete product journeys, with reusable audit output and a small executable teaching example. Its checker gathers bounded evidence; it does not compete on audit counts or invent a universal score.

We deliberately avoid automatic production writes, unverified identity claims, blanket crawl-policy changes, speculative mandatory manifests and copying a production portfolio into public examples.

## Changelog of evidence

Each entry records what was checked against a primary source, on what date, and what changed. Add a new dated entry rather than editing an old one.

### 2026-12-06

Method: fetched each source listed below; read RFC text from rfc-editor.org, draft status from the IETF Datatracker API, MCP pages at their pinned revision, and package versions from the npm registry. Every external link in docs 01–05, this file, `adoption.md`, `CHECKLIST.md`, `prompts/` and `templates/` returned HTTP 200, except `example.com` placeholders.

Verified and corrected:

- **MCP revision.** `latest` resolves to 2026-07-28. Its changelog confirms the stateless transport changes now summarised in [02](02-api-mcp.md). Spec links now pin 2026-07-28 instead of `latest`.
- **MCP tool errors.** The 2026-07-28 tools page classes input validation errors as tool execution errors (`isError: true`), not protocol errors. [03](03-errors.md) now says so.
- **MCP tool annotations.** The spec requires clients to treat annotations as untrusted unless the server is trusted. Already consistent; now cited.
- **MCP GET probe.** Under 2026-07-28 a server should answer GET with `405`. [04](04-discovery.md) updated.
- **SDK error docs.** The repo linked v2 SDK docs while the example uses v1 (1.32.2). Both are now linked, labeled by version.
- **Idempotency status codes.** The docs said a changed payload "yields a conflict". The IETF draft (draft-09) suggests `422` for a reused key with a different payload, `409` for a duplicate still in flight and `400` for a missing required key. [02](02-api-mcp.md) updated and the draft status stated.
- **401 challenge.** RFC 9110 §15.5.2 requires `WWW-Authenticate` on every `401`. The errors table said "as applicable"; corrected.
- **429.** Defined in RFC 6585, not RFC 9110; `Retry-After` is RFC 9110 §10.2.3. Sources added.
- **robots.txt retrieval.** RFC 9309: `4xx` lets crawlers access everything, `5xx` means complete disallow, cache at most 24 hours, parse at least 500 KiB. `Sitemap:` is not part of the RFC. Added to [04](04-discovery.md).
- **Sitemaps.** 50,000 URLs and 50 MB (52,428,800 bytes) uncompressed per file, per sitemaps.org.
- **llms.txt.** Self-described proposal by Jeremy Howard, September 2024; only the H1 is required.
- **OpenAPI.** Latest is 3.2.1 (10 September 2026). The example's 3.1.0 is unchanged by design.
- **OpenTelemetry.** HTTP span conventions are stable; `http.route` must be low-cardinality; `user_agent.original` is a recommended span attribute. MCP conventions are Development status and moved to the `semantic-conventions-genai` repository.
- **Web Bot Auth.** IETF `webbotauth` WG draft-ietf-webbotauth-httpsig-protocol-01 (2026-10-29), built on RFC 9421. Cloudflare's guide still cites earlier individual drafts.
- **Content Signals.** Cloudflare-published under CC0; signals `search`, `ai-input`, `ai-train`; an optional `use` field is in testing. Cloudflare states robots.txt compliance is voluntary.
- **WebMCP.** Chrome describes it as a proposed web standard in origin trial from Chrome 149. The spec is a W3C Web Machine Learning Community Group draft. Unverified: whether the API surface is `navigator.modelContext` or `document.modelContext` in the current draft; secondary sources disagree and Chrome's page does not say.
- **Review date.** This file was dated 2026-12-07, a day after this review; corrected.

Added coverage: three kinds of agent client and accessibility-tree quality ([01](01-html.md)); conditional requests and caching ([01](01-html.md), [02](02-api-mcp.md)); pagination and cursors, rate-limit fields, explicit state handles ([02](02-api-mcp.md)); `resource_metadata` challenges ([03](03-errors.md)); RFC 9728 and RFC 9727 well-known URIs, usage-preference signals ([04](04-discovery.md)); Web Bot Auth status, MCP trace context and semantic conventions, browser-agent attribution ([05](05-observability.md)).

Not verified:

- Which crawlers or AI products read `llms.txt`, Content Signals or aipref signals. No adoption figures are claimed.
- Whether any released MCP SDK fully negotiates 2026-07-28, and which popular MCP clients do.
- The final syntax of the RateLimit, Idempotency-Key, Web Bot Auth and aipref drafts. All can still change.

Known divergence: the reference app returns `409` for a reused idempotency key with different content and `422` for a missing key. The Idempotency-Key draft suggests `422` and `400` for those cases. The docs describe the draft; the example is unchanged in this review and remains internally consistent with its own documentation.
