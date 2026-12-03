'use strict';

// Gates between commands. Skills never call each other; these commands check files on disk
// and refuse to move on without proof: `handoff` for /plan, `task` for /build, `log` for the decision trail.

const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { spawnSync } = require('child_process');
const guard = require('./guard');

const TYPES = ['feature', 'fix', 'refactor', 'perf', 'ui'];
const LOG_HEADER = 'ts\tphase\tdecision\twhy\tevidence\tresult';
const TASK_LINE = /^- \[( |x)\] \*\*Task (\d+):\*\*\s*(.*)$/;

const exists = file => fs.existsSync(file);
const read = file => fs.readFileSync(file, 'utf8');
const sha256 = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
// /build ticks task boxes in the blueprint. A tick is progress, not an edit, so receipts hash the file with every box unticked.
const artifactSha = file => crypto.createHash('sha256').update(read(file).replace(/^- \[x\] (\*\*Task \d+:\*\*)/gm, '- [ ] $1')).digest('hex');
const now = () => new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
const posix = file => file.split(path.sep).join('/');
const oneLine = text => String(text).replace(/\s+/g, ' ').trim();

function parseKV(text) {
  const values = {};
  for (const line of text.split(/\r?\n/)) {
    const match = /^([A-Za-z][A-Za-z0-9 ]*):\s*(.*)$/.exec(line);
    if (match && !(match[1] in values)) values[match[1]] = match[2];
  }
  return values;
}

function setKV(file, values) {
  const lines = exists(file) ? read(file).split(/\r?\n/) : [];
  for (const [key, value] of Object.entries(values)) {
    const line = `${key}: ${value}`;
    const index = lines.findIndex(existing => existing.startsWith(`${key}:`));
    if (index !== -1) {
      lines[index] = line;
      continue;
    }
    let end = lines.length;
    while (end > 0 && lines[end - 1] === '') end -= 1;
    lines.splice(end, 0, line);
  }
  fs.writeFileSync(file, lines.join('\n').replace(/\n*$/, '\n'));
}

// ---- decision log: same TSV as pstack show-me-your-work, so one trail runs from /plan to /ship ----

// A cell that starts with = + - @ would run as a formula when a reviewer opens the log in a spreadsheet.
function cell(value) {
  const text = String(value).replace(/[\t\r\n]/g, ' ');
  return /^[=+\-@]/.test(text) ? `'${text}` : text;
}

function logFile(projectDir) {
  return path.join(projectDir, '.astack', 'decisions.tsv');
}

function logRow(projectDir, phase, decision, why, evidence, result) {
  const file = logFile(projectDir);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const header = exists(file) && fs.statSync(file).size > 0 ? '' : `${LOG_HEADER}\n`;
  const row = [now(), phase, decision, why, evidence, result].map((value, index) => (index === 0 ? value : cell(value))).join('\t');
  fs.appendFileSync(file, `${header}${row}\n`);
}

function readLog(projectDir) {
  const file = logFile(projectDir);
  if (!exists(file)) return [];
  return read(file).split(/\r?\n/).slice(1).filter(Boolean).map(line => {
    const [ts, phase, decision, why, evidence, result] = line.split('\t');
    return { ts, phase, decision, why, evidence, result };
  });
}

function logCommand(args, { projectDir }) {
  if (args[0] === '--start') {
    const name = args[1];
    if (!name || args.length !== 2) throw new Error('Usage: astack log --start <command>');
    const rows = readLog(projectDir);
    if (!rows.length) return { ok: true, lines: ['Log: no earlier rows, so this run needs no start row.'] };
    // A new chat is a new run, and its first row names the rows it did not write.
    logRow(projectDir, 'start', `${name} run started; rows ${rows[0].ts} to ${rows[rows.length - 1].ts} were not written by this run`,
      'a new chat starts a new run', `command ${name}`, 'open');
    return { ok: true, lines: [`Log: start row written for ${name}.`] };
  }
  if (args.length !== 5) throw new Error('Usage: astack log <phase> <decision> <why> <evidence> <result> | astack log --start <command>');
  logRow(projectDir, ...args);
  return { ok: true, lines: ['Log: row written to .astack/decisions.tsv.'] };
}

// ---- blueprint ----

