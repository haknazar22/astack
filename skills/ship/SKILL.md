---
name: ship
description: Use when Test Status in .astack/STATE.md is PASS and the user wants to commit, push, or open a pull request. Updates the existing docs, audits staged files, and delivers only after the user confirms.
---

# /ship

Goal: deliver the tested work safely. Never push without the user's approval.

**Upstream files:** read one at a time. If a file has a section index, read only the sections that apply. Skip telemetry, update checks, and plan-mode steps. Where it says `AskUserQuestion`, ask in plain chat. If it conflicts with this file, this file wins. If a file is missing, stop and tell the user to run `npx github:haknazar22/astack update`.

## Steps

1. Read `.astack/STATE.md`, `.astack/mistakes.md`, and `.astack/blueprint.md` if it exists. If a task is `- [ ]`, stop and reply `//Next: /build`. If `Test Status: PASS` is missing, stop and reply `//Next: /test`. Run `node "~/.astack/pkg/bin/astack.js" log --start ship`.
2. Run `git branch --show-current`. Never push to `main` or `master` without the user's approval.
3. Update the existing docs. Read `~/.astack/src/gstack/document-release/SKILL.md`, then `~/.astack/src/gstack/document-release/sections/audit-scope.md` and `~/.astack/src/gstack/document-release/sections/release-body.md`. Run its Steps 1 to 6 on every existing doc that this change makes stale, including files under `docs/`. Skip its Steps 7 to 9 and its Codex review. Never bump `VERSION`. Polish CHANGELOG wording only, and never delete or rewrite an entry. Do not create doc pages: list each gap for the PR body. Keep a list of the files you edit.
4. Read `~/.astack/src/pstack/skills/technical-writing/SKILL.md`, then `~/.astack/src/pstack/skills/unslop/SKILL.md`. Use both on the lines you changed in step 3, on the commit message, and on the PR text. Leave unchanged lines as they are. Do not rewrite files under `docs/designs/` or `docs/reviews/` that `/ideation` wrote. They are decision records. Only stage them with the change.
5. Read `.astack/decisions.tsv`. For each item the reviews deferred or marked out of scope, ask the user whether to add it to `TODOS.md`. Ask once per item. If yes, write it with these fields: What, Why, Pros, Cons, Context, and Depends on. The rows that record a tradeoff, a deviation, or a blast-radius finding feed the PR body.
6. Run `git status` and `git diff --cached` (or `git diff` if nothing is staged). Read `~/.astack/src/gstack/careful/SKILL.md`. Check that no key, token, real `.env` file (`.env.example` is fine), or `.astack/` file is staged, and that no `TODO` or `FIXME` is left in changed files. `TODOS.md` is exempt.
7. Show `.astack/mistakes.md`. Ask whether a bug or correction from this cycle needs a new one-line rule. If the file has more than 15 lines, read `~/.astack/src/pstack/skills/correct/SKILL.md` and offer to make the repeated mistakes impossible with types, a lint rule, or a test.
8. Read `~/.astack/src/pstack/skills/poteto-mode/worker.md`. Write the PR as it says: a title `type(scope): subject`, and a body of at most 40 lines with these `##` headings in order, empty ones dropped: `Why`, `What changed`, `Scope`, `Tradeoffs`, `Blast Radius`, `Verification`. Build them from `.astack/decisions.tsv`. Put long logs in a PR comment. Open the PR ready for review, not as a draft.
9. Show the user the target branch, the doc files you edited in step 3, the `TODOS.md` items, the commit summary, and the PR title and body. If the branch is `main` or `master`, also offer to create a feature branch first (recommended) and ask which they choose. Ask for explicit approval. Stop until the user says yes.
10. After approval, read `~/.astack/src/gstack/ship/SKILL.md`. Its own docs audit (Step 14.5) should find nothing new. If it edits a file, use `unslop` on that edit before you commit. Its PR format yields to step 8. Commit, push the feature branch with `git push origin <branch>`, and open or update the PR. Never use `--tags` or `--force`. Never push `astack-checkpoint-*` tags.
11. Check that `git status` is clean and the push or PR command exited `0`. Rename `.astack/blueprint.md` (if it exists) to `.astack/blueprint.done.md`, and `.astack/decisions.tsv` (if it exists) to `.astack/decisions.done.tsv`. Edit `.astack/STATE.md`: `Test Status: PENDING`, `Last Step: ship complete`, `Next Command: /start`.

## Reply

Use at most 5 bullets. Keep sentences under 20 words. Do not add greetings or filler.

```text
**/ship** — <one-line delivery summary>
- <PR URL, or the push command with its exit code>
- <mistake-rule status>
//Next: /start
```
