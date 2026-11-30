---
name: test
description: Routes to gstack qa + impeccable critique, or pstack create-verification-skill with auto-fix loop.
---
1. **Web Apps:** If `~/.astack/src/gstack/browse/dist/browse` exists (or Playwright CLI is available), read `~/.agents/skills/{qa,critique}/SKILL.md` and verify every user journey + mobile/desktop UI. Otherwise fall back to `$create-verification-skill`.
2. **APIs / CLIs:** Read `~/.agents/skills/create-verification-skill/SKILL.md` and run repeatable verification scripts.
3. **Auto-Fix Loop (Max 3 Rounds):** Fix defects with minimal diffs, paste passing proof into `.astack/STATE.md`, and tell user to run `$ship`.
