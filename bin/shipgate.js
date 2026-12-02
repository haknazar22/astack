'use strict';

// The /ship gate. The CLI runs the preflight, checks the docs and the PR text, binds the user's approval to the exact change,
// and only then commits and pushes. Anything that needs a human decision becomes a concern with three options (see ask.js).
// The model still edits the docs, writes the PR text, and opens the PR. The gate proves each step before the next one starts.

const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { spawnSync } = require('child_process');
const flow = require('./flow');
const ask = require('./ask');
const testgate = require('./testgate');
const guard = require('./guard');

const { parseKV, logRow, now, posix, sha256, oneLine } = flow;
const exists = file => fs.existsSync(file);
const read = file => fs.readFileSync(file, 'utf8');
const STEPS = ['preflight', 'docs', 'todos', 'audit', 'pr', 'approve', 'deliver'];
const TITLE = /^(feat|fix|docs|refactor|perf|test|chore|build|ci|style|revert)(\([^)]+\))?!?: \S.*$/;
const HEADINGS = ['Why', 'What changed', 'Scope', 'Tradeoffs', 'Blast Radius', 'Verification'];
const PR_URL = /^https?:\/\/\S+\/(pull|pullrequest|pullrequests|merge_requests)\/\d+/i;
const DOC_FILE = /\.(md|mdx|rst|adoc|txt)$/i;
const MARKER = /\b(TODO|FIXME)\b/;
const TODO_FIELDS = ['What', 'Why', 'Pros', 'Cons', 'Context', 'Depends on'];
// pstack unslop rules that a command can check. The rest of the rules need judgment.
const PROSE = [
  [/[—–]/, 'em or en dash, use a period or a comma'],
  [/\b(additionally|crucial|delve[sd]?|enhanc(?:e|es|ed|ing)|foster(?:s|ed|ing)?|landscape|pivotal|showcas(?:e|es|ed|ing)|testament|underscor(?:e|es|ed|ing)|vibrant)\b/i, 'AI vocabulary'],
  [/\b(utiliz(?:e|es|ed|ing)|leverag(?:e|es|ed|ing))\b/i, 'use the plain word "use"'],
  [/\bnot just\b.*\bbut\b/i, '"not just X, but Y"'],
  [/\b(i hope this helps|let me know if|great question)\b/i, 'chatbot phrase'],
  [/\bin order to\b|\bit is important to note that\b/i, 'filler']
];

const shipDir = dir => path.join(dir, '.astack', 'ship');
const runFile = dir => path.join(shipDir(dir), 'run.md');
const stateFile = dir => path.join(dir, '.astack', 'STATE.md');
const blueprintFile = dir => path.join(dir, '.astack', 'blueprint.md');
const receiptFile = (dir, step) => path.join(shipDir(dir), `${String(STEPS.indexOf(step) + 1).padStart(2, '0')}-${step}.md`);

function parseFlags(args, valued) {
  const flags = {};
  for (let i = 0; i < args.length; i += 1) {
    if (!args[i].startsWith('--')) throw new Error(`Unexpected argument: ${args[i]}`);
    const name = args[i].slice(2);
    if (name === 'reask') {
      flags.reask = true;
      continue;
    }
    if (!valued.includes(name)) throw new Error(`Unknown option: ${args[i]}`);
    if (args[i + 1] === undefined) throw new Error(`--${name} needs a value`);
    flags[name] = args[i += 1];
  }
  return flags;
}

