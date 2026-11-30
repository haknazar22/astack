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
  assert.deepEqual(registry.precedence,
    ['gstack', 'pstack', 'pocock', 'context7', 'superpowers', 'vercel-agent-skills', 'impeccable', 'agent-browser']);
  assert.deepEqual(Object.keys(registry.sources).sort(),
    ['agent-browser', 'context7', 'gstack', 'impeccable', 'pocock', 'pstack', 'superpowers', 'vercel-agent-skills']);
  for (const [command, skills] of Object.entries(registry.commandSkills)) {
    assert.ok(Array.isArray(skills), `${command} must map to a skill list`);
    for (const skill of skills) assert.ok(upstreamSkills.has(skill), `${command} references unregistered skill ${skill}`);
  }
});

test('workflows route only the requested background skills', () => {
  const registry = require('../registry.json');
  const root = path.resolve(__dirname, '..');
  assert.deepEqual(registry.commandSkills.start, []);
  assert.deepEqual(registry.commandSkills.ideation,
    ['office-hours', 'grill-me', 'find-docs', 'plan-ceo-review', 'plan-eng-review', 'autoplan', 'writing-plans']);
  assert.deepEqual(registry.commandSkills.build,
    ['poteto-mode', 'architect', 'how', 'blast-radius', 'systematic-debugging', 'test-driven-development',
      'subagent-driven-development', 'react-best-practices', 'impeccable']);
  assert.deepEqual(registry.commandSkills.test,
    ['create-verification-skill', 'systematic-debugging', 'benchmark-checklist', 'agent-browser', 'qa', 'critique']);
  assert.deepEqual(registry.commandSkills.ship, ['unslop', 'careful', 'gstack-ship']);
  assert.equal(registry.sources.pstack.skills['poteto-mode'][0], 'skills/poteto-mode');
  assert.deepEqual(registry.sources.pocock.skills['grill-me'], ['skills/productivity/grill-me']);
  assert.deepEqual(registry.sources.context7.skills['find-docs'], ['skills/find-docs']);
  assert.deepEqual(registry.sources.superpowers.skills['writing-plans'], ['skills/writing-plans']);
  assert.deepEqual(registry.sources.superpowers.skills['test-driven-development'], ['skills/test-driven-development']);
  assert.deepEqual(registry.sources.superpowers.skills['subagent-driven-development'], ['skills/subagent-driven-development']);
  assert.deepEqual(registry.sources['vercel-agent-skills'].skills['react-best-practices'],
    ['skills/react-best-practices']);
  assert.deepEqual(registry.sources.impeccable.skills.critique,
    ['.agents/skills/impeccable']);

  const build = fs.readFileSync(path.join(root, 'skills', 'build', 'SKILL.md'), 'utf8');
  const ideation = fs.readFileSync(path.join(root, 'skills', 'ideation', 'SKILL.md'), 'utf8');
  const verification = fs.readFileSync(path.join(root, 'skills', 'test', 'SKILL.md'), 'utf8');
  assert.match(build, /poteto-mode/);
  assert.match(build, /test-driven-development/);
  assert.match(build, /react-best-practices/);
  assert.match(build, /pstack rules in every sub-agent prompt/);
  assert.doesNotMatch(build, /wayfinder|Receipt/);
  assert.match(ideation, /gstack owns scope\/cuts\/trade-offs\/architecture/);
  assert.match(ideation, /no feature or scope\/architecture changes/);
  assert.match(verification, /create-verification-skill/);
  assert.match(verification, /benchmark-checklist/);
});

