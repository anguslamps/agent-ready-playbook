# Stack recipes

These recipes show where each of the playbook's layers goes in a specific framework. The [five guides](../01-html.md) say *what* to build and why. The recipes say *where* it goes in that framework and which framework defaults get in the way.

Reviewed **2026-12-06**. Frameworks change quickly. Check the linked official docs for the version you run before copying anything.

## Evidence status

Each recipe states what was actually run. Per [CONTRIBUTING](../../CONTRIBUTING.md), code that has not been run is labelled at the top of the snippet.

| Recipe | Status | Evidence |
|---|---|---|
| [node:http and Express](node-http-express.md) | **Executed** (node:http). Express mounting is unexecuted | [`examples/recipes/node-http/`](../../examples/recipes/node-http/app.mjs), [`test/recipes.test.mjs`](../../test/recipes.test.mjs) |
| [Static site + Cloudflare Worker](static-cloudflare-worker.md) | **Partly executed.** The Worker module runs under Node's web-standard `Request`/`Response` with a file-system stand-in for `ASSETS`. It has not been run in workerd or Wrangler | [`examples/recipes/cloudflare-worker/`](../../examples/recipes/cloudflare-worker/worker.mjs), same test file |
| [Next.js App Router](nextjs-app-router.md) | Unexecuted example | Written against Next.js 16 docs |
| [Astro](astro.md) | Unexecuted example | Written against current Astro docs |
| [Django](django.md) | Unexecuted example | Written against Django 5.2 LTS / 6.x docs |

"Executed" means the tests start the fixture on `127.0.0.1` and check it over real HTTP. They check that useful HTML arrives without JavaScript, that missing pages return a real 404, and that the Markdown alternate works both through `<link rel="alternate">` and through `Accept`. They also check that JSON-LD parses and matches the `<h1>`, that robots, sitemap, llms.txt and OpenAPI respond, and that errors are `application/problem+json` with a matching status. Finally, they check that logs record a declared client family without raw User-Agent strings or query strings, and that no client header can mark a request as verified. The repository checker (`scripts/audit.mjs`) also runs against each fixture and must report no gaps. None of this proves your product is ready; it only shows the patterns work as described.

## What every recipe covers

1. **HTML before JavaScript**: the rendering mode to choose and the framework-specific traps.
2. **llms.txt and Markdown alternates**: a route that serves them, `<link rel="alternate" type="text/markdown">`, optional `Accept` negotiation with `Vary: Accept`.
3. **JSON-LD**: one inert `<script type="application/ld+json">`, escaped, built from the same record as the visible page.
4. **robots.txt and sitemap** using the framework's own conventions.
5. **RFC 9457 errors**: `application/problem+json` for machine routes, real HTML status codes for pages.
6. **OpenAPI and MCP**: describe the HTTP API, then add a thin MCP adapter over it, following the [reference app's adapter](../../examples/reference-app/mcp.mjs) and [02 · API + MCP](../02-api-mcp.md).
7. **Server-side logging** of a self-declared client family. Verification comes only from a trusted edge, never from a request header ([05 · Observability](../05-observability.md)).

## Decisions shared by all recipes

- **Separate `.md` URLs are the primary alternate.** Content negotiation on the HTML URL is optional and needs `Vary: Accept` on every response from that URL, including the HTML one. Check that your CDN keys its cache on `Accept`, or don't negotiate. When nothing is preferred (`*/*`), serve HTML.
- **One source record, several renderings.** Render HTML, Markdown, JSON-LD and the API response from the same data so they cannot disagree.
- **Absolute URLs come from configuration.** Sitemaps, canonicals and llms.txt use a configured public origin. Never build them from the request's `Host` header.
- **Problem `type` URIs resolve.** The fixtures use `/agents#<code>` and the agent guide has a matching anchor for each code. A test checks this.
- **No new runtime dependencies.** The executed fixtures use only `node:` built-ins plus the shared [`http-helpers.mjs`](../../examples/recipes/shared/http-helpers.mjs). The framework recipes add only what that framework already needs.

## Check any stack in five commands

Run these against your own deployment, using an origin you're allowed to test:

```sh
curl -sS -i -H 'Accept: text/html' https://example.com/guides/getting-started | head -30
curl -sS -i -H 'Accept: text/markdown' https://example.com/guides/getting-started | head -15
curl -sS https://example.com/guides/getting-started.md | head
curl -sS -i https://example.com/api/does-not-exist
curl -sS https://example.com/robots.txt https://example.com/llms.txt
```

Then run the repository checker (`npm run audit -- https://example.com/ --json`) and read [what it cannot tell you](../checker.md).

## Run the executed fixtures locally

```sh
node examples/recipes/node-http/app.mjs                 # http://127.0.0.1:3001
node examples/recipes/cloudflare-worker/local-dev.mjs   # http://127.0.0.1:8787
npm test                                                 # includes test/recipes.test.mjs
```
