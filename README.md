# astack

A small workflow for AI coding agents: plan, build test-first, then ship with one human approval.

astack installs three commands (`/plan`, `/build`, `/ship`) and one alias (`/test`) into VS Code Chat, Codex, Cursor, Claude Code, and OpenCode. Each command is a short instruction file that tells the agent which community skills to read and in what order. A small Node.js CLI keeps the record: it checks that tests failed before the fix, writes the pass/fail verdict itself, and blocks commits until you approve.

[![CI: Doctor](https://github.com/haknazar22/astack/actions/workflows/doctor.yml/badge.svg)](https://github.com/haknazar22/astack/actions/workflows/doctor.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](LICENSE)
[![Node.js 18+](https://img.shields.io/badge/Node.js-18%2B-339933?logo=node.js&logoColor=white)](https://nodejs.org/)

## Contents

1. [Quickstart](#quickstart)
2. [How it works](#how-it-works)
3. [Which skills run when](#which-skills-run-when)
4. [State files](#state-files)
5. [Safety](#safety)
6. [CLI reference](#cli-reference)
7. [Editor support](#editor-support)
8. [What astack does and does not do](#what-astack-does-and-does-not-do)
9. [Upstream skills](#upstream-skills)

## Quickstart

Requires Node.js 18+, npm/npx, and Git. Works on macOS, Linux, and Windows.

1. Install once:

   ```bash
   npx github:haknazar22/astack init
   ```

2. In a new chat in your repository, run `/plan` (`$plan` in Codex) and describe what you want.
3. Run `/clear`, then `/build`.
4. Run `/clear`, then `/ship`. Read the summary and answer A, B, or C.

The package named `astack` on npm is an unrelated project. Always run astack from GitHub as shown.

### What install changes on your machine

- Clones upstream skill repos (sparse) into `~/.astack/src/` and copies the CLI to `~/.astack/pkg/`.
- Links the commands into the `~/.copilot`, `~/.agents`, `~/.cursor`, `~/.claude`, `~/.github`, and `~/.config/opencode` skill folders.
- Writes the OpenCode slash commands `/plan`, `/build`, `/test`, and `/ship` into `~/.config/opencode/commands/`. Each file loads the matching skill. Your own files there are never replaced or removed.
- Adds a marked block to your global instruction files. It applies to every project you open, and your other content in those files is kept:
  - `~/.github/copilot-instructions.md`
  - `~/.codex/AGENTS.md`
  - `~/.cursor/rules/astack.mdc`
  - `~/.claude/CLAUDE.md`
  - `~/.config/opencode/AGENTS.md`
- Installs the tools that selected skills need, unless you pass `--no-tools`: the `agent-browser` npm package plus its Chrome download, the Impeccable engine, and gstack's runtime (a clone in `~/gstack`, installed by gstack's own `./setup`, which also adds one Stop hook to `~/.claude/settings.json`).
- Never touches your projects. The `.astack/` folder appears only when you run a command there.

### Uninstall and upgrade

- `npx github:haknazar22/astack uninstall` removes astack's links, instruction blocks, hooks, and `~/.astack`.
- `uninstall --all` also removes the tools above.
- Delete `.astack/` folders inside projects by hand.
- Upgrading from the old five-command version (`/start`, `/ideation`, `/test`)? Run `update`. Old names in `~/.astack/selection.json` map to `plan`, and old `Next Command` values in `STATE.md` are rewritten to `/plan` or `/build` the next time `astack state` runs.
- `install.sh` and `install.ps1` are thin shims that call `npx github:haknazar22/astack init`, so old install links keep working.

## How it works

```mermaid
flowchart LR
    plan["/plan<br/>docs + blueprint"] --> build["/build<br/>tasks, then checks"] --> ship["/ship<br/>docs, audit, approval, PR"]
    build -- "a check fails: add a fix task" --> build
    build -- "the plan is wrong" --> plan
    ship -- "next change" --> plan
```

Run `/clear` between commands. Each reply ends with `//Next:` and the command to run next. The agent works out the next command from two files, `.astack/STATE.md` and `.astack/blueprint.md`, so you can also just say "continue".

| Command | Goal | Writes | What the CLI enforces |
| :--- | :--- | :--- | :--- |
| `/plan` | Decide what to build. Writes no application code. | design docs and reviews in `docs/`; task list in `.astack/blueprint.md` | each step's file exists and passes a basic check before the next step starts |
| `/build` | Implement the tasks and prove they work. | code and tests; `Test Status: PASS` | a failing run is recorded before a task is ticked; the CLI writes the verdict |
| `/ship` | Deliver with one approval. | doc updates, PR text, commit, PR | one approval bound to the exact code and PR text |
| `/test` | Alias that runs only the verification pass of `/build`. | `Test Status` | same as `/build` |

### `/plan`: decide what to build

```mermaid
flowchart TD
    S["Detect stack and test command"] --> L{"Pick a lane"}
    L -- "fix: one small fix in known files" --> F["One-task blueprint, no reviews"]
    L -- "fast: you ask for a quick plan" --> AP["gstack autoplan"] --> WP
    L -- "full: default" --> OH["gstack office-hours<br/>design doc"] --> EN["gstack plan-eng-review"] --> WP["superpowers writing-plans"]
    F --> BP[".astack/blueprint.md"]
    WP --> BP
```

1. Detects your stack and test command.
2. Picks a lane:
   - `fix`: one small fix in known files. Writes a one-task blueprint. No reviews.
   - `fast`: you ask for a quick plan. Runs gstack `autoplan`.
   - `full` (default): gstack `office-hours` (design doc), then `plan-eng-review`, then Superpowers `writing-plans`. It adds `grill-me`, `plan-ceo-review`, and `find-docs` only when the situation calls for them.
3. Writes the design docs to `docs/` and the task list to `.astack/blueprint.md`. Each task names its files, type, `Verify:` command, and only the source docs it needs. Distill needed review decisions and test criteria into short task notes; omit unneeded reviews.

The CLI refuses to move on until each step's file exists and passes a basic check.

### `/build`: implement and prove it

```mermaid
flowchart TD
    CP["Save Git checkpoint"] --> RD["Read docs for each task<br/>CLI records task-scoped reads"]
    RD --> T["Next task"]
    T --> RED["Write a failing check<br/>CLI records that it failed"]
    RED --> W["Worker writes the code"] --> RV["Review the diff"] --> V["Run Verify:"]
    V -- "exit 0: CLI ticks the task" --> M{"More tasks?"}
    V -- "not 0: task stays unticked" --> W
    M -- "yes" --> T
    M -- "no" --> VP["Verification pass"]
    VP -- "all pass: CLI writes Test Status: PASS" --> DONE["Run /ship"]
    VP -- "a check fails: fix task, stay in /build" --> T
```

1. Saves a Git checkpoint (`rollback` restores it).
2. Reads only the docs assigned to each open task. The CLI will not start a task until it has recorded those reads. Old blueprints without `Docs:` still read every `Source docs` entry.
3. For each task: writes a failing check, records that it failed, has a worker write the code, reviews the diff, then runs `Verify:`. The task is ticked only on exit code 0, and only by the CLI.
4. Runs one verification pass:
   - your project's own test, lint, and build scripts
   - a scan for deleted, skipped, or weakened tests
   - a check that nothing changed outside the task files
5. The CLI writes `Test Status: PASS` itself. A failure becomes a fix task, and you stay in `/build`.

It follows pstack `poteto-mode`: the agent acts as lead and workers write code. Other skills are read only when they apply: architecture and impact analysis for unfamiliar code, React/TypeScript guidance, browser and QA tools for UI and APIs, library docs, and so on.

`/test` runs only step 4 and the verdict, for when you want the checks without the task loop.

### `/ship`: deliver with one approval

```mermaid
flowchart TD
    A["1. Check: all tasks done, Test Status: PASS,<br/>code unchanged since"] --> B["2. Update stale docs"]
    B --> C["3. Deferred items: TODOS.md, skip, or build now"]
    C --> D["4. Audit the diff"]
    D --> E["5. Write PR text, show the exact change"]
    E --> G{"You approve once"}
    G -- "yes" --> H["6. Commit, push feature branch, open PR"]
    G -- "you edit anything after" --> E
```

1. Checks that every task is done, `Test Status: PASS` is recorded, and the code has not changed since.
2. Updates existing docs that the change made stale (gstack `document-release`). Never bumps `VERSION`, never deletes a CHANGELOG entry, never creates new doc pages.
3. Asks what to do with each deferred item: add to `TODOS.md`, skip, or build now.
4. Audits the diff for secrets, real `.env` files, and new `TODO`/`FIXME`.
5. Writes the PR text, shows you the exact change, and asks once. Your approval covers only what you saw. Edit anything afterward and it is void.
6. Only then commits and pushes the feature branch, and opens the PR. No force-push, no tags.

### Quick lookup

| I want to... | Use |
| :--- | :--- |
| think through a new idea | `/plan` (full lane) |
| make a quick plan | `/plan` and ask for a fast plan |
| fix one small bug | `/plan` (fix lane), then `/build` |
| implement the plan | `/build` |
| run only the checks, not the tasks | `/test` |
| see a UI tested in a real browser | `/build` (`agent-browser`, `qa-only`) |
| deliver, update docs, and open a PR | `/ship` |
| use one gstack, pstack, or other skill by itself | run it directly (see below) |

### Running a skill directly

You can run any installed skill (for example `/gstack-qa` or `/gstack-review`) at any time. The agent does the work, then updates `Last Step` in `STATE.md`, and sets `Test Status: PENDING` if code changed. The next astack command then picks up correctly. If an upstream skill conflicts with an astack command, the astack command wins.

## Which skills run when

Each command reads upstream skills in a fixed order. "Always" means every run. "When" means only when the situation matches. The agent decides when a trigger matches, so a skipped lens is the model's call, not something astack enforces. The exception is a few checks the CLI adds itself, marked `CLI-enforced`.

### `/plan` skills

| Skill (source) | When | What it produces |
| :--- | :--- | :--- |
| `autoplan` (gstack) | `fast` lane only | plan and review report in `docs/reviews/` |
| `office-hours` (gstack) | `full` lane, always | design doc in `docs/designs/` with `Status: APPROVED` |
| `grill-me` + `grilling` (pocock) | open blockers, high risk, or you ask to be challenged | settled `Decision:` lines in `.astack/ideation/notes-grill-me.md` |
| `plan-ceo-review` (gstack) | a new product, or a feature that spans several files | scope review in `docs/reviews/` |
| `plan-eng-review` (gstack) | `full` lane, always | architecture and test-plan review in `docs/reviews/` |
| `find-docs` (context7) | the plan uses a third-party library, SDK, or API | library versions and signatures in `.astack/ideation/notes-find-docs.md` |
| `writing-plans` (superpowers) | always, last step | `.astack/blueprint.md` |

The `fix` lane skips all of these and writes a one-task blueprint. `CLI-enforced:` `handoff` blocks each step until the previous step's file exists and passes its check.

### `/build` skills

Always read:

| Skill (source) | Used for |
| :--- | :--- |
| `poteto-mode` + `worker.md` (pstack) | the lead and worker roles: the agent designs and reviews, workers write code |
| `poteto-mode` playbook for the task `Type:` | `feature`, `fix`, `refactor`, `perf`, or `ui` each get their own playbook |
| `tdd` (pstack) | the test-first cadence only. astack's rule is stricter: a task needs a recorded failing run |

Read only when the situation matches (the lens table):

| When | Skills |
| :--- | :--- |
| unfamiliar code, history, 2+ files, a shared helper or schema, or a contested design | `how`, `why`, `architect`, `blast-radius`, `interrogate` (pstack) |
| several valid shapes, parallel work, 8+ tasks, or concurrency and state invariants | `arena`, `swarm`, `figure-it-out`, `statechart` (pstack; `statechart` needs TLC or Lean 4) |
| `.ts`, `.tsx`, React, or Next.js | `typescript-best-practices` (pstack), `react-best-practices` (vercel) |
| UI, CSS, routes or front end, or an API, CLI, job, worker, or webhook | `impeccable` + `critique` (impeccable), `agent-browser` (vercel), `qa-only` (gstack) |
| a library gives errors, or a hot path, query, or bundle size changes | `find-docs` (context7), `benchmark-checklist` (pstack) |
| no `verify-*` skill in the repo (it asks you first), an explanation is wanted, or 5+ files changed | `create-verification-skill` (pstack), `visual-explainer`, `humanizer` (prose only, never identifiers) |
| material decisions, proof gaps, or test-design questions | `show-me-your-work` (pstack) and only the pstack principle whose trigger matches |

Pstack principles are conditional. The trigger for each is in the `principles` map in `registry.json`.

Verification pass (end of `/build`, or `/test`):

| Skill or check (source) | Used for |
| :--- | :--- |
| `no-comments`, `technical-writing`, `unslop` (pstack) | the diff and any prose you wrote |
| your project's own test, lint, type, and build scripts | `CLI-enforced:` the CLI runs each one and records the result |
| `agent-browser` (vercel) | `CLI-enforced:` when a changed file is `.html`, `.css`, `.scss`, `.jsx`, `.tsx`, `.vue`, or `.svelte`, the check `ui:browser` is required and blocks `PASS` until proven |
| `qa-only` (gstack) | `CLI-enforced:` the same UI change also requires `ui:qa`. It reports bugs and never fixes them |
| test-tamper scan | `CLI-enforced:` fails on deleted, skipped, or weakened tests |

`/build` never uses gstack `qa`, because that skill fixes bugs and commits, and only `/ship` may commit.

### `/ship` skills

| Skill (source) | When | Used for |
| :--- | :--- | :--- |
| `document-release` (gstack) | always | update existing docs the change made stale |
| `technical-writing`, `unslop` (pstack) | always | the lines you changed in docs and the PR text |
| `careful` (gstack) | always | the staged-file audit for secrets, real `.env` files, and new `TODO` or `FIXME` |
| `correct` (pstack) | `.astack/mistakes.md` has more than 15 lines | turn repeated mistakes into types, lint rules, or tests |
| `worker.md` (pstack) | always | the fixed PR format: `type(scope): subject` and six headings, up to 40 lines |
| `ship` (gstack) | after you approve | the platform steps to open the PR on GitHub, GitLab, or Azure DevOps |

### `/test` skills

`/test` reads no skills of its own. It runs the verification pass above and nothing else.

## State files

Project state lives in `.astack/`. Git ignores that folder, so a fresh chat after `/clear` loses nothing.

| File | Holds | Written by |
| :--- | :--- | :--- |
| `STATE.md` | `Goal`, `Stack`, `Decisions`, `Open Blockers`, `Test Status` (`PENDING`, `PASS`, `FAIL`), `Last Step`, `Next Command`. One `Key: value` per line. | every command |
| `blueprint.md` | Tasks as `- [ ]` or `- [x]`, each with `Files:`, `Type:`, `Verify:`, and task-specific `Docs:` paths or `none` | `/plan`; the CLI ticks tasks; `/build` adds fix tasks |
| `decisions.tsv` | One row per decision: time, phase, decision, why, evidence, result | the CLI |
| `concerns.tsv` | Each decision brief, its three options, and your answer | `ask`, `decide` |
| `mistakes.md` | One-line rules learned from fixes. Read before every `/build` and `/ship`. | agent |
| `ideation/`, `test/`, `ship/` | Step receipts and check results | the CLI only |

Planning documents live in the repo, not in `.astack/`: `docs/designs/` and `docs/reviews/`. After `/ship`, `blueprint.md`, `decisions.tsv`, `concerns.tsv`, and `test/` are renamed to `*.done`.

## Safety

1. Surgical scope: edit only task files. Ask before unrelated refactors or package installs.
2. Checkpoint: `/build` saves a Git tag `astack-checkpoint-<UTC time>` (or a stash) before editing. `astack rollback` (or `undo`) restores the newest one after saving current work to a backup stash.
3. Never fake a pass: never delete tests, weaken assertions, or disable linters or type checks.
4. No secrets: `/ship` checks staged changes for secrets and real `.env` files.
5. Mistake memory: each bug fix or user correction becomes a one-line rule in `.astack/mistakes.md`.

### Optional guard hooks

`init --hooks` wires `~/.astack/guard.js` into Claude Code's `PreToolUse` hook and Cursor's `beforeShellExecution` hook. `init` also enables them when the current project has a `.claude/` or `.cursor/` folder. Existing settings and unrelated hooks are preserved.

The guard blocks:

- writes to real `.env` files (`.env.example`, `.sample`, `.template`, and `.dist` are allowed)
- commands such as `rm -rf /`, `git reset --hard`, `git push --force`, and `DROP TABLE`
- hardcoded secrets such as `token = "ghp_..."`. Ordinary code such as `token = getToken()` is allowed.

Every `Verify:` command the CLI runs also passes through the guard.

## CLI reference

You rarely run these yourself. The commands call them.

```bash
npx github:haknazar22/astack init [--only plan,build] [--skip test] [--with plan-ceo-review] [--hooks] [--no-tools]
npx github:haknazar22/astack update      # refresh upstream checkouts, the CLI copy, and skill links
npx github:haknazar22/astack doctor      # check links, instruction blocks, the CLI copy, prerequisites
npx github:haknazar22/astack check       # report upstream commits (cached for seven days)
npx github:haknazar22/astack guard "git reset --hard"
npx github:haknazar22/astack uninstall [--all]
```

`--only` and `--skip` take comma-separated command names and cannot be combined. `update` and `doctor` reuse the selection saved in `~/.astack/selection.json`. `--with` installs any skill from `registry.json` as its own command and persists across `update`.

Gates the commands run, through the pinned copy at `~/.astack/pkg/bin/astack.js`:

| Gate | Used by | What it enforces |
| :--- | :--- | :--- |
| `state` | `/plan` | creates `STATE.md` and `mistakes.md`; migrates old command names |
| `handoff start\|next\|done\|skip\|finish\|verify` | `/plan`, `/build` | step order and proof for planning; a skip needs a written reason |
| `checkpoint`, `rollback` | `/build` | save and restore work |
| `task red\|done\|verify\|reads` | `/build` | no task is ticked without a recorded failing run (a refactor records a passing "pin" instead); `task reads <N>` records only that task's docs; no file changes outside a task's `Files:` |
| `test start\|run\|note\|unproven\|add\|scan\|finish\|route\|verify\|status` | `/build`, `/test` | the CLI runs each check and writes the verdict; an unproven check blocks `PASS`; the scan fails on deleted, skipped, or weakened tests; `ship` refuses a PASS if the code changed after it |
| `ship start\|docs\|todos\|audit\|pr\|approve\|deliver\|finish\|status` | `/ship` | each step needs the previous step's receipt; one approval bound to a fingerprint of the exact code and PR text; `git push origin <branch>` only |
| `ask`, `decide`, `concerns` | all | a three-option brief with a recommendation, one question at a time; gates refuse to run while a concern is open. `ask` with no arguments prints the format. |
| `log` | all | the decision trail in `decisions.tsv` |

## Editor support

| Editor | Start command | Skill directory |
| :--- | :--- | :--- |
| VS Code Chat | `/plan` | `~/.copilot/skills` |
| Codex | `$plan` | `~/.agents/skills` |
| Cursor | `/plan` | `~/.cursor/skills` |
| Claude Code | `/plan` | `~/.claude/skills` |
| OpenCode | `/plan` | `~/.config/opencode/skills` and `~/.config/opencode/commands` |

Editor versions and settings decide which locations load, so check discovery in a new chat.

## What astack does and does not do

Does:

- Gives the agent a fixed order of work and tells it which skill to read at each step.
- Enforces a few rules in code, not in prose: a failing run before a task can be ticked, the verdict written by the CLI, a stale PASS refused, no commit without your approval, no `--force`, no tag pushes.
- Keeps state in plain files under `.astack/`.
- Asks you to choose when a decision has real trade-offs: three options and a recommendation, one question at a time.
- Optionally installs a guard hook that blocks real `.env` writes, hardcoded secrets, and destructive commands.

Does not:

- Force the agent to follow the instructions. The commands are prompts, and a model can ignore them. The CLI checks only what it is asked to check.
- Judge test quality. The gates prove that a file exists, a command exited 0, and a test failed before it passed. They cannot prove the test is good or the agent was honest. A check reported by the model, not run by astack, is labeled "reported".
- Replace code review. The guard and audits are a safety layer, not a substitute for review or OS permissions.
- Guard every editor. Guard hooks work only in Claude Code and Cursor. In VS Code Chat, Codex, and OpenCode the rules are text the model reads.
- Copy or pin upstream skills. astack fetches the latest upstream skills on `init` and `update`. Upstream changes can change behavior, and a missing upstream file stops a step. Run `update` to fetch it again.
- Write application code in `/plan`, or commit, push, or open a PR outside `/ship`.
- Work offline for installation. Install needs Git, Node.js 18+, and network access. After install, the skills run a pinned local copy of the CLI.
- Have a broad track record yet. It is covered by automated tests and a scripted end-to-end run of the CLI. It has not been validated across many real agent sessions with different models.

### Built for small models

- The global instruction block is under 220 words. Each command file stays within 60 lines and 700 words, with at most 8 steps and one table of at most 8 lenses. `npm test` enforces it.
- Every upstream path is exact and absolute after install, and `npm test` checks each against `registry.json`.
- Deterministic work (timestamps, ticking boxes, verdicts) runs as a CLI command, so the model does not have to do it.

## Upstream skills

astack links these by reference and never vendors their code:
[gstack](https://github.com/garrytan/gstack),
[mattpocock/skills](https://github.com/mattpocock/skills),
[pstack](https://github.com/backnotprop/pstack),
[context7](https://github.com/upstash/context7),
[superpowers](https://github.com/obra/superpowers),
[impeccable](https://github.com/pbakaus/impeccable),
[vercel-labs/agent-skills](https://github.com/vercel-labs/agent-skills),
[vercel-labs/agent-browser](https://github.com/vercel-labs/agent-browser),
[visual-explainer](https://github.com/nicobailon/visual-explainer),
and [humanizer](https://github.com/blader/humanizer).

Recommend a skill through the [Skill Recommendation Issue](https://github.com/haknazar22/astack/issues/new?template=skill-recommendation.yml). To change astack itself, read [CONTRIBUTING.md](CONTRIBUTING.md).
