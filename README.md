# astack

astack gives your AI coding agent three commands and one alias. `/plan` detects the project, picks a lane (`fix`, `fast`, or `full`), and writes the design docs and a blueprint. `/build` implements the blueprint test-first and then runs the verification pass, and `/ship` delivers it. `/test` is an alias that runs only the verification pass of `/build`. Each command is a skill file that points at community skills by reference. astack never vendors upstream code, so upstream authors keep ownership.

[![CI: Doctor](https://github.com/haknazar22/astack/actions/workflows/doctor.yml/badge.svg)](https://github.com/haknazar22/astack/actions/workflows/doctor.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](LICENSE)
[![Node.js 18+](https://img.shields.io/badge/Node.js-18%2B-339933?logo=node.js&logoColor=white)](https://nodejs.org/)

## Install

Requires Node.js 18+, npm/npx, Git, and network access. Works on macOS, Linux, and Windows. Running the test suite needs Node.js 18.15 or later, because its summary reporter uses Node's custom test reporter.

```bash
npx github:haknazar22/astack init
```

Then open your project in a supported editor and run `/plan` (`$plan` in Codex).

> The package named `astack` on npm is an unrelated project. Always run astack from GitHub as shown above.

## Commands

With no subcommand, the CLI runs `init`.

```bash
# Install all workflows (the default)
npx github:haknazar22/astack init

# Install only the listed workflows and their upstream skills
npx github:haknazar22/astack init --only plan,build

# Also install upstream skills as their own commands (/plan-ceo-review, /grill-me)
npx github:haknazar22/astack init --with plan-ceo-review,grill-me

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
npx github:haknazar22/astack update --only plan,build

# Check skill links, instruction blocks, the CLI copy, and declared upstream prerequisites
npx github:haknazar22/astack doctor

# Check links, instruction blocks, and the CLI copy only (skip upstream probes)
npx github:haknazar22/astack doctor --links-only

# Check for upstream commits; results are cached for seven days
npx github:haknazar22/astack check

# Check a command or JSON hook payload against guardrails
npx github:haknazar22/astack guard "git reset --hard"

# Gates the skills run (you rarely run these yourself)
node ~/.astack/pkg/bin/astack.js handoff next          # /plan: next step and what is done
node ~/.astack/pkg/bin/astack.js task verify           # /build: every checked task has a green run
node ~/.astack/pkg/bin/astack.js test status           # /build and /test: each required check and its result
node ~/.astack/pkg/bin/astack.js log --start build     # decision log: one row per decision
node ~/.astack/pkg/bin/astack.js concerns              # decision briefs: each concern raised and its answer
node ~/.astack/pkg/bin/astack.js ship status           # /ship: which delivery steps have a receipt

# Remove astack-owned links, instruction blocks, hooks, and ~/.astack
npx github:haknazar22/astack uninstall

# Also remove the tools init installed (agent-browser CLI and its browser, gstack's runtime and ~/gstack)
npx github:haknazar22/astack uninstall --all
```

`init` installs all workflows by default. `--only` and `--skip` accept comma-separated workflow names and cannot be combined. The old names `start` and `ideation` still work and map to `plan`, so an existing `~/.astack/selection.json` keeps working. astack sparse-clones only the upstream sources the selection needs, links only the selected command skills, and filters the marked instruction block to those commands. A partial install also ends each installed skill file with an "Installed commands" note, so the agent never runs a command you did not install. The selection is saved in `~/.astack/selection.json`; `update` and `doctor` reuse it unless `update` receives new selection flags. Modified upstream checkouts and unrelated skill paths are protected; `uninstall` also refuses to delete modified checkouts.

`uninstall` keeps the tools `init` installed, because they can predate astack or serve other projects. `uninstall --all` removes them too: it runs `npm uninstall -g agent-browser` and deletes `~/.agent-browser/browsers`, then runs gstack's own `bin/gstack-uninstall --force` (which also removes gstack's skills, state in `~/.gstack`, and its Claude hooks) and deletes the `~/gstack` checkout. A modified `~/gstack` checkout, or unpushed work gstack finds, stops the run before astack itself is removed, so you can fix it and run the same command again. Neither command touches the `.astack/` folder inside your projects; delete those by hand.

`--with` takes any skill name from `registry.json` (run `npx github:haknazar22/astack --help` for the list) and links it into each editor's skill directory, so you can type `/plan-ceo-review` (`$plan-ceo-review` in Codex) directly. It combines with `--only` and `--skip`, for example `init --only plan --with plan-ceo-review`. `update` keeps the saved skills unless it receives `--with`, which replaces them; `init` without `--with` clears them. If your own skill already uses that name, install stops with an error instead of overwriting it.

`init` also copies the CLI to `~/.astack/pkg/` and writes absolute paths into the installed skill files. The skills run that pinned copy (`node ~/.astack/pkg/bin/astack.js state` or `checkpoint`), so they work offline and never fetch new code. The CLI copy and the paths refresh on `update`.

`init` and `update` also install the tools that the selected skills need, so you do not set them up by hand. When `/build` is selected, astack runs `npm install -g agent-browser` and then `agent-browser install` (which downloads Chrome) if the `agent-browser` command is missing, and warms up the Impeccable engine, which downloads and checksum-verifies itself on first use. A tool that is already present is not installed again. A failed install only prints a warning, and `doctor` reports the same gap. Pass `--no-tools` (or set `ASTACK_NO_TOOLS=1`) to skip tool installation.

When a selected skill is from gstack, `init` and `update` also install gstack's runtime (Bun and the helper scripts its skills call), because the skill files alone are not enough. astack clones gstack to `~/gstack` if it is not there, then runs gstack's own `./setup --host claude --no-browser --no-skill-routing --no-skill-contracts --no-destructive-guard` in Git Bash. The Claude host is the one whose paths (`~/.claude/skills/gstack`) the fetched gstack skill files name. The three `--no-*` flags keep gstack from registering its routing, contract, and destructive-command hooks. gstack's setup still adds one Stop hook (the session timeline) to `~/.claude/settings.json`, which only Claude Code reads. The first run can take several minutes, and gstack's setup also adds its own skills to `~/.claude/skills`. astack removes `COPILOT_HOME` for that run, because gstack refuses to start when it is set. On Windows a folder rename can fail while an editor holds the folder, and that stops setup after the runtime is in place. astack accepts that, tells you, and does not retry. Run `./setup` in `~/gstack` again to finish the rest. Later `update` runs skip the install while the runtime is present, and astack does not upgrade it, so use gstack's own upgrade.

`doctor` checks selected links, instruction blocks, and the CLI copy, then runs the prerequisite probes configured in `registry.json`. It prints color-coded `[PASS]`, `[WARN]`, or `[MISSING]` rows with a fix command or URL. The gstack Chromium probe launches and closes a local browser without installing anything. Sources without automated probes are reported as warnings. `check` keeps cached update notices if a network request fails. `guard` accepts a shell command argument or JSON from stdin for manual or CI checks.

## Quickstart

Example: a new, empty Git repository called `inventory-api`.

1. Run `npx github:haknazar22/astack init` once, then open the repository in a supported editor with Agent Skills enabled.
2. In a new chat, run `/plan` (or `$plan` in Codex).
3. `/plan` runs the `state` command. It creates `.astack/STATE.md` and `.astack/mistakes.md` if missing and excludes `.astack/` through `.git/info/exclude`, never `.gitignore`.
4. `/plan` picks a lane, runs the planning skills, and writes `.astack/blueprint.md`.
5. Run `/clear` (or open a fresh chat) before each next command: `/build`, then `/ship`.

`/plan` never scaffolds application code. You can also skip the slash command: when you ask the agent for work, the global instruction block tells it which command to run from the files in `.astack/`. You can run any installed skill (such as `/gstack-qa` or `/gstack-review`) directly at any time. The agent then updates `Last Step` in `STATE.md`, and sets `Test Status: PENDING` if code changed, so the flow resumes.

## The workflows

Only `/plan`, `/build`, `/test`, and `/ship` appear in the editor's skill list unless you add `--with`. Upstream skills stay under `~/.astack/src/`, and each command reads only the files whose condition matches. If an upstream skill conflicts with a wrapper, the wrapper wins.

- `/plan` detects the stack, runs `state`, and picks a lane. `fix`: one small fix gets a one-task blueprint. `fast`: gstack `autoplan`, then Pocock `grill-me` and Context7 `find-docs` when needed, then Superpowers `writing-plans`. `full` (the default): gstack `office-hours` (design doc in `docs/designs/`), `grill-me` and `grilling` for open questions or high risk, gstack `plan-ceo-review` for a new product or a feature spanning several files, gstack `plan-eng-review` (report in `docs/reviews/`), `find-docs` for third-party APIs, and `writing-plans` to slice the plan into tasks. `astack handoff` checks proof between steps. A step counts as done only when its file exists and passes a check: an `APPROVED` design doc, a review report, or a valid blueprint. Optional steps can be skipped only with a written reason.
- `/build` saves a checkpoint, then follows pstack `poteto-mode` and `worker.md` as the lead: it writes the failing check first, delegates the code to workers, reviews every diff, and proves each task with `astack task done`. TDD is a hard rule here, and it overrides pstack `tdd`, which is opt-in: the gate refuses to check off a task that has no recorded failing run. It must read every ideation document that `astack handoff verify` lists (`task red` refuses until it has), so it always knows the outcome of `/plan`. The task's `Type:` picks the pstack playbook. The pstack laziness, prove-it-works, and test-behavior principles are always on. The other principles are looked up in the `principles` map of `registry.json` and read only when their trigger fires. One lens table of at most 8 rows maps situations (unfamiliar code, UI, an API, a hot path, a library error) to the other skills. Then the verification pass runs: `astack test start` runs `task verify` and lists every required check (the project's own scripts, each blueprint `Verify:`, each success criterion, a test-file audit). UI changes add `ui:browser` (Vercel `agent-browser`) and `ui:qa` (gstack `qa-only`, which reports bugs and never fixes them), plus Impeccable `critique`. The CLI runs each check and writes `Test Status` itself, so the model cannot declare a pass. A failure becomes a fix task and goes back to `/build`. `visual-explainer` and `humanizer` are an optional lens for an explanation or a diff of five or more files. It never commits or opens a PR.
- `/test` is an alias that runs only the verification pass of `/build`, for when you want the checks without the task loop.
- `/ship` runs `astack ship` step by step. `start` checks that every task is done, that `Test Status: PASS` is recorded, and that the code did not change after the checks. The skill then updates the existing docs with gstack `document-release`, including files under `docs/`, and applies pstack `technical-writing` and `unslop`. It records each deferred item as a brief (add to `TODOS.md`, skip, or build now), runs the staged-file audit with gstack `careful`, and writes the PR text as pstack `worker.md` describes. `ship approve` shows the user the summary and asks once. Only then does `ship deliver` commit and push, and the skill opens the PR with gstack `ship`. It never bumps `VERSION`, never rewrites CHANGELOG entries, and reports missing pages instead of creating them.

gstack leads scope and architecture. pstack leads build, test, and ship execution. Everything else is a scoped helper that never replaces them.

## State files

Skills do not call each other. Commands and steps hand work over through files, and small CLI gates check those files. All files in `.astack/` are plain text, and Git ignores them.

| File | Holds | Written by |
| :--- | :--- | :--- |
| `STATE.md` | One `Key: value` per line, no markup | every command; `handoff finish` sets the next command |
| `blueprint.md` | Tasks as `- [ ]` (open) or `- [x]` (done), each with `Files:`, `Type:`, and `Verify:`, plus a `Source docs` list | `/plan`; `task done` checks tasks off; `/build` adds fix tasks; `/ship` renames it to `blueprint.done.md` |
| `decisions.tsv` | One row per decision: time, phase, decision, why, evidence, result. Same format as pstack `show-me-your-work`. | `handoff`, `task`, and `astack log`; `/ship` renames it to `decisions.done.tsv` |
| `concerns.tsv` | One row per decision brief: the concern, three options, the recommendation, and the user's answer | `ask` and `decide`; `/ship` renames it to `concerns.done.tsv` |
| `ship/` | `run.md`, one receipt per step, `pr.md` (the PR text), and `commit.txt` | `ship` only, except `pr.md`, which the skill writes |
| `ideation/` | `run.md` and one receipt per step, with the artifact's SHA-256 | `handoff` only |
| `test/` | `run.md` (status and the code fingerprint) and `checks.tsv` (one row per required check and its result) | `test` only |
| `mistakes.md` | One-line rules learned from fixes | any command |

The ideation documents live in the repo, so teammates and later steps read the same copy: `docs/designs/` for the office-hours design doc and `docs/reviews/` for review reports. `/ship` stages them but does not rewrite them.

The gates:
- `handoff start|next|done|skip|finish|verify` enforces the `/plan` order. `done` runs the step's proof, `skip` needs `--reason`, and `finish` writes `Test Status: PENDING` and `Next Command: /build`. `/build` runs `verify` first. A missing artifact fails it. A changed one only warns, because people edit docs.
- `task red|done|verify` runs a task's `Verify:` command through the guard. TDD is a hard rule: `red` must record a failing run before the change, and `done` refuses without it. A pass, a timeout, or a missing command is not a red. A `refactor` task uses `red --pin` instead, because it must pass before and after. `done` then checks the box only on exit `0`. `verify` fails when a checked task has no failing run before its green run, or when a file changed outside every task's `Files:`.
- `test start|run|note|unproven|add|scan|finish|route|verify|status` owns the verification verdict at the end of `/build`. `start` refuses an unproven build and builds the checklist. `run` executes a check's fixed command through the guard, so the model cannot swap in `true`. `note` accepts a result with an evidence file that exists, and lists it as reported, not run. `unproven` records a check that could not be run, and an unproven check blocks `PASS`. `scan` fails on deleted, skipped, sleeping, or weakened tests; `--accept "<reason>"` allows a real change and `/ship` shows the reason to the user. `finish` writes `Test Status` and the next command, and routes a failure to `/build` only after a fix task exists. A `PASS` records a fingerprint of `HEAD` plus every changed file, and `/ship` runs `test verify`, which fails if the code changed afterwards.
- The gates prove that a file exists and has the right shape, and that a command exited `0`. They cannot prove a test is good or that the model did the work honestly. A criterion proved only by a `note` stays labeled reported.
- `ship start|docs|todos|audit|pr|approve|deliver|finish|status` owns delivery, and each command refuses to run until the step before it has a receipt. `start` is the preflight. It also opens a brief when you are on `main` or `master`, when there is no `origin` remote, and when the gstack runtime is missing. `docs` fails if `VERSION` changed, a CHANGELOG entry was lost, a doc page was created, or the changed lines fail the prose check for AI vocabulary, dashes, and filler. `todos` needs one recorded decision per deferred item, and an A needs a full `TODOS.md` entry with What, Why, Pros, Cons, Context, and Depends on. `audit` opens a brief for a possible secret or a new `TODO` or `FIXME`. `pr` checks the `type(scope): subject` title, the 40-line limit, and the fixed headings from `worker.md`. `approve` prints the summary and asks, and the answer is bound to a fingerprint of the exact code and PR text, so a later edit voids it. `deliver` then commits with the PR title and pushes with `git push origin <branch>`, with no force and no tags. `finish` checks the PR URL and a clean tree, and archives the `.astack/` files. `ship start --reask` lets you reconsider a brief you answered with stop.
- `ask` and `decide` run the decision briefs that all commands share; `ask` with no arguments prints the format. An obvious, mechanical issue is fixed silently. A subjective, high-risk, or hard-to-reverse one becomes a brief: one concern in one sentence with its file or line, exactly three options that each state their trade-off, and one marked `(recommended)` with its reason. The agent asks one concern at a time and stops. `handoff`, `task`, `test`, and `ship` refuse to run until `decide` records the answer. `ask --key` never asks the same concern twice, and astack cannot prove who typed the reply.

`STATE.md` fields: `Goal`, `Stack`, `Decisions`, `Open Blockers`, `Test Status` (`PENDING`, `PASS`, or `FAIL`), `Last Step`, and `Next Command`.

When you ask the agent for work (build, fix, change, continue, or finish something) without naming a command, it runs the first line that matches. It answers questions normally.

1. `STATE.md` or `blueprint.md` is missing: run `/plan`.
2. `blueprint.md` has a `- [ ]` task, or `STATE.md` lacks `Test Status: PASS`: run `/build`. After the agent changes code outside a workflow, it sets `Test Status: PENDING`, so this line applies.
3. Otherwise: run `/ship`.

The router reads only these files, so old stored values (`Next Command: /start`, `/ideation`, or `/test`) still route correctly, and `astack state` rewrites them to `/plan` or `/build`. Lines for commands you did not install are left out of the installed block.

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
| VS Code Chat | `/plan` | `~/.copilot/skills` |
| Codex | `$plan` | `~/.agents/skills` |
| Cursor | `/plan` | `~/.cursor/skills` |
| Claude Code | `/plan` | `~/.claude/skills` |

The CLI also links `~/.github/skills` for compatibility. It writes the marked instruction block to `~/.github/copilot-instructions.md`, `~/.codex/AGENTS.md`, `~/.cursor/rules/astack.mdc`, and `~/.claude/CLAUDE.md`. Editor versions and settings decide which locations load, so verify discovery in a new chat.

## Built for small models

The prompts astack owns are literal on purpose, so smaller models can follow them.

- The global instruction block is under 220 words. Each wrapper stays within 60 lines and 700 words, all wrappers within 180 lines, with at most 8 numbered steps and one lens table of at most 8 rows. `npm test` enforces all of it.
- Every skill uses the same layout: goal, numbered steps, tables for conditional loads, and a fixed reply template.
- Every upstream path is exact and absolute after install. `npm test` checks each one against `registry.json`, and checks that every gate command a skill runs exists.
- Deterministic work (`state`, `checkpoint`, `handoff`, `task`, `test`, `ship`, `log`) runs as a CLI command, so the model never has to invent timestamps, edit `.git/info/exclude`, tick its own checkbox, or decide its own verdict.
- State lives in plain files, so a fresh chat after `/clear` loses nothing.

## Lifecycle

```mermaid
flowchart LR
    plan["/plan"] --> build["/build (tasks, then verify)"] --> ship["/ship"]
    plan -- "small fix" --> build
    build -- "failures become tasks" --> build
    build -- "plan is wrong" --> plan
    ship -- "next task" --> plan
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
- [nicobailon/visual-explainer](https://github.com/nicobailon/visual-explainer)
- [blader/humanizer](https://github.com/blader/humanizer)

Recommend an upstream skill through the [Skill Recommendation Issue](https://github.com/haknazar22/astack/issues/new?template=skill-recommendation.yml). To change astack itself, read [CONTRIBUTING.md](CONTRIBUTING.md).

`install.sh` and `install.ps1` remain only as thin shims that call `npx github:haknazar22/astack init`, so old install links keep working.
