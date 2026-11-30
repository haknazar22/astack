---
name: ideation
description: Routes primarily to gstack (office-hours, autoplan, plan-design-review) with Pocock grill skills only for remaining edge-case gaps.
---
Do not write app code. **Precedence: `gstack` overrides Matt Pocock's skills on any overlap.**
Read `office-hours/SKILL.md` and `autoplan/SKILL.md` from `~/.github/skills/` (or `~/.agents/skills/`):
1. **Framing (`office-hours` — gstack):** Challenge assumptions, lock core user value, and cut scope bloat.
2. **Edge-Case Gap Check (Secondary — Pocock):** Only for unaddressed UX/technical edge cases, read `grill-with-docs/SKILL.md` (if repo/docs exist) or `grill-me/SKILL.md` (if empty folder). Ask ≤5 numbered questions total (never repeat questions already asked by `office-hours`).
3. **Lean Spec & Plan (`autoplan` — gstack):** Save `docs/SPEC.md` (≤60 lines, bullets/tables only: User Journey + Loading/Empty/Error states + Design Tokens + v1 Scope Cut) and `docs/PLAN.md` (≤50 lines).
4. **UI Design Review (Conditional — gstack):** If the spec or plan involves user-facing UI, layouts, or frontend flows, read `plan-design-review/SKILL.md` from `~/.github/skills/` (or `~/.agents/skills/`) and run it before completing `/ideation`.
5. **Handoff:** Update `.astack/STATE.md` (≤20 lines) and tell the user to start a **fresh chat** and run `/build` (or `$build`).
