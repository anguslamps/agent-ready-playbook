# What the checker can—and cannot—tell you

`npm run audit -- URL --json` makes at most five top-level GET fetches: crawler policy, target page, agent guide, llms index and API schema. Each can follow up to five same-origin redirects. Redirects to another origin are reported and not followed; rerun against the canonical origin. Response bodies are limited to 1 MiB and each fetch (including redirects/body) to 10 seconds. No credentials, JS execution, recursive crawl, browser session, tool calls or write methods.

The first request is `/robots.txt`. Valid plain-text rules are matched with robots-parser before later requests. A 404/410 permits subsequent checks but reports a missing-policy gap. A disallow rule skips the matching URL. Ambiguous/unavailable policy, a non-text response or access denial stops subsequent probes. This conservative policy is a checker design choice, not a full implementation of every RFC retrieval/cache rule.

## Findings

- **observed**: a narrowly described signal exists. Read the finding; this does not mean “certified ready.”
- **gap**: a direct requirement is missing in the observed response, such as no body text or missing robots file.
- **review**: optional surface absent, access boundary, ambiguous result or a task automation cannot prove.

The JSON report includes statuses/types/transport errors, not raw page contents. Review target URLs before sharing reports: user-supplied paths/query parameters may themselves be sensitive. This script sends data only to the specified target and same-origin paths/redirects. There is no hosted collector.

## Explicit limitations

HTML parsing excludes head, scripts, styles, templates and explicit hidden/aria-hidden nodes. It does not evaluate CSS, semantic usefulness, content freshness, accessibility or authenticated page behavior. A footer can produce an observed text signal while the actual product is unusable.

The agent-guide check does not prove that the document contains onboarding. The llms check is a shape check, not a full proposal validator. OpenAPI checking identifies JSON with basic OpenAPI fields; it does not resolve references, validate schemas or prove operations exist. Use your API validation tools and end-to-end tests.

Discovery paths are configurable conventions, not universal obligations. No MCP GET probe is used: a server may require POST and protocol-specific negotiation. A public scan cannot inventory all operations, verify authorization or observe internal logs. Those remain explicit review items.

Robots matching uses the self-identifying audit user-agent, not every crawler operator. If the owner needs other groups checked, add targeted tests using a parser and the intended policy. Never spoof a trusted agent to evade access control.

## CI and exit codes

Default: report findings and exit 0 if HTTP transport ran, even when review/gap items exist. `--strict`: exit 1 if any gap was found. Usage errors and network/timeouts exit 2. HTTP 401/403/429/5xx are evidence, not network errors, and may leave review items without failing strict mode. **Strict mode is not a readiness gate or an end-to-end success signal.** Build a product-specific gate from the capability matrix and acceptance tests.
