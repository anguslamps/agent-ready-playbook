# What the checker can—and cannot—tell you

## Running it

```sh
npm run audit -- https://your-site.example                    # from a clone
npx github:anguslamps/agent-ready-playbook https://your-site.example   # no clone
agent-ready-audit https://your-site.example --format markdown  # after npm link
```

Options: `--format human|json|markdown` (`--json` is shorthand for `--format json`), `--strict`, `--agents /docs/agents`, `--openapi /schema.json`. The Markdown format is a report you can paste into a pull request or issue. Values copied from the target (URLs, schema.org types, directives) only appear inside code spans and are length-capped, so a page cannot inject Markdown or HTML into the pasted report.

## Requests

The checker makes at most eight top-level GET fetches, in this order:

1. `/robots.txt`
2. the target page
3. the target page again with `Accept: text/markdown, text/html;q=0.1` (Markdown negotiation)
4. the first `<link rel="alternate" type="text/markdown">` URL, if declared and same-origin
5. the first `Sitemap:` URL from robots.txt, if declared and same-origin (its entries are counted, never fetched)
6. agent guide, 7. llms index, 8. API schema

Steps 3–4 only run when the target returned 200 HTML. Each fetch can follow up to five same-origin redirects. Redirects to another origin are reported and not followed; rerun against the canonical origin. Cross-origin canonical, alternate or sitemap URLs are reported but never fetched. Response bodies are limited to 1 MiB and each fetch (including redirects/body) to 10 seconds. No credentials, JS execution, recursive crawl, browser session, tool calls or write methods.

The first request is `/robots.txt`. Valid plain-text rules are matched with robots-parser before later requests. A 404/410 permits subsequent checks but reports a missing-policy gap. A disallow rule skips the matching URL. Ambiguous/unavailable policy, a non-text response or access denial stops subsequent probes. This conservative policy is a checker design choice, not a full implementation of every RFC retrieval/cache rule.

## Findings

- **observed**: a narrowly described signal exists. Read the finding; this does not mean “certified ready.”
- **gap**: a direct requirement is missing or broken in the observed response, such as no body text, an empty app shell, invalid JSON-LD or a declared sitemap that doesn't resolve.
- **review**: optional surface absent, access boundary, ambiguous result or a task automation cannot prove.

| Check                                       | observed                                                                   | gap                                                                                                                            | review                                                                                                 |
| ------------------------------------------- | -------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------ |
| `robots`                                    | plain-text policy                                                          | robots.txt 404/410                                                                                                             | unavailable or ambiguous policy                                                                        |
| `robots.agents`                             | a documented AI/agent token has its own group                              | —                                                                                                                              | no documented token is named; all fall back to `*`                                                     |
| `robots.content-signal` (only when present) | `Content-Signal` pairs or `Content-Usage` lines found                      | —                                                                                                                              | `Content-Signal` lines that don't parse as `key=value`                                                 |
| `html`                                      | body text outside head/script/style/template/noscript                      | no text (or only `<noscript>` text)                                                                                            | —                                                                                                      |
| `html.prerender`                            | ≥ 200 characters of pre-JS text                                            | < 200 characters **and** an empty mount element (`#root`, `#app`, `#__next`, `#__nuxt`, `#___gatsby`, `#svelte`, `<app-root>`) | < 200 characters, no empty mount                                                                       |
| `structured-data`                           | every JSON-LD block parses; types listed                                   | any JSON-LD block is invalid JSON                                                                                              | no JSON-LD                                                                                             |
| `html.canonical`                            | one self-referencing canonical                                             | —                                                                                                                              | none, several, unresolvable, cross-origin or pointing elsewhere                                        |
| `html.indexing`                             | no general `noindex`/`nofollow`                                            | —                                                                                                                              | `noindex`/`nofollow` set, or conflicts (meta vs. `X-Robots-Tag`; `noindex` plus a canonical elsewhere) |
| `markdown`                                  | Markdown via negotiation (with `Vary: Accept`) or a working alternate link | —                                                                                                                              | none; broken or unfetched alternate; negotiation without `Vary: Accept`                                |
| `sitemap`                                   | declared sitemap returns `urlset`/`sitemapindex` XML or a text URL list    | declared sitemap 404s, returns HTML or is unrecognizable                                                                       | none declared; cross-origin, disallowed, compressed or over 1 MiB                                      |

