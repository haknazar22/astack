<!-- BEGIN ASTACK -->
# astack
<!-- ASTACK_COMMAND:start -->

<!-- ASTACK_COMMAND:ideation -->

<!-- ASTACK_COMMAND:build -->

<!-- ASTACK_COMMAND:test -->

<!-- ASTACK_COMMAND:ship -->

Only edit task files; ask before unrelated refactors or package installs. Before `/build`, inspect Git and checkpoint with a lightweight `astack-checkpoint-<timestamp>` tag, or a WIP stash for uncommitted work. Never expose secrets/API keys or run destructive commands without confirmation. Never delete tests, weaken assertions, or disable linters/type checks to pass. Read `.astack/mistakes.md` before `/build` and `/ship`; log every bug fix or user correction as a one-line rule there.
<!-- END ASTACK -->
