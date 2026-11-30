---
name: build
description: Routes to wayfinder, impeccable UI craft, and pstack poteto-mode + architect + deslop for features and bug fixes.
---
Read `.astack/STATE.md`, `docs/SPEC.md` (if present), `docs/PLAN.md` (if present), and `SKILL.md` for `wayfinder`, `poteto-mode`, `architect`, and `deslop` (`gstack` rules override Pocock on any overlap):
1. **Baseline & Map:** Run existing tests/build first so working features never break. Map only task-relevant files via `wayfinder`. (For bugs, capture failing reproduction proof *before* editing code.)
2. **UI Craft (If Frontend):** Read `frontend-design/SKILL.md` and `polish/SKILL.md` (`impeccable`) to enforce accessibility, responsive layout, and all empty/loading/error states.
3. **Minimal Implementation & Cleanup:** Implement via `poteto-mode` + `architect` ("subtract before you add"), clean via `deslop`, paste passing test proof into `.astack/STATE.md`, and tell user to run `/test` (or `$test`).
