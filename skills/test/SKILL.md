---
name: test
description: Verifies changes with concrete terminal/state proof, blocks flake-masking, and routes remaining work.
---

# Test Workflow

Follow Steps 1 to 6 in exact order. Do NOT skip steps. Never expose or invoke upstream slash commands directly.

## Precedence Rule

- `pstack` governs verification discipline and benchmark checks.
- Never delete existing tests, weaken assertions, add `.skip`, or insert `sleep()` / `waitForTimeout()` calls to force a pass.

---

## Step 1: Load Context & Blueprint Acceptance Criteria (Mandatory)

1. Read `.astack/STATE.md`, `.astack/mistakes.md`, and `.astack/blueprint.md`.
2. Inspect existing test files, helpers, and fixtures first so any new tests match repo conventions.
3. Run `git diff` to identify all changed files and trace affected callers/consumers (`what-could-break`).

## Step 2: Baseline Verification (`pstack` Leads)

1. Read and follow `~/.astack/src/pstack/skills/create-verification-skill/SKILL.md`.
2. Run the project's full test suite, typechecker, and linter, plus every acceptance criterion from `.astack/blueprint.md`.
3. **Prove-It-Ran Rule:** Verify state changes via deterministic assertions (exit code `0`, API response payload, or DB state)—never rely solely on agent narration.

## Step 3: Conditional Domain Checks (Load ONLY Matching)

- **IF** `git diff` touches UI, CSS, routes, or frontend components:
  1. Read and follow `~/.astack/src/agent-browser/skills/agent-browser/SKILL.md` and `~/.astack/src/gstack/qa/SKILL.md` (verify real DOM/API outcomes, not stuck redirects).
  2. Read `~/.astack/src/impeccable/.agents/skills/impeccable/reference/critique.md` to audit visual polish.
- **IF** changes affect hot paths, queries, bundle size, or performance-critical logic:
  - Read and follow `~/.astack/src/pstack/skills/benchmark-checklist/SKILL.md`.

## Step 4: Failure Circuit Breaker

- **IF** a test fails -> Diagnose and fix up to 2 attempts.
- **IF** the failure remains after 2 fix attempts -> Stop guessing, read and follow `~/.astack/src/superpowers/skills/systematic-debugging/SKILL.md` to isolate root cause, and log a one-line rule in `.astack/mistakes.md`.

## Step 5: Anti-Cheat Audit

Before marking tests passed, inspect `git diff` on test files to confirm:

- Zero tests were deleted or marked `.skip` / `.only`.
- Zero arbitrary `waitForTimeout()` or `sleep()` delays were added.
- Zero assertions were loosened to hide broken behavior.

## Step 6: Mandatory Exit Check & Handoff

1. **Determine Route:**
   - **IF** all tests and checks exited `0` -> Set `Test Status: PASS`, `Last Step: test complete`, and `Next Command: /ship` in `.astack/STATE.md`.
   - **ELSE IF** implementation bugs remain -> Set `Test Status: FAIL`, `Last Step: test failed`, and `Next Command: /build` in `.astack/STATE.md`.
   - **ELSE IF** an architectural/scope flaw was uncovered -> Set `Test Status: FAIL`, `Last Step: test blocked`, and `Next Command: /ideation` in `.astack/STATE.md`.
2. **Reply Format (ASD-STE100 + Hard Caps):**
   **`/test`** — `<PASS or FAIL + 1-line summary>`
   - `<raw test/lint/build command & exit code>`
   - `<remaining blockers or regression notes, or omit if PASS>`
     `//Next:` `/clear` then `<Next Command>`
