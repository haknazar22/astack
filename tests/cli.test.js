'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { test } = require('node:test');
const fc = require('fast-check');

const cli = path.resolve(__dirname, '..', 'bin', 'cli.js');
const wrappers = ['plan', 'build', 'test', 'ship'];
const dirs = ['.github', '.copilot', '.agents', '.cursor', '.claude', path.join('.config', 'opencode')];

test('registry maps every workflow to registered upstream skills', () => {
  const registry = require('../registry.json');
  const upstreamSkills = new Set(Object.values(registry.sources).flatMap(source => Object.keys(source.skills)));
  assert.deepEqual(Object.keys(registry.commandSkills).sort(), [...wrappers].sort());
  assert.deepEqual(registry.precedence,
    ['gstack', 'pstack', 'pocock', 'context7', 'superpowers', 'vercel-agent-skills', 'impeccable', 'agent-browser', 'visual-explainer', 'humanizer']);
  assert.deepEqual(Object.keys(registry.sources).sort(),
    ['agent-browser', 'context7', 'gstack', 'humanizer', 'impeccable', 'pocock', 'pstack', 'superpowers', 'vercel-agent-skills', 'visual-explainer']);
  for (const [command, skills] of Object.entries(registry.commandSkills)) {
    assert.ok(Array.isArray(skills), `${command} must map to a skill list`);
    for (const skill of skills) assert.ok(upstreamSkills.has(skill), `${command} references unregistered skill ${skill}`);
  }
});

test('workflows route only the requested background skills', () => {
  const registry = require('../registry.json');
  assert.deepEqual(registry.commandSkills.plan,
    ['autoplan', 'office-hours', 'grill-me', 'find-docs', 'plan-ceo-review', 'plan-eng-review', 'writing-plans']);

  const pstack = registry.sources.pstack.skills;
  const build = registry.commandSkills.build;
  const principles = Object.keys(pstack).filter(name => name.startsWith('principle-'));
  assert.equal(principles.length, 24, 'poteto-mode names 24 principles');
  for (const name of principles) {
    assert.ok(build.includes(name), `/build must route ${name}`);
    assert.deepEqual(pstack[name], [`skills/${name}`]);
  }
  for (const name of ['poteto-mode', 'architect', 'how', 'why', 'blast-radius', 'tdd', 'swarm', 'arena', 'interrogate', 'figure-it-out',
    'no-comments', 'show-me-your-work', 'typescript-best-practices', 'statechart', 'benchmark-checklist', 'unslop', 'technical-writing']) {
    assert.ok(build.includes(name) && name in pstack, `/build must route the pstack skill ${name}`);
  }
  for (const name of ['react-best-practices', 'impeccable', 'find-docs', 'visual-explainer', 'humanizer']) assert.ok(build.includes(name), name);
  assert.deepEqual(registry.sources['visual-explainer'].skills['visual-explainer'], ['plugins/visual-explainer']);
  assert.deepEqual(registry.sources.humanizer.skills.humanizer, ['.']);
  // pstack rules win in /build, so the superpowers skills that overlap them stay out of its list.
  for (const name of ['test-driven-development', 'subagent-driven-development', 'systematic-debugging']) {
    assert.ok(!build.includes(name), `/build must not route ${name}`);
  }

  // /build absorbed the verification pass, so it routes those skills, and the /test alias routes none itself.
  for (const name of ['create-verification-skill', 'benchmark-checklist', 'agent-browser', 'qa-only', 'critique']) {
    assert.ok(build.includes(name), `/build must route ${name}`);
  }
  assert.deepEqual(registry.commandSkills.test, []);
  // Verification never fixes code, so it uses the report-only qa and leaves debugging to /build.
  assert.ok(!build.includes('qa') && !build.includes('systematic-debugging'));
  assert.deepEqual(registry.sources.gstack.skills['qa-only'], ['qa-only']);
  const tools = Object.fromEntries(Object.entries(registry.sources).flatMap(([name, source]) => source.prerequisites.filter(item => item.autoInstall).map(item => [name, item])));
  assert.equal(tools['agent-browser'].install, 'npm install -g agent-browser');
  assert.deepEqual(tools['agent-browser'].postInstall, ['agent-browser install']);
  assert.equal(tools.impeccable.type, 'source-command');
  assert.equal(tools.impeccable.expect, 'impeccable-engine');
  assert.deepEqual(registry.commandSkills.ship,
    ['document-release', 'technical-writing', 'unslop', 'correct', 'poteto-mode', 'careful', 'gstack-ship']);
  assert.deepEqual(registry.sources.gstack.skills['document-release'], ['document-release']);
  assert.deepEqual(pstack['technical-writing'], ['skills/technical-writing']);
  assert.equal(pstack['poteto-mode'][0], 'skills/poteto-mode');
  assert.deepEqual(registry.sources.pocock.skills['grill-me'], ['skills/productivity/grill-me', 'skills/productivity/grilling']);
  assert.deepEqual(registry.sources.context7.skills['find-docs'], ['skills/find-docs']);
  assert.deepEqual(registry.sources.superpowers.skills['writing-plans'], ['skills/writing-plans']);
  assert.deepEqual(registry.sources['vercel-agent-skills'].skills['react-best-practices'],
    ['skills/react-best-practices']);
  assert.deepEqual(registry.sources.impeccable.skills.critique,
    ['.agents/skills/impeccable']);
});

