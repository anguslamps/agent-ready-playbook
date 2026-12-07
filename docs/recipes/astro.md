# Recipe · Astro

**Status: unexecuted.** The snippets were written against the current official Astro docs (APIs marked "added in astro@5.0.0" or earlier), reviewed 2026-12-06. Nothing here was built or run in this repository. Pin your Astro version, then port the assertions from [`test/recipes.test.mjs`](../../test/recipes.test.mjs) to a test against your built output or preview server.

Docs used: [Endpoints](https://docs.astro.build/en/guides/endpoints/) · [Routing and route priority](https://docs.astro.build/en/guides/routing/) · [Content collections API](https://docs.astro.build/en/reference/modules/astro-content/) · [Scripts](https://docs.astro.build/en/guides/client-side-scripts/) · [Server islands](https://docs.astro.build/en/guides/server-islands/) · [Middleware](https://docs.astro.build/en/guides/middleware/) · [API reference](https://docs.astro.build/en/reference/api-reference/) · [@astrojs/sitemap](https://docs.astro.build/en/guides/integrations-guide/sitemap/)

The snippets assume a `guides` collection defined in `src/content.config.ts` with the `glob()` loader from `astro/loaders`, where each entry has `data.title`, `data.summary` and `data.updated`, and `site: 'https://docs.example.com'` is set in `astro.config.mjs`.

## 1 · HTML before JavaScript

Astro prerenders pages to static HTML by default. Framework components render to HTML with no JavaScript unless you add a `client:*` directive, which is ideal for fetch-only readers. Traps:

| Trap | Effect for a fetch-only client | Fix |
|---|---|---|
| `client:only="react"` (or another framework) on content | **Nothing** server-rendered; the component exists only in the browser | Use `client:load` or `client:visible`, which server-render first, or no directive |
| `server:defer` (server islands) on content | The initial HTML has only the fallback slot. The island is "requested to a special endpoint" by a client-side script | Keep primary content out of server islands; use them for personalised extras |
| Data fetched in a client island after hydration | Placeholder text only | Fetch in the page's frontmatter |
| `404.astro` on a static host | The host decides the status; some serve it as `200` | Check the deployed status code |

*Unexecuted example — written against Astro docs, reviewed 2026-12-06:*

```astro
---
// src/pages/guides/[id].astro
import { getCollection, render } from 'astro:content';

export async function getStaticPaths() {
  const guides = await getCollection('guides');
  return guides.map((guide) => ({ params: { id: guide.id }, props: { guide } }));
}

const { guide } = Astro.props;
const { Content } = await render(guide);
const url = new URL(`/guides/${guide.id}`, Astro.site);
const jsonLd = {
  '@context': 'https://schema.org',
  '@type': 'TechArticle',
  headline: guide.data.title,
  description: guide.data.summary,
  dateModified: guide.data.updated,
  url: url.href,
};
// Any attribute other than src makes Astro leave a <script> unprocessed, and
// set:html inserts the string raw — so escape it.
const ld = JSON.stringify(jsonLd)
  .replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/&/g, '\\u0026');
---
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <title>{guide.data.title}</title>
    <link rel="canonical" href={url.href} />
    <link rel="alternate" type="text/markdown" href={`/guides/${guide.id}.md`} />
    <script type="application/ld+json" set:html={ld} />
  </head>
  <body>
    <main>
      <article>
        <h1>{guide.data.title}</h1>
        <p>{guide.data.summary}</p>
        <Content />
        <p><a href={`/guides/${guide.id}.md`}>Markdown version</a></p>
      </article>
    </main>
  </body>
</html>
```

## 2 · llms.txt and Markdown alternates

Static endpoints are files in `src/pages/` whose names include the output extension. Entry `body` is "the raw, uncompiled body of the Markdown or MDX document", so the Markdown alternate can come from the same source file as the page.

*Unexecuted example — written against Astro docs, reviewed 2026-12-06:*

```ts
// src/pages/guides/[id].md.ts → /guides/<id>.md at build time
import type { APIRoute } from 'astro';
import { getCollection } from 'astro:content';

export async function getStaticPaths() {
  const guides = await getCollection('guides');
  return guides.map((guide) => ({ params: { id: guide.id }, props: { guide } }));
}

export const GET: APIRoute = ({ props, site }) => {
  const { guide } = props;
  const md = `# ${guide.data.title}\n\n> ${guide.data.summary}\n\nCanonical HTML: ${new URL(`/guides/${guide.id}`, site)}\n\n${guide.body ?? ''}`;
  return new Response(md, { headers: { 'Content-Type': 'text/markdown; charset=utf-8' } });
};
```

```ts
// src/pages/llms.txt.ts
import type { APIRoute } from 'astro';
import { getCollection } from 'astro:content';

