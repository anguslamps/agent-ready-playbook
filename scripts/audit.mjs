#!/usr/bin/env node
import { parse } from "parse5";
import robotsParser from "robots-parser";
import { pathToFileURL } from "node:url";

export const USER_AGENT =
  "agent-ready-audit/0.1 (+https://github.com/anguslamps/agent-ready-playbook)";
export function inspectHtml(html) {
  const result = { text: [], headings: 0, links: 0, forms: 0 };
  function walk(node, skip = false) {
    skip ||=
      ["script", "style", "template", "head"].includes(node.tagName) ||
      node.attrs?.some(
        (a) =>
          a.name === "hidden" ||
          (a.name === "aria-hidden" && a.value === "true"),
      );
    if (skip) return;
    if (node.nodeName === "#text") result.text.push(node.value);
    if (/^h[1-6]$/.test(node.tagName)) result.headings++;
    if (
      node.tagName === "a" &&
      node.attrs?.some(
        (a) => a.name === "href" && a.value && !/^javascript:/i.test(a.value),
      )
    )
      result.links++;
    if (node.tagName === "form") result.forms++;
    for (const child of node.childNodes || []) walk(child, skip);
  }
  walk(parse(html));
  return { ...result, text: result.text.join(" ").replace(/\s+/g, " ").trim() };
}
export async function fetchEvidence(
  url,
  {
    timeoutMs = 10000,
    maxBytes = 1048576,
    maxRedirects = 5,
    isAllowed = () => true,
  } = {},
) {
  let current = new URL(url);
  const redirects = [];
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    for (let hop = 0; hop <= maxRedirects; hop++) {
      if (!isAllowed(current))
        return {
          url: current.href,
          error: "robots_redirect_disallowed",
          redirects,
        };
      const response = await fetch(current, {
        method: "GET",
        redirect: "manual",
        signal: controller.signal,
        headers: {
          "User-Agent": USER_AGENT,
          Accept: "text/html, application/json, text/plain;q=0.9",
        },
      });
      if ([301, 302, 303, 307, 308].includes(response.status)) {
        const location = response.headers.get("location");
        await response.body?.cancel();
        if (!location)
          return {
            url: current.href,
            status: response.status,
            error: "redirect_without_location",
            redirects,
          };
        const next = new URL(location, current);
        if (
          next.origin !== new URL(url).origin ||
          next.username ||
          next.password
        )
          return {
            url: current.href,
            status: response.status,
            error: "cross_origin_redirect",
            redirects,
            next_origin: next.origin,
          };
        redirects.push({ status: response.status, to: next.href });
        current = next;
        continue;
      }
      let bytes = 0;
      const chunks = [];
      if (response.body)
        for await (const chunk of response.body) {
          bytes += chunk.length;
          if (bytes > maxBytes) {
            return {
              url: current.href,
              status: response.status,
              error: "body_limit",
              redirects,
            };
          }
          chunks.push(Buffer.from(chunk));
        }
      return {
        url: current.href,
        status: response.status,
        contentType: response.headers.get("content-type") || "",
        body: Buffer.concat(chunks).toString("utf8"),
        redirects,
      };
    }
    return { url: current.href, error: "redirect_limit", redirects };
  } catch {
    return {
      url: current.href,
      error: controller.signal.aborted ? "timeout" : "network_error",
      redirects,
    };
  } finally {
    clearTimeout(timer);
  }
}
export async function audit(
  target,
  {
    agents = "/agents",
    openapi = "/openapi.json",
    fetcher = fetchEvidence,
  } = {},
) {
  const url = new URL(target);
  if (
    !["http:", "https:"].includes(url.protocol) ||
    url.username ||
    url.password
  )
    throw new Error("Use an HTTP(S) URL without embedded credentials.");
  for (const p of [agents, openapi])
    if (
      !p.startsWith("/") ||
      p.startsWith("//") ||
      new URL(p, url).origin !== url.origin
    )
      throw new Error(
        "Discovery overrides must be same-origin absolute paths.",
      );
  const findings = [];
  const requests = [];
  const add = (id, status, summary, evidence = {}) =>
    findings.push({ id, status, summary, evidence });
  const fetchOne = async (u, options) => {
    const r = await fetcher(u, options);
    requests.push({
      url: r.url,
      status: r.status ?? null,
      content_type: r.contentType ?? null,
      error: r.error ?? null,
    });
    return r;
  };
  const robotsUrl = new URL("/robots.txt", url);
  const robots = await fetchOne(robotsUrl);
  let rules;
  let mayFetch = false;
  if (
    !robots.error &&
    robots.status === 200 &&
    /text\/plain/i.test(robots.contentType) &&
    /^user-agent\s*:\s*\S/im.test(robots.body)
  ) {
    rules = robotsParser(robotsUrl.href, robots.body);
    mayFetch = true;
    add(
      "robots",
      "observed",
      "A plain-text crawler policy was retrieved. Matching uses robots-parser; review intended groups and paths.",
    );
  } else if (!robots.error && [404, 410].includes(robots.status)) {
    mayFetch = true;
    add(
      "robots",
      "gap",
      "robots.txt is absent. Add a deliberate crawler policy; absence does not itself prohibit fetching.",
    );
  } else {
    add(
      "robots",
      "review",
      "Crawler policy could not be established; other requests were skipped. Use the canonical origin and inspect policy/status/content type.",
      { status: robots.status ?? null, error: robots.error ?? null },
    );
  }
  const permitted = (u) =>
    mayFetch && rules?.isAllowed(String(u), USER_AGENT) !== false;
  const checked = async (id, u) => {
    if (!permitted(u)) {
      add(
        id,
        "review",
        "Skipped: crawler policy disallows this URL or could not be established.",
      );
      return null;
    }
    const r = await fetchOne(u, { isAllowed: permitted });
    if (r.error) {
      add(id, "review", `Could not inspect response: ${r.error}.`, {
        status: r.status ?? null,
      });
      return null;
    }
    if ([401, 403].includes(r.status)) {
      let body;
      try {
        body = JSON.parse(r.body);
      } catch {}
      const useful =
        /application\/problem\+json/i.test(r.contentType) &&
        body?.status === r.status &&
        typeof body?.detail === "string" &&
        Array.isArray(body?.next_steps) &&
        body.next_steps.some(
          (s) => s && typeof s.description === "string" && s.description.trim(),
        );
      add(
        `${id}.access`,
        useful ? "observed" : "review",
        useful
          ? "Observed an access denial with problem details and next-step guidance."
          : "Access denied; inspect auth/edge policy and recovery guidance. Do not remove protection to satisfy a scan.",
        { status: r.status },
      );
      return null;
    }
    return r;
  };
  const page = await checked("html", url);
  if (page) {
    if (page.status !== 200 || !/text\/html/i.test(page.contentType))
      add("html", "gap", "Target did not return 200 HTML.", {
        status: page.status,
        content_type: page.contentType,
      });
    else {
      const html = inspectHtml(page.body);
      add(
        "html",
        html.text.length ? "observed" : "gap",
        html.text.length
          ? "Text exists outside head/script/style/template nodes. Verify it contains the actual useful answer and is CSS-visible."
          : "No readable body text was found.",
        {
          text_characters: html.text.length,
          headings: html.headings,
          links: html.links,
          forms: html.forms,
        },
      );
      add(
        "html.meaning",
        "review",
        "Check representative list/detail/search pages and a no-JavaScript browser; this heuristic cannot establish semantic completeness.",
      );
    }
  }
  for (const [id, path] of [
    ["agent-guide", agents],
    ["llms", "/llms.txt"],
    ["openapi", openapi],
  ]) {
    const r = await checked(id, new URL(path, url));
    if (!r) continue;
    if (r.status !== 200) {
      add(
        id,
        "review",
        `No public ${id} document at this conventional path. Check linked documentation or configure the correct path.`,
        { status: r.status },
      );
      continue;
    }
    if (id === "openapi") {
      let schema;
      try {
        schema = JSON.parse(r.body);
      } catch {}
      const plausible =
        /json/i.test(r.contentType) &&
        typeof schema?.openapi === "string" &&
        schema?.paths &&
        typeof schema.paths === "object";
      add(
        id,
        plausible ? "observed" : "review",
        plausible
          ? "An OpenAPI-shaped JSON document exists; full schema validity and capability parity require further tests."
          : "Response is not a recognizable OpenAPI JSON document; a 200 fallback page is not API discovery.",
      );
    } else if (id === "llms") {
      const plausible =
        /text\/(plain|markdown)/i.test(r.contentType) &&
        /^#\s+\S/m.test(r.body) &&
        !/<html[\s>]/i.test(r.body);
      add(
        id,
        plausible ? "observed" : "review",
        plausible
          ? "A Markdown-shaped llms.txt index exists; review its links and accuracy."
          : "Response is not a recognizable text/Markdown index. llms.txt is optional.",
      );
    } else {
      const plausible =
        /text\/html/i.test(r.contentType) &&
        inspectHtml(r.body).text.length > 0;
      add(
        id,
        plausible ? "observed" : "review",
        plausible
          ? "An HTML document exists here; confirm it is actual agent onboarding, not a catch-all page."
          : "No readable HTML guide observed at this path.",
      );
    }
  }
  add(
    "capability-parity",
    "review",
    "Inventory product operations and verify API/MCP parity with authorized test accounts; no tool/write calls were made.",
  );
  add(
    "observability",
    "review",
    "Inspect server/edge instrumentation and sanitized synthetic events; public fetches cannot prove attribution or collection.",
  );
  return {
    format_version: "1",
    target: url.href,
    checked_at: new Date().toISOString(),
    user_agent: USER_AGENT,
    requests,
    findings,
  };
}
async function main(args) {
  if (args.includes("--help") || args.length === 0) {
    console.log(
      "Usage: npm run audit -- URL [--json] [--strict] [--agents /docs/agents] [--openapi /schema.json]",
    );
    return;
  }
  let target;
  const options = {};
  let json = false,
    strict = false;
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === "--json") json = true;
    else if (arg === "--strict") strict = true;
    else if (arg === "--agents" || arg === "--openapi") {
      if (!args[i + 1] || args[i + 1].startsWith("--"))
        throw new Error(`Missing value for ${arg}.`);
      options[arg.slice(2)] = args[++i];
    } else if (arg.startsWith("--") || target)
      throw new Error(`Unexpected argument: ${arg}`);
    else target = arg;
  }
  if (!target) throw new Error("A target URL is required.");
  const report = await audit(target, options);
  console.log(
    json
      ? JSON.stringify(report, null, 2)
      : report.findings
          .map((f) => `[${f.status.toUpperCase()}] ${f.id}: ${f.summary}`)
          .join("\n"),
  );
  process.exitCode = report.requests.some(
    (r) => r.error && ["network_error", "timeout"].includes(r.error),
  )
    ? 2
    : strict && report.findings.some((f) => f.status === "gap")
      ? 1
      : 0;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  main(process.argv.slice(2)).catch((error) => {
    console.error(error.message);
    process.exitCode = 2;
  });
