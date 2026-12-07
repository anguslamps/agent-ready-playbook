# Install the audit as an agent skill

[`skills/agent-ready-audit/SKILL.md`](../skills/agent-ready-audit/SKILL.md) packages the [audit prompt](../prompts/agent-audit.md) as an [Agent Skill](https://agentskills.io): a folder with a `SKILL.md` file whose YAML frontmatter (`name`, `description`) tells the agent when to load it. The skill does not copy the prompt. It tells the agent where to find it and to follow it, so the prompt stays the single source of truth.

Once installed, ask your agent something like "audit this repo for agent readiness" and it should pick up the skill. You can still paste the prompt by hand, as the README describes.

## Recommended: clone, then link

The skill works best next to a full checkout, because the prompt refers to `docs/`, `templates/` and the checker. Clone once to a stable location:

```sh
git clone https://github.com/anguslamps/agent-ready-playbook.git ~/agent-ready-playbook
```

Then link the skill folder into your agent's skills directory. The skill resolves its real path, so a symlink still finds the prompt two levels up.

**Claude Code**: personal skills live in `~/.claude/skills/`, project skills in `.claude/skills/` in your repository.

```sh
mkdir -p ~/.claude/skills
ln -s ~/agent-ready-playbook/skills/agent-ready-audit ~/.claude/skills/agent-ready-audit
```

**Codex and other agents that support Agent Skills**: link or copy the same folder into the skills directory your agent reads. Directory names differ between agents and versions (for example a user-level directory under the agent's home folder, or a shared `.agents/skills/` folder in the repository), so check your agent's current documentation.

To update, `git pull` in the checkout. Record the commit you audited with in the report (`git -C ~/agent-ready-playbook rev-parse HEAD`).

## Copying without a checkout

If you copy only the `agent-ready-audit` folder, the relative link to the prompt won't resolve. The skill then falls back to:

1. a checkout named by the `AGENT_READY_PLAYBOOK` environment variable, or
2. cloning or reading the playbook from GitHub. That needs network access, which some agents ask you to approve.

For reproducible audits, prefer a pinned checkout over reading `main`.

## Agents without skill support

Give the agent [`prompts/agent-audit.md`](../prompts/agent-audit.md) directly, or the one-paragraph prompt in the [README](../README.md#give-this-to-your-agent).

## Safety

The skill adds no tools or permissions. Everything in the prompt still applies: work in your own repository, check only origins you are authorized to test, and get explicit approval before deploying, changing crawl policy or touching real accounts.
