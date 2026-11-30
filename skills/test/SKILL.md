---
name: test
description: Verifies changes with pstack's repro-first harness.
---
Lead with `pstack/create-verification-skill`: reproduce the issue, build an executable verification harness, and run it. For browser/UI checks, add `vercel-labs/agent-browser`, `gstack/qa`, and `impeccable/critique`; use `benchmark` only for performance work.
Never weaken tests or disable checks. After three post-repro fix attempts, stop and ask; preserve pstack's reproduction harness. Hand off to `/ship`.
