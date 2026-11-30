---
name: build
description: Implements .astack/blueprint.md cleanly under pstack guardrails, conditional domain skills, and strict exit proof.
---

# Build Workflow

Follow Steps 1 to 6 in exact order. Do NOT skip steps. Do NOT invoke upstream slash commands directly.

## Precedence Rule

- `pstack` `poteto-mode` always governs coding style, surgical scope, blast-radius safety, verification, and cleanup.
- External skills (`superpowers`, `vercel`, `Impeccable`, `context7`) are scoped helpers only. If rules conflict, `pstack` wins.

---

## Step 1: Safety, Memory & Git Checkpoint (Mandatory)

1. Read `.astack/STATE.md`, `.astack/mistakes.md`, and `.astack/blueprint.md`.
   - **IF** `.astack/blueprint.md` is missing or has zero `- [ ]` tasks -> Stop and tell the user: `//Next:` `/ideation`
2. Inspect `git status` and create a checkpoint before editing any file:
   - **IF** working tree is clean -> Run `git tag astack-checkpoint-$(date +%Y%m%d-%H%M%S)`.
   - **IF** uncommitted changes exist -> Run `git stash push -u -m "astack-checkpoint-$(date +%Y%m%d-%H%M%S)"` and re-apply (`git stash pop`) before coding.

## Step 2: Load `pstack` Core & Conditional Skills

1. **Always Active:** Read and follow `~/.astack/src/pstack/poteto-mode/SKILL.md` (edit only files required by `.astack/blueprint.md`; no unrelated refactors).
2. **Conditional Routing (Load ONLY matching skills):**
   - **IF** working in an unfamiliar module/directory -> Read and follow `~/.astack/src/pstack/how/SKILL.md`.
   - **IF** feature spans 2+ files -> Read and follow `~/.astack/src/pstack/architect/SKILL.md`.
   - **IF** editing shared utilities, types, schemas, or helpers -> Read and follow `~/.astack/src/pstack/blast-radius/SKILL.md` _before_ modifying signatures.
   - **IF** implementing logic, API routes, state machines, or bug fixes -> Read and follow `~/.astack/src/superpowers/skills/test-driven-development/SKILL.md` (Red-Green-Refactor within `poteto-mode` rules; verify in task batches, not redundant per-line review loops).
   - **IF** `.astack/STATE.md` or `package.json` includes React or Next.js -> Read and follow `~/.astack/src/vercel-labs/skills/react-best-practices/SKILL.md`.
   - **IF** modifying UI, CSS, or frontend components -> Read and follow `~/.astack/src/impeccable/SKILL.md` (Vercel owns data/SSR boundaries; `Impeccable` owns visual polish).
   - **IF** touching auth, permissions, payments, or SQL/DB queries -> Audit changes against OWASP top risks (authz bypass, injection, exposed secrets).
   - **IF** a third-party library throws API/version errors -> Read and follow `~/.astack/src/context7/skills/context7-cli/SKILL.md` (`npx ctx7@latest`) to verify exact signatures.
   - **IF** `.astack/blueprint.md` has 3+ independent modules -> Read and follow `~/.astack/src/superpowers/skills/subagent-driven-development/SKILL.md`, injecting `poteto-mode` and `.astack/mistakes.md` constraints into every sub-agent prompt.

## Step 3: Execute Blueprint Tasks & Update Live Ledger

1. Work through `.astack/blueprint.md` tasks sequentially (or via isolated sub-agents if 3+ modules).
2. **Anti-Stub Rule:** Never write `TODO`, `FIXME`, `Not implemented`, mock placeholders, or empty handlers.
3. After completing each task:
   - Run that task's exact `Verify:` command in the terminal.
   - **ONLY IF** the command exits `0` -> Edit `.astack/blueprint.md` to change `- [ ]` to `- [x]` for that task.

## Step 4: Failure Circuit Breaker

- **IF** 2 consecutive build or test attempts fail on the same issue -> Stop guessing, read and follow `~/.astack/src/superpowers/skills/systematic-debugging/SKILL.md` to isolate the root cause, and log a one-line prevention rule in `.astack/mistakes.md`.

## Step 5: Consolidated Diff Audit

1. Run `git diff` and `git status` once across all changes.
2. Confirm:
   - Every task in `.astack/blueprint.md` is `[x]`.
   - Zero unrelated files were modified.
   - Zero `.env*` files, hardcoded secrets, or `TODO`/`FIXME` stubs exist in the diff.

## Step 6: Mandatory Exit Check & Handoff

Do NOT claim `/build` is finished until every item below is verified:

1. **Exit Proof:** Zero `- [ ]` remain in `.astack/blueprint.md`, zero stubs exist in `git diff`, and final build/verification commands exited `0` (include raw exit status in reply).
2. **Update State:** Write `Last Step: build complete` and `Next Command: /test` in `.astack/STATE.md`.
3. **Reply Format (ASD-STE100 + Hard Caps):**
   **`/build`** — `<1-line summary of completed blueprint>`
   - `<changed files & raw terminal exit-0 verification proof>`
   - `<any new rule logged to .astack/mistakes.md, or omit>`
     `//Next:` `/clear` then `/test`
