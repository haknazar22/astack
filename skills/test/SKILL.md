---
name: test
description: Routes browser QA, performance checks, and API/CLI verification to specialist skills.
---
Never delete tests, weaken assertions, disable linters, or bypass type checks to get a pass.
Cap every fix-and-verify loop at three attempts. If still failing, stop immediately, revert only the failed attempt, explain the root cause in plain English, and ask before trying a fresh approach.
Web: use `agent-browser`, `qa`, and `critique`; load `benchmark` only for performance. API/CLI without browser QA: use `create-verification-skill`. After verification, hand off to `/ship`.
