---
name: ideation
description: Researches requirements, checks live docs, and writes a YAGNI implementation blueprint to .astack/blueprint.md.
---

# Ideation Workflow

Follow steps 1 to 6 in exact order. Do NOT write application code. Do NOT skip steps.

## Precedence Rule

- `gstack` is the boss of scope, trade-offs, and architecture.
- External skills (`context7`, `superpowers`) are helpers only. Never let them change scope or overwrite `.astack/` file paths.

---
## Step 1: Read State & Scan Repo (Mandatory)

1. Read `.astack/STATE.md` and `.astack/mistakes.md` if they exist.
2. Check if code files already exist in the workspace:
   - **IF existing repo:** Do a quick read-only scan of folder structure, config files, and coding patterns first. Never propose patterns that clash with existing code.
   - **IF empty repo:** Note that this is a greenfield project.

## Step 2: Frame Problem & Challenge Assumptions (`gstack` + `grill-me`)

1. Read and follow `~/.astack/src/gstack/office-hours/SKILL.md` to define the goal, constraints, and non-goals. Push back if the user's idea adds unnecessary complexity.
2. Check if Pocock `grill-me` is needed:
   - **IF** `.astack/STATE.md` marks unresolved ambiguity, OR the change has high risk, OR the user asks to be challenged -> Read and follow `~/.astack/src/skills/grill-me/SKILL.md` (or the mapped `grill-me` path in `~/.astack/src/`).
   - **ELSE** -> Skip `grill-me`.

## Step 3: Check Live Library Docs (`context7` — Conditional)

1. Inspect `.astack/STATE.md`, `package.json`, `requirements.txt`, `Cargo.toml`, or `go.mod`.
2. **IF** the planned feature uses third-party libraries, SDKs, or external APIs:
   - Read and follow `~/.astack/src/context7/skills/context7-cli/SKILL.md` (run `npx ctx7@latest` to fetch current docs/signatures so you do not guess outdated APIs).
3. **ELSE** (pure standard library or local logic):
   - Skip Context7.

## Step 4: Options, YAGNI Cut & Architecture Review (`gstack`)

1. Propose **2 to 3 concrete options** with short trade-offs, then apply **YAGNI** (You Aren't Gonna Need It) to pick the simplest single vertical slice.
2. Run `gstack` review based on task size:
   - **IF** user requested fast/autonomous planning -> Read and follow `~/.astack/src/gstack/autoplan/SKILL.md`.
   - **ELSE IF** new product or multi-file feature -> Read and follow `~/.astack/src/gstack/plan-ceo-review/SKILL.md`, then `~/.astack/src/gstack/plan-eng-review/SKILL.md`.
   - **ELSE** (small, single-module task) -> Read and follow `~/.astack/src/gstack/plan-eng-review/SKILL.md` only.
3. **Approval Gate:** Unless `autoplan` is active, ask the user to confirm major scope cuts before Step 5.

## Step 5: Slice Into Atomic Tasks (`superpowers:writing-plans`)

1. Read and follow `~/.astack/src/superpowers/skills/writing-plans/SKILL.md` to turn the approved slice into sequential 2–5 minute tasks.
2. **STRICT OVERRIDES (Must Obey):**
   - Do **NOT** create or write to `docs/superpowers/plans/`.
   - Do **NOT** write `REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development` in the output.
   - Do **NOT** add features or change architecture decided in Step 4.

## Step 6: Save Files & Stop

1. Write `.astack/blueprint.md` using the exact template below (keep bullet points short and factual):

```markdown
# Blueprint: <Feature Name>

## Goal & Non-Goals

- **Goal:** <1 sentence>
- **Non-Goals (YAGNI Cuts):** <what we are NOT building now>

## Verified Stack & Docs

- <Library/API versions & key signatures verified in Step 3, or "Local/stdlib only">

## Architecture & Key Decisions

- <Short bulleted decisions & target files>

## Atomic Tasks

- [ ] **Task 1:** <action> | **Files:** `<path>` | **Verify:** `<command>`
- [ ] **Task 2:** <action> | **Files:** `<path>` | **Verify:** `<command>`
```

2. Update `.astack/STATE.md` to set `Last Step: ideation complete` and `Next Command: /build`.
3. Tell the user: **"Blueprint saved to `.astack/blueprint.md`. Run `/clear` and then `/build`."**
