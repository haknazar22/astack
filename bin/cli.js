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
const selectionFile = path.join(store, 'selection.json');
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

function normalizeCommands(commands) {
  if (!Array.isArray(commands) || commands.length === 0) {
    throw new Error('Select at least one workflow command');
  }
  const selected = new Set(commands);
  const invalid = [...selected].filter(command => !wrappers.includes(command));
  if (invalid.length) throw new Error(`Unknown workflow command(s): ${invalid.join(', ')}. Choose from: ${wrappers.join(', ')}`);
  return wrappers.filter(command => selected.has(command));
}

function readSelection() {
  if (!exists(selectionFile)) return [...wrappers];
  if (fs.lstatSync(selectionFile).isSymbolicLink()) {
    throw new Error(`Refusing to use symlinked command selection: ${selectionFile}`);
  }
  const selection = JSON.parse(fs.readFileSync(selectionFile, 'utf8'));
  if (!selection || typeof selection !== 'object' || Array.isArray(selection)) {
    throw new Error(`Invalid command selection: ${selectionFile}`);
  }
  return normalizeCommands(selection.commands);
}

function writeSelection(commands) {
  if (exists(selectionFile) && fs.lstatSync(selectionFile).isSymbolicLink()) {
    throw new Error(`Refusing to overwrite symlinked command selection: ${selectionFile}`);
  }
  fs.writeFileSync(selectionFile, JSON.stringify({ commands }, null, 2) + '\n');
}

function checkClean(dir) {
  if (git(['-C', dir, 'status', '--porcelain', '--untracked-files=all'])) {
    throw new Error(`Refusing to overwrite or delete modified checkout: ${dir}`);
  }
}

function selectedSourceSkills(commands) {
  const selected = new Set();
  for (const command of commands) {
    const skills = registry.commandSkills[command];
    if (!Array.isArray(skills)) throw new Error(`Missing commandSkills entry for: ${command}`);
    for (const skill of skills) selected.add(safeName(skill));
  }

  const owners = new Map();
  for (const sourceName of registry.precedence) {
    const source = registry.sources[sourceName];
    if (!source) throw new Error(`Unknown source in precedence: ${sourceName}`);
    for (const skill of selected) {
      if (Object.prototype.hasOwnProperty.call(source.skills, skill)) owners.set(skill, sourceName);
    }
  }

  const missing = [...selected].filter(skill => !owners.has(skill));
  if (missing.length) throw new Error(`No upstream source registered for skill(s): ${missing.join(', ')}`);

  const bySource = new Map();
  for (const [skill, sourceName] of owners) {
    if (!bySource.has(sourceName)) bySource.set(sourceName, new Set());
    bySource.get(sourceName).add(skill);
  }
  return bySource;
}

function instructionBlock(commands) {
  const block = fs.readFileSync(path.join(root, 'AGENTS.md'), 'utf8').trim();
  if (!block.startsWith(begin) || !block.endsWith(end)) throw new Error('AGENTS.md must contain an astack instruction block');
  const selected = new Set(commands);
  const seen = new Set();
  const rendered = block.replace(/^<!-- ASTACK_COMMAND:([a-z0-9-]+) -->\r?\n([^\r\n]*)/gm, (line, command, content) => {
    if (!wrappers.includes(command) || seen.has(command)) throw new Error(`Invalid or duplicate AGENTS.md command marker: ${command}`);
    seen.add(command);
    return selected.has(command) ? content : '';
  });
  const missing = wrappers.filter(command => !seen.has(command));
  if (missing.length) throw new Error(`Missing AGENTS.md command marker(s): ${missing.join(', ')}`);
  return rendered.trim();
}

