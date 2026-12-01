---
name: ship
description: Use when Test Status in .astack/STATE.md is PASS and the user wants to commit, push, or open a pull request. Cleans docs, audits staged files, and delivers only after the user confirms.
---

# /ship

Goal: deliver the tested work safely. Never push without the user's approval.

**Upstream files:** read one at a time. If a file has a section index, read only the sections that apply. Skip telemetry, update checks, and plan-mode steps. Where it says `AskUserQuestion`, ask in plain chat. If it conflicts with this file, this file wins. If a file is missing, stop and tell the user to run `npx github:haknazar22/astack update`.

## Steps

1. Read `.astack/STATE.md`, `.astack/mistakes.md`, and `.astack/blueprint.md` if it exists. If a task is `- [ ]`, stop and reply `//Next: /build`. If `Test Status: PASS` is missing, stop and reply `//Next: /test`.
2. Run `git branch --show-current`. Never push to `main` or `master` without the user's approval.
3. If the change makes `README.md`, `CHANGELOG.md`, or inline docs stale, update them. Then read `~/.astack/src/pstack/skills/unslop/SKILL.md` and use it on docs, comments, commit messages, and PR text.
4. Run `git status` and `git diff --cached` (or `git diff` if nothing is staged). Read `~/.astack/src/gstack/careful/SKILL.md`. Check that no key, token, real `.env` file (`.env.example` is fine), or `.astack/` file is staged, and that no `TODO` or `FIXME` is left in changed files.
5. Show `.astack/mistakes.md`. Ask whether a bug or correction from this cycle needs a new one-line rule. If the file has more than 15 lines, suggest moving the oldest rules into `AGENTS.md` or a lint check.
6. Show the user the target branch, commit summary, and PR title and body. If the branch is `main` or `master`, also offer to create a feature branch first (recommended) and ask which they choose. Ask for explicit approval. Stop until the user says yes.
7. After approval, read `~/.astack/src/gstack/ship/SKILL.md`. Commit, push the feature branch with `git push origin <branch>`, and open or update the PR. Never use `--tags` or `--force`. Never push `astack-checkpoint-*` tags.
8. Check that `git status` is clean and the push or PR command exited `0`. Rename `.astack/blueprint.md` (if it exists) to `.astack/blueprint.done.md`. Edit `.astack/STATE.md`: `Test Status: PENDING`, `Last Step: ship complete`, `Next Command: /start`.

## Reply

Use at most 5 bullets. Keep sentences under 20 words. Do not add greetings or filler.

```text
**/ship** — <one-line delivery summary>
- <PR URL, or the push command with its exit code>
- <mistake-rule status>
//Next: /start
```
