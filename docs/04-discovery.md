# 04 · Crawl rules and an agent front door

## Separate the jobs

| Surface | Purpose | Status |
|---|---|---|
| `/robots.txt` | Crawler access rules | Robots Exclusion Protocol, RFC 9309 |
| Sitemap | Public resource inventory | Established sitemap format, not an API catalog |
| HTML links | Navigation to content and docs | Normal web navigation |
| Agent guide | Auth, API/MCP connections, limits, recovery | Application documentation; choose your URL |
| OpenAPI document | HTTP operation schemas | Standard format; URL is your choice |
| `/llms.txt` | Concise agent-oriented documentation index | Community proposal, not access control |
| OAuth metadata | Discover protected-resource/auth details | Relevant standards and MCP authorization requirements |
| MCP connection instructions | Transport, endpoint, compatibility, credentials | Match the implementation you actually ship |

Do not invent a mandatory `/mcp`, `agent.json` or `/.well-known/...` URL and imply universal discovery. Use published standards where they apply; document your own conventions clearly. A link to a real endpoint is more useful than many empty manifests.

## robots.txt: keep policy machine-readable

Serve at the origin root with an appropriate plain-text type. Use actual crawler groups and `Allow`/`Disallow` directives; comments can point to agent docs. The [RFC](https://www.rfc-editor.org/rfc/rfc9309.html) defines matching and retrieval behavior. Use a parser, not substring matching. Different user-agent groups and path-specific rules matter.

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

Training crawlers, search indexing and user-triggered retrieval are not interchangeable. If you have different preferences, review current operator documentation and explicit product policy. Do not copy a stale bot-name list and assume every operator uses it identically. Some user-triggered agents behave differently from autonomous crawlers.

## Agent guide contents

Pick a durable public path such as `/agents` or `/docs/agents`. Include:

1. What the product does and what data/actions are public versus protected.
2. Canonical HTML routes and public navigation/sitemap.
3. API base URL, schema location, versioning and working request examples.
4. MCP transport, actual connection configuration, supported compatibility and tool catalog.
5. How a user grants/revokes delegated access, token audience and scopes.
6. Rate limits, pagination, idempotency, async status and cancellation.
7. Error codes, 401/403 recovery, support and status channels.
8. What request/agent metadata is collected and how attribution is classified.

Document unavailable capabilities honestly. If a static site has no actions or MCP server, say so. If a flow requires human payment/approval, give a safe continuation and status mechanism rather than claiming fully autonomous completion.

## llms.txt and optional representations

The [llms.txt proposal](https://llmstxt.org/) is useful as a small linked index. It does not replace server-readable HTML, API schemas or robots rules. Use real links to concise guides; don't paste the whole site into one enormous document.

If you offer Markdown at alternate URLs, keep it current and link it from HTML. If you negotiate by `Accept`, ensure caches distinguish representations. Never publish private app state in a public Markdown export.

## Discovery testing

Fetch discovery files from the **canonical deployed origin**, not just the source tree. Check status and content type: a catch-all SPA can return 200 HTML for `/robots.txt`, `/llms.txt` and nonexistent schema paths. That is not successful discovery.

Check redirects, parser validity and robots decisions for representative routes and user-agent groups. Validate sitemap entries against public routes; exclude private, token-bearing and staging URLs. Resolve every public documentation link and test at least one API call and MCP connection from those instructions.

A GET response at an MCP endpoint does not prove availability or absence. Protocols may require POST and version-specific negotiation. A 405 can be correct. Inspect docs and use a real compatible client in an authorized environment.

## Operational ownership

Review policy changes like other externally visible behavior. Preserve existing crawl preferences, host aliases, legal/privacy decisions and indexing intent. A robots change can affect search and other consumers; do not make it an incidental side effect of improving an audit score.

## Sources

[RFC 9309](https://www.rfc-editor.org/rfc/rfc9309.html), [sitemaps.org](https://www.sitemaps.org/protocol.html), [llms.txt proposal](https://llmstxt.org/), [MCP HTTP authorization discovery](https://modelcontextprotocol.io/specification/latest/basic/authorization). The `/agents` filename and guide layout above are project conventions.
