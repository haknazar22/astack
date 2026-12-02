'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync, spawnSync } = require('node:child_process');

const root = path.join(__dirname, '..');
const git = (args, encoding = 'utf8') => execFileSync('git', args, { cwd: root, encoding, maxBuffer: 1 << 28 });
const ledger = JSON.parse(fs.readFileSync(path.join(root, '.astack', 'audit', 'ledger.json'), 'utf8'));

function headBlobs() {
  return git(['ls-tree', '-r', 'HEAD']).split('\n').filter(Boolean).map(line => {
    const [meta, file] = line.split('\t');
    const [, type, blob] = meta.split(' ');
    return { type, blob, path: file };
  }).filter(entry => entry.type === 'blob');
}

function contentAt(file) {
  return git(['show', `HEAD:${file}`], 'buffer');
}

function lineCount(buffer) {
  if (!buffer.length) return 0;
  const newlines = buffer.filter(byte => byte === 10).length;
  return buffer[buffer.length - 1] === 10 ? newlines : newlines + 1;
}

test('ledger pins the HEAD commit and every local ref', () => {
  assert.equal(ledger.head, git(['rev-parse', 'HEAD']).trim());
  const refs = git(['for-each-ref', '--format=%(refname) %(objectname)', 'refs/heads', 'refs/tags'])
    .split('\n').filter(Boolean).map(line => {
      const [name, sha] = line.split(' ');
      return { name, sha };
    });
  assert.deepEqual(ledger.refs, refs);
});

test('every HEAD blob is either counted with its live line count or excluded with a reason', () => {
  const counted = new Map(ledger.files.map(entry => [entry.path, entry]));
  const excluded = new Map(ledger.excluded.map(entry => [entry.path, entry]));
  for (const blob of headBlobs()) {
    assert.ok(counted.has(blob.path) !== excluded.has(blob.path), `${blob.path} must be counted or excluded, not both or neither`);
    const bytes = contentAt(blob.path);
    if (counted.has(blob.path)) {
      const entry = counted.get(blob.path);
      assert.equal(entry.blob, blob.blob, `${blob.path} blob changed`);
      assert.equal(entry.lines, lineCount(bytes), `${blob.path} line count`);
      assert.equal(bytes.includes(0), false, `${blob.path} is binary and must be excluded`);
    } else {
      const reason = excluded.get(blob.path).reason;
      assert.ok(['binary', 'generated'].includes(reason), `${blob.path} has an unknown exclusion reason`);
      if (reason === 'binary') assert.equal(bytes.includes(0), true, `${blob.path} is not binary`);
      if (reason === 'generated') assert.equal(blob.path, 'package-lock.json');
    }
  }
  assert.equal(counted.size + excluded.size, headBlobs().length, 'ledger lists a path that is not in HEAD');
});

test('total line count is the sum of the counted files', () => {
  assert.equal(ledger.totalLines, ledger.files.reduce((sum, entry) => sum + entry.lines, 0));
});

test('every unique commit reachable from the frozen refs has a disposition with evidence', () => {
  assert.ok(Array.isArray(ledger.commits), 'ledger.json has no commits list');
  const reachable = [...new Set(git(['rev-list', ...ledger.refs.map(ref => ref.sha)]).split('\n').filter(Boolean))].sort();
  const recorded = ledger.commits.map(entry => entry.sha).sort();
  assert.deepEqual(recorded, reachable);
  for (const entry of ledger.commits) {
    assert.ok(['fix', 'not-fix'].includes(entry.disposition), `${entry.sha} has disposition ${entry.disposition}`);
    assert.ok(entry.evidence && entry.evidence.trim(), `${entry.sha} has no evidence`);
  }
});

test('invariant ledger covers every in-scope module and leaves no row unproven', () => {
  assert.ok(Array.isArray(ledger.invariants), 'ledger.json has no invariants list');
  const modules = new Set(ledger.invariants.map(row => row.module));
  for (const scoped of ['bin/flow.js', 'bin/testgate.js', 'bin/shipgate.js', 'registry.json']) {
  assert.ok(modules.has(scoped), `no invariant rows for ${scoped}`);
  }
  for (const row of ledger.invariants) {
  assert.ok(['exhaustive', 'proof', 'counterexample'].includes(row.disposition), `${row.id} is ${row.disposition}`);
  assert.ok(row.domain && row.source && row.test, `${row.id} lacks source, domain, or test`);
  }
});

test('exhaustive: a task is done exactly when its box is [x], for every box and Type value', () => {
  const { parseBlueprint } = require('../bin/flow');
  for (const box of [' ', 'x']) {
  for (const type of ['feature', 'fix', 'refactor', 'perf', 'ui', 'bogus', '']) {
    const [task] = parseBlueprint(`- [${box}] **Task 1:** do it | **Files:** \`a.js\` | **Type:** ${type} | **Verify:** \`node -v\``);
    assert.equal(task.done, box === 'x', `box [${box}] type "${type}"`);
  }
  }
});

