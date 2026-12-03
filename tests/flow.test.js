'use strict';

// Checks for the gates in bin/flow.js: the decision log, the /ideation handoff, and the /build task gate.
// Run alone with: node --test tests/flow.test.js

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { test } = require('node:test');

const cli = path.resolve(__dirname, '..', 'bin', 'cli.js');

function project(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'astack-flow-test-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const astack = (args, expected = 0) => {
    const result = spawnSync(process.execPath, [cli, ...args], { cwd: dir, encoding: 'utf8' });
    assert.equal(result.status, expected, `astack ${args.join(' ')}\n${result.stdout}\n${result.stderr}`);
    return result.stdout + result.stderr;
  };
  const write = (file, text) => {
    fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    fs.writeFileSync(path.join(dir, file), text);
  };
  const text = file => fs.readFileSync(path.join(dir, file), 'utf8');
  assert.equal(spawnSync('git', ['init', dir], { encoding: 'utf8' }).status, 0);
  astack(['state']);
  return { dir, astack, write, text };
}

const design = status => `# Design: x\n\nStatus: ${status}\n\n## Problem Statement\np\n\n## Premises\np\n\n## Approaches Considered\na\n\n## Recommended Approach\nr\n\n## Open Questions\nNone\n`;
const report = last => `# Review\n\n## GSTACK REVIEW REPORT\n| Review | Status |\n\n${last}\n`;
const blueprint = (docs, tasks) => `# Blueprint: x\n\n## Source docs\n\n${docs}\n\n## Tasks\n\n${tasks}\n`;
const task = (n, files, type, verify, docs) => `- [ ] **Task ${n}:** do ${n} | **Files:** ${files} | **Type:** ${type} | **Verify:** \`${verify}\`${docs === undefined ? '' : ` | **Docs:** ${docs}`}`;

test('log writes the show-me-your-work TSV: one header, one-line cells, a formula guard, and a start row only when rows exist', t => {
  const { dir, astack, text } = project(t);
  assert.match(astack(['log', '--start', 'build']), /no earlier rows/);
  assert.equal(fs.existsSync(path.join(dir, '.astack', 'decisions.tsv')), false);

  astack(['log', 'ideation', 'chose\tthe\nplan', 'smallest slice', 'docs/designs/x.md', 'ok']);
  astack(['log', 'build', '=SUM(1)', 'why', 'evidence', 'ok']);
  astack(['log', '--start', 'test']);

  const rows = text('.astack/decisions.tsv').trim().split('\n').map(line => line.split('\t'));
  assert.deepEqual(rows[0], ['ts', 'phase', 'decision', 'why', 'evidence', 'result']);
  assert.equal(rows.filter(row => row[0] === 'ts').length, 1);
  assert.equal(rows[1][2], 'chose the plan');
  assert.equal(rows[2][2], "'=SUM(1)");
  assert.equal(rows[3][1], 'start');
  assert.match(rows[3][2], /^test run started; rows .* were not written by this run$/);
  assert.ok(rows.every(row => row.length === 6));
});

