---
name: ship
description: Checks project rules and secrets before delivery.
---
Read `.astack/mistakes.md` and confirm its rules are satisfied. Check staged changes for `.env*` files, API keys, and hardcoded secrets. Use `gstack/careful` for safety checks, then `gstack-ship` for delivery.
