# Security policy

This repository is a local educational toolkit: guides, templates, a read-only HTTP checker, a GitHub Action and a local-only reference app. It is not a hosted service and holds no user data.

## Reporting a vulnerability in this repository

Report privately through GitHub: open the repository's **Security** tab and choose **Report a vulnerability** ([private vulnerability reporting](https://docs.github.com/en/code-security/security-advisories/guidance-on-reporting-and-writing-information-about-vulnerabilities/privately-reporting-a-security-vulnerability)). Only the maintainers can see the report. Please do not open a public issue, pull request or discussion for a suspected vulnerability.

In scope, for example:

- The checker (`scripts/audit.mjs`) sending requests or data anywhere other than the target origin, following cross-origin redirects, sending credentials, or ignoring its documented size, time or crawl-policy limits.
- The GitHub Action (`action.yml`) allowing input injection, leaking secrets, or writing outside the runner's temp directory and job summary.
- The reference app or MCP adapter behaving unsafely in a way the guides would then teach others to copy.
- Guidance in the docs or templates that would lead an adopter to weaken authentication, expose private content or mis-handle personal data.
- Compromised or vulnerable pinned dependencies or actions.

Include the affected file and commit, steps to reproduce with synthetic data (use `example.com` or `127.0.0.1`), the impact you expect and any fix you suggest. We aim to acknowledge reports within 7 days. This is a volunteer-maintained project with no bug bounty. We'll credit reporters in the advisory unless you prefer otherwise.

## Vulnerabilities in other products

This project does not accept reports about third-party sites or products, including ones you found with the checker. Use that product's own security contact (often listed in its `/.well-known/security.txt`). Do not post credentials or exploitable findings against other products in issues here.

The checker and the audit prompt are not authorization to probe systems you don't own or have permission to test. See [Responsible reports](CONTRIBUTING.md#responsible-reports).

## Supported versions

Only the latest commit on `main` is supported. Fixes are not backported.
