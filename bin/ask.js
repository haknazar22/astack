'use strict';

// Concerns. A skill never guesses at a risk, a conflict, or a choice with real trade-offs. It opens a concern with exactly
// three options, shows the brief to the user, and stops. Gate commands refuse to run while a concern is open, so work
// cannot continue until `decide` records the answer. The reply is stored as the user's own words. astack cannot prove who typed it.
// The brief follows gstack's decision brief: a D<N> title, the issue, the stakes, a recommendation, and lettered options.

const fs = require('fs');
const path = require('path');
const flow = require('./flow');

const { logRow, now } = flow;
const exists = file => fs.existsSync(file);
const COLS = ['id', 'ts', 'skill', 'key', 'title', 'why', 'stakes', 'a', 'b', 'c', 'rec', 'because', 'actions', 'data', 'status', 'choice', 'action', 'reply'];
const LETTERS = ['a', 'b', 'c'];
const LIMITS = { title: 90, why: 320, stakes: 200, because: 160, option: 140, reply: 500 };
const clean = text => String(text).replace(/[\t\r\n]+/g, ' ').trim();
const concernsFile = dir => path.join(dir, '.astack', 'concerns.tsv');
const cli = `node "${path.join(__dirname, 'astack.js')}"`;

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

function load(dir) {
  if (!exists(concernsFile(dir))) return [];
  return fs.readFileSync(concernsFile(dir), 'utf8').split(/\r?\n/).slice(1).filter(Boolean).map(line => {
    const cells = line.split('\t');
    return Object.fromEntries(COLS.map((name, index) => [name, cells[index] || '']));
  });
}

function save(dir, rows) {
  fs.mkdirSync(path.dirname(concernsFile(dir)), { recursive: true });
  const body = rows.map(row => COLS.map(name => clean(row[name] || '')).join('\t'));
  fs.writeFileSync(concernsFile(dir), `${[COLS.join('\t'), ...body].join('\n')}\n`);
}

function brief(row) {
  const options = LETTERS.map(letter => `${letter.toUpperCase()}) ${row[letter]}${row.rec === letter ? ' (recommended)' : ''}`);
  return [
    `${row.id} — ${row.title}`,
    row.why,
    `Stakes if we pick wrong: ${row.stakes}`,
    `Recommendation: ${row.rec.toUpperCase()} because ${row.because}`,
    ...options,
    'Reply with A, B, or C.'
  ];
}

function instructions(row) {
  return [
    '---',
    'Send the brief above to the user as it is, then stop. Do not go on until the user replies.',
    `Then run: ${cli} decide ${row.id} --choice <a|b|c> --reply "<the user's own words>"`
  ];
}

// Opens a concern. A concern with the same non-empty key is never asked twice: its open or resolved row is returned.
function raise(dir, spec) {
  const rows = load(dir);
  if (spec.key) {
    const same = [...rows].reverse().find(row => row.key === spec.key);
    if (same) return { row: same, isNew: false };
  }
  const checks = [['title', spec.title, LIMITS.title], ['why', spec.why, LIMITS.why], ['stakes', spec.stakes, LIMITS.stakes], ['because', spec.because, LIMITS.because]];
  for (const [name, value, limit] of checks) {
    if (!value || !clean(value)) throw new Error(`A concern needs --${name}`);
    if (clean(value).length > limit) throw new Error(`--${name} is too long (${clean(value).length} characters, the limit is ${limit}). Keep a concern concise`);
  }
  const options = LETTERS.map(letter => clean((spec.options || {})[letter] || ''));
  options.forEach((text, index) => {
    if (!text) throw new Error(`A concern needs exactly three options. --${LETTERS[index]} is missing`);
    if (text.length > LIMITS.option) throw new Error(`--${LETTERS[index]} is too long (${text.length} characters, the limit is ${LIMITS.option})`);
  });
  if (new Set(options.map(text => text.toLowerCase())).size !== 3) throw new Error('The three options must be different');
  if (!LETTERS.includes(spec.rec)) throw new Error('--rec must be a, b, or c. Always give a recommendation');
  const row = {
    id: `D${rows.length + 1}`, ts: now(), skill: spec.skill || 'astack', key: spec.key || '', title: clean(spec.title), why: clean(spec.why),
    stakes: clean(spec.stakes), a: options[0], b: options[1], c: options[2], rec: spec.rec, because: clean(spec.because),
    actions: LETTERS.map(letter => (spec.actions || {})[letter] || '').join('|'), data: spec.data || '', status: 'open', choice: '', action: '', reply: ''
  };
  rows.push(row);
  save(dir, rows);
  logRow(dir, row.skill, `${row.id} asked: ${row.title}`, row.why, '.astack/concerns.tsv', 'open');
  return { row, isNew: true };
}

function openConcerns(dir) {
  return load(dir).filter(row => row.status === 'open');
}