test('handoff refuses out-of-order steps, weak proofs, and unreasoned skips, and writes STATE only when finish passes', t => {
  const { dir, astack, write, text } = project(t);
  assert.match(astack(['handoff', 'next'], 1), /No ideation run/);
  assert.match(astack(['handoff', 'start']), /office-hours/);

  assert.match(astack(['handoff', 'done', 'plan-eng-review', '--artifact', 'x.md'], 1), /office-hours has no receipt/);

  write('docs/designs/x.md', design('DRAFT'));
  assert.match(astack(['handoff', 'done', 'office-hours', '--artifact', 'docs/designs/x.md'], 1), /Status: APPROVED/);
  write('docs/designs/x.md', design('APPROVED'));
  assert.match(astack(['handoff', 'done', 'office-hours', '--artifact', 'docs/designs/x.md']), /office-hours DONE/);

  assert.match(astack(['handoff', 'done', 'plan-eng-review', '--artifact', 'docs/designs/x.md'], 1), /grill-me has no receipt.*skip it with a reason/);
  assert.match(astack(['handoff', 'skip', 'grill-me'], 1), /--reason is required/);
  astack(['handoff', 'skip', 'grill-me', '--reason', 'no open risk']);
  astack(['handoff', 'skip', 'plan-ceo-review', '--reason', 'one module']);
  assert.match(astack(['handoff', 'skip', 'plan-eng-review', '--reason', 'tired'], 1), /required and cannot be skipped/);

  write('docs/reviews/x-eng-review.md', report('looks fine'));
  assert.match(astack(['handoff', 'done', 'plan-eng-review', '--artifact', 'docs/reviews/x-eng-review.md'], 1), /NO UNRESOLVED DECISIONS/);
  write('docs/reviews/x-eng-review.md', `${report('NO UNRESOLVED DECISIONS')}\n## Extra\n`);
  assert.match(astack(['handoff', 'done', 'plan-eng-review', '--artifact', 'docs/reviews/x-eng-review.md'], 1), /last "## " heading/);
  write('docs/reviews/x-eng-review.md', report('NO UNRESOLVED DECISIONS'));
  astack(['handoff', 'done', 'plan-eng-review', '--artifact', 'docs/reviews/x-eng-review.md']);
  astack(['handoff', 'skip', 'find-docs', '--reason', 'stdlib only']);

  assert.match(astack(['handoff', 'finish'], 1), /no receipt for writing-plans/);
  const docs = '- Design doc: `docs/designs/x.md`\n- Eng review: `docs/reviews/x-eng-review.md`';
  write('.astack/blueprint.md', blueprint(docs, '- [ ] **Task 1:** do it | **Files:** `a.js` | **Verify:** `node a.js`'));
  assert.match(astack(['handoff', 'done', 'writing-plans'], 1), /Task 1 is missing Type/);
  write('.astack/blueprint.md', blueprint('- Design doc: `docs/designs/missing.md`', task(1, '`a.js`', 'feature', 'node a.js')));
  assert.match(astack(['handoff', 'done', 'writing-plans'], 1), /do not exist: docs\/designs\/missing\.md/);
  write('docs/notes/x-implementation.md', 'Decision: use the shared gate.\nTest plan: preserve the recorded red and green runs.\n');
  write('.astack/blueprint.md', blueprint(
    '- Implementation note: `docs/notes/x-implementation.md`',
    [
      task(1, '`a.js`', 'feature', 'node a.js', '`docs/notes/x-implementation.md`'),
      task(2, '`b.js`', 'fix', 'node b.js')
    ].join('\n')
  ));
  assert.match(astack(['handoff', 'done', 'writing-plans'], 1), /Every task must include Docs:/);
  write('.astack/blueprint.md', blueprint([
    '- Implementation note: `docs/notes/x-implementation.md`',
    '- Unused design: `docs/designs/x.md`'
  ].join('\n'), task(1, '`a.js`', 'feature', 'node a.js', '`docs/notes/x-implementation.md`')));
  assert.match(astack(['handoff', 'done', 'writing-plans'], 1), /Source docs lists files no task uses: docs\/designs\/x\.md/);
  write('.astack/blueprint.md', blueprint(
    '- Implementation note: `docs/notes/x-implementation.md`',
    task(1, '`a.js`', 'feature', 'node a.js', '`docs/reviews/x-eng-review.md`')
  ));
  assert.match(astack(['handoff', 'done', 'writing-plans'], 1), /Task 1 Docs lists files missing from ## Source docs/);
  write('.astack/blueprint.md', blueprint(
    '- Implementation note: `docs/notes/x-implementation.md`',
    task(1, '`a.js`', 'feature', 'node a.js', '`docs/notes/x-implementation.md`')
  ));
  astack(['handoff', 'done', 'writing-plans']);

  assert.match(text('.astack/STATE.md'), /Next Command: \/plan/, 'STATE must not move before finish');
  astack(['handoff', 'finish']);
  const state = text('.astack/STATE.md');
  assert.match(state, /Test Status: PENDING/);
  assert.match(state, /Last Step: plan complete/);
  assert.match(state, /Next Command: \/build/);
  assert.equal((state.match(/Next Command:/g) || []).length, 1);
  assert.match(text('.astack/decisions.tsv'), /ideation\t.*office-hours DONE/);

  fs.appendFileSync(path.join(dir, 'docs/reviews/x-eng-review.md'), '\nedited later\n');
  assert.match(astack(['handoff', 'verify']), /Changed since ideation: docs\/reviews\/x-eng-review\.md/);
  fs.rmSync(path.join(dir, 'docs/designs/x.md'));
  assert.match(astack(['handoff', 'verify'], 1), /Missing: office-hours artifact docs\/designs\/x\.md/);
});

test('handoff fast mode starts at autoplan, an open run resumes, and a finished run is archived by the next start', t => {
  const { dir, astack, write } = project(t);
  assert.match(astack(['handoff', 'start', '--mode', 'fast']), /Next: step 1 of 4, autoplan/);
  assert.match(astack(['handoff', 'start']), /Resuming the open ideation run \(fast mode\)/);
  write('docs/reviews/auto.md', report('NO UNRESOLVED DECISIONS'));
  assert.match(astack(['handoff', 'done', 'autoplan', '--artifact', 'docs/reviews/auto.md']), /Next: step 2 of 4, grill-me \(optional\)/);
  astack(['handoff', 'skip', 'grill-me', '--reason', 'none']);
  astack(['handoff', 'skip', 'find-docs', '--reason', 'none']);
  write('.astack/blueprint.md', blueprint('- Review: `docs/reviews/auto.md`', task(1, '`a.js`', 'fix', 'node a.js')));
  astack(['handoff', 'done', 'writing-plans']);
  astack(['handoff', 'finish']);
  astack(['handoff', 'start']);
  assert.equal(fs.existsSync(path.join(dir, '.astack', 'ideation.old', 'run.md')), true);
  assert.match(fs.readFileSync(path.join(dir, '.astack', 'ideation', 'run.md'), 'utf8'), /Status: OPEN/);
});

test('handoff rejects a blueprint that was already there when ideation started, so writing-plans must write a new one', t => {
  const { astack, write } = project(t);
  write('docs/reviews/auto.md', report('NO UNRESOLVED DECISIONS'));
  write('.astack/blueprint.md', blueprint('- Review: `docs/reviews/auto.md`', task(1, '`a.js`', 'fix', 'node a.js')));
  astack(['handoff', 'start', '--mode', 'fast']);
  astack(['handoff', 'done', 'autoplan', '--artifact', 'docs/reviews/auto.md']);
  astack(['handoff', 'skip', 'grill-me', '--reason', 'none']);
  astack(['handoff', 'skip', 'find-docs', '--reason', 'none']);
  assert.match(astack(['handoff', 'done', 'writing-plans'], 1), /is the blueprint from before this ideation run/);
  write('.astack/blueprint.md', blueprint('- Review: `docs/reviews/auto.md`', task(2, '`a.js`', 'fix', 'node a.js')));
  astack(['handoff', 'done', 'writing-plans']);
});

test('handoff verify passes on the small-fix route, where /plan wrote the blueprint and no handoff ran', t => {
  const { astack } = project(t);
  assert.match(astack(['handoff', 'verify']), /small-fix route/);
});

const GATE = "process.exit(require('fs').existsSync('impl.txt') ? 0 : 1);\n";

test('task red refuses until /build has read the ideation documents, and refuses again when one changed after the read', t => {
  const { astack, write } = project(t);
  write('gate.js', GATE);
  write('docs/designs/x.md', design('APPROVED'));
  write('docs/reviews/y.md', report('NO UNRESOLVED DECISIONS'));
  write('.astack/blueprint.md', blueprint([
    '- Design doc: `docs/designs/x.md`',
    '- Review: `docs/reviews/y.md`'
  ].join('\n'), task(1, '`impl.txt`', 'feature', 'node gate.js')));

  assert.match(astack(['task', 'red', '1'], 1), /has not recorded reading the ideation documents/);
  astack(['task', 'reads', '1']);
  write('docs/designs/x.md', `${design('APPROVED')}\nedited after the read\n`);
  assert.match(astack(['task', 'red', '1'], 1), /docs\/designs\/x\.md changed after it was read/);
  astack(['task', 'reads', '1']);
  write('docs/reviews/y.md', `${report('NO UNRESOLVED DECISIONS')}\nedited after the read\n`);
  assert.match(astack(['task', 'red', '1'], 1), /docs\/reviews\/y\.md changed after it was read/);
  astack(['task', 'reads', '1']);
  assert.match(astack(['task', 'red', '1']), /red recorded \(exit 1\)/);
});

test('build reads and validates only the source docs assigned to each task', t => {
  const { astack, write } = project(t);
  write('gate.js', GATE);
  write('docs/designs/first.md', design('APPROVED'));
  write('docs/reviews/second.md', report('NO UNRESOLVED DECISIONS'));
  write('.astack/blueprint.md', blueprint([
    '- Design: `docs/designs/first.md`',
    '- Review: `docs/reviews/second.md`'
  ].join('\n'), [
    task(1, '`impl.txt` `gate.js`', 'feature', 'node gate.js', '`docs/designs/first.md`'),
    task(2, '`impl.txt` `gate.js`', 'feature', 'node gate.js', '`docs/reviews/second.md`')
  ].join('\n')));

  const handoff = astack(['handoff', 'verify']);
  assert.match(handoff, /Read: docs\/designs\/first\.md for Task 1/);
  assert.match(handoff, /Read: docs\/reviews\/second\.md for Task 2/);

  astack(['task', 'reads', '1']);
  assert.match(astack(['task', 'red', '1']), /red recorded \(exit 1\)/);
  assert.match(astack(['task', 'red', '2'], 1), /docs\/reviews\/second\.md was not read/);

  astack(['task', 'reads', '2']);
  assert.match(astack(['task', 'red', '2']), /red recorded \(exit 1\)/);
  write('docs/designs/first.md', `${design('APPROVED')}\nchanged\n`);
  assert.match(astack(['task', 'red', '2']), /red recorded \(exit 1\)/);
  assert.match(astack(['task', 'red', '1'], 1), /docs\/designs\/first\.md changed after it was read/);
});

test('a task with Docs none can start without reading source docs', t => {
  const { astack, write } = project(t);
  write('gate.js', GATE);
  write('.astack/blueprint.md', blueprint('None', task(1, '`impl.txt` `gate.js`', 'feature', 'node gate.js', 'none')));

  assert.doesNotMatch(astack(['handoff', 'verify']), /Read:/);
  assert.match(astack(['task', 'red', '1']), /red recorded \(exit 1\)/);
});

test('handoff verify: ticking a task box is not an edit to the blueprint, but changing a task is; a missing doc says how to fix it', t => {
  const { astack, write, text } = project(t);
  write('gate.js', GATE);
  write('docs/reviews/auto.md', report('NO UNRESOLVED DECISIONS'));
  astack(['handoff', 'start', '--mode', 'fast']);
  astack(['handoff', 'done', 'autoplan', '--artifact', 'docs/reviews/auto.md']);
  astack(['handoff', 'skip', 'grill-me', '--reason', 'none']);
  astack(['handoff', 'skip', 'find-docs', '--reason', 'none']);
  write('.astack/blueprint.md', blueprint('- Review: `docs/reviews/auto.md`', [
    task(1, '`impl.txt` `gate.js`', 'feature', 'node gate.js'),
    task(2, '`impl.txt`', 'fix', 'node gate.js')
  ].join('\n')));
  astack(['handoff', 'done', 'writing-plans']);
  astack(['handoff', 'finish']);

  astack(['task', 'reads']);
  astack(['task', 'red', '1']);
  write('impl.txt', 'built\n');
  astack(['task', 'done', '1']);
  const verified = astack(['handoff', 'verify']);
  assert.doesNotMatch(verified, /Changed since ideation/);
  assert.match(verified, /Read: docs\/reviews\/auto\.md/);

  write('.astack/blueprint.md', text('.astack/blueprint.md').replace('do 2', 'do something else'));
  assert.match(astack(['handoff', 'verify']), /Changed since ideation: \.astack\/blueprint\.md \(writing-plans\)/);

  // build still gets the receipt's doc after the blueprint stops listing it
  write('.astack/blueprint.md', text('.astack/blueprint.md').replace('docs/reviews/auto.md', 'Receipt Details'));
  const failed = astack(['handoff', 'verify'], 1);
  assert.match(failed, /Missing: source doc Receipt Details does not exist.*save it under docs\//);
  assert.match(failed, /Read: Receipt Details for Task 2/);
});

test('task numbers restart in every blueprint, so rows from an earlier ideation run cannot satisfy or poison the new one', t => {
  const { astack, write } = project(t);
  write('gate.js', GATE);
  write('docs/designs/x.md', design('APPROVED'));
  astack(['log', 'build', 'Task 1 red', 'old run', 'node gate.js', 'exit 1']);
  astack(['log', 'build', 'Task 1 done: old slice', 'old run', 'node gate.js', 'exit 0']);
  astack(['log', 'ideation', 'ideation run started in normal mode', 'new run', '.astack/ideation/run.md', 'open']);
  write('.astack/blueprint.md', blueprint('- Design doc: `docs/designs/x.md`', task(1, '`impl.txt` `gate.js`', 'feature', 'node gate.js')));

  assert.match(astack(['task', 'done', '1'], 1), /no failing run is recorded/);
  astack(['task', 'reads']);
  astack(['task', 'red', '1']);
  write('impl.txt', 'built\n');
  astack(['task', 'done', '1']);
  assert.match(astack(['task', 'verify']), /Task verify passed/);
});

test('TDD is a hard rule: a task cannot be checked without a recorded failing run, and a passing Verify is not a red', t => {
  const { dir, astack, write, text } = project(t);
  write('gate.js', GATE);
  write('pass.js', 'process.exit(0);\n');
  write('.astack/blueprint.md', blueprint('- Design doc: `docs/designs/x.md`', [
    task(1, '`impl.txt` `gate.js`', 'feature', 'node gate.js'),
    task(2, '`impl.txt` `pass.js`', 'feature', 'node pass.js')
  ].join('\n')));
  write('docs/designs/x.md', design('APPROVED'));
  astack(['task', 'reads']);

  const refused = astack(['task', 'done', '1'], 1);
  assert.match(refused, /no failing run is recorded/);
  assert.match(refused, /Verify must fail now and pass after/);
  assert.match(text('.astack/blueprint.md'), /- \[ \] \*\*Task 1:\*\*/);

  assert.match(astack(['task', 'red', '2'], 1), /already passes, so it does not prove the change/);
  assert.match(astack(['task', 'done', '2'], 1), /no failing run is recorded/);

  assert.match(astack(['task', 'red', '1']), /red recorded \(exit 1\)/);
  assert.match(astack(['task', 'done', '1'], 1), /stays open: Verify exited 1/);
  write('impl.txt', 'built\n');
  assert.match(astack(['task', 'done', '1']), /Task 1 checked: Verify exited 0/);
  assert.match(astack(['task', 'verify']), /Task verify passed/);

  const rows = text('.astack/decisions.tsv');
  assert.ok(rows.indexOf('Task 1 red') < rows.indexOf('Task 1 done'), 'red must be logged before done');
  assert.match(rows, /Task 1 refused\t.*\tno red/);

  // A hand-checked box with no failing run, or a red logged after the green, fails the final check.
  write('.astack/blueprint.md', text('.astack/blueprint.md').replace('- [ ] **Task 2:**', '- [x] **Task 2:**'));
  fs.appendFileSync(path.join(dir, '.astack/decisions.tsv'), `2026-01-01T00:00:00Z\tbuild\tTask 2 done: do 2\twhy\tnode pass.js\texit 0\n`);
  assert.match(astack(['task', 'verify'], 1), /Task 2 is checked but has no failing run before its green run. TDD is a hard rule/);
});

test('a red from a timeout-like or missing-command exit does not count, and changing Verify invalidates an earlier red', t => {
  const { astack, write, text } = project(t);
  write('gate.js', GATE);
  write('missing.js', 'process.exit(127);\n');
  write('.astack/blueprint.md', blueprint('- Design doc: `docs/designs/x.md`', task(1, '`impl.txt`', 'fix', 'node missing.js')));
  write('docs/designs/x.md', design('APPROVED'));
  astack(['task', 'reads']);

  assert.match(astack(['task', 'red', '1'], 1), /exit 127 is not a real failure/);
  assert.match(astack(['task', 'done', '1'], 1), /no failing run is recorded/);

  write('.astack/blueprint.md', text('.astack/blueprint.md').replace('node missing.js', 'node gate.js'));
  assert.match(astack(['task', 'red', '1']), /red recorded \(exit 1\)/);
  write('.astack/blueprint.md', text('.astack/blueprint.md').replace('node gate.js', 'node gate.js && echo changed'));
  assert.match(astack(['task', 'done', '1'], 1), /no failing run is recorded for this Verify command/);
});

test('a refactor cannot go red, so it needs a passing pin first, and --pin is refused on other task types', t => {
  const { astack, write, text } = project(t);
  write('pass.js', 'process.exit(0);\n');
  write('fail.js', 'process.exit(1);\n');
  write('.astack/blueprint.md', blueprint('- Design doc: `docs/designs/x.md`', [
    task(1, '`pass.js`', 'refactor', 'node pass.js'),
    task(2, '`fail.js`', 'refactor', 'node fail.js'),
    task(3, '`pass.js`', 'feature', 'node pass.js')
  ].join('\n')));
  write('docs/designs/x.md', design('APPROVED'));
  astack(['task', 'reads']);

  assert.match(astack(['task', 'red', '1'], 1), /is a refactor\. Use: astack task red 1 --pin/);
  assert.match(astack(['task', 'red', '3', '--pin'], 1), /--pin is only for refactor tasks/);
  assert.match(astack(['task', 'done', '1'], 1), /no passing pin is recorded/);
  assert.match(astack(['task', 'red', '2', '--pin'], 1), /the pin failed \(exit 1\)/);
  assert.match(astack(['task', 'red', '1', '--pin']), /pin recorded \(exit 0\)/);
  assert.match(astack(['task', 'done', '1']), /Task 1 checked/);
  assert.match(text('.astack/decisions.tsv'), /Task 1 pin\t.*\tnode pass\.js\texit 0/);
});

test('task gate blocks unsafe Verify commands, and verify catches stray files and a hand-checked box', t => {
  const { dir, astack, write, text } = project(t);
  write('gate.js', GATE);
  write('.astack/blueprint.md', blueprint('- Design doc: `docs/designs/x.md`', [
    task(1, '`impl.txt` `gate.js`', 'feature', 'node gate.js'),
    task(2, '`impl.txt`', 'fix', 'DROP TABLE users')
  ].join('\n')));
  write('docs/designs/x.md', design('APPROVED'));
  astack(['task', 'reads']);

  assert.match(astack(['task', 'red', '2'], 1), /Guard blocked/);
  astack(['task', 'red', '1']);
  write('impl.txt', 'built\n');
  astack(['task', 'done', '1']);

  write('stray.txt', 'x');
  assert.match(astack(['task', 'verify'], 1), /outside every task's Files: stray\.txt/);
  fs.rmSync(path.join(dir, 'stray.txt'));
  assert.match(astack(['task', 'verify']), /Task verify passed/);

  write('.astack/blueprint.md', text('.astack/blueprint.md').replace('- [ ] **Task 2:**', '- [x] **Task 2:**'));
  assert.match(astack(['task', 'verify'], 1), /Task 2 is checked but has no green run/);
});
