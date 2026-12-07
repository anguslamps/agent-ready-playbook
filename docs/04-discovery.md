# 04 · Crawl rules and an agent front door

## Separate the jobs

| Surface | Purpose | Status |
|---|---|---|
| `/robots.txt` | Crawler access rules | Robots Exclusion Protocol, RFC 9309 |
| Sitemap | Public resource inventory | Established sitemap format, not an API catalog |
| HTML links | Navigation to content and docs | Normal web navigation |
| Agent guide | Auth, API/MCP connections, limits, recovery | Application documentation; choose your URL |
| OpenAPI document | HTTP operation schemas | Standard format; URL is your choice |
| `/llms.txt` | Concise agent-oriented documentation index | Community proposal (2024), not access control |
| `/.well-known/oauth-protected-resource` | Which authorization server protects an API or MCP server, and its scopes | RFC 9728; required by MCP authorization for protected remote servers |
| `/.well-known/api-catalog` | Machine-readable list of your public APIs | RFC 9727 (2025); optional |
| AI usage preferences in robots.txt | Search / AI-input / AI-training preferences | Content Signals (vendor-published) and IETF aipref (drafts); preferences, not enforcement |
| MCP connection instructions | Transport, endpoint, compatibility, credentials | Match the implementation you actually ship |

Do not invent a mandatory `/mcp`, `agent.json` or `/.well-known/...` URL and imply universal discovery. RFC 9728 and RFC 9727 register specific well-known URIs for specific jobs; use them for those jobs only. Document your own conventions clearly. A link to a real endpoint is more useful than many empty manifests.

## robots.txt: keep policy machine-readable

