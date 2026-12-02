'use strict';

// Checks for tests/slow-reporter.js: the five slowest tests go to stderr, TAP stays on stdout, and the exit status is unchanged.
// Run alone with: node --test tests/slow-reporter.test.js

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { spawnSync } = require('node:child_process');
const { test } = require('node:test');
const { slowest } = require('./slow-reporter');

const reporter = pathToFileURL(path.join(__dirname, 'slow-reporter.js')).href;

function fixtures(t, files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'astack-slow-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const [name, body] of Object.entries(files)) fs.writeFileSync(path.join(dir, name), body);
  return dir;
}

function runTests(dir, files) {
  const env = { ...process.env };
  delete env.NODE_TEST_CONTEXT;
  return spawnSync(process.execPath, [
    '--test',
    '--test-reporter=tap', '--test-reporter-destination=stdout',
    `--test-reporter=${reporter}`, '--test-reporter-destination=stderr',
    ...files
  ], { cwd: dir, encoding: 'utf8', env });
}

const WAIT = "const wait = ms => new Promise(done => setTimeout(done, ms));\nconst { test } = require('node:test');\n";

test('slowest keeps the five longest tests, breaks ties by file then name, and keeps short lists whole', () => {
  const entries = [
    { file: 'b.test.js', name: 'slow', duration: 50 },
    { file: 'a.test.js', name: 'tie-b', duration: 20 },
    { file: 'a.test.js', name: 'tie-a', duration: 20 },
    { file: 'a.test.js', name: 'fast', duration: 1 },
    { file: 'c.test.js', name: 'mid', duration: 30 },
    { file: 'c.test.js', name: 'next', duration: 10 },
    { file: 'c.test.js', name: 'last', duration: 5 }
  ];
  assert.deepEqual(slowest(entries, 5).map(entry => entry.name), ['slow', 'mid', 'tie-a', 'tie-b', 'next']);
  assert.deepEqual(slowest(entries.slice(0, 2), 5).map(entry => entry.name), ['slow', 'tie-b']);
});

test('a passing run prints TAP on stdout, the five slowest on stderr, and exits 0', t => {
  const dir = fixtures(t, {
    'slow.test.js': `${WAIT}test('quick', () => wait(5));\ntest('first', () => wait(120));\ntest('second', () => wait(100));\ntest('third', () => wait(80));\ntest('fourth', () => wait(60));\ntest('fifth', () => wait(40));\ntest('sixth', () => wait(20));\n`
  });
  const result = runTests(dir, ['slow.test.js']);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /^# pass 7$/m);
  assert.match(result.stdout, /^ok \d+ - first$/m);

  const summary = result.stderr.split('\n').filter(line => /\bslow\.test\.js > /.test(line));
  assert.equal(summary.length, 5, result.stderr);
  assert.match(result.stderr, /first/);
  assert.doesNotMatch(result.stderr, /quick/);
});

test('a failing test keeps its TAP failure and the nonzero exit status, and still prints the summary', t => {
  const dir = fixtures(t, {
    'fail.test.js': `${WAIT}test('passes', () => wait(10));\ntest('breaks', () => { throw new Error('boom'); });\n`
  });
  const result = runTests(dir, ['fail.test.js']);
  assert.equal(result.status, 1);
  assert.match(result.stdout, /^not ok \d+ - breaks$/m);
  assert.match(result.stderr, /fail\.test\.js > passes/);
});