function lintProse(lines) {
  const hits = [];
  let fenced = false;
  for (const line of lines) {
    if (/^\s*```/.test(line)) {
      fenced = !fenced;
      continue;
    }
    if (fenced || /^( {4}|\t)/.test(line)) continue;
    const found = PROSE.find(([pattern]) => pattern.test(line));
    if (found) hits.push(`${found[1]}: ${oneLine(line).slice(0, 80)}`);
  }
  return hits;
}

// ---- state ----

function loadRun(dir) {
  return exists(runFile(dir)) ? parseKV(read(runFile(dir))) : null;
}

function writeKV(file, values) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${Object.entries(values).map(([key, value]) => `${key}: ${oneLine(value)}`).join('\n')}\n`);
}

function writeReceipt(dir, step, values) {
  writeKV(receiptFile(dir, step), { Step: step, Status: 'DONE', ...values, Time: now() });
}

function receipt(dir, step) {
  return exists(receiptFile(dir, step)) ? parseKV(read(receiptFile(dir, step))) : null;
}

function openRun(dir, previous) {
  const run = loadRun(dir);
  if (!run) throw new Error('There is no ship run. Run: astack ship start');
  if (run.Status !== 'OPEN') throw new Error(`The ship run is ${run.Status.toLowerCase()}. Run: astack ship start`);
  if (previous && !receipt(dir, previous)) throw new Error(`Run the ${previous} step first`);
  return run;
}

function endRun(dir, status) {
  if (loadRun(dir)) writeKV(runFile(dir), { ...loadRun(dir), Status: status, Finished: now() });
}

// ---- git ----

const git = (dir, args) => testgate.git(dir, args);
const changed = dir => testgate.porcelain(dir) || [];
const branchOf = dir => (git(dir, ['branch', '--show-current']) || '').trim();

function addedLines(dir, { xy, file }) {
  if (xy.includes('D')) return [];
  if (xy === '??') {
    try {
      return read(path.join(dir, file)).split(/\r?\n/);
    } catch {
      return [];
    }
  }
  const out = git(dir, ['diff', 'HEAD', '--unified=0', '--no-color', '--', file]) || '';
  return out.split(/\r?\n/).filter(line => line.startsWith('+') && !line.startsWith('+++')).map(line => line.slice(1));
}

function runtimeMissing(registry) {
  const probe = (((registry || {}).sources || {}).gstack || {}).prerequisites?.find(item => item.type === 'file' && /runtime setup/i.test(item.name));
  if (!probe) return false;
  const resolve = item => {
    if (item.startsWith('~/')) return path.join(os.homedir(), item.slice(2));
    if (item.startsWith('$GSTACK_ROOT/')) return process.env.GSTACK_ROOT ? path.join(process.env.GSTACK_ROOT, item.slice('$GSTACK_ROOT/'.length)) : null;
    return path.resolve(item);
  };
  return !probe.paths.map(resolve).filter(Boolean).some(exists);
}

function allowedDocs(dir) {
  if (!exists(blueprintFile(dir))) return ['TODOS.md'];
  const text = read(blueprintFile(dir));
  return ['TODOS.md', ...(flow.sourceDocs(text) || []), ...flow.parseBlueprint(text).flatMap(task => task.files)];
}

// Asks the concern once. Returns { block } while it waits for the user, or { action } once the user has answered.
function settle(dir, spec) {
  const { row } = ask.raise(dir, { skill: 'ship', ...spec });
  if (row.status === 'open') return { block: [`Concern ${row.id} opened. Send it to the user and stop.`, ...ask.brief(row), ...ask.instructions(row)] };
  return { action: row.action, row };
}

function stopped(dir, row) {
  endRun(dir, 'ABORTED');
  return { ok: false, lines: [`You chose to stop (${row.id}). Nothing was shipped.`, 'To reconsider, run: astack ship start --reask', 'Reply //Next: /start'] };
}

// ---- commands ----

function start(dir, args, context) {
  const flags = parseFlags(args, []);
  if (!exists(stateFile(dir))) throw new Error('.astack/STATE.md is missing. Run /start first');
  if (git(dir, ['rev-parse', '--is-inside-work-tree']) === null) throw new Error('This is not a Git repository, so there is nothing to ship');
  if (flags.reask) {
    ask.supersede(dir, 'ship:');
    fs.rmSync(`${shipDir(dir)}.old`, { recursive: true, force: true });
    if (exists(shipDir(dir))) fs.renameSync(shipDir(dir), `${shipDir(dir)}.old`);
  }
  const existing = loadRun(dir);
  if (existing && existing.Status !== 'OPEN') {
    fs.rmSync(`${shipDir(dir)}.old`, { recursive: true, force: true });
    fs.renameSync(shipDir(dir), `${shipDir(dir)}.old`);
  }

  const open = exists(blueprintFile(dir)) ? flow.parseBlueprint(read(blueprintFile(dir))).filter(task => !task.done) : [];
  if (open.length) return { ok: false, lines: [`Open tasks: ${open.map(task => `Task ${task.n}`).join(', ')}.`, 'Stop and reply //Next: /build'] };
  if (parseKV(read(stateFile(dir)))['Test Status'] !== 'PASS') return { ok: false, lines: ['Test Status is not PASS.', 'Stop and reply //Next: /test'] };
  const verify = testgate.run(['verify'], { projectDir: dir });
  if (!verify.ok) return { ok: false, lines: [...verify.lines, 'Stop and reply //Next: /test'] };

  const branch = branchOf(dir);
  if (!branch) return { ok: false, lines: ['HEAD is detached. Create a branch first: git switch -c <type/short-name>, then run ship start again.'] };

  if (/^(main|master)$/.test(branch)) {
    const result = settle(dir, {
      key: 'ship:branch', title: `Ship from ${branch}?`, why: `You are on ${branch}. A push here skips a pull request branch.`,
      stakes: 'A push to the main line is hard to undo and may skip review.', rec: 'a', because: 'a feature branch keeps the main line clean and allows review',
      options: { a: 'Create a feature branch and ship from it', b: `Ship to ${branch} directly`, c: 'Stop. Do not ship' }, actions: { a: 'branch', b: 'main', c: 'stop' }
    });
    if (result.block) return { ok: false, lines: result.block };
    if (result.action === 'stop') return stopped(dir, result.row);
    if (result.action === 'branch') return { ok: false, lines: ['Create the feature branch now: git switch -c <type/short-name>', 'Then run: astack ship start'] };
  }

  let mode = 'full';
  if (git(dir, ['remote', 'get-url', 'origin']) === null) {
    const result = settle(dir, {
      key: 'ship:remote', title: 'No origin remote', why: 'This repository has no `origin` remote, so a push and a pull request are not possible.',
      stakes: 'Without a remote the work stays on this machine only.', rec: 'a', because: 'it saves the work in a commit and changes nothing else',
      options: { a: 'Commit only. Skip the push and the pull request', b: 'Add a remote now (send me the URL), then continue', c: 'Stop. Do not ship' }, actions: { a: 'commit-only', b: 'add-remote', c: 'stop' }
    });
    if (result.block) return { ok: false, lines: result.block };
    if (result.action === 'stop') return stopped(dir, result.row);
    if (result.action === 'add-remote') return { ok: false, lines: ['Add the remote: git remote add origin <url>', 'Then run: astack ship start'] };
    mode = 'commit-only';
  }

  let runtime = 'ok';
  if (runtimeMissing(context.registry)) {
    const result = settle(dir, {
      key: 'ship:runtime', title: 'The gstack runtime is missing',
      why: 'document-release and gstack ship need the gstack runtime (Bun and its helper scripts). It is not installed.',
      stakes: 'Without it, gstack cannot audit the docs or run its PR flow.', rec: 'a', because: 'astack still checks the docs, the PR text, and the staged files itself',
      options: { a: "Continue with astack's own checks and a plain git commit and push", b: 'Stop so you can install the gstack runtime with npx github:haknazar22/astack update', c: 'Continue and skip the doc audit' }, actions: { a: 'continue', b: 'stop', c: 'skip-docs' }
    });
    if (result.block) return { ok: false, lines: result.block };
    if (result.action === 'stop') return stopped(dir, result.row);
    runtime = result.action;
  }

  writeKV(runFile(dir), { Status: 'OPEN', Branch: branch, Mode: mode, Runtime: runtime, Started: now() });
  const notes = verify.lines.filter(line => /^Accepted exception|reported by the model/.test(line));
  writeReceipt(dir, 'preflight', { Branch: branch, Mode: mode, Runtime: runtime, Notes: notes.join(' || ') });
  logRow(dir, 'ship', 'preflight passed', `branch ${branch}, mode ${mode}, runtime ${runtime}`, '.astack/ship/01-preflight.md', 'DONE');
  const notices = [];
  if (mode === 'commit-only') notices.push('Mode: commit only. There is no push and no pull request.');
  if (runtime !== 'ok') notices.push(`Runtime: ${runtime}. Do not read gstack skills in this run.${runtime === 'skip-docs' ? ' Use: ship docs --none "<reason>"' : ''}`);
  return { ok: true, lines: [...verify.lines, `Preflight passed on ${branch}.`, ...notices, 'Next: update the docs, then run: astack ship docs --files <a,b> or --none "<reason>"'] };
}

function docs(dir, args) {
  const flags = parseFlags(args, ['files', 'none', 'accept']);
  const run = openRun(dir, 'preflight');
  if (!flags.files && !flags.none) throw new Error('Usage: astack ship docs --files <a,b> | --none "<reason>" [--accept "<reason>"]');
  if (flags.files && flags.none) throw new Error('Use --files or --none, not both');
  if (flags.files && run.Runtime === 'skip-docs') throw new Error('You chose to skip the doc audit. Use: astack ship docs --none "<reason>"');
  const entries = changed(dir);
  const set = new Set(entries.map(entry => entry.file));
  const files = flags.files ? flags.files.split(',').map(item => posix(item.trim())).filter(Boolean) : [];
  const problems = files.filter(file => !set.has(file)).map(file => `${file} is not changed, so it is not an edited doc`);
  if (entries.some(entry => /(^|\/)VERSION$/.test(entry.file))) problems.push('VERSION changed. /ship never bumps it. Revert it');
  for (const entry of entries.filter(item => /(^|\/)CHANGELOG(\.md)?$/i.test(item.file))) {
    const before = git(dir, ['show', `HEAD:${entry.file}`]);
    const count = text => (text.match(/^##\s/gm) || []).length;
    if (before !== null && exists(path.join(dir, entry.file)) && count(read(path.join(dir, entry.file))) < count(before)) {
      problems.push(`${entry.file} lost an entry. Polish wording only, never delete an entry`);
    }
  }
  const allowed = allowedDocs(dir);
  const created = entries.filter(entry => (entry.xy === '??' || entry.xy.startsWith('A')) && DOC_FILE.test(entry.file) && !allowed.some(pattern => flow.covers(pattern, entry.file)));
  if (created.length) problems.push(`Doc pages were created: ${created.map(entry => entry.file).join(', ')}. List the gap in the PR body and remove the file`);
  const hits = files.flatMap(file => lintProse(addedLines(dir, entries.find(entry => entry.file === file) || { xy: '', file })).map(hit => `${file}: ${hit}`));
  if (hits.length && !(flags.accept && flags.accept.trim())) problems.push(...hits.map(hit => `prose: ${hit}`));
  if (problems.length) return { ok: false, lines: [...problems, 'ship docs is not done. Fix the problems, then run it again.'] };
  writeReceipt(dir, 'docs', { Files: files.join(',') || 'none', Reason: flags.none || '', Lint: hits.length ? `accepted: ${oneLine(flags.accept)}` : 'clean' });
  logRow(dir, 'ship', files.length ? `docs updated: ${files.join(', ')}` : 'no doc changes', flags.none || 'document-release audit', files.join(',') || '', hits.length ? 'lint accepted' : 'DONE');
  return { ok: true, lines: [`docs: ${files.length ? `${files.length} file(s) checked` : 'no changes'}. Next: record the deferred items, then run: astack ship todos`] };
}

function todos(dir, args) {
  const flags = parseFlags(args, ['none']);
  openRun(dir, 'docs');
  const rows = ask.load(dir).filter(row => row.key.startsWith('ship:todo:') && row.status === 'resolved');
  if (!rows.length && !flags.none) {
    return { ok: false, lines: [
      'No deferred-item decisions are recorded.',
      'For each item the reviews deferred or marked out of scope, run: astack ask --skill ship --key ship:todo:<n> ... with A) add it to TODOS.md, B) skip it, C) build it now in this change.',
      'If there are none, run: astack ship todos --none "<reason>"'
    ] };
  }
  if (rows.length && flags.none) throw new Error('Deferred-item decisions exist. Run: astack ship todos');
  const build = rows.filter(row => row.choice === 'c');
  if (build.length) return { ok: false, lines: [...build.map(row => `Build now: ${row.title}`), 'Add a task for each to .astack/blueprint.md, then stop and reply //Next: /build'] };
  const added = rows.filter(row => row.choice === 'a').length;
  if (added) {
    const entry = changed(dir).find(item => item.file === 'TODOS.md');
    if (!entry) return { ok: false, lines: [`${added} item(s) were chosen for TODOS.md, but TODOS.md is not changed. Add them, then run this again.`] };
    const text = addedLines(dir, entry).join('\n');
    const missing = TODO_FIELDS.filter(field => (text.match(new RegExp(`\\b${field}\\b`, 'gi')) || []).length < added);
    if (missing.length) return { ok: false, lines: [`TODOS.md items need these fields: ${TODO_FIELDS.join(', ')}. Missing or too few: ${missing.join(', ')}`] };
  }
  writeReceipt(dir, 'todos', { Added: added, Skipped: rows.filter(row => row.choice === 'b').length, Reason: flags.none || '' });
  logRow(dir, 'ship', `deferred items: ${added} added, ${rows.length - added} skipped`, flags.none || 'user decisions', 'TODOS.md', 'DONE');
  return { ok: true, lines: [`todos: ${added} added, ${rows.length - added} skipped. Next: run: astack ship audit`] };
}

function audit(dir) {
  openRun(dir, 'todos');
  const entries = changed(dir);
  if (!entries.length) return { ok: false, lines: ['Nothing is changed. There is nothing to ship.'] };
  const problems = [];
  const staged = (git(dir, ['diff', '--cached', '--name-only']) || '').split(/\r?\n/).filter(Boolean);
  if (staged.some(file => file.startsWith('.astack/'))) problems.push('.astack/ files are staged. Unstage them: git restore --staged .astack');

  for (const entry of entries.filter(item => !item.xy.includes('D'))) {
    const full = path.join(dir, entry.file);
    if (!exists(full) || !fs.statSync(full).isFile() || fs.statSync(full).size > 1_000_000) continue;
    const content = read(full);
    if (content.includes('\u0000')) continue;
    const violation = guard.inspect({ file_path: entry.file, content });
    if (!violation) continue;
    const result = settle(dir, {
      key: `ship:secret:${entry.file}`, title: `Possible secret in ${entry.file}`, why: `${violation}.`,
      stakes: 'A pushed secret must be rotated, even if it is removed later.', rec: 'a', because: 'removing it is the only safe default',
      options: { a: 'Remove it from the change', b: 'It is a safe example or fixture. Keep it', c: 'Stop. Do not ship' }, actions: { a: 'remove', b: 'keep', c: 'stop' }
    });
    if (result.block) return { ok: false, lines: result.block };
    if (result.action === 'stop') return stopped(dir, result.row);
    if (result.action === 'remove') problems.push(`Remove ${entry.file} from the change (${violation})`);
  }

  const markers = entries.filter(entry => entry.file !== 'TODOS.md').flatMap(entry => addedLines(dir, entry).filter(line => MARKER.test(line)).map(line => `${entry.file}: ${oneLine(line).slice(0, 60)}`));
  if (markers.length) {
    const result = settle(dir, {
      key: `ship:markers:${crypto.createHash('sha256').update(markers.join('\n')).digest('hex').slice(0, 8)}`,
      title: `${markers.length} TODO or FIXME line(s) added`, why: `Added: ${markers.slice(0, 2).join(' | ')}`.slice(0, 300),
      stakes: 'A leftover marker ships unfinished work.', rec: 'a', because: 'fixing it now keeps the change complete',
      options: { a: 'Fix them now. This sends you back to /build', b: 'Track them in TODOS.md and keep the markers', c: 'Ship with the markers as they are' }, actions: { a: 'fix', b: 'track', c: 'keep' }
    });
    if (result.block) return { ok: false, lines: result.block };
    if (result.action === 'fix') problems.push('Fix the markers through /build: add a task, then stop and reply //Next: /build');
    if (result.action === 'track' && !entries.some(entry => entry.file === 'TODOS.md')) problems.push('You chose to track the markers, but TODOS.md is not changed');
  }

  if (problems.length) return { ok: false, lines: [...problems, 'ship audit is not done. Fix the problems, then run it again.'] };
  writeReceipt(dir, 'audit', { Fingerprint: testgate.fingerprint(dir), Files: entries.length });
  logRow(dir, 'ship', 'staged-file audit passed', `${entries.length} changed file(s)`, '', 'DONE');
  return { ok: true, lines: [`audit: ${entries.length} changed file(s) are clean. Next: write the PR text to .astack/ship/pr.md, then run: astack ship pr`] };
}

function pr(dir, args) {
  const flags = parseFlags(args, ['file', 'accept']);
  openRun(dir, 'audit');
  const file = path.resolve(dir, flags.file || path.join('.astack', 'ship', 'pr.md'));
  if (!exists(file)) throw new Error(`PR text not found: ${path.relative(dir, file)}. First line is the title, then the body`);
  const lines = read(file).split(/\r?\n/);
  const title = (lines.find(line => line.trim()) || '').trim();
  const body = lines.slice(lines.findIndex(line => line.trim()) + 1);
  while (body.length && !body[0].trim()) body.shift();
  while (body.length && !body[body.length - 1].trim()) body.pop();
  const problems = [];
  if (!TITLE.test(title)) problems.push(`The title must look like "type(scope): subject". Got: ${title.slice(0, 80)}`);
  if (body.length > 40) problems.push(`The body has ${body.length} lines. The limit is 40. Move logs to a PR comment`);
  const headings = body.filter(line => /^## /.test(line)).map(line => line.slice(3).trim());
  const bad = headings.filter(name => !HEADINGS.includes(name));
  if (bad.length) problems.push(`Unknown heading(s): ${bad.join(', ')}. Use: ${HEADINGS.join(', ')}`);
  const order = headings.filter(name => HEADINGS.includes(name)).map(name => HEADINGS.indexOf(name));
  if (order.some((value, index) => index && value <= order[index - 1])) problems.push(`Headings must follow this order: ${HEADINGS.join(', ')}`);
  if (headings[0] !== 'Why') problems.push('The body must open with "## Why", the goal of the change');
  const hits = lintProse([title, ...body]);
  if (hits.length && !(flags.accept && flags.accept.trim())) problems.push(...hits.map(hit => `prose: ${hit}`));
  if (problems.length) return { ok: false, lines: [...problems, 'ship pr is not done. Fix the PR text, then run it again.'] };
  writeReceipt(dir, 'pr', { Title: title, 'PR SHA256': sha256(file), File: posix(path.relative(dir, file)), Lint: hits.length ? `accepted: ${oneLine(flags.accept)}` : 'clean' });
  logRow(dir, 'ship', `PR text accepted: ${title}`.slice(0, 160), 'format and prose checks passed', posix(path.relative(dir, file)), hits.length ? 'lint accepted' : 'DONE');
  return { ok: true, lines: [`pr: "${title}" has ${body.length} body lines. Next: run: astack ship approve`] };
}

function approvalKey(dir) {
  const audited = receipt(dir, 'audit');
  const prText = receipt(dir, 'pr');
  const current = testgate.fingerprint(dir);
  if (audited['Fingerprint'] !== current) throw new Error('The code changed after the audit. Run: astack ship audit, then ship pr, then ship approve');
  const fingerprint = crypto.createHash('sha256').update(`${current}\n${prText['PR SHA256']}`).digest('hex');
  if (sha256(path.join(dir, prText.File)) !== prText['PR SHA256']) throw new Error('The PR text changed after ship pr. Run: astack ship pr');
  return { key: `ship:approval:${fingerprint.slice(0, 12)}`, fingerprint };
}

function approve(dir) {
  const run = openRun(dir, 'pr');
  const { key, fingerprint } = approvalKey(dir);
  const done = ask.choiceFor(dir, key);
  if (done) {
    if (done.action === 'ship') return { ok: true, lines: ['This change is already approved. Next: run: astack ship deliver'] };
    if (done.action === 'stop') return stopped(dir, done.row);
    return { ok: false, lines: ['You asked for changes to this version. Change the docs or the PR text, then run the steps again from the one you changed.'] };
  }
  const prText = receipt(dir, 'pr');
  writeReceipt(dir, 'approve', { Status: 'ASKED', Key: key });
  const body = read(path.join(dir, prText.File)).split(/\r?\n/).slice(1).join('\n').trim().split('\n');
  const notes = (receipt(dir, 'preflight').Notes || '').split(' || ').filter(Boolean);
  const decisions = ask.load(dir).filter(row => row.skill === 'ship' && row.status === 'resolved' && ['keep', 'track', 'main', 'commit-only', 'continue', 'skip-docs'].includes(row.action));
  const docsReceipt = receipt(dir, 'docs');
  const todosReceipt = receipt(dir, 'todos');
  const files = changed(dir).map(entry => entry.file);
  const summary = [
    'Ship summary',
    `Branch: ${run.Branch}${run.Mode === 'commit-only' ? ' (commit only, no push and no pull request)' : ''}`,
    `Docs edited: ${docsReceipt.Files}${docsReceipt.Reason ? ` (${docsReceipt.Reason})` : ''}${docsReceipt.Lint.startsWith('accepted') ? ` | prose exception ${docsReceipt.Lint}` : ''}`,
    `TODOS.md: ${todosReceipt.Added} added, ${todosReceipt.Skipped} skipped`,
    `Files in this commit (${files.length}): ${files.slice(0, 15).join(', ')}${files.length > 15 ? ', ...' : ''}`,
    ...notes,
    ...decisions.map(row => `Your earlier decision ${row.id}: ${row.title} -> ${row.choice.toUpperCase()}) ${row[row.choice]}`),
    `PR title: ${prText.Title}`,
    'PR body:',
    ...body.map(line => `  ${line}`)
  ];
  const { row } = ask.raise(dir, {
    skill: 'ship', key, data: fingerprint, title: 'Ship this change?', why: 'Review the summary above. Nothing is committed or pushed until you choose A.',
    stakes: 'A commit and a push cannot be undone cleanly.', rec: 'a', because: 'the tests, the docs, the audit, and the PR text all passed',
    options: { a: 'Ship it: commit, push, and open the PR', b: 'Revise: tell me what to change', c: 'Stop. Do not ship' }, actions: { a: 'ship', b: 'revise', c: 'stop' }
  });
  return { ok: true, lines: [...summary, '', ...ask.brief(row), ...ask.instructions(row)] };
}

function deliver(dir) {
  const run = openRun(dir, 'approve');
  const { key } = approvalKey(dir);
  const approval = ask.choiceFor(dir, key);
  if (!approval || approval.action !== 'ship') return { ok: false, lines: ['This exact change is not approved. Run: astack ship approve, and wait for the user to choose A.'] };
  writeReceipt(dir, 'approve', { Status: 'APPROVED', Key: key, Reply: approval.row.reply });
  const branch = branchOf(dir);
  if (branch !== run.Branch) return { ok: false, lines: [`The branch changed from ${run.Branch} to ${branch || 'a detached HEAD'}. Run: astack ship start`] };
  if (/^(main|master)$/.test(branch) && (ask.choiceFor(dir, 'ship:branch') || {}).action !== 'main') {
    return { ok: false, lines: [`You are on ${branch} and did not choose to ship there. Run: astack ship start`] };
  }
  const prText = receipt(dir, 'pr');
  const text = read(path.join(dir, prText.File)).split(/\r?\n/);
  const why = text.findIndex(line => /^## Why\s*$/.test(line));
  const reason = why === -1 ? [] : text.slice(why + 1).join('\n').split(/\n## /)[0].trim().split('\n');
  const messageFile = path.join(shipDir(dir), 'commit.txt');
  fs.writeFileSync(messageFile, `${prText.Title}\n\n${reason.join('\n')}\n`);
  const add = spawnSync('git', ['add', '-A'], { cwd: dir, encoding: 'utf8', windowsHide: true });
  if (add.status !== 0) return { ok: false, lines: [`git add failed: ${(add.stderr || '').trim()}`] };
  const commit = spawnSync('git', ['commit', '-F', messageFile], { cwd: dir, encoding: 'utf8', windowsHide: true });
  if (commit.status !== 0) return { ok: false, lines: ['git commit failed.', ...`${commit.stdout}${commit.stderr}`.trim().split(/\r?\n/).slice(-8)] };
  const sha = (git(dir, ['rev-parse', 'HEAD']) || '').trim();
  let pushed = 'no';
  const lines = [`Committed ${sha.slice(0, 7)} on ${branch}.`];
  if (run.Mode === 'full') {
    const command = `git push origin ${branch}`;
    const blocked = guard.inspect({ command });
    if (blocked) return { ok: false, lines: [...lines, `Guard blocked the push: ${blocked}`] };
    const push = spawnSync('git', ['push', 'origin', branch], { cwd: dir, encoding: 'utf8', windowsHide: true });
    if (push.status !== 0) {
      writeReceipt(dir, 'deliver', { Commit: sha, Branch: branch, Pushed: 'no' });
      return { ok: false, lines: [...lines, `git push failed (exit ${push.status}). The commit is saved locally.`, ...`${push.stdout}${push.stderr}`.trim().split(/\r?\n/).slice(-8), `Fix the cause and push by hand: git push origin ${branch}. Then open the PR and run: astack ship finish --pr <url>`] };
    }
    pushed = 'yes';
  }
  writeReceipt(dir, 'deliver', { Commit: sha, Branch: branch, Pushed: pushed });
  logRow(dir, 'ship', `committed ${sha.slice(0, 7)}${pushed === 'yes' ? ' and pushed' : ''}`, 'approved by the user', sha, pushed === 'yes' ? 'pushed' : 'commit only');
  return {
    ok: true,
    lines: [...lines, pushed === 'yes' ? `Pushed origin/${branch}.` : 'Not pushed (commit only).',
      pushed === 'yes' ? `Next: open the PR with the text in ${prText.File} (read gstack ship), then run: astack ship finish --pr <url>` : 'Next: run: astack ship finish --no-pr "<reason>"']
  };
}

function finish(dir, args) {
  const flags = parseFlags(args, ['pr', 'no-pr']);
  const run = openRun(dir, 'deliver');
  const delivered = receipt(dir, 'deliver');
  if (!flags.pr && !flags['no-pr']) throw new Error('Usage: astack ship finish --pr <url> | --no-pr "<reason>"');
  if (flags.pr && !PR_URL.test(flags.pr)) return { ok: false, lines: ['The PR URL must end in /pull/N, /pullrequest/N, or /merge_requests/N.'] };
  if (flags['no-pr'] && delivered.Pushed === 'yes') return { ok: false, lines: ['The branch was pushed, so the PR is part of shipping. Give --pr <url>.'] };
  const dirty = changed(dir);
  if (dirty.length) return { ok: false, lines: [`The working tree is not clean: ${dirty.slice(0, 5).map(entry => entry.file).join(', ')}`] };
  logRow(dir, 'ship', 'shipped', flags.pr || flags['no-pr'], delivered.Commit, 'DONE');

  const renames = [['blueprint.md', 'blueprint.done.md'], ['decisions.tsv', 'decisions.done.tsv'], ['concerns.tsv', 'concerns.done.tsv'], ['test', 'test.done']];
  for (const [from, to] of renames) {
    const source = path.join(dir, '.astack', from);
    if (!exists(source)) continue;
    fs.rmSync(path.join(dir, '.astack', to), { recursive: true, force: true });
    fs.renameSync(source, path.join(dir, '.astack', to));
  }
  flow.setKV(stateFile(dir), { 'Test Status': 'PENDING', 'Last Step': 'ship complete', 'Next Command': '/start', 'Open Blockers': 'None' });
  endRun(dir, 'DONE');
  return { ok: true, lines: [`Shipped ${delivered.Commit.slice(0, 7)} on ${run.Branch}.`, flags.pr ? `PR: ${flags.pr}` : `No PR: ${flags['no-pr']}`, 'Next: reply //Next: /start'] };
}

function status(dir) {
  const run = loadRun(dir);
  if (!run) return { ok: true, lines: ['There is no ship run.'] };
  return {
    ok: true,
    lines: [`Run: ${run.Status} on ${run.Branch} (mode ${run.Mode}, runtime ${run.Runtime})`, ...STEPS.map(step => `${step}: ${receipt(dir, step) ? 'done' : 'not done'}`)]
  };
}

function run(args, context) {
  const [sub, ...rest] = args;
  const dir = context.projectDir;
  const commands = {
    start: () => start(dir, rest, context),
    docs: () => docs(dir, rest),
    todos: () => todos(dir, rest),
    audit: () => audit(dir),
    pr: () => pr(dir, rest),
    approve: () => approve(dir),
    deliver: () => deliver(dir),
    finish: () => finish(dir, rest),
    status: () => status(dir)
  };
  if (!commands[sub]) throw new Error('Usage: astack ship <start|docs|todos|audit|pr|approve|deliver|finish|status>');
  return commands[sub]();
}

module.exports = { run, lintProse, TITLE, HEADINGS };
