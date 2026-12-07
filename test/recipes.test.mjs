// Executed checks for docs/recipes: each fixture is started on 127.0.0.1 and
// exercised over real HTTP. No framework dependencies are involved.
import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { parse } from "parse5";
import { audit, inspectHtml } from "../scripts/audit.mjs";
import {
  createRecipeServer,
  preferredType,
  SAMPLE_GUIDES,
} from "../examples/recipes/node-http/app.mjs";
import { createWorker } from "../examples/recipes/cloudflare-worker/worker.mjs";
import {
  createAssets,
  createLocalServer,
} from "../examples/recipes/cloudflare-worker/local-dev.mjs";

async function listen(t, server) {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(
    () =>
      new Promise((resolve) => {
        server.closeAllConnections();
        server.close(resolve);
      }),
  );
  return `http://127.0.0.1:${server.address().port}`;
}

async function nodeFixture(t, options = {}) {
  const events = [];
  const server = createRecipeServer({
    log: (e) => events.push(e),
    ...options,
  });
  return { base: await listen(t, server), events };
}

async function workerFixture(t) {
  const events = [];
  const server = createLocalServer({
    worker: createWorker({ log: (e) => events.push(e) }),
    env: { ASSETS: createAssets() },
  });
  return { base: await listen(t, server), events };
}

function elements(html, tagName) {
  const found = [];
  (function walk(node) {
    if (node.tagName === tagName) found.push(node);
    for (const child of node.childNodes || []) walk(child);
    if (node.content) walk(node.content);
  })(parse(html));
  return found;
}
const attr = (node, name) => node.attrs.find((a) => a.name === name)?.value;
const textOf = (node) =>
  (node.childNodes || [])
    .map((c) => (c.nodeName === "#text" ? c.value : textOf(c)))
    .join("");

// A browser-like Accept header: HTML preferred, */* fallback.
const BROWSER_ACCEPT =
  "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8";

const fixtures = [
  ["node:http", nodeFixture, "/guides/getting-started"],
  [
    "cloudflare worker (local harness)",
    workerFixture,
    "/guides/getting-started",
  ],
];

