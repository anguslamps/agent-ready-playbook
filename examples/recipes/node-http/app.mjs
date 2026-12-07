// Executed recipe fixture: node:http only, no dependencies.
// Tested by test/recipes.test.mjs. Walkthrough: docs/recipes/node-http-express.md.
//
// The request handler has the plain (req, res) signature, so it can be passed to
// http.createServer() or mounted in Express with app.use(handler). The Express
// mount is NOT exercised by the tests (Express is not a dependency).
import http from "node:http";
import { randomUUID } from "node:crypto";
import { pathToFileURL } from "node:url";
import {
  declaredFamily,
  escapeHtml,
  jsonForScript,
  preferredType,
  problemDetails,
} from "../shared/http-helpers.mjs";

export { declaredFamily, jsonForScript, preferredType };

// Synthetic content. Both HTML and Markdown are rendered from these records so the
// two representations cannot drift apart.
export const SAMPLE_GUIDES = [
  {
    slug: "getting-started",
    title: "Getting started with Example Widgets",
    summary: "Install, configure and verify a synthetic widget.",
    updated: "2026-11-30",
    steps: [
      "Download the widget from example.com.",
      "Set the region to example-1.",
      "Open the status page and confirm it reads ready.",
    ],
  },
  {
    slug: "escaping-markup",
    title: "Why </script> must be escaped in JSON-LD",
    summary: "A guide whose title contains markup, to prove escaping works.",
    updated: "2026-12-01",
    steps: [
      "Serialize structured data with JSON.stringify.",
      "Replace <, > and & with Unicode escapes before inlining it.",
    ],
  },
];

const PROBLEMS = {
  not_found: "Check the identifier; list resources at /api/guides.",
  method_not_allowed: "Use GET or HEAD. This fixture is read-only.",
  internal_error:
    "Retry a read later with backoff. Quote the instance value when reporting it.",
};

export function problem(status, code, detail, requestId) {
  return problemDetails({
    status,
    code,
    detail,
    requestId,
    next: PROBLEMS[code],
  });
}

function guideMarkdown(g, origin) {
  return [
    `# ${g.title}`,
    "",
    `> ${g.summary}`,
    "",
    `Updated: ${g.updated}`,
    `Canonical HTML: ${origin}/guides/${g.slug}`,
    "",
    "## Steps",
    "",
    ...g.steps.map((s, i) => `${i + 1}. ${s}`),
    "",
  ].join("\n");
}

