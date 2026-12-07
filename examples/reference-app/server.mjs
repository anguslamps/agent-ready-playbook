import http from "node:http";
import { createHash, randomUUID, timingSafeEqual } from "node:crypto";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { requireBearerAuth } from "@modelcontextprotocol/sdk/server/auth/middleware/bearerAuth.js";
import { InvalidTokenError } from "@modelcontextprotocol/sdk/server/auth/errors.js";
import { localhostHostValidation } from "@modelcontextprotocol/sdk/server/middleware/hostHeaderValidation.js";
import {
  CallToolRequestSchema,
  ErrorCode,
} from "@modelcontextprotocol/sdk/types.js";
import { createNotebookMcpServer, TOOL_SCOPES } from "./tools.mjs";

const openapi = JSON.parse(
  readFileSync(new URL("./openapi.json", import.meta.url), "utf8"),
);
// Placeholder only. This demo has no authorization server: the protected
// resource metadata must name one (RFC 9728, MCP authorization), so a real
// deployment sets this to its AS issuer. example.com never issues tokens here.
const PLACEHOLDER_AUTHORIZATION_SERVER = "https://auth.example.com";
const BODY_LIMIT = 16384;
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
  constructor(status, code, detail, next, extras = {}, headers = {}) {
    super(detail);
    Object.assign(this, { status, code, next, extras, headers });
  }
}
// Constant-time comparison of a presented credential with a configured one.
const sameSecret = (presented, configured) =>
  Boolean(configured) &&
  typeof presented === "string" &&
  timingSafeEqual(
    createHash("sha256").update(presented).digest(),
    createHash("sha256").update(configured).digest(),
  );
