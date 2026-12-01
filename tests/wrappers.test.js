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
const budgets = { wrapper: 550, block: 220 };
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

test('wrappers and the global block stay inside their word budgets', () => {
  for (const wrapper of wrappers) {
    const count = words(wrapperText(wrapper));
    assert.ok(count <= budgets.wrapper, `/${wrapper} has ${count} words; the budget is ${budgets.wrapper}`);
  }
  const count = words(markedBlock());
  assert.ok(count <= budgets.block, `global block has ${count} words; the budget is ${budgets.block}`);
});

test('every upstream path in a wrapper resolves through registry.json and belongs to that command', () => {
  for (const wrapper of wrappers) {
    const registered = registry.commandSkills[wrapper];
    const used = new Set();
    for (const [, sourceName, rest] of wrapperText(wrapper).matchAll(/~\/\.astack\/src\/([a-z0-9-]+)\/([^\s`)]+)/g)) {
      const source = registry.sources[sourceName];
      assert.ok(source, `/${wrapper} reads unknown source "${sourceName}"`);
      const providers = Object.entries(source.skills)
        .filter(([, paths]) => paths.some(candidate => rest === `${candidate}/SKILL.md` || rest.startsWith(`${candidate}/`)))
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
  // /start never stops, so every chain of stops ends there. /ship only sends work to /build (open task) or /test (no PASS),
  // and each of those proceeds in exactly that state.
  assert.deepEqual(stops.start, []);
  for (const wrapper of ['ideation', 'build', 'test']) {
    assert.ok(stops[wrapper].length && stops[wrapper].every(target => target === '/start'), `/${wrapper} must stop toward /start`);
  }
  assert.deepEqual([...new Set(stops.ship)].sort(), ['/build', '/test']);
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

test('instructions never point users at the unrelated npm package named astack', () => {
  const files = [
    'README.md', 'CONTRIBUTING.md', 'AGENTS.md', 'install.sh', 'install.ps1', 'bin/cli.js', 'bin/guard.js',
    ...wrappers.map(wrapper => `skills/${wrapper}/SKILL.md`)
  ];
  for (const file of files) {
    assert.doesNotMatch(read(file), /\bnpx\s+(?:--yes\s+|-y\s+)?astack\b/, `${file} must use npx github:haknazar22/astack`);
  }
});
