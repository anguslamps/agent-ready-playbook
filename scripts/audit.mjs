#!/usr/bin/env node
import robotsParser from "robots-parser";
import { realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  agentPolicy,
  clip,
  inspectHtml,
  jsonLdSummary,
  looksLikeHtml,
  robotsDirectives,
  scanRobots,
  sitemapShape,
} from "./audit-signals.mjs";
import { formatHuman, formatMarkdown } from "./audit-format.mjs";

export { inspectHtml };
export const USER_AGENT =
  "agent-ready-audit/0.1 (+https://github.com/anguslamps/agent-ready-playbook)";
const DEFAULT_ACCEPT = "text/html, application/json, text/plain;q=0.9";
// Below this many characters of pre-JavaScript text, a page is treated as
// "little text". A heuristic threshold, not a standard.
export const MIN_TEXT_CHARACTERS = 200;
const KEPT_HEADERS = ["x-robots-tag", "vary"];

export async function fetchEvidence(
  url,
  {
    timeoutMs = 10000,
    maxBytes = 1048576,
    maxRedirects = 5,
    isAllowed = () => true,
    accept = DEFAULT_ACCEPT,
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
        headers: { "User-Agent": USER_AGENT, Accept: accept },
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
      const headers = {};
      for (const name of KEPT_HEADERS) {
        const value = response.headers.get(name);
        if (value !== null) headers[name] = value;
      }
      return {
        url: current.href,
        status: response.status,
        contentType: response.headers.get("content-type") || "",
        headers,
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

const sameOrigin = (u, origin) =>
  u.origin === origin && !u.username && !u.password;
const resolveUrl = (href, base) => {
  try {
    return new URL(href, base);
  } catch {
    return null;
  }
};
const withoutHash = (u) => {
  const copy = new URL(u);
  copy.hash = "";
  return copy.href;
};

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
  const fetchOne = async (u, options = {}) => {
    const r = await fetcher(u, options);
    requests.push({
      url: r.url,
      ...(options.accept && { accept: options.accept }),
      status: r.status ?? null,
      content_type: r.contentType ?? null,
      error: r.error ?? null,
    });
    return r;
  };

  // 1. Crawler policy.
  const robotsUrl = new URL("/robots.txt", url);
  const robots = await fetchOne(robotsUrl);
  let rules;
  let scan;
  let mayFetch = false;
  if (
    !robots.error &&
    robots.status === 200 &&
    /text\/plain/i.test(robots.contentType) &&
    /^user-agent\s*:\s*\S/im.test(robots.body)
  ) {
    rules = robotsParser(robotsUrl.href, robots.body);
    scan = scanRobots(robots.body);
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
  if (rules) {
    const policy = agentPolicy(rules, scan, url);
    const count = Object.keys(policy.named).length;
    add(
      "robots.agents",
      count ? "observed" : "review",
      count
        ? `${count} documented AI/agent user-agent token(s) have their own robots.txt group; decisions shown are for the target URL. Robots rules are preferences, not access control.`
        : "No documented AI/agent user-agent token has its own group; those agents fall back to the * group. Decide whether that is intended.",
      { named: policy.named, unnamed: policy.unnamed },
    );
    if (scan.contentSignals.length || scan.contentUsage.length) {
      const parsed = scan.contentSignals.some((s) => s.parsed);
      add(
        "robots.content-signal",
        parsed || scan.contentUsage.length ? "observed" : "review",
        parsed || scan.contentUsage.length
          ? "Usage-preference lines found in robots.txt. Content-Signal is a Cloudflare-published proposal and Content-Usage an IETF AIPREF draft; neither is a ratified standard or an enforcement mechanism."
          : "Content-Signal lines found but none parsed as key=value pairs (proposal syntax: `Content-Signal: search=yes, ai-train=no`).",
        {
          content_signal: scan.contentSignals,
          content_usage: scan.contentUsage,
        },
      );
    }
  }

  const permitted = (u) =>
    mayFetch && rules?.isAllowed(String(u), USER_AGENT) !== false;
  // Fetch under robots policy without recording a finding; callers decide.
  const attempt = async (u, options = {}) => {
    if (!permitted(u)) return { skipped: true };
    const r = await fetchOne(u, { ...options, isAllowed: permitted });
    return { r };
  };
  const checked = async (id, u, options) => {
    const { skipped, r } = await attempt(u, options);
    if (skipped) {
      add(
        id,
        "review",
        "Skipped: crawler policy disallows this URL or could not be established.",
      );
      return null;
    }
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

  // 2. Target page.
  const page = await checked("html", url);
  let html;
  if (page) {
    if (page.status !== 200 || !/text\/html/i.test(page.contentType))
      add("html", "gap", "Target did not return 200 HTML.", {
        status: page.status,
        content_type: page.contentType,
      });
    else html = inspectHtml(page.body);
  }
  if (html) {
    const pageUrl = new URL(page.url);
    add(
      "html",
      html.text.length ? "observed" : "gap",
      html.text.length
        ? "Text exists outside head/script/style/template/noscript nodes. Verify it contains the actual useful answer and is CSS-visible."
        : html.noscriptCharacters
          ? "No readable body text was found outside <noscript>; a JavaScript notice is not the content."
          : "No readable body text was found.",
      {
        text_characters: html.text.length,
        noscript_characters: html.noscriptCharacters,
        headings: html.headings,
        links: html.links,
        forms: html.forms,
      },
    );
    const little = html.text.length < MIN_TEXT_CHARACTERS;
    const shell = little && html.emptyMounts.length > 0;
    add(
      "html.prerender",
      shell ? "gap" : little ? "review" : "observed",
      shell
        ? "Looks like a client-rendered app shell: an empty mount element and little text before JavaScript runs. Agents that don't execute JavaScript see almost nothing."
        : little
          ? `Fewer than ${MIN_TEXT_CHARACTERS} characters of text before JavaScript runs. Fine for a tiny page; otherwise render the answer server-side.`
          : `At least ${MIN_TEXT_CHARACTERS} characters of text are present before JavaScript runs.`,
      {
        text_characters: html.text.length,
        html_bytes: Buffer.byteLength(page.body),
        inline_script_bytes: html.inlineScriptBytes,
        external_scripts: html.externalScripts,
        empty_mount_elements: html.emptyMounts,
      },
    );
    add(
      "html.meaning",
      "review",
      "Check representative list/detail/search pages and a no-JavaScript browser; this heuristic cannot establish semantic completeness.",
    );

    // Structured data: parseability only, not schema.org validation.
    const ld = jsonLdSummary(html.jsonLd);
    add(
      "structured-data",
      ld.invalid ? "gap" : ld.blocks ? "observed" : "review",
      ld.invalid
        ? `${ld.invalid} of ${ld.blocks} JSON-LD block(s) are not valid JSON; consumers will drop them.`
        : ld.blocks
          ? "JSON-LD parsed as JSON. Types are listed as found; vocabulary and rich-result rules were not validated. It should describe, not replace, the visible answer."
          : "No JSON-LD found. Optional; microdata/RDFa were not checked.",
      ld,
    );

    // Canonical URL (HTML link element only).
    const canon = [
      ...new Set(
        html.canonicals.map((h) => {
          const u = resolveUrl(h, pageUrl);
          return u ? withoutHash(u) : null;
        }),
      ),
    ];
    const canonical = canon.length === 1 && canon[0] ? new URL(canon[0]) : null;
    const pointsElsewhere = Boolean(
      canonical && canonical.href !== withoutHash(pageUrl),
    );
    const canonEvidence = {
      declared: html.canonicals.slice(0, 5).map(clip),
      page_url: clip(pageUrl.href),
    };
    if (!html.canonicals.length)
      add(
        "html.canonical",
        "review",
        "No <link rel=canonical>. Optional; it tells agents and indexers which URL to cite. HTTP Link headers were not checked.",
      );
    else if (canon.length > 1)
      add(
        "html.canonical",
        "review",
        "Multiple different canonical URLs are declared; indexers may ignore all of them. Keep one.",
        canonEvidence,
      );
    else if (!canonical)
      add(
        "html.canonical",
        "review",
        "The canonical link's href could not be resolved as a URL.",
        canonEvidence,
      );
    else if (!sameOrigin(canonical, url.origin))
      add(
        "html.canonical",
        "review",
        "The canonical URL is on another origin. Audit that origin; it was not fetched.",
        canonEvidence,
      );
    else
      add(
        "html.canonical",
        pointsElsewhere ? "review" : "observed",
        pointsElsewhere
          ? "The canonical URL differs from the fetched URL. Audit the canonical URL as well; it was not fetched."
          : "A single self-referencing canonical URL is declared.",
        canonEvidence,
      );

    // Indexing directives: meta robots + X-Robots-Tag.
    const meta = robotsDirectives(html.metaRobots);
    const xrt = page.headers?.["x-robots-tag"];
    const header = robotsDirectives(xrt ? [xrt] : []);
    const noindex = meta.noindex || header.noindex;
    const nofollow = meta.nofollow || header.nofollow;
    const conflicts = [];
    if (
      (meta.noindex && header.explicitIndex) ||
      (header.noindex && meta.explicitIndex)
    )
      conflicts.push("meta_robots_and_x_robots_tag_disagree");
    if (
      noindex &&
      (pointsElsewhere || (canonical && !sameOrigin(canonical, url.origin)))
    )
      conflicts.push("noindex_with_canonical_elsewhere");
    add(
      "html.indexing",
      conflicts.length || noindex || nofollow ? "review" : "observed",
      conflicts.length
        ? "Conflicting indexing signals; crawlers generally apply the most restrictive. Pick one intent."
        : noindex || nofollow
          ? `The page sets ${[noindex && "noindex", nofollow && "nofollow"].filter(Boolean).join(" and ")}. If agents and search should find or follow this page, remove it; if deliberate, ignore.`
          : "No general noindex/nofollow directive in meta robots or X-Robots-Tag. Crawler-specific directives are listed as evidence only.",
      {
        meta_robots: meta.general,
        x_robots_tag: header.general,
        scoped: [...meta.scoped, ...header.scoped],
        conflicts,
      },
    );

    // 3. Markdown representations. Not a standard: review, never gap.
    const markdown = { negotiation: null, link: null };
    const isMarkdown = (r, types) =>
      Boolean(
        r &&
        !r.error &&
        r.status === 200 &&
        types.test(r.contentType || "") &&
        !looksLikeHtml(r.body),
      );
    const neg = await attempt(url, {
      accept: "text/markdown, text/html;q=0.1",
    });
    if (neg.r) {
      const ok = isMarkdown(neg.r, /^\s*text\/(x-)?markdown/i);
      const vary = neg.r.headers?.vary || "";
      markdown.negotiation = {
        status: neg.r.status ?? null,
        content_type: neg.r.contentType ?? null,
        error: neg.r.error ?? null,
        markdown: ok,
        ...(ok && {
          vary_accept: /(^|,)\s*(accept|\*)\s*(,|$)/i.test(vary),
        }),
      };
    }
    if (html.markdownAlternates.length) {
      const href = resolveUrl(html.markdownAlternates[0], pageUrl);
      markdown.link = {
        href: clip(html.markdownAlternates[0]),
        fetched: false,
      };
      if (href && sameOrigin(href, url.origin)) {
        const alt = await attempt(href, {
          accept: "text/markdown, text/plain;q=0.9",
        });
        if (alt.r)
          Object.assign(markdown.link, {
            fetched: true,
            status: alt.r.status ?? null,
            content_type: alt.r.contentType ?? null,
            error: alt.r.error ?? null,
            markdown: isMarkdown(alt.r, /^\s*text\/((x-)?markdown|plain)/i),
          });
      }
    }
    const negOk = markdown.negotiation?.markdown;
    const linkOk = markdown.link?.markdown;
    const linkBroken = markdown.link?.fetched && !linkOk;
    add(
      "markdown",
      (negOk || linkOk) &&
        !linkBroken &&
        markdown.negotiation?.vary_accept !== false
        ? "observed"
        : "review",
      linkBroken
        ? "A Markdown alternate is declared but did not return Markdown. Fix or remove the link."
        : markdown.link && !markdown.link.fetched
          ? "A Markdown alternate is declared but was not fetched (cross-origin, unresolvable or disallowed by robots)."
          : negOk && markdown.negotiation.vary_accept === false
            ? "Markdown is served for Accept: text/markdown, but the response lacks Vary: Accept; shared caches may serve the wrong representation."
            : negOk || linkOk
              ? "A Markdown representation was observed. Neither alternate links nor Accept negotiation for Markdown is a standard; keep it current with the HTML."
              : "No Markdown representation observed (link rel=alternate type=text/markdown or Accept: text/markdown). Optional; not a standard.",
      markdown,
    );
  }

  // 4. Sitemap declared in robots.txt: one same-origin GET, no recursion.
  if (rules) {
    const declared = rules.getSitemaps();
    const first = declared.length ? resolveUrl(declared[0], robotsUrl) : null;
    const evidence = { declared: declared.slice(0, 5).map(clip) };
    if (!declared.length)
      add(
        "sitemap",
        "review",
        "No Sitemap line in robots.txt. Optional; other locations were not probed.",
      );
    else if (!first || !sameOrigin(first, url.origin))
      add(
        "sitemap",
        "review",
        "The first declared sitemap is on another origin or unparseable; it was not fetched.",
        evidence,
      );
    else {
      const { skipped, r } = await attempt(first, {
        accept: "application/xml, text/xml, text/plain;q=0.9",
      });
      if (skipped)
        add(
          "sitemap",
          "review",
          "Skipped: crawler policy disallows the declared sitemap.",
          evidence,
        );
      else if (r.error)
        add(
          "sitemap",
          "review",
          r.error === "body_limit"
            ? "The declared sitemap exceeds the 1 MiB inspection limit; it was not parsed."
            : `Could not inspect the declared sitemap: ${r.error}.`,
          { ...evidence, status: r.status ?? null },
        );
      else {
        const shape =
          r.status === 200 ? sitemapShape(r.contentType, r.body) : null;
        const ok =
          shape && ["urlset", "sitemapindex", "text"].includes(shape.kind);
        add(
          "sitemap",
          ok ? "observed" : shape?.kind === "compressed" ? "review" : "gap",
          ok
            ? "The declared sitemap is reachable and has a sitemap shape. Entries were counted, not fetched or validated."
            : shape?.kind === "compressed"
              ? "The declared sitemap is compressed; it was not decompressed or inspected."
              : "The sitemap declared in robots.txt did not return a recognizable sitemap. Fix the URL or the file.",
          {
            ...evidence,
            status: r.status,
            content_type: r.contentType,
            ...(shape && { shape }),
          },
        );
      }
    }
  }

  // 5. Discovery conventions (our default filenames, not standards).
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

export const USAGE = `Usage: agent-ready-audit URL [options]
       npm run audit -- URL [options]

Options:
  --format human|json|markdown  Output format (default: human)
  --json                        Same as --format json
  --strict                      Exit 1 if any gap was found
  --agents /docs/agents         Agent guide path (default: /agents)
  --openapi /schema.json        OpenAPI path (default: /openapi.json)

GET only. Results are observed / gap / review, never a score.`;
const FORMATS = {
  human: formatHuman,
  json: (report) => JSON.stringify(report, null, 2),
  markdown: formatMarkdown,
};

/** CLI entry. Returns the exit code; throws on usage errors. */
export async function main(args, { log = console.log } = {}) {
  if (args.includes("--help") || args.length === 0) {
    log(USAGE);
    return 0;
  }
  let target;
  const options = {};
  let format = "human",
    strict = false;
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === "--json") format = "json";
    else if (arg === "--strict") strict = true;
    else if (["--agents", "--openapi", "--format"].includes(arg)) {
      if (!args[i + 1] || args[i + 1].startsWith("--"))
        throw new Error(`Missing value for ${arg}.`);
      const value = args[++i];
      if (arg !== "--format") options[arg.slice(2)] = value;
      else if (Object.hasOwn(FORMATS, value)) format = value;
      else
        throw new Error(
          `Unknown format: ${value}. Use human, json or markdown.`,
        );
    } else if (arg.startsWith("--") || target)
      throw new Error(`Unexpected argument: ${arg}`);
    else target = arg;
  }
  if (!target) throw new Error("A target URL is required.");
  const report = await audit(target, options);
  log(FORMATS[format](report));
  return report.requests.some(
    (r) => r.error && ["network_error", "timeout"].includes(r.error),
  )
    ? 2
    : strict && report.findings.some((f) => f.status === "gap")
      ? 1
      : 0;
}

// Run as a CLI when invoked directly, including through an npm/npx bin
// symlink (argv[1] is then the link, so compare real paths).
const invokedDirectly = (() => {
  try {
    return (
      Boolean(process.argv[1]) &&
      realpathSync(process.argv[1]) ===
        realpathSync(fileURLToPath(import.meta.url))
    );
  } catch {
    return false;
  }
})();
if (invokedDirectly)
  main(process.argv.slice(2)).then(
    (code) => {
      process.exitCode = code;
    },
    (error) => {
      console.error(error.message);
      process.exitCode = 2;
    },
  );
