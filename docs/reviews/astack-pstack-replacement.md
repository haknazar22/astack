# Should astack replace backnotprop/pstack with mdsmithaustin/pstack?

Status: Research recommendation; no registry or code changes.
Evidence date: 2026-12-02. Sources are pinned in the citations below.

## Recommendation

Keep `backnotprop/pstack`; do not replace it with `mdsmithaustin/pstack`.
If the goal is to use `reflect`, add the existing mirror skill to astack's
registry instead. `reflect` exists in the original upstream, the current mirror,
and the proposed port; it is missing from astack because it is not registered.

## Why not replace the source

1. **The registry would break.** astack maps `pstack/tdd` to `skills/tdd`
   (`haknazar22/astack:registry.json:151`), but the port renamed that folder to
   `poteto-tdd` (`mdsmithaustin/pstack:PORTING.md:55`). astack's resolver fails
   on missing registered paths (`haknazar22/astack:bin/cli.js:241`).
2. **Existing installs would reject updates.** astack checks that the installed
   source's `origin` matches the registry URL
   (`haknazar22/astack:bin/cli.js:218-220`); changing the URL causes
   `Unexpected origin` until users reinstall or astack adds migration logic.
3. **The port changes files astack relies on.** `/build` reads `worker.md`;
   the port moves its PR format into a playbook and adds headings the ship gate
   rejects (`mdsmithaustin/pstack:skills/poteto-mode/worker.md:3,9-10`;
   `haknazar22/astack:bin/shipgate.js:341-344`).
4. **The port adds host/runtime assumptions.** Its registered skill text calls
   a `Skill` tool and `pstack-harness`, and uses `PSTACK_SKILLS_ROOT` and
   `python3`; astack does not install that harness or configure those tools.
   The port's README lists Claude Code, Codex, Hermes, and Grok Build, not VS
   Code Chat (`mdsmithaustin/pstack:README.md:28,43-48`).
5. **The current source is closer to upstream.** The mirror's stated policy is
   to keep workflow changes upstream and carry only small compatibility fixes
   (`backnotprop/pstack:MIRROR.md:3-7,36`). At the pinned trees, 82 of 106
   non-statechart upstream skill files were byte-identical in the mirror,
   compared with 9 in the port.

## The `reflect` gap

`reflect` exists in Cursor's pstack, the backnotprop mirror, and the
mdsmithaustin port (`cursor/plugins:pstack/skills/reflect/SKILL.md`;
`backnotprop/pstack:skills/reflect/SKILL.md`;
`mdsmithaustin/pstack:skills/reflect/SKILL.md`). astack's `registry.json`
does not register it (`haknazar22/astack:registry.json:138-184`), which is why
it is absent from astack's sparse local checkout.

The port's version asks the agent to invoke `pstack-harness` to find
transcripts (`mdsmithaustin/pstack:skills/reflect/SKILL.md:10-12`). The
mirror's version uses the bundled pstack instructions instead
(`backnotprop/pstack:skills/reflect/SKILL.md:4,11,17`), so it better fits
astack's current install-by-reference model. `reflect` and `correct` also
serve different purposes: `reflect` mines the current transcript and proposes
skill edits; `correct` turns repeated mistakes into enforced rules.

If that workflow is wanted, register `reflect` under the existing `pstack`
source as a standalone skill. That avoids changing the source URL or replacing
the other skills.

## Revisit only if

- The mirror stops syncing upstream or is archived; compare the port and
  upstream directly before switching.
- A specific port-only skill solves a demonstrated astack workflow gap.
- The port removes dependencies on `pstack-harness` where astack needs them
  and adds Windows coverage.

## Evidence sources

- astack: `registry.json:138-184`, `bin/cli.js:218-241`,
  `bin/shipgate.js:341-344`, `skills/build/SKILL.md:20-21`.
- Mirror: `backnotprop/pstack@940b566` (`MIRROR.md`, `SYNC-LOG.md`,
  `skills/reflect/SKILL.md`, `skills/poteto-mode/worker.md`).
- Port: `mdsmithaustin/pstack@9ae5cab` (`README.md`, `PORTING.md`,
  `skills/reflect/SKILL.md`, `skills/poteto-mode/worker.md`).
- Original: `cursor/plugins@eb55343`, `pstack/skills/reflect/SKILL.md`.
