---
name: start
description: Detects project stack, initializes or resumes .astack/ state files, and routes to the exact next workflow without writing code.
---

# Start Workflow

Follow Steps 1 to 5 in exact order. Do NOT write, scaffold, or edit application code.

---

## Step 1: Inspect Workspace & Git State (Read-Only)

1. Check `git status` and top-level project files (`package.json`, `pyproject.toml`, `Cargo.toml`, `go.mod`, `Makefile`, `.cursor/`, `.claude/`).
2. Detect:
   - **Repo type:** `greenfield` (no app source files yet) or `existing`.
   - **Tech stack & commands:** Framework, language, test runner, and build/lint scripts.
   - **Git state:** Current branch and whether uncommitted changes exist.

## Step 2: Initialize or Preserve `.astack/` Memory

1. **IF** `.git/` exists -> Ensure `.astack/` is listed in `.git/info/exclude` (append if missing; never touch `.gitignore`).
2. Create `.astack/` directory if missing:
   - **IF** `.astack/mistakes.md` is missing -> Create it with `# Project Mistakes & Durable Rules` header.
   - **IF** `.astack/STATE.md` already exists -> Read and preserve existing `Goal`, `Decisions`, and `Test Status` notes.

## Step 3: Classify Task & Choose Route (Deterministic Rules)

Inspect the user's request alongside `.astack/STATE.md` and `.astack/blueprint.md`:

- **Route 1 (`Resume in-flight work`):**
  - **IF** `.astack/blueprint.md` exists and has unchecked `- [ ]` tasks -> Set `Mode: resume` and `Next Command: /build`.
  - **ELSE IF** `.astack/blueprint.md` has all `[x]` tasks and `Test Status` is not `PASS` -> Set `Mode: verify` and `Next Command: /test`.
- **Route 2 (`Small, clear bugfix or single-file tweak`):**
  - **IF** user describes a concrete, small bugfix or 1-file change with clear target files and no architectural ambiguity -> Set `Mode: bugfix` and `Next Command: /build`.
- **Route 3 (`New app, new feature, or unclear scope`):**
  - **ELSE** (greenfield app, multi-file feature, or ambiguous requirements) -> Set `Mode: feature` (or `greenfield`) and `Next Command: /ideation`.

## Step 4: Write Compact `.astack/STATE.md`

Save a terse, scannable handoff in `.astack/STATE.md` (preserve existing notes; do not bloat):

```markdown
# astack State

- **Goal:** <1-sentence user objective>
- **Stack & Scripts:** <detected language/framework + test/build commands>
- **Mode:** <greenfield | feature | bugfix | resume | verify>
- **Decisions:** <preserved decisions or "None yet">
- **Modified Files:** <dirty git files or "Clean">
- **Open Blockers:** <ambiguities/risks or "None">
- **Test Status:** <PENDING | PASS>
- **Last Step:** start complete
- **Next Command:** </ideation | /build | /test>
```

## Step 5: Mandatory Exit Check & Handoff

1. **Exit Proof:** Confirm `.astack/STATE.md` and `.astack/mistakes.md` exist on disk, `.astack/` is excluded in `.git/info/exclude`, and zero app files were created or modified.
2. **Reply Format (ASD-STE100 + Hard Caps):**
   **`/start`** — `<1-line detected stack & routing decision>`
   - **Goal:** `<1-line goal>`
   - **Stack:** `<detected stack & key scripts>`
   - **Tip:** `<1-sentence plain-English mentor tip tailored to this repo/task>`
     `//Next:` `/clear` then `<Next Command>`
