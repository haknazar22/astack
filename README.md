# astack

astack provides five skills across supported editors: `/start` detects project context and routes work, `/ideation` researches ideas and creates a blueprint, `/build` implements planned changes, `/test` verifies them, and `/ship` prepares delivery. The skills connect community agent guidance into one workflow without vendoring upstream code, so upstream authors keep ownership.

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
4. `/start` records the app idea in `.astack/STATE.md`, prints State / Last Step / Next Command, and routes the idea to `/ideation` (asking one focused question only if needed).
5. Run `/clear` or open a fresh chat before `/ideation`, then again before `/build` and `/test`; continue to `/ship` as work progresses.

`/start` routes based on the repository's state; it does not scaffold application code by itself.

## Vibe-coding safety rules

1. **Surgical scope:** Edit only task files. Ask before unrelated refactors or package installs.
2. **Git checkpoint:** Before `/build`, inspect Git and checkpoint with a lightweight `astack-checkpoint-<timestamp>` tag, or a WIP stash for uncommitted work.
3. **Never fake a pass:** Never delete tests, weaken assertions, or disable linters/type checks to pass.
4. **Vibe-security:** Never expose secrets/API keys or run destructive commands without confirmation. Check staged changes for `.env*` files and secrets before shipping.
5. **Mistake memory:** Read `.astack/mistakes.md` before `/build` and `/ship`; log each bug fix or user correction as a one-line rule.

`/start` initializes `.astack/STATE.md` and `.astack/mistakes.md`; `/ideation` writes `.astack/blueprint.md`. These project notes stay local through `.git/info/exclude`. `npx astack rollback` (or `npx astack undo`) restores the newest checkpoint, preserving current work in a backup stash when needed, and prompts you to record a one-line rule in `.astack/mistakes.md`.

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

## Five workflows, automatic routing

The only user-facing astack skills are `/start`, `/ideation`, `/build`, `/test`, and `/ship`. The installer links these five wrappers and keeps upstream skills under `~/.astack/src/`, not in the editor's skill list. Each wrapper checks task context and reads only matching upstream instructions:

- `/start` detects project state and routes to `/ideation` or `/build`.
- `/ideation` runs gstack `office-hours` first, then uses registered Pocock `grill-me` only for unresolved product ambiguity or an explicit challenge request. Context7 `find-docs` grounds third-party APIs only; gstack's CEO/engineering reviews (or requested `autoplan`) own scope and architecture. Superpowers `writing-plans` only slices the approved plan into atomic tasks.
- `/build` always follows pstack `poteto-mode` for style, safety, verification, and cleanup. It routes pstack `how`, `architect`, and `blast-radius` by code context; Superpowers TDD/debugging/subagent skills by task or failure; Vercel `react-best-practices` for React/Next.js; and Impeccable for visual polish. These sub-routines never override pstack.
- `/test` always uses pstack `create-verification-skill`; UI changes add `agent-browser`, gstack `qa`, and Impeccable `critique`. Performance checks use pstack `benchmark-checklist`; repeated test-fix failures trigger Superpowers `systematic-debugging`.
- `/ship` uses pstack `unslop` for docs and PR text, then gstack `careful` and `ship` for staged-file checks and final delivery.

`gstack` leads ideation scope and architecture; `pstack` leads build, test, and ship execution. Context7, Superpowers, Vercel, and Impeccable load only as scoped sub-routines and never replace those authorities. UI and browser guidance loads only when relevant.

### astack-owned prompt size

Measured word counts include wrapper frontmatter and Markdown. Token counts are rough estimates rounded from `words × 1.33`, not tokenizer output. Counts use whitespace-separated words. `npm test` checks the word totals and limits.

| astack prompt | Words | Estimated tokens |
| :--- | ---: | ---: |
| `/start` wrapper | 73 | ~97 |
| `/ideation` wrapper | 100 | ~133 |
| `/build` wrapper | 98 | ~130 |
| `/test` wrapper | 68 | ~90 |
| `/ship` wrapper | 60 | ~80 |
| Default global instruction block | 117 | ~156 |

The wrappers total 399 words; the global block is 117 words. Each wrapper is at most 100 words, and the global block is at most 130 words. The global block is shared by `~/.github/copilot-instructions.md`, `~/.codex/AGENTS.md`, `~/.cursor/rules/astack.mdc`, and `~/.claude/CLAUDE.md`.

## Workflow lifecycle

```mermaid
flowchart LR
    start["/start<br/>astack wrapper<br/>State detection and routing"]
    ideation["/ideation<br/>gstack: office-hours → reviews<br/>Context7: third-party APIs only<br/>Superpowers: approved-plan task slicing"]
    build["/build<br/>pstack: execution authority<br/>Superpowers + Vercel: conditional<br/>Impeccable: visual polish only"]
    test["/test<br/>pstack: create-verification-skill primary<br/>agent-browser + gstack: qa<br/>impeccable: critique; benchmark conditional"]
    ship["/ship<br/>gstack: careful, gstack-ship<br/>Learned project rules"]
    start --> ideation --> build --> test --> ship
```

After `/ideation`, run `/clear` before `/build`; do the same before `/test` to keep each step focused. The wrappers recommend the next command.

## Upstream skills and prerequisites

The CLI has no npm dependencies. It sparse-clones background skill files instead of copying third-party code into astack. Follow upstream setup instructions for additional tools; `doctor` checks configured prerequisites but does not verify editor discovery or prerequisites without an automated probe.

- [garrytan/gstack](https://github.com/garrytan/gstack)
- [mattpocock/skills](https://github.com/mattpocock/skills)
- [backnotprop/pstack](https://github.com/backnotprop/pstack)
- [upstash/context7](https://github.com/upstash/context7)
- [obra/superpowers](https://github.com/obra/superpowers)
- [pbakaus/impeccable](https://github.com/pbakaus/impeccable)
- [vercel-labs/agent-skills](https://github.com/vercel-labs/agent-skills)
- [vercel-labs/agent-browser](https://github.com/vercel-labs/agent-browser)

Recommend an upstream skill through the [Skill Recommendation Issue](https://github.com/haknazar22/astack/issues/new?template=skill-recommendation.yml).
