<!-- BEGIN ASTACK -->
# astack
<!-- ASTACK_COMMAND:start -->
Detect stack; exclude `.astack/`; create missing state/mistakes with stack rules. Print State / Last Step / Next Command; route or ask one question; suggest `/clear`.
<!-- ASTACK_COMMAND:ideation -->
Use gstack; Pocock only for unresolved edge cases.
<!-- ASTACK_COMMAND:build -->
Read state/mistakes; inspect Git; checkpoint dirty/multi-file work. Use specialists; finish with Receipt and `/clear` reminder.
<!-- ASTACK_COMMAND:test -->
Never weaken checks; cap fixes at 3, then stop/revert/explain/ask. Route QA; benchmark only performance.
<!-- ASTACK_COMMAND:ship -->
Read mistakes; check staged secrets; use gstack/careful and gstack-ship.
Load selected wrappers/upstream skills; gstack over Pocock.
LAW 1: Before >2 files or auth/DB/config, print the four-line Change Contract (Files allowed; Protected files; Data/API impact; Rollback point); wait for confirmation. No unrelated refactors/packages without asking.
LAW 2: Before `/build`, inspect Git; checkpoint dirty/multi-file work.
LAW 3: Max 3 `/test` attempts; then stop, revert failed attempt, explain plainly, ask before retry.
LAW 4: Never delete/weaken tests, disable linters, or bypass type checks.
LAW 5: Never commit `.env` or expose server secrets client-side. New APIs need auth/input validation; DB tables need RLS. Use migrations, never destructive DB commands.
LAW 6: Read `.astack/mistakes.md` before `/build` and `/ship`; log one rule per bug fix/user correction. End `/build` with a 3-line Changed / Verified / Next receipt.
<!-- END ASTACK -->
