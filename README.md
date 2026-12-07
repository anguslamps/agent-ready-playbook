# Agent-Ready Playbook

**Make your product readable, usable and debuggable by agents—without making it less safe for people.**

A practical, MIT-licensed implementation guide you can hand to a coding agent. Five research-backed deep dives, a repeatable audit workflow, copyable contracts, a read-only HTTP checker, and a working HTML → API → MCP example.

This is a playbook, **not a certification or a new web standard**. Adding `robots.txt` or an MCP endpoint does not, by itself, make a product agent-ready.

## Give this to your agent

Copy this prompt into your agent while working in **your own product repository**:

> Use https://github.com/anguslamps/agent-ready-playbook as implementation guidance. Start with `prompts/agent-audit.md`, then read the five deep dives. Inspect my repository and deployed public routes. Map every meaningful user journey to its HTML, API, MCP, error and observability surfaces. Reuse existing interfaces. Produce an evidence-backed gap report and a prioritized implementation PR with acceptance tests. Mark untested and inaccessible behavior as unknown. Do not weaken authentication, publish private content, change crawl policy or perform real user transactions without the appropriate authorization.

For agents without GitHub access, clone/download this repo and supply [the audit prompt](prompts/agent-audit.md) as a local file. No particular agent vendor, subscription or hosted service is required.

## The five layers

| Layer | The question | Deep dive |
|---|---|---|
| Read | Can a plain HTTP client retrieve useful HTML without executing JavaScript? | [01 · HTML](docs/01-html.md) |
| Act | Does every meaningful product operation have a documented API and MCP mapping? | [02 · API + MCP](docs/02-api-mcp.md) |
| Recover | Does a failure explain what happened and the safe next step? | [03 · Errors](docs/03-errors.md) |
| Discover | Can an agent find the rules, docs, interfaces and public resources? | [04 · Discovery](docs/04-discovery.md) |
| Observe | Can we understand agent activity without treating guesses as identity? | [05 · Observability](docs/05-observability.md) |

“Every operation” means user-visible business capabilities, not a separate tool for every click, hover or animation. Private workflows still require delegated user authorization. Not every product needs public write access.

## Start here

For a compact review aid, use [the checklist](CHECKLIST.md).

1. Read [the adoption path](docs/adoption.md). Inventory routes and journeys before adding infrastructure.
2. Fill in [the capability matrix](templates/capability-matrix.md) and [audit report](templates/audit-report.md).
3. Use the five guides to implement the smallest missing layer.
4. Verify a complete journey through API and MCP, including failures and retries, in an isolated test environment.
5. Keep the matrix and evidence current when the product changes.

### Run the optional checker

Node.js 22+:

```sh
git clone https://github.com/anguslamps/agent-ready-playbook.git
cd agent-ready-playbook
npm ci
npm run audit -- https://your-site.example --json
```

The checker uses GET only, identifies itself, executes no JavaScript and sends no credentials. It inspects the supplied page, `robots.txt`, `/llms.txt`, `/agents` and `/openapi.json`. It honors root-path disallow rules before requesting the page. Discovery filenames other than `robots.txt` are **our defaults**, not mandatory standards. Supply `--openapi /your/schema.json` or `--agents /docs/agents` for other layouts. No recursive crawl or MCP tool calls are made.

Results are `observed`, `gap` or `review`, not an invented readiness percentage. A readable landing page cannot prove that authenticated journeys work. An absent optional file is a review item, not automatic failure. `--strict` exits 1 on detected gaps; usage/network errors exit 2. See [checker limits](docs/checker.md).

### Run the reference product

```sh
npm test
npm run check
npm run demo
# Open http://127.0.0.1:3000 (works without JavaScript).
```

The [reference app](examples/reference-app/README.md) implements a tiny public notebook: useful HTML, a JSON API, a stdio MCP adapter over that API, structured errors, crawl/discovery files and sanitized server-side events. Tests exercise real HTTP and MCP clients. Writes are disabled until you supply a demo token; data is in memory. It is an educational example, not a production authentication or storage system.

## What this deliberately does not promise

- A scanner cannot prove feature parity, authorization correctness or attribution accuracy.
- `User-Agent` and MCP client names are self-reported, not verified identities.
- `robots.txt` is crawler policy, not access control; `/llms.txt` is a proposal, not a replacement for HTML.
- Browser-side WebMCP is distinct from a remote MCP server and does not satisfy a no-JavaScript requirement.
- No SEO/ranking guarantees, automatic site rewrites, paid dependencies, hosted telemetry or external data collection.

## Research and reuse

[Research notes and primary sources](docs/research.md) explain the standards, proposals and tooling choices, with a review date. Existing options include [Lighthouse](https://developer.chrome.com/docs/devtools/agents/use-cases/lighthouse-audit), [Canonry's audit library](https://github.com/Canonry/agent-readiness) and [Agent Lighthouse](https://github.com/ForkPoint/agent-lighthouse). We link to them rather than claim this small checker replaces a full audit. These links were reviewed; those projects were not benchmarked here.

The MCP example uses the official SDK, HTML inspection uses parse5, and crawler matching uses robots-parser. No custom MCP protocol or robots matcher.

## Contribute

Read [CONTRIBUTING.md](CONTRIBUTING.md). Improve a guide, add a stack-specific recipe, or contribute a reproducible failure case. Keep claims tied to sources and runnable evidence. [MIT license](LICENSE).
