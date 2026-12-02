'use strict';

// Checks for the /ship gate in bin/shipgate.js: preflight, docs, deferred items, audit, PR text, approval bound to the exact change,
// commit and push, and the concerns that need a user decision. Each test uses a real local Git repository and a bare remote.
// Run alone with: node --test tests/ship.test.js

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { test } = require('node:test');
const { lintProse } = require('../bin/shipgate.js');

const cli = path.resolve(__dirname, '..', 'bin', 'cli.js');
const DOC = '# Design: x\n\nStatus: APPROVED\n\n## Problem Statement\np\n\n## Success Criteria\n- users can log in\n\n## Next Steps\nn\n';
const CHANGELOG = '# Changelog\n\n## 1.0.0\n- first\n\n## 0.9.0\n- older\n';
const PR = 'feat(login): add the login check\n\n## Why\nUsers could not sign in.\n\n## What changed\nAdded impl.txt and a README note.\n\n## Verification\nnode gate.js exits 0.\n';
const TASK = '- [ ] **Task 1:** do 1 | **Files:** `impl.txt` | **Type:** feature | **Verify:** `node gate.js`';
const BLUEPRINT = `# Blueprint: x\n\n## Source docs\n\n- Design doc: \`docs/designs/x.md\`\n\n## Tasks\n\n${TASK}\n`;

// A repository that has been built and tested: the task went red then green and every /test check passed, so /ship may start.
function shippable(t, { branch = 'feat/x', remote = true } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'astack-ship-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const dir = path.join(root, 'work');
  const bare = path.join(root, 'remote.git');
  const gstack = path.join(root, 'gstack');
  fs.mkdirSync(dir);
  fs.mkdirSync(path.join(gstack, 'bin'), { recursive: true });
  fs.writeFileSync(path.join(gstack, 'bin', 'gstack-skill-start'), 'x');
  const sh = (program, args, cwd = dir) => spawnSync(program, args, { cwd, encoding: 'utf8' });
  const astack = (args, expected = 0, env = {}) => {
    const result = spawnSync(process.execPath, [cli, ...args], { cwd: dir, encoding: 'utf8', env: { ...process.env, GSTACK_ROOT: gstack, ...env } });
    assert.equal(result.status, expected, `astack ${args.join(' ')}\n${result.stdout}\n${result.stderr}`);
    return result.stdout + result.stderr;
  };
  const write = (file, text) => {
    fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    fs.writeFileSync(path.join(dir, file), text);
  };
  const text = file => fs.readFileSync(path.join(dir, file), 'utf8');

  assert.equal(sh('git', ['init', '.']).status, 0);
  sh('git', ['symbolic-ref', 'HEAD', 'refs/heads/main']);
  for (const [key, value] of [['user.name', 'T'], ['user.email', 't@example.invalid'], ['commit.gpgsign', 'false']]) sh('git', ['config', key, value]);
  astack(['state']);
  write('gate.js', "process.exit(require('fs').existsSync('impl.txt') ? 0 : 1);\n");
  write('check.js', 'process.exit(0);\n');
  write('README.md', '# x\n');
  write('VERSION', '1.0.0\n');
  write('CHANGELOG.md', CHANGELOG);
  write('docs/designs/x.md', DOC);
  sh('git', ['add', '-A']);
  assert.equal(sh('git', ['commit', '-m', 'init']).status, 0);
  if (remote) {
    sh('git', ['init', '--bare', bare], root);
    sh('git', ['remote', 'add', 'origin', bare]);
  }
  if (branch !== 'main') sh('git', ['checkout', '-b', branch]);

  write('.astack/blueprint.md', BLUEPRINT);
  astack(['task', 'reads']);
  astack(['task', 'red', '1']);
  write('impl.txt', 'built\n');
  astack(['task', 'done', '1']);
  astack(['test', 'start']);
  astack(['test', 'run', 'verify:1']);
  astack(['test', 'run', 'S1', '--', 'node', 'check.js']);
  astack(['test', 'scan']);
  astack(['test', 'finish']);
  const toAudit = () => {
    astack(['ship', 'start']);
    astack(['ship', 'docs', '--none', 'no doc is stale']);
    astack(['ship', 'todos', '--none', 'the reviews deferred nothing']);
    astack(['ship', 'audit']);
  };
  return { dir, root, bare, astack, write, text, sh, toAudit };
}

