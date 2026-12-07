// Pure parsers for the read-only checker. No network access here: every
// function takes text that scripts/audit.mjs already fetched with GET.
import { parse } from "parse5";

// Values copied from the target into a report are bounded so a hostile or
// huge page cannot flood a pasted report. Reports stay evidence, not mirrors.
const MAX_ITEMS = 20;
const MAX_CHARS = 200;
export const clip = (s) =>
  String(s).length > MAX_CHARS
    ? `${String(s).slice(0, MAX_CHARS)}…`
    : String(s);
const capped = (list) => [...new Set(list.map(clip))].slice(0, MAX_ITEMS);

// Robots.txt product tokens that AI/agent operators document themselves.
// Reviewed 2026-12-06. This is a fixed, deliberately short list of tokens with
// a primary source; it is not a census of every crawler. Some user-initiated
// fetchers state that robots.txt may not apply to them (`ignoresRobotsNote`),
// so an explicit Disallow is a preference, not access control.
export const AI_AGENT_TOKENS = [
  // https://developers.openai.com/api/docs/bots
  { token: "GPTBot", operator: "OpenAI", purpose: "training" },
  { token: "OAI-SearchBot", operator: "OpenAI", purpose: "search" },
  {
    token: "ChatGPT-User",
    operator: "OpenAI",
    purpose: "user-initiated fetch",
    ignoresRobotsNote: true,
  },
  // https://support.claude.com/en/articles/8896518-does-anthropic-crawl-data-from-the-web-and-how-can-site-owners-block-the-crawler
  { token: "ClaudeBot", operator: "Anthropic", purpose: "training" },
  { token: "Claude-SearchBot", operator: "Anthropic", purpose: "search" },
  {
    token: "Claude-User",
    operator: "Anthropic",
    purpose: "user-initiated fetch",
  },
  // https://developers.google.com/search/docs/crawling-indexing/google-common-crawlers
  // (control token only; it never fetches pages itself)
  { token: "Google-Extended", operator: "Google", purpose: "AI use control" },
  // https://support.apple.com/en-us/119829 (control token only)
  {
    token: "Applebot-Extended",
    operator: "Apple",
    purpose: "AI training control",
  },
  // https://docs.perplexity.ai/guides/bots
  { token: "PerplexityBot", operator: "Perplexity", purpose: "search" },
  {
    token: "Perplexity-User",
    operator: "Perplexity",
    purpose: "user-initiated fetch",
    ignoresRobotsNote: true,
  },
  // https://developers.facebook.com/docs/sharing/webmasters/web-crawlers
  { token: "meta-externalagent", operator: "Meta", purpose: "training" },
  {
    token: "meta-externalfetcher",
    operator: "Meta",
    purpose: "user-initiated fetch",
    ignoresRobotsNote: true,
  },
  // https://commoncrawl.org/ccbot
  { token: "CCBot", operator: "Common Crawl", purpose: "open crawl corpus" },
];

// RFC 9309 §2.2.1: product tokens are letters, "_" and "-", matched
// case-insensitively. Mirrors robots-parser so named-group detection agrees
// with its allow/disallow decisions.
const productToken = (value) =>
  value.trim().startsWith("*")
    ? "*"
    : (value
        .trim()
        .toLowerCase()
        .match(/^[a-z_-]+/)?.[0] ?? "");

/**
 * Walks robots.txt records to find which user-agent groups are named and
 * which Content-Signal / Content-Usage lines belong to which group.
 * robots-parser decides allow/disallow; this only reports structure it hides.
 *
 * Content-Signal is a proposal published by Cloudflare (reviewed 2026-12-06):
 *   https://contentsignals.org/ and
 *   https://blog.cloudflare.com/content-signals-policy/
 *   e.g. `Content-Signal: search=yes, ai-input=yes, ai-train=no`
 * Content-Usage comes from the IETF AIPREF draft draft-ietf-aipref-attach
 * (an optional path then a draft-ietf-aipref-vocab preference). Both drafts
 * are still changing, so the value is reported raw, not interpreted:
 *   https://datatracker.ietf.org/doc/draft-ietf-aipref-attach/
 */
