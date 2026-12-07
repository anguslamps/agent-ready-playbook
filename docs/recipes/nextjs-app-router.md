# Recipe · Next.js App Router

**Status: unexecuted.** Every snippet here was written against the official Next.js docs for **v16.x**, reviewed 2026-12-06, and none was run in this repository. Pin your version, then port the assertions from [`test/recipes.test.mjs`](../../test/recipes.test.mjs) to your app. They work against any origin.

Docs used: [Server and Client Components](https://nextjs.org/docs/app/getting-started/server-and-client-components) · [loading.js and streaming status codes](https://nextjs.org/docs/app/api-reference/file-conventions/loading) · [generateMetadata (alternates, streaming metadata)](https://nextjs.org/docs/app/api-reference/functions/generate-metadata) · [JSON-LD guide](https://nextjs.org/docs/app/guides/json-ld) · [route.js](https://nextjs.org/docs/app/api-reference/file-conventions/route) · [robots](https://nextjs.org/docs/app/api-reference/file-conventions/metadata/robots) · [sitemap](https://nextjs.org/docs/app/api-reference/file-conventions/metadata/sitemap) · [proxy.js](https://nextjs.org/docs/app/api-reference/file-conventions/proxy)

The snippets assume a shared data module, `lib/guides.ts`, with `getGuide(slug)`, `listGuides()` and `toMarkdown(guide)`, plus `SITE_URL`, a configured constant such as `https://docs.example.com`.

## 1 · HTML before JavaScript

Fetch public data in **Server Components** (the default) so it's in the HTML. Traps specific to the App Router:

| Trap | Effect for a fetch-only client | Fix |
|---|---|---|
| Data fetched in a `'use client'` component's `useEffect` | Fallback text only | Fetch in the Server Component and pass props down |
| `next/dynamic(..., { ssr: false })` for content | Nothing rendered server-side | Use it only for browser-only widgets |
| `useSearchParams()` in a client component | Rendering is client-side up to the nearest `<Suspense>` boundary | Read `searchParams` in the page (server) instead |
| `loading.js` / `<Suspense>` around the main content | The fallback is sent first; the real content arrives later in the same response, in hidden markup that an inline script swaps in | Keep the primary answer outside Suspense, or test that streamed content is present and parseable |
| Calling `notFound()` after streaming starts | **Status is already `200`**. Next adds `<meta name="robots" content="noindex">`, but the status code stays `200` | Check existence before any Suspense fallback renders, or in `proxy.ts` (see the loading.js docs) |
| Dynamic `generateMetadata` | For clients not on the "HTML-limited bots" User-Agent list, metadata (including `<link rel="alternate">`) **can be appended to `<body>`** instead of `<head>` | Use static `metadata` where possible, or set `htmlLimitedBots: /.*/` in `next.config` to always block on metadata |

*Unexecuted example — written against Next.js 16 docs, reviewed 2026-12-06:*

```tsx
// app/guides/[slug]/page.tsx — Server Component; no 'use client'
import { notFound } from 'next/navigation'
import type { Metadata } from 'next'
import { getGuide, SITE_URL } from '@/lib/guides'

export async function generateMetadata(
  { params }: { params: Promise<{ slug: string }> }
): Promise<Metadata> {
  const { slug } = await params
  const guide = await getGuide(slug)
  if (!guide) return {}
  return {
    title: guide.title,
    description: guide.summary,
    alternates: {
      canonical: `${SITE_URL}/guides/${slug}`,
      // The docs' example key is 'application/rss+xml'; any MIME key renders
      // <link rel="alternate" type="..."> — verify in your rendered <head>.
      types: { 'text/markdown': `${SITE_URL}/guides/${slug}.md` },
    },
  }
}

export default async function Page({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const guide = await getGuide(slug) // before any Suspense boundary → real 404
  if (!guide) notFound()
  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'TechArticle',
    headline: guide.title,
    description: guide.summary,
    dateModified: guide.updated,
    url: `${SITE_URL}/guides/${slug}`,
  }
  return (
    <article>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, '\\u003c') }}
      />
      <h1>{guide.title}</h1>
      <p>{guide.summary}</p>
      <ol>{guide.steps.map((s) => <li key={s}>{s}</li>)}</ol>
      <a href={`/guides/${slug}.md`}>Markdown version</a>
    </article>
  )
}
```

## 2 · llms.txt and Markdown alternates

A Route Handler can live in a folder whose name has a dot; the docs' own example is `app/rss.xml/route.ts`. Use the same pattern for `app/llms.txt/route.ts`.

For per-guide Markdown, a dynamic segment named `[slug].md` is **not** a documented pattern. Use a separate path and rewrite to it. *Unexecuted example — written against Next.js 16 docs, reviewed 2026-12-06:*

```ts
// app/md/guides/[slug]/route.ts — Markdown representation
import { getGuide, toMarkdown } from '@/lib/guides'

export async function GET(_req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const guide = await getGuide(slug)
  if (!guide) return new Response('# Not found\n', { status: 404, headers: { 'Content-Type': 'text/markdown; charset=utf-8' } })
  return new Response(toMarkdown(guide), {
    headers: { 'Content-Type': 'text/markdown; charset=utf-8', Vary: 'Accept' },
  })
}
```

```ts
// proxy.ts — Next 16 renamed middleware.ts to proxy.ts; runs on Node.js by default
import { NextResponse, type NextRequest } from 'next/server'

export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl
  const md = pathname.match(/^\/guides\/([a-z0-9-]+)\.md$/)
  const page = pathname.match(/^\/guides\/([a-z0-9-]+)$/)
  const accept = request.headers.get('accept') ?? ''
  // Replace with an RFC 9110 q-value parser (see examples/recipes/shared/http-helpers.mjs).
  const prefersMarkdown = /\btext\/markdown\b/.test(accept) && !/\btext\/html\b/.test(accept)
  if (md || (page && prefersMarkdown)) {
    return NextResponse.rewrite(new URL(`/md/guides/${(md ?? page)![1]}`, request.url))
  }
  if (page) {
    const response = NextResponse.next()
    response.headers.set('Vary', 'Accept')
    return response
  }
}

export const config = { matcher: ['/guides/:path*'] }
```

Check that the CDN in front of Next keys its cache on `Accept` for `/guides/*`. If it doesn't, drop negotiation and keep the `.md` URLs.

## 3 · JSON-LD

See the page above. It follows the official guide, which recommends a native `<script>` (not `next/script`) and replacing `<` with `<`. Escaping `>` and `&` as well, as the executed fixture does, costs nothing.

## 4 · robots.txt and sitemap

*Unexecuted example — written against Next.js 16 docs, reviewed 2026-12-06:*

```ts
// app/robots.ts
import type { MetadataRoute } from 'next'
import { SITE_URL } from '@/lib/guides'

export default function robots(): MetadataRoute.Robots {
  return {
    rules: { userAgent: '*', allow: '/', disallow: '/account/' },
    sitemap: `${SITE_URL}/sitemap.xml`,
  }
}
```

```ts
// app/sitemap.ts
import type { MetadataRoute } from 'next'
import { listGuides, SITE_URL } from '@/lib/guides'

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const guides = await listGuides()
  return [
    { url: SITE_URL },
    ...guides.map((g) => ({ url: `${SITE_URL}/guides/${g.slug}`, lastModified: g.updated })),
  ]
}
```

Both are cached Route Handlers by default unless they use request-time APIs. With Cache Components enabled, `new Date()` or uncached fetches make the sitemap dynamic; `next build` shows this as `ƒ` instead of `○`. Use real content dates, not `new Date()`.

## 5 · RFC 9457 errors

Route Handlers return Web `Response`s, so a helper is enough. *Unexecuted example — written against Next.js 16 docs, reviewed 2026-12-06:*

```ts
// lib/problem.ts
export function problem(status: number, code: string, detail: string, next: string) {
  const requestId = crypto.randomUUID()
  return new Response(
    JSON.stringify({
      type: `/agents#${code}`, title: code.replaceAll('_', ' '), status, detail,
      instance: `urn:request:${requestId}`, code, retryable: status >= 500,
      next_steps: [{ action: 'read_guidance', description: next, url: '/agents' }],
    }),
    { status, headers: { 'Content-Type': 'application/problem+json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Request-Id': requestId } },
  )
}

