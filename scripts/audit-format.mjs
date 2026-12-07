// Report renderers. Target-derived values (URLs, types, directives) only
// appear inside code spans, so a hostile page cannot inject Markdown or HTML
// into a report pasted into a pull request.

export function formatHuman(report) {
  return report.findings
    .map((f) => `[${f.status.toUpperCase()}] ${f.id}: ${f.summary}`)
    .join("\n");
}

// A code span whose fence is longer than any backtick run inside it
// (CommonMark §6.1). Newlines are flattened; inside GFM table cells pipes
// must be escaped even within code spans.
export function code(value, { table = false } = {}) {
  let text = String(value).replace(/[\r\n]+/g, " ");
  if (table) text = text.replace(/\|/g, "\\|");
  const longest = Math.max(
    0,
    ...(text.match(/`+/g) || []).map((r) => r.length),
  );
  const fence = "`".repeat(longest + 1);
  const pad = text.startsWith("`") || text.endsWith("`") ? " " : "";
  return `${fence}${pad}${text}${pad}${fence}`;
}
const T = { table: true };
// Summaries are our own prose but mention tags such as <noscript>; escape
// them so GitHub renders text, not HTML.
const cell = (text) =>
  String(text)
    .replace(/[\r\n]+/g, " ")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/\|/g, "\\|");

export function formatMarkdown(report) {
  const counts = { observed: 0, gap: 0, review: 0 };
  for (const f of report.findings) counts[f.status]++;
  const lines = [
    "## Agent-readiness checker report",
    "",
    `- Target: ${code(report.target)}`,
    `- Checked at: ${code(report.checked_at)}`,
    `- User agent: ${code(report.user_agent)}`,
    `- Findings: ${counts.observed} observed, ${counts.gap} gap, ${counts.review} review`,
    "",
    "Read-only GET checks. `observed` means a narrowly described signal exists, not that the site is ready; `review` items need a human. This is not a score.",
    "",
    "| Status | Check | Summary |",
    "| --- | --- | --- |",
    ...report.findings.map(
      (f) => `| ${f.status} | ${code(f.id, T)} | ${cell(f.summary)} |`,
    ),
    "",
  ];
  const withEvidence = report.findings.filter(
    (f) => f.evidence && Object.keys(f.evidence).length,
  );
  if (withEvidence.length) {
    lines.push("<details><summary>Evidence</summary>", "");
    for (const f of withEvidence)
      lines.push(`- ${code(f.id)}: ${code(JSON.stringify(f.evidence))}`);
    lines.push("", "</details>", "");
  }
  lines.push(
    "<details><summary>Requests</summary>",
    "",
    "| URL | Accept | Status | Content type | Error |",
    "| --- | --- | --- | --- | --- |",
    ...report.requests.map(
      (r) =>
        `| ${code(r.url, T)} | ${r.accept ? code(r.accept, T) : "default"} | ${r.status ?? ""} | ${r.content_type ? code(r.content_type, T) : ""} | ${r.error ?? ""} |`,
    ),
    "",
    "</details>",
  );
  return lines.join("\n");
}