The 200-character threshold and the mount-element list are heuristics chosen for this checker, not standards.

The JSON report includes statuses/types/transport errors and bounded evidence (counts, types, directives, declared URLs), not raw page contents. Review target URLs before sharing reports: user-supplied paths/query parameters may themselves be sensitive. This script sends data only to the specified target and same-origin paths/redirects. There is no hosted collector.

## What is a standard and what isn't

- **Standards**: robots.txt ([RFC 9309](https://www.rfc-editor.org/rfc/rfc9309.html)), sitemaps ([sitemaps.org](https://www.sitemaps.org/protocol.html)), canonical link relation ([RFC 6596](https://www.rfc-editor.org/rfc/rfc6596.html)), HTTP content negotiation and `Vary` ([RFC 9110](https://www.rfc-editor.org/rfc/rfc9110.html)), JSON-LD ([W3C](https://www.w3.org/TR/json-ld11/)) with the [schema.org](https://schema.org/) vocabulary.
- **Widely used, search-engine defined**: `<meta name="robots">` and `X-Robots-Tag`.
- **Proposals and drafts**: `Content-Signal` lines ([Cloudflare's Content Signals Policy](https://contentsignals.org/)), `Content-Usage` lines ([IETF AIPREF draft](https://datatracker.ietf.org/doc/draft-ietf-aipref-attach/)), Markdown alternates and `Accept: text/markdown` negotiation for pages. These are reported, never required.
- **This project's conventions**: `/agents`, `/openapi.json` (configurable) and the finding IDs above.

## AI/agent user-agent tokens

`robots.agents` reports, for a fixed list of tokens that operators document themselves, whether each has its **own** robots.txt group and what that group decides for the target URL. Tokens without their own group fall back to `*` and are listed as `unnamed`. The list and its primary sources are in `scripts/audit-signals.mjs` (`AI_AGENT_TOKENS`, reviewed 2026-12-06); it is not a census of every crawler. Some operators say their user-initiated fetchers may not apply robots.txt (flagged in the evidence), and Google-Extended/Applebot-Extended are control tokens that never fetch pages. Robots rules express preferences; they are not access control.

The checker itself still fetches only as its own self-identifying user-agent. It never sends another operator's user-agent string.

## Explicit limitations

HTML parsing excludes head, scripts, styles, templates, `<noscript>` and explicit hidden/aria-hidden nodes from text. It does not evaluate CSS, semantic usefulness, content freshness, accessibility or authenticated page behavior. A footer can produce an observed text signal while the actual product is unusable. External script sizes are not fetched; only their count is reported.

JSON-LD is checked for JSON validity and its top-level/`@graph` `@type` values only: no vocabulary, required-property or rich-result validation, and microdata/RDFa are not checked. Canonical URLs are read from `<link>` elements only (not HTTP `Link` headers). Crawler-specific robots directives (`googlebot: noindex`) are listed as evidence and not used for conflict checks; when several `X-Robots-Tag` headers are combined, their scoping can be ambiguous. The sitemap check counts `<loc>` elements; it does not validate XML, decompress `.gz` files or follow sitemap indexes.

The agent-guide check does not prove that the document contains onboarding. The llms check is a shape check, not a full proposal validator. OpenAPI checking identifies JSON with basic OpenAPI fields; it does not resolve references, validate schemas or prove operations exist. Use your API validation tools and end-to-end tests.

Discovery paths are configurable conventions, not universal obligations. No MCP GET probe is used: a server may require POST and protocol-specific negotiation. A public scan cannot inventory all operations, verify authorization or observe internal logs. Those remain explicit review items.

Robots matching for the checker's own requests uses the self-identifying audit user-agent, not every crawler operator. Never spoof a trusted agent to evade access control.

## CI and exit codes

Default: report findings and exit 0 if HTTP transport ran, even when review/gap items exist. `--strict`: exit 1 if any gap was found. Usage errors and network/timeouts exit 2. HTTP 401/403/429/5xx are evidence, not network errors, and may leave review items without failing strict mode. **Strict mode is not a readiness gate or an end-to-end success signal.** Build a product-specific gate from the capability matrix and acceptance tests.
