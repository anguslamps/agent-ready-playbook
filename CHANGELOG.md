# Changelog

Notable changes to this project are recorded here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow [Semantic Versioning](https://semver.org/spec/v2.0.0.html). For the checker, the JSON report's `format_version`, CLI flags and exit codes are the public interface.

## [Unreleased]

In flight as separate pull requests; entries move under a version when released.

### Added

- Checker: additional detection signals.
- Remote MCP server example with OAuth authorization.
- Stack-specific implementation recipes.
- Reusable composite GitHub Action (`action.yml`) that runs the checker against a URL, writes findings to the job summary and exposes counts and the exit code as outputs. See [docs/github-action.md](docs/github-action.md).
- Agent skill `skills/agent-ready-audit` wrapping the audit prompt, with install notes in [docs/agent-skill.md](docs/agent-skill.md).
- Community health files: security policy, Contributor Covenant 2.1 code of conduct, issue forms, pull request template, CODEOWNERS and Dependabot configuration.
- CI: a job that exercises the GitHub Action against local fixtures, a weekly external link check, and workflow concurrency.

### Changed

- Research accuracy pass across the guides and research notes.

## [0.1.0] - 2026-12-07

Initial public release.

### Added

- Five deep-dive guides: HTML, API + MCP, errors, discovery and observability, plus the adoption path, checklist and research notes.
- Handoff prompt for coding agents (`prompts/agent-audit.md`).
- Templates: capability matrix, audit report, agent guide, `llms.txt`, `robots.txt`, problem details and telemetry event.
- Read-only HTTP checker (`npm run audit`) with `--json`, `--strict`, `--openapi` and `--agents`.
- Local reference app with HTML, a JSON API, a stdio MCP adapter, structured errors and discovery files, with tests using real HTTP and MCP clients.

[Unreleased]: https://github.com/anguslamps/agent-ready-playbook/compare/ceee781...HEAD
[0.1.0]: https://github.com/anguslamps/agent-ready-playbook/commit/ceee781
