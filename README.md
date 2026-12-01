# astack

astack gives your AI coding agent five commands. `/start` detects the project and picks the next step, `/ideation` researches an idea and writes a blueprint, `/build` implements it, `/test` verifies it, and `/ship` delivers it. Each command is a short skill file that points at community skills by reference. astack never vendors upstream code, so upstream authors keep ownership.

[![CI: Doctor](https://github.com/haknazar22/astack/actions/workflows/doctor.yml/badge.svg)](https://github.com/haknazar22/astack/actions/workflows/doctor.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](LICENSE)
[![Node.js 18+](https://img.shields.io/badge/Node.js-18%2B-339933?logo=node.js&logoColor=white)](https://nodejs.org/)

## Install

Requires Node.js 18+, npm/npx, Git, and network access. Works on macOS, Linux, and Windows.

```bash
npx github:haknazar22/astack init
```

Then open your project in a supported editor and run `/start` (`$start` in Codex).

> The package named `astack` on npm is an unrelated project. Always run astack from GitHub as shown above.

## Commands

With no subcommand, the CLI runs `init`.

```bash
# Install all five workflows (the default)
npx github:haknazar22/astack init

# Install only the listed workflows and their upstream skills
npx github:haknazar22/astack init --only ideation,build

# Install all workflows and optional Claude Code/Cursor guard hooks
npx github:haknazar22/astack init --hooks

# Install every workflow except test
npx github:haknazar22/astack init --skip test

# Initialize this project's .astack/ state and mistakes log
npx github:haknazar22/astack state

# Save a checkpoint (Git tag, or stash when work is uncommitted)
npx github:haknazar22/astack checkpoint

# Restore the latest checkpoint (undo is an alias)
npx github:haknazar22/astack rollback

# Refresh upstream checkouts, the CLI copy, and skill links
npx github:haknazar22/astack update

# Change the selection and refresh it
npx github:haknazar22/astack update --only ideation,build

# Check skill links, instruction blocks, the CLI copy, and declared upstream prerequisites
npx github:haknazar22/astack doctor

# Check links, instruction blocks, and the CLI copy only (skip upstream probes)
npx github:haknazar22/astack doctor --links-only

# Check for upstream commits; results are cached for seven days
npx github:haknazar22/astack check

# Check a command or JSON hook payload against guardrails
npx github:haknazar22/astack guard "git reset --hard"

# Remove astack-owned links, instruction blocks, and ~/.astack
npx github:haknazar22/astack uninstall
```

`init` installs all five workflows by default. `--only` and `--skip` accept comma-separated workflow names and cannot be combined. astack sparse-clones only the upstream sources the selection needs, links only the selected command skills, and filters the marked instruction block to those commands. A partial install also ends each installed skill file with an "Installed commands" note, so the agent never runs a command you did not install. The selection is saved in `~/.astack/selection.json`; `update` and `doctor` reuse it unless `update` receives new selection flags. Modified upstream checkouts and unrelated skill paths are protected; `uninstall` also refuses to delete modified checkouts.

`init` also copies the CLI to `~/.astack/pkg/` and writes absolute paths into the installed skill files. The skills run that pinned copy (`node ~/.astack/pkg/bin/astack.js state` or `checkpoint`), so they work offline and never fetch new code. The CLI copy and the paths refresh on `update`.

`doctor` checks selected links, instruction blocks, and the CLI copy, then runs the prerequisite probes configured in `registry.json`. It prints color-coded `[PASS]`, `[WARN]`, or `[MISSING]` rows with a fix command or URL. The gstack Chromium probe launches and closes a local browser without installing anything. Sources without automated probes are reported as warnings. `check` keeps cached update notices if a network request fails. `guard` accepts a shell command argument or JSON from stdin for manual or CI checks.

## Quickstart

Example: a new, empty Git repository called `inventory-api`.

1. Run `npx github:haknazar22/astack init` once, then open the repository in a supported editor with Agent Skills enabled.
2. In a new chat, run `/start` (or `$start` in Codex).
3. `/start` runs the `state` command. It creates `.astack/STATE.md` and `.astack/mistakes.md` if missing and excludes `.astack/` through `.git/info/exclude`, never `.gitignore`.
4. `/start` records the goal in `.astack/STATE.md` and prints the next command. A new app goes to `/ideation`.
5. Run `/clear` (or open a fresh chat) before each next command: `/ideation`, `/build`, `/test`, then `/ship`.

`/start` never scaffolds application code. You can also skip the slash command: when you ask the agent for work, the global instruction block tells it which command to run from the files in `.astack/`.

## The five workflows

Only `/start`, `/ideation`, `/build`, `/test`, and `/ship` appear in the editor's skill list. Upstream skills stay under `~/.astack/src/`, and each command reads only the files whose condition matches.

- `/start` detects the stack, runs `state`, and routes. In-flight work resumes at `/build`, `/test`, or `/ship`. One small fix gets a one-task blueprint and goes to `/build`. Everything else goes to `/ideation`.
- `/ideation` runs gstack `office-hours` first. Pocock `grill-me` runs only for open questions, high risk, or an explicit challenge. Context7 `find-docs` grounds third-party APIs. gstack `autoplan`, or `plan-ceo-review` then `plan-eng-review`, owns scope and architecture. Superpowers `writing-plans` only slices the approved plan into tasks.
- `/build` saves a checkpoint, then always follows pstack `poteto-mode`. It adds pstack `how`, `architect`, and `blast-radius` by code context, Superpowers TDD, debugging, and subagent skills by task or failure, Vercel `react-best-practices` for React and Next.js, and Impeccable for UI. These never override `poteto-mode`.
- `/test` always uses pstack `create-verification-skill`. UI changes add `agent-browser`, gstack `qa`, and Impeccable `critique`. Performance changes add pstack `benchmark-checklist`. Failures become new blueprint tasks and return to `/build`.
- `/ship` uses pstack `unslop` on docs and PR text, then gstack `careful` and `ship`. It asks for approval before any push.

gstack leads scope and architecture. pstack leads build, test, and ship execution. Everything else is a scoped helper that never replaces them.

## State files

Commands hand work to each other through three files in `.astack/`. All are plain text, and Git ignores them.

| File | Holds | Written by |
| :--- | :--- | :--- |
| `STATE.md` | One `Key: value` per line, no markup | every command |
| `blueprint.md` | Tasks as `- [ ]` (open) or `- [x]` (done) | `/ideation`; `/build` checks tasks off; `/test` adds fix tasks; `/ship` renames it to `blueprint.done.md` |
| `mistakes.md` | One-line rules learned from fixes | any command |

`STATE.md` fields: `Goal`, `Stack`, `Decisions`, `Open Blockers`, `Test Status` (`PENDING`, `PASS`, or `FAIL`), `Last Step`, and `Next Command`.

When you ask the agent for work (build, fix, change, continue, or finish something) without naming a command, it runs the first line that matches. It answers questions normally.

1. `STATE.md` is missing, or `Next Command: /start`: run `/start`.
2. `blueprint.md` is missing: run `/ideation`.
3. `blueprint.md` has a `- [ ]` task: run `/build`.
4. `STATE.md` lacks `Test Status: PASS`: run `/test`. After the agent changes code outside a workflow, it sets `Test Status: PENDING`, so this line applies.
5. Otherwise: run `/ship`.

Lines for commands you did not install are left out of the installed block.

## Safety rules

1. **Surgical scope:** Edit only task files. Ask before unrelated refactors or package installs.
2. **Git checkpoint:** `/build` runs `checkpoint` before it edits. That is a Git tag named `astack-checkpoint-<UTC time>`, or a stash when work is uncommitted.
3. **Never fake a pass:** Never delete tests, weaken assertions, or disable linters or type checks to pass.
4. **Vibe-security:** Never expose secrets or API keys. Never run destructive commands without confirmation. `/ship` checks staged changes for real `.env` files and secrets.
5. **Mistake memory:** Read `.astack/mistakes.md` before `/build` and `/ship`. Log each bug fix or user correction as a one-line rule.

`rollback` (or `undo`) restores the newest checkpoint. It first saves current work in a backup stash, then reminds you to record a one-line rule in `.astack/mistakes.md`.

### Optional guard hooks

The zero-dependency guard installs at `~/.astack/guard.js`. Run `init --hooks` to wire it into Claude Code's `PreToolUse` hook and Cursor's `beforeShellExecution` hook. `init` also enables hooks when the current project has a `.claude/` or `.cursor/` directory. Existing editor settings and unrelated hooks are preserved, and `uninstall` removes only astack's entries.

The guard blocks writes to real `.env` files (`.env.example`, `.env.sample`, `.env.template`, and `.env.dist` are allowed), obvious destructive commands (`rm -rf /`, `git reset --hard`, `git push --force`, `DROP TABLE`), and hardcoded secrets. A hardcoded secret is a quoted literal such as `token = "ghp_..."` in file content, or `NAME=value` in a shell command. In YAML, INI, `.properties`, `.env`, and shell-script files an unquoted `NAME: value` or `NAME=value` counts too, because those files never evaluate values. Ordinary code such as `token = getToken()` or `max_tokens = 100` is allowed. This is a safety layer, not a substitute for review or OS permissions.

## Editor support

| Editor | Start command | Skill directory |
| :--- | :--- | :--- |
| VS Code Chat | `/start` | `~/.copilot/skills` |
| Codex | `$start` | `~/.agents/skills` |
| Cursor | `/start` | `~/.cursor/skills` |
| Claude Code | `/start` | `~/.claude/skills` |

The CLI also links `~/.github/skills` for compatibility. It writes the marked instruction block to `~/.github/copilot-instructions.md`, `~/.codex/AGENTS.md`, `~/.cursor/rules/astack.mdc`, and `~/.claude/CLAUDE.md`. Editor versions and settings decide which locations load, so verify discovery in a new chat.

## Built for small models

The prompts astack owns are short and literal on purpose, so smaller models can follow them.

- Each skill file is under 550 words. The global instruction block is under 220 words. `npm test` enforces both.
- Every skill uses the same layout: goal, numbered steps, tables for conditional loads, and a fixed reply template.
- Every upstream path is exact and absolute after install. `npm test` checks each one against `registry.json`.
- Deterministic work (`state`, `checkpoint`) runs as a CLI command, so the model never has to invent timestamps or edit `.git/info/exclude` by hand.
- State lives in plain files, so a fresh chat after `/clear` loses nothing.

## Lifecycle

```mermaid
flowchart LR
    start["/start"] --> ideation["/ideation"] --> build["/build"] --> test["/test"] --> ship["/ship"]
    start -- "small fix" --> build
    test -- "failures become tasks" --> build
    test -- "plan is wrong" --> ideation
    ship -- "next task" --> start
```

Run `/clear` between commands to keep each step focused. Each reply ends with `//Next:` and the next command.

## Upstream skills and prerequisites

The CLI has no npm dependencies. It sparse-clones background skill files instead of copying third-party code into astack. Follow each upstream project's setup instructions for extra tools. `doctor` checks the configured prerequisites but cannot verify editor discovery or sources without an automated probe.

- [garrytan/gstack](https://github.com/garrytan/gstack)
- [mattpocock/skills](https://github.com/mattpocock/skills)
- [backnotprop/pstack](https://github.com/backnotprop/pstack)
- [upstash/context7](https://github.com/upstash/context7)
- [obra/superpowers](https://github.com/obra/superpowers)
- [pbakaus/impeccable](https://github.com/pbakaus/impeccable)
- [vercel-labs/agent-skills](https://github.com/vercel-labs/agent-skills)
- [vercel-labs/agent-browser](https://github.com/vercel-labs/agent-browser)

Recommend an upstream skill through the [Skill Recommendation Issue](https://github.com/haknazar22/astack/issues/new?template=skill-recommendation.yml). To change astack itself, read [CONTRIBUTING.md](CONTRIBUTING.md).

`install.sh` and `install.ps1` remain only as thin shims that call `npx github:haknazar22/astack init`, so old install links keep working.
