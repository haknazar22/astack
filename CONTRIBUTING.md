# Contributing

## Core philosophy

astack never vendors third-party skill code. Keep contributions to the registry, the wrappers in `skills/` (`plan`, `build`, `ship`, and the `test` alias), and the CLI or documentation that supports them. Upstream authors retain ownership of their work.

## Add or update an upstream skill

1. Add or update a source under `sources` in `registry.json`. Set its GitHub `repo`, list required setup under `prerequisites`, and map each skill name under `skills` to one or more candidate paths relative to that repository's root.
2. Add the source name to `precedence`. Sources are checked in order; later sources take precedence when they provide the same skill name.
3. Add each skill name to the matching `commandSkills` entry. Installers link only the astack workflows, never upstream skill names.
4. Add a row to that command's table in `skills/<command>/SKILL.md`. Write the path as `~/.astack/src/<source>/<registry path>/SKILL.md`. Do not copy upstream code into this repository.
5. Run `npm test`. It checks that every path in a wrapper exists in `registry.json`, belongs to that wrapper's command, and that every registered skill is used.
6. Open a pull request that explains the workflow fit, any overlap or precedence decisions, prerequisites, and evidence for the recommendation.

## Write wrappers that small models can follow

The wrappers in `skills/` are prompts. Small models read them, so keep them literal.

- **Layout:** frontmatter, `# /<command>`, a one-line goal, `## Steps` (numbered, one action each), tables for conditions, and `## Reply` with a fixed template that ends in `//Next:`.
- **Description:** start with "Use when" (or "Use first" or "Use after"). Do not put a colon followed by a space, or a `#`, in it. Either one breaks plain YAML.
- **Exact text:** put file names, commands, and values in backticks. Say what happens when a step fails: stop and show the error, or give the exact next command.
- **Plain words:** write "Read X" and "Run Y". Avoid jargon and abstract rules. Keep sentences short.
- **Tables for routing:** say whether to read every matching row or only the first one.
- **No shell dialects:** do not use bash-only syntax such as `$(date)`. Windows agents run PowerShell. Move deterministic work into a CLI command, as `state` and `checkpoint` do.
- **State files:** use plain `Key: value` lines such as `Test Status: PASS`. Do not add bold or bullets.
- **Size:** wrappers have no word limit. Keep the marked block in `AGENTS.md` under the word budget in `tests/wrappers.test.js`.
- **Flow changes:** if a wrapper writes new values to `STATE.md` or the blueprint, update the router lines in the marked block of `AGENTS.md`, and check that no command can reach a dead end.
- **Gates:** a wrapper never ticks a task, writes a receipt, writes `Test Status`, or commits for the user. It runs `handoff`, `task`, `test`, or `ship` from `bin/flow.js`, `bin/testgate.js`, and `bin/shipgate.js`. If you add a step, change `pipelines` in `registry.json`, the step table in the wrapper, and the proof in the gate together.
- **Decision briefs:** the protocol lives once, in `bin/ask.js` (`astack ask` with no arguments prints the format). Each wrapper carries a one-line pointer: obvious fixes are silent, and everything subjective, high-risk, or hard to reverse goes to `ask` (exactly 3 options, one recommended) and `decide`. `tests/wrappers.test.js` checks it.
- **Tools:** a skill that needs a CLI declares it under `prerequisites` in `registry.json`. Add `autoInstall`, `install`, and `postInstall` when astack can set it up, so `init` and `update` install it and `doctor` checks it.

## Checks

```sh
# About one second: wrapper layout, paths, block budget, router, docs
node --test tests/wrappers.test.js

# Everything: about five to six minutes on a Windows laptop; the five slowest tests print to stderr
npm test
```

Tests need Node.js 18.15 or later (the summary reporter uses Node's custom test reporter). The CLI itself still runs on Node.js 18.0 or later.

Run `npm test` before every commit. CI runs `npm ci` and `npm test` on Ubuntu, macOS, and Windows with Node 18. The `Doctor` workflow also installs astack against the real upstream repositories every day on Ubuntu, so a renamed upstream path fails CI.

The Windows CI leg runs the installer-shim test. Run it locally on Windows too:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File tests/install.test.ps1
```

## Commits

Write each subject as what changed and why, such as `Route unproven test runs to /build`. Do not use one-word subjects such as `fix`, `fixed`, `udpated`, `commit`, or `fdsa`. Never commit `node_modules` or `.agents/skills`; `tests/wrappers.test.js` fails if git tracks them.