function assertNoOpen(dir) {
  const [first] = openConcerns(dir);
  if (!first) return;
  throw new Error(`Concern ${first.id} is open: ${first.title}. Send its brief to the user and wait for the reply, then run: ${cli} decide ${first.id} --choice <a|b|c> --reply "<the user's own words>"`);
}

// The latest answered concern for a key, or null. `action` is the machine meaning of the chosen letter.
function choiceFor(dir, key) {
  const row = [...load(dir)].reverse().find(item => item.key === key && item.status === 'resolved');
  return row ? { row, choice: row.choice, action: row.action } : null;
}

// Lets the user reconsider after an answer that stopped the run: earlier answers for a key prefix stop matching, so the concern is asked again.
function supersede(dir, prefix) {
  const rows = load(dir);
  for (const row of rows) {
    if (row.key.startsWith(prefix) && row.status === 'resolved' && ['stop', 'add-remote', 'branch'].includes(row.action)) row.key = `${row.key}#${row.id}`;
  }
  save(dir, rows);
}

function askCommand(dir, args) {
  if (!args.length) {
    return {
      ok: true,
      lines: [
        `Usage: ${cli} ask --skill <command> --key <topic> --title "<concern>" --why "<the concern and the file or line it affects>" --stakes "<what breaks if we pick wrong>" --a "<option>. Trade-off: <cost>" --b "<option>. Trade-off: <cost>" --c "<option>. Trade-off: <cost>" --rec <a|b|c> --because "<why>"`,
        `Limits: title ${LIMITS.title}, why ${LIMITS.why}, stakes ${LIMITS.stakes}, because ${LIMITS.because}, each option ${LIMITS.option} characters.`,
        'Send the brief it prints to the user as it is, then stop. Ask one concern at a time, always with exactly 3 options and a recommendation, never an open question.',
        `Then run: ${cli} decide <id> --choice <a|b|c> --reply "<the user's own words>"`
      ]
    };
  }
  const flags = parseFlags(args, ['skill', 'title', 'why', 'stakes', 'a', 'b', 'c', 'rec', 'because', 'key']);
  const { row } = raise(dir, {
    skill: flags.skill, key: flags.key, title: flags.title, why: flags.why, stakes: flags.stakes, because: flags.because,
    options: { a: flags.a, b: flags.b, c: flags.c }, rec: (flags.rec || '').toLowerCase()
  });
  return { ok: true, lines: row.status === 'open' ? [...brief(row), ...instructions(row)] : [`${row.id} was already answered: ${row.choice.toUpperCase()}) ${row[row.choice]}.`] };
}

function decideCommand(dir, args) {
  const id = args[0];
  const flags = parseFlags(args.slice(1), ['choice', 'reply']);
  if (!id || !flags.choice || !flags.reply || !clean(flags.reply)) {
    throw new Error('Usage: astack decide <id> --choice <a|b|c> --reply "<the user\'s own words>"');
  }
  const choice = flags.choice.toLowerCase();
  if (!LETTERS.includes(choice)) throw new Error('--choice must be a, b, or c');
  if (clean(flags.reply).length > LIMITS.reply) throw new Error(`--reply is too long (the limit is ${LIMITS.reply} characters). Quote the user's decision only`);
  const rows = load(dir);
  const row = rows.find(item => item.id === id.toUpperCase());
  if (!row) throw new Error(`Unknown concern: ${id}`);
  if (row.status !== 'open') throw new Error(`${row.id} was already answered: ${row.choice.toUpperCase()}) ${row[row.choice]}`);
  row.status = 'resolved';
  row.choice = choice;
  row.action = row.actions.split('|')[LETTERS.indexOf(choice)] || '';
  row.reply = clean(flags.reply);
  save(dir, rows);
  logRow(dir, row.skill, `${row.id} ${row.title}: ${choice.toUpperCase()}) ${row[choice]}`.slice(0, 200), `user replied: ${row.reply}`, '.astack/concerns.tsv', `chose ${choice.toUpperCase()}`);
  return { ok: true, lines: [`Decided: ${row.id} is ${choice.toUpperCase()}) ${row[choice]}.`, `Continue with option ${choice.toUpperCase()}.${row.action ? ` (action: ${row.action})` : ''}`] };
}

function listCommand(dir) {
  const rows = load(dir);
  if (!rows.length) return { ok: true, lines: ['No concerns.'] };
  return {
    ok: true,
    lines: rows.map(row => `${row.id} [${row.status}] ${row.title}${row.status === 'resolved' ? ` -> ${row.choice.toUpperCase()}) ${row[row.choice]}` : ''}`)
  };
}

function run(command, args, { projectDir }) {
  if (command === 'ask') return askCommand(projectDir, args);
  if (command === 'decide') return decideCommand(projectDir, args);
  if (command === 'concerns') return listCommand(projectDir);
  throw new Error(`Unknown concern command: ${command}`);
}

module.exports = { run, raise, brief, instructions, openConcerns, assertNoOpen, choiceFor, load, supersede };