Serve at the origin root as `text/plain`. Use actual crawler groups and `Allow`/`Disallow` directives; comments can point to agent docs. The [RFC](https://www.rfc-editor.org/rfc/rfc9309.html) defines matching and retrieval behavior. Use a parser, not substring matching. Different user-agent groups and path-specific rules matter; the most specific (longest) matching rule wins.

Retrieval status changes the meaning. Under RFC 9309:

- A `4xx` for `/robots.txt` means “unavailable”: crawlers **may access anything**. A missing file is not a block.
- A `5xx` or network error means “unreachable”: crawlers **must assume complete disallow**. A flaky robots endpoint can hide the whole site.
- Crawlers should follow at least five redirects, should not use a cached copy for more than 24 hours, and must parse at least 500 KiB.

`Sitemap:` is not part of RFC 9309. The RFC lets crawlers read other records such as sitemaps, and major crawlers do.

```text
# Public product docs: https://example.com/agents
# API schema and MCP setup are linked there.
User-agent: *
Allow: /
Disallow: /account/
Disallow: /admin/
Disallow: /api/private/
Sitemap: https://example.com/sitemap.xml
```

This is an illustrative policy, **not a default to overwrite an existing one**. A public API might need crawler exclusions while still allowing authenticated agent clients through its intended protocol. Do not blanket-disallow your only public API documentation. Do not blanket-allow private data.

Crawler policy is not authorization. Listed paths are public information; don't put secret paths in robots as a security mechanism. Authentication and object-level permissions must still protect private resources. Crawler behavior is voluntary in practice; a malicious client can ignore rules.

Training crawlers, search indexing and user-triggered retrieval are not interchangeable. If you have different preferences, review current operator documentation and explicit product policy. Do not copy a stale bot-name list and assume every operator uses it identically. Some user-triggered agents behave differently from autonomous crawlers, and some operators document that user-initiated fetches do not consult robots.txt at all.

### Usage preferences are separate from access

Two vocabularies let you say *how* content may be used, not just whether it may be fetched. Both are preference signals, not access control, and neither is an RFC:

- **Content Signals**, published by Cloudflare under CC0: a `Content-Signal:` line in robots.txt with `search`, `ai-input` and `ai-train` set to `yes` or `no`, for example `Content-Signal: search=yes, ai-train=no`. Omitting a signal expresses no preference. Cloudflare is also testing an optional `use` field.
- **IETF aipref**: a working group drafting a vocabulary (draft-ietf-aipref-vocab, categories such as `train-ai`, `search`) and how to attach it to content via robots.txt and HTTP (draft-ietf-aipref-attach). The drafts are still changing and the names do not match Content Signals.

If you publish either, decide the policy deliberately, label it as a preference in your agent guide, and enforce anything you actually require with authentication or edge rules. Compliance is voluntary.

## Agent guide contents

Pick a durable public path such as `/agents` or `/docs/agents`. Include:

1. What the product does and what data/actions are public versus protected.
2. Canonical HTML routes and public navigation/sitemap.
3. API base URL, schema location, versioning and working request examples.
4. MCP transport, actual connection configuration, supported compatibility and tool catalog.
5. How a user grants/revokes delegated access, token audience and scopes, and the protected-resource metadata URL if you use OAuth (see the delegated auth guide).
6. Rate limits and the headers that report them, pagination and cursor lifetime, idempotency key rules and status codes, conditional requests, async status and cancellation.
7. Error codes, 401/403 recovery, support and status channels.
8. What request/agent metadata is collected and how attribution is classified.

Document unavailable capabilities honestly. If a static site has no actions or MCP server, say so. If a flow requires human payment/approval, give a safe continuation and status mechanism rather than claiming fully autonomous completion.

## llms.txt and optional representations

The [llms.txt proposal](https://llmstxt.org/) (Jeremy Howard, September 2024) is useful as a small linked index. Only the H1 title is required; the format adds a blockquote summary and H2 sections of links. It does not replace server-readable HTML, API schemas or robots rules. Use real links to concise guides; don't paste the whole site into one enormous document. Its adoption by any particular agent is up to that agent's operator; we have not measured it.

If you offer Markdown at alternate URLs, keep it current and link it from HTML. The proposal suggests the page URL plus `.md`, advertised with `<link rel="alternate" type="text/markdown">` or an equivalent `Link` header. If you negotiate by `Accept`, ensure caches distinguish representations. Never publish private app state in a public Markdown export.

## Discovery testing

Fetch discovery files from the **canonical deployed origin**, not just the source tree. Check status and content type: a catch-all SPA can return 200 HTML for `/robots.txt`, `/llms.txt` and nonexistent schema paths. That is not successful discovery.

Check redirects, parser validity and robots decisions for representative routes and user-agent groups. Confirm `/robots.txt` never returns `5xx` under normal load. Validate sitemap entries against public routes; exclude private, token-bearing and staging URLs. A sitemap file holds at most 50,000 URLs and 50 MB uncompressed; use a sitemap index beyond that, and only set `lastmod` when content really changed. Resolve every public documentation link and test at least one API call and MCP connection from those instructions.

A GET response at an MCP endpoint does not prove availability or absence. Under the 2026-07-28 revision every message is a POST and a server should answer GET with `405`; earlier revisions used GET for an optional SSE stream. Modern servers must answer the `server/discover` request with their supported versions, which is a better probe if you are authorized to make one. Inspect docs and use a real compatible client in an authorized environment.

## Operational ownership

Review policy changes like other externally visible behavior. Preserve existing crawl preferences, host aliases, legal/privacy decisions and indexing intent. A robots change can affect search and other consumers; do not make it an incidental side effect of improving an audit score.

## Sources

- [RFC 9309](https://www.rfc-editor.org/rfc/rfc9309.html) (robots), [sitemaps.org](https://www.sitemaps.org/protocol.html), [llms.txt proposal](https://llmstxt.org/).
- [RFC 9728](https://www.rfc-editor.org/rfc/rfc9728.html) (protected resource metadata), [RFC 9727](https://www.rfc-editor.org/rfc/rfc9727.html) (api-catalog), [MCP authorization, 2026-07-28](https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization).
- [Content Signals](https://contentsignals.org/) and [Cloudflare's managed robots.txt documentation](https://developers.cloudflare.com/bots/additional-configurations/managed-robots-txt/) (signal definitions, the `use` test).
- IETF aipref drafts, work in progress: [vocabulary](https://datatracker.ietf.org/doc/draft-ietf-aipref-vocab/), [attachment](https://datatracker.ietf.org/doc/draft-ietf-aipref-attach/).

The `/agents` filename and guide layout above are project conventions.
