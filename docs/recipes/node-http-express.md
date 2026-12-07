# Recipe · node:http and Express

**Status: executed for node:http.** [`examples/recipes/node-http/app.mjs`](../../examples/recipes/node-http/app.mjs) is a dependency-free fixture. [`test/recipes.test.mjs`](../../test/recipes.test.mjs) starts it on `127.0.0.1` and checks every layer over real HTTP. The **Express** snippets below are **unexecuted**: Express is not a dependency of this repository. Reviewed 2026-12-06 against Node.js 22/24 and the [Express 5 API reference](https://expressjs.com/en/5x/api.html).

```sh
node examples/recipes/node-http/app.mjs          # http://127.0.0.1:3001
PUBLIC_ORIGIN=https://docs.example.com PORT=3001 node examples/recipes/node-http/app.mjs
```

The handler has the plain `(req, res)` signature. You can pass it to `http.createServer()` or mount it in Express unchanged.

## 1 · HTML before JavaScript

Render the page on the server, as a string or with a template engine. The fixture's guide page sends the title, summary, date and steps as HTML, and it has no `<script>` except JSON-LD. Traps to watch for in Node apps:

- **SPA catch-all routes.** `app.get('*', sendIndexHtml)` returns `200` with an empty shell for every URL, including `/robots.txt` and missing pages. Register discovery routes and real pages first, and return a real `404` for unknown pages. The fixture tests this with `/guides/does-not-exist`.
- **Escape every interpolation.** The fixture's `escapeHtml` covers text and attributes. One of the guides has `</script>` in its title so the tests can prove escaping works.
- **Status codes.** Set the status before sending the body. A branded "not found" page must still be a `404`.

## 2 · llms.txt and Markdown alternates

The fixture renders HTML and Markdown from the same record (`SAMPLE_GUIDES`) and exposes Markdown in three ways:

| Mechanism | Fixture behaviour |
|---|---|
| Separate URL | `GET /guides/:slug.md` → `text/markdown; charset=utf-8`, plus `Link: <…/guides/:slug>; rel="canonical"` |
| HTML hint | `<link rel="alternate" type="text/markdown" href="/guides/:slug.md">` in `<head>` and as a `Link` response header |
| Negotiation | `GET /guides/:slug` with `Accept: text/markdown` → Markdown. Both representations send `Vary: Accept`; `*/*` gets HTML |

`preferredType()` in [`http-helpers.mjs`](../../examples/recipes/shared/http-helpers.mjs) implements RFC 9110 q-values and specificity. It has its own unit test. `/llms.txt` links to the `.md` URLs, the agent guide and OpenAPI.

Express equivalent. *Unexecuted example — written against Express 5 docs, reviewed 2026-12-06:*

```js
// Express's req.accepts() returns the best match from your list, or false.
app.get("/guides/:slug", (req, res, next) => {
  const guide = findGuide(req.params.slug);
  if (!guide) return next(); // falls through to your 404 handler
  res.vary("Accept");
  if (req.accepts(["text/html", "text/markdown"]) === "text/markdown")
    return res.type("text/markdown; charset=utf-8").send(toMarkdown(guide));
  res.links({ alternate: `/guides/${guide.slug}.md` }); // add type= yourself if you need it
  res.type("html").send(renderGuide(guide));
});
```

Check that `req.accepts` with `Accept: */*` returns `text/html` in your Express version. The fixture's own helper is tested for this case.

## 3 · JSON-LD

Build the object from the same record and inline it with `jsonForScript()`. That function escapes `<`, `>` and `&` as `<`, `>` and `&`, so the content cannot close the `<script>` element, and the result is still valid JSON. The tests parse the block, check that `headline` equals the visible `<h1>`, and check the escaped title round-trips.

## 4 · robots.txt and sitemap

Plain routes: `text/plain` for robots, `application/xml` for the sitemap, with `<lastmod>` taken from each record's update date. Absolute URLs come from the `publicOrigin` option. One test sends `Host: attacker.example` and checks the value is not reflected. In Express, register these routes before any static or SPA fallback.

## 5 · RFC 9457 errors

Machine routes (`/api/*`) and unsupported methods return `application/problem+json` with `Cache-Control: no-store`. The body's `status` matches the HTTP status, and `instance` matches `X-Request-Id`. `type` points at `/agents#<code>`, and the agent guide has that anchor. Unexpected exceptions become a generic `500` that never echoes the error message; a test checks that a synthetic secret in the exception does not leak. HTML routes return HTML error pages with the correct status.

Express equivalent. *Unexecuted example — written against Express 5 docs, reviewed 2026-12-06.* Express 5 forwards rejected promises from async handlers to error middleware:

```js
import { problemDetails } from "./examples/recipes/shared/http-helpers.mjs";

class Problem extends Error {
  constructor(status, code, detail) {
    super(detail);
    Object.assign(this, { status, code });
  }
}

app.use("/api", (req, res, next) =>
  next(new Problem(404, "not_found", "Unknown API route.")),
);

// Error middleware has four parameters; register it last.
app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);
  const known = err instanceof Problem;
  const status = known ? err.status : 500;
  const code = known ? err.code : "internal_error";
  const detail = known ? err.message : "The request could not be completed.";
  res.locals.errorCode = code;
  res
    .status(status)
    .set("Cache-Control", "no-store")
    .type("application/problem+json")
    .send(
      JSON.stringify(
        problemDetails({
          status,
          code,
          detail,
          requestId: res.get("X-Request-Id"),
          next: "Read /agents#" + code,
        }),
      ),
    );
});
```

## 6 · OpenAPI and MCP

The fixture serves a small OpenAPI 3.1 document at `/openapi.json` for its read API (`/api/guides`, `/api/guides/:slug`). In a real Express app, generate it from your validation schemas if your toolchain can. Then test the schema against the routes, not just its syntax.

For MCP, follow the [reference app's adapter](../../examples/reference-app/mcp.mjs): a separate process that uses the official SDK and calls the documented HTTP API as the caller. Don't mount a second, more privileged code path inside Express. The reference app's tests show the API and MCP returning the same result. This fixture is read-only documentation, so its agent guide says it offers no MCP server. See [02 · API + MCP](../02-api-mcp.md).

## 7 · Server-side logging

The fixture registers `res.on("finish")` once per request and emits one event with the route template, method, status, duration, surface (html, markdown, api or discovery), declared family, verification and error code.

- `declaredFamily()` matches a short allowlist of User-Agent **prefixes**. Unknown values become `null`. A test checks that `"NotARealPattern ExampleAgent/9"` does not match. The raw User-Agent is never logged.
- `verification` comes from an injectable function that defaults to `"unknown"`. Wire it only to metadata your edge sets after stripping client copies. The test sends `X-Verified-Bot: true` and `CF-Verified-Bot: true` and checks they are ignored.
- No query strings, bodies, tokens or IP addresses are logged.

Express equivalent. *Unexecuted example — written against Express 5 docs, reviewed 2026-12-06.* `req.route` is set by the router once a route matches; it is undefined for unmatched requests:

```js
import { randomUUID } from "node:crypto";
import { declaredFamily } from "./examples/recipes/shared/http-helpers.mjs";

app.use((req, res, next) => {
  const started = performance.now();
  res.set("X-Request-Id", randomUUID());
  res.on("finish", () => {
    const declared = declaredFamily(req.get("user-agent"));
    logger.info({
      event: "http.completed",
      request_id: res.get("X-Request-Id"),
      route_template: req.route ? req.baseUrl + req.route.path : "unmatched",
      method: req.method,
      status: res.statusCode,
      duration_ms: Math.round(performance.now() - started),
      client_kind: declared ? "declared_agent" : "unknown",
      declared_agent: declared,
      verification: "unknown",
      error_code: res.locals.errorCode ?? null,
    });
  });
  next();
});
```

Don't use `morgan`'s default formats as your agent log. They include the raw URL (with the query string) and the raw User-Agent.

## Mount the tested handler in Express

*Unexecuted example — written against Express 5 docs, reviewed 2026-12-06:*

```js
import express from "express";
import { createHandler } from "./examples/recipes/node-http/app.mjs";

const app = express();
app.disable("x-powered-by");
app.use(createHandler({ publicOrigin: "https://docs.example.com" }));
app.listen(3001, "127.0.0.1");
```

## What remains unknown

- Express behaviour (`req.accepts`, `req.route`, error middleware ordering) was not run here. Pin your version and port the fixture's tests to your app.
- The fixture has no authentication, no writes and no caching layer. For writes, idempotency and auth errors, see the [reference app](../../examples/reference-app/README.md).
- The tests don't check CDN behaviour for `Vary: Accept`. Test it on your own edge.
