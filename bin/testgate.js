'use strict';

// The verification gate that /build ends with (and the /test alias runs). The CLI runs the checks, records every result, and writes the verdict, so the model cannot declare PASS.
// A check is satisfied only when astack ran it and it exited 0, or when the model reports evidence in a file that exists.
// A reported result is listed as reported, never as run. Fingerprints stop a PASS from outliving a code change.

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawnSync } = require('child_process');
const flow = require('./flow');

const { parseKV, setKV, logRow, now, posix, sha256, oneLine } = flow;
const exists = file => fs.existsSync(file);
const read = file => fs.readFileSync(file, 'utf8');
const COLS = ['id', 'kind', 'label', 'command', 'status', 'detail', 'ts'];
const SATISFIED = ['pass', 'reported'];
const ID = /^[A-Za-z0-9][A-Za-z0-9:_.-]*$/;
const UI_FILE = /\.(html?|css|scss|sass|less|jsx|tsx|vue|svelte)$/i;
const TEST_FILE = /(^|\/)(tests?|__tests__|specs?|e2e)\/|\.(test|spec)\.[a-z0-9]+$|(^|\/)test_[^/]+\.py$|_test\.(go|py)$/i;
const SKIPPED = /\b(?:it|test|describe)\.(?:skip|only|todo)\s*\(|\b(?:xit|xdescribe|xtest|fit|fdescribe)\s*\(|@pytest\.mark\.skip|\bt\.Skip(?:Now)?\s*\(|#\[ignore\]/;
const SLEEPS = /\b(?:sleep|waitForTimeout)\s*\(/;
const ASSERTS = /\b(?:expect|assert\w*|should)\b/;

const testDir = dir => path.join(dir, '.astack', 'test');
const runFile = dir => path.join(testDir(dir), 'run.md');
const checksFile = dir => path.join(testDir(dir), 'checks.tsv');
const stateFile = dir => path.join(dir, '.astack', 'STATE.md');
const blueprintFile = dir => path.join(dir, '.astack', 'blueprint.md');
const clean = text => String(text).replace(/[\t\r\n]+/g, ' ').trim();

function parseFlags(args, valued) {
  const flags = {};
  for (let i = 0; i < args.length; i += 1) {
    if (!args[i].startsWith('--')) throw new Error(`Unexpected argument: ${args[i]}`);
    const name = args[i].slice(2);
    if (!valued.includes(name)) throw new Error(`Unknown option: ${args[i]}`);
    if (args[i + 1] === undefined) throw new Error(`--${name} needs a value`);
    flags[name] = args[i += 1];
  }
  return flags;
}

// ---- git ----

function git(dir, args) {
  const result = spawnSync('git', args, { cwd: dir, encoding: 'utf8', windowsHide: true });
  return result.error || result.status !== 0 ? null : result.stdout;
}

function porcelain(dir) {
  const out = git(dir, ['status', '--porcelain=v1', '-z', '--untracked-files=all']);
  if (out === null) return null;
  const parts = out.split('\0').filter(Boolean);
  const entries = [];
  for (let i = 0; i < parts.length; i += 1) {
    const xy = parts[i].slice(0, 2);
    entries.push({ xy, file: posix(parts[i].slice(3)) });
    // A rename or copy is followed by its original path, which is not a separate change.
    if (/[RC]/.test(xy)) i += 1;
  }
  return entries.filter(entry => !entry.file.startsWith('.astack/'));
}

// Hashes HEAD plus every changed file's content, so a PASS is tied to the exact code that was tested.
function fingerprint(dir) {
  const entries = porcelain(dir);
  if (entries === null) return 'no-git';
  const head = (git(dir, ['rev-parse', 'HEAD']) || 'none').trim();
  const parts = entries.map(({ xy, file }) => {
    const full = path.join(dir, file);
    return `${xy} ${file} ${exists(full) && fs.statSync(full).isFile() ? sha256(full) : 'gone'}`;
  }).sort();
  return crypto.createHash('sha256').update([head, ...parts].join('\n')).digest('hex');
}

function auditTests(dir) {
  const entries = porcelain(dir);
  if (entries === null) return { skipped: true, problems: [] };
  const problems = [];
  for (const { xy, file } of entries) {
    if (!TEST_FILE.test(file)) continue;
    if (xy.includes('D')) {
      problems.push(`deleted test file ${file}`);
      continue;
    }
    let added;
    let removed = [];
    if (xy === '??') {
      added = read(path.join(dir, file)).split(/\r?\n/);
    } else {
      const lines = (git(dir, ['diff', 'HEAD', '--unified=0', '--no-color', '--', file]) || '').split(/\r?\n/);
      added = lines.filter(line => line.startsWith('+') && !line.startsWith('+++')).map(line => line.slice(1));
      removed = lines.filter(line => line.startsWith('-') && !line.startsWith('---')).map(line => line.slice(1));
    }
    if (added.some(line => SKIPPED.test(line))) problems.push(`${file} adds a skipped or focused test`);
    if (added.some(line => SLEEPS.test(line))) problems.push(`${file} adds a sleep or fixed wait`);
    const gained = added.filter(line => ASSERTS.test(line)).length;
    const lost = removed.filter(line => ASSERTS.test(line)).length;
    if (lost > gained) problems.push(`${file} removes more assertions than it adds (removed ${lost}, added ${gained})`);
  }
  return { skipped: false, problems };
}

// ---- storage ----

function loadRun(dir) {
  return exists(runFile(dir)) ? parseKV(read(runFile(dir))) : null;
}

function loadChecks(dir) {
  if (!exists(checksFile(dir))) return null;
  return read(checksFile(dir)).split(/\r?\n/).slice(1).filter(Boolean).map(line => {
    const cells = line.split('\t');
    return Object.fromEntries(COLS.map((name, index) => [name, cells[index] || '']));
  });
}

function saveChecks(dir, rows) {
  fs.mkdirSync(testDir(dir), { recursive: true });
  const body = rows.map(row => COLS.map(name => clean(row[name] || '')).join('\t'));
  fs.writeFileSync(checksFile(dir), `${[COLS.join('\t'), ...body].join('\n')}\n`);
}

function openRun(dir) {
  const run = loadRun(dir);
  if (!run || run.Status !== 'OPEN') throw new Error('No open test run. Run: astack test start');
  return { run, rows: loadChecks(dir) || [] };
}

function record(dir, rows, row, status, detail) {
  row.status = status;
  row.detail = clean(detail);
  row.ts = now();
  saveChecks(dir, rows);
  logRow(dir, 'test', `${row.id} ${status}`, row.label, row.command || '', row.detail);
}

// ---- what must be checked ----

function detectScripts(dir) {
  const found = [];
  const manifest = path.join(dir, 'package.json');
  if (exists(manifest)) {
    let scripts = {};
    try {
      scripts = JSON.parse(read(manifest)).scripts || {};
    } catch (error) {
      throw new Error(`package.json is not valid JSON (${error.message}). Fix it, then run: astack test start`);
    }
    const real = name => typeof scripts[name] === 'string' && !/no test specified/.test(scripts[name]);
    if (real('test')) found.push({ id: 'script:test', label: 'project test suite', command: 'npm test' });
    for (const [id, label, names] of [['lint', 'linter', ['lint']], ['typecheck', 'type checker', ['typecheck', 'type-check', 'tsc']], ['build', 'build', ['build']]]) {
      const name = names.find(real);
      if (name) found.push({ id: `script:${id}`, label, command: `npm run ${name}` });
    }
  }
  if (exists(path.join(dir, 'go.mod'))) found.push({ id: 'script:test', label: 'project test suite', command: 'go test ./...' });
  if (exists(path.join(dir, 'Cargo.toml'))) found.push({ id: 'script:test', label: 'project test suite', command: 'cargo test' });
  const python = exists(path.join(dir, 'pyproject.toml')) || exists(path.join(dir, 'requirements.txt'));
  const pyTests = exists(path.join(dir, 'tests')) || fs.readdirSync(dir).some(name => /^test_.*\.py$/.test(name));
  if (python && pyTests) found.push({ id: 'script:test', label: 'project test suite', command: 'python -m pytest' });
  return found.filter((item, index) => found.findIndex(other => other.id === item.id) === index);
}

function successCriteria(dir, blueprintText) {
  for (const doc of flow.sourceDocs(blueprintText) || []) {
    const full = flow.resolveDoc(dir, doc);
    if (!exists(full) || !fs.statSync(full).isFile()) continue;
    const lines = read(full).split(/\r?\n/);
    const start = lines.findIndex(line => /^##\s+Success Criteria\b/i.test(line));
    if (start === -1) continue;
    let end = lines.findIndex((line, index) => index > start && /^#{1,2}\s/.test(line));
    if (end === -1) end = lines.length;
    const items = lines.slice(start + 1, end)
      .map(line => /^\s*(?:[-*]|\d+[.)])\s+(.*\S)\s*$/.exec(line)).filter(Boolean).map(match => clean(match[1]));
    if (items.length) return items;
  }
  return [];
}

function describe(dir) {
  const rows = loadChecks(dir) || [];
  const lines = rows.map(row => `${row.id} [${row.kind}] ${row.status}${row.detail ? ` (${row.detail})` : ''} | ${row.label}`);
  const todo = rows.filter(row => !SATISFIED.includes(row.status) && row.status !== 'fail');
  for (const row of todo) {
    const how = { script: `astack test run ${row.id}`, verify: `astack test run ${row.id}`, scan: 'astack test scan' }[row.kind]
      || `astack test run ${row.id} -- <command>, or: astack test note ${row.id} <file> --result pass|fail, or: astack test unproven ${row.id} --reason <why>`;
    lines.push(`Next: ${row.id} -> ${how}`);
  }
  lines.push(todo.length ? `${todo.length} check(s) have no result yet.` : 'Every check has a result. Run: astack test finish');
  return lines;
}

// ---- commands ----

function start(dir) {
  if (!exists(stateFile(dir))) throw new Error('.astack/STATE.md is missing. Run /plan first');
  const existing = loadRun(dir);
  if (existing && existing.Status === 'OPEN') return { ok: true, lines: ['Resuming the open test run.', ...describe(dir)] };

  const lines = [];
  const hasBlueprint = exists(blueprintFile(dir));
  let tasks = [];
  let blueprintText = '';
  if (hasBlueprint) {
    const gate = flow.taskCommand(['verify'], { projectDir: dir });
    if (!gate.ok) {
      return { ok: false, lines: [...gate.lines, 'The build is not proven. Add one fix task per problem to the blueprint, then run: astack test route build --reason "<why>"'] };
    }
    blueprintText = read(blueprintFile(dir));
    tasks = flow.parseBlueprint(blueprintText);
  } else {
    lines.push('No blueprint. Only the project checks, the test-file audit, and checks you add will count.');
  }

  const scripts = detectScripts(dir);
  if (existing) {
    fs.rmSync(`${testDir(dir)}.old`, { recursive: true, force: true });
    fs.renameSync(testDir(dir), `${testDir(dir)}.old`);
  }

  const rows = [];
  const add = (id, kind, label, command = '') => rows.push({ id, kind, label: clean(label), command: clean(command), status: 'pending', detail: '', ts: '' });
  scripts.forEach(item => add(item.id, 'script', item.label, item.command));
  if (!scripts.length) lines.push('No project test script was found. Add the real checks with: astack test add <id> "<what it proves>"');
  tasks.filter(task => task.verify).forEach(task => add(`verify:${task.n}`, 'verify', `Task ${task.n}: ${task.action}`, task.verify));
  successCriteria(dir, blueprintText).forEach((text, index) => add(`S${index + 1}`, 'criterion', `design success criterion: ${text}`));
  add('scan:tests', 'scan', 'test files were not deleted, skipped, or weakened');
  const ui = (porcelain(dir) || []).filter(entry => UI_FILE.test(entry.file)).map(entry => entry.file);
  if (ui.length) {
    add('ui:browser', 'criterion', `drive the changed UI in a real browser with agent-browser: ${ui.slice(0, 3).join(', ')}`);
    add('ui:qa', 'criterion', 'run gstack qa-only on the changed UI and keep its report');
  }

  saveChecks(dir, rows);
  setKV(runFile(dir), { Status: 'OPEN', Started: now() });
  logRow(dir, 'test', 'test run started', `${rows.length} required checks`, '.astack/test/checks.tsv', 'open');
  return { ok: true, lines: [...lines, ...describe(dir)] };
}

function runCheck(dir, args) {
  const separator = args.indexOf('--');
  const id = args[0];
  if (!id || id === '--') throw new Error('Usage: astack test run <id> [-- <command>]');
  const given = separator === -1 ? '' : args.slice(separator + 1).join(' ').trim();
  const { rows } = openRun(dir);
  const row = rows.find(item => item.id === id);
  if (!row) throw new Error(`Unknown check: ${id}. Checks: ${rows.map(item => item.id).join(', ')}`);
  if (row.kind === 'scan') throw new Error('Use: astack test scan');
  if (row.kind !== 'criterion' && given) throw new Error(`The command of ${id} is fixed: ${row.command}`);
  const command = row.kind === 'criterion' ? given : row.command;
  if (!command) throw new Error(`${id} needs a command: astack test run ${id} -- <command>. Or use test note or test unproven`);
  const { code, tail } = flow.runCommand(dir, command, id);
  row.command = clean(command);
  record(dir, rows, row, code === 0 ? 'pass' : 'fail', `exit ${code}`);
  return { ok: code === 0, lines: [...tail, `${id}: ${row.status} (exit ${code}).`] };
}

function note(dir, args) {
  const [id, file, ...rest] = args;
  if (!id || !file) throw new Error('Usage: astack test note <id> <file> --result pass|fail [--detail <text>]');
  const flags = parseFlags(rest, ['result', 'detail']);
  if (!['pass', 'fail'].includes(flags.result)) throw new Error('--result must be pass or fail');
  const { rows } = openRun(dir);
  const row = rows.find(item => item.id === id);
  if (!row) throw new Error(`Unknown check: ${id}`);
  if (row.kind !== 'criterion') throw new Error(`${id} is run by astack. Use: astack test run ${id}`);
  const full = path.resolve(dir, file);
  if (!exists(full) || !fs.statSync(full).isFile()) throw new Error(`Evidence file not found: ${file}`);
  const relative = path.relative(dir, full);
  const shown = relative && !relative.startsWith('..') && !path.isAbsolute(relative) ? posix(relative) : full;
  const detail = `${flags.result} reported by the model; ${shown} sha256 ${sha256(full).slice(0, 12)}${flags.detail ? `; ${oneLine(flags.detail)}` : ''}`;
  record(dir, rows, row, flags.result === 'pass' ? 'reported' : 'fail', detail);
  return { ok: flags.result === 'pass', lines: [`${id}: ${row.status}. The file exists, but astack did not run it. The model reported the result.`] };
}

function unproven(dir, args) {
  const id = args[0];
  const flags = parseFlags(args.slice(1), ['reason']);
  if (!id || !flags.reason || !flags.reason.trim()) throw new Error('Usage: astack test unproven <id> --reason <why>');
  const { rows } = openRun(dir);
  const row = rows.find(item => item.id === id);
  if (!row) throw new Error(`Unknown check: ${id}`);
  record(dir, rows, row, 'unproven', oneLine(flags.reason));
  return { ok: true, lines: [`${id}: unproven. A test run cannot pass while a check is unproven.`] };
}

function addCheck(dir, args) {
  const [id, ...label] = args;
  if (!id || !label.length || !ID.test(id)) throw new Error('Usage: astack test add <id> <what it proves>. The id may use letters, digits, : _ . -');
  const { rows } = openRun(dir);
  if (rows.some(item => item.id === id)) throw new Error(`Check ${id} already exists`);
  rows.push({ id, kind: 'criterion', label: clean(label.join(' ')), command: '', status: 'pending', detail: '', ts: '' });
  saveChecks(dir, rows);
  logRow(dir, 'test', `${id} added`, clean(label.join(' ')), '.astack/test/checks.tsv', 'pending');
  return { ok: true, lines: [`Added check ${id}.`] };
}

function scan(dir, args) {
  const flags = parseFlags(args, ['accept']);
  const { rows } = openRun(dir);
  const row = rows.find(item => item.kind === 'scan');
  if (!row) throw new Error('This run has no scan check. Run: astack test start');
  const audit = auditTests(dir);
  if (audit.skipped) {
    record(dir, rows, row, 'pass', 'skipped: not a Git repository');
    return { ok: true, lines: ['scan:tests: skipped, because this is not a Git repository.'] };
  }
  if (!audit.problems.length) {
    record(dir, rows, row, 'pass', 'clean');
    return { ok: true, lines: ['scan:tests: clean.'] };
  }
  if (flags.accept && flags.accept.trim()) {
    record(dir, rows, row, 'pass', `accepted: ${oneLine(flags.accept)} | ${audit.problems.join('; ')}`);
    return { ok: true, lines: [...audit.problems, `scan:tests: accepted with a reason. /ship will show this to the user.`] };
  }
  record(dir, rows, row, 'fail', audit.problems.join('; '));
  return { ok: false, lines: [...audit.problems, 'scan:tests: fail. Restore the tests, or accept a real behavior change with: astack test scan --accept "<reason>"'] };
}

function markRun(dir, status) {
  if (exists(runFile(dir))) setKV(runFile(dir), { Status: status, Finished: now() });
}

function routeBuild(dir, reason) {
  const text = exists(blueprintFile(dir)) ? read(blueprintFile(dir)) : '';
  if (!flow.parseBlueprint(text).some(task => !task.done)) {
    throw new Error('The blueprint has no open task. Add one fix task per failure first. Each Verify must reproduce the failure');
  }
  setKV(stateFile(dir), { 'Test Status': 'FAIL', 'Last Step': 'test failed', 'Next Command': '/build' });
  logRow(dir, 'test', 'routed to /build', clean(reason), '.astack/blueprint.md', 'FAIL');
}

function routePlan(dir, reason) {
  setKV(stateFile(dir), { 'Test Status': 'FAIL', 'Last Step': 'test failed', 'Next Command': '/plan', 'Open Blockers': oneLine(reason) });
  if (exists(blueprintFile(dir))) fs.renameSync(blueprintFile(dir), path.join(dir, '.astack', 'blueprint.old.md'));
  logRow(dir, 'test', 'routed to /plan', clean(reason), '.astack/blueprint.old.md', 'FAIL');
}

function route(dir, args) {
  const [given, ...rest] = args;
  const target = given === 'ideation' ? 'plan' : given;
  const flags = parseFlags(rest, ['reason']);
  if (!['build', 'plan'].includes(target) || !flags.reason || !flags.reason.trim()) {
    throw new Error('Usage: astack test route <build|plan> --reason <why>');
  }
  if (target === 'build') routeBuild(dir, flags.reason);
  else routePlan(dir, flags.reason);
  markRun(dir, 'FAIL');
  return { ok: true, lines: [`Routed to /${target}. STATE.md now has Test Status: FAIL and Next Command: /${target}.`] };
}

function finish(dir, args) {
  const flags = parseFlags(args, ['replan']);
  const { rows } = openRun(dir);
  if (flags.replan !== undefined) {
    if (!flags.replan.trim()) throw new Error('--replan needs a reason');
    routePlan(dir, flags.replan);
    markRun(dir, 'FAIL');
    return { ok: true, lines: ['Test Status: FAIL. The plan is wrong, so the next command is /plan.'] };
  }

  const failed = rows.filter(row => row.status === 'fail');
  const open = rows.filter(row => !SATISFIED.includes(row.status) && row.status !== 'fail');
  if (failed.length) {
    routeBuild(dir, `${failed.length} check(s) failed: ${failed.map(row => row.id).join(', ')}`);
    markRun(dir, 'FAIL');
    return { ok: true, lines: [`Test Status: FAIL. Failed: ${failed.map(row => row.id).join(', ')}. The next command is /build.`] };
  }
  if (open.length) {
    const list = open.map(row => `${row.id} (${row.status})`).join(', ');
    setKV(stateFile(dir), { 'Test Status': 'FAIL', 'Last Step': 'test failed', 'Next Command': '/build', 'Open Blockers': `unproven or not run: ${list}` });
    logRow(dir, 'test', 'test run blocked', list, '.astack/test/checks.tsv', 'UNPROVEN');
    return { ok: true, lines: [`Test Status: FAIL. These checks have no passing result: ${list}.`, 'Fix the cause (for example, install the missing tool), then run /build again to redo the checks. The results so far are kept.'] };
  }

  const state = parseKV(read(stateFile(dir)));
  const values = { 'Test Status': 'PASS', 'Last Step': 'test complete', 'Next Command': '/ship' };
  if ((state['Open Blockers'] || '').startsWith('unproven or not run')) values['Open Blockers'] = 'None';
  setKV(stateFile(dir), values);
  setKV(runFile(dir), { Status: 'PASS', Finished: now(), Fingerprint: fingerprint(dir) });
  const reported = rows.filter(row => row.status === 'reported').map(row => row.id);
  logRow(dir, 'test', 'test run passed', `${rows.length} checks`, '.astack/test/checks.tsv', 'PASS');
  return {
    ok: true,
    lines: [
      `Test Status: PASS. ${rows.length} checks have a passing result. The next command is /ship.`,
      ...(reported.length ? [`Reported by the model, not run by astack: ${reported.join(', ')}`] : [])
    ]
  };
}

function verify(dir) {
  const run = loadRun(dir);
  if (!run || run.Status !== 'PASS') return { ok: false, lines: ['There is no passing test run. Run /build.'] };
  const rows = loadChecks(dir) || [];
  const bad = rows.filter(row => !SATISFIED.includes(row.status));
  if (bad.length) return { ok: false, lines: [`These checks have no passing result: ${bad.map(row => row.id).join(', ')}. Run /build.`] };
  if (exists(stateFile(dir)) && parseKV(read(stateFile(dir)))['Test Status'] !== 'PASS') {
    return { ok: false, lines: ['STATE.md does not say Test Status: PASS. Run /build.'] };
  }
  const lines = [];
  if (run.Fingerprint === 'no-git') lines.push('Staleness was not checked, because this is not a Git repository.');
  else if (fingerprint(dir) !== run.Fingerprint) return { ok: false, lines: ['The code changed after the checks passed. Run /build again.'] };
  const reported = rows.filter(row => row.status === 'reported');
  lines.push(`Test verify passed: ${rows.length} checks${reported.length ? `, ${reported.length} reported by the model and not run by astack (${reported.map(row => row.id).join(', ')})` : ''}.`);
  for (const row of rows.filter(item => item.detail.startsWith('accepted:'))) lines.push(`Accepted exception for the user to approve: ${row.id}: ${row.detail}`);
  return { ok: true, lines };
}

function run(args, { projectDir }) {
  const [sub, ...rest] = args;
  const commands = {
    start: () => start(projectDir),
    run: () => runCheck(projectDir, rest),
    note: () => note(projectDir, rest),
    unproven: () => unproven(projectDir, rest),
    add: () => addCheck(projectDir, rest),
    scan: () => scan(projectDir, rest),
    finish: () => finish(projectDir, rest),
    route: () => route(projectDir, rest),
    verify: () => verify(projectDir),
    status: () => ({ ok: true, lines: describe(projectDir) })
  };
  if (!commands[sub]) throw new Error('Usage: astack test <start|run|note|unproven|add|scan|finish|route|verify|status>');
  return commands[sub]();
}

module.exports = { run, fingerprint, auditTests, detectScripts, successCriteria, porcelain, git };
