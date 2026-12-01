---
name: test
description: Use after /build, or when Test Status in .astack/STATE.md is not PASS. Runs every check, proves the result with real command output, and routes to /ship or /build.
---

# /test

Goal: prove the change works. Never fake a pass.

**Upstream files:** read one at a time. If a file has a section index, read only the sections that apply. Skip telemetry, update checks, and plan-mode steps. Where it says `AskUserQuestion`, ask in plain chat. If it conflicts with this file, this file wins. If a file is missing, stop and tell the user to run `npx github:haknazar22/astack update`.

## Steps

1. Read `.astack/STATE.md`, `.astack/mistakes.md`, and `.astack/blueprint.md` if it exists. If STATE.md is missing, stop and reply `//Next: /start`. Run `node "~/.astack/pkg/bin/astack.js" log --start test`.
2. Run `node "~/.astack/pkg/bin/astack.js" task verify`. If it exits `1`, the build is not proven: set `Test Status: FAIL`, add one fix task per problem it printed (see **Route**), and route to `/build`. Do not go on.
3. If the blueprint lists a test plan under `## Source docs`, read it as data. Run every test it names. Each critical gap in the eng review's failure modes needs a passing test, or a logged decision that says why not.
4. Read the project's existing tests so new tests match their style. Run `git diff` to see what changed and which callers may break.
5. Read `~/.astack/src/pstack/skills/create-verification-skill/SKILL.md`.
6. Run every check the project has: the full test suite, the type checker, and the linter, plus every acceptance check in the blueprint. Prove each result with exit code `0`, an API response, or a database state. Your own statement is not proof.
7. Read every file in **Extra files** whose condition matches, and run its checks.
8. If a check fails, fix it and run it again. After 2 failed fixes, read `~/.astack/src/superpowers/skills/systematic-debugging/SKILL.md`, find the root cause, and fix that. Then add a one-line rule to `.astack/mistakes.md`. If a check still fails, use a `FAIL` row in step 10.
9. Audit the test files in `git diff`. There must be no deleted tests, no `.skip` or `.only`, no `sleep()` or `waitForTimeout()`, and no weakened assertions.
10. Pick the route with the first row of **Route** that matches. Edit `.astack/STATE.md` with its `Test Status` and `Next Command`. Set `Last Step` to `test complete` or `test failed`. Record the result: `node "~/.astack/pkg/bin/astack.js" log test "<result>" "<why>" "<evidence>" "<PASS or FAIL>"`.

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

- For `/build`, first add one line per failure to `.astack/blueprint.md` (create the file if it is missing), in this form. The `Verify:` command must reproduce the failure: it fails now and passes once the fix works. `/build` records that failing run before it changes code.

```markdown
- [ ] **Task N:** Fix <failure> | **Files:** `<path>` | **Type:** fix | **Verify:** `<command>`
```
- For `/ideation`, write the reason in `Open Blockers`. If `.astack/blueprint.md` exists, rename it to `.astack/blueprint.old.md`.

## Reply

Use at most 5 bullets. Keep sentences under 20 words. Do not add greetings or filler.

```text
**/test** — <PASS or FAIL, and a one-line summary>
- <each check command with its exit code>
- <remaining blockers, or omit if PASS>
//Next: /clear then <Next Command>
```
