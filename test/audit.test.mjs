import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { once } from "node:events";
import { audit, inspectHtml, fetchEvidence } from "../scripts/audit.mjs";

const response = (url, status, contentType, body) => ({
  url: String(url),
  status,
  contentType,
  body,
});
function fake({
  robots = "User-agent: *\nAllow: /",
  page = '<main><h1>Useful public answer</h1><a href="/next">Next</a></main>',
  robotsType = "text/plain",
} = {}) {
  const calls = [];
  return {
    calls,
    fetcher: async (url) => {
      calls.push(String(url));
      const path = new URL(url).pathname;
      if (path === "/robots.txt") return response(url, 200, robotsType, robots);
      if (path === "/") return response(url, 200, "text/html", page);
      return response(url, 404, "text/plain", "Not found");
    },
  };
}
test("HTML extraction ignores script/style/head/template/hidden content", () => {
  const x = inspectHtml(
    '<html><head><title>not content</title></head><body><script>hidden</script><style>x</style><template>hidden</template><div hidden>hidden</div><div aria-hidden="true">hidden</div><main><h1>Answer &amp; text</h1><a href="/next">Next</a></main></body></html>',
  );
  assert.equal(x.text, "Answer & text Next");
  assert.equal(x.headings, 1);
  assert.equal(x.links, 1);
});
test("app shell is a gap; optional paths are review, not gaps", async () => {
  const f = fake({ page: '<div id="root"></div><script>answer</script>' });
  const report = await audit("https://example.com", f);
  assert.ok(report.findings.some((x) => x.id === "html" && x.status === "gap"));
  assert.equal(report.findings.find((x) => x.id === "llms").status, "review");
  assert.equal(f.calls.length, 5);
});
test("robots disallow stops fetching protected paths", async () => {
  const f = fake({ robots: "User-agent: *\nDisallow: /" });
  const report = await audit("https://example.com", f);
  assert.equal(f.calls.length, 1);
  assert.ok(
    report.findings.find((x) => x.id === "html").summary.startsWith("Skipped"),
  );
});
test("malformed/catch-all robots and unavailable policy stop probes", async () => {
  for (const f of [
    fake({ robotsType: "text/html", robots: "<html>fallback</html>" }),
    {
      calls: [],
      fetcher: async (url) => response(url, 503, "text/plain", "Unavailable"),
    },
  ]) {
    const report = await audit("https://example.com", f);
    assert.equal(report.requests.length, 1);
    assert.equal(report.findings[0].status, "review");
  }
});
test("404 robots is a reported gap but later requests can proceed", async () => {
  const f = fake();
  const fetcher = async (url) =>
    new URL(url).pathname === "/robots.txt"
      ? response(url, 404, "text/plain", "missing")
      : f.fetcher(url);
  const report = await audit("https://example.com", { fetcher });
  assert.equal(report.findings[0].status, "gap");
  assert.ok(
    report.findings.some((x) => x.id === "html" && x.status === "observed"),
  );
});
test("200 SPA fallbacks are not recognized as llms or OpenAPI", async () => {
  const fetcher = async (url) =>
    new URL(url).pathname === "/robots.txt"
      ? response(url, 200, "text/plain", "User-agent: *\nAllow: /")
      : response(url, 200, "text/html", "<h1>Fallback</h1>");
  const report = await audit("https://example.com", { fetcher });
  assert.equal(report.findings.find((x) => x.id === "llms").status, "review");
  assert.equal(
    report.findings.find((x) => x.id === "openapi").status,
    "review",
  );
});
test("403 problem with safe guidance is distinguished from opaque denial", async () => {
  for (const actionable of [true, false]) {
    const fetcher = async (url) =>
      new URL(url).pathname === "/robots.txt"
        ? response(url, 200, "text/plain", "User-agent: *\nAllow: /")
        : response(
            url,
            403,
            actionable ? "application/problem+json" : "text/html",
            actionable
              ? JSON.stringify({
                  status: 403,
                  detail: "Scope required",
                  next_steps: [{ description: "Ask the owner for access." }],
                })
              : "Denied",
          );
    const report = await audit("https://example.com", { fetcher });
    assert.equal(
      report.findings.find((x) => x.id === "html.access").status,
      actionable ? "observed" : "review",
    );
  }
});
test("configured discovery paths must stay on the supplied origin", async () => {
  await assert.rejects(audit("file:///etc/hosts"), /HTTP/);
  await assert.rejects(audit("https://user:pass@example.com"), /credentials/);
  await assert.rejects(
    audit("https://example.com", { agents: "//other.example/" }),
    /same-origin/,
  );
});
test("HTTP evidence bounds bodies/redirects and follows no cross-origin redirect", async (t) => {
  const server = http.createServer((req, res) => {
    if (req.url === "/cross") {
      res.writeHead(302, { Location: "https://example.com" });
      res.end();
    } else if (req.url === "/loop") {
      res.writeHead(302, { Location: "/loop" });
      res.end();
    } else if (req.url === "/slow") setTimeout(() => res.end("late"), 100);
    else res.end("x".repeat(200));
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(
    () =>
      new Promise((resolve) => {
        server.closeAllConnections();
        server.close(resolve);
      }),
  );
  const base = `http://127.0.0.1:${server.address().port}`;
  assert.equal(
    (await fetchEvidence(base, { maxBytes: 100 })).error,
    "body_limit",
  );
  assert.equal(
    (await fetchEvidence(base + "/cross")).error,
    "cross_origin_redirect",
  );
  assert.equal(
    (await fetchEvidence(base + "/loop", { maxRedirects: 1 })).error,
    "redirect_limit",
  );
  assert.equal(
    (await fetchEvidence(base + "/slow", { timeoutMs: 10 })).error,
    "timeout",
  );
});

test("redirect destinations are checked against robots policy before fetching", async (t) => {
  const paths = [];
  const server = http.createServer((req, res) => {
    paths.push(req.url);
    if (req.url === "/robots.txt") {
      res.setHeader("Content-Type", "text/plain");
      res.end("User-agent: *\nDisallow: /private");
    } else if (req.url === "/public") {
      res.writeHead(302, { Location: "/private" });
      res.end();
    } else {
      res.writeHead(404);
      res.end("not found");
    }
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(
    () =>
      new Promise((resolve) => {
        server.closeAllConnections();
        server.close(resolve);
      }),
  );
  const base = `http://127.0.0.1:${server.address().port}`;
  const report = await audit(base + "/public");
  assert.ok(!paths.includes("/private"));
  assert.ok(
    report.requests.some((r) => r.error === "robots_redirect_disallowed"),
  );
});