function parseBlueprint(text) {
  const tasks = [];
  text.split(/\r?\n/).forEach((line, index) => {
    const match = TASK_LINE.exec(line);
    if (!match) return;
    const body = match[3];
    const markers = [];
    const pattern = /\|\s*\*\*(Files|Verify|Type|Covers|Docs):\*\*\s*/g;
    let hit;
    while ((hit = pattern.exec(body))) markers.push({ key: hit[1], start: hit.index, valueStart: pattern.lastIndex });
    const fields = {};
    markers.forEach((marker, i) => {
      fields[marker.key] = body.slice(marker.valueStart, i + 1 < markers.length ? markers[i + 1].start : body.length).trim();
    });
    const ticks = [...(fields.Files || '').matchAll(/`([^`]+)`/g)].map(found => found[1]);
    const verify = fields.Verify === undefined ? '' : (/^`([^`]*)`/.exec(fields.Verify) || [, fields.Verify])[1].trim();
    const docs = fields.Docs === undefined
      ? null
      : /^none$/i.test(fields.Docs) ? [] : [...fields.Docs.matchAll(/`([^`]+)`/g)].map(found => found[1]);
    tasks.push({
      n: Number(match[2]),
      done: match[1] === 'x',
      index,
      action: (markers.length ? body.slice(0, markers[0].start) : body).trim(),
      hasFiles: 'Files' in fields,
      hasVerify: 'Verify' in fields,
      files: ticks.length ? ticks : (fields.Files || '').split(',').map(item => item.trim()).filter(Boolean),
      verify,
      type: (fields.Type || '').replace(/`/g, '').trim().toLowerCase(),
      hasDocs: 'Docs' in fields,
      docs,
      docsValue: fields.Docs
    });
  });
  return tasks;
}