test('exhaustive: the blueprint proof accepts exactly the tasks with Files, Verify, and a valid Type', () => {
  const { proofs, TYPES } = require('../bin/flow');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'astack-ledger-'));
  try {
  fs.mkdirSync(path.join(dir, 'docs'));
  fs.writeFileSync(path.join(dir, 'docs', 'a.md'), '# a\n');
  for (const hasFiles of [false, true]) {
    for (const hasVerify of [false, true]) {
      for (const type of [...TYPES, 'bogus', '']) {
        const task = `- [ ] **Task 1:** do it${hasFiles ? ' | **Files:** `a.js`' : ''} | **Type:** ${type}${hasVerify ? ' | **Verify:** `node -v`' : ''}`;
        const text = `# B\n\n## Source docs\n\n- \`docs/a.md\`\n\n## Tasks\n\n${task}\n`;
        const accepted = hasFiles && hasVerify && TYPES.includes(type);
        const label = `files=${hasFiles} verify=${hasVerify} type="${type}"`;
        if (accepted) assert.equal(proofs.blueprint(text, null, { projectDir: dir, run: null }).status, 'DONE', label);
        else assert.throws(() => proofs.blueprint(text, null, { projectDir: dir, run: null }), undefined, label);
      }
    }
  }
  } finally {
  fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('exhaustive: Test Status is PASS exactly when every check is pass or reported (INV-04)', () => {
  const cli = path.resolve(__dirname, '..', 'bin', 'cli.js');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'astack-inv04-'));
  const stateFile = path.join(dir, '.astack', 'STATE.md');
  const statusOf = id => {
    const row = fs.readFileSync(path.join(dir, '.astack', 'test', 'checks.tsv'), 'utf8').split('\n')
      .map(line => line.split('\t')).find(cells => cells[0] === id);
    return row && row[4];
  };
  try {
    const run = args => spawnSync(process.execPath, [cli, ...args], { cwd: dir, encoding: 'utf8' });
    fs.mkdirSync(path.join(dir, 'docs', 'designs'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'docs', 'designs', 'x.md'), '# Design: x\n\n## Success Criteria\n- works\n');
    fs.writeFileSync(path.join(dir, 'ok.js'), 'process.exit(0);\n');
    fs.writeFileSync(path.join(dir, 'bad.js'), 'process.exit(1);\n');
    fs.writeFileSync(path.join(dir, 'ev.txt'), 'evidence\n');
    const scriptStatuses = ['pending', 'pass', 'fail', 'unproven'];
    const criterionStatuses = ['pending', 'pass', 'fail', 'reported', 'unproven'];
    for (const script of scriptStatuses) {
      for (const criterion of criterionStatuses) {
        fs.rmSync(path.join(dir, '.astack'), { recursive: true, force: true });
        fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ scripts: { test: script === 'fail' ? 'node bad.js' : 'node ok.js' } }));
        assert.equal(run(['state']).status, 0);
        fs.writeFileSync(path.join(dir, '.astack', 'blueprint.md'), '# Blueprint: x\n\n## Source docs\n\n- `docs/designs/x.md`\n\n## Tasks\n\n');
        assert.equal(run(['test', 'start']).status, 0);
        if (script === 'pass' || script === 'fail') run(['test', 'run', 'script:test']);
        if (script === 'unproven') run(['test', 'unproven', 'script:test', '--reason', 'tool missing']);
        if (criterion === 'pass') run(['test', 'run', 'S1', '--', 'node', 'ok.js']);
        if (criterion === 'fail') run(['test', 'run', 'S1', '--', 'node', 'bad.js']);
        if (criterion === 'reported') run(['test', 'note', 'S1', 'ev.txt', '--result', 'pass']);
        if (criterion === 'unproven') run(['test', 'unproven', 'S1', '--reason', 'no evidence']);
        run(['test', 'scan']);
        run(['test', 'finish']);

        const label = `script=${script} criterion=${criterion}`;
        assert.equal(statusOf('script:test'), script, label);
        assert.equal(statusOf('S1'), criterion, label);
        const satisfied = ['pass', 'reported'];
        const expected = satisfied.includes(script) && satisfied.includes(criterion);
        assert.equal(/^Test Status: PASS$/m.test(fs.readFileSync(stateFile, 'utf8')), expected, label);
      }
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('counterexample: lintProse leaves the plural "landscapes" and the adverb "crucially" unflagged, though the AI-vocabulary rule names their stems', () => {
  const { lintProse } = require('../bin/shipgate');
  assert.deepEqual(lintProse(['This is crucial.']).length, 1);
  assert.deepEqual(lintProse(['The landscapes changed.']), []);
  assert.deepEqual(lintProse(['Crucially, this works.']), []);
});
