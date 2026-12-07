# Research and design decisions

Reviewed **2026-12-07**. Protocols, SDKs and tools evolve; re-check the exact version before implementation. This is primary-source research plus original engineering recommendations, not a standards certification or a literature survey claiming exhaustive coverage.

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
| API description | [OpenAPI](https://spec.openapis.org/oas/latest.html) | Preserve current API; describe and test capabilities |
| Agent tools | [MCP tools](https://modelcontextprotocol.io/specification/latest/server/tools), [SDK](https://github.com/modelcontextprotocol/typescript-sdk) | Thin official-SDK adapter over the product API |
| Remote access | [MCP authorization](https://modelcontextprotocol.io/specification/latest/basic/authorization), [transport](https://modelcontextprotocol.io/specification/latest/basic/transports/streamable-http) | Delegate per-user authority; pin protocol compatibility |
| HTTP errors | [RFC 9457](https://www.rfc-editor.org/rfc/rfc9457.html), [RFC 9110](https://www.rfc-editor.org/rfc/rfc9110.html), [RFC 6750](https://www.rfc-editor.org/rfc/rfc6750.html) | Standard envelope, documented application recovery fields |
| Tool errors | [MCP tool errors](https://modelcontextprotocol.io/specification/latest/server/tools), [SDK guidance](https://ts.sdk.modelcontextprotocol.io/v2/servers/errors) | Preserve business failures as tool results, distinguish protocol failures |
| Crawl rules | [RFC 9309](https://www.rfc-editor.org/rfc/rfc9309.html) | Use real crawler policy; never treat it as auth |
| URL inventory | [Sitemap protocol](https://www.sitemaps.org/protocol.html) | List public canonical resources, not secrets or action endpoints |
| Agent guide | [llms.txt proposal](https://llmstxt.org/) | Optional short index alongside real HTML/docs |
| Observability | [OpenTelemetry](https://opentelemetry.io/docs/specs/semconv/http/http-spans/) | Extend existing telemetry, capture outcomes server-side |
| Operator identity | [Cloudflare verification](https://developers.cloudflare.com/bots/concepts/bot/verified-bots/), [Web Bot Auth](https://developers.cloudflare.com/bots/reference/bot-verification/web-bot-auth/) | Separate declaration, verification and user authorization |

## Standards versus conventions

HTTP, HTML, bearer-token semantics and robots matching have published specifications. OpenAPI and MCP have versioned specifications; use supported versions. `/llms.txt` explicitly describes itself as a proposal. Our `/agents`, `next_steps`, capability matrix, retention suggestion and readiness statuses are project conventions. None are required for every website by a standards body.

MCP's current online documentation resolves to revision 2026-07-28 at review time. It includes transport changes relative to 2025 revisions. The example pins `@modelcontextprotocol/sdk` 1.32.2, uses stdio (latest advertised protocol 2025-11-25), and tests compatibility with that installed package rather than asserting untested support for every current remote client. The example OpenAPI document uses 3.1.0 for broad tooling compatibility; the latest published spec may be newer.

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