function fixture(t, sourceRegistry) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'astack-cli-test-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const home = path.join(root, 'home');
  const pkg = path.join(root, 'package');
  fs.mkdirSync(home);
  fs.mkdirSync(path.join(pkg, 'bin'), { recursive: true });
  fs.copyFileSync(cli, path.join(pkg, 'bin', 'cli.js'));
  fs.copyFileSync(path.resolve(__dirname, '..', 'bin', 'astack.js'), path.join(pkg, 'bin', 'astack.js'));
  fs.copyFileSync(path.resolve(__dirname, '..', 'bin', 'guard.js'), path.join(pkg, 'bin', 'guard.js'));
  fs.copyFileSync(path.resolve(__dirname, '..', 'bin', 'update-check.js'), path.join(pkg, 'bin', 'update-check.js'));
  fs.writeFileSync(path.join(pkg, 'AGENTS.md'), [
    '<!-- BEGIN ASTACK -->',
    'fixture instructions',
    '<!-- ASTACK_COMMAND:plan -->',
    '- plan command',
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
  function run(program, args, expected = 0, extraEnv = {}, cwd, input) {
    const childEnv = { ...env, ...extraEnv };
    for (const [key, value] of Object.entries(extraEnv)) {
      if (value === null) delete childEnv[key];
    }
    const result = spawnSync(program, args, { env: childEnv, encoding: 'utf8', cwd, input });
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
  const registryTemplate = sourceRegistry || {
    precedence: ['first', 'second'],
    commandSkills: {
      plan: ['old'],
      build: ['shared'],
      test: [],
      ship: []
    },
    sources: {
      first: { repo: '', prerequisites: [], skills: { shared: ['not-here', 'skills/shared'], old: ['skills/old'] } },
      second: { repo: '', prerequisites: [], skills: { shared: ['shared'] } }
    }
  };
  const registry = JSON.parse(JSON.stringify(registryTemplate));
  if (sourceRegistry) {
    for (const [name, source] of Object.entries(registry.sources)) {
      const candidates = [...new Set(Object.values(source.skills).flat())];
      source.repo = repository(name, Object.fromEntries(candidates.map(candidate => [candidate, 'fixture'])));
    }
  } else {
    registry.sources.first.repo = repository('first', { 'skills/shared': 'first', 'skills/old': 'old' });
    registry.sources.second.repo = repository('second', { shared: 'second' });
  }
  function saveRegistry() {
    fs.writeFileSync(path.join(pkg, 'registry.json'), JSON.stringify(registry));
  }
  saveRegistry();
  return {
    home, pkg, registry, saveRegistry, run,
    command: (name, expected = 0, extraEnv = {}, args = [], cwd, input) =>
      run(process.execPath, [path.join(pkg, 'bin', 'cli.js'), name, ...args], expected, extraEnv, cwd, input)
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
    assert.equal(fs.readFileSync(path.join(home, dir, 'skills', 'ship', 'SKILL.md'), 'utf8'), 'wrapper ship');
    assert.deepEqual(fs.readdirSync(path.join(home, dir, 'skills')).sort(), [...wrappers].sort());
  }
  assert.equal((fs.readFileSync(instructions, 'utf8').match(/<!-- BEGIN ASTACK -->/g) || []).length, 1);
  delete registry.sources.first.skills.old;
  registry.commandSkills.plan = [];
  saveRegistry();
  command('update');
  assert.equal(fs.existsSync(path.join(home, '.agents', 'skills', 'old')), false);
  const tampered = path.join(home, '.cursor', 'skills', 'build');
  fs.unlinkSync(tampered);
  const failure = command('doctor', 1);
  assert.match(failure.stdout, /\[MISSING\].*Skill link/);
  command('update');
  const unrelated = path.join(home, '.github', 'skills', 'plan');
  fs.unlinkSync(unrelated);
  fs.mkdirSync(unrelated);
  fs.writeFileSync(path.join(unrelated, 'keep'), 'keep');
  command('uninstall');
  assert.equal(fs.readFileSync(path.join(unrelated, 'keep'), 'utf8'), 'keep');
  assert.equal(fs.readFileSync(instructions, 'utf8'), 'my instructions\n');
  assert.equal(fs.existsSync(path.join(home, '.astack')), false);
  assert.equal(fs.existsSync(path.join(home, '.claude', 'settings.json')), false);
  assert.equal(fs.existsSync(path.join(home, '.cursor', 'hooks.json')), false);
});

test('OpenCode gets slash commands that load the matching skill, and never replaces or removes user command files', t => {
  const { home, command } = fixture(t);
  const commands = path.join(home, '.config', 'opencode', 'commands');
  fs.mkdirSync(commands, { recursive: true });
  fs.writeFileSync(path.join(commands, 'build.md'), 'my build command');
  assert.match(command('init', 1).stderr, /Refusing to replace non-astack path/);
  assert.equal(fs.existsSync(path.join(commands, 'plan.md')), false);
  fs.rmSync(path.join(commands, 'build.md'));

  command('init');
  const plan = fs.readFileSync(path.join(commands, 'plan.md'), 'utf8');
  assert.match(plan, /Load the astack "plan" skill with the skill tool/);
  assert.match(plan, /\$ARGUMENTS/);
  assert.equal(fs.existsSync(path.join(home, '.config', 'opencode', 'skills', 'plan', 'SKILL.md')), true);
  assert.match(fs.readFileSync(path.join(home, '.config', 'opencode', 'AGENTS.md'), 'utf8'), /- plan command/);
  assert.equal(command('doctor').status, 0);

  fs.writeFileSync(path.join(commands, 'build.md'), 'my build command');
  command('uninstall');
  assert.equal(fs.readFileSync(path.join(commands, 'build.md'), 'utf8'), 'my build command');
  assert.equal(fs.existsSync(path.join(commands, 'plan.md')), false);
});

test('real registry, wrappers and AGENTS.md install together; every installed wrapper path exists', t => {
  const { home, pkg, command } = fixture(t, require('../registry.json'));
  const root = path.resolve(__dirname, '..');
  fs.copyFileSync(path.join(root, 'AGENTS.md'), path.join(pkg, 'AGENTS.md'));
  for (const wrapper of wrappers) {
    fs.copyFileSync(path.join(root, 'skills', wrapper, 'SKILL.md'), path.join(pkg, 'skills', wrapper, 'SKILL.md'));
  }
  command('init', 0, { ASTACK_NO_TOOLS: '1' });
  for (const dir of dirs) {
    const skills = path.join(home, dir, 'skills');
    assert.deepEqual(fs.readdirSync(skills).sort(), [...wrappers].sort());
    for (const wrapper of wrappers) {
      assert.equal(fs.existsSync(path.join(skills, wrapper, 'SKILL.md')), true);
    }
  }

  const store = path.join(home, '.astack');
  const prefix = `${store.replace(/\\/g, '/')}/src/`;
  for (const wrapper of wrappers) {
    const text = fs.readFileSync(path.join(store, 'skills', wrapper, 'SKILL.md'), 'utf8');
    assert.doesNotMatch(text, /~\/\.astack/, `/${wrapper} still contains an unexpanded ~ path`);
    for (const piece of text.split(prefix).slice(1)) {
      const relative = (/^[^\s`)]+/.exec(piece) || [''])[0];
      if (!relative.endsWith('/SKILL.md')) continue;
      assert.ok(fs.existsSync(path.join(store, 'src', relative)), `/${wrapper} points at ${relative}, which init did not fetch`);
    }
  }

  const instructions = fs.readFileSync(path.join(home, '.github', 'copilot-instructions.md'), 'utf8');
  for (const wrapper of wrappers) assert.match(instructions, new RegExp(`run \`/${wrapper}\``));
  assert.doesNotMatch(instructions, /Working on this repo|~\/\.astack/);
  command('doctor', 0, {}, ['--links-only']);
});

test('update after a real-registry init keeps the same workflow links, and doctor still passes', t => {
  const { home, pkg, command } = fixture(t, require('../registry.json'));
  const root = path.resolve(__dirname, '..');
  fs.copyFileSync(path.join(root, 'AGENTS.md'), path.join(pkg, 'AGENTS.md'));
  for (const wrapper of wrappers) {
    fs.copyFileSync(path.join(root, 'skills', wrapper, 'SKILL.md'), path.join(pkg, 'skills', wrapper, 'SKILL.md'));
  }
  command('init', 0, { ASTACK_NO_TOOLS: '1' });
  command('update', 0, { ASTACK_NO_TOOLS: '1' });
  for (const dir of dirs) {
    assert.deepEqual(fs.readdirSync(path.join(home, dir, 'skills')).sort(), [...wrappers].sort());
  }
  command('doctor', 0, {}, ['--links-only']);
});

test('partial installs keep only the matching router lines from the real AGENTS.md', t => {
  const { home, pkg, command } = fixture(t);
  fs.copyFileSync(path.resolve(__dirname, '..', 'AGENTS.md'), path.join(pkg, 'AGENTS.md'));
  command('init', 0, {}, ['--only', 'plan,build']);
  const instructions = fs.readFileSync(path.join(home, '.github', 'copilot-instructions.md'), 'utf8');
  assert.match(instructions, /run `\/plan`/);
  assert.match(instructions, /run `\/build`/);
  assert.doesNotMatch(instructions, /run `\/test`|run `\/ship`/);
  assert.match(instructions, /Test Status: PENDING/, 'the outside-workflow rule rides on the /build line');
  assert.match(instructions, /Run any named command, installed skill, or available subagent first/);
  assert.doesNotMatch(instructions, /\n\s*\n\s*\n/, 'dropped router lines must not leave stacked blank lines');
  command('doctor', 0, {}, ['--links-only']);
});

test('the pinned CLI copy in ~/.astack runs checkpoint and rollback, and doctor notices when it is missing', t => {
  const { home, pkg, run, command } = fixture(t);
  fs.writeFileSync(path.join(pkg, 'skills', 'build', 'SKILL.md'), 'Run `node "~/.astack/pkg/bin/astack.js" checkpoint`.');
  command('init');
  const store = path.join(home, '.astack');
  assert.equal(fs.readFileSync(path.join(store, 'skills', 'build', 'SKILL.md'), 'utf8'),
    `Run \`node "${store.replace(/\\/g, '/')}/pkg/bin/astack.js" checkpoint\`.`);

  const copy = path.join(store, 'pkg', 'bin', 'astack.js');
  const project = path.join(pkg, 'checkpoint-project');
  fs.mkdirSync(project);
  const git = (...args) => run('git', ['-C', project, ...args]).stdout;
  const astack = name => run(process.execPath, [copy, name], 0, {}, project).stdout;
  const pause = ms => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

  assert.match(astack('checkpoint'), /Not a Git repository|No usable Git repository/);
  run('git', ['init', project]);
  git('config', 'user.name', 'Test');
  git('config', 'user.email', 'test@example.invalid');
  assert.match(astack('checkpoint'), /No commit yet/);

  const tracked = path.join(project, 'tracked.txt');
  fs.writeFileSync(tracked, 'base\n');
  git('add', '.');
  git('commit', '-m', 'base');
  assert.match(astack('checkpoint'), /Checkpoint saved: tag astack-checkpoint-\d{8}T\d{6}Z/);
  assert.match(git('tag', '-l', 'astack-checkpoint-*'), /^astack-checkpoint-\d{8}T\d{6}Z$/m);

  pause(1100);
  fs.writeFileSync(tracked, 'edited\n');
  fs.writeFileSync(path.join(project, 'new.txt'), 'untracked\n');
  assert.match(astack('checkpoint'), /Checkpoint saved: stash "astack-checkpoint-\d{8}T\d{6}Z"/);
  assert.equal(fs.readFileSync(tracked, 'utf8'), 'edited\n');
  assert.equal(fs.readFileSync(path.join(project, 'new.txt'), 'utf8'), 'untracked\n');
  assert.match(git('stash', 'list'), /astack-checkpoint-/);

  fs.writeFileSync(tracked, 'later edits\n');
  astack('rollback');
  assert.equal(fs.readFileSync(tracked, 'utf8'), 'edited\n');

  fs.rmSync(path.join(store, 'pkg'), { recursive: true });
  assert.match(command('doctor', 1, {}, ['--links-only']).stdout, /\[MISSING\].*CLI copy/);
});

test('guard allows ordinary code and env templates but blocks real secrets and protected files', () => {
  const { inspect } = require('../bin/guard');
  const allowed = [
    { content: 'const max_tokens = 100;' },
    { content: 'token = getToken()' },
    { content: 'password = input("pw")' },
    { content: 'SECRET_KEY = os.environ["SECRET_KEY"]' },
    { content: 'api_key = config.api_key' },
    { content: 'login(password=user_password, token=refresh_token)' },
    { content: 'TOKEN_URL = "https://example.com/oauth/token"' },
    { content: 'API_KEY = "your-api-key-here"' },
    { file_path: '.env.example', content: 'API_KEY=' },
    { command: 'export TOKEN=$(cat ~/.token)' },
    { command: 'touch .env.example' }
  ];
  for (const input of allowed) assert.equal(inspect({ tool_input: input }), null, JSON.stringify(input));
  const blocked = [
    { content: 'token = "tok_abcdefghijklmnopqrstuvwxyz0123456789"' },
    { content: '{ "apiKey": "abcdefgh12345678" }' },
    { command: 'export SECRET=abcdefgh1234 && node app.js' },
    { file_path: 'app/.env', content: 'x' },
    { command: 'cp .env.example .env' },
    // Config files never evaluate values, so an unquoted value is a literal there.
    { file_path: 'config/app.yml', content: 'api_key: abcdef1234567890' },
    { file_path: 'app.properties', content: 'db.password=hunter2hunter2' },
    { file_path: 'deploy.sh', new_string: 'export AUTH_TOKEN=abcdef1234567890' }
  ];
  for (const input of blocked) assert.ok(inspect({ tool_input: input }), JSON.stringify(input));
  // The same unquoted text in a source file is an expression, not a secret.
  assert.equal(inspect({ tool_input: { file_path: 'src/auth.ts', content: 'api_key = config.api_key_value_long' } }), null);
});

test('conflicts, modified checkouts and malformed blocks fail without data loss', t => {
  const { home, command } = fixture(t);
  const conflict = path.join(home, '.agents', 'skills', 'plan');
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
  run(process.execPath, [cliPath, '--only', 'plan']);

  const selectionFile = path.join(home, '.astack', 'selection.json');
  assert.deepEqual(JSON.parse(fs.readFileSync(selectionFile, 'utf8')).commands, ['plan']);
  assert.equal(fs.existsSync(path.join(home, '.astack', 'src', 'first', 'skills', 'old', 'SKILL.md')), true);
  assert.equal(fs.existsSync(path.join(home, '.astack', 'src', 'first', 'skills', 'shared', 'SKILL.md')), false);
  assert.equal(fs.existsSync(path.join(home, '.astack', 'src', 'second')), false);

  for (const dir of dirs) {
    const skills = path.join(home, dir, 'skills');
    assert.equal(fs.existsSync(path.join(skills, 'plan', 'SKILL.md')), true);
    for (const name of ['build', 'test', 'ship', 'shared', 'old']) {
      assert.equal(fs.existsSync(path.join(skills, name)), false);
    }
  }
  const instructionFile = path.join(home, '.github', 'copilot-instructions.md');
  let instructions = fs.readFileSync(instructionFile, 'utf8');
  assert.match(instructions, /- plan command/);
  assert.doesNotMatch(instructions, /- build command/);
  assert.equal(command('doctor').status, 0);

  command('update');
  assert.deepEqual(JSON.parse(fs.readFileSync(selectionFile, 'utf8')).commands, ['plan']);
  assert.equal(fs.existsSync(path.join(home, '.astack', 'src', 'second')), false);

  command('update', 0, {}, ['--skip', 'plan']);
  assert.deepEqual(JSON.parse(fs.readFileSync(selectionFile, 'utf8')).commands, ['build', 'test', 'ship']);
  for (const dir of dirs) {
    const skills = path.join(home, dir, 'skills');
    assert.equal(fs.existsSync(path.join(skills, 'plan')), false);
    assert.equal(fs.existsSync(path.join(skills, 'old')), false);
    assert.equal(fs.existsSync(path.join(skills, 'shared')), false);
    assert.equal(fs.existsSync(path.join(skills, 'build', 'SKILL.md')), true);
  }
  instructions = fs.readFileSync(instructionFile, 'utf8');
  assert.doesNotMatch(instructions, /- plan command/);
  assert.match(instructions, /- build command/);
  assert.equal(command('doctor').status, 0);
});

test('installs from before /start and /ideation became /plan keep working: old names map to plan', t => {
  const { home, run, pkg, command } = fixture(t);
  const cliPath = path.join(pkg, 'bin', 'cli.js');
  run(process.execPath, [cliPath, '--only', 'start,ideation,build']);
  const selectionFile = path.join(home, '.astack', 'selection.json');
  assert.deepEqual(JSON.parse(fs.readFileSync(selectionFile, 'utf8')).commands, ['plan', 'build']);

  fs.writeFileSync(selectionFile, JSON.stringify({ commands: ['start', 'ideation', 'build', 'test', 'ship'], skills: [] }));
  command('update');
  assert.deepEqual(JSON.parse(fs.readFileSync(selectionFile, 'utf8')).commands, ['plan', 'build', 'test', 'ship']);
  for (const dir of dirs) {
    assert.deepEqual(fs.readdirSync(path.join(home, dir, 'skills')).sort(), [...wrappers].sort());
  }
});

test('state migrates stored command names from before the /plan merge, and leaves current ones alone', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'astack-state-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const state = path.join(dir, '.astack', 'STATE.md');
  const astack = () => spawnSync(process.execPath, [cli, 'state'], { cwd: dir, encoding: 'utf8' });
  assert.equal(astack().status, 0);
  for (const [stored, migrated] of [['/start', '/plan'], ['/ideation', '/plan'], ['/test', '/build'], ['/ship', '/ship'], ['/build', '/build']]) {
    fs.writeFileSync(state, `Goal: x\r\nNext Command: ${stored}\r\nOpen Blockers: None\r\n`);
    assert.equal(astack().status, 0);
    assert.equal(fs.readFileSync(state, 'utf8'), `Goal: x\r\nNext Command: ${migrated}\r\nOpen Blockers: None\r\n`);
  }
});

test('--with installs any registered skill as its own command and persists across update', t => {
  const { home, command } = fixture(t);
  const selectionFile = path.join(home, '.astack', 'selection.json');
  const linked = name => dirs.map(dir => fs.existsSync(path.join(home, dir, 'skills', name, 'SKILL.md')));
  const all = value => Array(dirs.length).fill(value);

  command('init', 0, {}, ['--only', 'test', '--with', 'old']);
  assert.deepEqual(JSON.parse(fs.readFileSync(selectionFile, 'utf8')), { commands: ['test'], skills: ['old'] });
  assert.deepEqual(linked('old'), all(true));
  assert.deepEqual(linked('shared'), all(false));
  command('doctor');

  command('update');
  assert.deepEqual(linked('old'), all(true), 'update without --with keeps the saved skills');

  command('update', 0, {}, ['--with=shared']);
  assert.deepEqual(JSON.parse(fs.readFileSync(selectionFile, 'utf8')).skills, ['shared']);
  assert.deepEqual(linked('shared'), all(true));
  assert.deepEqual(linked('old'), all(false), 'update --with replaces the saved skills');
  command('doctor');

  command('init');
  assert.deepEqual(JSON.parse(fs.readFileSync(selectionFile, 'utf8')).skills, []);
  assert.deepEqual(linked('shared'), all(false));

  assert.match(command('init', 1, {}, ['--with', 'nope']).stderr, /Unknown skill\(s\): nope/);
  assert.match(command('init', 1, {}, ['--with']).stderr, /--with requires/);
  assert.match(command('init', 1, {}, ['--with', 'old', '--with', 'shared']).stderr, /--with may be specified once/);
});

test('partial installs end each skill with the installed-commands note; full installs stay unchanged', t => {
  const { home, command } = fixture(t);
  const installed = name => fs.readFileSync(path.join(home, '.astack', 'skills', name, 'SKILL.md'), 'utf8');
  const note = list => `\n\n## Installed commands\n\nOnly these astack commands are installed: ${list}. ` +
    'If a step or reply names another astack command, do not run it.';

  command('init', 0, {}, ['--only', 'plan,build']);
  for (const name of ['plan', 'build']) assert.ok(installed(name).includes(note('`/plan`, `/build`')), name);

  command('update');
  assert.equal(installed('build').split('## Installed commands').length - 1, 1, 'update must not duplicate the note');

  command('update', 0, {}, ['--skip', 'test']);
  assert.ok(installed('ship').includes(note('`/plan`, `/build`, `/ship`')));

  command('init');
  for (const name of wrappers) assert.equal(installed(name), `wrapper ${name}`);
});

test('property: every partial selection notes exactly its own commands, including the historical plan,build case', t => {
  fc.assert(fc.property(fc.subarray(wrappers, { minLength: 1, maxLength: wrappers.length - 1 }), selection => {
    const { home, command } = fixture(t);
    command('init', 0, {}, ['--only', selection.join(',')]);
    for (const name of selection) {
      const text = fs.readFileSync(path.join(home, '.astack', 'skills', name, 'SKILL.md'), 'utf8');
      const found = /Only these astack commands are installed: (.+?)\. If/.exec(text);
      assert.ok(found, `${name} has no installed-commands note`);
      const noted = [...found[1].matchAll(/`\/([a-z-]+)`/g)].map(match => match[1]).sort();
      assert.deepEqual(noted, [...selection].sort());
    }
  }), { numRuns: 6, examples: [[['plan', 'build']]] });
});

test('property: every skill a workflow lists has a non-empty source path in the real registry', () => {
  const registry = require('../registry.json');
  const sourced = new Map(Object.values(registry.sources).flatMap(source => Object.entries(source.skills)));
  const listed = [...new Set(Object.values(registry.commandSkills).flat())];
  fc.assert(fc.property(fc.constantFrom(...listed), skill => {
    assert.ok(sourced.has(skill), `${skill} is listed by a workflow but has no source`);
    assert.ok(sourced.get(skill).length > 0, `${skill} has no source path`);
  }), { examples: [['critique']] });
});

test('test-only installation needs no upstream checkout', t => {
  const { home, command } = fixture(t);
  command('init', 0, {}, ['--only', 'test']);

  assert.equal(fs.existsSync(path.join(home, '.astack', 'src')), false);
  assert.equal(fs.existsSync(path.join(home, '.astack', 'skills', 'test', 'SKILL.md')), true);
  assert.equal(fs.existsSync(path.join(home, '.astack', 'selection.json')), true);
});

test('selection flags reject invalid workflows and help documents supported options', t => {
  const { pkg, run } = fixture(t);
  const cliPath = path.join(pkg, 'bin', 'cli.js');
  const help = run(process.execPath, [cliPath, '--help']);
  assert.match(help.stdout, /--only <commands> \| --skip <commands>/);
  assert.match(help.stdout, /--with <skills>/);
  assert.match(help.stdout, /~\/\.astack\/selection\.json/);

  assert.match(run(process.execPath, [cliPath, 'init', '--only'], 1).stderr, /--only requires/);
  assert.match(run(process.execPath, [cliPath, 'init', '--only', 'unknown'], 1).stderr, /Unknown workflow command/);
  assert.match(run(process.execPath, [cliPath, 'init', '--only', 'plan', '--skip', 'test'], 1).stderr, /either --only or --skip/);
  assert.match(run(process.execPath, [cliPath, 'init', '--skip', 'plan,build,test,ship'], 1).stderr, /At least one workflow command/);
});

test('init and update install the tools that selected skills need, honor --no-tools, and never fail when a tool cannot be installed', t => {
  const work = path.join(os.tmpdir(), `astack-tools-${process.pid}-${Date.now()}`);
  fs.mkdirSync(work, { recursive: true });
  t.after(() => fs.rmSync(work, { recursive: true, force: true }));
  const node = process.execPath;
  const flag = path.join(work, 'tool.flag');
  const counter = path.join(work, 'installs.txt');
  const postFlag = path.join(work, 'post.flag');
  const script = (name, body) => {
    const file = path.join(work, name);
    fs.writeFileSync(file, body);
    return `"${node}" "${file}"`;
  };
  const install = script('install.js', `require('fs').appendFileSync(${JSON.stringify(counter)}, 'x'); require('fs').writeFileSync(${JSON.stringify(flag)}, 'ok');`);
  const post = script('post.js', `require('fs').writeFileSync(${JSON.stringify(postFlag)}, 'ok');`);
  const registry = {
    precedence: ['tools'],
    commandSkills: { plan: [], build: ['tooled'], test: [], ship: [] },
    sources: {
      tools: {
        repo: '',
        prerequisites: [
          {
            name: 'fake browser',
            type: 'command',
            command: node,
            args: ['-e', `process.exit(require('fs').existsSync(${JSON.stringify(flag)}) ? 0 : 1)`],
            autoInstall: true,
            required: false,
            install,
            postInstall: [post],
            fix: 'see docs'
          },
          {
            name: 'broken tool',
            type: 'command',
            command: node,
            args: ['-e', 'process.exit(1)'],
            autoInstall: true,
            required: false,
            install: script('fail.js', 'process.exit(1);'),
            fix: 'install it by hand'
          },
          {
            name: 'Probe engine',
            type: 'source-command',
            source: 'tools',
            windows: 'probe.cmd',
            posix: 'probe.sh',
            args: ['engine-probe'],
            expect: 'impeccable-engine',
            required: false,
            fix: 'see docs'
          }
        ],
        skills: { tooled: ['skills/tooled'] }
      }
    }
  };
  const { home, command } = fixture(t, registry);

  const first = command('init', 0, {}, ['--only', 'build']).stdout;
  assert.match(first, /Tools: running .*install\.js/);
  assert.match(first, /Tools: fake browser installed/);
  assert.match(first, /Tools: broken tool is still missing/);
  assert.equal(fs.existsSync(flag), true);
  assert.equal(fs.existsSync(postFlag), true, 'postInstall runs after install');
  assert.equal(fs.readFileSync(counter, 'utf8'), 'x');

  assert.match(command('update').stdout, /Tools: fake browser is ready/);
  assert.equal(fs.readFileSync(counter, 'utf8'), 'x', 'a tool that is present is not installed again');

  fs.rmSync(flag);
  assert.match(command('update', 0, {}, ['--no-tools']).stdout, /Tools: fake browser is missing and was not installed \(--no-tools\)/);
  assert.match(command('update', 0, { ASTACK_NO_TOOLS: '1' }).stdout, /was not installed/);
  assert.equal(fs.existsSync(flag), false);
  assert.equal(fs.readFileSync(counter, 'utf8'), 'x');
  assert.match(command('update').stdout, /Tools: fake browser installed/);
  assert.equal(fs.readFileSync(counter, 'utf8'), 'xx');

  // A launcher inside the checkout is reported missing until it exists, then must print its expected handshake.
  assert.match(command('doctor').stdout, /\[WARN\].*Probe engine.*not found/);
  const checkout = path.join(home, '.astack', 'src', 'tools');
  fs.writeFileSync(path.join(checkout, 'probe.cmd'), '@echo impeccable-engine 9\r\n');
  fs.writeFileSync(path.join(checkout, 'probe.sh'), 'echo impeccable-engine 9\n');
  assert.match(command('doctor').stdout, /\[PASS\].*Probe engine.*impeccable-engine 9/);
});

test('init and update clone an upstream, run its setup with retries and without COPILOT_HOME, and honor --no-tools', t => {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'astack-setup-'));
  t.after(() => fs.rmSync(work, { recursive: true, force: true }));
  const upstream = path.join(work, 'upstream');
  fs.mkdirSync(upstream);
  fs.writeFileSync(path.join(upstream, 'setup'), [
    'echo "${COPILOT_HOME-unset}|$*" >> "$HOME/setup.log"',
    'n=$(cat "$HOME/setup.count" 2>/dev/null || echo 0)',
    'echo $((n+1)) > "$HOME/setup.count"',
    '[ -f "$HOME/late-failure" ] && { mkdir -p "$HOME/rt/bin"; echo x > "$HOME/rt/bin/start"; echo "mv: Permission denied" >&2; exit 1; }',
    '[ "$n" -ge 1 ] || { echo "mv: Permission denied" >&2; exit 1; }',
    'mkdir -p "$HOME/rt/bin" && echo x > "$HOME/rt/bin/start"',
    ''
  ].join('\n'));
  const git = (...args) => spawnSync('git', ['-C', upstream, '-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', '-c', 'commit.gpgsign=false', ...args], { encoding: 'utf8' });
  git('init');
  git('add', '.');
  git('commit', '-m', 'fixture');
  const registry = {
    precedence: ['tools'],
    commandSkills: { plan: [], build: ['tooled'], test: [], ship: [] },
    sources: {
      tools: {
        repo: '',
        prerequisites: [{
          name: 'fake runtime',
          type: 'file',
          paths: ['~/rt/bin/start'],
          autoInstall: true,
          setup: { repo: upstream, dir: '~/upstream-checkout', args: ['--flag'], attempts: 2 },
          required: true,
          fix: 'run the upstream setup by hand'
        }],
        skills: { tooled: ['skills/tooled'] }
      }
    }
  };
  const { home, command } = fixture(t, registry);
  const read = file => fs.readFileSync(path.join(home, file), 'utf8');

  const first = command('init', 0, { COPILOT_HOME: path.join(home, '.copilot') }, ['--only', 'build']).stdout;
  assert.match(first, /Tools: cloning /);
  assert.match(first, /Tools: \.\/setup failed: mv: Permission denied/);
  assert.match(first, /\(attempt 2\)/);
  assert.match(first, /Tools: fake runtime installed/);
  assert.equal(read('setup.log'), 'unset|--flag\nunset|--flag\n', 'every attempt runs without COPILOT_HOME');

  assert.match(command('update').stdout, /Tools: fake runtime is ready/);
  assert.equal(read('setup.count').trim(), '2', 'a runtime that is present is not set up again');

  fs.rmSync(path.join(home, 'rt'), { recursive: true });
  const skipped = command('update', 0, {}, ['--no-tools']).stdout;
  assert.match(skipped, /Tools: fake runtime is missing and was not installed \(--no-tools\)\. Install it with: run the upstream setup by hand/);
  assert.equal(read('setup.count').trim(), '2');

  // A setup that exits 1 after the runtime is in place is accepted without a retry.
  fs.writeFileSync(path.join(home, 'late-failure'), '');
  const late = command('update').stdout;
  assert.match(late, /Tools: \.\/setup stopped early, but fake runtime is in place/);
  assert.doesNotMatch(late, /attempt 2/);
  assert.equal(read('setup.count').trim(), '3');
});

