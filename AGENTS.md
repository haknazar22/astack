<!-- BEGIN ASTACK -->
# astack

astack adds slash commands to this chat (in Codex, `$` replaces `/`). Run the command the user names. If the user asks for work (build, fix, change, continue, finish) and names no command, run the first line below that matches. Answer questions normally.

<!-- ASTACK_COMMAND:plan -->
- `.astack/STATE.md` or `.astack/blueprint.md` is missing: run `/plan`.
<!-- ASTACK_COMMAND:build -->
- The blueprint has a `- [ ]` task, or `Test Status` is not `PASS`: run `/build`. (After you change code outside a workflow, set `Test Status: PENDING`.)
<!-- ASTACK_COMMAND:test -->
- The user wants only the checks run: run `/test`.
<!-- ASTACK_COMMAND:ship -->
- Otherwise: run `/ship`.

Rules:
- State assumptions first. Write minimal code. Edit only files the task needs.
- Never delete tests, weaken assertions, or fake a pass.
- Never expose secrets or API keys. Never run destructive commands without asking.
- Read `.astack/mistakes.md` before you write or ship code. Log each fix or user correction there as one line.
- If the user runs another installed skill directly, do it, then update `Last Step` in STATE.md (and set `Test Status: PENDING` if code changed).
- Only suggest astack commands, never a helper skill's own command.
- End every astack reply with `//Next:` and one command or question.
<!-- END ASTACK -->

# Working on this repo

The block above (between the markers) is installed into users' global AI instructions. Everything below is for people and AI agents who edit astack itself.

astack is a zero-dependency Node.js CLI plus four short skill files (`plan`, `build`, `ship`, and the `test` alias). It links upstream skills by reference and never copies their code.

## Map

| Path | Purpose |
| :--- | :--- |
| `skills/<command>/SKILL.md` | The wrappers: `plan`, `build`, `ship`, and the `test` alias. AI models read these as prompts. |
| `AGENTS.md` | The marked block is copied into editors' global instructions. |
| `registry.json` | Upstream repos, skill paths, which command loads which skill, the pstack `principles` trigger map, and the `/plan` step order under `pipelines`. |
| `bin/cli.js` | The installer and CLI: `init`, `update`, `doctor`, `check`, `state`, `checkpoint`, `rollback`, `guard`, `uninstall`, plus the gate commands. |
| `bin/flow.js` | The gates: `handoff` (the `/plan` order and proofs), `task` (the `/build` Verify gate and scope check), and `log` (`.astack/decisions.tsv`). |
| `bin/testgate.js` | The verification gate that `/build` ends with: required checks, who may write the verdict, the code fingerprint, and the test-file audit. |
| `bin/shipgate.js` | The `/ship` gate: preflight, docs and PR text checks, the approval bound to the exact change, and the commit and push. |
| `bin/ask.js` | The decision briefs: `ask` (exactly three options and a recommendation), `decide`, and the check that blocks gate commands while a concern is open. |
| `bin/guard.js` | Optional hook that blocks secret writes and destructive commands. `task` also runs every `Verify:` command through it. |
| `tests/` | `node --test tests/wrappers.test.js` takes 1 second. `node --test tests/flow.test.js tests/testgate.test.js tests/ship.test.js tests/ask.test.js` checks the gates. `npm test` runs everything. All tests must pass before every commit. |

## Rules for editing wrappers

AI models read the wrappers, so keep them simple.

1. Every `~/.astack/src/...` path must be `<source>/<registry path>/SKILL.md` from `registry.json`. `npm test` checks this.
2. A wrapper must read every skill listed under its own command in `registry.json`, and no others. The one exception is a pstack principle listed in `registry.json` `principles`: the wrapper points at that map instead of naming the file.
3. Keep the marked block under 220 words. Each wrapper stays within 60 lines and 700 words, and all wrappers within 180 lines (`tests/wrappers.test.js`). Use short numbered steps, plain words, one lens table of at most 8 rows, and one fixed reply template.
4. State files use plain `Key: value` lines such as `Test Status: PASS`. Do not add bold, bullets, or other markup there.
5. If you change what a wrapper writes to `.astack/STATE.md` or `.astack/blueprint.md`, update the router lines in the block above.
6. After every wrapper edit, run `node --test tests/wrappers.test.js`.
7. Wrappers never tick a task, write a receipt, write `Test Status`, or edit `.astack/ideation/` by hand. They run `handoff`, `task`, `test`, `ship`, and `log`. When you change a step, a proof, or a task field, change `bin/flow.js`, `bin/testgate.js`, or `bin/shipgate.js`, the `pipelines` in `registry.json`, and the wrapper together. `tests/wrappers.test.js` fails when they drift.

## Post-Task Visual Teach-Back & Humanizer Workflow
After completing any code change, bug fix, or architectural refactor, run this 3-step teach-back sequence before finishing:

1. **Generate Grounded Visual Graph:** Use the `visual-explainer` skill against the actual `git diff` to create a clear diagram/HTML visual showing what changed, why it changed, and how data or control flows between modified components.
2. **Humanize Narrative Prose Only:** Apply the `humanizer` skill ONLY to the explanatory prose paragraphs to eliminate robotic phrasing, filler, and jargon.
3. **Strict Identifier Lock (Anti-Drift Guardrail):**
   - NEVER rename, paraphrase, or alter file paths, function/class names, variables, CLI commands, or diagram node IDs during humanization.
   - Maintain a strict 1:1 match between every node label in the visual diagram and the code identifiers referenced in the text.
   - End with a concise **"Key Mental Model"** takeaway explaining the root cause and fix pattern so the user learns how to solve similar issues independently.
