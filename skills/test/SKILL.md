---
name: test
description: Routes to gstack qa + impeccable critique, or pstack create-verification-skill with auto-fix loop.
---
1. **Web Apps:** If gstack's browser is installed (or Playwright CLI is available), read `qa/SKILL.md` and `impeccable/SKILL.md` plus its critique reference, and verify every user journey + mobile/desktop UI. Otherwise fall back to `create-verification-skill`.
2. **APIs / CLIs:** Read `create-verification-skill/SKILL.md` and run repeatable verification scripts.
3. **Auto-Fix Loop (Max 3 Rounds):** Fix defects with minimal diffs (applying pstack anti-slop rules), paste passing proof into `.astack/STATE.md`, and tell user to run `/ship` (or `$ship`).
