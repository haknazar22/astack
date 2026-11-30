#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawnSync } = require('child_process');
const { recordSyncState, checkUpstreamUpdates } = require('./update-check');

const root = path.resolve(__dirname, '..');
const home = os.homedir();
const store = path.join(home, '.astack');
const registry = JSON.parse(fs.readFileSync(path.join(root, 'registry.json'), 'utf8'));
const wrappers = ['start', 'ideation', 'build', 'test', 'ship'];
const skillDirs = ['.github', '.copilot', '.agents', '.cursor', '.claude'].map(dir => path.join(home, dir, 'skills'));
const instructionFiles = [
  path.join(home, '.github', 'copilot-instructions.md'),
  path.join(home, '.codex', 'AGENTS.md'),
  path.join(home, '.cursor', 'rules', 'astack.mdc'),
  path.join(home, '.claude', 'CLAUDE.md')
];
const manifestFile = path.join(store, 'links.json');
const begin = '<!-- BEGIN ASTACK -->';
const end = '<!-- END ASTACK -->';

function git(args) {
  const result = spawnSync('git', args, { encoding: 'utf8', windowsHide: true });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`git ${args.join(' ')} failed: ${(result.stderr || result.stdout).trim()}`);
  return result.stdout.trim();
}

function exists(file) {
  try {
    fs.lstatSync(file);
    return true;
  } catch (error) {
    if (error.code === 'ENOENT') return false;
    throw error;
  }
}

function inside(parent, child) {
  const relative = path.relative(normalizePath(parent), normalizePath(child));
  return relative !== '' && !relative.startsWith('..' + path.sep) && relative !== '..' && !path.isAbsolute(relative);
}

function normalizePath(file) {
  const normalized = path.resolve(file);
  return process.platform === 'win32'
    ? normalized.replace(/^\\\\\?\\UNC\\/i, '\\\\').replace(/^\\\\\?\\/, '').toLowerCase()
    : normalized;
}

function linkTarget(file) {
  return normalizePath(path.resolve(path.dirname(file), fs.readlinkSync(file)));
}

function ownedLink(file) {
  if (!exists(file) || !fs.lstatSync(file).isSymbolicLink()) return false;
  const target = linkTarget(file);
  return ['src', 'skills', path.join('repo', 'skills')].some(dir => inside(path.join(store, dir), target));
}

function safeName(name) {
  if (!/^[a-z0-9][a-z0-9-]*$/.test(name)) throw new Error(`Invalid skill or source name: ${name}`);
  return name;
}

function previousNames() {
  if (!exists(manifestFile)) return [];
  const names = JSON.parse(fs.readFileSync(manifestFile, 'utf8'));
  if (!Array.isArray(names)) throw new Error(`Invalid link manifest: ${manifestFile}`);
  return names.map(safeName);
}

function checkClean(dir) {
  if (git(['-C', dir, 'status', '--porcelain', '--untracked-files=all'])) {
    throw new Error(`Refusing to overwrite or delete modified checkout: ${dir}`);
  }
}

function syncSource(name, source) {
  const dir = path.join(store, 'src', safeName(name));
  const candidates = Object.values(source.skills).flat().map(candidate => {
    if (!candidate || path.isAbsolute(candidate) || candidate.split('/').some(part => !part || part === '.' || part === '..')) {
      throw new Error(`Invalid candidate path: ${candidate}`);
    }
    return '/' + candidate;
  });
  if (!exists(dir)) {
    fs.mkdirSync(path.dirname(dir), { recursive: true });
    git(['clone', '--depth', '1', '--filter=blob:none', '--sparse', source.repo, dir]);
  } else {
    if (fs.lstatSync(dir).isSymbolicLink() || !exists(path.join(dir, '.git'))) {
      throw new Error(`Refusing to use non-checkout source: ${dir}`);
    }
    if (git(['-C', dir, 'remote', 'get-url', 'origin']) !== source.repo) {
      throw new Error(`Unexpected origin for ${dir}`);
    }
    checkClean(dir);
  }
  git(['-C', dir, 'fetch', '--depth', '1', 'origin']);
  git(['-C', dir, 'sparse-checkout', 'set', '--no-cone', ...new Set(candidates)]);
  git(['-C', dir, 'reset', '--hard', 'FETCH_HEAD']);
}

function resolvedSkills() {
  const skills = new Map();
  for (const name of registry.precedence) {
    const source = registry.sources[name];
    if (!source) throw new Error(`Unknown source in precedence: ${name}`);
    const dir = path.join(store, 'src', safeName(name));
    for (const [skill, candidates] of Object.entries(source.skills)) {
      safeName(skill);
      const target = candidates.map(candidate => path.join(dir, candidate))
        .find(candidate => fs.existsSync(path.join(candidate, 'SKILL.md')));
      if (!target) throw new Error(`Missing ${name}/${skill}; tried: ${candidates.join(', ')}`);
      skills.set(skill, target);
    }
  }
  for (const wrapper of wrappers) skills.set(wrapper, path.join(store, 'skills', wrapper));
  return skills;
}

function blockContent(content, replacement) {
  const start = content.indexOf(begin);
  const finish = content.indexOf(end);
  if (start === -1 && finish === -1) {
    return replacement ? content + (content && !content.endsWith('\n') ? '\n' : '') + replacement + '\n' : content;
  }
  if (start === -1 || finish < start || content.indexOf(begin, start + begin.length) !== -1 ||
      content.indexOf(end, finish + end.length) !== -1) {
    throw new Error('Malformed or duplicate astack instruction markers');
  }
  const after = finish + end.length;
  if (replacement) return content.slice(0, start) + replacement + content.slice(after);
  const newline = content.slice(after).match(/^\r?\n/);
  return content.slice(0, start) + content.slice(after + (newline ? newline[0].length : 0));
}

