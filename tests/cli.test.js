'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { test } = require('node:test');

const cli = path.resolve(__dirname, '..', 'bin', 'cli.js');
const wrappers = ['start', 'ideation', 'build', 'test', 'ship'];
const dirs = ['.github', '.copilot', '.agents', '.cursor', '.claude'];

test('registry maps every workflow to registered upstream skills', () => {
  const registry = require('../registry.json');
  const upstreamSkills = new Set(Object.values(registry.sources).flatMap(source => Object.keys(source.skills)));
  assert.deepEqual(Object.keys(registry.commandSkills).sort(), [...wrappers].sort());
  for (const [command, skills] of Object.entries(registry.commandSkills)) {
    assert.ok(Array.isArray(skills), `${command} must map to a skill list`);
    for (const skill of skills) assert.ok(upstreamSkills.has(skill), `${command} references unregistered skill ${skill}`);
  }
});

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'astack-cli-test-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const home = path.join(root, 'home');
  const pkg = path.join(root, 'package');
  fs.mkdirSync(home);
  fs.mkdirSync(path.join(pkg, 'bin'), { recursive: true });
  fs.copyFileSync(cli, path.join(pkg, 'bin', 'cli.js'));
  fs.copyFileSync(path.resolve(__dirname, '..', 'bin', 'update-check.js'), path.join(pkg, 'bin', 'update-check.js'));
  fs.writeFileSync(path.join(pkg, 'AGENTS.md'), [
    '<!-- BEGIN ASTACK -->',
    'fixture instructions',
    '<!-- ASTACK_COMMAND:start -->',
    '- start command',
    '<!-- ASTACK_COMMAND:ideation -->',
    '- ideation command',
    '<!-- ASTACK_COMMAND:build -->',
    '- build command',
    '<!-- ASTACK_COMMAND:test -->',
    '- test command',
    '<!-- ASTACK_COMMAND:ship -->',
    '- ship command',
    '<!-- END ASTACK -->',
    ''
  ].join('\n'));
  for (const name of wrappers) {
    const dir = path.join(pkg, 'skills', name);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'SKILL.md'), `wrapper ${name}`);
  }
  const env = {
    ...process.env,
    HOME: home,
    USERPROFILE: home,
    HOMEDRIVE: path.parse(home).root.slice(0, 2),
    HOMEPATH: home.slice(2),
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_CONFIG_GLOBAL: path.join(root, 'no-git-config'),
    GIT_TERMINAL_PROMPT: '0'
  };
  function run(program, args, expected = 0, extraEnv = {}) {
    const childEnv = { ...env, ...extraEnv };
    for (const [key, value] of Object.entries(extraEnv)) {
      if (value === null) delete childEnv[key];
    }
    const result = spawnSync(program, args, { env: childEnv, encoding: 'utf8' });
    assert.equal(result.status, expected, `${program} ${args.join(' ')}\n${result.stdout}\n${result.stderr}\n${result.error || ''}`);
    return result;
  }
  function repository(name, files) {
    const dir = path.join(root, name);
    fs.mkdirSync(dir);
    run('git', ['init', dir]);
    for (const [file, text] of Object.entries(files)) {
      const target = path.join(dir, file, 'SKILL.md');
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, text);
    }
    run('git', ['-C', dir, 'add', '.']);
    run('git', ['-C', dir, '-c', 'user.name=Test', '-c', 'user.email=test@example.invalid',
      '-c', 'commit.gpgsign=false', 'commit', '-m', 'fixture']);
    return dir;
  }
  const first = repository('first', { 'skills/shared': 'first', 'skills/old': 'old' });
  const second = repository('second', { shared: 'second' });
  const registry = {
    precedence: ['first', 'second'],
    commandSkills: {
      start: [],
      ideation: ['old'],
      build: ['shared'],
      test: [],
      ship: []
    },
    sources: {
      first: { repo: first, prerequisites: [], skills: { shared: ['not-here', 'skills/shared'], old: ['skills/old'] } },
      second: { repo: second, prerequisites: [], skills: { shared: ['shared'] } }
    }
  };
  function saveRegistry() {
    fs.writeFileSync(path.join(pkg, 'registry.json'), JSON.stringify(registry));
  }
  saveRegistry();
  return {
    home, pkg, registry, saveRegistry, run,
    command: (name, expected = 0, extraEnv = {}, args = []) =>
      run(process.execPath, [path.join(pkg, 'bin', 'cli.js'), name, ...args], expected, extraEnv)
  };
}