function readBody(req) {
  return new Promise((resolve, reject) => {
    let bytes = 0;
    const chunks = [];
    req.on("data", (chunk) => {
      bytes += chunk.length;
      if (bytes <= BODY_LIMIT) chunks.push(chunk);
    });
    req.on("end", () =>
      bytes > BODY_LIMIT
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
// Runs one of the SDK's Express-style auth/host middlewares on a plain Node
// response. Resolves true if it called next(), false if it answered itself.
function runSdkMiddleware(middleware, req, res) {
  const shim = {
    set: (name, value) => (res.setHeader(name, value), shim),
    status: (code) => ({
      json: (body) => {
        res.writeHead(code, { "Content-Type": "application/json" });
        res.end(JSON.stringify(body));
      },
    }),
  };
  return new Promise((resolve, reject) => {
    Promise.resolve(
      middleware(req, shim, (error) => (error ? reject(error) : resolve(true))),
    ).then(() => resolve(false), reject);
  });
}
export function createApp({
  writeToken = "",
  readToken = "",
  authorizationServers = [PLACEHOLDER_AUTHORIZATION_SERVER],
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

  // ---- One business + permission model, shared by HTML, API and MCP ----

  // Demo token verifier in the SDK's OAuthTokenVerifier shape. A real resource
  // server validates a JWT or introspects the token at its authorization
  // server, checks issuer, expiry and audience, and never sees static secrets.
  const verifierFor = (resource) => ({
    async verifyAccessToken(token) {
      const scopes = sameSecret(token, writeToken)
        ? ["items:write"]
        : sameSecret(token, readToken)
          ? []
          : null;
      if (!scopes) throw new InvalidTokenError("Unknown demo token.");
      return {
        token,
        clientId: "local-demo-client",
        scopes,
        expiresAt: Math.floor(Date.now() / 1000) + 300,
        resource: new URL(resource),
      };
    },
  });
  const getItem = (id) => {
    const item = items.get(id);
    if (!item)
      throw new Failure(
        404,
        "not_found",
        "Item not found.",
        "List public items to find a valid identifier.",
      );
    return item;
  };
  // `principal` is `{ scopes }` from a verified token, or null.
  const createItem = ({ principal, payload, key }) => {
    if (!principal)
      throw new Failure(
        401,
        "authentication_required",
        "Missing or invalid demo credential.",
        "Configure a demo token from the local server owner. Never use production credentials.",
        { required_scopes: ["items:write"] },
        { "WWW-Authenticate": 'Bearer realm="reference-notebook"' },
      );
    if (!principal.scopes.includes("items:write"))
      throw new Failure(
        403,
        "insufficient_scope",
        "This credential lacks items:write.",
        "Ask the local server owner for the demo write token.",
        { required_scopes: ["items:write"] },
        {
          "WWW-Authenticate":
            'Bearer error="insufficient_scope", scope="items:write"',
        },
      );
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
      // draft-ietf-httpapi-idempotency-key-header-09 §2.7: missing key -> 400.
      throw new Failure(
        400,
        "idempotency_key_required",
        "An 8–100 character Idempotency-Key is required.",
        "Supply a stable key; reuse it only for the same operation.",
      );
    const fingerprint = JSON.stringify([payload.title, payload.body]);
    const previous = receipts.get(key);
    if (previous && previous.fingerprint !== fingerprint)
      // Same draft: key reused with a different payload -> 422. (Its 409 is
      // for a request still in flight; this in-process demo has none.)
      throw new Failure(
        422,
        "idempotency_key_reused",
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
    return { item, replayed: Boolean(previous) };
  };
  const problemFor = (failure, requestId) => ({
    // Type documentation is the agent guide; no imaginary per-problem routes.
    type: "/agents#errors",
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
  });
  const asFailure = (error) =>
    error instanceof Failure
      ? error
      : new Failure(
          500,
          "internal_error",
          "The request could not be completed.",
          "Use the request ID to investigate; do not blindly repeat writes.",
        );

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
    // Transport-level rejection on /mcp: a JSON-RPC error with no id.
    const rpcError = (status, code, message) => {
      errorCode = code;
      res.writeHead(status, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({
          jsonrpc: "2.0",
          error: { code: ErrorCode.InvalidRequest, message },
          id: null,
        }),
      );
    };
    let htmlWrite = false;
    try {
      const origin = `http://127.0.0.1:${server.address().port}`;
      const mcpResource = `${origin}/mcp`;
      // RFC 9728 §3.1: insert the well-known segment before the resource path.
      // Same rule as the SDK's getOAuthProtectedResourceMetadataUrl (tested).
      const resourceMetadataUrl = `${origin}/.well-known/oauth-protected-resource/mcp`;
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
          `# Reference Notebook\n\n> Local educational product; memory resets on restart.\n\n## Interfaces\n- [Agent guide](${origin}/agents)\n- [OpenAPI](${origin}/openapi.json)\n- [Public items](${origin}/api/items)\n- [Remote MCP endpoint (Streamable HTTP)](${mcpResource})\n- [Protected resource metadata](${resourceMetadataUrl})\n`,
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
      // OAuth 2.0 Protected Resource Metadata (RFC 9728) for the /mcp
      // resource. Served at the path-inserted URL and, as the MCP spec's
      // client fallback, at the root well-known URL.
      if (
        path === "/.well-known/oauth-protected-resource/mcp" ||
        path === "/.well-known/oauth-protected-resource"
      ) {
        route = "/.well-known/oauth-protected-resource";
        get();
        return json(200, {
          resource: mcpResource,
          authorization_servers: authorizationServers,
          scopes_supported: ["items:write"],
          bearer_methods_supported: ["header"],
          resource_name: "Reference Notebook (local demo)",
          resource_documentation: `${origin}/agents`,
        });
      }
      if (path === "/mcp") {
        route = "/mcp";
        // DNS-rebinding defences (Streamable HTTP transport, Security):
        // a loopback Host header (SDK middleware) and an exact Origin match.
        if (!(await runSdkMiddleware(localhostHostValidation(), req, res))) {
          errorCode = "host_denied";
          return;
        }
        if (req.headers.origin && req.headers.origin !== origin)
          return rpcError(403, "origin_denied", "Origin not allowed.");
        if (req.method !== "POST") {
          // Stateless server: no standalone SSE stream (GET) or sessions (DELETE).
          res.setHeader("Allow", "POST");
          return rpcError(405, "method_not_allowed", "Use POST.");
        }
        let message;
        try {
          message = JSON.parse(await readBody(req));
        } catch (error) {
          if (error instanceof Failure)
            return rpcError(error.status, error.code, error.message);
          errorCode = "parse_error";
          res.writeHead(400, { "Content-Type": "application/json" });
          return res.end(
            JSON.stringify({
              jsonrpc: "2.0",
              error: { code: ErrorCode.ParseError, message: "Invalid JSON." },
              id: null,
            }),
          );
        }
        // Which scopes does this request need? Only tools/call to a protected
        // tool needs any; initialize, tools/list and public reads are anonymous.
        const requiredScopes = [
          ...new Set(
            (Array.isArray(message) ? message : [message]).flatMap((m) => {
              const call = CallToolRequestSchema.safeParse(m);
              return call.success
                ? (TOOL_SCOPES[call.data.params.name] ?? [])
                : [];
            }),
          ),
        ];
        if (req.headers.authorization) {
          // A presented token is always validated: invalid -> 401 invalid_token,
          // missing scope -> 403 insufficient_scope (step-up), both with
          // resource_metadata. The SDK middleware builds those challenges.
          const authorized = await runSdkMiddleware(
            requireBearerAuth({
              verifier: verifierFor(mcpResource),
              requiredScopes,
              resourceMetadataUrl,
              expectedResource: new URL(mcpResource),
            }),
            req,
            res,
          );
          if (!authorized) {
            errorCode =
              res.statusCode === 403 ? "insufficient_scope" : "invalid_token";
            return;
          }
        } else if (requiredScopes.length) {
          // No credential at all: RFC 6750 §3.1 says omit the error code. The
          // challenge tells the client where to discover the authorization
          // server and which scope to request.
          throw new Failure(
            401,
            "authentication_required",
            "This tool needs a bearer token for this MCP resource.",
            "Read the protected resource metadata and obtain a token with the listed scopes from its authorization server.",
            {
              required_scopes: requiredScopes,
              resource_metadata: resourceMetadataUrl,
            },
            {
              "WWW-Authenticate": `Bearer resource_metadata="${resourceMetadataUrl}", scope="${requiredScopes.join(" ")}"`,
            },
          );
        }
        // In-process backend: the remote endpoint runs the same service
        // functions as the API, as the token's principal. It never forwards
        // the inbound token to another service (no token passthrough).
        const principal = req.auth ? { scopes: req.auth.scopes } : null;
        const attempt = async (operation) => {
          try {
            return { ok: true, body: await operation() };
          } catch (error) {
            const failure = asFailure(error);
            errorCode = failure.code;
            return { ok: false, body: problemFor(failure, requestId) };
          }
        };
        const mcp = createNotebookMcpServer({
          list: () => attempt(() => ({ items: [...items.values()] })),
          get: (id) => attempt(() => getItem(id)),
          create: ({ title, body, idempotency_key }) =>
            attempt(
              () =>
                createItem({
                  principal,
                  payload: { title, body },
                  key: idempotency_key,
                }).item,
            ),
        });
        // Stateless: a fresh SDK server + transport per request, JSON replies.
        const transport = new StreamableHTTPServerTransport({
          sessionIdGenerator: undefined,
          enableJsonResponse: true,
        });
        res.on("close", () => {
          transport.close();
          mcp.close();
        });
        await mcp.connect(transport);
        return await transport.handleRequest(req, res, message);
      }
      if (path === "/agents") {
        route = path;
        get();
        return send(
          200,
          "text/html; charset=utf-8",
          page(
            "Agent guide",
            `<p>This is a local-only example, not a hosted service. Public reads need no credentials. All notebook items are public.</p><p><a href="/openapi.json">OpenAPI 3.1 schema</a> · <a href="/api/items">JSON list</a></p><p>GET /api/items lists items; GET /api/items/:id reads one. POST /api/items creates a public item with title and body, a bearer token with items:write, and an Idempotency-Key header.</p><h2 id="errors">Errors and recovery</h2><p>400 idempotency_key_required: send an 8–100 character Idempotency-Key. 401: configure a valid demo token. 403: use the demo write token. 422 idempotency_key_reused: the key was already used with different content; retrieve the prior result or deliberately choose a new key. 422 invalid_input: correct the fields. 409 demo_capacity: the in-memory demo is full; restart it. Status codes follow the IETF Idempotency-Key draft (draft-ietf-httpapi-idempotency-key-header-09). Idempotency lasts only until restart and is bounded to 200 receipts. Maximum 100 items.</p><h2 id="mcp">MCP</h2><p>Remote: POST JSON-RPC to <code>${escape(mcpResource)}</code> (Streamable HTTP, stateless, JSON responses; tested SDK protocol 2025-11-25). Tools: list_items, get_item, create_item. list_items and get_item work without a token. create_item needs a bearer token with items:write. Without one, the endpoint answers HTTP 401 with a WWW-Authenticate challenge whose resource_metadata points to <a href="/.well-known/oauth-protected-resource/mcp">/.well-known/oauth-protected-resource/mcp</a> (RFC 9728). A token without items:write gets 403 insufficient_scope. A wrong Origin gets 403. Business failures (400, 404, 409, 422) come back as tool results with isError and the same problem details as the API.</p><p>This demo has no authorization server. Its metadata names a placeholder, and tokens are the local demo tokens from the environment. A production deployment points authorization_servers at a real OAuth 2.1 authorization server that issues short-lived, audience-bound tokens after user consent.</p><p>Local stdio: run npm run mcp from the cloned repository. Set DEMO_API_URL to this origin and DEMO_TOKEN to an optional write token.</p><p>Server events include route template, status, timing, request ID and a bounded self-declared client family. No credentials or bodies are logged. Bot identity is not verified. See the repository for production guidance.</p>`,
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
        const item = getItem(match[2]);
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
      const principal = await verifierFor(origin)
        .verifyAccessToken(token)
        .catch(() => null);
      const { item, replayed } = createItem({ principal, payload, key });
      if (htmlWrite) {
        res.writeHead(303, { Location: `/items/${item.id}` });
        return res.end();
      }
      res.setHeader("Location", `/api/items/${item.id}`);
      return json(replayed ? 200 : 201, item);
    } catch (error) {
      if (res.headersSent) return res.end();
      const failure = asFailure(error);
      errorCode = failure.code;
      for (const [name, value] of Object.entries(failure.headers))
        res.setHeader(name, value);
      const problem = problemFor(failure, requestId);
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
    authorizationServers: process.env.DEMO_AUTHORIZATION_SERVER
      ? [process.env.DEMO_AUTHORIZATION_SERVER]
      : undefined,
  });
  server.listen(Number(process.env.PORT || 3000), "127.0.0.1", () =>
    console.log(
      `Reference notebook: http://127.0.0.1:${server.address().port} (local-only, in-memory)\nRemote MCP: http://127.0.0.1:${server.address().port}/mcp`,
    ),
  );
}