function instructions(replacement) {
  return instructionFiles.map(file => {
    const old = exists(file) ? fs.readFileSync(file, 'utf8') : '';
    return { file, old, updated: blockContent(old, replacement) };
  });
}

function writeInstructions(changes) {
  for (const { file, old, updated } of changes) {
    if (updated === old) continue;
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, updated);
  }
}

function install() {
  for (const dir of [store, path.join(store, 'src'), path.join(store, 'skills')]) {
    if (exists(dir) && fs.lstatSync(dir).isSymbolicLink()) throw new Error(`Refusing to use symlinked store path: ${dir}`);
  }
  const oldNames = previousNames();
  for (const name of registry.precedence) syncSource(name, registry.sources[name]);
  const skills = resolvedSkills();
  const block = fs.readFileSync(path.join(root, 'AGENTS.md'), 'utf8').trim();
  if (!block.startsWith(begin) || !block.endsWith(end)) throw new Error('AGENTS.md must contain an astack instruction block');
  const changes = instructions(block);
  for (const dir of skillDirs) {
    for (const name of skills.keys()) {
      const dest = path.join(dir, name);
      if (exists(dest) && !ownedLink(dest)) throw new Error(`Refusing to replace non-astack path: ${dest}`);
    }
  }
  for (const wrapper of wrappers) {
    const source = path.join(root, 'skills', wrapper);
    if (!fs.existsSync(path.join(source, 'SKILL.md'))) throw new Error(`Missing wrapper: ${source}`);
    fs.cpSync(source, path.join(store, 'skills', wrapper), { recursive: true });
  }
  for (const dir of skillDirs) {
    fs.mkdirSync(dir, { recursive: true });
    for (const name of oldNames) {
      const dest = path.join(dir, name);
      if (!skills.has(name) && ownedLink(dest)) fs.unlinkSync(dest);
    }
    for (const [name, target] of skills) {
      const dest = path.join(dir, name);
      if (ownedLink(dest)) fs.unlinkSync(dest);
      fs.symlinkSync(target, dest, process.platform === 'win32' ? 'junction' : 'dir');
    }
  }
  fs.writeFileSync(manifestFile, JSON.stringify([...skills.keys()], null, 2) + '\n');
  writeInstructions(changes);
  doctor();
  recordSyncState();
}

function doctor() {
  const skills = resolvedSkills();
  let missing = false;
  for (const dir of skillDirs) {
    for (const [name, target] of skills) {
      const dest = path.join(dir, name);
      const actual = ownedLink(dest) ? linkTarget(dest) : '';
      if (actual !== normalizePath(target) || !fs.existsSync(path.join(dest, 'SKILL.md'))) {
        console.error(`Missing or incorrect: ${dest}`);
        missing = true;
      }
    }
  }
  if (missing) throw new Error('Doctor found missing or incorrect skill links');
  console.log(`Doctor: ${skills.size} skills resolved in ${skillDirs.length} editor directories.`);
}

function uninstall() {
  const names = new Set([...previousNames(), ...wrappers, ...Object.values(registry.sources).flatMap(source => Object.keys(source.skills)),
    'frontend-design', 'polish', 'critique', 'deslop']);
  const changes = instructions('');
  if (exists(store) && fs.lstatSync(store).isSymbolicLink()) throw new Error(`Refusing to remove symlinked store: ${store}`);
  const sources = path.join(store, 'src');
  if (exists(sources) && fs.lstatSync(sources).isSymbolicLink()) throw new Error(`Refusing to remove symlinked sources: ${sources}`);
  const checkouts = [path.join(store, 'repo')];
  if (exists(sources)) checkouts.push(...fs.readdirSync(sources).map(name => path.join(sources, name)));
  for (const dir of checkouts) {
    if (!exists(dir)) continue;
    if (fs.lstatSync(dir).isSymbolicLink() || !exists(path.join(dir, '.git'))) {
      throw new Error(`Refusing to delete non-checkout source: ${dir}`);
    }
    checkClean(dir);
  }
  for (const dir of skillDirs) {
    for (const name of names) {
      const dest = path.join(dir, safeName(name));
      if (ownedLink(dest)) fs.unlinkSync(dest);
    }
  }
  writeInstructions(changes);
  if (exists(store)) fs.rmSync(store, { recursive: true });
  console.log('Uninstalled astack.');
}

try {
  const command = process.argv[2] || 'init';
  if (process.argv.length > 3) throw new Error('Unexpected arguments');
  if (command === 'init' || command === 'update') install();
  else if (command === 'doctor') doctor();
  else if (command === 'check') {
    checkUpstreamUpdates({ force: false }).then(({ updates }) => {
      if (updates.length) {
        console.log(`Upstream updates available (${updates.join(', ')}). Run: npx github:haknazar22/astack update`);
      }
    }).catch(error => {
      console.error(`astack: ${error.message}`);
      process.exitCode = 1;
    });
  }
  else if (command === 'uninstall') uninstall();
  else throw new Error(`Unknown command: ${command}. Use init, update, doctor, check, or uninstall.`);
} catch (error) {
  console.error(`astack: ${error.message}`);
  process.exitCode = 1;
}
