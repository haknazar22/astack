'use strict';

// Checks for the /test gate in bin/testgate.js: required checks, who may write the verdict, stale passes, and the test-file audit.
// Run alone with: node --test tests/testgate.test.js

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { test } = require('node:test');

const cli = path.resolve(__dirname, '..', 'bin', 'cli.js');

function project(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'astack-testgate-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const sh = (program, args) => spawnSync(program, args, { cwd: dir, encoding: 'utf8' });
  const astack = (args, expected = 0) => {
    const result = sh(process.execPath, [cli, ...args]);
    assert.equal(result.status, expected, `astack ${args.join(' ')}\n${result.stdout}\n${result.stderr}`);
    return result.stdout + result.stderr;
  };
  const write = (file, text) => {
    fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    fs.writeFileSync(path.join(dir, file), text);
  };
  const text = file => fs.readFileSync(path.join(dir, file), 'utf8');
  const commit = () => {
    sh('git', ['add', '-A']);
    const result = sh('git', ['-c', 'user.name=T', '-c', 'user.email=t@example.invalid', '-c', 'commit.gpgsign=false', 'commit', '-m', 'x']);
    assert.equal(result.status, 0, result.stderr);
  };
  assert.equal(sh('git', ['init', '.']).status, 0);
  astack(['state']);
  return { dir, astack, write, text, commit };
}

const DOC = '# Design: x\n\nStatus: APPROVED\n\n## Problem Statement\np\n\n## Success Criteria\n- users can log in\n- errors are shown\n\n## Next Steps\nn\n';
const SPEC = 'const a = 1;\nexpect(a).toBe(1);\nexpect(a).toBeTruthy();\nexpect(a).not.toBeNull();\n';
const task = (n, files, verify, mark = ' ') => `- [${mark}] **Task ${n}:** do ${n} | **Files:** ${files} | **Type:** feature | **Verify:** \`${verify}\``;
const blueprint = tasks => `# Blueprint: x\n\n## Source docs\n\n- Design doc: \`docs/designs/x.md\`\n\n## Tasks\n\n${tasks}\n`;

// A built and committed project: Task 1 went through red and done, so `test start` accepts the build.
function built(t) {
  const p = project(t);
  p.write('package.json', JSON.stringify({ scripts: { test: 'node t.js' } }));
  p.write('t.js', 'process.exit(0);\n');
  p.write('gate.js', "process.exit(require('fs').existsSync('impl.txt') ? 0 : 1);\n");
  p.write('check.js', 'process.exit(0);\n');
  p.write('fail.js', 'process.exit(1);\n');
  p.write('tests/a.test.js', SPEC);
  p.write('tests/b.test.js', SPEC);
  p.write('docs/designs/x.md', DOC);
  p.commit();
  p.write('.astack/blueprint.md', blueprint(task(1, '`impl.txt`', 'node gate.js')));
  p.astack(['task', 'reads']);
  p.astack(['task', 'red', '1']);
  p.write('impl.txt', 'built\n');
  p.astack(['task', 'done', '1']);
  return p;
}

test('start builds the required checks from project scripts, blueprint tasks, design success criteria, and the test-file audit', t => {
  const { astack, text } = built(t);
  const out = astack(['test', 'start']);
  for (const id of ['script:test', 'verify:1', 'S1', 'S2', 'scan:tests']) assert.match(out, new RegExp(`^${id} `, 'm'));
  assert.doesNotMatch(out, /ui:browser/);
  assert.match(text('.astack/test/checks.tsv'), /^id\tkind\tlabel\tcommand\tstatus\tdetail\tts\n/);
  assert.match(text('.astack/test/checks.tsv'), /script:test\tscript\tproject test suite\tnpm test\tpending/);
  assert.match(astack(['test', 'start']), /Resuming the open test run/);
});

test('start refuses an unproven build and finish refuses to write PASS before every check has a passing result', t => {
  const { astack, write, text } = built(t);
  write('.astack/blueprint.md', `${text('.astack/blueprint.md')}${task(2, '`impl.txt`', 'node check.js', 'x')}\n`);
  assert.match(astack(['test', 'start'], 1), /Task 2 is checked but has no green run/);
  assert.match(astack(['test', 'route', 'build', '--reason', 'unproven task'], 1), /no open task/);

  write('.astack/blueprint.md', blueprint(task(1, '`impl.txt`', 'node gate.js', 'x')));
  astack(['test', 'start']);
  const before = text('.astack/STATE.md');
  const out = astack(['test', 'finish']);
  assert.match(out, /Test Status: FAIL\. These checks have no passing result: script:test \(pending\)/);
  assert.match(text('.astack/STATE.md'), /Test Status: FAIL/);
  assert.match(text('.astack/STATE.md'), /Next Command: \/test/);
  assert.match(text('.astack/STATE.md'), /Open Blockers: unproven or not run: script:test/);
  assert.notEqual(text('.astack/STATE.md'), before);
});