function syncSource(name, source, skillNames) {
  const dir = path.join(store, 'src', safeName(name));
  const candidates = [...skillNames].flatMap(skill => {
    const paths = source.skills[skill];
    if (!Array.isArray(paths)) throw new Error(`Missing ${name}/${skill} in registry`);
    return paths;
  }).map(candidate => {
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

function resolvedSkills(commands) {
  const skills = new Map();
  const sourceSkills = selectedSourceSkills(commands);
  for (const name of registry.precedence) {
    const selected = sourceSkills.get(name);
    if (!selected) continue;
    const source = registry.sources[name];
    const dir = path.join(store, 'src', safeName(name));
    for (const skill of selected) {
      const candidates = source.skills[skill];
      safeName(skill);
      const target = candidates.map(candidate => path.join(dir, candidate))
        .find(candidate => fs.existsSync(path.join(candidate, 'SKILL.md')));
      if (!target) throw new Error(`Missing ${name}/${skill}; tried: ${candidates.join(', ')}`);
      skills.set(skill, target);
    }
  }
  for (const wrapper of commands) skills.set(wrapper, path.join(store, 'skills', wrapper));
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

function diagnosticStatus(check, passed) {
  return passed ? 'PASS' : check.required === false ? 'WARN' : 'MISSING';
}

function firstOutputLine(result) {
  return `${result.stdout || ''}\n${result.stderr || ''}`.split(/\r?\n/).find(line => line.trim())?.trim().slice(0, 180) || '';
}

function resolveHomePath(file) {
  if (file === '~') return home;
  if (file.startsWith('~/')) return path.join(home, file.slice(2));
  if (file.startsWith('$GSTACK_ROOT/') && process.env.GSTACK_ROOT) {
    return path.join(process.env.GSTACK_ROOT, file.slice('$GSTACK_ROOT/'.length));
  }
  return path.resolve(file);
}

function bashExecutable() {
  if (process.platform !== 'win32') return 'bash';
  const git = spawnSync('where.exe', ['git.exe'], { encoding: 'utf8', windowsHide: true });
  if (git.status === 0) {
    for (const gitPath of git.stdout.split(/\r?\n/).filter(Boolean)) {
      const candidate = path.resolve(path.dirname(gitPath), '..', 'bin', 'bash.exe');
      if (exists(candidate)) return candidate;
    }
  }
  const bash = spawnSync('where.exe', ['bash.exe'], { encoding: 'utf8', windowsHide: true });
  if (bash.status === 0) return bash.stdout.split(/\r?\n/).find(Boolean) || 'bash';
  return 'bash';
}

function checkPrerequisite(check) {
  const fix = check.fix || '';
  if (check.type === 'command') {
    const result = spawnSync(check.command, check.args || [], {
      encoding: 'utf8',
      windowsHide: true,
      timeout: check.timeoutMs || 10_000
    });
    const passed = !result.error && result.status === 0;
    const detail = passed
      ? firstOutputLine(result) || 'command completed successfully'
      : result.error ? `${check.command}: ${result.error.message}` : firstOutputLine(result) || `exited with code ${result.status}`;
    return {
      status: diagnosticStatus(check, passed),
      result: detail,
      fix: passed ? '' : result.error?.code === 'ENOENT' && check.install ? check.install : fix
    };
  }

  if (check.type === 'file' || check.type === 'script') {
    const target = (check.paths || []).map(resolveHomePath).find(fs.existsSync);
    if (!target) {
      return {
        status: diagnosticStatus(check, false),
        result: `not found: ${(check.paths || []).join(' or ')}`,
        fix
      };
    }
    if (check.type === 'file') {
      return { status: 'PASS', result: target, fix: '' };
    }

    const shell = bashExecutable();
    const result = spawnSync(shell, [target.replace(/\\/g, '/'), ...(check.args || [])], {
      encoding: 'utf8',
      windowsHide: true,
      timeout: check.timeoutMs || 10_000
    });
    const passed = !result.error && result.status === 0;
    const detail = passed
      ? firstOutputLine(result) || 'check completed successfully'
      : result.error ? `${shell}: ${result.error.message}` : firstOutputLine(result) || `exited with code ${result.status}`;
    return { status: diagnosticStatus(check, passed), result: detail, fix: passed ? '' : fix };
  }

  throw new Error(`Unknown prerequisite check type: ${check.type}`);
}

function printDiagnostics(diagnostics) {
  const useColor = process.env.NO_COLOR === undefined &&
    (process.stdout.isTTY || (process.env.FORCE_COLOR && process.env.FORCE_COLOR !== '0'));
  const colors = { PASS: '\x1b[32m', WARN: '\x1b[33m', MISSING: '\x1b[31m' };
  console.log('STATUS     CHECK | RESULT | FIX');
  for (const item of diagnostics) {
    const label = `[${item.status}]`;
    const status = useColor ? `${colors[item.status]}${label}\x1b[0m` : label;
    console.log(`${status}${' '.repeat(Math.max(0, 9 - label.length))} ${item.check} | ${item.result}${item.fix ? ` | Fix: ${item.fix}` : ''}`);
  }
}

function install(commands) {
  for (const dir of [store, path.join(store, 'src'), path.join(store, 'skills')]) {
    if (exists(dir) && fs.lstatSync(dir).isSymbolicLink()) throw new Error(`Refusing to use symlinked store path: ${dir}`);
  }
  if (exists(selectionFile) && fs.lstatSync(selectionFile).isSymbolicLink()) {
    throw new Error(`Refusing to use symlinked command selection: ${selectionFile}`);
  }
  const oldNames = previousNames();
  const sourceSkills = selectedSourceSkills(commands);
  fs.mkdirSync(store, { recursive: true });
  for (const name of registry.precedence) {
    const selected = sourceSkills.get(name);
    if (selected) syncSource(name, registry.sources[name], selected);
  }
  const skills = resolvedSkills(commands);
  const block = instructionBlock(commands);
  const changes = instructions(block);
  for (const dir of skillDirs) {
    for (const name of skills.keys()) {
      const dest = path.join(dir, name);
      if (exists(dest) && !ownedLink(dest)) throw new Error(`Refusing to replace non-astack path: ${dest}`);
    }
  }
  fs.mkdirSync(path.join(store, 'skills'), { recursive: true });
  for (const wrapper of commands) {
    const source = path.join(root, 'skills', wrapper);
    if (!fs.existsSync(path.join(source, 'SKILL.md'))) throw new Error(`Missing wrapper: ${source}`);
    fs.cpSync(source, path.join(store, 'skills', wrapper), { recursive: true });
  }
  const managedNames = new Set([
    ...oldNames,
    ...wrappers,
    ...Object.values(registry.sources).flatMap(source => Object.keys(source.skills))
  ]);
  for (const dir of skillDirs) {
    fs.mkdirSync(dir, { recursive: true });
    for (const name of managedNames) {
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
  writeSelection(commands);
  doctor({ commands, includePrerequisites: false, detailed: false });
  recordSyncState();
}

function doctor({ commands = readSelection(), includePrerequisites = true, detailed = true } = {}) {
  commands = normalizeCommands(commands);
  const sourceSkills = selectedSourceSkills(commands);
  const skills = resolvedSkills(commands);
  const diagnostics = [];
  const managedNames = new Set([
    ...wrappers,
    ...Object.values(registry.sources).flatMap(source => Object.keys(source.skills))
  ]);
  for (const dir of skillDirs) {
    for (const [name, target] of skills) {
      const dest = path.join(dir, name);
      const actual = ownedLink(dest) ? linkTarget(dest) : '';
      const passed = actual === normalizePath(target) && fs.existsSync(path.join(dest, 'SKILL.md'));
      diagnostics.push({
        status: passed ? 'PASS' : 'MISSING',
        check: `Skill link ${dest}`,
        result: passed ? `target ${target}; SKILL.md present` : `expected target ${target} with SKILL.md`,
        fix: passed ? '' : 'npx github:haknazar22/astack update'
      });
    }
    for (const name of managedNames) {
      if (skills.has(name)) continue;
      const dest = path.join(dir, name);
      if (ownedLink(dest)) {
        diagnostics.push({
          status: 'MISSING',
          check: `Unselected skill link ${dest}`,
          result: `${name} is linked but not selected`,
          fix: 'npx github:haknazar22/astack update'
        });
      }
    }
  }

  const expectedBlock = instructionBlock(commands);
  for (const file of instructionFiles) {
    const content = exists(file) ? fs.readFileSync(file, 'utf8') : '';
    let passed = false;
    try {
      passed = blockContent(content, expectedBlock) === content;
    } catch (error) {
      if (error.message !== 'Malformed or duplicate astack instruction markers') throw error;
    }
    diagnostics.push({
      status: passed ? 'PASS' : 'MISSING',
      check: `Instruction block ${file}`,
      result: passed ? 'astack block is present and current' : 'astack block is missing, stale, or malformed',
      fix: passed ? '' : 'npx github:haknazar22/astack update'
    });
  }

  if (includePrerequisites) {
    for (const [sourceName, selected] of sourceSkills) {
      const source = registry.sources[sourceName];
      const skillsForSource = [...selected].join(', ');
      const prerequisites = source.prerequisites;
      if (!Array.isArray(prerequisites)) {
        throw new Error(`Invalid prerequisites for source: ${sourceName}`);
      }
      if (prerequisites.length === 0) {
        diagnostics.push({
          status: 'WARN',
          check: `${sourceName} prerequisites (${skillsForSource})`,
          result: 'no automated prerequisite checks are configured',
          fix: source.repo
        });
        continue;
      }
      for (const prerequisite of prerequisites) {
        const result = checkPrerequisite(prerequisite);
        diagnostics.push({
          ...result,
          check: `${sourceName}: ${prerequisite.name} (${skillsForSource})`
        });
      }
    }
  }

  const counts = diagnostics.reduce((totals, item) => {
    totals[item.status] += 1;
    return totals;
  }, { PASS: 0, WARN: 0, MISSING: 0 });
  if (detailed) {
    printDiagnostics(diagnostics);
    console.log(`Doctor: ${skills.size} skills across ${skillDirs.length} editor directories; ${counts.PASS} PASS, ${counts.WARN} WARN, ${counts.MISSING} MISSING.`);
  } else {
    console.log(`Doctor: ${skills.size} skills resolved in ${skillDirs.length} editor directories.`);
  }
  if (counts.MISSING) throw new Error(`Doctor found ${counts.MISSING} missing check(s)`);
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

function parseCommandList(value, option) {
  const names = value.split(',').map(name => name.trim());
  if (!value.trim() || names.some(name => !name)) {
    throw new Error(`${option} requires a comma-separated list of workflow commands`);
  }
  return normalizeCommands(names);
}

function parseSelectionArgs(args) {
  let only = null;
  let skip = null;
  for (let index = 0; index < args.length; index += 1) {
    const argument = args[index];
    let option;
    let value;
    if (argument === '--only' || argument === '--skip') {
      option = argument;
      value = args[index + 1];
      if (!value || value.startsWith('--')) throw new Error(`${option} requires a comma-separated list of workflow commands`);
      index += 1;
    } else if (argument.startsWith('--only=')) {
      option = '--only';
      value = argument.slice('--only='.length);
    } else if (argument.startsWith('--skip=')) {
      option = '--skip';
      value = argument.slice('--skip='.length);
    } else {
      throw new Error(`Unexpected argument: ${argument}`);
    }

    if (option === '--only') {
      if (only) throw new Error('--only may be specified once');
      only = parseCommandList(value, option);
    } else {
      if (skip) throw new Error('--skip may be specified once');
      skip = parseCommandList(value, option);
    }
  }
  if (only && skip) throw new Error('Use either --only or --skip, not both');
  if (only) return only;
  if (skip) {
    const selected = wrappers.filter(command => !skip.includes(command));
    if (!selected.length) throw new Error('At least one workflow command must remain selected');
    return selected;
  }
  return null;
}

function helpText() {
  return [
    'Usage: astack [init] [--only <commands> | --skip <commands>]',
    '       astack update [--only <commands> | --skip <commands>]',
    '       astack doctor [--links-only]',
    '       astack check',
    '       astack uninstall',
    '',
    `Workflow commands: ${wrappers.join(', ')}`,
    'Selection applies to init/update; update and doctor reuse ~/.astack/selection.json by default.'
  ].join('\n');
}

function main() {
  const args = process.argv.slice(2);
  if (args.includes('--help') || args.includes('-h')) {
    console.log(helpText());
    return;
  }

  const commands = new Set(['init', 'update', 'doctor', 'check', 'uninstall']);
  let command = 'init';
  if (args.length && commands.has(args[0])) {
    command = args.shift();
  } else if (args.length && !args[0].startsWith('-')) {
    throw new Error(`Unknown command: ${args[0]}. Use init, update, doctor, check, or uninstall.`);
  }

  if (command === 'init' || command === 'update') {
    const selected = parseSelectionArgs(args) || (command === 'update' ? readSelection() : [...wrappers]);
    install(selected);
  } else if (command === 'doctor') {
    const linksOnly = args.length === 1 && args[0] === '--links-only';
    if (args.length && !linksOnly) throw new Error('Unexpected argument for doctor');
    doctor({ includePrerequisites: !linksOnly });
  } else if (command === 'check') {
    if (args.length) throw new Error('Unexpected arguments');
    checkUpstreamUpdates({ force: false }).then(({ updates }) => {
      if (updates.length) {
        console.log(`Upstream updates available (${updates.join(', ')}). Run: npx github:haknazar22/astack update`);
      }
    }).catch(error => {
      console.error(`astack: ${error.message}`);
      process.exitCode = 1;
    });
  } else if (command === 'uninstall') {
    if (args.length) throw new Error('Unexpected arguments');
    uninstall();
  }
}

try {
  main();
} catch (error) {
  console.error(`astack: ${error.message}`);
  process.exitCode = 1;
}