test('ship runs end to end: preflight, docs, deferred items, audit, PR text, approval, commit, push, and finish', t => {
  const { dir, bare, astack, write, text, sh } = shippable(t);
  assert.match(astack(['ship', 'status']), /There is no ship run/);
  assert.match(astack(['ship', 'docs', '--none', 'x'], 1), /There is no ship run/);
  assert.match(astack(['ship', 'start']), /Preflight passed on feat\/x/);
  assert.match(astack(['ship', 'audit'], 1), /Run the todos step first/);

  assert.match(astack(['ship', 'docs'], 1), /Usage: astack ship docs/);
  write('README.md', '# x\n\nWe leverage a login check.\n');
  assert.match(astack(['ship', 'docs', '--files', 'README.md'], 1), /prose: README\.md: use the plain word "use"/);
  write('README.md', '# x\n\nThe login check runs before the app starts.\n');
  assert.match(astack(['ship', 'docs', '--files', 'README.md', '--none', 'x'], 1), /--files or --none, not both/);
  assert.match(astack(['ship', 'docs', '--files', 'missing.md'], 1), /missing\.md is not changed/);
  write('VERSION', '2.0.0\n');
  write('docs/new-page.md', '# a page nobody asked for\n');
  const refused = astack(['ship', 'docs', '--files', 'README.md'], 1);
  assert.match(refused, /VERSION changed\. \/ship never bumps it/);
  assert.match(refused, /Doc pages were created: docs\/new-page\.md/);
  write('VERSION', '1.0.0\n');
  fs.rmSync(path.join(dir, 'docs/new-page.md'));
  write('CHANGELOG.md', '# Changelog\n\n## 1.0.0\n- first\n');
  assert.match(astack(['ship', 'docs', '--files', 'README.md,CHANGELOG.md'], 1), /CHANGELOG\.md lost an entry/);
  write('CHANGELOG.md', CHANGELOG);
  assert.match(astack(['ship', 'docs', '--files', 'README.md']), /docs: 1 file\(s\) checked/);

  assert.match(astack(['ship', 'todos'], 1), /No deferred-item decisions are recorded/);
  assert.match(astack(['ship', 'todos', '--none', 'the reviews deferred nothing']), /todos: 0 added, 0 skipped/);
  assert.match(astack(['ship', 'audit']), /audit: 2 changed file\(s\) are clean/);

  assert.match(astack(['ship', 'pr'], 1), /PR text not found/);
  write('.astack/ship/pr.md', PR);
  assert.match(astack(['ship', 'pr']), /pr: "feat\(login\): add the login check" has 8 body lines/);

  const approval = astack(['ship', 'approve']);
  assert.match(approval, /^Branch: feat\/x$/m);
  assert.match(approval, /^Docs edited: README\.md$/m);
  assert.match(approval, /^Files in this commit \(2\): README\.md, impl\.txt$/m);
  assert.match(approval, /^PR title: feat\(login\): add the login check$/m);
  assert.match(approval, /^D1 — Ship this change\?$/m);
  assert.match(approval, /^A\) Ship it: commit, push, and open the PR \(recommended\)$/m);
  assert.match(astack(['ship', 'deliver'], 1), /Concern D1 is open: Ship this change\?/);

  astack(['decide', 'D1', '--choice', 'a', '--reply', 'yes, ship it']);
  const delivered = astack(['ship', 'deliver']);
  assert.match(delivered, /Committed [0-9a-f]{7} on feat\/x\./);
  assert.match(delivered, /Pushed origin\/feat\/x\./);
  const head = sh('git', ['rev-parse', 'HEAD']).stdout.trim();
  assert.equal(sh('git', ['--git-dir', bare, 'rev-parse', 'refs/heads/feat/x'], dir).stdout.trim(), head, 'the remote has the commit');
  const message = sh('git', ['log', '-1', '--format=%B']).stdout;
  assert.match(message, /^feat\(login\): add the login check/);
  assert.match(message, /Users could not sign in\./);

  assert.match(astack(['ship', 'finish'], 1), /Usage: astack ship finish/);
  assert.match(astack(['ship', 'finish', '--pr', 'not a url'], 1), /must end in \/pull\/N/);
  assert.match(astack(['ship', 'finish', '--no-pr', 'later'], 1), /branch was pushed/);
  const done = astack(['ship', 'finish', '--pr', 'https://github.com/o/r/pull/7']);
  assert.match(done, /Shipped [0-9a-f]{7} on feat\/x\./);
  assert.match(done, /PR: https:\/\/github\.com\/o\/r\/pull\/7/);

  const state = text('.astack/STATE.md');
  assert.match(state, /Test Status: PENDING/);
  assert.match(state, /Last Step: ship complete/);
  assert.match(state, /Next Command: \/plan/);
  for (const name of ['blueprint.done.md', 'decisions.done.tsv', 'concerns.done.tsv', 'test.done']) assert.equal(fs.existsSync(path.join(dir, '.astack', name)), true, name);
  assert.equal(fs.existsSync(path.join(dir, '.astack', 'blueprint.md')), false);
  assert.match(text('.astack/decisions.done.tsv'), /ship\tshipped\thttps:\/\/github\.com\/o\/r\/pull\/7/);
  assert.match(text('.astack/decisions.done.tsv'), /D1 Ship this change\?: A\) Ship it.*user replied: yes, ship it/);
  assert.match(astack(['ship', 'status']), /Run: DONE on feat\/x/);
});

