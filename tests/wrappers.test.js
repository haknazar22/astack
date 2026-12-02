'use strict';

// Fast checks for the text AI models read: the five wrappers and the global instruction block.
// Run alone with: node --test tests/wrappers.test.js

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');

const root = path.resolve(__dirname, '..');
const registry = require('../registry.json');
const wrappers = ['start', 'ideation', 'build', 'test', 'ship'];
const blockBudget = 220;
const beginMarker = '<!-- BEGIN ASTACK -->';
const endMarker = '<!-- END ASTACK -->';

const read = (...parts) => fs.readFileSync(path.join(root, ...parts), 'utf8');
const wrapperText = name => read('skills', name, 'SKILL.md');
const words = text => text.trim().split(/\s+/).length;

function markedBlock() {
  const text = read('AGENTS.md');
  const start = text.indexOf(beginMarker);
  const finish = text.indexOf(endMarker);
  assert.ok(start !== -1 && finish > start, 'AGENTS.md needs a BEGIN/END ASTACK block');
  return text.slice(start, finish + endMarker.length);
}

test('only the five wrappers exist, each with valid frontmatter and the same skeleton', () => {
  assert.deepEqual(fs.readdirSync(path.join(root, 'skills')).sort(), [...wrappers].sort());
  for (const wrapper of wrappers) {
    const text = wrapperText(wrapper);
    const meta = /^---\r?\nname: (.+)\r?\ndescription: (.+)\r?\n---\r?\n/.exec(text);
    assert.ok(meta, `/${wrapper} needs name and one-line description frontmatter`);
    assert.equal(meta[1], wrapper);
    assert.match(meta[2], /^Use /, `/${wrapper} description must say when to use it`);
    assert.doesNotMatch(meta[2], /:\s|\s#/, `/${wrapper} description must stay valid plain YAML`);
    assert.match(text, new RegExp(`^# /${wrapper}\\s*$`, 'm'), `/${wrapper} needs its title`);
    for (const heading of ['## Steps', '## Reply']) {
      assert.match(text, new RegExp(`^${heading}\\s*$`, 'm'), `/${wrapper} needs "${heading}"`);
    }
    assert.match(text, /^\/\/Next: /m, `/${wrapper} reply template must end with //Next:`);
    assert.doesNotMatch(text, /\$\(/, `/${wrapper} must not use bash-only command substitution`);
  }
});

test('the global block stays inside its word budget', () => {
  const count = words(markedBlock());
  assert.ok(count <= blockBudget, `global block has ${count} words; the budget is ${blockBudget}`);
});

test('every upstream path in a wrapper resolves through registry.json and belongs to that command', () => {
  for (const wrapper of wrappers) {
    const registered = registry.commandSkills[wrapper];
    const used = new Set();
    for (const [, sourceName, rest] of wrapperText(wrapper).matchAll(/~\/\.astack\/src\/([a-z0-9-]+)\/([^\s`)]+)/g)) {
      const source = registry.sources[sourceName];
      assert.ok(source, `/${wrapper} reads unknown source "${sourceName}"`);
      const providers = Object.entries(source.skills)
        .filter(([, paths]) => paths.some(candidate => {
          const dir = candidate === '.' ? '' : `${candidate}/`;
          return rest === `${dir}SKILL.md` || rest.startsWith(dir);
        }))
        .map(([name]) => name);
      assert.ok(providers.length, `/${wrapper} reads ${sourceName}/${rest}, but no registry path provides it`);
      const own = providers.filter(name => registered.includes(name));
      assert.ok(own.length, `/${wrapper} reads ${providers.join(' or ')}, which commandSkills.${wrapper} does not list`);
      own.forEach(name => used.add(name));
    }
    for (const skill of registered) {
      assert.ok(used.has(skill), `commandSkills.${wrapper} lists "${skill}", but /${wrapper} never reads it`);
    }
  }
});

test('/ship updates existing docs first, then applies technical-writing before unslop, and never bumps VERSION', () => {
  const ship = wrapperText('ship');
  const at = skill => ship.indexOf(`/${skill}/SKILL.md`);
  assert.ok(at('document-release') !== -1 && at('document-release') < at('technical-writing'));
  assert.ok(at('technical-writing') < at('unslop'));
  assert.ok(at('unslop') < at('careful'), 'docs must be written before the staged-file audit');
  assert.match(ship, /Never bump `VERSION`/);
  assert.match(ship, /Do not create doc pages/);
});

test('wrappers write the state values that the router and the next wrapper rely on', () => {
  const exits = {
    ideation: ['Test Status: PENDING', 'Next Command: /build'],
    build: ['Test Status: PENDING', 'Next Command: /test'],
    ship: ['Test Status: PENDING', 'Next Command: /start']
  };
  for (const [wrapper, phrases] of Object.entries(exits)) {
    for (const phrase of phrases) assert.ok(wrapperText(wrapper).includes(phrase), `/${wrapper} must write "${phrase}"`);
  }

  const test = wrapperText('test');
  const route = (status, next) => new RegExp(`\\|\\s*\`${status}\`\\s*\\|\\s*\`${next}\`\\s*\\|`);
  assert.match(test, route('PASS', '/ship'));
  assert.match(test, route('FAIL', '/build'));
  assert.match(test, route('FAIL', '/ideation'));
  assert.match(test, /- \[ \] \*\*Task N:\*\* Fix/, '/test must turn failures into unchecked blueprint tasks');
  assert.match(test, /blueprint\.old\.md/);
  assert.match(wrapperText('ship'), /blueprint\.done\.md/);

  const start = wrapperText('start');
  for (const command of ['/build', '/test', '/ship', '/ideation']) assert.ok(start.includes(`\`${command}\``), `/start must route to ${command}`);
});

test('a wrapper that stops on a missing precondition points at a different command that can proceed', () => {
  const stops = {};
  for (const wrapper of wrappers) {
    stops[wrapper] = [...wrapperText(wrapper).matchAll(/stop and reply `\/\/Next: (\/[a-z]+)`/g)].map(match => match[1]);
    for (const target of stops[wrapper]) {
      assert.ok(wrappers.includes(target.slice(1)), `/${wrapper} stops with unknown command ${target}`);
      assert.notEqual(target, `/${wrapper}`, `/${wrapper} must not send the user back to itself`);
    }
  }
  // /start never stops, so every chain of stops ends there. /build may also stop toward /ideation, because an unfinished
  // handoff or a false design premise can only be fixed by planning again. /ship only sends work to /build (open task)
  // or /test (no PASS), and each of those proceeds in exactly that state.
  assert.deepEqual(stops.start, []);
  for (const wrapper of ['ideation', 'test']) {
    assert.ok(stops[wrapper].length && stops[wrapper].every(target => target === '/start'), `/${wrapper} must stop toward /start`);
  }
  assert.ok(stops.build.includes('/start') && stops.build.every(target => ['/start', '/ideation'].includes(target)),
    '/build must stop toward /start or /ideation');
  assert.deepEqual([...new Set(stops.ship)].sort(), ['/build', '/test']);
});

test('every gate command a wrapper runs exists, and every task type is named by the gate, the blueprint template, and /build', () => {
  const { TYPES } = require('../bin/flow.js');
  const known = {
    handoff: ['start', 'next', 'done', 'skip', 'finish', 'verify'],
    task: ['red', 'done', 'verify', 'reads'],
    test: ['start', 'run', 'note', 'unproven', 'add', 'scan', 'finish', 'route', 'verify', 'status'],
    ship: ['start', 'docs', 'todos', 'audit', 'pr', 'approve', 'deliver', 'finish', 'status'],
    log: null, checkpoint: null, state: null, ask: null, decide: null, concerns: null
  };
  const used = new Set();
  for (const wrapper of wrappers) {
    for (const [, command, sub] of wrapperText(wrapper).matchAll(/astack\.js" ([a-z]+)(?: ([a-z-]+))?/g)) {
      assert.ok(command in known, `/${wrapper} runs unknown command "${command}"`);
      if (known[command] && !known[command].includes(sub)) assert.fail(`/${wrapper} runs "${command} ${sub}", which the gate does not have`);
      used.add(command);
    }
  }
  for (const command of ['handoff', 'task', 'test', 'ship', 'log']) assert.ok(used.has(command), `no wrapper runs "${command}"`);

  const typeList = `\`${TYPES.join('`, `')}\``.replace(/`, `(?=[^`]*`$)/, '`, or `');
  assert.ok(wrapperText('ideation').includes(typeList), `/ideation must list the task types as ${typeList}`);
  assert.ok(wrapperText('ideation').includes(`<${TYPES.join('|')}>`), 'the blueprint template must list the task types');
  for (const type of TYPES) assert.match(wrapperText('build'), new RegExp(`\\| \`${type}\` \\| \`[^\`]*playbooks/[a-z-]+\\.md\``), `/build needs a playbook row for ${type}`);
});

test('the ideation step table matches the pipelines in registry.json, in order', () => {
  const text = wrapperText('ideation');
  const rows = [...text.matchAll(/^\| `([a-z-]+)`(?: \(optional\))? \|/gm)].map(match => match[1]);
  assert.deepEqual(rows, registry.pipelines.ideation.normal.map(step => step.skill));
  assert.deepEqual(registry.pipelines.ideation.fast.map(step => step.skill)[0], 'autoplan');
  assert.ok(registry.commandSkills.start.includes('autoplan') && !registry.commandSkills.ideation.includes('autoplan'));
  assert.ok(wrapperText('start').includes('handoff start --mode fast'));
  for (const mode of Object.values(registry.pipelines.ideation)) {
    for (const step of mode) assert.ok(registry.sources && Object.values(registry.sources).some(source => step.skill in source.skills), `${step.skill} is not registered`);
  }
});

test('state fields documented for models are used by the wrappers', () => {
  const all = wrappers.map(wrapperText).join('\n');
  for (const field of ['Goal', 'Stack', 'Decisions', 'Open Blockers', 'Test Status', 'Last Step', 'Next Command']) {
    assert.ok(all.includes(field), `no wrapper mentions the STATE.md field "${field}"`);
  }
});

test('the global block routes each command through a self-filtering marker line', () => {
  const block = markedBlock();
  for (const wrapper of wrappers) {
    assert.match(block, new RegExp(`<!-- ASTACK_COMMAND:${wrapper} -->\\r?\\n- [^\\r\\n]*\`/${wrapper}\``),
      `the block needs a router line for /${wrapper}`);
  }
  for (const rule of [
    /Run the command the user names/,
    /asks for work \([^)]*continue[^)]*\)/,
    /Answer questions normally/,
    /Edit only files the task needs/,
    /Never delete tests, weaken assertions, or fake a pass/,
    /Never expose secrets or API keys/,
    /\.astack\/mistakes\.md/,
    /\/\/Next:/
  ]) assert.match(block, rule);

  // The outside-workflow rule rides on the /test line, so a --skip test install does not keep it.
  assert.match(block, /<!-- ASTACK_COMMAND:test -->\r?\n- [^\r\n]*outside a workflow[^\r\n]*Test Status: PENDING/);

  // Text outside the marker lines is installed for every selection, so it must never tell the model to run a command.
  const alwaysOn = block.replace(/^<!-- ASTACK_COMMAND:[a-z0-9-]+ -->\r?\n[^\r\n]*\r?\n?/gm, '');
  assert.doesNotMatch(alwaysOn, /\brun\s+`[/$]/i, 'always-on text must not say "run `/command`"');
});

test('TDD is stated as a hard rule in /build, /ideation, /start, and /test, and /build runs red before the worker and done after', () => {
  const build = wrapperText('build');
  assert.match(build, /TDD is a hard rule here/);
  assert.match(build, /pstack `tdd` says to skip a test when it is impractical\. This file wins/);
  const at = text => build.indexOf(text);
  assert.ok(at('task red <N>') !== -1 && at('task red <N>') < at('Delegate the code to a worker'), 'red must run before the worker writes code');
  assert.ok(at('Delegate the code to a worker') < at('task done <N>'));
  assert.match(build, /--pin/);
  assert.match(wrapperText('ideation'), /TDD is a hard rule in `\/build`: the `Verify:` command must fail before/);
  assert.match(wrapperText('start'), /a check that fails now and passes once the fix works/);
  assert.match(wrapperText('test'), /reproduce the failure: it fails now and passes once the fix works/);
});

test('/test never edits code, lets the gate write the verdict, uses the report-only qa, and /ship refuses a stale or unproven PASS', () => {
  const text = wrapperText('test');
  assert.match(text, /You never edit code in `\/test`/);
  assert.match(text, /`astack test` runs the checks, records each result, and writes `Test Status` itself/);
  assert.ok(text.includes('/qa-only/SKILL.md'), '/test must read qa-only');
  assert.ok(!text.includes('/gstack/qa/SKILL.md'), '/test must not read the qa that fixes and commits');
  assert.ok(!text.includes('systematic-debugging'), 'debugging belongs to /build');
  assert.match(text, /Do not use gstack `qa` here, because it fixes bugs and commits them/);
  for (const sub of ['start', 'run', 'note', 'unproven', 'add', 'scan', 'finish', 'route', 'status']) {
    assert.ok(text.includes(`test ${sub}`), `/test must name "test ${sub}"`);
  }
  // The gate decides the start of the run, so the model cannot skip the check of the build.
  assert.ok(text.indexOf('test start') < text.indexOf('test finish'));
  assert.match(text, /npm install -g agent-browser/);
  assert.match(text, /ask the user first, because that skill writes a new skill folder into the repo/);

  const ship = wrapperText('ship');
  assert.match(ship, /stop and reply `\/\/Next: \/build`/);
  assert.match(ship, /stop and reply `\/\/Next: \/test`/);
  assert.ok(ship.indexOf('ship start') < ship.indexOf('document-release/SKILL.md'), 'the preflight (which runs test verify) must come before any doc work');
  assert.match(ship, /`test verify`/, '/ship must say that the preflight checks the code did not change after /test');
  assert.match(ship, /An approval covers only the exact change the user saw/);
  assert.match(ship, /\.astack\/test\//);
});

test('/ship runs every gate step in order, and the order matches the gate in bin/shipgate.js', () => {
  const ship = wrapperText('ship');
  const steps = ['ship start', 'ship docs', 'ship todos', 'ship audit', 'ship pr', 'ship approve', 'ship deliver', 'ship finish'];
  const at = steps.map(step => ship.indexOf(`astack.js" ${step}`));
  at.forEach((index, i) => assert.ok(index !== -1, `/ship must run "${steps[i]}"`));
  assert.deepEqual([...at].sort((a, b) => a - b), at, '/ship must run its gate steps in order');
  // The wrapper reads the skill that owns each step before the gate command that proves it.
  const read = skill => ship.indexOf(`/${skill}/SKILL.md`);
  assert.ok(read('document-release') < at[1] && read('unslop') < at[1], 'docs: read document-release, technical-writing, and unslop first');
  assert.ok(read('careful') < at[3], 'audit: read careful first');
  assert.ok(ship.indexOf('poteto-mode/worker.md') < at[4], 'pr: read worker.md first');
  assert.ok(ship.indexOf('gstack/ship/SKILL.md') > at[6] && ship.indexOf('gstack/ship/SKILL.md') < at[7], 'finish: open the PR with gstack ship after deliver');
});

test('every wrapper raises decision briefs through the ask gate: 3 options, a recommendation, one concern at a time', () => {
  for (const wrapper of wrappers) {
    const text = wrapperText(wrapper);
    assert.match(text, /^## Decision briefs\s*$/m, `/${wrapper} needs "## Decision briefs"`);
    assert.ok(text.includes(`astack.js" ask --skill ${wrapper} `), `/${wrapper} must run ask as its own skill`);
    assert.match(text, /astack\.js" decide <id> --choice <a\|b\|c> --reply/, `/${wrapper} must record the answer with decide`);
    assert.match(text, /fix it silently/, `/${wrapper} must auto-fix mechanical issues`);
    assert.match(text, /Ask one concern at a time\. Always give exactly 3 options and a recommendation\. Never ask an open question\./);
    assert.doesNotMatch(text, /ask in plain chat/, `/${wrapper} must not bypass the brief for AskUserQuestion`);
  }
  assert.match(wrapperText('ship'), /`\.astack\/concerns\.tsv` \(if it exists\) to `\.astack\/concerns\.done\.tsv`/, '/ship must archive concerns so an old answer never leaks into the next cycle');
});

test('instructions never point users at the unrelated npm package named astack', () => {
  const files = [
    'README.md', 'CONTRIBUTING.md', 'AGENTS.md', 'install.sh', 'install.ps1', 'bin/cli.js', 'bin/guard.js',
    ...wrappers.map(wrapper => `skills/${wrapper}/SKILL.md`)
  ];
  for (const file of files) {
    assert.doesNotMatch(read(file), /\bnpx\s+(?:--yes\s+|-y\s+)?astack\b/, `${file} must use npx github:haknazar22/astack`);
  }
});