export const GET: APIRoute = async ({ site }) => {
  const guides = await getCollection('guides');
  const lines = [
    '# Example Widgets docs', '',
    '> Synthetic documentation. Every guide is also available as Markdown.', '',
    '## Guides',
    ...guides.map((g) => `- [${g.data.title}](${new URL(`/guides/${g.id}.md`, site)}): ${g.data.summary}`),
  ];
  return new Response(lines.join('\n') + '\n', { headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
};
```

Notes:

- **Headers in static output are not deployed.** A prerendered endpoint writes a file. The `Content-Type` you return applies in `astro dev`, but in production the host picks the type from the extension. Check that your host serves `.md` as `text/markdown` (some use `application/octet-stream`) and `.txt` as `text/plain`. Configure host headers if it doesn't.
- **Route precedence.** `/guides/foo.md` could match both `[id].astro` and `[id].md.ts`. With static paths that don't overlap there's no conflict, and the routing docs state "Endpoints take precedence over pages" if they ever do. Our reading of the precedence rules is an inference; check the build output.
- **Accept negotiation** needs a server. On a static host, use `.md` URLs, or put an edge function in front (see the [Cloudflare Worker recipe](static-cloudflare-worker.md)). For on-demand pages (`export const prerender = false` plus an adapter), middleware can call `context.rewrite()` (astro@4.13+) to the `.md` route when `Accept` prefers Markdown. Also set `Vary: Accept`. That variant is not shown or tested here.

## 3 · JSON-LD

Shown in the page above: one `<script type="application/ld+json">` with `set:html` and explicit escaping. Because of the `type` attribute, Astro leaves the script unprocessed (the Scripts guide: "Astro will not process a `<script>` tag if it has any attribute other than `src`"). This recipe has not checked how `set:html` behaves inside `<script>`. Parse the built HTML in a test, as the executed fixture does.

## 4 · robots.txt and sitemap

`npx astro add sitemap` with `site` set produces `sitemap-index.xml` and `sitemap-0.xml`. It "cannot generate sitemap entries for dynamic routes in SSR mode", so on-demand pages need their own sitemap endpoint. Use `filter` to drop private or utility pages.

*Unexecuted example — written against Astro docs, reviewed 2026-12-06:*

```ts
// src/pages/robots.txt.ts — reuses the configured site
import type { APIRoute } from 'astro';

export const GET: APIRoute = ({ site }) =>
  new Response(
    `User-agent: *\nAllow: /\nDisallow: /account/\nSitemap: ${new URL('sitemap-index.xml', site)}\n`,
    { headers: { 'Content-Type': 'text/plain; charset=utf-8' } },
  );
```

Point robots at **`sitemap-index.xml`**, not `sitemap.xml`; the integration doesn't create the latter.

## 5 · RFC 9457 errors

Static sites have only pages, so give them a real `404.astro` and check the host's status. For on-demand API routes (`export const prerender = false` plus an adapter), return problem documents from endpoints.

*Unexecuted example — written against Astro docs, reviewed 2026-12-06:*

```ts
// src/pages/api/[...path].ts — catch-all for unknown API paths
import type { APIRoute } from 'astro';
export const prerender = false;

const problem = (status: number, code: string, detail: string, next: string) => {
  const requestId = crypto.randomUUID();
  return new Response(JSON.stringify({
    type: `/agents#${code}`, title: code.replaceAll('_', ' '), status, detail,
    instance: `urn:request:${requestId}`, code, retryable: status >= 500,
    next_steps: [{ action: 'read_guidance', description: next, url: '/agents' }],
  }), { status, headers: { 'Content-Type': 'application/problem+json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Request-Id': requestId } });
};

export const ALL: APIRoute = () => problem(404, 'not_found', 'Unknown API route.', 'Read /agents for supported routes.');
```

More specific API routes take precedence over the rest-parameter catch-all, per the route priority rules.

## 6 · OpenAPI and MCP

A static Astro site usually has no write operations. Publish a static `src/pages/openapi.json.ts` only if you serve JSON reads, and say plainly in the agent guide that there is no MCP server. If you add on-demand API routes, describe them in OpenAPI and follow the playbook's [MCP adapter pattern](../02-api-mcp.md), as in the [reference app's adapter](../../examples/reference-app/mcp.mjs): a separate process using the official SDK that calls your documented API.

## 7 · Server-side logging

The middleware docs say middleware runs "at build time for all prerendered pages". **A static Astro site has no request-time server code, so it can't log agent requests itself.** Use host/CDN logs, or an edge function such as the [Worker recipe](static-cloudflare-worker.md).

For on-demand routes, middleware can await the response and log its status. *Unexecuted example — written against Astro docs, reviewed 2026-12-06:*

```ts
// src/middleware.ts
import { defineMiddleware } from 'astro:middleware';
import { declaredFamily } from './lib/http-helpers'; // copy of examples/recipes/shared/http-helpers.mjs

export const onRequest = defineMiddleware(async (context, next) => {
  if (context.isPrerendered) return next(); // build time: nothing to log
  const started = Date.now();
  const requestId = crypto.randomUUID();
  const response = await next();
  const declared = declaredFamily(context.request.headers.get('user-agent'));
  console.log(JSON.stringify({
    event: 'http.completed',
    request_id: requestId,
    route_template: context.routePattern, // e.g. "/api/[...path]"; astro@5.0+
    method: context.request.method,
    status: response.status,
    duration_ms: Date.now() - started,
    client_kind: declared ? 'declared_agent' : 'unknown',
    declared_agent: declared,
    verification: 'unknown', // only from a trusted edge, never a request header
  }));
  response.headers.set('X-Request-Id', requestId);
  return response;
});
```

`response.headers` may be immutable on some responses. If `set` throws, copy the response first (`new Response(response.body, response)`).

## What remains unknown

- Nothing was built. In particular: the `[id].astro` / `[id].md.ts` pair, `set:html` in a JSON-LD script, header mutability in middleware, and your host's `Content-Type` and 404 status for static files.
- Adapter-specific logging destinations and retention.
