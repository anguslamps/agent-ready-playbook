import http from "node:http";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const openapi = JSON.parse(
  readFileSync(new URL("./openapi.json", import.meta.url), "utf8"),
);
const escape = (s) =>
  String(s).replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
const page = (title, body) =>
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${escape(title)}</title><link rel="describedby" href="/llms.txt"></head><body><header><a href="/">Notebook</a> · <a href="/agents">Agent guide</a></header><main><h1>${escape(title)}</h1>${body}</main></body></html>`;
class Failure extends Error {
  constructor(status, code, detail, next, extras = {}) {
    super(detail);
    Object.assign(this, { status, code, next, extras });
  }
}
function readBody(req) {
  return new Promise((resolve, reject) => {
    let bytes = 0;
    const chunks = [];
    req.on("data", (chunk) => {
      bytes += chunk.length;
      if (bytes <= 16384) chunks.push(chunk);
    });
    req.on("end", () =>
      bytes > 16384
        ? reject(
            new Failure(
              413,
              "body_too_large",
              "Request exceeds 16 KiB.",
              "Send a smaller request.",
            ),
          )
        : resolve(Buffer.concat(chunks).toString("utf8")),
    );
    req.on("error", reject);
  });
}
export function createApp({
  writeToken = "",
  readToken = "",
  log = (event) => console.log(JSON.stringify(event)),
} = {}) {
  if (writeToken && writeToken === readToken)
    throw new Error("Demo read/write tokens must be different.");
  const items = new Map([
    [
      "welcome",
      {
        id: "welcome",
        title: "Welcome, agents",
        body: "This item is readable without JavaScript.",
      },
    ],
  ]);
  const receipts = new Map();
  const server = http.createServer(async (req, res) => {
    const requestId = randomUUID();
    const started = performance.now();
    let route = "unmatched";
    let errorCode = null;
    res.setHeader("X-Request-Id", requestId);
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader(
      "Content-Security-Policy",
      "default-src 'none'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
    );
    res.on("finish", () => {
      const ua = req.headers["user-agent"] || "";
      const declared = ua.startsWith("agent-ready-audit/")
        ? "agent-ready-audit"
        : ua.startsWith("agent-ready-reference-mcp/")
          ? "reference-mcp"
          : null;
      log({
        event: "http.completed",
        request_id: requestId,
        route_template: route,
        method: ["GET", "POST"].includes(req.method) ? req.method : "OTHER",
        status: res.statusCode,
        duration_ms: Math.round(performance.now() - started),
        client_kind: declared ? "declared_agent" : "unknown",
        declared_agent: declared,
        verification: "unknown",
        error_code: errorCode,
      });
    });
    const send = (status, type, body) => {
      res.writeHead(status, { "Content-Type": type });
      res.end(body);
    };
    const json = (status, data) =>
      send(status, "application/json; charset=utf-8", JSON.stringify(data));
    let htmlWrite = false;
    try {
      const origin = `http://127.0.0.1:${server.address().port}`;
      const url = new URL(req.url, origin);
      const path = url.pathname;
      const method = (expected) => {
        if (!expected.includes(req.method)) {
          res.setHeader("Allow", expected.join(", "));
          throw new Failure(
            405,
            "method_not_allowed",
            "Unsupported HTTP method.",
            `Use ${expected.join(" or ")}.`,
          );
        }
      };
      const get = () => method(["GET"]);
      if (path === "/robots.txt") {
        route = path;
        get();
        return send(
          200,
          "text/plain; charset=utf-8",
          `# Guide: ${origin}/agents\nUser-agent: *\nAllow: /\nSitemap: ${origin}/sitemap.xml\n`,
        );
      }
      if (path === "/llms.txt") {
        route = path;
        get();
        return send(
          200,
          "text/plain; charset=utf-8",
          `# Reference Notebook\n\n> Local educational product; memory resets on restart.\n\n## Interfaces\n- [Agent guide](${origin}/agents)\n- [OpenAPI](${origin}/openapi.json)\n- [Public items](${origin}/api/items)\n`,
        );
      }
      if (path === "/sitemap.xml") {
        route = path;
        get();
        return send(
          200,
          "application/xml; charset=utf-8",
          `<?xml version="1.0"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>${origin}/</loc></url><url><loc>${origin}/agents</loc></url></urlset>`,
        );
      }
      if (path === "/openapi.json") {
        route = path;
        get();
        return json(200, { ...openapi, servers: [{ url: origin }] });
      }
      if (path === "/agents") {
        route = path;
        get();
        return send(
          200,
          "text/html; charset=utf-8",
          page(
            "Agent guide",
            `<p>This is a local-only example, not a hosted service. Public reads need no credentials. All notebook items are public.</p><p><a href="/openapi.json">OpenAPI 3.1 schema</a> · <a href="/api/items">JSON list</a></p><p>GET /api/items lists items; GET /api/items/:id reads one. POST /api/items creates a public item with title and body, a bearer token with items:write, and an Idempotency-Key header.</p><h2 id="errors">Errors and recovery</h2><p>401: configure a valid demo token. 403: use the demo write token. 409: retrieve the prior result or deliberately choose a new key. 422: correct the fields. Idempotency lasts only until restart and is bounded to 200 receipts. Maximum 100 items.</p><p>MCP: run npm run mcp from the cloned repository. Set DEMO_API_URL to this origin and DEMO_TOKEN to an optional write token. Tools: list_items, get_item, create_item. Stdio; tested SDK protocol 2025-11-25. There is no remote /mcp endpoint or OAuth server in this example.</p><p>Server events include route template, status, timing, request ID and a bounded self-declared client family. No credentials or bodies are logged. Bot identity is not verified. See the repository for production guidance.</p>`,
          ),
        );
      }
      if (path === "/" || path === "/items") {
        route = path;
        if (req.method === "GET")
          return send(
            200,
            "text/html; charset=utf-8",
            page(
              "Public notebook",
              `<p>A tiny product readable without JavaScript. All items are public; use synthetic data only.</p><ul>${[...items.values()].map((i) => `<li><a href="/items/${encodeURIComponent(i.id)}">${escape(i.title)}</a></li>`).join("")}</ul><h2>Create a public item</h2><p>Local demo writes require the configured write token. No production credentials.</p><form method="post" action="/items"><label>Title <input name="title" required maxlength="120"></label><label>Body <textarea name="body" required maxlength="2000"></textarea></label><label>Demo token <input name="token" type="password" required autocomplete="off"></label><input name="key" type="hidden" value="${randomUUID()}"><button type="submit">Create public item</button></form>`,
            ),
          );
        if (path === "/") {
          method(["GET"]);
        }
        htmlWrite = true;
      }
      const match = path.match(/^\/(api\/)?items\/([A-Za-z0-9-]+)$/);
      if (match) {
        route = match[1] ? "/api/items/:id" : "/items/:id";
        get();
        const item = items.get(match[2]);
        if (!item)
          throw new Failure(
            404,
            "not_found",
            "Item not found.",
            "List public items to find a valid identifier.",
          );
        return match[1]
          ? json(200, item)
          : send(
              200,
              "text/html; charset=utf-8",
              page(
                item.title,
                `<p>${escape(item.body)}</p><p><a href="/">Back to items</a> · <a href="/api/items/${item.id}">JSON</a></p>`,
              ),
            );
      }
      if (path !== "/api/items" && !htmlWrite)
        throw new Failure(
          404,
          "not_found",
          "Route not found.",
          "Read /agents for supported routes.",
        );
      route = htmlWrite ? "/items" : "/api/items";
      method(htmlWrite ? ["POST"] : ["GET", "POST"]);
      if (req.method === "GET")
        return json(200, { items: [...items.values()] });
      if (req.headers.origin && req.headers.origin !== origin)
        throw new Failure(
          403,
          "origin_denied",
          "Request Origin is not allowed.",
          "Use the documented local origin; do not bypass Origin checks.",
        );
      const raw = await readBody(req);
      let payload;
      let token;
      let key;
      if (htmlWrite) {
        if (
          !(req.headers["content-type"] || "").startsWith(
            "application/x-www-form-urlencoded",
          )
        )
          throw new Failure(
            415,
            "unsupported_media_type",
            "Expected an HTML form.",
            "Submit the notebook form.",
          );
        const form = new URLSearchParams(raw);
        payload = { title: form.get("title"), body: form.get("body") };
        token = form.get("token");
        key = form.get("key");
      } else {
        if (!(req.headers["content-type"] || "").startsWith("application/json"))
          throw new Failure(
            415,
            "unsupported_media_type",
            "Expected application/json.",
            "Set Content-Type: application/json.",
          );
        try {
          payload = JSON.parse(raw);
        } catch {
          throw new Failure(
            400,
            "invalid_json",
            "The body is not valid JSON.",
            "Send a JSON object with title and body.",
          );
        }
        token = (req.headers.authorization || "").replace(/^Bearer /, "");
        key = req.headers["idempotency-key"];
      }
      const writer = Boolean(writeToken && token === writeToken);
      const reader = Boolean(readToken && token === readToken);
      if (!writer && !reader) {
        res.setHeader("WWW-Authenticate", 'Bearer realm="reference-notebook"');
        throw new Failure(
          401,
          "authentication_required",
          "Missing or invalid demo credential.",
          "Configure a demo token from the local server owner. Never use production credentials.",
        );
      }
      if (!writer) {
        res.setHeader(
          "WWW-Authenticate",
          'Bearer error="insufficient_scope", scope="items:write"',
        );
        throw new Failure(
          403,
          "insufficient_scope",
          "This credential lacks items:write.",
          "Ask the local server owner for the demo write token.",
          { required_scopes: ["items:write"] },
        );
      }
      if (
        !payload ||
        typeof payload !== "object" ||
        Array.isArray(payload) ||
        Object.keys(payload).some((k) => !["title", "body"].includes(k)) ||
        typeof payload.title !== "string" ||
        typeof payload.body !== "string" ||
        !payload.title.trim() ||
        payload.title.length > 120 ||
        !payload.body.trim() ||
        payload.body.length > 2000
      )
        throw new Failure(
          422,
          "invalid_input",
          "Use only title (1–120 chars) and body (1–2000 chars), both nonblank.",
          "Correct the title/body fields.",
        );
      if (typeof key !== "string" || !/^[A-Za-z0-9_-]{8,100}$/.test(key))
        throw new Failure(
          422,
          "idempotency_key_required",
          "An 8–100 character Idempotency-Key is required.",
          "Supply a stable key; reuse it only for the same operation.",
        );
      const fingerprint = JSON.stringify([payload.title, payload.body]);
      const previous = receipts.get(key);
      if (previous && previous.fingerprint !== fingerprint)
        throw new Failure(
          409,
          "idempotency_conflict",
          "This key was used with different content.",
          "Retrieve the prior result; use a new key only for a new intentional operation.",
        );
      if (!previous && (items.size >= 100 || receipts.size >= 200))
        throw new Failure(
          409,
          "demo_capacity",
          "The bounded in-memory demo is full.",
          "Restart the local demo to reset its synthetic data.",
        );
      const item = previous ? previous.item : { id: randomUUID(), ...payload };
      if (!previous) {
        items.set(item.id, item);
        receipts.set(key, { fingerprint, item });
      }
      if (htmlWrite) {
        res.writeHead(303, { Location: `/items/${item.id}` });
        return res.end();
      }
      res.setHeader("Location", `/api/items/${item.id}`);
      return json(previous ? 200 : 201, item);
    } catch (error) {
      const failure =
        error instanceof Failure
          ? error
          : new Failure(
              500,
              "internal_error",
              "The request could not be completed.",
              "Use the request ID to investigate; do not blindly repeat writes.",
            );
      errorCode = failure.code;
      const problem = {
        type: `/problems/${failure.code}`,
        title: failure.code.replaceAll("_", " "),
        status: failure.status,
        detail: failure.message,
        instance: `urn:request:${requestId}`,
        code: failure.code,
        retryable: false,
        next_steps: [
          {
            action: "read_guidance",
            description: failure.next,
            url: "/agents",
          },
        ],
        ...failure.extras,
      };
      // Type documentation is the agent guide; no imaginary per-problem routes.
      problem.type = "/agents#errors";
      return htmlWrite
        ? send(
            failure.status,
            "text/html; charset=utf-8",
            page(
              problem.title,
              `<p>${escape(problem.detail)}</p><p>${escape(failure.next)}</p><a href="/">Return to notebook</a>`,
            ),
          )
        : send(
            failure.status,
            "application/problem+json; charset=utf-8",
            JSON.stringify(problem),
          );
    }
  });
  server.requestTimeout = 10000;
  return server;
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const server = createApp({
    writeToken: process.env.DEMO_WRITE_TOKEN,
    readToken: process.env.DEMO_READ_TOKEN,
  });
  server.listen(Number(process.env.PORT || 3000), "127.0.0.1", () =>
    console.log(
      `Reference notebook: http://127.0.0.1:${server.address().port} (local-only, in-memory)`,
    ),
  );
}
