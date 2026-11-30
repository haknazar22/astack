---
name: test
description: Routes web app QA to gstack qa, conditional performance checks to gstack benchmark, and impeccable critique via Vercel agent-browser, or pstack create-verification-skill with auto-fix loop.
---
1. **Web Apps (Browser QA + Visual Critique):**
   - Read `SKILL.md` for `agent-browser`, `qa` (`gstack`), and `critique` (`impeccable`).
   - If performance, page load speed, or Core Web Vitals regressions need to be checked, read `benchmark/SKILL.md` (`gstack`) and run `/benchmark`.
   - Use **`agent-browser`** (`npx agent-browser` / `agent-browser` CLI) as the primary cross-platform browser driver (works on macOS, Linux, and Windows with ~90% fewer tokens than raw DOM dumps; fall back to `gstack` `browse` only if preferred).
   - Follow **`qa`** (`gstack`) to walk every user journey in `docs/SPEC.md` (happy path, form errors, empty states, console/network errors) across desktop and mobile viewports, and run **`critique`** (`impeccable`) to catch UI/UX defects.
2. **APIs / CLIs / Non-Browser Projects:**
   - Read `create-verification-skill/SKILL.md` (`pstack`) and run repeatable end-to-end verification scripts.
3. **Auto-Fix Loop (Max 3 Rounds):**
   - Fix defects with minimal diffs (applying `pstack` anti-slop rules), re-verify until green, paste passing proof into `.astack/STATE.md`, and tell the user to run `/ship` (or `$ship`).
