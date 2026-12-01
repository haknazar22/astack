---
name: ideation
description: Use when the user wants a new app or feature, the scope is unclear, or .astack/blueprint.md is missing. Cuts scope and writes a task plan to .astack/blueprint.md. Writes no application code.
---

# /ideation

Goal: turn the request into `.astack/blueprint.md`. Do not write application code. `gstack` decides scope, trade-offs, and architecture. Other skills only help.

**Upstream files:** read one at a time. If a file has a section index, read only the sections that apply. Skip telemetry, update checks, and plan-mode steps. Where it says `AskUserQuestion`, ask in plain chat. If it conflicts with this file, this file wins. If a file is missing, stop and tell the user to run `npx github:haknazar22/astack update`.

## Steps

1. Read `.astack/STATE.md` and `.astack/mistakes.md`. If STATE.md is missing, stop and reply `//Next: /start`. Scan the repo: list the top folders, read the config files, and open 2 or 3 source files. An empty repo is greenfield.
2. Read `~/.astack/src/gstack/office-hours/SKILL.md`. Write down the goal, constraints, and non-goals. Push back on needless complexity.
3. Read every file in **Extra files** whose condition matches.
4. List 2 or 3 options with one-line trade-offs. Pick the smallest slice that works (YAGNI).
5. Review the plan with the first row of **Review** that matches. Unless you used `autoplan`, ask the user to confirm big scope cuts before step 6.
6. Read `~/.astack/src/superpowers/skills/writing-plans/SKILL.md`. Split the slice into tasks of 2 to 5 minutes. Each task names exact files and one `Verify:` command from the project's own scripts that exits `0` when the task is done. Obey these overrides: do not write to `docs/superpowers/plans/`, do not mention `subagent-driven-development`, and do not add or change anything decided in step 5.
7. Write `.astack/blueprint.md` with the template below.
8. Edit `.astack/STATE.md`: `Test Status: PENDING`, `Last Step: ideation complete`, `Next Command: /build`. Update `Goal`, `Decisions`, and `Open Blockers`.

**Extra files** (read every row that matches)

| When | Read |
| :--- | :--- |
| STATE `Open Blockers` is not `None`, the risk is high, or the user asks to be challenged | `~/.astack/src/pocock/skills/productivity/grill-me/SKILL.md` |
| the plan uses a third-party library, SDK, or API | `~/.astack/src/context7/skills/find-docs/SKILL.md` (get current signatures, never guess) |

**Review** (read the first row that matches)

| When | Read |
| :--- | :--- |
| the user wants a fast or automatic plan | `~/.astack/src/gstack/autoplan/SKILL.md` |
| new product, or a feature that spans several files | `~/.astack/src/gstack/plan-ceo-review/SKILL.md`, then `~/.astack/src/gstack/plan-eng-review/SKILL.md` |
| small change in one module | `~/.astack/src/gstack/plan-eng-review/SKILL.md` |

## Blueprint template

```markdown
# Blueprint: <feature name>

## Goal and non-goals

- **Goal:** <one sentence>
- **Non-goals (YAGNI cuts):** <what we are not building now>

## Verified stack and docs

- <library or API versions and key signatures from step 3, or "Local/stdlib only">

## Architecture and decisions

- <short decisions and target files>

## Tasks

- [ ] **Task 1:** <action> | **Files:** `<path>` | **Verify:** `<command>`
- [ ] **Task 2:** <action> | **Files:** `<path>` | **Verify:** `<command>`
```

## Reply

Use at most 5 bullets. Keep sentences under 20 words. Do not add greetings or filler.

```text
**/ideation** — <blueprint title in one line>
- Goal: <one line>
- Cut: <what you left out>
- Tasks: <count>; first task: <name>
//Next: /clear then /build
```
