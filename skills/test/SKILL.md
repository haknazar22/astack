---
name: test
description: Use after /build, or when Test Status in .astack/STATE.md is not PASS. Runs every check, proves the result with real command output, and routes to /ship or /build.
---

# /test

Goal: prove the change works. Never fake a pass.

**Upstream files:** read one at a time. If a file has a section index, read only the sections that apply. Skip telemetry, update checks, and plan-mode steps. Where it says `AskUserQuestion`, ask in plain chat. If it conflicts with this file, this file wins. If a file is missing, stop and tell the user to run `npx github:haknazar22/astack update`.

## Steps

1. Read `.astack/STATE.md`, `.astack/mistakes.md`, and `.astack/blueprint.md` if it exists. If STATE.md is missing, stop and reply `//Next: /start`.
2. Read the project's existing tests so new tests match their style. Run `git diff` to see what changed and which callers may break.
3. Read `~/.astack/src/pstack/skills/create-verification-skill/SKILL.md`.
4. Run every check the project has: the full test suite, the type checker, and the linter, plus every acceptance check in the blueprint. Prove each result with exit code `0`, an API response, or a database state. Your own statement is not proof.
5. Read every file in **Extra files** whose condition matches, and run its checks.
6. If a check fails, fix it and run it again. After 2 failed fixes, read `~/.astack/src/superpowers/skills/systematic-debugging/SKILL.md`, find the root cause, and fix that. Then add a one-line rule to `.astack/mistakes.md`. If a check still fails, use a `FAIL` row in step 8.
7. Audit the test files in `git diff`. There must be no deleted tests, no `.skip` or `.only`, no `sleep()` or `waitForTimeout()`, and no weakened assertions.
8. Pick the route with the first row of **Route** that matches. Edit `.astack/STATE.md` with its `Test Status` and `Next Command`. Set `Last Step` to `test complete` or `test failed`.

**Extra files** (read every row that matches)

| When | Read |
| :--- | :--- |
| the diff touches UI, CSS, routes, or front-end components | `~/.astack/src/agent-browser/skills/agent-browser/SKILL.md`, then `~/.astack/src/gstack/qa/SKILL.md`, then `~/.astack/src/impeccable/.agents/skills/impeccable/reference/critique.md` |
| the change affects hot paths, queries, or bundle size | `~/.astack/src/pstack/skills/benchmark-checklist/SKILL.md` |

**Route** (use the first row that matches)

| When | Test Status | Next Command |
| :--- | :--- | :--- |
| every check exited `0` | `PASS` | `/ship` |
| bugs remain | `FAIL` | `/build` |
| the plan itself is wrong | `FAIL` | `/ideation` |

- For `/build`, first add one line per failure to `.astack/blueprint.md` (create the file if it is missing): `- [ ] **Task N:** Fix <failure> | **Files:** <path> | **Verify:** <command>`.
- For `/ideation`, write the reason in `Open Blockers`. If `.astack/blueprint.md` exists, rename it to `.astack/blueprint.old.md`.

## Reply

Use at most 5 bullets. Keep sentences under 20 words. Do not add greetings or filler.

```text
**/test** — <PASS or FAIL, and a one-line summary>
- <each check command with its exit code>
- <remaining blockers, or omit if PASS>
//Next: /clear then <Next Command>
```
