# Contributing

Keep this a practical, vendor-neutral playbook. Contributions should help someone implement or verify a capability, not just add another manifest or score.

- Include the problem, affected layer, primary sources and tested versions.
- Distinguish specification requirements from recommendations and optional proposals.
- Use synthetic/example.com data. No private product findings, customer data or secrets.
- For code changes: `npm ci`, `npm test`, `npm run check`. Add meaningful failure-path tests.
- For new framework recipes: include a reproducible fixture or clearly label unexecuted example code.
- Keep dependencies minimal and pinned in the lockfile. Do not add hosted telemetry or paid services.
- Update the handoff prompt/matrix when a new capability changes audit expectations.
- Open a PR; explain what was actually tested and what remains unknown.

## Responsible reports

Do not post credentials or exploitable findings against third-party products in public issues. This repository is a local educational toolkit, not an authorization to probe sites you don't control. Use the affected project's own security reporting channel for real product vulnerabilities.
