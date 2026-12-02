'use strict';

const path = require('node:path');

function slowest(entries, count = 5) {
  return [...entries]
    .sort((a, b) => b.duration - a.duration || a.file.localeCompare(b.file) || a.name.localeCompare(b.name))
    .slice(0, count);
}

// Run with --test-reporter-destination=stderr so the summary does not mix into the TAP on stdout.
module.exports = async function* slowReporter(source) {
  const entries = [];
  for await (const event of source) {
    if (event.type !== 'test:pass' && event.type !== 'test:fail') continue;
    const { name, file, skip, todo } = event.data;
    if (skip || todo) continue;
    const duration = (event.data.details && event.data.details.duration_ms) || event.data.duration_ms || 0;
    entries.push({ file: path.relative(process.cwd(), file || ''), name, duration });
  }
  const top = slowest(entries);
  if (!top.length) return;
  yield 'Slowest tests:\n';
  for (const entry of top) yield `  ${entry.duration.toFixed(1)} ms  ${entry.file} > ${entry.name}\n`;
};

module.exports.slowest = slowest;
