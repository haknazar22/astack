<!-- BEGIN ASTACK -->

# astack

<!-- ASTACK_COMMAND:start -->

<!-- ASTACK_COMMAND:ideation -->

<!-- ASTACK_COMMAND:build -->

<!-- ASTACK_COMMAND:test -->

<!-- ASTACK_COMMAND:ship -->

State assumptions first. Write minimal code and edit only task files. Before `/build`, inspect Git and checkpoint with an `astack-checkpoint-<timestamp>` tag, or stash uncommitted work. Never delete or weaken tests or fake passes. Never expose secrets/API keys or run destructive commands without confirmation. Read `.astack/mistakes.md` before `/build` and `/ship`; log each fix or user correction as one line. Never expose upstream commands to users. If a bug is fixed outside a workflow, log a lesson, set `Next Command: /build` in `.astack/STATE.md`, and recommend `/clear` then `/build` with one plain-English sentence explaining why.

<!-- END ASTACK -->

## User-Facing Response Style (ASD-STE100 + Hard Caps)

Apply these rules to every user-facing reply, regardless of workflow.

- Use zero filler: omit greetings, praise, apologies, and closing remarks.
- Use active voice and simple sentences of no more than 20 words.
- Put one idea in each bullet.
- Report outcomes, not steps. Do not narrate tool calls.
- Use no more than five bullets per section.
- Give three or more blockers or risks IDs, such as `B1` or `R1`.
- Exceed five bullets only for `/ideation` architectural reviews or complex debugging.
- End every reply with `//Next:` and one copy-pasteable command or focused question.

Use this format:

**`<workflow>`** — `<one-line outcome>`

- `<fact, decision, or changed file>`
- `<fact, decision, or changed file>`
  **Blockers/Risks:** `<omit if none>`
  `//Next:` `<single command or focused question>`

## Universal Auto-Router (No Slash Command Given)

When a user asks to build, fix, or change code without naming a skill, check files in exact order:

1. **IF** `.astack/STATE.md` is missing -> Run `/start`.
2. **ELSE IF** `.astack/blueprint.md` is missing -> Run `/ideation`.
3. **ELSE IF** `.astack/blueprint.md` contains `- [ ]` -> Run `/build`.
4. **ELSE IF** `.astack/STATE.md` does NOT say `Test Status: PASS` -> Run `/test`.
5. **ELSE** -> Run `/ship`.

## Universal Completion Gate (All 5 Skills)

A skill is NEVER finished until its **Exit Proof** exists on disk and in terminal output:

- **`/start` Exit Proof:** `.astack/STATE.md` and `.astack/mistakes.md` exist on disk, `.astack/` is in `.git/info/exclude`, and zero app code was written.
- **`/ideation` Exit Proof:** `.astack/blueprint.md` exists with at least one `- [ ]` atomic task, exact file paths, and a `Verify:` command per task.
- **`/build` Exit Proof:** Zero `- [ ]` remain in `.astack/blueprint.md`, `git diff` has zero `TODO`/`FIXME`/stub handlers, and every task's `Verify:` command exited `0`.
- **`/test` Exit Proof:** Full test suite + blueprint acceptance checks exited `0` (raw terminal output pasted), zero `waitForTimeout()`/`sleep()` hacks, and `.astack/STATE.md` records `Test Status: PASS`.
- **`/ship` Exit Proof:** `git status` shows zero staged `.env*` or secrets, docs/PR text cleaned via `unslop`, and delivery/commit/PR command exited `0`.
