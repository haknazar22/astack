---
name: start
description: Auto-detect project state, keep .astack/ git-ignored, and route to the right astack step.
---
1. If inside a git repo, ensure `.astack/` is in `.git/info/exclude` so scratch state never pollutes `git status` or PRs.
2. Inspect `.astack/STATE.md`, `docs/`, and `git status`. Print a 3-line summary (State, Last Step, Next Command) and immediately read & run the matching `astack` skill (`ideation`, `build`, `test`, or `ship`), or ask 1 question if the folder is empty.
3. Optionally, once per session, start `node ~/.astack/repo/bin/cli.js check` in the background if that CLI path exists. Continue the normal `/start` flow without waiting; include any update notice if the check finishes.
