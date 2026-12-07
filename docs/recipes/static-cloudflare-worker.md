# Recipe · Static site + Cloudflare Worker

**Status: partly executed.** [`examples/recipes/cloudflare-worker/worker.mjs`](../../examples/recipes/cloudflare-worker/worker.mjs) is the Worker module. [`test/recipes.test.mjs`](../../test/recipes.test.mjs) runs it under Node's web-standard `Request`/`Response` through [`local-dev.mjs`](../../examples/recipes/cloudflare-worker/local-dev.mjs), which serves `public/` through a file-system stand-in for the `ASSETS` binding. It has **not** been run in workerd, `wrangler dev` or on Cloudflare. [`wrangler.jsonc`](../../examples/recipes/cloudflare-worker/wrangler.jsonc) is an **unexecuted** configuration. Written against the [Workers static assets](https://developers.cloudflare.com/workers/static-assets/), [Worker script routing](https://developers.cloudflare.com/workers/static-assets/routing/worker-script/) and [Request](https://developers.cloudflare.com/workers/runtime-apis/request/) docs, reviewed 2026-12-06.

```sh
node examples/recipes/cloudflare-worker/local-dev.mjs   # http://127.0.0.1:8787
```

The stand-in approximates two settings: `html_handling: "auto-trailing-slash"`, where `/x` serves `x.html`, and `not_found_handling: "404-page"`. It does not emulate redirects, ETags, `_headers`, `_redirects` or Cloudflare's MIME table. Check those in `wrangler dev`.

## The routing decision that changes everything

By default, Cloudflare **checks for a matching static asset first**. It invokes the Worker only when no asset matches. That's cheap, but in that mode the Worker never sees most of your traffic, so it can't:

- negotiate `Accept: text/markdown` on an HTML URL,
- add `Vary` or `Link` headers to asset responses,
- log asset requests at all.

The recipe sets `"run_worker_first": true`, so every request goes through the Worker, which calls `env.ASSETS.fetch()`. Every request is then a Worker invocation; check pricing and limits. Alternatives:

- Give `run_worker_first` an array of route patterns, such as `["/guides/*", "/api/*"]`, so only those paths reach the Worker. See the routing docs for the pattern syntax.
- Keep assets-first, serve Markdown only at `.md` URLs, and rely on Cloudflare's own analytics and logs for asset traffic. Accept that the Worker can't see those requests.

## 1 · HTML before JavaScript

Static HTML is the strongest option: the content is in the file. The fixture's `public/guides/getting-started.html` has the title, steps, canonical link, Markdown alternate and JSON-LD written out in the file. Traps:

- **SPA mode.** `not_found_handling: "single-page-application"` returns `index.html` with `200` for unknown paths, so missing pages and missing discovery files look like they exist. For content sites, use `"404-page"` with a real `404.html`. The tests check `404` status and the `noindex` page.
- **Client-rendered static sites.** A "static" export of a client-side app is still an empty shell. Check the built HTML files, not the framework label.
- **Edge challenges.** A JavaScript challenge in front of public docs stops fetch-only agents before the Worker runs.

## 2 · llms.txt and Markdown alternates

Build `.md` files next to the `.html` files at build time, and add `<link rel="alternate" type="text/markdown">` to each page. `llms.txt` is a static file. The Worker adds the dynamic parts:

- `/guides/:slug` with a preferred `Accept: text/markdown` → the Worker fetches `/guides/:slug.md` from `ASSETS` and returns it as `text/markdown; charset=utf-8`.
- Both representations get `Vary: Accept`. The HTML response also gets a `Link: <…md>; rel="alternate"; type="text/markdown"` header.
- `*/*` gets HTML.

Asset responses are immutable. Copy them (`new Response(asset.body, asset)`) before changing headers. The Worker also sets the Markdown `Content-Type` explicitly rather than relying on the platform's MIME mapping for `.md`, which this recipe has not verified.

## 3 · JSON-LD

Write it into the HTML at build time, using your static generator's escaping, or follow the Next.js and Astro recipes. The tests parse the block and compare `headline` with `<h1>`. The same check works as a post-build test over your output directory.

## 4 · robots.txt and sitemap

Static files in `public/`. Generate the sitemap from the same content list as the pages, at build time, with your configured canonical origin (`https://docs.example.com` in the fixture). The tests check that the sitemap lists the guide's URL and no `/api/` URLs.

## 5 · RFC 9457 errors

A static site has few machine routes, but the Worker makes the ones it has return proper problem documents:

- Non-GET/HEAD → `405` `application/problem+json` with `Allow: GET, HEAD`.
- An asset miss under `/api/` → `404` `application/problem+json` instead of the HTML 404 page.
- An exception → generic `500` problem with no internals.
- Page misses still return the HTML `404.html` with status `404`.

## 6 · OpenAPI and MCP

The fixture publishes `public/api/guides.json`, a static JSON list, and an `openapi.json` describing it. That's the honest scope for a static site: the agent guide says there are no writes and no MCP server. [Adoption](../adoption.md) explains why a read-only site rarely needs one. If you add real operations as Worker routes, describe them in OpenAPI and add an MCP adapter over that API using the [reference pattern](../../examples/reference-app/mcp.mjs). For a remote MCP server on Workers, follow the official MCP SDK docs and pin the transport version. That deployment is not covered or tested here.

## 7 · Server-side logging

The Worker logs one JSON event per request: route class, status, duration, surface, declared family, verification and error code. With `"observability": { "enabled": true }`, `console.log` output goes to Workers Logs. It never logs the raw User-Agent, the query string, the IP address or the body.

Verification uses only `request.cf`, which Cloudflare fills in and clients can't set:

- `request.cf.botManagement.verifiedBot === true` → `"verified_bot"`
- `request.cf.botManagement.signedAgent === true` → `"signed_agent"`
- otherwise `"unknown"`

According to the Request docs, `botManagement` is "only set when using Cloudflare Bot Management". Without it, everything stays `"unknown"`, which is correct. The test sends `CF-Verified-Bot: true` and `X-Verified-Bot: true` headers and checks they are ignored. The local harness never fills in `cf`.

## What remains unknown

- Behaviour in workerd and on Cloudflare: asset routing, HEAD handling, the MIME type for `.md`, `Vary` on cached assets, and Workers Logs output. Run `wrangler dev` and a staging deploy, then repeat the five checks in [the index](README.md#check-any-stack-in-five-commands).
- Whether the `signedAgent` field and its semantics match your plan's Bot Management features. Check the current Bot Management docs before relying on it.
- Cost and latency of `run_worker_first: true` for your traffic.