for (const [name, start, guidePath] of fixtures) {
  test(`${name}: useful HTML without JavaScript, with a real 404`, async (t) => {
    const { base } = await start(t);
    const home = await fetch(base + "/");
    assert.equal(home.status, 200);
    assert.match(home.headers.get("content-type"), /text\/html/);
    const homeHtml = await home.text();
    assert.match(
      inspectHtml(homeHtml).text,
      /Getting started with Example Widgets/,
    );
    assert.ok(
      elements(homeHtml, "a").some((a) => attr(a, "href") === guidePath),
      "list links to the guide with a real href",
    );

    const page = await fetch(base + guidePath, {
      headers: { Accept: BROWSER_ACCEPT },
    });
    assert.equal(page.status, 200);
    const html = await page.text();
    const visible = inspectHtml(html);
    assert.match(visible.text, /Set the region to example-1/);
    assert.ok(visible.headings >= 2);
    // The only script allowed is inert structured data.
    for (const script of elements(html, "script"))
      assert.equal(attr(script, "type"), "application/ld+json");

    const missing = await fetch(base + "/guides/does-not-exist", {
      headers: { Accept: BROWSER_ACCEPT },
    });
    assert.equal(missing.status, 404, "a missing page is not a soft 404");
    assert.match(missing.headers.get("content-type"), /text\/html/);
  });

  test(`${name}: markdown alternate via link and via Accept`, async (t) => {
    const { base } = await start(t);
    const page = await fetch(base + guidePath, {
      headers: { Accept: BROWSER_ACCEPT },
    });
    assert.match(page.headers.get("vary") || "", /Accept/i);
    assert.match(
      page.headers.get("link") || "",
      /rel="alternate"; type="text\/markdown"/,
    );
    const alternate = elements(await page.text(), "link").find(
      (l) =>
        attr(l, "rel") === "alternate" && attr(l, "type") === "text/markdown",
    );
    assert.ok(alternate, '<link rel="alternate" type="text/markdown"> present');

    const md = await fetch(new URL(attr(alternate, "href"), base));
    assert.equal(md.status, 200);
    assert.match(md.headers.get("content-type"), /^text\/markdown/);
    const markdown = await md.text();
    assert.match(markdown, /^# Getting started with Example Widgets/);
    assert.match(markdown, /2\. Set the region to example-1\./);
    assert.doesNotMatch(markdown, /<html/i);

    const negotiated = await fetch(base + guidePath, {
      headers: { Accept: "text/markdown, text/html;q=0.5" },
    });
    assert.equal(negotiated.status, 200);
    assert.match(negotiated.headers.get("content-type"), /^text\/markdown/);
    assert.match(negotiated.headers.get("vary") || "", /Accept/i);
    assert.equal(await negotiated.text(), markdown, "same facts, same bytes");

    // No preference (*/*) keeps HTML: agents must opt in to Markdown.
    const any = await fetch(base + guidePath, { headers: { Accept: "*/*" } });
    assert.match(any.headers.get("content-type"), /text\/html/);
  });

  test(`${name}: JSON-LD parses and agrees with the visible page`, async (t) => {
    const { base } = await start(t);
    const html = await (await fetch(base + guidePath)).text();
    const blocks = elements(html, "script").filter(
      (s) => attr(s, "type") === "application/ld+json",
    );
    assert.equal(blocks.length, 1);
    const data = JSON.parse(textOf(blocks[0]));
    assert.equal(data["@context"], "https://schema.org");
    assert.equal(data["@type"], "TechArticle");
    assert.equal(data.headline, textOf(elements(html, "h1")[0]));
    assert.match(data.dateModified, /^\d{4}-\d{2}-\d{2}$/);
  });

  test(`${name}: robots, sitemap, llms.txt, agent guide and OpenAPI`, async (t) => {
    const { base } = await start(t);
    const robots = await fetch(base + "/robots.txt");
    assert.equal(robots.status, 200);
    assert.match(robots.headers.get("content-type"), /^text\/plain/);
    const robotsText = await robots.text();
    assert.match(robotsText, /^User-agent: \*/m);
    const sitemapUrl = robotsText.match(/^Sitemap: (\S+)/m)[1];
    assert.match(sitemapUrl, /\/sitemap\.xml$/);

    const sitemap = await fetch(base + "/sitemap.xml");
    assert.equal(sitemap.status, 200);
    assert.match(sitemap.headers.get("content-type"), /xml/);
    const locs = [
      ...(await sitemap.text()).matchAll(/<loc>([^<]+)<\/loc>/g),
    ].map((m) => new URL(m[1]).pathname);
    assert.ok(locs.includes(guidePath));
    assert.ok(
      !locs.some((p) => p.startsWith("/api/")),
      "no API URLs in sitemap",
    );

    const llms = await fetch(base + "/llms.txt");
    assert.equal(llms.status, 200);
    assert.match(await llms.text(), /^# .+\n\n> /);

    const spec = await (await fetch(base + "/openapi.json")).json();
    assert.match(spec.openapi, /^3\.1\./);
    assert.ok(Object.keys(spec.paths).length > 0);

    const report = await audit(base + "/");
    assert.deepEqual(
      report.findings.filter((f) => f.status === "gap"),
      [],
      "the repository checker finds no gaps",
    );
  });

  test(`${name}: errors are RFC 9457 problem+json with a next step`, async (t) => {
    const { base } = await start(t);
    for (const [path, init, status, code] of [
      ["/api/does-not-exist", {}, 404, "not_found"],
      ["/", { method: "POST", body: "x" }, 405, "method_not_allowed"],
      ["/api/does-not-exist", { method: "DELETE" }, 405, "method_not_allowed"],
    ]) {
      const response = await fetch(base + path, init);
      assert.equal(response.status, status, `${init.method || "GET"} ${path}`);
      assert.match(
        response.headers.get("content-type"),
        /^application\/problem\+json/,
      );
      assert.equal(response.headers.get("cache-control"), "no-store");
      const body = await response.json();
      assert.equal(body.status, status, "body status matches HTTP status");
      assert.equal(body.code, code);
      assert.equal(typeof body.title, "string");
      assert.equal(typeof body.detail, "string");
      assert.ok(body.type.startsWith("/agents#"));
      assert.equal(
        body.instance,
        `urn:request:${response.headers.get("x-request-id")}`,
      );
      assert.ok(body.next_steps[0].description.length > 10);
      if (status === 405) assert.match(response.headers.get("allow"), /GET/);
    }
    // The type URI documents the code: the anchor exists on the agent guide.
    const guide = await (await fetch(base + "/agents")).text();
    for (const code of ["not_found", "method_not_allowed", "internal_error"])
      assert.match(guide, new RegExp(`id="${code}"`));
  });

  test(`${name}: logs a declared family, never verifies from client headers`, async (t) => {
    const { base, events } = await start(t);
    await fetch(base + guidePath + "?token=synthetic-query-secret", {
      headers: {
        "User-Agent": "ExampleAgent/2.1 (synthetic-ua-detail)",
        "X-Verified-Bot": "true",
        "CF-Verified-Bot": "true",
        Accept: "text/markdown",
      },
    });
    await fetch(base + "/", {
      headers: { "User-Agent": "Mozilla/5.0 synthetic" },
    });
    await fetch(base + "/api/missing", {
      headers: { "User-Agent": "NotARealPattern ExampleAgent/9" },
    });
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(events.length, 3);
    const [agent, browser, spoofish] = events;
    assert.equal(agent.client_kind, "declared_agent");
    assert.equal(agent.declared_agent, "ExampleAgent");
    assert.equal(agent.route_template, "/guides/:slug");
    assert.equal(agent.surface, "markdown");
    assert.equal(browser.declared_agent, null);
    assert.equal(browser.client_kind, "unknown");
    assert.equal(
      spoofish.declared_agent,
      null,
      "families match by prefix only",
    );
    assert.equal(spoofish.error_code, "not_found");
    assert.ok(events.every((e) => e.verification === "unknown"));
    const serialized = JSON.stringify(events);
    for (const leaked of [
      "synthetic-query-secret",
      "synthetic-ua-detail",
      "Mozilla",
    ])
      assert.ok(!serialized.includes(leaked), leaked);
    for (const e of events) {
      assert.equal(typeof e.request_id, "string");
      assert.equal(typeof e.status, "number");
      assert.equal(typeof e.duration_ms, "number");
    }
  });
}

test("node:http: JSON-LD escapes markup from content", async (t) => {
  const { base } = await nodeFixture(t);
  const html = await (await fetch(base + "/guides/escaping-markup")).text();
  // A raw "</script>" inside the JSON would end the element early.
  const raw = html.slice(html.indexOf('<script type="application/ld+json">'));
  assert.ok(!raw.slice(0, raw.indexOf("</script>")).includes("</"));
  const blocks = elements(html, "script");
  assert.equal(blocks.length, 1);
  const data = JSON.parse(textOf(blocks[0]));
  assert.equal(data.headline, SAMPLE_GUIDES[1].title);
  assert.match(inspectHtml(html).text, /Why <\/script> must be escaped/);
});

test("node:http: API reads, problem on unknown slug, 500 hides internals", async (t) => {
  const { base } = await nodeFixture(t);
  const list = await (await fetch(base + "/api/guides")).json();
  assert.deepEqual(
    list.guides.map((g) => g.slug),
    SAMPLE_GUIDES.map((g) => g.slug),
  );
  const missing = await fetch(base + "/api/guides/nope");
  assert.equal(missing.status, 404);
  assert.match(missing.headers.get("content-type"), /problem\+json/);

  const broken = await nodeFixture(t, {
    loadGuides: () => {
      throw new Error("synthetic database password leaked");
    },
  });
  const failure = await fetch(broken.base + "/api/guides");
  assert.equal(failure.status, 500);
  const text = await failure.text();
  assert.doesNotMatch(text, /password/);
  const body = JSON.parse(text);
  assert.equal(body.code, "internal_error");
  assert.equal(body.retryable, true);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(broken.events.at(-1).error_code, "internal_error");
});

test("node:http: absolute URLs use the configured origin, not the Host header", async (t) => {
  const { base } = await nodeFixture(t, {
    publicOrigin: "https://docs.example.com",
  });
  const robots = await (
    await fetch(base + "/robots.txt", { headers: { Host: "attacker.example" } })
  ).text();
  assert.match(robots, /Sitemap: https:\/\/docs\.example\.com\/sitemap\.xml/);
  assert.doesNotMatch(robots, /attacker/);
});

test("Accept negotiation follows q-values and specificity", () => {
  const offered = ["text/html", "text/markdown"];
  assert.equal(preferredType(undefined, offered), "text/html");
  assert.equal(preferredType("*/*", offered), "text/html");
  assert.equal(preferredType("text/markdown", offered), "text/markdown");
  assert.equal(preferredType("text/*", offered), "text/html");
  assert.equal(
    preferredType("text/html;q=0.5, text/markdown", offered),
    "text/markdown",
  );
  assert.equal(
    preferredType("text/*;q=0.9, text/markdown;q=0", offered),
    "text/html",
  );
  assert.equal(preferredType("application/json", offered), null);
});

test("worker: HEAD and asset 404 page keep the right status", async (t) => {
  const { base } = await workerFixture(t);
  const head = await fetch(base + "/guides/getting-started", {
    method: "HEAD",
  });
  assert.equal(head.status, 200);
  assert.equal(await head.text(), "");
  const missing = await fetch(base + "/no-such-page");
  assert.equal(missing.status, 404);
  assert.match(await missing.text(), /noindex/);
  const traversal = await fetch(base + "/..%2f..%2fpackage.json");
  assert.equal(traversal.status, 404);
});
