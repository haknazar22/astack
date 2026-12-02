'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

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
