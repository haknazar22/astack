# astack
Lean Codex router; astack owns no third-party prompt logic and sparse-clones selected skills into `~/.astack/src/`, linking them from `~/.agents/skills/`.
**Precedence:** `gstack` takes precedence over Matt Pocock's skills whenever workflows overlap.
## Install / update
```bash
curl -fsSL https://raw.githubusercontent.com/haknazar22/astack/main/install.sh | bash
```
## Uninstall
```bash
bash ~/.astack/repo/install.sh --uninstall
```
## MVP commands
| Command | Purpose |
| --- | --- |
| `$start` | Inspect project state and route to the next step |
| `$ideation` | Frame the problem and write a lean spec and plan |
| `$build` | Implement features or focused bug fixes |
| `$test` | Verify journeys and fix defects |
| `$ship` | Review, test, and prepare a release |
## Upstream credits
- [`garrytan/gstack`](https://github.com/garrytan/gstack) — Garry Tan
- [`backnotprop/pstack`](https://github.com/backnotprop/pstack) — Lauren Tan
- [`mattpocock/skills`](https://github.com/mattpocock/skills) — Matt Pocock
- [`pbakaus/impeccable`](https://github.com/pbakaus/impeccable) — Paul Bakaus
All upstream authors retain ownership; astack only routes to their skills and transparently credits them.