test('an approval covers only the exact change the user saw: a later edit to the code or the PR text voids it', t => {
  const { astack, write, toAudit } = shippable(t);
  toAudit();
  write('.astack/ship/pr.md', PR);
  astack(['ship', 'pr']);
  astack(['ship', 'approve']);
  astack(['decide', 'D1', '--choice', 'a', '--reply', 'yes']);

  write('README.md', '# x\n\nAn edit after the approval.\n');
  assert.match(astack(['ship', 'deliver'], 1), /The code changed after the audit/);
  astack(['ship', 'audit']);
  write('.astack/ship/pr.md', PR.replace('Users could not sign in.', 'Users could not sign in at all.'));
  assert.match(astack(['ship', 'approve'], 1), /The PR text changed after ship pr/);
  astack(['ship', 'pr']);
  assert.match(astack(['ship', 'approve']), /^D2 — Ship this change\?$/m);
  assert.match(astack(['ship', 'deliver'], 1), /Concern D2 is open/);
  astack(['decide', 'D2', '--choice', 'b', '--reply', 'change the README first']);
  assert.match(astack(['ship', 'deliver'], 1), /not approved/);
  assert.match(astack(['ship', 'approve'], 1), /You asked for changes to this version/);
});

test('preflight stops with the right next command for open tasks, a missing PASS, or code that changed after /test', t => {
  const { astack, write, text } = shippable(t);
  write('.astack/blueprint.md', text('.astack/blueprint.md').replace('- [x]', '- [ ]'));
  assert.match(astack(['ship', 'start'], 1), /Open tasks: Task 1[\s\S]*Stop and reply \/\/Next: \/build/);
  write('.astack/blueprint.md', text('.astack/blueprint.md').replace('- [ ]', '- [x]'));

  write('impl.txt', 'changed after the test run\n');
  assert.match(astack(['ship', 'start'], 1), /code changed after the checks passed[\s\S]*Stop and reply \/\/Next: \/build/);
  write('impl.txt', 'built\n');

  write('.astack/STATE.md', text('.astack/STATE.md').replace('Test Status: PASS', 'Test Status: PENDING'));
  assert.match(astack(['ship', 'start'], 1), /Test Status is not PASS[\s\S]*Stop and reply \/\/Next: \/build/);
});

