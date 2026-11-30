---
name: start
description: Detects project state and routes to the next astack workflow.
---
1. Detect the stack from `package.json`, `pyproject.toml`, and framework/database markers (Next.js, Prisma, Supabase, etc.). If the astack CLI is installed, run `astack state`; otherwise perform the equivalent setup below.
2. In Git repos, add `.astack/` to `.git/info/exclude` without changing `.gitignore`. Create missing `.astack/STATE.md` and `.astack/mistakes.md`; seed mistakes with concise, relevant stack rules (for example: validate API input, keep secrets server-side, use RLS and migrations).
3. Inspect `STATE.md`, `docs/`, and Git status. Print State / Last Step / Next Command; choose a workflow or ask one question if empty. Name any missing workflow.
4. Do not load the next wrapper here. Recommend `/clear` or a fresh chat, then give its command. Optionally check for updates once per session in the background.