test('PASS needs every check: astack runs fixed commands, the model may report evidence files, and a later change makes the PASS stale', t => {
  const { astack, write, text } = built(t);
  astack(['test', 'start']);

  assert.match(astack(['test', 'run', 'script:test', '--', 'node', 'check.js'], 1), /command of script:test is fixed: npm test/);
  assert.match(astack(['test', 'run', 'S1'], 1), /needs a command/);
  assert.match(astack(['test', 'run', 'scan:tests'], 1), /Use: astack test scan/);
  assert.match(astack(['test', 'run', 'nope'], 1), /Unknown check: nope/);
  assert.match(astack(['test', 'note', 'script:test', 'check.js', '--result', 'pass'], 1), /is run by astack/);

  assert.match(astack(['test', 'run', 'script:test']), /script:test: pass \(exit 0\)/);
  astack(['test', 'run', 'verify:1']);
  astack(['test', 'run', 'S1', '--', 'node', 'check.js']);
  assert.match(astack(['test', 'note', 'S2', 'missing.md', '--result', 'pass'], 1), /Evidence file not found/);
  write('qa.md', '# qa report\n');
  assert.match(astack(['test', 'note', 'S2', 'qa.md', '--result', 'pass']), /did not run it/);
  astack(['test', 'scan']);

  assert.match(astack(['test', 'verify'], 1), /no passing test run/);
  const done = astack(['test', 'finish']);
  assert.match(done, /Test Status: PASS\. 5 checks/);
  assert.match(done, /Reported by the model, not run by astack: S2/);
  const state = text('.astack/STATE.md');
  assert.match(state, /Test Status: PASS/);
  assert.match(state, /Last Step: test complete/);
  assert.match(state, /Next Command: \/ship/);

  assert.match(astack(['test', 'verify']), /Test verify passed: 5 checks, 1 reported by the model and not run by astack \(S2\)/);
  write('impl.txt', 'changed after the test run\n');
  assert.match(astack(['test', 'verify'], 1), /code changed after \/test passed/);
  write('impl.txt', 'built\n');
  assert.match(astack(['test', 'verify']), /Test verify passed/);

  const log = text('.astack/decisions.tsv');
  assert.match(log, /test\tS1 pass\t.*\tnode check\.js\texit 0/);
  assert.match(log, /test\ttest run passed/);
});

test('a failed check routes to /build only after a fix task exists, and a failing note counts as a failure', t => {
  const { astack, write, text } = built(t);
  astack(['test', 'start']);
  assert.match(astack(['test', 'run', 'S1', '--', 'node', 'fail.js'], 1), /S1: fail \(exit 1\)/);
  write('qa.md', 'x');
  assert.match(astack(['test', 'note', 'S2', 'qa.md', '--result', 'fail'], 1), /S2: fail/);

  assert.match(astack(['test', 'finish'], 1), /no open task/);
  write('.astack/blueprint.md', `${text('.astack/blueprint.md')}${task(2, '`impl.txt`', 'node fail.js')}\n`);
  const out = astack(['test', 'finish']);
  assert.match(out, /Test Status: FAIL\. Failed: S1, S2\. The next command is \/build/);
  assert.match(text('.astack/STATE.md'), /Next Command: \/build/);
  assert.match(astack(['test', 'verify'], 1), /no passing test run/);
});

test('an unproven check blocks PASS, keeps earlier results on resume, and clears the blocker once proven', t => {
  const { astack, write, text } = built(t);
  astack(['test', 'start']);
  for (const id of ['script:test', 'verify:1']) astack(['test', 'run', id]);
  astack(['test', 'run', 'S1', '--', 'node', 'check.js']);
  astack(['test', 'scan']);
  assert.match(astack(['test', 'unproven', 'S2'], 1), /Usage/);
  astack(['test', 'unproven', 'S2', '--reason', 'agent-browser is not installed']);

  assert.match(astack(['test', 'finish']), /S2 \(unproven\)/);
  assert.match(text('.astack/STATE.md'), /Next Command: \/test/);
  assert.match(text('.astack/STATE.md'), /Open Blockers: unproven or not run: S2 \(unproven\)/);

  assert.match(astack(['test', 'start']), /Resuming the open test run[\s\S]*script:test \[script\] pass/);
  write('qa.md', 'x');
  astack(['test', 'note', 'S2', 'qa.md', '--result', 'pass']);
  assert.match(astack(['test', 'finish']), /Test Status: PASS/);
  assert.match(text('.astack/STATE.md'), /Open Blockers: None/);
});