test('shipping from main is a concern: stop is remembered, --reask asks again, and only option B or a new branch lets it continue', t => {
  const { astack, sh } = shippable(t, { branch: 'main' });
  const brief = astack(['ship', 'start'], 1);
  assert.match(brief, /Concern D1 opened\. Send it to the user and stop\./);
  assert.match(brief, /^D1 — Ship from main\?$/m);
  assert.match(brief, /^A\) Create a feature branch and ship from it \(recommended\)$/m);
  assert.match(brief, /^B\) Ship to main directly$/m);
  assert.match(brief, /^C\) Stop\. Do not ship$/m);
  assert.match(astack(['ship', 'start'], 1), /Concern D1 is open/);

  astack(['decide', 'D1', '--choice', 'c', '--reply', 'not now']);
  assert.match(astack(['ship', 'start'], 1), /You chose to stop \(D1\)\. Nothing was shipped\.[\s\S]*ship start --reask/);
  assert.match(astack(['ship', 'start', '--reask'], 1), /^D2 — Ship from main\?$/m);
  astack(['decide', 'D2', '--choice', 'a', '--reply', 'make a branch']);
  assert.match(astack(['ship', 'start'], 1), /Create the feature branch now: git switch -c/);
  sh('git', ['checkout', '-b', 'feat/y']);
  assert.match(astack(['ship', 'start']), /Preflight passed on feat\/y/);
});

test('choosing B on main lets the preflight continue on main', t => {
  const { astack, sh } = shippable(t, { branch: 'main' });
  astack(['ship', 'start'], 1);
  astack(['decide', 'D1', '--choice', 'b', '--reply', 'ship to main, I accept that']);
  assert.match(astack(['ship', 'start']), /Preflight passed on main/);
  assert.equal(sh('git', ['branch', '--show-current']).stdout.trim(), 'main');
});

test('a repository with no origin remote is a concern, and commit only skips the push and the PR', t => {
  const { astack, write, sh } = shippable(t, { remote: false });
  const brief = astack(['ship', 'start'], 1);
  assert.match(brief, /^D1 — No origin remote$/m);
  assert.match(brief, /^A\) Commit only\. Skip the push and the pull request \(recommended\)$/m);
  astack(['decide', 'D1', '--choice', 'b', '--reply', 'I will add one']);
  assert.match(astack(['ship', 'start'], 1), /git remote add origin <url>/);
  astack(['ship', 'start', '--reask'], 1);
  astack(['decide', 'D2', '--choice', 'a', '--reply', 'commit only']);
  assert.match(astack(['ship', 'start']), /Mode: commit only\. There is no push and no pull request\./);

  astack(['ship', 'docs', '--none', 'no doc is stale']);
  astack(['ship', 'todos', '--none', 'none']);
  astack(['ship', 'audit']);
  write('.astack/ship/pr.md', PR);
  astack(['ship', 'pr']);
  assert.match(astack(['ship', 'approve']), /^Branch: feat\/x \(commit only, no push and no pull request\)$/m);
  astack(['decide', 'D3', '--choice', 'a', '--reply', 'yes']);
  const delivered = astack(['ship', 'deliver']);
  assert.match(delivered, /Committed [0-9a-f]{7} on feat\/x\./);
  assert.match(delivered, /Not pushed \(commit only\)\./);
  assert.equal(sh('git', ['log', '-1', '--format=%s']).stdout.trim(), 'feat(login): add the login check');
  assert.match(astack(['ship', 'finish', '--no-pr', 'there is no remote']), /No PR: there is no remote/);
});

