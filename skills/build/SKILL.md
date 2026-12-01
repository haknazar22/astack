---
name: build
description: Use when .astack/blueprint.md has unchecked tasks, or the user asks to implement or fix code. Saves a checkpoint, completes the blueprint task by task, and audits the diff.
---

# /build

Goal: finish every task in `.astack/blueprint.md`. Add nothing else.

**Upstream files:** read one at a time. If a file has a section index, read only the sections that apply. Skip telemetry, update checks, and plan-mode steps. Where it says `AskUserQuestion`, ask in plain chat. If it conflicts with this file, this file wins. If a file is missing, stop and tell the user to run `npx github:haknazar22/astack update`.

## Steps

1. Read `.astack/STATE.md`, `.astack/mistakes.md`, and `.astack/blueprint.md`. If STATE.md is missing, stop and reply `//Next: /start`. If the blueprint is missing or has no `- [ ]` task, stop and reply `//Next: /start`.
2. Run `node "~/.astack/pkg/bin/astack.js" checkpoint`. It saves your work as a Git tag or stash. If it fails, stop and show the error.
3. Read `~/.astack/src/pstack/skills/poteto-mode/SKILL.md`. It always rules code style, scope, safety, and cleanup.
4. Read every file in **Extra files** whose condition matches. If two files conflict, `poteto-mode` wins.
5. Do each unchecked task in order:
   1. Make the change. Never leave `TODO`, `FIXME`, stubs, or empty handlers.
   2. Run the task's `Verify:` command.
   3. If it exits `0`, change that task from `- [ ]` to `- [x]` in the blueprint.
6. If the same problem fails twice, stop guessing. Read `~/.astack/src/superpowers/skills/systematic-debugging/SKILL.md`, find the root cause, and add a one-line rule to `.astack/mistakes.md`.
7. Run `git status` and `git diff` once. Check that every task is `- [x]`, no unrelated file changed, and the diff has no real `.env` file (`.env.example` is fine), no secret, and no `TODO` or `FIXME`.
8. Edit `.astack/STATE.md`: `Test Status: PENDING`, `Last Step: build complete`, `Next Command: /test`.

Done when no `- [ ]` is left, every `Verify:` command exited `0`, and the diff is clean.

**Extra files** (read every row that matches, top to bottom)

| When | Read |
| :--- | :--- |
| the module is unfamiliar | `~/.astack/src/pstack/skills/how/SKILL.md` |
| a task touches 2 or more files | `~/.astack/src/pstack/skills/architect/SKILL.md` |
| you change a shared helper, type, or schema (read before you change its signature) | `~/.astack/src/pstack/skills/blast-radius/SKILL.md` |
| you write logic, API routes, state machines, or bug fixes | `~/.astack/src/superpowers/skills/test-driven-development/SKILL.md` |
| the project uses React or Next.js | `~/.astack/src/vercel-agent-skills/skills/react-best-practices/SKILL.md` |
| you change UI, CSS, or front-end components | `~/.astack/src/impeccable/.agents/skills/impeccable/SKILL.md` |
| a third-party library gives API or version errors | `~/.astack/src/context7/skills/find-docs/SKILL.md` |
| the blueprint has 3 or more independent modules | `~/.astack/src/superpowers/skills/subagent-driven-development/SKILL.md` (put the `poteto-mode` rules and `.astack/mistakes.md` in every sub-agent prompt) |

If you touch auth, permissions, payments, or SQL, also check for broken access control, injection, and exposed secrets.

## Reply

Use at most 5 bullets. Keep sentences under 20 words. Do not add greetings or filler.

```text
**/build** — <one-line summary>
- <changed files, and the verify command with its exit code>
- <new rule added to .astack/mistakes.md, or omit>
//Next: /clear then /test
```
