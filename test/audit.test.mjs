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
  // robots, page, page with Accept: text/markdown, agents, llms, openapi.
  assert.equal(f.calls.length, 6);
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

// ---------------------------------------------------------------------------
// New signals, exercised against real local HTTP servers serving synthetic
// fixtures. No external network.
// ---------------------------------------------------------------------------
import { readFileSync, mkdtempSync, symlinkSync, rmSync } from "node:fs";
import { execFile } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { main } from "../scripts/audit.mjs";
import {
  AI_AGENT_TOKENS,
  jsonLdSummary,
  robotsDirectives,
  scanRobots,
} from "../scripts/audit-signals.mjs";
import { code, formatMarkdown } from "../scripts/audit-format.mjs";

const fixture = (name) =>
  readFileSync(new URL(`./fixtures/audit/${name}`, import.meta.url), "utf8");
const find = (report, id) => report.findings.find((x) => x.id === id);

// routes: path -> { status, type, body, headers } or (req) => that object.
async function serve(t, routes) {
  const seen = [];
  const server = http.createServer((req, res) => {
    seen.push({
      method: req.method,
      path: req.url,
      accept: req.headers.accept,
    });
    const route = routes[req.url];
    const r = typeof route === "function" ? route(req) : route;
    if (!r) {
      res.writeHead(404, { "Content-Type": "text/plain" });
      return res.end("not found");
    }
    res.writeHead(r.status ?? 200, {
      ...(r.type && { "Content-Type": r.type }),
      ...r.headers,
    });
    res.end(r.body ?? "");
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
  return { base: `http://127.0.0.1:${server.address().port}`, seen };
}
const robotsRoute = (body = fixture("robots.txt")) => ({
  type: "text/plain",
  body,
});
const htmlRoute = (body, headers) => ({ type: "text/html", body, headers });
const wantsMarkdown = (req) => /text\/markdown/.test(req.headers.accept || "");

test("rich server-rendered site: every new signal observed over real HTTP", async (t) => {
  const { base, seen } = await serve(t, {
    "/robots.txt": robotsRoute(),
    "/sitemap.xml": { type: "application/xml", body: fixture("sitemap.xml") },
    "/": (req) =>
      wantsMarkdown(req)
        ? {
            type: "text/markdown; charset=utf-8",
            body: fixture("index.md"),
            headers: { Vary: "Accept-Encoding, Accept" },
          }
        : htmlRoute(fixture("rich.html"), { Vary: "Accept" }),
    "/index.md": { type: "text/markdown", body: fixture("index.md") },
  });
  const report = await audit(base + "/");

  assert.ok(seen.every((r) => r.method === "GET"));
  // No recursion: sitemap entries were counted, never fetched.
  assert.ok(!seen.some((r) => r.path.startsWith("/widgets")));
  // robots, page, negotiated page, alternate, sitemap, agents, llms, openapi.
  assert.equal(seen.length, 8);
  assert.equal(report.requests.length, 8);

  const agents = find(report, "robots.agents");
  assert.equal(agents.status, "observed");
  assert.equal(agents.evidence.named.GPTBot.target, "disallowed");
  assert.equal(agents.evidence.named.CCBot.target, "disallowed");
  assert.equal(agents.evidence.named.ClaudeBot.target, "allowed");
  assert.ok(agents.evidence.unnamed.includes("PerplexityBot"));
  assert.ok(!("PerplexityBot" in agents.evidence.named));

  const signal = find(report, "robots.content-signal");
  assert.equal(signal.status, "observed");
  assert.match(signal.summary, /proposal/);
  assert.deepEqual(signal.evidence.content_signal[0], {
    user_agents: ["*"],
    signals: { search: "yes", "ai-input": "yes", "ai-train": "no" },
    parsed: true,
  });

  const sitemap = find(report, "sitemap");
  assert.equal(sitemap.status, "observed");
  assert.deepEqual(sitemap.evidence.shape, { kind: "urlset", loc_entries: 3 });

  const ld = find(report, "structured-data");
  assert.equal(ld.status, "observed");
  assert.deepEqual(ld.evidence.types, ["AboutPage", "Organization", "WebPage"]);

  assert.equal(find(report, "html.canonical").status, "observed");
  const indexing = find(report, "html.indexing");
  assert.equal(indexing.status, "observed");
  assert.deepEqual(indexing.evidence.conflicts, []);

  const prerender = find(report, "html.prerender");
  assert.equal(prerender.status, "observed");
  assert.equal(prerender.evidence.external_scripts, 1);
  // A filled #root is server-rendered, not an empty shell.
  assert.deepEqual(prerender.evidence.empty_mount_elements, []);

  const md = find(report, "markdown");
  assert.equal(md.status, "observed");
  assert.equal(md.evidence.negotiation.markdown, true);
  assert.equal(md.evidence.negotiation.vary_accept, true);
  assert.equal(md.evidence.link.markdown, true);
  assert.ok(
    seen.some((r) => r.path === "/" && /text\/markdown/.test(r.accept)),
  );
  assert.ok(!report.findings.some((x) => x.status === "gap"));
});

test("client-rendered app shell with a noscript notice is a pre-JS gap", async (t) => {
  const { base } = await serve(t, {
    "/robots.txt": robotsRoute("User-agent: *\nAllow: /"),
    "/": htmlRoute(fixture("shell.html")),
  });
  const report = await audit(base + "/");
  const html = find(report, "html");
  assert.equal(html.status, "gap");
  assert.match(html.summary, /noscript/);
  assert.ok(html.evidence.noscript_characters > 0);
  const prerender = find(report, "html.prerender");
  assert.equal(prerender.status, "gap");
  assert.deepEqual(prerender.evidence.empty_mount_elements, ["#root"]);
  assert.equal(prerender.evidence.external_scripts, 2);
  assert.ok(prerender.evidence.inline_script_bytes > 0);
  // Hydration state is not visible text.
  assert.equal(prerender.evidence.text_characters, 0);
});

test("little text without an empty mount is review, not gap", async (t) => {
  const { base } = await serve(t, {
    "/robots.txt": robotsRoute("User-agent: *\nAllow: /"),
    "/": htmlRoute("<main><h1>Short page</h1></main>"),
  });
  const report = await audit(base + "/");
  assert.equal(find(report, "html.prerender").status, "review");
  assert.equal(find(report, "html").status, "observed");
});

test("invalid JSON-LD is a gap; noindex with a canonical elsewhere conflicts", async (t) => {
  const { base } = await serve(t, {
    "/robots.txt": robotsRoute("User-agent: *\nAllow: /"),
    "/dup": htmlRoute(fixture("conflicts.html")),
  });
  const report = await audit(base + "/dup");
  const ld = find(report, "structured-data");
  assert.equal(ld.status, "gap");
  assert.equal(ld.evidence.valid, 1);
  assert.equal(ld.evidence.invalid, 1);
  assert.deepEqual(ld.evidence.types, ["Product"]);
  assert.equal(find(report, "html.canonical").status, "review");
  const indexing = find(report, "html.indexing");
  assert.equal(indexing.status, "review");
  assert.deepEqual(indexing.evidence.conflicts, [
    "noindex_with_canonical_elsewhere",
  ]);
});

test("X-Robots-Tag noindex contradicting meta index is reported; scoped directives are evidence only", async (t) => {
  const page =
    '<head><meta name="robots" content="index"></head><main><h1>Page</h1></main>';
  const { base } = await serve(t, {
    "/robots.txt": robotsRoute("User-agent: *\nAllow: /"),
    "/a": htmlRoute(page, { "X-Robots-Tag": "noindex" }),
    "/b": htmlRoute("<main><h1>Page</h1></main>", {
      "X-Robots-Tag": "otherbot: noindex, nofollow",
    }),
  });
  const a = find(await audit(base + "/a"), "html.indexing");
  assert.equal(a.status, "review");
  assert.deepEqual(a.evidence.conflicts, [
    "meta_robots_and_x_robots_tag_disagree",
  ]);
  const b = find(await audit(base + "/b"), "html.indexing");
  assert.equal(b.status, "observed");
  assert.deepEqual(b.evidence.scoped, [
    "otherbot: noindex",
    "otherbot: nofollow",
  ]);
});

test("markdown failure paths: SPA fallback link, missing Vary, cross-origin link", async (t) => {
  const page = (href) =>
    `<head><link rel="alternate" type="text/markdown" href="${href}"></head><main><h1>Page</h1></main>`;
  const { base, seen } = await serve(t, {
    "/robots.txt": robotsRoute("User-agent: *\nAllow: /"),
    // Declared alternate, but the SPA answers every path with 200 HTML.
    "/fallback": htmlRoute(page("/fallback.md")),
    "/fallback.md": htmlRoute("<!doctype html><div id=root></div>"),
    // Negotiated Markdown without Vary: Accept.
    "/novary": (req) =>
      wantsMarkdown(req)
        ? { type: "text/markdown", body: "# Page" }
        : htmlRoute("<main><h1>Page</h1></main>"),
    "/cross": htmlRoute(page("https://other.example/page.md")),
  });
  const fallback = find(await audit(base + "/fallback"), "markdown");
  assert.equal(fallback.status, "review");
  assert.match(fallback.summary, /did not return Markdown/);

  const novary = find(await audit(base + "/novary"), "markdown");
  assert.equal(novary.status, "review");
  assert.equal(novary.evidence.negotiation.vary_accept, false);
  assert.match(novary.summary, /Vary: Accept/);

  const cross = find(await audit(base + "/cross"), "markdown");
  assert.equal(cross.status, "review");
  assert.equal(cross.evidence.link.fetched, false);
  assert.ok(!seen.some((r) => r.path.includes("page.md")));
});

test("no markdown and no JSON-LD are review items, never gaps", async (t) => {
  const { base } = await serve(t, {
    "/robots.txt": robotsRoute("User-agent: *\nAllow: /"),
    "/": htmlRoute("<main><h1>Plain</h1></main>"),
  });
  const report = await audit(base + "/");
  for (const id of ["markdown", "structured-data", "html.canonical", "sitemap"])
    assert.equal(find(report, id).status, "review", id);
  assert.equal(find(report, "robots.agents").status, "review");
  assert.equal(
    find(report, "robots.agents").evidence.unnamed.length,
    AI_AGENT_TOKENS.length,
  );
  assert.equal(find(report, "robots.content-signal"), undefined);
});

test("sitemap failure paths: missing, HTML fallback, disallowed, cross-origin, oversized", async (t) => {
  const robotsFor = (line, extra = "") =>
    robotsRoute(`User-agent: *\nAllow: /\n${extra}\nSitemap: ${line}`);
  const cases = {
    "/missing": [robotsFor("/nothing.xml"), "gap"],
    "/fallback": [robotsFor("/sitemap.xml"), "gap"],
    "/disallowed": [
      robotsFor("/private/sitemap.xml", "Disallow: /private"),
      "review",
    ],
    "/cross": [robotsFor("https://cdn.example/sitemap.xml"), "review"],
    "/textmap": [robotsFor("/sitemap.txt"), "observed"],
  };
  for (const [name, [robots, expected]] of Object.entries(cases)) {
    const { base, seen } = await serve(t, {
      "/robots.txt": robots,
      "/": htmlRoute("<main><h1>Page</h1></main>"),
      "/sitemap.xml": htmlRoute("<!doctype html><h1>Home</h1>"),
      "/sitemap.txt": {
        type: "text/plain",
        body: "https://example.com/\nhttps://example.com/widgets\n",
      },
    });
    const sitemap = find(await audit(base + "/"), "sitemap");
    assert.equal(sitemap.status, expected, name);
    if (name === "/disallowed")
      assert.ok(!seen.some((r) => r.path.startsWith("/private")));
    if (name === "/textmap")
      assert.equal(sitemap.evidence.shape.loc_entries, 2);
  }
  // Oversized body: injected fetcher, since 1 MiB fixtures add nothing.
  const report = await audit("https://example.com/", {
    fetcher: async (url) => {
      const path = new URL(url).pathname;
      if (path === "/robots.txt")
        return response(
          url,
          200,
          "text/plain",
          "User-agent: *\nAllow: /\nSitemap: /big.xml",
        );
      if (path === "/big.xml")
        return { url: String(url), status: 200, error: "body_limit" };
      return response(url, 404, "text/plain", "nope");
    },
  });
  const big = find(report, "sitemap");
  assert.equal(big.status, "review");
  assert.match(big.summary, /1 MiB/);
});

test("robots parsing: tokens are case-insensitive, Content-Signal binds to its group", () => {
  const scan = scanRobots(
    "user-agent: gptbot\nuser-agent: ClaudeBot/1.0\nContent-Signal: ai-train=no\nDisallow: /\n\nUser-agent: *\nContent-Signal: nonsense\nContent-Usage: train-ai=n\n",
  );
  assert.ok(scan.named.has("gptbot") && scan.named.has("claudebot"));
  assert.deepEqual(scan.contentSignals[0], {
    user_agents: ["gptbot", "claudebot"],
    signals: { "ai-train": "no" },
    parsed: true,
  });
  assert.equal(scan.contentSignals[1].parsed, false);
  assert.deepEqual(scan.contentUsage, [
    { user_agents: ["*"], value: "train-ai=n" },
  ]);
  // Every listed token is a valid RFC 9309 product token.
  for (const { token } of AI_AGENT_TOKENS) assert.match(token, /^[A-Za-z_-]+$/);
});

test("unparseable Content-Signal lines are a review item", async () => {
  const f = fake({
    robots: "User-agent: *\nAllow: /\nContent-Signal: yes please",
  });
  const report = await audit("https://example.com", f);
  assert.equal(find(report, "robots.content-signal").status, "review");
});

test("directive and JSON-LD helpers handle edge cases", () => {
  const d = robotsDirectives([
    "NOINDEX, max-snippet:20",
    "googlebot: nofollow",
  ]);
  assert.equal(d.noindex, true);
  assert.equal(d.nofollow, false);
  assert.deepEqual(d.scoped, ["googlebot: nofollow"]);
  assert.equal(robotsDirectives(["none"]).nofollow, true);
  const ld = jsonLdSummary([
    '[{"@type":"Event"},{"@type":"Event"}]',
    '{"name":"no type"}',
    "",
  ]);
  assert.deepEqual(ld, { blocks: 3, valid: 2, invalid: 1, types: ["Event"] });
});

test("markdown report keeps hostile page values inside code spans", async () => {
  const hostile = "x` | <img src=x onerror=alert(1)> ``";
  const page = `<head><script type="application/ld+json">{"@type": ${JSON.stringify(hostile)}}</script></head><main><h1>Page</h1></main>`;
  const report = await audit("https://example.com", fake({ page }));
  const md = formatMarkdown(report);
  assert.match(md, /^## Agent-readiness checker report/);
  assert.match(md, /\| Status \| Check \| Summary \|/);
  // Summaries mention tags; they must not render as HTML.
  assert.ok(!/<noscript>|<link rel/.test(md.split("<details>")[0]));
  const evidenceLine = md
    .split("\n")
    .find((l) => l.startsWith("- `structured-data`"));
  // The value is wrapped in a fence longer than its own backtick runs.
  assert.ok(evidenceLine.includes("```{"));
  assert.equal(code("a`b"), "``a`b``");
  assert.equal(code("`x`"), "`` `x` ``");
  assert.equal(code("a|b", { table: true }), "`a\\|b`");
});

test("CLI: --format markdown/json, bad format and strict exit codes", async (t) => {
  const { base } = await serve(t, {
    "/robots.txt": robotsRoute("User-agent: *\nAllow: /"),
    "/": htmlRoute(fixture("shell.html")),
  });
  const out = [];
  const log = (s) => out.push(s);
  assert.equal(await main([base + "/", "--format", "markdown"], { log }), 0);
  assert.match(out.at(-1), /\| gap \| `html.prerender` \|/);
  assert.equal(await main([base + "/", "--json", "--strict"], { log }), 1);
  assert.equal(JSON.parse(out.at(-1)).format_version, "1");
  await assert.rejects(
    main([base, "--format", "xml"], { log }),
    /Unknown format/,
  );
  await assert.rejects(main([base, "--format"], { log }), /Missing value/);
});

test("bin entry runs through a symlink, as npm/npx install it", async (t) => {
  const pkg = JSON.parse(
    readFileSync(new URL("../package.json", import.meta.url), "utf8"),
  );
  const binPath = fileURLToPath(
    new URL(`../${pkg.bin["agent-ready-audit"]}`, import.meta.url),
  );
  assert.match(readFileSync(binPath, "utf8"), /^#!\/usr\/bin\/env node\n/);
  const dir = mkdtempSync(join(tmpdir(), "agent-ready-audit-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const link = join(dir, "agent-ready-audit");
  symlinkSync(binPath, link);
  const { stdout } = await promisify(execFile)(process.execPath, [
    link,
    "--help",
  ]);
  assert.match(stdout, /Usage: agent-ready-audit URL/);
});