function sourceDocs(text) {
  const lines = text.split(/\r?\n/);
  const start = lines.findIndex(line => /^##\s+Source docs\s*$/i.test(line));
  if (start === -1) return null;
  let end = lines.findIndex((line, index) => index > start && /^##\s/.test(line));
  if (end === -1) end = lines.length;
  return lines.slice(start + 1, end).flatMap(line => [...line.matchAll(/`([^`]+)`/g)].map(found => found[1]));
}

function resolveDoc(projectDir, doc) {
  if (doc === '~' || doc.startsWith('~/')) return path.join(os.homedir(), doc.slice(2));
  return path.resolve(projectDir, doc);
}

function taskDocRefs(task, listed) {
  return task.docs === null ? listed : task.docs;
}

// ---- handoff proofs: each returns { status, open } or throws the reason the step is not done ----

function section(text, name) {
  const lines = text.split(/\r?\n/);
  const start = lines.findIndex(line => new RegExp(`^##\\s+${name}\\b`, 'i').test(line));
  if (start === -1) return '';
  let end = lines.findIndex((line, index) => index > start && /^#{1,2}\s/.test(line));
  if (end === -1) end = lines.length;
  return lines.slice(start + 1, end).join('\n').trim();
}

const proofs = {
  'design-doc'(text) {
    if (!/^Status:\s*APPROVED\s*$/m.test(text)) {
      throw new Error('the design doc does not say "Status: APPROVED". Finish the office-hours approval first');
    }
    for (const heading of ['Problem Statement', 'Premises', 'Approaches Considered', 'Recommended Approach']) {
      if (!new RegExp(`^##\\s+${heading}\\b`, 'm').test(text)) throw new Error(`the design doc has no "## ${heading}" section`);
    }
    const open = section(text, 'Open Questions');
    return open && !/^none\b/i.test(open) ? { status: 'DONE_WITH_CONCERNS', open: oneLine(open).slice(0, 200) } : { status: 'DONE', open: 'None' };
  },

  // The same two checks gstack's own exit gate makes: the report is the last section, and the last line says what is unresolved.
  'review-report'(text) {
    const lines = text.split(/\r?\n/);
    const headings = lines.filter(line => /^## /.test(line));
    if (!headings.length || headings[headings.length - 1].trim() !== '## GSTACK REVIEW REPORT') {
      throw new Error('the last "## " heading must be exactly "## GSTACK REVIEW REPORT"');
    }
    const last = [...lines].reverse().find(line => line.trim());
    if (last.trim() === 'NO UNRESOLVED DECISIONS') return { status: 'DONE', open: 'None' };
    if (text.includes('**UNRESOLVED DECISIONS:**') && /^\s*[-*]\s+\S/.test(last)) {
      return { status: 'DONE_WITH_CONCERNS', open: oneLine(last.replace(/^\s*[-*]\s+/, '')).slice(0, 200) };
    }
    throw new Error('the last line must be "NO UNRESOLVED DECISIONS" or the last bullet under "**UNRESOLVED DECISIONS:**"');
  },

  notes(text, step) {
    const found = new RegExp(`^${step.key}:\\s*(\\S.*)$`, 'm').exec(text);
    if (!found) throw new Error(`the notes need at least one "${step.key}: ..." line`);
    return { status: 'DONE', open: 'None', decision: oneLine(found[1]).slice(0, 200) };
  },

  blueprint(text, step, { projectDir }) {
    const tasks = parseBlueprint(text);
    if (!tasks.length) throw new Error('the blueprint has no "- [ ] **Task N:**" lines');
    if (!tasks.some(task => !task.done)) throw new Error('the blueprint has no open task');
    for (const task of tasks) {
      const missing = [!task.hasFiles && 'Files', !task.hasVerify && 'Verify', !TYPES.includes(task.type) && `Type (${TYPES.join('|')})`].filter(Boolean);
      if (missing.length) throw new Error(`Task ${task.n} is missing ${missing.join(', ')}`);
    }
    const docs = sourceDocs(text);
    if (!docs) throw new Error('the blueprint needs a "## Source docs" section listing task documents in backticks');
    const absent = docs.filter(doc => !exists(resolveDoc(projectDir, doc)));
    if (absent.length) throw new Error(`Source docs lists files that do not exist: ${absent.join(', ')}`);
    const scoped = tasks.filter(task => task.hasDocs);
    if (scoped.length && scoped.length !== tasks.length) {
      throw new Error('Every task must include Docs: when task-scoped docs are used; use "none" for tasks without source docs');
    }
    for (const task of scoped) {
      if (!/^none$/i.test(task.docsValue) && !task.docs.length) {
        throw new Error(`Task ${task.n} Docs must list backticked source docs or "none"`);
      }
      const unlisted = task.docs.filter(doc => !docs.some(item => resolveDoc(projectDir, item) === resolveDoc(projectDir, doc)));
      if (unlisted.length) throw new Error(`Task ${task.n} Docs lists files missing from ## Source docs: ${unlisted.join(', ')}`);
    }
    const assigned = new Set(tasks.flatMap(task => taskDocRefs(task, docs)).map(doc => resolveDoc(projectDir, doc)));
    const unused = docs.filter(doc => !assigned.has(resolveDoc(projectDir, doc)));
    if (unused.length) throw new Error(`Source docs lists files no task uses: ${unused.join(', ')}`);
    return { status: 'DONE', open: 'None', decision: `${tasks.length} tasks, ${docs.length} source docs` };
  }
};

const hints = {
  'design-doc': 'docs/designs/<topic>.md, the repo copy office-hours writes',
  'review-report': 'docs/reviews/<feature>-<ceo|eng>-review.md, the report path you asked the review to use',
  notes: '.astack/ideation/notes-<skill>.md',
  blueprint: '.astack/blueprint.md'
};

// ---- handoff ----

function ideationDir(projectDir) {
  return path.join(projectDir, '.astack', 'ideation');
}

function loadRun(projectDir) {
  const file = path.join(ideationDir(projectDir), 'run.md');
  if (!exists(file)) return null;
  const run = parseKV(read(file));
  return { ...run, steps: (run.Steps || '').split(',').filter(Boolean) };
}

// A blueprint that already exists when a run starts belongs to an earlier plan, so the run must replace it.
function blueprintHash(projectDir) {
  const file = path.join(projectDir, '.astack', 'blueprint.md');
  return exists(file) ? sha256(file) : 'none';
}

function receiptFile(projectDir, run, skill) {
  const index = run.steps.indexOf(skill) + 1;
  return path.join(ideationDir(projectDir), `${String(index).padStart(2, '0')}-${skill}.md`);
}

function receipts(projectDir, run) {
  return run.steps.map(skill => {
    const file = receiptFile(projectDir, run, skill);
    return { skill, file, data: exists(file) ? parseKV(read(file)) : null };
  });
}

// Resolve a task's source-doc references into paths and hash keys.
function taskDocuments(projectDir, task, listed) {
  const refs = [...new Set(taskDocRefs(task, listed))];
  return refs.map(doc => {
    const full = resolveDoc(projectDir, doc);
    return { doc, full, key: posix(path.relative(projectDir, full)) };
  });
}

function docsToRead(projectDir) {
  const blueprint = path.join(projectDir, '.astack', 'blueprint.md');
  if (!exists(blueprint)) return [];
  const { text, tasks } = loadBlueprint(projectDir);
  const listed = sourceDocs(text) || [];
  return tasks.filter(task => !task.done).flatMap(task =>
    taskDocuments(projectDir, task, listed).map(item => `Read: ${item.doc} for Task ${task.n}`)
  );
}

// /build records hashes per task so unrelated planning docs do not block a task.
function readsFile(projectDir) {
  return path.join(projectDir, '.astack', 'build-reads.tsv');
}

function recordReads(projectDir, taskNumber) {
  const { text, tasks } = loadBlueprint(projectDir);
  const listed = sourceDocs(text) || [];
  const selected = taskNumber === undefined ? tasks : tasks.filter(task => task.n === taskNumber);
  if (taskNumber !== undefined && !selected.length) throw new Error(`Task ${taskNumber} not found in the blueprint`);

  const rows = new Map();
  const file = readsFile(projectDir);
  if (exists(file)) {
    const lines = read(file).split(/\r?\n/);
    if (lines[0] === 'task\tdoc\tsha256') {
      for (const line of lines.slice(1).filter(Boolean)) {
        const [number, doc, hash] = line.split('\t');
        if (number && doc && hash) rows.set(`${number}\t${doc}`, hash);
      }
    }
  }

  let count = 0;
  for (const task of selected) {
    for (const key of rows.keys()) {
      if (key.startsWith(`${task.n}\t`)) rows.delete(key);
    }
    for (const item of taskDocuments(projectDir, task, listed)) {
      if (!exists(item.full)) throw new Error(`Source doc ${item.doc} does not exist`);
      rows.set(`${task.n}\t${item.key}`, sha256(item.full));
      count += 1;
    }
  }
  fs.writeFileSync(file, ['task\tdoc\tsha256', ...[...rows].map(([key, hash]) => `${key}\t${hash}`)].join('\n') + '\n');
  return count;
}

function readProblems(projectDir, task) {
  const { text } = loadBlueprint(projectDir);
  const listed = sourceDocs(text) || [];
  const docs = taskDocuments(projectDir, task, listed);
  if (!docs.length) return [];

  const file = readsFile(projectDir);
  if (!exists(file)) return [`Build has not recorded reading the ideation documents for Task ${task.n}. Read its documents, then run: astack task reads ${task.n}`];
  const lines = read(file).split(/\r?\n/);
  const scoped = lines[0] === 'task\tdoc\tsha256';
  const legacy = lines[0] === 'doc\tsha256';
  if (!scoped && !legacy) return [`Build read receipt is invalid. Read Task ${task.n}'s documents, then run: astack task reads ${task.n}`];
  const recorded = new Map(lines.slice(1).filter(Boolean).map(line => {
    const [number, doc, hash] = line.split('\t');
    return scoped ? [`${number}\t${doc}`, hash] : [number, doc];
  }));
  return docs.flatMap(({ key, full }) => {
    const recordKey = scoped ? `${task.n}\t${key}` : key;
    if (!recorded.has(recordKey)) return [`${key} was not read for Task ${task.n}. Read it, then run: astack task reads ${task.n}`];
    if (recorded.get(recordKey) !== sha256(full)) return [`${key} changed after it was read for Task ${task.n}. Read it again, then run: astack task reads ${task.n}`];
    return [];
  });
}

function pipelineFor(registry, mode) {
  const steps = registry.pipelines && registry.pipelines.ideation && registry.pipelines.ideation[mode];
  if (!steps) throw new Error(`No ideation pipeline for mode: ${mode}. Use normal or fast`);
  return steps;
}

function currentStep(projectDir, run, registry) {
  const pipeline = pipelineFor(registry, run.Mode);
  const pending = receipts(projectDir, run).find(entry => !entry.data);
  return pending ? { ...pipeline.find(step => step.skill === pending.skill), index: run.steps.indexOf(pending.skill) + 1 } : null;
}

function parseFlags(args, valued, boolean = []) {
  const flags = {};
  for (let i = 0; i < args.length; i += 1) {
    const name = args[i].replace(/^--/, '');
    if (!args[i].startsWith('--')) throw new Error(`Unexpected argument: ${args[i]}`);
    if (boolean.includes(name)) flags[name] = true;
    else if (valued.includes(name)) {
      if (args[i + 1] === undefined) throw new Error(`--${name} needs a value`);
      flags[name] = args[i += 1];
    } else throw new Error(`Unknown option: ${args[i]}`);
  }
  return flags;
}

function checkState(projectDir) {
  if (!exists(path.join(projectDir, '.astack', 'STATE.md'))) throw new Error('.astack/STATE.md is missing. Run /plan first');
}

function describe(projectDir, run, registry) {
  const step = currentStep(projectDir, run, registry);
  const lines = [];
  const state = exists(path.join(projectDir, '.astack', 'STATE.md')) ? parseKV(read(path.join(projectDir, '.astack', 'STATE.md'))) : {};
  lines.push(`Goal: ${state.Goal || '(not set)'}`);
  for (const entry of receipts(projectDir, run).filter(item => item.data)) {
    const data = entry.data;
    lines.push(`Done: ${entry.skill} ${data.Status}${data.Artifact ? ` | ${data.Artifact}` : ''} | ${data.Decision || data.Reason || ''} | Open: ${data.Open || 'None'}`);
  }
  if (!step) {
    lines.push('All steps are recorded. Run: astack handoff finish');
    return lines;
  }
  lines.push(`Next: step ${step.index} of ${run.steps.length}, ${step.skill}${step.optional ? ' (optional)' : ''}`);
  lines.push(`When it is done, run: astack handoff done ${step.skill} --artifact <${hints[step.proof]}>`);
  if (step.optional) lines.push(`To skip it, run: astack handoff skip ${step.skill} --reason "<why it does not apply>"`);
  return lines;
}

function artifactPath(projectDir, given, external) {
  const full = path.resolve(projectDir, given);
  if (!exists(full) || !fs.statSync(full).isFile()) throw new Error(`Artifact not found: ${given}`);
  const relative = path.relative(projectDir, full);
  const inside = relative && !relative.startsWith('..') && !path.isAbsolute(relative);
  if (!inside && !external) {
    throw new Error(`Artifact is outside the project: ${given}. The repo copy is missing. office-hours skips it after a secret-scan hit, outside a git repo, or without the gstack runtime. Fix that, or add --external to record the outside path`);
  }
  return { full, shown: inside ? posix(relative) : full, inside };
}

function handoffCommand(args, { projectDir, registry }) {
  const [sub, ...rest] = args;
  if (!['start', 'next', 'done', 'skip', 'finish', 'verify'].includes(sub)) {
    throw new Error('Usage: astack handoff <start|next|done|skip|finish|verify>');
  }

  if (sub === 'start') {
    checkState(projectDir);
    const flags = parseFlags(rest, ['mode']);
    if (flags.mode && !['normal', 'fast'].includes(flags.mode)) throw new Error('--mode must be normal or fast');
    let run = loadRun(projectDir);
    if (run && run.Status === 'DONE') {
      const old = path.join(projectDir, '.astack', 'ideation.old');
      fs.rmSync(old, { recursive: true, force: true });
      fs.renameSync(ideationDir(projectDir), old);
      run = null;
    }
    if (run) return { ok: true, lines: [`Resuming the open ideation run (${run.Mode} mode).`, ...describe(projectDir, run, registry)] };
    const mode = flags.mode || 'normal';
    const steps = pipelineFor(registry, mode).map(step => step.skill);
    fs.mkdirSync(ideationDir(projectDir), { recursive: true });
    setKV(path.join(ideationDir(projectDir), 'run.md'), {
      Status: 'OPEN', Mode: mode, Started: now(), Steps: steps.join(','), 'Blueprint Before': blueprintHash(projectDir)
    });
    logRow(projectDir, 'ideation', `ideation run started in ${mode} mode`, `steps: ${steps.join(', ')}`, '.astack/ideation/run.md', 'open');
    return { ok: true, lines: [`Started an ideation run (${mode} mode).`, ...describe(projectDir, loadRun(projectDir), registry)] };
  }

  const run = loadRun(projectDir);
  if (!run) {
    if (sub === 'verify') return { ok: true, lines: ['Handoff: no ideation run, so this is the small-fix route. Nothing to verify.', ...docsToRead(projectDir)] };
    throw new Error('No ideation run. Run: astack handoff start');
  }

  if (sub === 'next') return { ok: true, lines: describe(projectDir, run, registry) };

  if (sub === 'done' || sub === 'skip') {
    const skill = rest[0];
    const flags = parseFlags(rest.slice(1), ['artifact', 'decision', 'open', 'reason', 'design-doc'], ['external']);
    const step = currentStep(projectDir, run, registry);
    if (!run.steps.includes(skill)) throw new Error(`${skill} is not a step of this run. Steps: ${run.steps.join(', ')}`);
    if (!step) throw new Error(`${skill} is already recorded. Run: astack handoff finish`);
    if (step.skill !== skill) {
      const done = receipts(projectDir, run).find(entry => entry.skill === skill && entry.data);
      throw new Error(done ? `${skill} is already recorded` : `Cannot record ${skill} yet: ${step.skill} has no receipt. Do ${step.skill} first${step.optional ? ' or skip it with a reason' : ''}`);
    }
    const file = receiptFile(projectDir, run, skill);
    const header = { Skill: skill, Step: `${step.index} of ${run.steps.length}` };

    if (sub === 'skip') {
      if (!step.optional) throw new Error(`${skill} is required and cannot be skipped`);
      if (!flags.reason || !flags.reason.trim()) throw new Error('--reason is required to skip a step');
      setKV(file, { ...header, Status: 'SKIPPED', Reason: oneLine(flags.reason), Time: now() });
      logRow(projectDir, 'ideation', `${skill} skipped`, oneLine(flags.reason), '', 'SKIPPED');
      return { ok: true, lines: [`Recorded: ${skill} SKIPPED.`, ...describe(projectDir, run, registry)] };
    }

    const given = flags.artifact || (step.proof === 'blueprint' ? '.astack/blueprint.md' : '');
    if (!given) throw new Error(`--artifact is required. Expected ${hints[step.proof]}`);
    const artifact = artifactPath(projectDir, given, flags.external);
    if (step.proof === 'blueprint' && run['Blueprint Before'] && sha256(artifact.full) === run['Blueprint Before']) {
      throw new Error(`${skill} is not done: ${given} is the blueprint from before this ideation run. writing-plans must write the new blueprint first, then run handoff done again`);
    }
    let result;
    try {
      result = proofs[step.proof](read(artifact.full), step, { projectDir, run });
    } catch (error) {
      throw new Error(`${skill} is not done: ${error.message}`);
    }
    const values = {
      ...header,
      Status: result.status,
      Artifact: artifact.shown,
      'Artifact SHA256': artifactSha(artifact.full),
      Decision: oneLine(flags.decision || result.decision || `${skill} recorded`),
      Open: oneLine(flags.open || result.open),
      Time: now()
    };
    if (!artifact.inside) values.Location = 'external';
    if (flags['design-doc']) {
      const doc = artifactPath(projectDir, flags['design-doc'], flags.external);
      try {
        proofs['design-doc'](read(doc.full));
      } catch (error) {
        throw new Error(`${skill} is not done: ${error.message}`);
      }
      values['Design Doc'] = doc.shown;
    }
    setKV(file, values);
    logRow(projectDir, 'ideation', `${skill} ${result.status}: ${values.Decision}`, `${step.proof} proof passed`, artifact.shown, result.status);
    return { ok: true, lines: [`Recorded: ${skill} ${result.status}.`, ...describe(projectDir, run, registry)] };
  }

  if (sub === 'finish') {
    const pending = receipts(projectDir, run).filter(entry => !entry.data).map(entry => entry.skill);
    if (pending.length) throw new Error(`Cannot finish: no receipt for ${pending.join(', ')}`);
    const problems = checkReceipts(projectDir, run);
    if (problems.errors.length) throw new Error(`Cannot finish: ${problems.errors.join('; ')}`);
    const blueprint = path.join(projectDir, '.astack', 'blueprint.md');
    try {
      proofs.blueprint(exists(blueprint) ? read(blueprint) : '', null, { projectDir, run });
    } catch (error) {
      throw new Error(`Cannot finish: the blueprint no longer passes: ${error.message}`);
    }
    const open = receipts(projectDir, run).map(entry => entry.data.Open).filter(value => value && value !== 'None');
    const state = { 'Test Status': 'PENDING', 'Last Step': 'plan complete', 'Next Command': '/build' };
    if (open.length) state['Open Blockers'] = open.join('; ');
    setKV(path.join(projectDir, '.astack', 'STATE.md'), state);
    setKV(path.join(ideationDir(projectDir), 'run.md'), { Status: 'DONE', Finished: now() });
    logRow(projectDir, 'ideation', 'ideation finished', `${run.steps.length} steps have receipts`, '.astack/blueprint.md', 'DONE');
    return {
      ok: true,
      lines: [
        'Planning finished. STATE.md now has Test Status: PENDING, Last Step: plan complete, Next Command: /build.',
        ...receipts(projectDir, run).map(entry => `${entry.skill}: ${entry.data.Status}${entry.data.Open && entry.data.Open !== 'None' ? ` | open: ${entry.data.Open}` : ''}`)
      ]
    };
  }

  // verify: /build runs this first
  if (run.Status !== 'DONE') {
    return { ok: false, lines: ['Ideation is not finished.', ...describe(projectDir, run, registry), 'Run /plan to finish it.'] };
  }
  const problems = checkReceipts(projectDir, run);
  const lines = [...problems.errors.map(item => `Missing: ${item}`), ...problems.warnings.map(item => `Changed since ideation: ${item}`)];
  const blueprint = path.join(projectDir, '.astack', 'blueprint.md');
  if (exists(blueprint)) {
    const docs = sourceDocs(read(blueprint)) || [];
    for (const doc of docs.filter(item => !exists(resolveDoc(projectDir, item)))) {
      lines.push(`Missing: source doc ${doc} does not exist. A pasted mockup or spec is chat, not a file: save it under docs/designs/ and list that path in ## Source docs, or remove it`);
    }
  }
  lines.push(...docsToRead(projectDir));
  const failed = lines.some(line => line.startsWith('Missing'));
  lines.push(failed ? 'Handoff: verify FAILED.' : `Handoff: verified ${run.steps.length} steps.`);
  return { ok: !failed, lines };
}

// A missing artifact is an error. A changed one is only a warning, because people may edit docs after ideation.
function checkReceipts(projectDir, run) {
  const errors = [];
  const warnings = [];
  for (const entry of receipts(projectDir, run)) {
    const data = entry.data;
    if (!data || !data.Artifact) continue;
    const full = resolveDoc(projectDir, data.Artifact);
    if (!exists(full)) errors.push(`${entry.skill} artifact ${data.Artifact}`);
    else if (artifactSha(full) !== data['Artifact SHA256']) warnings.push(`${data.Artifact} (${entry.skill})`);
  }
  return { errors, warnings };
}

// ---- task gate for /build ----

// Hard TDD rule. Verify must fail before the change and pass after it. A refactor cannot go red, so it must pass before and after (a pin).
// A timeout (124) or a missing command (126, 127) is not a real failing test, so none of them counts as red.
const NOT_A_FAILURE = [124, 126, 127];

function proofKind(task) {
  return task.type === 'refactor' ? 'pin' : 'red';
}

function isRed(row, task) {
  const kind = proofKind(task);
  if (row.phase !== 'build' || row.decision !== `Task ${task.n} ${kind}` || row.evidence !== cell(task.verify)) return false;
  const found = /^exit (\d+)$/.exec(row.result);
  if (!found) return false;
  const code = Number(found[1]);
  return kind === 'pin' ? code === 0 : code !== 0 && !NOT_A_FAILURE.includes(code);
}

function redHelp(task) {
  return proofKind(task) === 'pin'
    ? `Run: astack task red ${task.n} --pin, before you change code. A refactor must pass its pin first.`
    : `Run: astack task red ${task.n}, before you change code. Verify must fail now and pass after your change. If no unit test can fail, write the closest executable check (a script or command) and point Verify at it.`;
}

function runCommand(projectDir, command, label) {
  const blocked = guard.inspect({ command });
  if (blocked) throw new Error(`Guard blocked the command of ${label}: ${blocked}`);
  const result = spawnSync(command, { shell: true, cwd: projectDir, encoding: 'utf8', timeout: 600000, windowsHide: true });
  const code = result.status === null ? 124 : result.status;
  const tail = `${result.stdout || ''}${result.stderr || ''}`.trim().split(/\r?\n/).slice(-15);
  return { code, tail };
}

function runVerify(projectDir, task) {
  if (!task.verify) throw new Error(`Task ${task.n} has no Verify command`);
  return runCommand(projectDir, task.verify, `Task ${task.n}`);
}

function loadBlueprint(projectDir) {
  const file = path.join(projectDir, '.astack', 'blueprint.md');
  if (!exists(file)) throw new Error('.astack/blueprint.md is missing');
  return { file, text: read(file), tasks: parseBlueprint(read(file)) };
}

// Task numbers restart in every blueprint, so only rows after the last ideation row can belong to the current one.
function buildRows(projectDir) {
  const rows = readLog(projectDir);
  return rows.slice(rows.map(row => row.phase).lastIndexOf('ideation') + 1);
}

function changedFiles(projectDir) {
  const result = spawnSync('git', ['status', '--porcelain=v1', '-z', '--untracked-files=all'], { cwd: projectDir, encoding: 'utf8', windowsHide: true });
  if (result.error || result.status !== 0) return null;
  const entries = result.stdout.split('\0').filter(Boolean);
  const files = [];
  for (let i = 0; i < entries.length; i += 1) {
    files.push(entries[i].slice(3));
    // A rename or copy is followed by its original path, which is not a separate change.
    if (/^[RC]/.test(entries[i])) i += 1;
  }
  return files.map(posix);
}

function covers(pattern, file) {
  const clean = posix(pattern).replace(/^\.\//, '');
  if (clean.endsWith('/')) return file.startsWith(clean);
  if (clean.includes('*')) {
    return new RegExp(`^${clean.split('*').map(part => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*')}$`).test(file);
  }
  return file === clean || file.startsWith(`${clean}/`);
}

function taskCommand(args, { projectDir }) {
  const [sub, number, ...flags] = args;
  if (!['red', 'done', 'verify', 'reads'].includes(sub)) throw new Error('Usage: astack task <red|done|verify|reads> [N] [--pin]');
  const { file, text, tasks } = loadBlueprint(projectDir);

  if (sub === 'verify') {
    const rows = buildRows(projectDir);
    const lines = [];
    const problems = [];
    for (const task of tasks.filter(item => item.done)) {
      const green = rows.findIndex(row => row.phase === 'build' && row.decision.startsWith(`Task ${task.n} done`) && row.result === 'exit 0');
      const red = rows.findIndex(row => isRed(row, task));
      if (green === -1) problems.push(`Task ${task.n} is checked but has no green run in .astack/decisions.tsv`);
      else if (red === -1 || red > green) problems.push(`Task ${task.n} is checked but has no ${proofKind(task) === 'pin' ? 'passing pin' : 'failing run'} before its green run. TDD is a hard rule`);
    }
    const allowed = [...tasks.flatMap(task => task.files), ...(sourceDocs(text) || []), '.astack/'];
    const changed = changedFiles(projectDir);
    if (changed === null) lines.push('Scope check skipped: this is not a Git repository.');
    else {
      const unplanned = changed.filter(item => !allowed.some(pattern => covers(pattern, item)));
      if (unplanned.length) problems.push(`Files changed outside every task's Files: ${unplanned.join(', ')}. Add each to a task with a logged reason, or revert it`);
    }
    const open = tasks.filter(task => !task.done).length;
    lines.push(`Tasks: ${tasks.length - open} done, ${open} open.`);
    lines.push(...problems);
    lines.push(problems.length ? 'Task verify FAILED.' : 'Task verify passed.');
    return { ok: !problems.length, lines };
  }

  if (sub === 'reads') {
    if (flags.length) throw new Error('Usage: astack task reads [N]');
    const taskNumber = number === undefined ? undefined : Number(number);
    if (taskNumber !== undefined && (!Number.isInteger(taskNumber) || taskNumber < 1)) {
      throw new Error('Usage: astack task reads [N]');
    }
    const count = recordReads(projectDir, taskNumber);
    const scope = taskNumber === undefined ? 'all tasks' : `Task ${taskNumber}`;
    return { ok: true, lines: [`Build: recorded ${count} source-doc read(s) for ${scope}. task red checks them.`] };
  }

  const task = tasks.find(item => item.n === Number(number));
  if (!task) throw new Error(`Task ${number} not found in the blueprint`);

  if (sub === 'red') {
    const missing = readProblems(projectDir, task);
    if (missing.length) return { ok: false, lines: missing };
    const pin = flags.includes('--pin');
    if (flags.some(flag => flag !== '--pin')) throw new Error(`Unexpected argument: ${flags.find(flag => flag !== '--pin')}`);
    if (pin !== (proofKind(task) === 'pin')) {
      throw new Error(proofKind(task) === 'pin'
        ? `Task ${task.n} is a refactor. Use: astack task red ${task.n} --pin`
        : `--pin is only for refactor tasks. Task ${task.n} is ${task.type}`);
    }
    const { code, tail } = runVerify(projectDir, task);
    logRow(projectDir, 'build', `Task ${task.n} ${proofKind(task)}`, pin ? 'behavior pinned green before the refactor' : 'failing test first, a hard rule', task.verify, `exit ${code}`);
    const valid = isRed(readLog(projectDir).pop(), task);
    const message = valid
      ? `Task ${task.n}: ${pin ? 'pin' : 'red'} recorded (exit ${code}).`
      : pin
        ? `Task ${task.n}: the pin failed (exit ${code}). The refactor needs a passing check first. Fix the check, then run it again.`
        : code === 0
          ? `Task ${task.n}: Verify already passes, so it does not prove the change. Write a check that fails first, point Verify at it, then run red again.`
          : `Task ${task.n}: exit ${code} is not a real failure (timeout or missing command). Fix the command, then run red again.`;
    return { ok: valid, lines: [...tail, message] };
  }

  if (task.done) return { ok: true, lines: [`Task ${task.n} is already checked.`] };
  if (!buildRows(projectDir).some(row => isRed(row, task))) {
    logRow(projectDir, 'build', `Task ${task.n} refused`, 'no failing run recorded before the change', task.verify, 'no red');
    return { ok: false, lines: [`Task ${task.n} cannot be checked: no ${proofKind(task) === 'pin' ? 'passing pin' : 'failing run'} is recorded for this Verify command.`, redHelp(task)] };
  }
  const { code, tail } = runVerify(projectDir, task);
  logRow(projectDir, 'build', `Task ${task.n} done: ${task.action}`.slice(0, 160), 'Verify command run by the task gate', task.verify, `exit ${code}`);
  if (code !== 0) return { ok: false, lines: [...tail, `Task ${task.n} stays open: Verify exited ${code}.`] };
  const lines = text.split('\n');
  lines[task.index] = lines[task.index].replace('- [ ]', '- [x]');
  fs.writeFileSync(file, lines.join('\n'));
  return { ok: true, lines: [...tail, `Task ${task.n} checked: Verify exited 0.`] };
}

// Gate commands that change state refuse to run while a concern is open. Read-only commands and the concern commands never do.
const MUTATES = {
  handoff: ['start', 'done', 'skip', 'finish'],
  task: ['red', 'done', 'reads'],
  test: ['start', 'run', 'note', 'unproven', 'add', 'scan', 'finish', 'route'],
  ship: ['start', 'docs', 'todos', 'audit', 'pr', 'approve', 'deliver', 'finish']
};

function run(command, args, context) {
  // Loaded here, not at the top, because these modules require this one.
  if (MUTATES[command] && MUTATES[command].includes(args[0])) require('./ask').assertNoOpen(context.projectDir);
  if (command === 'log') return logCommand(args, context);
  if (command === 'handoff') return handoffCommand(args, context);
  if (command === 'task') return taskCommand(args, context);
  if (command === 'test') return require('./testgate').run(args, context);
  if (command === 'ship') return require('./shipgate').run(args, context);
  if (['ask', 'decide', 'concerns'].includes(command)) return require('./ask').run(command, args, context);
  throw new Error(`Unknown flow command: ${command}`);
}

module.exports = {
  run, parseBlueprint, sourceDocs, logRow, readLog, proofs, covers, TYPES,
  parseKV, setKV, runCommand, changedFiles, resolveDoc, cell, sha256, now, posix, oneLine, taskCommand
};