// app/api/guides/[slug]/route.ts
export async function GET(_req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  try {
    const guide = await getGuide(slug)
    return guide ? Response.json(guide) : problem(404, 'not_found', 'No guide has that slug.', 'List guides at /api/guides.')
  } catch {
    return problem(500, 'internal_error', 'The request could not be completed.', 'Retry a read later with backoff.')
  }
}
```

If `OPTIONS` isn't defined, Next implements it automatically from the exported methods, per the route.js docs. The docs don't say what an unexported method returns; this recipe hasn't checked whether it's a `405` or whether its body is a problem document. If clients need problem details for unsupported methods, export a handler that returns `problem(405, ...)` with an `Allow` header. Pages keep `not-found.tsx` and return a real `404` (see the streaming trap above).

## 6 · OpenAPI and MCP

Serve `app/openapi.json/route.ts` from a checked-in or generated document. Keep it in sync by testing real routes against it.

For MCP, the playbook's [pattern](../02-api-mcp.md) is a thin adapter over the documented API, built with the official SDK, as in the [reference app's stdio adapter](../../examples/reference-app/mcp.mjs). Run that kind of process against your Next API rather than calling internal functions with a service token. Hosting a remote MCP endpoint inside Next is possible with the SDK's Streamable HTTP transport, but this recipe doesn't cover it. Follow the SDK docs for the version you pin, and the [MCP authorization spec](https://modelcontextprotocol.io/specification/latest/basic/authorization).

## 7 · Server-side logging

`proxy.ts` sees the request before rendering, but **not the final status**. Two options:

- Log request-side fields (route class, declared family) in `proxy.ts`, use `event.waitUntil()` for anything asynchronous, and join them to your platform's request logs by request ID for the status.
- Log the full event in each Route Handler, which knows the status, and use `instrumentation.ts`'s `onRequestError` for render failures.

*Unexecuted example — written against Next.js 16 docs, reviewed 2026-12-06:*

```ts
// proxy.ts (logging part) — merge with the rewrite logic above
import { NextResponse, type NextRequest } from 'next/server'
import { declaredFamily } from '@/lib/http-helpers' // copy of examples/recipes/shared/http-helpers.mjs

