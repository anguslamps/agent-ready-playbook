# Run the checker in GitHub Actions

The repository root is a composite GitHub Action ([`action.yml`](../action.yml)). It runs the same read-only checker as `npm run audit` ([limits](checker.md)) against one URL, writes the findings to the job summary and exposes the counts as step outputs.

It is a smoke test for public surfaces, **not a readiness gate**. A passing run cannot prove that authenticated journeys, API/MCP parity or authorization work. Build the real gate from your capability matrix and acceptance tests.

## Quick start

Check a preview or staging deployment you control:

```yaml
name: Agent-ready smoke test
on:
  pull_request:
permissions:
  contents: read
jobs:
  audit:
    runs-on: ubuntu-latest
    steps:
      - uses: anguslamps/agent-ready-playbook@<commit-sha> # pin a full commit SHA
        with:
          url: https://staging.example.com/
```

Pin a full commit SHA rather than a branch, as you would for any third-party action. There are no release tags yet. When there are, Dependabot can keep the pin current.

### Against a server started in the same job

This is how this repository tests the action. Nothing leaves the runner.

```yaml
steps:
  - uses: actions/checkout@<commit-sha>
  - run: npm ci && (npm start > server.log 2>&1 &)
  - run: |
      for _ in $(seq 1 30); do curl -fsS -o /dev/null http://127.0.0.1:3000/ && exit 0; sleep 1; done
      cat server.log; exit 1
  - uses: anguslamps/agent-ready-playbook@<commit-sha>
    with:
      url: http://127.0.0.1:3000/
      strict: "true"
```

## Inputs

| Input           | Default  | Meaning                                                                                                                                |
| --------------- | -------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| `url`           | required | Absolute http(s) URL. Only scan origins you own or are authorized to test.                                                             |
| `strict`        | `false`  | `true` passes `--strict`: exit 1 when any finding is a `gap`.                                                                          |
| `openapi`       | empty    | Same-origin path passed as `--openapi`. Empty means the checker default, `/openapi.json`.                                              |
| `agents`        | empty    | Same-origin path passed as `--agents`. Empty means the checker default, `/agents`.                                                     |
| `fail-on-error` | `true`   | `true` fails the step on exit 1 or 2. `false` always succeeds, so you can branch on the outputs.                                       |
| `setup-node`    | `true`   | Installs Node.js with `actions/setup-node`. Set `false` if the job already has Node.js 22+ and you don't want the action to change it. |
| `node-version`  | `22`     | Node.js version used when `setup-node` is `true`.                                                                                      |

## Outputs

| Output                       | Meaning                                                                                                                             |
| ---------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| `exit-code`                  | `0` the checker ran, `1` strict mode found gaps, `2` usage or network/timeout error.                                                |
| `result`                     | `ok`, `gaps` or `error`, matching the exit code.                                                                                    |
| `observed`, `gaps`, `review` | Number of findings with each status.                                                                                                |
| `report-path`                | Path of the JSON report on the runner, empty if none was produced. Upload it with `actions/upload-artifact` if you want to keep it. |

Example: warn instead of failing, then act on the result.

```yaml
- id: audit
  uses: anguslamps/agent-ready-playbook@<commit-sha>
  with:
    url: https://staging.example.com/
    strict: "true"
    fail-on-error: "false"
- if: steps.audit.outputs.result == 'gaps'
  run: echo "::warning::${{ steps.audit.outputs.gaps }} agent-readiness gap(s); see the job summary."
```

## Exit codes

The action maps the checker's codes directly ([details](checker.md#ci-and-exit-codes)):

- **0**: HTTP checks ran. Gaps and review items may still exist; read the summary.
- **1**: only with `strict: "true"`, at least one `gap`. HTTP 401/403/429/5xx are evidence, not errors, and do not by themselves cause exit 1.
- **2**: bad input (for example an invalid URL) or a network error/timeout. The summary shows stderr when no JSON report was produced.

With `fail-on-error: "true"` (the default), exit 1 or 2 fails the step with an error annotation. With `"false"` it becomes a warning annotation and the step succeeds.

## What it does on the runner

1. Optionally sets up Node.js.
2. Runs `npm ci --omit=dev --ignore-scripts` in the action's own directory to install the checker's pinned dependencies. It does not touch your workspace or `node_modules`.
3. Runs `node scripts/audit.mjs <url> --json [--strict] [--openapi …] [--agents …]`. Inputs reach the shell as environment variables, not interpolated into the script.
4. Writes a findings table and a requests table to `$GITHUB_STEP_SUMMARY`. The report contains statuses, content types and URLs, not page bodies. Review target URLs before sharing a run publicly; paths and query strings can be sensitive.

The checker sends GET requests only, to the target origin. It sends no credentials and runs no JavaScript. Do not point it at origins you are not authorized to test, and never spoof a trusted user agent to get past access control.
