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

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'astack-cli-test-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const home = path.join(root, 'home');
  const pkg = path.join(root, 'package');
  fs.mkdirSync(home);
  fs.mkdirSync(path.join(pkg, 'bin'), { recursive: true });
  fs.copyFileSync(cli, path.join(pkg, 'bin', 'cli.js'));
  fs.copyFileSync(path.resolve(__dirname, '..', 'bin', 'update-check.js'), path.join(pkg, 'bin', 'update-check.js'));
  fs.writeFileSync(path.join(pkg, 'AGENTS.md'), '<!-- BEGIN ASTACK -->\nastack instructions\n<!-- END ASTACK -->\n');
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
  function run(program, args, expected = 0) {
    const result = spawnSync(program, args, { env, encoding: 'utf8' });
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
    sources: {
      first: { repo: first, skills: { shared: ['not-here', 'skills/shared'], old: ['skills/old'] } },
      second: { repo: second, skills: { shared: ['shared'] } }
    }
  };
  function saveRegistry() {
    fs.writeFileSync(path.join(pkg, 'registry.json'), JSON.stringify(registry));
  }
  saveRegistry();
  return {
    home, registry, saveRegistry,
    command: (name, expected = 0) => run(process.execPath, [path.join(pkg, 'bin', 'cli.js'), name], expected)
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
  saveRegistry();
  command('update');
  assert.equal(fs.existsSync(path.join(home, '.agents', 'skills', 'old')), false);
  const tampered = path.join(home, '.cursor', 'skills', 'shared');
  fs.unlinkSync(tampered);
  const failure = command('doctor', 1);
  assert.match(failure.stderr, /Missing or incorrect/);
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
  const tracked = path.join(home, '.astack', 'src', 'first', 'skills', 'shared', 'SKILL.md');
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
