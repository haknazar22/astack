# astack

astack wires scattered community agent skills into five unified workflows across editors, without vendoring their code. It gives developers a consistent path from a blank repository to a shipped change while upstream authors keep ownership.

[![CI: Doctor](https://github.com/haknazar22/astack/actions/workflows/doctor.yml/badge.svg)](https://github.com/haknazar22/astack/actions/workflows/doctor.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](LICENSE)
[![Node.js 18+](https://img.shields.io/badge/Node.js-18%2B-339933?logo=node.js&logoColor=white)](https://nodejs.org/)

## Install and commands

Requires Node.js 18+, npm/npx, Git, and network access. Run from a terminal on macOS, Linux, or Windows. With no subcommand, the CLI runs `init`.

```bash
# Install all five workflows (the default)
npx astack init

# Install only the listed workflows and their upstream skills
npx astack init --only ideation,build

# Install all workflows and optional Claude Code/Cursor guard hooks
npx astack init --hooks

# Install every workflow except test
npx astack --skip test

# Initialize this project's stack state and mistakes log
npx astack state

# Refresh upstream checkouts and skill links
npx astack update

# Change the selection and refresh it
npx astack update --only ideation,build

# Check skill links, instruction blocks, and declared upstream prerequisites
npx astack doctor

# Check links and instruction blocks only (skip upstream probes)
npx astack doctor --links-only

# Check for upstream commits; results are cached for seven days
npx astack check

# Check a command or JSON hook payload against guardrails
npx astack guard "git reset --hard"

# Restore the latest astack checkpoint (undo is an alias)
npx astack rollback

# Remove astack-owned links, instruction blocks, and ~/.astack
npx astack uninstall
```

If the npm package is unavailable, use the GitHub fallback: `npx github:haknazar22/astack init`.

`init` installs all five workflows by default. `--only` and `--skip` accept comma-separated workflow names and cannot be combined. astack sparse-clones only upstream sources required by the selection, links only selected command skills, and filters the marked instruction blocks to those commands. The selection is saved in `~/.astack/selection.json`; `update` and `doctor` reuse it unless `update` receives new selection flags. `init --hooks` installs optional local guard hooks; `init` also enables them when run inside a project containing `.claude/` or `.cursor/`. Modified upstream checkouts and unrelated skill paths are protected; `uninstall` also refuses to delete modified checkouts.

`doctor` checks selected links and instruction blocks, then runs configured prerequisite probes from `registry.json`. It prints color-coded `[PASS]`, `[WARN]`, or `[MISSING]` rows with a fix command or URL. The gstack Chromium probe launches and closes a local browser without installing anything. Sources without automated probes are reported as warnings. `doctor --links-only` skips upstream probes. `check` retains cached update notices if a network request fails. `guard` accepts a shell command argument or JSON from stdin for manual/CI checks.

## Quickstart walkthrough

Example: a new, empty Git repository called `inventory-api`.

1. Run `npx astack init` once, then open the repository in a supported editor with Agent Skills enabled.
2. In a new chat, run `/start` (or `$start` in Codex).
3. `/start` detects the stack, creates missing `.astack/STATE.md` and `.astack/mistakes.md`, and excludes `.astack/` through `.git/info/exclude` (without changing `.gitignore`). The equivalent `npx astack state` command performs that initialization deterministically.
4. With no saved state or docs to guide it, `/start` prints a three-line State / Last Step / Next Command summary and asks one question rather than guessing what to build.
5. Answer with the goal, for example: “A small inventory API; start with creating and listing items.” If `/start` routes to `/ideation`, run `/clear` or open a fresh chat before invoking it. After ideation, start fresh before `/build`, and again before `/test`; continue to `/ship` as the work progresses.

`/start` routes based on the repository's state; it does not scaffold application code by itself.

## Vibe-coding guardrails

The global instruction block stays compact while enforcing six non-negotiable laws:

1. **Change contract:** Before editing more than two files or touching auth, DB, or config, print a four-line contract (`Files allowed`, `Protected files`, `Data/API impact`, `Rollback point`) and wait for confirmation. No unrelated refactors or package installs without asking.
2. **Git checkpoint:** Before `/build`, inspect Git status; checkpoint uncommitted or multi-file work with an `astack-checkpoint-<timestamp>` tag or WIP stash.
3. **Three-strike circuit breaker:** `/test` gets at most three fix-and-verify attempts. If still failing, stop, revert the failed attempt, explain the root cause plainly, and ask before trying a fresh approach.
4. **Never fake a pass:** Never delete or weaken tests, disable linters, or bypass type checks.
5. **Vibe-security and DB safety:** Never commit `.env` or expose server secrets to client bundles. New API routes require auth and input validation; DB tables require RLS. Generate migrations, never destructive DB commands.
6. **Mistake log and receipt:** `/build` and `/ship` read `.astack/mistakes.md`; append a one-line rule for each bug fix or user correction. `/build` ends with a three-line `Changed / Verified / Next` receipt.

`/start` initializes stack-specific starter rules in `.astack/mistakes.md`, alongside `.astack/STATE.md`. Both files remain local through `.git/info/exclude`. `npx astack rollback` (or `npx astack undo`) restores the latest astack checkpoint, safely stashes current work, and asks you to record a one-line lesson in the mistake log.

### Optional guard hooks

The zero-dependency guard is installed at `~/.astack/guard.js`. Use `npx astack init --hooks` to wire it into Claude Code's `PreToolUse` hook and Cursor's `beforeShellExecution` hook; `init` auto-enables hooks when it detects `.claude/` or `.cursor/` in the current project. Existing editor settings and unrelated hooks are preserved, and `uninstall` removes only astack's hook entries and script. The deterministic checks block writes to `.env*`, hardcoded secret assignments, and obvious destructive commands (`rm -rf /`, `git reset --hard`, `git push --force`, `DROP TABLE`). Run `npx astack guard "<command>"` or pipe a hook JSON payload to it for manual/CI checks. This pattern guard is a safety layer, not a substitute for review or OS permissions.

## Editor support

| Editor | Start command | Skill directory |
| :--- | :--- | :--- |
| VS Code Chat | `/start` | `~/.copilot/skills` |
| Codex | `$start` | `~/.agents/skills` |
| Cursor | `/start` | `~/.cursor/skills` |
| Claude Code | `/start` | `~/.claude/skills` |

The CLI also links `~/.github/skills` for compatibility. It writes marked instruction blocks to `~/.github/copilot-instructions.md`, `~/.codex/AGENTS.md`, `~/.cursor/rules/astack.mdc`, and `~/.claude/CLAUDE.md`. Editor versions and settings determine which locations are loaded; verify discovery in a new chat and configure the editor if needed.

## Token & Model Management

astack uses progressive disclosure: its global instruction block stays small, the active wrapper is loaded when you invoke a workflow, and wrappers read upstream `SKILL.md` files only when needed. Optional skills such as `plan-design-review` and `benchmark` are loaded only when their conditions apply. Editors may expose skill descriptions earlier, so actual startup cost varies by editor.

### astack-owned prompt size

Measured word counts include wrapper frontmatter and Markdown. Token counts are rough estimates at about 1.33 tokens per word, not tokenizer output. Counts use whitespace-separated words including wrapper frontmatter and Markdown. The five wrappers total 439 words; the global block is 218 words.

| astack prompt | Words | Estimated tokens |
| :--- | ---: | ---: |
| `/start` wrapper | 135 | ~180 |
| `/ideation` wrapper | 57 | ~76 |
| `/build` wrapper | 113 | ~150 |
| `/test` wrapper | 85 | ~113 |
| `/ship` wrapper | 49 | ~65 |
| Default global instruction block | 218 | ~290 |

The global block stays under ~220 words / ~300 estimated tokens. It is the same size in `~/.github/copilot-instructions.md`, `~/.codex/AGENTS.md`, `~/.cursor/rules/astack.mdc`, and `~/.claude/CLAUDE.md` when all workflows are selected. Selecting fewer workflows reduces it further.

### Heaviest workflows

These are rough upstream instruction sizes, not a prediction of total conversation usage. Outputs, tool results, browser snapshots, and sub-agents add more.

- **`/ideation` — highest token burn.** `gstack/office-hours` alone is about 4,200+ words / 5,500+ tokens, followed by `autoplan`. Pocock's `grill-with-docs` or `grill-me` is only for unresolved edge cases; `plan-design-review` is only for UI work.
- **`/test` — high token burn.** Browser work can combine `vercel-labs/agent-browser`, `gstack/qa`, and `impeccable/critique`; `benchmark` is only for performance checks. Repeated browser snapshots or sub-agent/fix-and-verify loops can multiply usage.
- **`/build` and `/ship` — moderate token burn.** `pstack/architect` is only needed for multi-file or architectural decisions. `gstack/careful` and `gstack-ship` still add substantial instructions during release checks.

### Reset context between phases

After `/ideation` writes the spec and plan, run `/clear` (if supported) or open a fresh chat before `/build`. Clear or start fresh again before `/test`. This keeps prior multi-thousand-word skill instructions from accumulating in the context window or triggering early compaction. `/start` and the `/ideation` and `/build` wrappers remind you at handoff.

### Suggested model tiers

Use the closest available model in your editor; model names and availability can change.

| Command | Recommended tier | Examples |
| :--- | :--- | :--- |
| `/start` | Fast / lightweight | Claude Haiku 4.5, GPT-5-mini, Codex-mini |
| `/ideation` | High-reasoning frontier | Claude Opus 4.6, GPT-5.2, o3 |
| `/build` | Balanced coding workhorse | Claude Sonnet 4.6, GPT-5.2-Codex |
| `/test` | Balanced coding model | Claude Sonnet 4.6, GPT-5.2-Codex |
| `/ship` | Fast or balanced | Claude Sonnet 4.6, Claude Haiku 4.5 |

## Workflow lifecycle

```mermaid
flowchart LR
    start["/start<br/>astack wrapper<br/>State detection and routing"]
    ideation["/ideation<br/>gstack: office-hours, autoplan<br/>Conditional: plan-design-review<br/>Pocock: grill-with-docs / grill-me"]
    build["/build<br/>Pocock: wayfinder<br/>impeccable<br/>pstack: poteto-mode, architect"]
    test["/test<br/>Vercel: agent-browser<br/>gstack: qa, conditional benchmark<br/>impeccable: critique<br/>API/CLI: pstack create-verification-skill"]
    ship["/ship<br/>gstack: careful, gstack-ship<br/>Learned project rules"]
    start --> ideation --> build --> test --> ship
```

`gstack` takes precedence over `mattpocock/skills` when their skills overlap. The astack wrapper is named `ship`; the upstream gstack skill is linked as `gstack-ship`.

## Upstream skills and prerequisites

The CLI has no npm dependencies. It links sparse upstream checkouts instead of copying third-party skill code into astack, so each upstream skill keeps its own setup requirements. Follow upstream instructions for any additional tools, credentials, or browser setup; in particular, gstack's runtime and browser tools require its own installation and setup. `doctor` verifies prerequisites configured for selected sources, but does not verify editor discovery or prerequisites that have no automated probe.

- [garrytan/gstack](https://github.com/garrytan/gstack)
- [backnotprop/pstack](https://github.com/backnotprop/pstack)
- [mattpocock/skills](https://github.com/mattpocock/skills)
- [pbakaus/impeccable](https://github.com/pbakaus/impeccable)
- [vercel-labs/agent-browser](https://github.com/vercel-labs/agent-browser)

Recommend an upstream skill through the [Skill Recommendation Issue](https://github.com/haknazar22/astack/issues/new?template=skill-recommendation.yml).