test('a missing gstack runtime is a concern, and skipping the doc audit allows only an explained no-change', t => {
  const { root, astack } = shippable(t);
  const empty = path.join(root, 'empty-home');
  fs.mkdirSync(empty);
  const env = { GSTACK_ROOT: '', HOME: empty, USERPROFILE: empty };
  const brief = astack(['ship', 'start'], 1, env);
  assert.match(brief, /^D1 — The gstack runtime is missing$/m);
  assert.match(brief, /^A\) Continue with astack's own checks and a plain git commit and push \(recommended\)$/m);
  assert.match(brief, /^C\) Continue and skip the doc audit$/m);
  astack(['decide', 'D1', '--choice', 'c', '--reply', 'skip the audit'], 0, env);
  assert.match(astack(['ship', 'start'], 0, env), /Runtime: skip-docs\. Do not read gstack skills in this run\./);
  assert.match(astack(['ship', 'status'], 0, env), /runtime skip-docs/);
  assert.match(astack(['ship', 'docs', '--files', 'README.md'], 1, env), /skip the doc audit/);
  assert.match(astack(['ship', 'docs', '--none', 'the audit was skipped by the user'], 0, env), /docs: no changes/);
});

test('the audit asks before shipping a possible secret or a leftover TODO, and follows the answer', t => {
  const { dir, astack, write } = shippable(t);
  astack(['ship', 'start']);
  astack(['ship', 'docs', '--none', 'no doc is stale']);
  astack(['ship', 'todos', '--none', 'none']);

  write('src/config.js', 'const token = "abcdef1234567890xyz";\n');
  const secret = astack(['ship', 'audit'], 1);
  assert.match(secret, /^D1 — Possible secret in src\/config\.js$/m);
  assert.match(secret, /^A\) Remove it from the change \(recommended\)$/m);
  assert.match(astack(['ship', 'audit'], 1), /Concern D1 is open/);
  astack(['decide', 'D1', '--choice', 'a', '--reply', 'remove it']);
  assert.match(astack(['ship', 'audit'], 1), /Remove src\/config\.js from the change/);
  fs.rmSync(path.join(dir, 'src/config.js'));

  write('src/a.js', '// TODO: handle the empty list\nmodule.exports = 1;\n');
  const marker = astack(['ship', 'audit'], 1);
  assert.match(marker, /^D2 — 1 TODO or FIXME line\(s\) added$/m);
  assert.match(marker, /^A\) Fix them now\. This sends you back to \/build \(recommended\)$/m);
  astack(['decide', 'D2', '--choice', 'a', '--reply', 'fix them']);
  assert.match(astack(['ship', 'audit'], 1), /Fix the markers through \/build[\s\S]*\/\/Next: \/build/);

  write('src/a.js', '// FIXME: handle the empty list\nmodule.exports = 1;\n');
  assert.match(astack(['ship', 'audit'], 1), /^D3 — 1 TODO or FIXME line\(s\) added$/m);
  astack(['decide', 'D3', '--choice', 'c', '--reply', 'ship it with the marker']);
  assert.match(astack(['ship', 'audit']), /audit: 2 changed file\(s\) are clean/);
});

