---
name: start
description: Use first in a project, when .astack/STATE.md is missing, or when the next step is unclear. Detects the stack, creates the .astack/ state files, and picks the next command. Writes no application code.
---

# /start

Goal: set up `.astack/` and pick the next command. Do not write application code.

## Steps

1. Run `git status`. Note the branch and any changed files.
2. Find the stack. Look for `package.json`, `pyproject.toml`, `Cargo.toml`, `go.mod`, and `Makefile`. Note the language, framework, test command, and build command.
3. Run `node "~/.astack/pkg/bin/astack.js" state`. It creates `.astack/STATE.md` and `.astack/mistakes.md` if they are missing, and hides `.astack/` from Git. If it fails, stop and show the error.
4. Pick `Next Command`. Use the first row that matches.

| When | Next Command |
| :--- | :--- |
| `.astack/blueprint.md` has a `- [ ]` task | `/build` |
| all blueprint tasks are `- [x]` and `Test Status` is not `PASS` | `/test` |
| all blueprint tasks are `- [x]` and `Test Status: PASS` | `/ship` |
| the user wants one small fix in known files | `/build` (first write a one-task blueprint, see below) |
| anything else: new app, new feature, unclear scope | `/ideation` |

5. For the small-fix row only: write the one-task blueprint (template below).
6. Edit `.astack/STATE.md`. Keep `Decisions` and `Test Status` if they have values. Set `Goal` (one sentence), `Stack` (language, framework, test command), `Last Step: start complete`, and `Next Command`.
7. Check that both state files exist and that you changed no application file.

## One-task blueprint (small fix only)

Write this to `.astack/blueprint.md`:

```markdown
# Blueprint: <fix name>

- [ ] **Task 1:** <the fix> | **Files:** `<path>` | **Verify:** `<test command>`
```

## Reply

Use at most 5 bullets. Keep sentences under 20 words. Do not add greetings or filler.

```text
**/start** — <detected stack and route in one line>
- Goal: <one line>
- Stack: <language, framework, test command>
- Tip: <one plain sentence that helps with this repo or task>
//Next: /clear then <Next Command>
```
