---
name: ship
description: Routes release and delivery checks to gstack.
---
Read `.astack/mistakes.md` and confirm its rules are satisfied. Before shipping, check that no `.env*` file is staged and scan staged changes for hardcoded secrets. Use `careful` for safety checks, then `gstack-ship` for delivery. Precedence: `gstack` overrides `mattpocock/skills`.