test('install, update, doctor and uninstall preserve unrelated content', t => {
  const { home, registry, saveRegistry, command } = fixture(t);
  const instructions = path.join(home, '.codex', 'AGENTS.md');
  fs.mkdirSync(path.dirname(instructions), { recursive: true });
  fs.writeFileSync(instructions, 'my instructions\n');
  command('init');
  assert.equal(command('check').stdout, '');
  const updateCache = path.join(home, '.astack', 'update-cache.json');
  const cache = JSON.parse(fs.readFileSync(updateCache, 'utf8'));
  cache.lastCheckedAt = Date.now();
  cache.availableUpdates = ['owner/repo'];
  fs.writeFileSync(updateCache, JSON.stringify(cache));
  assert.equal(command('check').stdout,
    'Upstream updates available (owner/repo). Run: npx github:haknazar22/astack update\n');
  command('update');
  for (const dir of dirs) {
    assert.equal(fs.readFileSync(path.join(home, dir, 'skills', 'shared', 'SKILL.md'), 'utf8'), 'second');
    assert.equal(fs.readFileSync(path.join(home, dir, 'skills', 'ship', 'SKILL.md'), 'utf8'), 'wrapper ship');
  }
  assert.equal((fs.readFileSync(instructions, 'utf8').match(/<!-- BEGIN ASTACK -->/g) || []).length, 1);
  delete registry.sources.first.skills.old;
  registry.commandSkills.ideation = [];
  saveRegistry();
  command('update');
  assert.equal(fs.existsSync(path.join(home, '.agents', 'skills', 'old')), false);
  const tampered = path.join(home, '.cursor', 'skills', 'shared');
  fs.unlinkSync(tampered);
  const failure = command('doctor', 1);
  assert.match(failure.stdout, /\[MISSING\].*Skill link/);
  command('update');
  const unrelated = path.join(home, '.github', 'skills', 'shared');
  fs.unlinkSync(unrelated);
  fs.mkdirSync(unrelated);
  fs.writeFileSync(path.join(unrelated, 'keep'), 'keep');
  command('uninstall');
  assert.equal(fs.readFileSync(path.join(unrelated, 'keep'), 'utf8'), 'keep');
  assert.equal(fs.readFileSync(instructions, 'utf8'), 'my instructions\n');
  assert.equal(fs.existsSync(path.join(home, '.astack')), false);
});

test('conflicts, modified checkouts and malformed blocks fail without data loss', t => {
  const { home, command } = fixture(t);
  const conflict = path.join(home, '.agents', 'skills', 'start');
  fs.mkdirSync(conflict, { recursive: true });
  fs.writeFileSync(path.join(conflict, 'keep'), 'keep');
  assert.match(command('init', 1).stderr, /Refusing to replace non-astack path/);
  assert.equal(fs.readFileSync(path.join(conflict, 'keep'), 'utf8'), 'keep');
  fs.rmSync(conflict, { recursive: true });
  command('init');
  const tracked = path.join(home, '.astack', 'src', 'first', 'skills', 'old', 'SKILL.md');
  fs.writeFileSync(tracked, 'user edit');
  assert.match(command('update', 1).stderr, /modified checkout/);
  assert.match(command('uninstall', 1).stderr, /modified checkout/);
  assert.equal(fs.readFileSync(tracked, 'utf8'), 'user edit');
  fs.writeFileSync(tracked, 'first');
  const retired = path.join(home, '.astack', 'src', 'retired');
  fs.renameSync(path.join(home, '.astack', 'src', 'second'), retired);
  fs.writeFileSync(path.join(retired, 'shared', 'SKILL.md'), 'user edit');
  assert.match(command('uninstall', 1).stderr, /modified checkout/);
  fs.writeFileSync(path.join(retired, 'shared', 'SKILL.md'), 'second');
  const instructions = path.join(home, '.claude', 'CLAUDE.md');
  fs.writeFileSync(instructions, '<!-- BEGIN ASTACK -->\nkeep this');
  assert.match(command('uninstall', 1).stderr, /Malformed/);
  assert.equal(fs.readFileSync(instructions, 'utf8'), '<!-- BEGIN ASTACK -->\nkeep this');
});

