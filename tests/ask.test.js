'use strict';

// Checks for the concern protocol in bin/ask.js: three options, a recommendation, a recorded answer, and gates that stop while a concern is open.
// Run alone with: node --test tests/ask.test.js

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { test } = require('node:test');

const cli = path.resolve(__dirname, '..', 'bin', 'cli.js');

function project(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'astack-ask-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const astack = (args, expected = 0) => {
    const result = spawnSync(process.execPath, [cli, ...args], { cwd: dir, encoding: 'utf8' });
    assert.equal(result.status, expected, `astack ${args.join(' ')}\n${result.stdout}\n${result.stderr}`);
    return result.stdout + result.stderr;
  };
  assert.equal(spawnSync('git', ['init', dir], { encoding: 'utf8' }).status, 0);
  astack(['state']);
  return { dir, astack, text: file => fs.readFileSync(path.join(dir, file), 'utf8') };
}

const flags = (overrides = {}) => {
  const base = {
    skill: 'build', title: 'Two valid designs', why: 'Both fit the blueprint.', stakes: 'The wrong shape is costly to change.',
    a: 'Use a lookup table', b: 'Use a state machine', c: 'Ask me again later', rec: 'b', because: 'the logic has real states'
  };
  return Object.entries({ ...base, ...overrides }).filter(([, value]) => value !== undefined).flatMap(([key, value]) => [`--${key}`, value]);
};

test('ask prints a gstack-style brief with exactly three options, a recommendation, and the command to record the reply', t => {
  const { astack } = project(t);
  const out = astack(['ask', ...flags()]);
  assert.match(out, /^D1 — Two valid designs$/m);
  assert.match(out, /^Both fit the blueprint\.$/m);
  assert.match(out, /^Stakes if we pick wrong: The wrong shape is costly to change\.$/m);
  assert.match(out, /^Recommendation: B because the logic has real states$/m);
  assert.match(out, /^A\) Use a lookup table$/m);
  assert.match(out, /^B\) Use a state machine \(recommended\)$/m);
  assert.match(out, /^C\) Ask me again later$/m);
  assert.match(out, /^Reply with A, B, or C\.$/m);
  assert.match(out, /Send the brief above to the user as it is, then stop/);
  assert.match(out, /decide D1 --choice <a\|b\|c> --reply "<the user's own words>"/);
  assert.ok(out.indexOf('(recommended)') === out.lastIndexOf('(recommended)'), 'exactly one option is recommended');
});

test('ask with no arguments prints the format once, so wrappers only point at it', t => {
  const { astack, dir } = project(t);
  const out = astack(['ask']);
  assert.match(out, /Usage: .*ask --skill <command> --key <topic> --title/);
  assert.match(out, /exactly 3 options and a recommendation, never an open question/);
  assert.match(out, /decide <id> --choice <a\|b\|c> --reply/);
  assert.equal(fs.existsSync(path.join(dir, '.astack', 'concerns.tsv')), false, 'printing the format must not open a concern');
});

test('ask refuses a vague, long, or incomplete concern', t => {
  const { astack } = project(t);
  assert.match(astack(['ask', ...flags({ c: undefined })], 1), /exactly three options\. --c is missing/);
  assert.match(astack(['ask', ...flags({ rec: undefined })], 1), /--rec must be a, b, or c/);
  assert.match(astack(['ask', ...flags({ rec: 'd' })], 1), /--rec must be a, b, or c/);
  assert.match(astack(['ask', ...flags({ stakes: undefined })], 1), /needs --stakes/);
  assert.match(astack(['ask', ...flags({ because: undefined })], 1), /needs --because/);
  assert.match(astack(['ask', ...flags({ why: 'x'.repeat(400) })], 1), /--why is too long \(400 characters, the limit is 320\)/);
  assert.match(astack(['ask', ...flags({ a: 'y'.repeat(200) })], 1), /--a is too long/);
  assert.match(astack(['ask', ...flags({ a: 'Same', b: 'same' })], 1), /three options must be different/);
  assert.match(astack(['ask', ...flags(), '--bogus', 'x'], 1), /Unknown option: --bogus/);
});

test('while a concern is open, gate commands that change state refuse to run, and read-only commands still work', t => {
  const { astack, text } = project(t);
  astack(['ask', ...flags()]);
  assert.match(astack(['handoff', 'start'], 1), /Concern D1 is open: Two valid designs/);
  assert.match(astack(['test', 'start'], 1), /Concern D1 is open/);
  assert.match(astack(['ship', 'start'], 1), /Concern D1 is open/);
  assert.match(astack(['concerns']), /^D1 \[open\] Two valid designs$/m);
  astack(['log', 'build', 'note', 'why', 'evidence', 'ok']);
  assert.match(astack(['handoff', 'verify']), /small-fix route/);

  assert.match(astack(['decide', 'D1', '--choice', 'b'], 1), /Usage/);
  assert.match(astack(['decide', 'D1', '--choice', 'b', '--reply', '  '], 1), /Usage/);
  assert.match(astack(['decide', 'D1', '--choice', 'z', '--reply', 'ok'], 1), /--choice must be a, b, or c/);
  assert.match(astack(['decide', 'D9', '--choice', 'a', '--reply', 'ok'], 1), /Unknown concern: D9/);
  assert.match(astack(['decide', 'D1', '--choice', 'b', '--reply', 'z'.repeat(600)], 1), /--reply is too long/);

  const decided = astack(['decide', 'd1', '--choice', 'B', '--reply', 'go with the state machine']);
  assert.match(decided, /Decided: D1 is B\) Use a state machine\./);
  assert.match(decided, /Continue with option B\./);
  assert.match(astack(['decide', 'D1', '--choice', 'a', '--reply', 'changed my mind'], 1), /already answered: B\) Use a state machine/);
  assert.match(astack(['handoff', 'start']), /Started an ideation run/);
  assert.match(astack(['concerns']), /^D1 \[resolved\] Two valid designs -> B\) Use a state machine$/m);

  const log = text('.astack/decisions.tsv');
  assert.match(log, /build\tD1 asked: Two valid designs\t/);
  assert.match(log, /build\tD1 Two valid designs: B\) Use a state machine\tuser replied: go with the state machine\t\.astack\/concerns\.tsv\tchose B/);
});

test('concerns are numbered in order, one at a time blocks the next, and a key is never asked twice', t => {
  const { astack } = project(t);
  astack(['ask', ...flags(), '--key', 'build:shape']);
  assert.match(astack(['ask', ...flags(), '--key', 'build:shape']), /^D1 — Two valid designs$/m);
  assert.doesNotMatch(astack(['concerns']), /D2/);
  astack(['decide', 'D1', '--choice', 'a', '--reply', 'a']);
  assert.match(astack(['ask', ...flags(), '--key', 'build:shape']), /D1 was already answered: A\) Use a lookup table/);

  assert.match(astack(['ask', ...flags({ title: 'A second concern' })]), /^D2 — A second concern$/m);
  assert.match(astack(['concerns']), /^D2 \[open\] A second concern$/m);
});
