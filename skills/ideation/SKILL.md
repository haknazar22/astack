---
name: ideation
description: Routes primarily to gstack (office-hours, autoplan) with Pocock grill skills only for remaining edge-case gaps.
---
Do not write app code. **Precedence: `gstack` overrides Matt Pocock's skills on any overlap.**
Read `~/.agents/skills/office-hours/SKILL.md` and `~/.agents/skills/autoplan/SKILL.md`:
1. **Framing (`$office-hours` — gstack):** Challenge assumptions, lock core user value, and cut scope bloat.
2. **Edge-Case Gap Check (Secondary — Pocock):** Only for unaddressed UX/technical edge cases, read `~/.agents/skills/grill-with-docs/SKILL.md` (if repo/docs exist) or `~/.agents/skills/grill-me/SKILL.md` (if empty folder). Ask ≤5 numbered questions total (never repeat questions already asked by `$office-hours`).
3. **Lean Spec & Plan (`$autoplan` — gstack):** Save `docs/SPEC.md` (≤60 lines, bullets/tables only: User Journey + Loading/Empty/Error states + Design Tokens + v1 Scope Cut) and `docs/PLAN.md` (≤50 lines).
4. **Handoff:** Update `.astack/STATE.md` (≤20 lines) and tell the user to open a **fresh chat** and run `$build`.