test('uninstall keeps installed tools; uninstall --all removes them after checking checkouts are clean', t => {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'astack-tools-'));
  t.after(() => fs.rmSync(work, { recursive: true, force: true }));
  const upstream = path.join(work, 'upstream');
  fs.mkdirSync(path.join(upstream, 'bin'), { recursive: true });
  fs.writeFileSync(path.join(upstream, 'setup'), 'mkdir -p "$HOME/rt/bin" && echo x > "$HOME/rt/bin/start"\n');
  fs.writeFileSync(path.join(upstream, 'bin', 'remove'), 'echo "$*" > "$HOME/remove.log"; rm -rf "$HOME/rt"\n');
  const git = (...args) => spawnSync('git', ['-C', upstream, '-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', '-c', 'commit.gpgsign=false', ...args], { encoding: 'utf8' });
  git('init');
  git('add', '.');
  git('commit', '-m', 'fixture');
  const flag = path.join(work, 'cli-flag');
  const node = process.execPath;
  const script = (name, body) => {
    const file = path.join(work, name);
    fs.writeFileSync(file, body);
    return `"${node}" "${file}"`;
  };
  const registry = {
    precedence: ['tools'],
    commandSkills: { plan: [], build: ['tooled'], test: [], ship: [] },
    sources: {
      tools: {
        repo: '',
        prerequisites: [
          {
            name: 'fake runtime',
            type: 'file',
            paths: ['~/rt/bin/start'],
            autoInstall: true,
            setup: { repo: upstream, dir: '~/upstream-checkout', args: [], attempts: 1, uninstall: ['bin/remove', '--force'] },
            required: true,
            fix: 'run the upstream setup by hand'
          },
          {
            name: 'fake cli',
            type: 'command',
            command: node,
            args: ['-e', `process.exit(require('fs').existsSync(${JSON.stringify(flag)}) ? 0 : 1)`],
            autoInstall: true,
            required: false,
            install: script('install.js', `require('fs').writeFileSync(${JSON.stringify(flag)}, 'ok');`),
            uninstall: script('uninstall.js', `require('fs').rmSync(${JSON.stringify(flag)});`),
            remove: ['~/browsers'],
            fix: 'see docs'
          }
        ],
        skills: { tooled: ['skills/tooled'] }
      }
    }
  };
  const { home, command } = fixture(t, registry);
  const present = file => fs.existsSync(path.join(home, file));
  const browsers = path.join(home, 'browsers');

  command('init', 0, {}, ['--only', 'build']);
  fs.mkdirSync(browsers);
  assert.match(command('uninstall').stdout, /Kept: tools astack installed/);
  assert.equal(present('.astack'), false);
  assert.equal(present('upstream-checkout') && present('rt') && present('browsers') && fs.existsSync(flag), true, 'plain uninstall keeps tools');

  command('init', 0, {}, ['--only', 'build']);
  fs.writeFileSync(path.join(home, 'upstream-checkout', 'notes'), 'unsaved work');
  assert.match(command('uninstall', 1, {}, ['--all']).stderr, /modified checkout/);
  assert.equal(present('.astack') && present('rt'), true, 'a modified checkout stops uninstall --all before anything is removed');
  fs.rmSync(path.join(home, 'upstream-checkout', 'notes'));

  command('uninstall', 0, {}, ['--all']);
  for (const file of ['.astack', 'upstream-checkout', 'rt', 'browsers']) assert.equal(present(file), false, file);
  assert.equal(fs.existsSync(flag), false);
  assert.match(fs.readFileSync(path.join(home, 'remove.log'), 'utf8'), /^--force/);
  assert.match(command('uninstall', 1, {}, ['--bogus']).stderr, /Unexpected arguments/);
});