test('deferred items are decided one at a time, A adds a full TODOS.md entry, and C sends the work back to /build', t => {
  const { astack, write } = shippable(t);
  astack(['ship', 'start']);
  astack(['ship', 'docs', '--none', 'no doc is stale']);
  const todo = (n, title) => ['ask', '--skill', 'ship', '--key', `ship:todo:${n}`, '--title', title, '--why', 'The review left this out of scope.',
    '--stakes', 'It is forgotten if it is not written down.', '--a', 'Add it to TODOS.md', '--b', 'Skip it', '--c', 'Build it now in this change', '--rec', 'a', '--because', 'it stays visible'];

  astack(todo(1, 'Add a retry to the client'));
  assert.match(astack(['ship', 'todos'], 1), /Concern D1 is open/);
  astack(['decide', 'D1', '--choice', 'a', '--reply', 'add it']);
  assert.match(astack(['ship', 'todos'], 1), /TODOS\.md is not changed/);
  write('TODOS.md', '# TODOs\n- retry\n');
  assert.match(astack(['ship', 'todos'], 1), /need these fields: What, Why, Pros, Cons, Context, Depends on/);
  write('TODOS.md', '## Retry\nWhat: retry the client call.\nWhy: calls fail on a bad network.\nPros: fewer errors.\nCons: slower failures.\nContext: seen in the logs.\nDepends on: none.\n');
  assert.match(astack(['ship', 'todos', '--none', 'x'], 1), /Deferred-item decisions exist/);
  assert.match(astack(['ship', 'todos']), /todos: 1 added, 0 skipped/);

  astack(todo(2, 'Cache the lookup'));
  astack(['decide', 'D2', '--choice', 'c', '--reply', 'build it now']);
  assert.match(astack(['ship', 'todos'], 1), /Build now: Cache the lookup[\s\S]*stop and reply \/\/Next: \/build/);
});

test('PR text must follow worker.md: a type(scope) title, at most 40 body lines, the fixed headings in order, opening with Why, and no AI prose', t => {
  const { astack, write, toAudit } = shippable(t);
  toAudit();
  const pr = text => write('.astack/ship/pr.md', text);
  pr('Add the login check\n\n## Why\nx\n');
  assert.match(astack(['ship', 'pr'], 1), /title must look like "type\(scope\): subject"/);
  pr(`feat(a): b\n\n## Why\n${'line\n'.repeat(45)}`);
  assert.match(astack(['ship', 'pr'], 1), /The limit is 40/);
  pr('feat(a): b\n\n## Why\nx\n\n## Notes\ny\n');
  assert.match(astack(['ship', 'pr'], 1), /Unknown heading\(s\): Notes/);
  pr('feat(a): b\n\n## Verification\nx\n\n## Why\ny\n');
  const order = astack(['ship', 'pr'], 1);
  assert.match(order, /Headings must follow this order/);
  assert.match(order, /must open with "## Why"/);
  pr('feat(a): b\n\n## Why\nThis change showcases a vibrant login.\n');
  const prose = astack(['ship', 'pr'], 1);
  assert.match(prose, /prose: AI vocabulary: This change showcases/);
  pr('feat(a): b\n\n## Why\nThe login check is done — it works.\n');
  assert.match(astack(['ship', 'pr'], 1), /prose: em or en dash/);
  pr('feat(a): b\n\n## Why\nThis change showcases a vibrant login.\n');
  assert.match(astack(['ship', 'pr', '--accept', 'the words are a product name'], 0), /pr: "feat\(a\): b"/);
  assert.match(astack(['ship', 'approve']), /Docs edited: none \(no doc is stale\)/);
});

test('the prose lint flags unslop patterns outside code, and leaves code blocks and plain wording alone', () => {
  assert.deepEqual(lintProse(['The login check runs first.', 'Use a table.']), []);
  const hits = lintProse([
    'It is not just fast, but also safe.', 'We utilize a cache.', 'In order to start, run it.', 'I hope this helps!', 'A pivotal change — done.',
    '```', 'We leverage code fences — fine here', '```', '    indented code with a dash — is skipped'
  ]);
  assert.equal(hits.length, 5);
  assert.match(hits[0], /"not just X, but Y"/);
  assert.match(hits[1], /plain word "use"/);
  assert.match(hits[2], /filler/);
  assert.match(hits[3], /chatbot phrase/);
  assert.match(hits[4], /em or en dash|AI vocabulary/);
});