export function proxy(request: NextRequest) {
  const requestId = crypto.randomUUID()
  const headers = new Headers(request.headers)
  headers.set('x-request-id', requestId) // available to handlers via headers()
  const declared = declaredFamily(request.headers.get('user-agent'))
  console.log(JSON.stringify({
    event: 'http.received',
    request_id: requestId,
    path_class: request.nextUrl.pathname.startsWith('/api/') ? 'api' : 'page',
    method: request.method,
    client_kind: declared ? 'declared_agent' : 'unknown',
    declared_agent: declared,
    verification: 'unknown', // only from a trusted edge, never a request header
  }))
  const response = NextResponse.next({ request: { headers } })
  response.headers.set('X-Request-Id', requestId)
  return response
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'],
}
```

Without a matcher, Proxy also runs for `_next/static` and image requests. Next's bot detection for streaming metadata uses its own User-Agent list; that list is not a verification signal.

## What remains unknown

- None of this was built or run. In particular: whether `alternates.types` with `text/markdown` renders the expected `<link>`, how `Vary` set in Proxy combines with Next's own `Vary` values, and whether your host's cache honours it.
- Streaming behaviour depends on Cache Components and on which data each layout reads. Test the deployed HTML for each route type.
- Platform log retention and where `console.log` from Proxy ends up depend on your host.
