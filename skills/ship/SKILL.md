---
name: ship
description: Audits staged changes, cleans docs/PR text, graduates durable rules, and prepares safe delivery.
---

# Ship Workflow

Follow Steps 1 to 6 in exact order. Do NOT skip steps.

## Precedence Rule

- `pstack` governs cleanup (`unslop`) and repo hygiene.
- `gstack` governs staged-file safety (`careful`) and PR/release delivery (`ship`).
- Never push local `astack-checkpoint-*` tags, never push `.env*`/secrets, and never force-push.

---

## Step 1: Pre-Ship Readiness Gate (Mandatory)

1. Read `.astack/STATE.md`, `.astack/mistakes.md`, and `.astack/blueprint.md` (if present).
2. Check readiness:
   - **IF** `.astack/blueprint.md` still has unchecked `- [ ]` tasks -> Stop and reply: `//Next:` `/build`
   - **IF** `.astack/STATE.md` does NOT record `Test Status: PASS` -> Stop and reply: `//Next:` `/test`
3. Verify current Git branch (`git branch --show-current`). Never push directly to `main` or `master` unless the user explicitly approves.

## Step 2: Doc Sync & Anti-Slop Cleanup (`pstack:unslop`)

1. Check if code changes require updates to `README.md`, `CHANGELOG.md`, or inline docs, and update them if stale.
2. Read and follow `~/.astack/src/pstack/skills/unslop/SKILL.md` to strip AI filler/buzzwords from modified docs, comments, commit messages, and PR descriptions.

## Step 3: Staged File & Secret Audit (`gstack:careful`)

1. Run `git status` and `git diff --cached` (or `git diff` if unstaged).
2. Read and follow `~/.astack/src/gstack/careful/SKILL.md` to verify:
   - Zero `.env*` files, API keys, tokens, or local `.astack/` files are staged.
   - Zero `TODO`/`FIXME` debug leftovers remain in changed files.
   - Local tags match `git tag -l "astack-checkpoint-*"` and are excluded from any push command (`git push origin <branch>`, never `--tags`).

## Step 4: Mistake Memory Graduation

1. Review `.astack/mistakes.md`.
2. Ask the user if any bug or correction from this cycle should be added as a one-line rule.
3. **IF** `.astack/mistakes.md` exceeds 15 lines -> Recommend promoting the oldest/most durable rules into `AGENTS.md` (or automated lint/test checks) and pruning them from `mistakes.md`.

## Step 5: Human Confirmation & Delivery (`gstack:ship`)

1. Show the exact target branch, commit summary, and PR title/body to the user.
2. **Approval Gate:** Ask for explicit user confirmation before executing `git push` or creating/updating a PR.
3. Once approved, read and follow `~/.astack/src/gstack/ship/SKILL.md` to commit, push the feature branch (without checkpoint tags), and open/update the PR.

## Step 6: Mandatory Exit Check & Handoff

1. **Exit Proof:** Confirm `git status` is clean, zero checkpoint tags were pushed, and the push/PR command exited `0`.
2. **Update State:** Write `Last Step: ship complete` and `Next Command: /start` in `.astack/STATE.md`.
3. **Reply Format (ASD-STE100 + Hard Caps):**
   **`/ship`** — `<1-line summary of commit/PR delivery>`
   - `<PR URL or branch push exit-0 proof>`
   - `<mistake rule status or graduation note>`
     `//Next:` `/start`
