'use strict';

// Fast checks for the text AI models read: the wrappers and the global instruction block.
// Run alone with: node --test tests/wrappers.test.js

const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');

const root = path.resolve(__dirname, '..');
const registry = require('../registry.json');
const wrappers = ['plan', 'build', 'test', 'ship'];
const blockBudget = 220;
const wrapperLineBudget = 60;
const wrapperWordBudget = 700;
const totalLineBudget = 180;
const lensRowBudget = 8;
const beginMarker = '<!-- BEGIN ASTACK -->';
const endMarker = '<!-- END ASTACK -->';

const read = (...parts) => fs.readFileSync(path.join(root, ...parts), 'utf8');
const wrapperText = name => read('skills', name, 'SKILL.md');
const words = text => text.trim().split(/\s+/).length;
const lines = text => text.trimEnd().split(/\r?\n/).length;

function markedBlock() {
  const text = read('AGENTS.md');
  const start = text.indexOf(beginMarker);
  const finish = text.indexOf(endMarker);
  assert.ok(start !== -1 && finish > start, 'AGENTS.md needs a BEGIN/END ASTACK block');
  return text.slice(start, finish + endMarker.length);
}

// Every upstream skill path a wrapper names: full `~/.astack/src/...` paths, plus `source/path` cells in its tables.
function upstreamPaths(text) {
  const found = [...text.matchAll(/~\/\.astack\/src\/([a-z0-9-]+)\/([^\s`)]+)/g)].map(match => [match[1], match[2]]);
  for (const row of text.split(/\r?\n/).filter(line => line.startsWith('|'))) {
    for (const [, source, rest] of row.matchAll(/`([a-z0-9-]+)\/([^\s`)]+)`/g)) {
      if (source in registry.sources) found.push([source, rest]);
    }
  }
  return found;
}

test('only the wrappers exist, each with valid frontmatter and the same skeleton', () => {
  assert.deepEqual(fs.readdirSync(path.join(root, 'skills')).sort(), [...wrappers].sort());
  for (const wrapper of wrappers) {
    const text = wrapperText(wrapper);
    const meta = /^---\r?\nname: (.+)\r?\ndescription: (.+)\r?\n---\r?\n/.exec(text);
    assert.ok(meta, `/${wrapper} needs name and one-line description frontmatter`);
    assert.equal(meta[1], wrapper);
    assert.match(meta[2], /^Use /, `/${wrapper} description must say when to use it`);
    assert.doesNotMatch(meta[2], /:\s|\s#/, `/${wrapper} description must stay valid plain YAML`);
    assert.match(text, new RegExp(`^# /${wrapper}\\s*$`, 'm'), `/${wrapper} needs its title`);
    assert.match(text, /^Goal: /m, `/${wrapper} needs a one-line Goal`);
    for (const heading of ['## Steps', '## Reply']) {
      assert.match(text, new RegExp(`^${heading}\\s*$`, 'm'), `/${wrapper} needs "${heading}"`);
    }
    assert.match(text, /^\/\/Next: /m, `/${wrapper} reply template must end with //Next:`);
    assert.doesNotMatch(text, /\$\(/, `/${wrapper} must not use bash-only command substitution`);
  }
});

test('wrappers stay inside the line, word, step, and lens budgets', () => {
  let total = 0;
  for (const wrapper of wrappers) {
    const text = wrapperText(wrapper);
    total += lines(text);
    assert.ok(lines(text) <= wrapperLineBudget, `/${wrapper} has ${lines(text)} lines; the budget is ${wrapperLineBudget}`);
    assert.ok(words(text) <= wrapperWordBudget, `/${wrapper} has ${words(text)} words; the budget is ${wrapperWordBudget}`);
    const steps = (text.split(/^## Steps\s*$/m)[1] || '').split(/^## /m)[0].match(/^\d+\. /gm) || [];
    assert.ok(steps.length <= 8, `/${wrapper} has ${steps.length} steps; the budget is 8`);
    const rows = text.split(/\r?\n/).filter(line => line.startsWith('|')).length;
    assert.ok(rows === 0 || rows - 2 <= lensRowBudget, `/${wrapper} has ${rows - 2} lens rows; the budget is ${lensRowBudget}`);
  }
  assert.ok(total <= totalLineBudget, `wrappers have ${total} lines in total; the budget is ${totalLineBudget}`);
});

test('the global block stays inside its word budget', () => {
  const count = words(markedBlock());
  assert.ok(count <= blockBudget, `global block has ${count} words; the budget is ${blockBudget}`);
});

test('every upstream path in a wrapper resolves through registry.json, and every registered skill is reachable', () => {
  assert.deepEqual(Object.keys(registry.commandSkills).sort(), [...wrappers].sort());
  const principles = Object.keys(registry.principles);
  for (const wrapper of wrappers) {
    const registered = registry.commandSkills[wrapper];
    const used = new Set();
    for (const [sourceName, rest] of upstreamPaths(wrapperText(wrapper))) {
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
      // A pstack principle is reachable through the registry `principles` map, which /build points at.
      if (principles.includes(skill) && wrapper === 'build') continue;
      assert.ok(used.has(skill), `commandSkills.${wrapper} lists "${skill}", but /${wrapper} never reads it`);
    }
  }
});

test('the principles map in registry.json covers every registered principle, and /build points at it', () => {
  const registered = registry.commandSkills.build.filter(skill => skill.startsWith('principle-'));
  assert.deepEqual(Object.keys(registry.principles).sort(), [...registered].sort());
  const pstack = registry.sources.pstack.skills;
  for (const [name, trigger] of Object.entries(registry.principles)) {
    assert.ok(pstack[name], `principle ${name} must be a registered pstack skill`);
    assert.ok(trigger.trim().length > 0, `principle ${name} needs a trigger`);
  }
  const build = wrapperText('build');
  assert.match(build, /`principles` in `~\/\.astack\/pkg\/registry\.json`/);
  for (const name of ['principle-laziness-protocol', 'principle-prove-it-works', 'principle-test-behavior-not-implementation']) {
    assert.doesNotMatch(registry.principles[name], /^always on:/, `${name} must not load on every build`);
  }
});

test('/ship updates existing docs first, then applies technical-writing before unslop, and never bumps VERSION', () => {
  const ship = wrapperText('ship');
  const at = skill => ship.indexOf(`/${skill}/SKILL.md`);
  assert.ok(at('document-release') !== -1 && at('document-release') < at('technical-writing'));
  assert.ok(at('technical-writing') < at('unslop'));
  assert.ok(at('unslop') < at('careful'), 'docs must be written before the staged-file audit');
  assert.match(ship, /Never bump `VERSION`/);
  assert.match(ship, /do not create doc pages/);
});

test('wrappers write or route the state values that the router relies on', () => {
  const plan = wrapperText('plan');
  for (const phrase of ['Test Status: PENDING', 'Last Step: plan complete', 'Next Command: /build']) {
    assert.ok(plan.includes(phrase), `/plan must write "${phrase}"`);
  }
  for (const lane of ['fix', 'fast', 'full']) assert.match(plan, new RegExp(`\`${lane}\``), `/plan must name the ${lane} lane`);

  // /build leaves the verdict to the gate: PASS goes to /ship, anything else goes back to /build or on to /plan.
  const build = wrapperText('build');
  assert.match(build, /`test finish`/);
  assert.match(build, /`PASS` then `\/ship`, else `\/build`/);
  assert.match(build, /test finish --replan/);
  assert.match(build, /test route build/);
  assert.match(build, /add one unchecked fix task each to the blueprint \(its `Verify:` must fail now\)/);

  const block = markedBlock();
  assert.doesNotMatch(block, /Next Command/, 'the router must depend on STATE.md facts, not on stored command names');
  for (const wrapper of ['plan', 'build', 'ship', 'test']) assert.match(block, new RegExp(`\`/${wrapper}\``));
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
  // /plan never stops, so every chain of stops ends there. /build and /test stop toward /plan: a missing blueprint or an
  // unfinished handoff can only be fixed by planning. /ship sends open tasks, a missing PASS, and changed code to /build.
  assert.deepEqual(stops.plan, []);
  for (const wrapper of ['build', 'test']) {
    assert.ok(stops[wrapper].length && stops[wrapper].every(target => target === '/plan'), `/${wrapper} must stop toward /plan`);
  }
  assert.deepEqual([...new Set(stops.ship)], ['/build']);
});

test('every gate command a wrapper runs exists, and every task type is named by the gate, /plan, and /build', () => {
  const { TYPES } = require('../bin/flow.js');
  const known = {
    handoff: ['start', 'next', 'done', 'skip', 'finish', 'verify'],
    task: ['red', 'done', 'verify', 'reads'],
    test: ['start', 'run', 'note', 'unproven', 'add', 'scan', 'finish', 'route', 'verify', 'status'],
    ship: ['start', 'docs', 'todos', 'audit', 'pr', 'approve', 'deliver', 'finish', 'status'],
    log: null, checkpoint: null, state: null, ask: null, decide: null, concerns: null
  };
  const used = new Set();
  const gateCommand = /`(?:node "[^"]*astack\.js" )?(handoff|task|test|ship|log|ask|decide|checkpoint|state)(?: ([a-z-]+))?/g;
  for (const wrapper of wrappers) {
    for (const [, command, sub] of wrapperText(wrapper).matchAll(gateCommand)) {
      if (sub && known[command] && !known[command].includes(sub)) assert.fail(`/${wrapper} runs "${command} ${sub}", which the gate does not have`);
      used.add(command);
    }
  }
  for (const command of ['handoff', 'task', 'test', 'ship', 'log', 'ask', 'checkpoint', 'state']) assert.ok(used.has(command), `no wrapper runs "${command}"`);

  assert.ok(wrapperText('plan').includes(`<${TYPES.join('|')}>`), 'the blueprint format in /plan must list the task types');
  const build = wrapperText('build');
  assert.ok(build.includes(`\`Type:\` ${TYPES.join(', ')}`), '/build must name every task type for its playbook');
  assert.ok(build.includes('playbooks/<feature|bug-fix|refactoring|perf-issue|visual-parity>.md'));
});

test('the /plan step table matches the pipelines in registry.json, in order', () => {
  const text = wrapperText('plan');
  const rows = [...text.matchAll(/^\| `([a-z-]+)`(?: \((?:optional|fast only)\))? \|/gm)].map(match => match[1]);
  assert.deepEqual(rows, ['autoplan', ...registry.pipelines.ideation.normal.map(step => step.skill)]);
  assert.deepEqual(registry.pipelines.ideation.fast.map(step => step.skill)[0], 'autoplan');
  assert.ok(registry.commandSkills.plan.includes('autoplan'));
  assert.ok(text.includes('--mode fast'));
  for (const mode of Object.values(registry.pipelines.ideation)) {
    for (const step of mode) assert.ok(Object.values(registry.sources).some(source => step.skill in source.skills), `${step.skill} is not registered`);
  }
});

test('state fields documented for models are used by the wrappers', () => {
  const all = wrappers.map(wrapperText).join('\n');
  for (const field of ['Goal', 'Stack', 'Decisions', 'Open Blockers', 'Test Status', 'Last Step', 'Next Command']) {
    assert.ok(all.includes(field), `no wrapper mentions the STATE.md field "${field}"`);
  }
});

test('the global block routes each command through a self-filtering marker line, from STATE.md alone', () => {
  const block = markedBlock();
  for (const wrapper of wrappers) {
    assert.match(block, new RegExp(`<!-- ASTACK_COMMAND:${wrapper} -->\\r?\\n- [^\\r\\n]*\`/${wrapper}\``),
      `the block needs a router line for /${wrapper}`);
  }
  assert.match(block, /<!-- ASTACK_COMMAND:plan -->\r?\n- [^\r\n]*STATE\.md[^\r\n]*blueprint\.md[^\r\n]*is missing/);
  assert.match(block, /<!-- ASTACK_COMMAND:build -->\r?\n- [^\r\n]*`- \[ \]` task[^\r\n]*`Test Status` is not `PASS`/);
  for (const rule of [
    /Run any named command, installed skill, or available subagent first/,
    /unnamed work \([^)]*continue[^)]*\)/,
    /Answer questions normally/,
    /Edit only files the task needs/,
    /Never delete tests, weaken assertions, or fake a pass/,
    /Never expose secrets or API keys/,
    /\.astack\/mistakes\.md/,
    /\/\/Next:/,
    /runs another installed skill directly, do it, then update `Last Step`[^\r\n]*`Test Status: PENDING` if code changed/
  ]) assert.match(block, rule);

  // The outside-workflow rule rides on the /build line, so a --skip build install does not keep it.
  assert.match(block, /<!-- ASTACK_COMMAND:build -->\r?\n- [^\r\n]*outside a workflow[^\r\n]*Test Status: PENDING/);

  // Text outside the marker lines is installed for every selection, so it must never tell the model to run a command.
  const alwaysOn = block.replace(/^<!-- ASTACK_COMMAND:[a-z0-9-]+ -->\r?\n[^\r\n]*\r?\n?/gm, '');
  assert.doesNotMatch(alwaysOn, /\brun\s+`[/$]/i, 'always-on text must not say "run `/command`"');
});

test('explicit individual skills and subagents take priority over automatic command routing', () => {
  const block = markedBlock();
  const explicitSelection = block.indexOf('Run any named command, installed skill, or available subagent first.');
  const automaticRouting = block.indexOf('For unnamed work');
  assert.notEqual(explicitSelection, -1, 'the block must honor explicit skill or subagent selection');
  assert.ok(automaticRouting !== -1 && explicitSelection < automaticRouting, 'explicit selection must precede automatic routing');
});

test('TDD is a hard rule in /build and /plan, and /build runs red before the worker and done after', () => {
  const build = wrapperText('build');
  assert.match(build, /TDD is a hard rule, even where pstack `tdd` allows skipping: no task is checked without a recorded failing run/);
  assert.match(build, /For each open task, read only its `Read:` lines/);
  assert.match(build, /task reads <N>/);
  assert.match(wrapperText('plan'), /`## Source docs` lists task-used docs only/);
  const at = text => build.indexOf(text);
  assert.ok(at('task red <N>') !== -1 && at('task red <N>') < at('Brief a worker'), 'red must run before the worker writes code');
  assert.ok(at('Brief a worker') < at('task done <N>'));
  assert.match(build, /--pin/);
  assert.match(wrapperText('plan'), /TDD is a hard rule in `\/build`: `Verify:` must fail before the change/);
});

test('/build verifies without editing code, lets the gate write the verdict, uses the report-only qa, and /ship refuses a stale PASS', () => {
  const build = wrapperText('build');
  assert.ok(build.includes('/qa-only/SKILL.md'), '/build must read qa-only');
  assert.ok(!build.includes('/gstack/qa/SKILL.md'), '/build must not read the qa that fixes and commits');
  assert.ok(!build.includes('systematic-debugging'));
  assert.match(build, /never gstack `qa`, which commits/);
  for (const sub of ['start', 'run', 'note', 'unproven', 'add', 'scan', 'finish', 'route']) {
    assert.ok(build.includes(`test ${sub}`), `/build must name "test ${sub}"`);
  }
  assert.ok(build.indexOf('`test start`') < build.indexOf('`test finish`'), 'the gate opens the run before it closes it');
  assert.ok(build.indexOf('checkpoint') < build.indexOf('task red <N>'), 'the checkpoint comes before any code changes');
  assert.match(build, /no `verify-\*` skill \(ask first\)/);

  const alias = wrapperText('test');
  assert.match(alias, /never edit code/i);
  assert.match(alias, /only its steps 5 to 7/);
  assert.ok(!/~\/\.astack\/src\//.test(alias), 'the /test alias reads no upstream skill itself');

  const ship = wrapperText('ship');
  assert.match(ship, /stop and reply `\/\/Next: \/build`/);
  assert.ok(ship.indexOf('ship start') < ship.indexOf('document-release/SKILL.md'), 'the preflight must come before any doc work');
  assert.match(ship, /did not change after the checks/);
  assert.match(ship, /An approval covers only the exact change the user saw/);
});

test('/ship runs every gate step in order, and the order matches the gate in bin/shipgate.js', () => {
  const ship = wrapperText('ship');
  const steps = ['ship start', 'ship docs', 'ship todos', 'ship audit', 'ship pr', 'ship approve', 'ship deliver'];
  const at = steps.map(step => ship.indexOf(step));
  at.forEach((index, i) => assert.ok(index !== -1, `/ship must run "${steps[i]}"`));
  at.push(ship.lastIndexOf('ship finish'));
  assert.ok(at[7] > at[6], '/ship must finish after deliver');
  assert.deepEqual([...at].sort((a, b) => a - b), at, '/ship must run its gate steps in order');
  // The wrapper reads the skill that owns each step before the gate command that proves it.
  const read = skill => ship.indexOf(`/${skill}/SKILL.md`);
  assert.ok(read('document-release') < at[1] && read('unslop') < at[1], 'docs: read document-release, technical-writing, and unslop first');
  assert.ok(read('careful') < at[3], 'audit: read careful first');
  assert.ok(ship.indexOf('poteto-mode/worker.md') < at[4], 'pr: read worker.md first');
  assert.ok(ship.indexOf('gstack/ship/SKILL.md') > at[6] && ship.indexOf('gstack/ship/SKILL.md') < at[7], 'finish: open the PR with gstack ship after deliver');
  assert.match(ship, /never `--tags` or `--force`/);
});

test('/plan, /build, and /ship raise decision briefs through the ask gate once, and fix mechanical slips silently', () => {
  for (const wrapper of ['plan', 'build', 'ship']) {
    const text = wrapperText(wrapper);
    assert.doesNotMatch(text, /^## Decision briefs\s*$/m, `/${wrapper} must not repeat the shared protocol`);
    assert.match(text, /astack\.js" ask`? \(no arguments shows the 3-option format\)|astack\.js" ask` with no arguments for the 3-option format/, `/${wrapper} must point at the ask format`);
    assert.match(text, /decide/, `/${wrapper} must record the answer with decide`);
    assert.match(text, /[Ff]ix mechanical slips silently/, `/${wrapper} must auto-fix mechanical issues`);
    assert.doesNotMatch(text, /ask in plain chat/, `/${wrapper} must not bypass the brief for AskUserQuestion`);
  }
});

test('every wrapper tells the model what to do when an upstream file is missing, and that the wrapper wins', () => {
  for (const wrapper of ['plan', 'build', 'ship']) {
    const text = wrapperText(wrapper);
    assert.match(text, /npx github:haknazar22\/astack update/, `/${wrapper} must name the update command`);
    assert.match(text, /This file wins|This file beats upstream|this file wins/, `/${wrapper} must say that it beats upstream skills`);
  }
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

test('git tracks no installed dependencies or vendored upstream skills', () => {
  const tracked = execFileSync('git', ['ls-files'], { cwd: root, encoding: 'utf8' }).split('\n');
  const vendored = tracked.filter(file => /^(node_modules|\.agents\/skills)\//.test(file));
  assert.deepEqual(vendored, [], 'astack never vendors third-party code (CONTRIBUTING.md); run git rm --cached on these');
});