test('the test-file audit fails on deleted tests, skipped tests, sleeps, and weakened assertions, and accepts a real change only with a reason', t => {
  const { dir, astack, write, text } = built(t);
  astack(['test', 'start']);
  assert.match(astack(['test', 'scan']), /scan:tests: clean/);

  fs.rmSync(path.join(dir, 'tests/b.test.js'));
  write('tests/a.test.js', "const a = 1;\nit." + "skip('x', () => { expect(a).toBe(1); });\nawait sl" + "eep(500);\n");
  const out = astack(['test', 'scan'], 1);
  assert.match(out, /deleted test file tests\/b\.test\.js/);
  assert.match(out, /tests\/a\.test\.js adds a skipped or focused test/);
  assert.match(out, /tests\/a\.test\.js adds a sleep or fixed wait/);
  assert.match(out, /removes more assertions than it adds \(removed 3, added 1\)/);

  assert.match(astack(['test', 'scan', '--accept', ' '], 1), /scan:tests: fail/);
  assert.match(astack(['test', 'scan', '--accept', 'the module was removed on purpose']), /accepted with a reason/);
  assert.match(text('.astack/test/checks.tsv'), /scan:tests\tscan\t.*\tpass\taccepted: the module was removed on purpose \|.*deleted test file/);

  // A new spec file with a focused test is caught even though git diff does not list untracked files.
  write('tests/c.test.js', "describe." + "only('x', () => {});\n");
  assert.match(astack(['test', 'scan'], 1), /tests\/c\.test\.js adds a skipped or focused test/);
});

test('a malformed package.json refuses to start a test run, so finish cannot write PASS', t => {
  const { astack, write, commit } = built(t);
  write('package.json', '{ "scripts": { "test": ');
  commit();
  assert.match(astack(['test', 'start'], 1), /package\.json is not valid JSON/);
  assert.match(astack(['test', 'finish'], 1), /No open test run/);
});

test('the audit and the fingerprint ignore .astack, and an accepted exception reaches test verify for the user to approve', t => {
  const { astack, write, text } = built(t);
  astack(['test', 'start']);
  write('tests/a.test.js', 'const a = 1;\nexpect(a).toBe(1);\n');
  astack(['test', 'scan', '--accept', 'two redundant assertions removed']);
  astack(['test', 'run', 'script:test']);
  astack(['test', 'run', 'verify:1']);
  astack(['test', 'run', 'S1', '--', 'node', 'check.js']);
  astack(['test', 'run', 'S2', '--', 'node', 'check.js']);
  astack(['test', 'finish']);
  write('.astack/anything.md', 'scratch notes do not change the fingerprint');
  const out = astack(['test', 'verify']);
  assert.match(out, /Accepted exception for the user to approve: scan:tests: accepted: two redundant assertions removed/);
  assert.match(text('.astack/test/run.md'), /Fingerprint: [0-9a-f]{64}/);
});

test('add creates a required check, a replan routes to /ideation, and UI changes require browser and qa evidence', t => {
  const { dir, astack, write, text } = built(t);
  write('ui/app.css', 'body { color: red; }\n');
  assert.match(astack(['test', 'start'], 1), /outside every task's Files: ui\/app\.css/);
  write('.astack/blueprint.md', blueprint(task(1, '`impl.txt` `ui/app.css`', 'node gate.js', 'x')));
  const out = astack(['test', 'start']);
  assert.match(out, /^ui:browser \[criterion\] pending/m);
  assert.match(out, /^ui:qa \[criterion\] pending/m);

  assert.match(astack(['test', 'add', 'bad id', 'x'], 1), /Usage/);
  astack(['test', 'add', 'failure:timeout', 'a request that times out shows the retry banner']);
  assert.match(astack(['test', 'add', 'failure:timeout', 'again'], 1), /already exists/);
  assert.match(astack(['test', 'status']), /^failure:timeout \[criterion\] pending/m);
  assert.match(text('.astack/test/checks.tsv'), /failure:timeout\tcriterion\ta request that times out/);

  assert.match(astack(['test', 'finish', '--replan', ' '], 1), /needs a reason/);
  astack(['test', 'finish', '--replan', 'the design assumed a login page that does not exist']);
  assert.match(text('.astack/STATE.md'), /Next Command: \/ideation/);
  assert.match(text('.astack/STATE.md'), /Open Blockers: the design assumed a login page/);
  assert.equal(fs.existsSync(path.join(dir, '.astack', 'blueprint.old.md')), true);
  assert.equal(fs.existsSync(path.join(dir, '.astack', 'blueprint.md')), false);
});

test('a finished run is archived by the next start, and a project with no blueprint still gets the script checks and the audit', t => {
  const { dir, astack, write, text, commit } = project(t);
  write('package.json', JSON.stringify({ scripts: { test: 'node t.js', lint: 'node t.js' } }));
  write('t.js', 'process.exit(0);\n');
  commit();
  const out = astack(['test', 'start']);
  assert.match(out, /No blueprint/);
  for (const id of ['script:test', 'script:lint', 'scan:tests']) assert.match(out, new RegExp(`^${id} `, 'm'));
  assert.doesNotMatch(out, /verify:/);

  astack(['test', 'run', 'script:test']);
  astack(['test', 'run', 'script:lint']);
  astack(['test', 'scan']);
  assert.match(astack(['test', 'finish']), /Test Status: PASS\. 3 checks/);
  astack(['test', 'start']);
  assert.equal(fs.existsSync(path.join(dir, '.astack', 'test.old', 'run.md')), true);
  assert.match(text('.astack/test/run.md'), /Status: OPEN/);
});
