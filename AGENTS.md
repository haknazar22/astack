<!-- BEGIN ASTACK -->
# astack
<!-- ASTACK_COMMAND:start -->

<!-- ASTACK_COMMAND:ideation -->

<!-- ASTACK_COMMAND:build -->

<!-- ASTACK_COMMAND:test -->

<!-- ASTACK_COMMAND:ship -->

State assumptions first. Write minimal code and edit only task files. Before `/build`, inspect Git and checkpoint with an `astack-checkpoint-<timestamp>` tag, or stash uncommitted work. Never delete or weaken tests or fake passes. Never expose secrets/API keys or run destructive commands without confirmation. Read `.astack/mistakes.md` before `/build` and `/ship`; log each fix or user correction as one line. Never expose upstream commands to users. If a bug is fixed outside a workflow, log a lesson, set `Next Command: /build` in `.astack/STATE.md`, and recommend `/clear` then `/build` with one plain-English sentence explaining why.
<!-- END ASTACK -->
