---
name: build
description: Routes to wayfinder, impeccable UI craft, and pstack poteto-mode + architect with strict anti-slop enforcement.
---
Read `.astack/STATE.md`, `docs/SPEC.md` (if present), `docs/PLAN.md` (if present), and `SKILL.md` for `wayfinder`, `poteto-mode`, and `architect` (`gstack` rules override Pocock on any overlap):
1. **Baseline & Map:** Run existing tests/build first so working features never break. Map only task-relevant files via `wayfinder`. (For bugs, capture failing reproduction proof *before* editing code.)
2. **UI Craft (If Frontend):** Read `impeccable/SKILL.md` and its relevant design or polish references to enforce accessibility, responsive layout, and all empty/loading/error states.
3. **Minimal Implementation (`poteto-mode` + `architect`):** Write the smallest clean diff that solves the requirement. Do not refactor unrelated code.
4. **Mandatory Anti-Slop Pass:** Inspect `git diff` and strip:
   - Any comment that merely narrates what the next line of code does
   - Any unused imports, dead variables, or single-use wrapper functions
   - Any defensive `try/catch` or fallback logic that swallows real errors
5. **Proof & Handoff:** Re-run tests, paste passing output into `.astack/STATE.md`, and tell user to run `/test` (or `$test`).
