<!-- BEGIN ASTACK -->
# astack — Lightweight Multi-Editor Workflow Router
`astack` routes 5 commands (`/start` or `$start`, `/ideation`, `/build`, `/test`, `/ship`) directly to specialist upstream skills:
- `start` — Checks repo/STATE.md, excludes `.astack/` from git status, and routes to the right step.
- `ideation` — Primary: `gstack` (`office-hours`, `autoplan`, conditional `plan-design-review` for UI plans). Secondary: `mattpocock/skills` (`grill-with-docs` / `grill-me`) for edge-case gaps. Outputs lean `docs/SPEC.md` (≤60 lines) & `docs/PLAN.md` (≤50 lines).
- `build` — `mattpocock/skills` (`wayfinder`) + `impeccable` + `pstack` (`poteto-mode`, `architect`).
- `test` — `vercel-labs/agent-browser` + `gstack` (`qa`, conditional `benchmark` for performance checks) + `impeccable` (`critique`), or `pstack` (`create-verification-skill`) for APIs/CLIs.
- `ship` — `gstack` (`careful`, `gstack-ship`) + saves ≤3 learned rules to project instructions.

Mandatory AI Execution Rules:
1. **Precedence:** If any rule conflicts between `gstack` and `mattpocock/skills`, **`gstack` wins**.
2. **Read Upstream First:** Always read the referenced skill's `SKILL.md` from the editor's skill directory before executing that step so the upstream author's exact rules run verbatim. Follow upstream setup requirements separately.
3. **pstack Anti-Slop Law (Enforced on Every Code Change):**
   - **Subtract before you add:** Touch the minimum files and lines needed; never rewrite working adjacent code.
   - **Zero narration comments:** Delete all step-by-step comments (`// Now fetch user`, `// Handle error`, `// Updated logic`). Only keep comments explaining *non-obvious business constraints* or *why* a hack exists.
   - **Zero speculative abstractions:** Do not create single-use helper wrappers, unused interfaces, or "future-proofing" flags.
   - **Mandatory anti-slop pass:** Review `git diff` for unnecessary code before finishing any code edit.
4. **Proof Over Claims:** Never claim tests or UI checks pass without pasting real command/browser output.
5. **Context Hygiene:** Keep `.astack/STATE.md` ≤20 lines (excluded via `.git/info/exclude`) and end every phase in ≤6 bullets: what changed, proof, decisions needed, and next command.
6. **Self-Update:** If the user says "update astack", run `npx github:haknazar22/astack update`.
<!-- END ASTACK -->
