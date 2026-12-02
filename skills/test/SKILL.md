---
name: test
description: Use when the user wants only the checks run, or Test Status is not PASS. Alias that runs the verification pass of /build and nothing else. Never edits code.
---

# /test

Goal: prove the change works through the astack test gate, without touching tasks. You never edit code here; a failure becomes a fix task for `/build`.

## Steps

1. Read `.astack/STATE.md` and `.astack/blueprint.md`. If either is missing, stop and reply `//Next: /plan`.
2. Open the `/build` skill and do only its steps 5 to 7 (verify, prove, `test finish`). Skip its task loop and checkpoint.
3. If `/build` is not installed, tell the user to run `npx github:haknazar22/astack update` and stop.

## Reply

```text
**/test** — <PASS or FAIL, one line>
- Checks: <ids with results; unproven or failed>
//Next: /clear then <Next Command>
```