function layout({ title, head = "", body }) {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${escapeHtml(title)}</title><link rel="describedby" href="/llms.txt">${head}</head><body><header><a href="/">Example Widgets docs</a> · <a href="/agents">Agent guide</a></header><main>${body}</main></body></html>`;
}

const OPENAPI = {
  openapi: "3.1.0",
  info: { title: "Example Widgets guides (recipe fixture)", version: "1.0.0" },
  paths: {
    "/api/guides": {
      get: {
        operationId: "listGuides",
        summary: "List public guides",
        responses: { 200: { description: "Guide summaries" } },
      },
    },
    "/api/guides/{slug}": {
      get: {
        operationId: "getGuide",
        summary: "Read one public guide",
        parameters: [
          {
            name: "slug",
            in: "path",
            required: true,
            schema: { type: "string" },
          },
        ],
        responses: {
          200: { description: "The guide" },
          404: {
            description: "Unknown slug",
            content: { "application/problem+json": {} },
          },
        },
      },
    },
  },
};

/**
 * @param {object} options
 * @param {string} [options.publicOrigin] Canonical origin for absolute URLs. Configure
 *   it; never derive it from the Host header (host-header injection).
 * @param {() => Array} [options.loadGuides] Content source (injectable for tests).
 * @param {(event: object) => void} [options.log] Structured event sink.
 * @param {(req) => string} [options.verification] Return a verification result that
 *   your *trusted edge* attached. Default: "unknown". Never trust a client header.
 */
export function createHandler({
  publicOrigin,
  loadGuides = () => SAMPLE_GUIDES,
  log = (event) => console.log(JSON.stringify(event)),
  verification = () => "unknown",
} = {}) {
  return function handler(req, res) {
    const requestId = randomUUID();
    const started = performance.now();
    let route = "unmatched";
    let surface = "other";
    let errorCode = null;
    // Fallback is the local socket address, not the client-supplied Host header.
    const origin = publicOrigin || `http://127.0.0.1:${req.socket.localPort}`;
    res.setHeader("X-Request-Id", requestId);
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.on("finish", () => {
      const declared = declaredFamily(req.headers["user-agent"]);
      log({
        event: "http.completed",
        request_id: requestId,
        route_template: route,
        method: ["GET", "HEAD"].includes(req.method) ? req.method : "OTHER",
        status: res.statusCode,
        duration_ms: Math.round(performance.now() - started),
        surface,
        client_kind: declared ? "declared_agent" : "unknown",
        declared_agent: declared,
        verification: verification(req),
        error_code: errorCode,
      });
    });
    const send = (status, type, body, headers = {}) => {
      res.writeHead(status, { "Content-Type": type, ...headers });
      res.end(body);
    };
    const sendProblem = (p, headers = {}) => {
      errorCode = p.code;
      send(
        p.status,
        "application/problem+json; charset=utf-8",
        JSON.stringify(p),
        { "Cache-Control": "no-store", ...headers },
      );
    };
    try {
      const path = new URL(req.url, "http://placeholder").pathname;
      if (!["GET", "HEAD"].includes(req.method)) {
        route = path.startsWith("/api/") ? "/api/*" : "*";
        return sendProblem(
          problem(
            405,
            "method_not_allowed",
            "This resource is read-only.",
            requestId,
          ),
          { Allow: "GET, HEAD" },
        );
      }
      const guides = loadGuides();
      const bySlug = (slug) => guides.find((g) => g.slug === slug);

      if (path === "/robots.txt") {
        route = path;
        surface = "discovery";
        return send(
          200,
          "text/plain; charset=utf-8",
          `# Agent guide: ${origin}/agents\nUser-agent: *\nAllow: /\nDisallow: /account/\nSitemap: ${origin}/sitemap.xml\n`,
        );
      }
      if (path === "/sitemap.xml") {
        route = path;
        surface = "discovery";
        const urls = [
          `<url><loc>${origin}/</loc></url>`,
          ...guides.map(
            (g) =>
              `<url><loc>${origin}/guides/${encodeURIComponent(g.slug)}</loc><lastmod>${g.updated}</lastmod></url>`,
          ),
        ];
        return send(
          200,
          "application/xml; charset=utf-8",
          `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls.join("")}</urlset>\n`,
        );
      }
      if (path === "/llms.txt") {
        route = path;
        surface = "discovery";
        return send(
          200,
          "text/plain; charset=utf-8",
          [
            "# Example Widgets docs",
            "",
            "> Synthetic recipe fixture. Every guide is also available as Markdown.",
            "",
            "## Guides",
            ...guides.map(
              (g) =>
                `- [${g.title}](${origin}/guides/${g.slug}.md): ${g.summary}`,
            ),
            "",
            "## Interfaces",
            `- [Agent guide](${origin}/agents)`,
            `- [OpenAPI](${origin}/openapi.json)`,
            "",
          ].join("\n"),
        );
      }
      if (path === "/openapi.json") {
        route = path;
        surface = "discovery";
        return send(
          200,
          "application/json; charset=utf-8",
          JSON.stringify({ ...OPENAPI, servers: [{ url: origin }] }),
        );
      }
      if (path === "/agents") {
        route = path;
        surface = "html";
        const errors = Object.entries(PROBLEMS)
          .map(
            ([code, next]) =>
              `<dt id="${code}">${code}</dt><dd>${escapeHtml(next)}</dd>`,
          )
          .join("");
        return send(
          200,
          "text/html; charset=utf-8",
          layout({
            title: "Agent guide",
            body: `<h1>Agent guide</h1><p>Read-only public documentation. No authentication. HTML pages negotiate <code>text/markdown</code> via <code>Accept</code>, and every guide has a <code>.md</code> URL.</p><p><a href="/openapi.json">OpenAPI 3.1</a> · <a href="/api/guides">JSON list</a> · <a href="/llms.txt">llms.txt</a></p><p>No MCP server is offered by this fixture. See the playbook's reference app for the adapter pattern.</p><h2 id="errors">Errors</h2><p>Errors are <code>application/problem+json</code> (RFC 9457).</p><dl>${errors}</dl><h2>Logging</h2><p>Route template, status, timing and a self-declared client family. Raw User-Agent, query strings and bodies are not logged. Self-declared identity is not verified.</p>`,
          }),
        );
      }
      if (path === "/api/guides") {
        route = path;
        surface = "api";
        return send(
          200,
          "application/json; charset=utf-8",
          JSON.stringify({
            guides: guides.map(({ slug, title, summary, updated }) => ({
              slug,
              title,
              summary,
              updated,
            })),
          }),
        );
      }
      const api = path.match(/^\/api\/guides\/([a-z0-9-]+)$/);
      if (api) {
        route = "/api/guides/:slug";
        surface = "api";
        const g = bySlug(api[1]);
        if (!g)
          return sendProblem(
            problem(404, "not_found", "No guide has that slug.", requestId),
          );
        return send(200, "application/json; charset=utf-8", JSON.stringify(g));
      }
      if (path.startsWith("/api/")) {
        route = "/api/*";
        surface = "api";
        return sendProblem(
          problem(404, "not_found", "Unknown API route.", requestId),
        );
      }
      if (path === "/") {
        route = "/";
        surface = "html";
        return send(
          200,
          "text/html; charset=utf-8",
          layout({
            title: "Example Widgets docs",
            body: `<h1>Example Widgets docs</h1><p>Synthetic guides, readable without JavaScript.</p><ul>${guides.map((g) => `<li><a href="/guides/${encodeURIComponent(g.slug)}">${escapeHtml(g.title)}</a> — ${escapeHtml(g.summary)}</li>`).join("")}</ul>`,
          }),
        );
      }
      const md = path.match(/^\/guides\/([a-z0-9-]+)\.md$/);
      const page = path.match(/^\/guides\/([a-z0-9-]+)$/);
      if (md || page) {
        route = md ? "/guides/:slug.md" : "/guides/:slug";
        const g = bySlug((md || page)[1]);
        const wantsMarkdown =
          Boolean(md) ||
          preferredType(req.headers.accept, ["text/html", "text/markdown"]) ===
            "text/markdown";
        // One URL, two representations: caches must key on Accept.
        if (page) res.setHeader("Vary", "Accept");
        if (!g) {
          surface = wantsMarkdown ? "markdown" : "html";
          errorCode = "not_found";
          return wantsMarkdown
            ? send(
                404,
                "text/markdown; charset=utf-8",
                "# Not found\n\nSee /llms.txt for the guide list.\n",
              )
            : send(
                404,
                "text/html; charset=utf-8",
                layout({
                  title: "Guide not found",
                  body: `<h1>Guide not found</h1><p>No guide has that address. <a href="/">Browse all guides</a>.</p>`,
                }),
              );
        }
        const htmlUrl = `/guides/${encodeURIComponent(g.slug)}`;
        const mdUrl = `${htmlUrl}.md`;
        if (wantsMarkdown) {
          surface = "markdown";
          return send(
            200,
            "text/markdown; charset=utf-8",
            guideMarkdown(g, origin),
            {
              Link: `<${origin}${htmlUrl}>; rel="canonical"`,
            },
          );
        }
        surface = "html";
        const jsonLd = {
          "@context": "https://schema.org",
          "@type": "TechArticle",
          headline: g.title,
          description: g.summary,
          dateModified: g.updated,
          url: `${origin}${htmlUrl}`,
        };
        return send(
          200,
          "text/html; charset=utf-8",
          layout({
            title: g.title,
            head: `<link rel="canonical" href="${origin}${htmlUrl}"><link rel="alternate" type="text/markdown" href="${mdUrl}"><script type="application/ld+json">${jsonForScript(jsonLd)}</script>`,
            body: `<article><h1>${escapeHtml(g.title)}</h1><p>${escapeHtml(g.summary)}</p><p>Updated <time datetime="${g.updated}">${g.updated}</time></p><h2>Steps</h2><ol>${g.steps.map((s) => `<li>${escapeHtml(s)}</li>`).join("")}</ol><p><a href="${mdUrl}">Markdown version</a> · <a href="/api/guides/${encodeURIComponent(g.slug)}">JSON</a></p></article>`,
          }),
          { Link: `<${mdUrl}>; rel="alternate"; type="text/markdown"` },
        );
      }
      surface = "html";
      errorCode = "not_found";
      return send(
        404,
        "text/html; charset=utf-8",
        layout({
          title: "Not found",
          body: `<h1>Not found</h1><p><a href="/">Browse all guides</a> or read the <a href="/agents">agent guide</a>.</p>`,
        }),
      );
    } catch {
      // Never echo the exception: it can contain paths, SQL or secrets.
      return sendProblem(
        problem(
          500,
          "internal_error",
          "The request could not be completed.",
          requestId,
        ),
      );
    }
  };
}

export function createRecipeServer(options) {
  const server = http.createServer(createHandler(options));
  server.requestTimeout = 10000;
  return server;
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const port = Number(process.env.PORT || 3001);
  const server = createRecipeServer({
    publicOrigin: process.env.PUBLIC_ORIGIN || `http://127.0.0.1:${port}`,
  });
  server.listen(port, "127.0.0.1", () =>
    console.log(`Recipe fixture: http://127.0.0.1:${port} (local-only)`),
  );
}
