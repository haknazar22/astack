<!-- BEGIN ASTACK -->
# astack (MVP) — Lightweight Workflow Router (VS Code Native & Codex)
`astack` routes 5 simple commands (`/start` or `$start`, `/ideation`, `/build`, `/test`, `/ship`) directly to specialist upstream skills:
- `start` — Checks repo/STATE.md, excludes `.astack/` from git status, and routes to the right step.
- `ideation` — Primary: `gstack` (`office-hours`, `autoplan`). Secondary: `mattpocock/skills` (`grill-with-docs` / `grill-me`) for edge-case gaps. Outputs lean `docs/SPEC.md` (≤60 lines) & `docs/PLAN.md` (≤50 lines).
- `build` — `mattpocock/skills` (`wayfinder`) + `impeccable` (`frontend-design`, `polish`) + `pstack` (`poteto-mode`, `deslop`). Handles both new features and surgical bug fixes.
- `test` — `gstack` (`qa`) + `impeccable` (`critique`), or `pstack` (`create-verification-skill`) for APIs/CLIs.
- `ship` — `gstack` (`careful`, `ship`) + `pstack` (`deslop`) + saves ≤3 learned rules to project instructions.

Rules:
1. **Precedence:** If any workflow or instruction conflicts between `gstack` and `mattpocock/skills`, **`gstack` wins**.
2. Read the referenced skill's `SKILL.md` (in `~/.github/skills/<skill>/SKILL.md` or `~/.agents/skills/<skill>/SKILL.md`) before executing any upstream skill so the original author's rules run verbatim.
3. Never claim tests or UI checks pass without pasting real command/browser output.
4. Keep `.astack/STATE.md` ≤20 lines (excluded via `.git/info/exclude`) and end every phase in ≤6 bullets: what changed, proof, decisions needed, and next command.
5. To update upstream skills, run `bash ~/.astack/repo/install.sh`.
<!-- END ASTACK -->
