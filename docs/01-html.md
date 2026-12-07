# 01 · Useful HTML before JavaScript

## The actual requirement

A plain HTTP client should retrieve the information needed to understand a public resource: its name, purpose, current public content, useful links and available next actions. Returning `200 text/html` with an empty application root is not enough. Putting the answer inside an inline hydration script is not equivalent to readable HTML.

This requirement serves fetch-only agents. Browser agents are a separate audience: semantic controls, labels, focus order and stable layouts still matter. JavaScript can enhance the experience; it should not be the only way to read a public page.

## Diagnose before choosing a framework strategy

Fetch a list page, a detail page and a search/result page. Save status, content type, final URL and body. Strip script/style/template content and inspect the remainder. Check that the exact public title, result and navigation are present—not just a brand name in a footer. Inspect CSS-hidden content and streamed fallback states in a no-JavaScript browser as well.

```sh
curl -i --max-time 15 -H 'Accept: text/html' https://example.com/products/widget
```

A client component is not automatically a failure: some frameworks pre-render client components. Conversely, server rendering does not guarantee useful output if data is fetched only after hydration. Test deployed responses rather than naming the framework as proof.

A login page is the correct anonymous response for private content. For authenticated machine retrieval, expose a scoped API or an explicitly supported authenticated HTML view. Do not copy private content into public fallback HTML, metadata, sitemaps or hydration payloads.

## Pick the least expensive suitable approach

| Approach | Fits | Trade-off |
|---|---|---|
| Static HTML / static generation | Brochures, docs, stable catalogs | Rebuild/invalidation for changed content |
| Server-rendered HTML | Dynamic public lists and details | Server cost, cache design, upstream failures |
| Progressive enhancement | Forms and modest interactions | Both HTML and API paths need consistent validation |
| Snapshot/export read view | Existing client-heavy app | Must remain canonical and fresh, not a stale shadow site |

Use the framework you already have. With Next.js, server components can fetch public data and render it into HTML while interactive islands remain client-side. With an SPA, add a real read route or suitable pre-rendering rather than just a `<noscript>` apology. An alternate Markdown/JSON representation can help agents, but does not replace requested HTML.

## Content and navigation contract

- Use `<main>`, meaningful headings, lists/tables and anchors with real `href` values.
- Include resource IDs/permalinks and sensible empty, loading, error and not-found states.
- Use labeled native form controls. A `div` with a click handler is a poor contract.
- Provide pagination links or stable cursor URLs for public results. Infinite scrolling alone is not navigation.
- Keep canonical URLs, language and update dates accurate. Don't expose a large JSON-LD blob as a substitute for the visible answer.
- Return the right HTTP status. A branded “not found” page with status 200 misleads clients.

For long-running generation, render the job identity/status and link to a status resource. Avoid a page that stays on “Loading…” forever when scripts are absent. An agent should be able to distinguish empty content from a failed fetch.

## Cache and representation correctness

Cache public HTML according to its freshness requirements. Never share-cache personalized responses. If one URL negotiates HTML versus Markdown/JSON using `Accept`, configure the appropriate `Vary: Accept` behavior across the CDN; separate URLs may be simpler. Make invalidation and canonical relationships explicit so agents don't receive yesterday's availability or another user's output.

Do not change content merely because a request claims to be an agent. The public facts should agree across representations. There may be legitimate differences in presentation and authorization, but not contradictory product state.

## Failure modes to look for

1. `200` with only an app shell, spinner or hydration data.
2. Useful home page but empty detail/search routes.
3. Text exists in source but CSS hides it until a script runs.
4. Content renders, but all navigation is JavaScript-only.
5. Stale pre-rendered prices/status disagree with the API.
6. Edge challenge requires JavaScript before any public content can be read.
7. Static fallback accidentally includes private data.

## Acceptance evidence

In local/staging fixtures, assert a known public item title/body and next-page link exist outside script/style nodes. Assert a missing item returns 404. Fetch anonymously and as a permitted user where relevant, verifying separation. Open representative pages with JavaScript disabled and complete a read/navigation journey. Treat raw HTML inspection and browser verification as separate pieces of evidence.

The repository checker only observes text/headings/links; it cannot judge whether the answer is correct or CSS-visible. Product-specific content assertions belong in your own tests.

## Sources and status

- [Next.js: server and client components](https://nextjs.org/docs/app/getting-started/server-and-client-components): framework behavior; verify against your installed version.
- [HTML standard](https://html.spec.whatwg.org/multipage/): native document/form semantics.
- [HTTP semantics, RFC 9110](https://www.rfc-editor.org/rfc/rfc9110.html): statuses and representation negotiation.
- [Chrome Lighthouse agent auditing](https://developer.chrome.com/docs/devtools/agents/use-cases/lighthouse-audit): complementary browser checks.

The acceptance criteria above are this project's engineering recommendations, not a standards-body definition of readiness.