test('doctor finds a prerequisite that npm installs as a .cmd shim on Windows', { skip: process.platform !== 'win32' }, t => {
  const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'astack-shim-'));
  t.after(() => fs.rmSync(bin, { recursive: true, force: true }));
  fs.writeFileSync(path.join(bin, 'shimtool.cmd'), '@echo shimtool 1.2.3\r\n');
  const registry = {
    precedence: ['tools'],
    commandSkills: { plan: [], build: ['tooled'], test: [], ship: [] },
    sources: {
      tools: {
        repo: '',
        prerequisites: [
          { name: 'shim tool', type: 'command', command: 'shimtool', args: ['--version'], required: false, install: 'npm install -g shimtool', fix: 'see docs' },
          { name: 'absent tool', type: 'command', command: 'no-such-tool-astack', args: ['--version'], required: false, install: 'npm install -g no-such-tool-astack', fix: 'see docs' }
        ],
        skills: { tooled: ['skills/tooled'] }
      }
    }
  };
  const { command } = fixture(t, registry);
  const pathKey = Object.keys(process.env).find(key => key.toLowerCase() === 'path');
  const env = { [pathKey]: `${bin}${path.delimiter}${process.env[pathKey]}` };
  command('init', 0, env, ['--only', 'build', '--no-tools']);
  const out = command('doctor', 0, env).stdout;
  assert.match(out, /\[PASS\].*shim tool.*shimtool 1\.2\.3/);
  // A command that does not exist still reports the install command as the fix.
  assert.match(out, /\[WARN\].*absent tool.*Fix: npm install -g no-such-tool-astack/);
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

