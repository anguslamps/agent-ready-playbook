// Cloudflare Worker in front of static assets (wrangler.jsonc sets run_worker_first).
//
// Partly executed: test/recipes.test.mjs runs this exact module under Node's
// web-standard Request/Response through local-dev.mjs, with a file-system stand-in
// for the ASSETS binding. It has NOT been run in workerd or `wrangler dev`, and the
// stand-in only approximates Cloudflare's asset routing.
// Written against https://developers.cloudflare.com/workers/static-assets/ (reviewed 2026-12-06).
import {
  declaredFamily,
  preferredType,
  problemDetails,
} from "../shared/http-helpers.mjs";

const NEXT = {
  not_found: "Check the path; the guide list is at /api/guides.json.",
  method_not_allowed: "Use GET or HEAD. This site is read-only.",
  internal_error:
    "Retry a read later with backoff. Quote the instance value when reporting it.",
};

function problemResponse(status, code, detail, requestId, headers = {}) {
  return new Response(
    JSON.stringify(
      problemDetails({ status, code, detail, requestId, next: NEXT[code] }),
    ),
    {
      status,
      headers: {
        "Content-Type": "application/problem+json; charset=utf-8",
        "Cache-Control": "no-store",
        ...headers,
      },
    },
  );
}

// Verification comes from Cloudflare-populated request.cf, which clients cannot set.
// botManagement is only present with Cloudflare Bot Management; otherwise "unknown".
function verificationOf(request) {
  const bm = request.cf?.botManagement;
  if (bm?.verifiedBot === true) return "verified_bot";
  if (bm?.signedAgent === true) return "signed_agent";
  return "unknown";
}

// The log sink is injectable for tests; the default writes JSON to console.
export function createWorker({
  log = (event) => console.log(JSON.stringify(event)),
} = {}) {
  return {
    async fetch(request, env) {
      const requestId = crypto.randomUUID();
      const started = Date.now();
      const url = new URL(request.url);
      let route = "asset";
      let surface = "asset";
      let errorCode = null;
      let response;
      try {
        const guide = url.pathname.match(/^\/guides\/([a-z0-9-]+)$/);
        if (!["GET", "HEAD"].includes(request.method)) {
          route = "*";
          errorCode = "method_not_allowed";
          response = problemResponse(
            405,
            errorCode,
            "This site is read-only.",
            requestId,
            { Allow: "GET, HEAD" },
          );
        } else if (guide) {
          route = "/guides/:slug";
          const wantsMarkdown =
            preferredType(request.headers.get("accept"), [
              "text/html",
              "text/markdown",
            ]) === "text/markdown";
          surface = wantsMarkdown ? "markdown" : "html";
          const target = wantsMarkdown
            ? new Request(new URL(`/guides/${guide[1]}.md`, url), {
                method: request.method,
                headers: request.headers,
              })
            : request;
          const asset = await env.ASSETS.fetch(target);
          // Asset responses are immutable; copy before editing headers.
          response = new Response(asset.body, asset);
          response.headers.set("Vary", "Accept");
          if (wantsMarkdown && asset.ok)
            response.headers.set(
              "Content-Type",
              "text/markdown; charset=utf-8",
            );
          if (!wantsMarkdown && asset.ok)
            response.headers.set(
              "Link",
              `</guides/${guide[1]}.md>; rel="alternate"; type="text/markdown"`,
            );
        } else {
          if (url.pathname.endsWith(".md")) {
            route = "/guides/:slug.md";
            surface = "markdown";
          } else if (url.pathname.startsWith("/api/")) {
            route = "/api/*";
            surface = "api";
          }
          const asset = await env.ASSETS.fetch(request);
          if (surface === "api" && asset.status === 404) {
            errorCode = "not_found";
            response = problemResponse(
              404,
              errorCode,
              "Unknown API path.",
              requestId,
            );
          } else {
            response = new Response(asset.body, asset);
            if (surface === "markdown" && asset.ok)
              response.headers.set(
                "Content-Type",
                "text/markdown; charset=utf-8",
              );
          }
        }
      } catch {
        errorCode = "internal_error";
        response = problemResponse(
          500,
          errorCode,
          "The request could not be completed.",
          requestId,
        );
      }
      response.headers.set("X-Request-Id", requestId);
      if (response.status === 404 && !errorCode) errorCode = "not_found";
      const declared = declaredFamily(request.headers.get("user-agent"));
      // With "observability": {"enabled": true}, console output goes to Workers Logs.
      // No raw User-Agent, query string, IP or body is logged.
      log({
        event: "http.completed",
        request_id: requestId,
        route_template: route,
        method: ["GET", "HEAD"].includes(request.method)
          ? request.method
          : "OTHER",
        status: response.status,
        duration_ms: Date.now() - started,
        surface,
        client_kind: declared ? "declared_agent" : "unknown",
        declared_agent: declared,
        verification: verificationOf(request),
        error_code: errorCode,
      });
      return response;
    },
  };
}

export default createWorker();