function fixture(t, sourceRegistry) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'astack-cli-test-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const home = path.join(root, 'home');
  const pkg = path.join(root, 'package');
  fs.mkdirSync(home);
  fs.mkdirSync(path.join(pkg, 'bin'), { recursive: true });
  fs.copyFileSync(cli, path.join(pkg, 'bin', 'cli.js'));
  fs.copyFileSync(path.resolve(__dirname, '..', 'bin', 'guard.js'), path.join(pkg, 'bin', 'guard.js'));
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
      start: [],
      ideation: ['old'],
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
  registry.commandSkills.ideation = [];
  saveRegistry();
  command('update');
  assert.equal(fs.existsSync(path.join(home, '.agents', 'skills', 'old')), false);
  const tampered = path.join(home, '.cursor', 'skills', 'build');
  fs.unlinkSync(tampered);
  const failure = command('doctor', 1);
  assert.match(failure.stdout, /\[MISSING\].*Skill link/);
  command('update');
  const unrelated = path.join(home, '.github', 'skills', 'start');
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

test('all registry skill paths resolve while only the five wrappers are linked', t => {
  const { home, command } = fixture(t, require('../registry.json'));
  command('init');
  for (const dir of dirs) {
    const skills = path.join(home, dir, 'skills');
    assert.deepEqual(fs.readdirSync(skills).sort(), [...wrappers].sort());
    for (const wrapper of wrappers) {
      assert.equal(fs.existsSync(path.join(skills, wrapper, 'SKILL.md')), true);
    }
  }
  command('doctor', 0, {}, ['--links-only']);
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
    for (const name of ['start', 'build', 'test', 'ship', 'shared', 'old']) {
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
    assert.equal(fs.existsSync(path.join(skills, 'shared')), false);
    assert.equal(fs.existsSync(path.join(skills, 'build', 'SKILL.md')), true);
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
  assert.match(fs.readFileSync(state, 'utf8'), /Node\.js, Next\.js, Prisma, Supabase/);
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

test('global instruction block stays under its word and token budget and docs match wrapper counts', () => {
  const root = path.resolve(__dirname, '..');
  assert.deepEqual(fs.readdirSync(path.join(root, 'skills')).sort(), [...wrappers].sort());
  const instructions = fs.readFileSync(path.join(root, 'AGENTS.md'), 'utf8');
  const words = instructions.trim().split(/\s+/).length;
  assert.ok(words <= 130, `global instruction block has ${words} words`);
  assert.ok(Math.round(words * 1.33) <= 180, `global instruction block estimates ${Math.round(words * 1.33)} tokens`);
  assert.match(instructions, /edit only task files/);
  assert.match(instructions, /astack-checkpoint-/);
  assert.match(instructions, /Never expose secrets\/API keys/);
  assert.match(instructions, /Never delete or weaken tests/);
  assert.match(instructions, /log each fix or user correction as one line/);
  assert.match(instructions, /fixed outside a workflow/);

  const readme = fs.readFileSync(path.join(root, 'README.md'), 'utf8');
  let total = 0;
  for (const wrapper of wrappers) {
    const skill = fs.readFileSync(path.join(root, 'skills', wrapper, 'SKILL.md'), 'utf8');
    const count = skill.trim().split(/\s+/).length;
    total += count;
    assert.ok(count <= 100, `/${wrapper} wrapper has ${count} words`);
    const row = readme.split(/\r?\n/).find(line => line.startsWith(`| \`/${wrapper}\` wrapper |`));
    assert.ok(row, `README has a row for /${wrapper}`);
    const metrics = row.match(/\|\s*(\d+)\s*\|\s*~?(\d+)\s*\|/);
    assert.ok(metrics, `README has word and token counts for /${wrapper}`);
    assert.equal(Number(metrics[1]), count);
    assert.equal(Number(metrics[2]), Math.round(count * 1.33));
  }
  assert.match(readme, new RegExp(`wrappers total ${total} words`));
  const globalRow = readme.match(/Default global instruction block\s+\|\s+(\d+)\s+\|\s+~(\d+)\s+\|/);
  assert.ok(globalRow);
  assert.equal(Number(globalRow[1]), words);
  assert.equal(Number(globalRow[2]), Math.round(words * 1.33));
});