test('selective init and update persist command selection and only link mapped skills', t => {
  const { home, pkg, run, command } = fixture(t);
  const cliPath = path.join(pkg, 'bin', 'cli.js');
  run(process.execPath, [cliPath, '--only', 'ideation']);

  const selectionFile = path.join(home, '.astack', 'selection.json');
  assert.deepEqual(JSON.parse(fs.readFileSync(selectionFile, 'utf8')).commands, ['ideation']);
  assert.equal(fs.existsSync(path.join(home, '.astack', 'src', 'first', 'skills', 'old', 'SKILL.md')), true);
  assert.equal(fs.existsSync(path.join(home, '.astack', 'src', 'first', 'skills', 'shared', 'SKILL.md')), false);
  assert.equal(fs.existsSync(path.join(home, '.astack', 'src', 'second')), false);

  for (const dir of dirs) {
    const skills = path.join(home, dir, 'skills');
    assert.equal(fs.existsSync(path.join(skills, 'ideation', 'SKILL.md')), true);
    assert.equal(fs.existsSync(path.join(skills, 'old', 'SKILL.md')), true);
    for (const name of ['start', 'build', 'test', 'ship', 'shared']) {
      assert.equal(fs.existsSync(path.join(skills, name)), false);
    }
  }
  const instructionFile = path.join(home, '.github', 'copilot-instructions.md');
  let instructions = fs.readFileSync(instructionFile, 'utf8');
  assert.match(instructions, /- ideation command/);
  assert.doesNotMatch(instructions, /- build command/);
  assert.equal(command('doctor').status, 0);

  command('update');
  assert.deepEqual(JSON.parse(fs.readFileSync(selectionFile, 'utf8')).commands, ['ideation']);
  assert.equal(fs.existsSync(path.join(home, '.astack', 'src', 'second')), false);

  command('update', 0, {}, ['--skip', 'ideation']);
  assert.deepEqual(JSON.parse(fs.readFileSync(selectionFile, 'utf8')).commands, ['start', 'build', 'test', 'ship']);
  for (const dir of dirs) {
    const skills = path.join(home, dir, 'skills');
    assert.equal(fs.existsSync(path.join(skills, 'ideation')), false);
    assert.equal(fs.existsSync(path.join(skills, 'old')), false);
    assert.equal(fs.existsSync(path.join(skills, 'build', 'SKILL.md')), true);
    assert.equal(fs.existsSync(path.join(skills, 'shared', 'SKILL.md')), true);
  }
  instructions = fs.readFileSync(instructionFile, 'utf8');
  assert.doesNotMatch(instructions, /- ideation command/);
  assert.match(instructions, /- build command/);
  assert.equal(command('doctor').status, 0);
});

test('start-only installation needs no upstream checkout', t => {
  const { home, command } = fixture(t);
  command('init', 0, {}, ['--only', 'start']);

  assert.equal(fs.existsSync(path.join(home, '.astack', 'src')), false);
  assert.equal(fs.existsSync(path.join(home, '.astack', 'skills', 'start', 'SKILL.md')), true);
  assert.equal(fs.existsSync(path.join(home, '.astack', 'selection.json')), true);
});