test('state initialization detects stack, preserves existing notes, and excludes scratch state', t => {
  const { pkg, run, command } = fixture(t);
  const project = path.join(pkg, 'project');
  fs.mkdirSync(project);
  fs.writeFileSync(path.join(project, 'package.json'), JSON.stringify({
    dependencies: { next: '1', '@prisma/client': '1', '@supabase/supabase-js': '1' }
  }));
  run('git', ['init', project]);
  const exclude = path.join(project, '.git', 'info', 'exclude');
  fs.writeFileSync(exclude, '# keep this rule\n');

  command('state', 0, {}, [], project);
  const state = path.join(project, '.astack', 'STATE.md');
  const mistakes = path.join(project, '.astack', 'mistakes.md');
  const initialState = fs.readFileSync(state, 'utf8');
  assert.match(initialState, /Node\.js, Next\.js, Prisma, Supabase/);
  for (const line of [/^Goal: /m, /^Stack: Node\.js, Next\.js, Prisma, Supabase$/m, /^Decisions: /m, /^Open Blockers: /m,
    /^Test Status: PENDING$/m, /^Last Step: /m, /^Next Command: \/plan$/m]) {
    assert.match(initialState, line);
  }
  const starterRules = fs.readFileSync(mistakes, 'utf8');
  assert.match(starterRules, /server-only secrets/);
  assert.match(starterRules, /migration files.*RLS/);
  assert.match(fs.readFileSync(exclude, 'utf8'), /# keep this rule[\s\S]*\.astack\//);
  run('git', ['-C', project, 'check-ignore', '-q', '.astack/STATE.md']);

  fs.writeFileSync(state, 'user state\n');
  fs.writeFileSync(mistakes, 'user rule\n');
  command('state', 0, {}, [], project);
  assert.equal(fs.readFileSync(state, 'utf8'), 'user state\n');
  assert.equal(fs.readFileSync(mistakes, 'utf8'), 'user rule\n');
  assert.equal((fs.readFileSync(exclude, 'utf8').match(/\.astack\//g) || []).length, 1);
});

test('guard blocks protected writes and destructive commands; hooks merge and uninstall safely', t => {
  const { home, pkg, command, run } = fixture(t);
  const claudeSettings = path.join(home, '.claude', 'settings.json');
  const cursorHooks = path.join(home, '.cursor', 'hooks.json');
  fs.mkdirSync(path.dirname(claudeSettings), { recursive: true });
  fs.mkdirSync(path.dirname(cursorHooks), { recursive: true });
  fs.writeFileSync(claudeSettings, JSON.stringify({
    theme: 'keep',
    hooks: {
      PreToolUse: [{ matcher: 'Bash', hooks: [{ type: 'command', command: 'echo user-hook' }] }],
      Notification: [{ hooks: [{ type: 'command', command: 'echo notification' }] }]
    }
  }));
  fs.writeFileSync(cursorHooks, JSON.stringify({
    version: 1,
    hooks: {
      beforeShellExecution: [{ command: 'echo user-hook' }],
      afterFileEdit: [{ command: 'echo after-edit' }]
    }
  }));

  command('init', 0, {}, ['--hooks']);
  const storedGuard = path.join(home, '.astack', 'guard.js');
  assert.equal(fs.existsSync(storedGuard), true);
  const claude = JSON.parse(fs.readFileSync(claudeSettings, 'utf8'));
  const claudeEntries = claude.hooks.PreToolUse;
  assert.equal(claude.theme, 'keep');
  assert.equal(claude.hooks.Notification[0].hooks[0].command, 'echo notification');
  assert.equal(claudeEntries.length, 2);
  assert.match(claudeEntries[1].hooks[0].command, /guard\.js.*--hook/);
  const cursor = JSON.parse(fs.readFileSync(cursorHooks, 'utf8'));
  assert.equal(cursor.version, 1);
  assert.equal(cursor.hooks.beforeShellExecution.length, 2);
  assert.equal(cursor.hooks.afterFileEdit[0].command, 'echo after-edit');

  for (const blocked of [
    'rm -rf /',
    'echo secret > .env.local',
    'git reset --hard',
    'git push origin main --force',
    'DROP TABLE users',
    'API_KEY=hardcoded-secret-value'
  ]) {
    assert.match(command('guard', 1, {}, [blocked]).stderr, /Guard blocked:/);
  }
  assert.match(command('guard', 0, {}, ['echo hello']).stdout, /no violations/);
  const hookInput = JSON.stringify({ tool_input: { file_path: '.env.local', content: 'secret' } });
  const claudeResult = run(process.execPath, [path.join(pkg, 'bin', 'guard.js'), '--hook-claude'], 0, {},
    pkg, hookInput);
  const claudeDecision = JSON.parse(claudeResult.stdout);
  assert.equal(claudeDecision.hookSpecificOutput.permissionDecision, 'deny');
  const hookResult = run(process.execPath, [path.join(pkg, 'bin', 'guard.js'), '--hook-cursor'], 0, {},
    pkg, hookInput);
  const decision = JSON.parse(hookResult.stdout);
  assert.equal(decision.permission, 'deny');
  assert.equal(decision.user_message.startsWith('astack guard:'), true);
  const cliHookResult = command('guard', 1, {}, [], pkg, hookInput);
  assert.match(cliHookResult.stderr, /Guard blocked: writes to protected environment file/);

  command('uninstall');
  const remainingClaude = JSON.parse(fs.readFileSync(claudeSettings, 'utf8'));
  const remainingCursor = JSON.parse(fs.readFileSync(cursorHooks, 'utf8'));
  assert.equal(remainingClaude.hooks.PreToolUse.length, 1);
  assert.equal(remainingClaude.hooks.PreToolUse[0].hooks[0].command, 'echo user-hook');
  assert.equal(remainingClaude.hooks.Notification[0].hooks[0].command, 'echo notification');
  assert.equal(remainingCursor.hooks.beforeShellExecution.length, 1);
  assert.equal(remainingCursor.hooks.beforeShellExecution[0].command, 'echo user-hook');
  assert.equal(fs.existsSync(storedGuard), false);
});

test('init auto-wires guard hooks when the current project has an editor directory', t => {
  const { home, pkg, command } = fixture(t);
  const project = path.join(pkg, 'project');
  fs.mkdirSync(path.join(project, '.cursor'), { recursive: true });
  command('init', 0, {}, [], project);
  const config = JSON.parse(fs.readFileSync(path.join(home, '.cursor', 'hooks.json'), 'utf8'));
  assert.equal(config.version, 1);
  assert.match(config.hooks.beforeShellExecution[0].command, /guard\.js.*--hook/);
  assert.equal(fs.existsSync(path.join(home, '.claude', 'settings.json')), false);
});

test('rollback restores the latest tagged or stashed checkpoint and preserves current work', t => {
  const { pkg, command, run } = fixture(t);
  const project = path.join(pkg, 'rollback-project');
  fs.mkdirSync(project);
  run('git', ['init', project]);
  run('git', ['-C', project, 'config', 'user.name', 'Test']);
  run('git', ['-C', project, 'config', 'user.email', 'test@example.invalid']);
  const tracked = path.join(project, 'tracked.txt');
  fs.writeFileSync(tracked, 'committed state\n');
  run('git', ['-C', project, 'add', '.']);
  run('git', ['-C', project, 'commit', '-m', 'base']);
  run('git', ['-C', project, 'tag', 'astack-checkpoint-20261130T100000Z']);
  fs.writeFileSync(tracked, 'unwanted edits\n');
  fs.writeFileSync(path.join(project, 'untracked.txt'), 'preserve in backup\n');

  const restoredTag = command('rollback', 0, {}, [], project);
  assert.match(restoredTag.stdout, /Restored tag astack-checkpoint-/);
  assert.match(restoredTag.stdout, /mistakes\.md/);
  assert.equal(fs.readFileSync(tracked, 'utf8'), 'committed state\n');
  assert.equal(fs.existsSync(path.join(project, 'untracked.txt')), false);
  assert.match(run('git', ['-C', project, 'stash', 'list']).stdout, /astack-rollback-backup-/);

  fs.writeFileSync(tracked, 'checkpoint edits\n');
  run('git', ['-C', project, 'stash', 'push', '--include-untracked', '-m',
    'astack-checkpoint-20261130T100001Z']);
  fs.writeFileSync(tracked, 'later edits\n');
  const restoredStash = command('undo', 0, {}, [], project);
  assert.match(restoredStash.stdout, /Restored stash stash@\{/);
  assert.equal(fs.readFileSync(tracked, 'utf8'), 'checkpoint edits\n');
});
