# astack

> **Install via AI Chat**
>
> Paste this into VS Code Chat, Cursor, Codex, or Claude Code:
>
> Run `npx github:haknazar22/astack` and enable Agent Skills.

A lightweight workflow router for VS Code, Codex, Cursor, and Claude Code.
`astack` does not vendor third-party skill code: it sparse-clones selected upstream skills and links them into five commands.

## Install and update

Requires Node.js 18+, npm/npx, Git, and network access. On macOS, Linux, and Windows:

```sh
npx github:haknazar22/astack
```

```sh
npx github:haknazar22/astack update
npx github:haknazar22/astack doctor
npx github:haknazar22/astack check
npx github:haknazar22/astack uninstall
```

`init` is the default. `update` refreshes the selected upstream checkouts.
Doctor verifies the skill links, not whether an editor loads them or the upstream
tools are runnable. `check` looks for upstream commits newer than the last sync;
results are cached for seven days, and network failures are ignored. Uninstall
removes astack-owned links and instruction blocks and deletes `~/.astack`.
Modified checkouts and unrelated skill paths are protected.

The CLI has no npm dependencies; upstream skills can have their own prerequisites.
In particular, [gstack's installation and setup](https://github.com/garrytan/gstack)
are needed for its runtime and browser tools. Read the upstream instructions
before running a skill.

## Editor support

| Editor | Start command | Personal skills location |
| :--- | :--- | :--- |
| VS Code Chat | `/start` | `~/.copilot/skills` |
| Codex | `$start` | `~/.agents/skills` |
| Cursor | `/start` | `~/.cursor/skills` |
| Claude Code | `/start` | `~/.claude/skills` |

The CLI also links `~/.github/skills` for compatibility and writes marked
instruction blocks under `~/.github`, `~/.codex`, `~/.cursor/rules`, and
`~/.claude`. Editor versions and settings determine which instruction locations
are loaded; verify discovery in a new chat and configure the editor if needed.

## The 5 Commands

| VS Code Chat | Codex | What It Routes To |
| :--- | :--- | :--- |
| **`/start`** | **`$start`** | Detects project state, hides `.astack/` from git status, and launches the next step. |
| **`/ideation`** | **`$ideation`** | `gstack` (`office-hours`, `autoplan`, conditional `plan-design-review` for UI plans) + `mattpocock/skills` (`grill-with-docs` / `grill-me`) for a lean spec and plan. |
| **`/build`** | **`$build`** | `wayfinder` + `impeccable` + `pstack` (`poteto-mode`, `architect`). |
| **`/test`** | **`$test`** | `vercel-labs/agent-browser` + `gstack` (`qa`, conditional `benchmark` for performance checks) + `impeccable` (`critique`), or `pstack` (`create-verification-skill`) with an auto-fix loop. |
| **`/ship`** | **`$ship`** | `gstack` (`careful`, `gstack-ship`) + learned project rules. |

*Conflict precedence: `gstack` always overrides `mattpocock/skills` on any overlap.*

The wrapper keeps the `ship` name; upstream gstack's skill is linked as
`gstack-ship`. Recommend a skill via the
[Skill Recommendation Issue](https://github.com/haknazar22/astack/issues/new?template=recommend-skill.yml).

## Upstream Credits

- **Garry Tan** — [`garrytan/gstack`](https://github.com/garrytan/gstack)
- **Lauren Tan** — [`backnotprop/pstack`](https://github.com/backnotprop/pstack)
- **Matt Pocock** — [`mattpocock/skills`](https://github.com/mattpocock/skills)
- **Paul Bakaus** — [`pbakaus/impeccable`](https://github.com/pbakaus/impeccable)
- **Vercel Labs** — [`vercel-labs/agent-browser`](https://github.com/vercel-labs/agent-browser)

All upstream authors retain ownership; astack only routes to their skills.