export function scanRobots(body) {
  const named = new Set();
  const contentSignals = [];
  const contentUsage = [];
  let group = [];
  let lastWasAgent = false;
  for (const raw of body.slice(0, 2097152).split(/\r\n|\r|\n/)) {
    const line = raw.replace(/#.*$/, "").trim();
    const match = line.match(/^([A-Za-z-]+)\s*:\s*(.*)$/);
    if (!match) continue;
    const key = match[1].toLowerCase();
    const value = match[2].trim();
    if (key === "user-agent") {
      if (!lastWasAgent) group = [];
      const token = productToken(value);
      if (token) {
        group.push(token);
        named.add(token);
      }
      lastWasAgent = true;
      continue;
    }
    lastWasAgent = false;
    if (key === "content-signal") {
      const signals = {};
      for (const part of value.split(",")) {
        const pair = part.trim().match(/^([a-z][a-z0-9-]*)\s*=\s*([a-z]+)$/i);
        if (pair)
          signals[clip(pair[1].toLowerCase())] = clip(pair[2].toLowerCase());
      }
      contentSignals.push({
        user_agents: capped(group),
        signals,
        parsed: Object.keys(signals).length > 0,
      });
    } else if (key === "content-usage") {
      contentUsage.push({ user_agents: capped(group), value: clip(value) });
    }
  }
  return {
    named,
    contentSignals: contentSignals.slice(0, MAX_ITEMS),
    contentUsage: contentUsage.slice(0, MAX_ITEMS),
  };
}

/**
 * For each known AI/agent token: is it named by its own group, and what does
 * the applicable group decide for `url`? Unnamed tokens fall back to `*`.
 */
export function agentPolicy(rules, scan, url) {
  const named = {};
  const unnamed = [];
  for (const {
    token,
    operator,
    purpose,
    ignoresRobotsNote,
  } of AI_AGENT_TOKENS) {
    if (!scan.named.has(token.toLowerCase())) {
      unnamed.push(token);
      continue;
    }
    named[token] = {
      operator,
      purpose,
      target:
        rules.isAllowed(String(url), token) === false
          ? "disallowed"
          : "allowed",
      ...(ignoresRobotsNote && { operator_says_robots_may_not_apply: true }),
    };
  }
  return { named, unnamed };
}

const MOUNT_IDS = new Set([
  "root",
  "app",
  "__next",
  "__nuxt",
  "___gatsby",
  "svelte",
]);
const attr = (node, name) =>
  node.attrs?.find((a) => a.name === name)?.value ?? null;
const relTokens = (node) =>
  (attr(node, "rel") || "").toLowerCase().split(/\s+/).filter(Boolean);
const textOf = (node) =>
  node.nodeName === "#text"
    ? node.value
    : (node.childNodes || []).map(textOf).join("");

/**
 * One parse5 pass. `text` keeps the existing rule (no head/script/style/
 * template/hidden content); <noscript> is now excluded too and counted
 * separately, because a "please enable JavaScript" notice is not the answer.
 */
export function inspectHtml(html) {
  const result = {
    text: [],
    headings: 0,
    links: 0,
    forms: 0,
    noscriptCharacters: 0,
    inlineScriptBytes: 0,
    externalScripts: 0,
    emptyMounts: [],
    jsonLd: [],
    canonicals: [],
    markdownAlternates: [],
    metaRobots: [],
  };
  function walk(node, skip = false) {
    const tag = node.tagName;
    if (tag === "script") {
      const type = (attr(node, "type") || "").trim().toLowerCase();
      if (type === "application/ld+json") result.jsonLd.push(textOf(node));
      else if (attr(node, "src") !== null) result.externalScripts++;
      else result.inlineScriptBytes += Buffer.byteLength(textOf(node));
      return;
    }
    if (tag === "link") {
      const rel = relTokens(node);
      const href = attr(node, "href");
      if (rel.includes("canonical") && href !== null)
        result.canonicals.push(href);
      if (
        rel.includes("alternate") &&
        href !== null &&
        /^text\/markdown\s*(;|$)/i.test((attr(node, "type") || "").trim())
      )
        result.markdownAlternates.push(href);
    }
    if (tag === "meta" && (attr(node, "name") || "").toLowerCase() === "robots")
      result.metaRobots.push(attr(node, "content") || "");
    if (tag === "noscript") {
      result.noscriptCharacters += textOf(node)
        .replace(/\s+/g, " ")
        .trim().length;
      return;
    }
    skip ||=
      ["style", "template", "head"].includes(tag) ||
      node.attrs?.some(
        (a) =>
          a.name === "hidden" ||
          (a.name === "aria-hidden" && a.value === "true"),
      );
    if (!skip) {
      if (node.nodeName === "#text") result.text.push(node.value);
      if (/^h[1-6]$/.test(tag)) result.headings++;
      if (
        tag === "a" &&
        node.attrs?.some(
          (a) => a.name === "href" && a.value && !/^javascript:/i.test(a.value),
        )
      )
        result.links++;
      if (tag === "form") result.forms++;
      const id = attr(node, "id");
      if (
        (MOUNT_IDS.has(id) || tag === "app-root") &&
        (node.childNodes || []).every((c) =>
          c.nodeName === "#text"
            ? !c.value.trim()
            : ["#comment", "script", "noscript"].includes(c.nodeName),
        )
      )
        result.emptyMounts.push(id ? `#${id}` : tag);
    }
    // Head is skipped for text but still walked for link/meta/JSON-LD.
    for (const child of node.childNodes || []) walk(child, skip);
  }
  walk(parse(html));
  return {
    ...result,
    emptyMounts: capped(result.emptyMounts),
    text: result.text.join(" ").replace(/\s+/g, " ").trim(),
  };
}

/** schema.org types from top-level JSON-LD nodes and @graph members. */
export function jsonLdSummary(blocks) {
  const types = [];
  let valid = 0;
  let invalid = 0;
  const collect = (node) => {
    if (Array.isArray(node)) return node.forEach(collect);
    if (!node || typeof node !== "object") return;
    const t = node["@type"];
    for (const value of Array.isArray(t) ? t : [t])
      if (typeof value === "string" && value) types.push(value);
    if (Array.isArray(node["@graph"])) node["@graph"].forEach(collect);
  };
  for (const block of blocks) {
    try {
      collect(JSON.parse(block));
      valid++;
    } catch {
      invalid++;
    }
  }
  return { blocks: blocks.length, valid, invalid, types: capped(types).sort() };
}

const VALUED = new Set([
  "max-snippet",
  "max-image-preview",
  "max-video-preview",
  "unavailable_after",
]);
/**
 * Splits robots meta/X-Robots-Tag values into general directives and
 * crawler-scoped ones ("googlebot: noindex"). Only general directives are
 * used for conflict checks; scoped ones are reported as evidence.
 */
export function robotsDirectives(values) {
  const general = new Set();
  const scoped = [];
  for (const value of values) {
    let scope = null;
    for (const part of value.split(",")) {
      let token = part.trim().toLowerCase();
      const m = token.match(/^([a-z0-9_-]+)\s*:\s*(.*)$/);
      if (m && !VALUED.has(m[1])) {
        scope = m[1];
        token = m[2].trim();
      }
      if (!token) continue;
      const name = token.split(":")[0].trim();
      if (scope) scoped.push(clip(`${scope}: ${name}`));
      else general.add(name);
    }
  }
  return {
    general: [...general].map(clip).slice(0, MAX_ITEMS),
    scoped: capped(scoped),
    noindex: general.has("noindex") || general.has("none"),
    nofollow: general.has("nofollow") || general.has("none"),
    explicitIndex: general.has("index") || general.has("all"),
  };
}

const MARKUP = /^\s*(<!doctype html|<html[\s>]|<head[\s>]|<body[\s>])/i;
export const looksLikeHtml = (body) => MARKUP.test(body || "");

/** Classifies a fetched sitemap body without fetching anything it lists. */
export function sitemapShape(contentType, body) {
  if (/gzip|x-gzip|octet-stream/i.test(contentType))
    return { kind: "compressed" };
  if (looksLikeHtml(body)) return { kind: "html" };
  // Not an XML validator: root-element and <loc> counting only.
  const root = body.match(/<(?:[\w-]+:)?(urlset|sitemapindex)[\s>]/i)?.[1];
  if (root)
    return {
      kind: root.toLowerCase(),
      loc_entries: (body.match(/<(?:[\w-]+:)?loc[\s>]/gi) || []).length,
    };
  // sitemaps.org also allows a UTF-8 text file with one URL per line.
  const lines = body
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (
    /text\/plain/i.test(contentType) &&
    lines.length &&
    lines.every((l) => /^https?:\/\/\S+$/i.test(l))
  )
    return { kind: "text", loc_entries: lines.length };
  return { kind: "unrecognized" };
}
