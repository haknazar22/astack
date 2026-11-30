---
name: ship
description: Routes to gstack careful and gstack-ship for safe review, PR creation, and learning capture.
---
Read `SKILL.md` for `careful` and `gstack-ship`:
1. Run `careful` secret/safety check on `git diff` + fresh-context adversarial diff review + a final anti-slop check.
2. Run full test/lint suites, open PR via `gstack-ship`, append ≤3 learned project rules to project instructions (`AGENTS.md` / `.github/copilot-instructions.md`), and clear `.astack/STATE.md`.
