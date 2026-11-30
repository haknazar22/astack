---
name: start
description: Detects project state and routes to the next astack workflow.
---
1. In Git repos, exclude `.astack/`; inspect `STATE.md`, `docs/`, and Git status.
2. Print State / Last Step / Next Command; choose a workflow or ask one question if empty. Name any missing workflow.
3. Do not load the next wrapper here. Recommend `/clear` or a fresh chat, then give its command.
4. Optionally check for updates once per session in the background.