test('selection flags reject invalid workflows and help documents supported options', t => {
  const { pkg, run } = fixture(t);
  const cliPath = path.join(pkg, 'bin', 'cli.js');
  const help = run(process.execPath, [cliPath, '--help']);
  assert.match(help.stdout, /--only <commands> \| --skip <commands>/);
  assert.match(help.stdout, /~\/\.astack\/selection\.json/);

  assert.match(run(process.execPath, [cliPath, 'init', '--only'], 1).stderr, /--only requires/);
  assert.match(run(process.execPath, [cliPath, 'init', '--only', 'unknown'], 1).stderr, /Unknown workflow command/);
  assert.match(run(process.execPath, [cliPath, 'init', '--only', 'ideation', '--skip', 'test'], 1).stderr, /either --only or --skip/);
  assert.match(run(process.execPath, [cliPath, 'init', '--skip', 'start,ideation,build,test,ship'], 1).stderr, /At least one workflow command/);
});

test('doctor reports prerequisite results, colors statuses, and supports links-only checks', t => {
  const { home, registry, saveRegistry, command } = fixture(t);
  const browserProbe = path.join(home, 'browser-probe.sh');
  fs.writeFileSync(browserProbe, 'printf "browser probe passed\\n"\n');
  registry.sources.first.prerequisites = [
    {
      name: 'fixture runtime',
      type: 'command',
      command: process.execPath,
      args: ['-e', 'process.stdout.write("fixture runtime ready")'],
      required: true,
      fix: 'https://example.test/runtime'
    },
    {
      name: 'missing required binary',
      type: 'command',
      command: 'astack-test-required-binary-not-installed',
      args: ['--version'],
      required: true,
      install: 'npm install -g astack-test-required-binary',
      fix: 'https://example.test/required'
    },
    {
      name: 'missing optional binary',
      type: 'command',
      command: 'astack-test-optional-binary-not-installed',
      args: ['--version'],
      required: false,
      install: 'npm install -g astack-test-optional-binary',
      fix: 'https://example.test/optional'
    },
    {
      name: 'fixture browser runtime',
      type: 'script',
      paths: [browserProbe],
      required: true,
      fix: 'https://example.test/browser'
    }
  ];
  registry.sources.second.prerequisites = [];
  saveRegistry();
  command('init');

  const full = command('doctor', 1, { FORCE_COLOR: '1', NO_COLOR: null });
  assert.match(full.stdout, /\x1b\[32m\[PASS\]\x1b\[0m.*fixture runtime/);
  assert.match(full.stdout, /\x1b\[31m\[MISSING\]\x1b\[0m.*missing required binary/);
  assert.match(full.stdout, /\x1b\[33m\[WARN\]\x1b\[0m.*missing optional binary/);
  assert.match(full.stdout, /Fix: npm install -g astack-test-required-binary/);
  assert.match(full.stdout, /Fix: npm install -g astack-test-optional-binary/);
  assert.match(full.stdout, /fixture browser runtime.*browser probe passed/);

  const linksOnly = command('doctor', 0, {}, ['--links-only']);
  assert.doesNotMatch(linksOnly.stdout, /fixture runtime|missing required binary/);
  assert.match(linksOnly.stdout, /\[PASS\].*Instruction block/);
});

test('doctor reports stale instruction blocks without modifying them', t => {
  const { home, command } = fixture(t);
  command('init');
  const instructions = path.join(home, '.github', 'copilot-instructions.md');
  const stale = fs.readFileSync(instructions, 'utf8').replace('fixture instructions', 'stale instructions');
  fs.writeFileSync(instructions, stale);

  const result = command('doctor', 1);
  assert.match(result.stdout, /\[MISSING\].*Instruction block/);
  assert.match(result.stdout, /astack block is missing, stale, or malformed/);
  assert.equal(fs.readFileSync(instructions, 'utf8'), stale);
});
