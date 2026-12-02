#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawnSync } = require('child_process');
const { recordSyncState, checkUpstreamUpdates } = require('./update-check');
const guard = require('./guard');

const root = path.resolve(__dirname, '..');
const home = os.homedir();
const store = path.join(home, '.astack');
const registry = JSON.parse(fs.readFileSync(path.join(root, 'registry.json'), 'utf8'));
const wrappers = ['plan', 'build', 'test', 'ship'];
// Installs from before /start and /ideation became /plan still carry the old names in selection.json and --only.
const legacyCommands = { start: 'plan', ideation: 'plan' };
const openCodeHome = path.join(home, '.config', 'opencode');
const skillDirs = [...['.github', '.copilot', '.agents', '.cursor', '.claude'].map(dir => path.join(home, dir, 'skills')),
  path.join(openCodeHome, 'skills')];
const instructionFiles = [
  path.join(home, '.github', 'copilot-instructions.md'),
  path.join(home, '.codex', 'AGENTS.md'),
  path.join(home, '.cursor', 'rules', 'astack.mdc'),
  path.join(home, '.claude', 'CLAUDE.md'),
  path.join(openCodeHome, 'AGENTS.md')
];
const commandDir = path.join(openCodeHome, 'commands');
// OpenCode runs /plan from a command file, not from a skill. The file only names the skill, so the workflow text lives in one place.
const commandMarker = '<!-- astack command -->';
const manifestFile = path.join(store, 'links.json');
const selectionFile = path.join(store, 'selection.json');
const begin = '<!-- BEGIN ASTACK -->';
const end = '<!-- END ASTACK -->';

// Agents cannot expand "~" in every tool, so installed text carries the absolute store path.
function withAbsolutePaths(text) {
  return text.split('~/.astack').join(store.replace(/\\/g, '/'));
}

// A partial install must say which commands exist, or the model routes to one that is missing.
function withInstalledCommands(text, commands) {
  if (commands.length === wrappers.length) return text;
  const list = commands.map(command => `\`/${command}\``).join(', ');
  return `${text.trimEnd()}\n\n## Installed commands\n\nOnly these astack commands are installed: ${list}. ` +
    'If a step or reply names another astack command, do not run it. ' +
    'Tell the user it is not installed, and end with `//Next:` and the manual step instead.\n';
}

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
  const selected = new Set(commands.map(command => legacyCommands[command] || command));
  const invalid = [...selected].filter(command => !wrappers.includes(command));
  if (invalid.length) throw new Error(`Unknown workflow command(s): ${invalid.join(', ')}. Choose from: ${wrappers.join(', ')}`);
  return wrappers.filter(command => selected.has(command));
}

// Standalone skills are upstream skills linked as their own editor commands, on top of the workflows.
function upstreamSkillNames() {
  return Object.values(registry.sources).flatMap(source => Object.keys(source.skills));
}

function normalizeSkills(skills = []) {
  if (!Array.isArray(skills)) throw new Error('Select skills as a list');
  const known = upstreamSkillNames();
  const invalid = skills.filter(skill => !known.includes(skill));
  if (invalid.length) throw new Error(`Unknown skill(s): ${invalid.join(', ')}. Choose from: ${known.join(', ')}`);
  return [...new Set(skills)];
}

function readSelection() {
  if (!exists(selectionFile)) return { commands: [...wrappers], skills: [] };
  if (fs.lstatSync(selectionFile).isSymbolicLink()) {
    throw new Error(`Refusing to use symlinked command selection: ${selectionFile}`);
  }
  const selection = JSON.parse(fs.readFileSync(selectionFile, 'utf8'));
  if (!selection || typeof selection !== 'object' || Array.isArray(selection)) {
    throw new Error(`Invalid command selection: ${selectionFile}`);
  }
  return { commands: normalizeCommands(selection.commands), skills: normalizeSkills(selection.skills) };
}

function writeSelection(selection) {
  if (exists(selectionFile) && fs.lstatSync(selectionFile).isSymbolicLink()) {
    throw new Error(`Refusing to overwrite symlinked command selection: ${selectionFile}`);
  }
  fs.writeFileSync(selectionFile, JSON.stringify(selection, null, 2) + '\n');
}

function checkClean(dir) {
  if (git(['-C', dir, 'status', '--porcelain', '--untracked-files=all'])) {
    throw new Error(`Refusing to overwrite or delete modified checkout: ${dir}`);
  }
}

function selectedSourceSkills(commands, extra = []) {
  const selected = new Set(extra.map(safeName));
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
  const file = fs.readFileSync(path.join(root, 'AGENTS.md'), 'utf8');
  const start = file.indexOf(begin);
  const finish = file.indexOf(end);
  if (start === -1 || finish < start) throw new Error('AGENTS.md must contain an astack instruction block');
  // Only the marked region is installed; the rest of AGENTS.md is guidance for contributors.
  const block = file.slice(start, finish + end.length);
  const selected = new Set(commands);
  const seen = new Set();
  const rendered = block.replace(/^<!-- ASTACK_COMMAND:([a-z0-9-]+) -->\r?\n([^\r\n]*)(\r?\n)?/gm, (line, command, content, newline = '') => {
    if (!wrappers.includes(command) || seen.has(command)) throw new Error(`Invalid or duplicate AGENTS.md command marker: ${command}`);
    seen.add(command);
    // An unselected command drops its whole line, so no blank line is left behind.
    return selected.has(command) ? content + newline : '';
  });
  const missing = wrappers.filter(command => !seen.has(command));
  if (missing.length) throw new Error(`Missing AGENTS.md command marker(s): ${missing.join(', ')}`);
  return withAbsolutePaths(rendered.trim());
}

function syncSource(name, source, skillNames) {
  const dir = path.join(store, 'src', safeName(name));
  const candidates = [...skillNames].flatMap(skill => {
    const paths = source.skills[skill];
    if (!Array.isArray(paths)) throw new Error(`Missing ${name}/${skill} in registry`);
    return paths;
  }).map(candidate => {
    // "." is a skill whose SKILL.md sits at the repo root.
    if (candidate === '.') return '/*';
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

function resolvedSkills(commands, extra = []) {
  const skills = new Map();
  const sourceSkills = selectedSourceSkills(commands, extra);
  for (const name of registry.precedence) {
    const selected = sourceSkills.get(name);
    if (!selected) continue;
    const source = registry.sources[name];
    const dir = path.join(store, 'src', safeName(name));
    for (const skill of selected) {
      const candidates = source.skills[skill];
      safeName(skill);
      const found = candidates.map(candidate => path.join(dir, candidate))
        .find(candidate => fs.existsSync(path.join(candidate, 'SKILL.md')));
      if (!found) throw new Error(`Missing ${name}/${skill}; tried: ${candidates.join(', ')}`);
      if (extra.includes(skill)) skills.set(skill, found);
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

function commandFile(name) {
  return path.join(commandDir, `${name}.md`);
}

function commandText(name) {
  return `---\ndescription: astack ${name} workflow\n---\n${commandMarker}\n` +
    `Load the astack "${name}" skill with the skill tool, using id "${name}", and follow it for this request: $ARGUMENTS\n`;
}

// A regular file that carries the marker is astack's. Anything else in the commands folder belongs to the user.
function ownedCommand(file) {
  if (!exists(file) || !fs.lstatSync(file).isFile()) return false;
  return fs.readFileSync(file, 'utf8').includes(commandMarker);
}

function guardHookCommand(editor) {
  const quote = value => `"${value.replace(/"/g, '\\"')}"`;
  return `${quote(process.execPath)} ${quote(path.join(store, 'guard.js'))} --hook-${editor}`;
}

function readConfig(file) {
  if (!exists(file)) return { config: {}, old: null };
  if (fs.lstatSync(file).isSymbolicLink()) throw new Error(`Refusing to edit symlinked editor settings: ${file}`);
  const old = fs.readFileSync(file, 'utf8');
  const config = JSON.parse(old);
  if (!config || typeof config !== 'object' || Array.isArray(config)) {
    throw new Error(`Invalid editor settings: ${file}`);
  }
  return { config, old };
}

function writeConfig(file, config, old) {
  const updated = JSON.stringify(config, null, 2) + '\n';
  if (old === null && Object.keys(config).length === 0) return;
  if (updated === old) return;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, updated);
}

function configureClaudeHook(enabled) {
  const file = path.join(home, '.claude', 'settings.json');
  const { config, old } = readConfig(file);
  const hooks = config.hooks === undefined ? {} : config.hooks;
  if (!hooks || typeof hooks !== 'object' || Array.isArray(hooks)) throw new Error(`Invalid hooks in ${file}`);
  const entries = hooks.PreToolUse === undefined ? [] : hooks.PreToolUse;
  if (!Array.isArray(entries)) throw new Error(`Invalid PreToolUse hooks in ${file}`);
  const command = guardHookCommand('claude');
  const kept = entries.filter(entry => !entry || !Array.isArray(entry.hooks) ||
    !entry.hooks.some(hook => isGuardCommand(hook.command, 'claude')));
  if (enabled) {
    kept.push({
      matcher: 'Bash|Write|Edit',
      hooks: [{ type: 'command', command }]
    });
  }
  if (kept.length) hooks.PreToolUse = kept;
  else delete hooks.PreToolUse;
  if (Object.keys(hooks).length) config.hooks = hooks;
  else delete config.hooks;
  writeConfig(file, config, old);
}

function configureCursorHook(enabled) {
  const file = path.join(home, '.cursor', 'hooks.json');
  const { config, old } = readConfig(file);
  const hooks = config.hooks === undefined ? {} : config.hooks;
  if (!hooks || typeof hooks !== 'object' || Array.isArray(hooks)) throw new Error(`Invalid hooks in ${file}`);
  const entries = hooks.beforeShellExecution === undefined ? [] : hooks.beforeShellExecution;
  if (!Array.isArray(entries)) throw new Error(`Invalid beforeShellExecution hooks in ${file}`);
  const command = guardHookCommand('cursor');
  const kept = entries.filter(entry => !entry || !isGuardCommand(entry.command, 'cursor'));
  if (enabled) kept.push({ command });
  if (kept.length) hooks.beforeShellExecution = kept;
  else delete hooks.beforeShellExecution;
  if (enabled && config.version === undefined) config.version = 1;
  if (Object.keys(hooks).length) config.hooks = hooks;
  else delete config.hooks;
  writeConfig(file, config, old);
}

function isGuardCommand(command, editor) {
  if (typeof command !== 'string') return false;
  const normalize = value => value.replace(/[\\/]+/g, '/').toLowerCase();
  return normalize(command).includes(normalize(path.join(store, 'guard.js'))) &&
    normalize(command).includes(`--hook-${editor}`);
}

function configureHooks(enabled) {
  const selected = typeof enabled === 'boolean' ? { claude: enabled, cursor: enabled } : enabled;
  configureClaudeHook(selected.claude);
  configureCursorHook(selected.cursor);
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
    const options = { encoding: 'utf8', windowsHide: true, timeout: check.timeoutMs || 10_000 };
    let result = spawnSync(check.command, check.args || [], options);
    let missing = result.error?.code === 'ENOENT';
    if (missing && process.platform === 'win32') {
      // npm installs a .cmd shim on Windows, and spawn cannot start one without a shell.
      result = spawnSync([check.command, ...(check.args || [])].join(' '), { ...options, shell: true });
      missing = result.status !== 0;
    }
    const passed = !result.error && result.status === 0;
    const detail = passed
      ? firstOutputLine(result) || 'command completed successfully'
      : result.error ? `${check.command}: ${result.error.message}` : firstOutputLine(result) || `exited with code ${result.status}`;
    return {
      status: diagnosticStatus(check, passed),
      result: detail,
      fix: passed ? '' : missing && check.install ? check.install : fix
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

  // A launcher inside an upstream checkout, such as Impeccable's. Its first run may download and verify its own engine.
  if (check.type === 'source-command') {
    const target = path.join(store, 'src', safeName(check.source), process.platform === 'win32' ? check.windows : check.posix);
    if (!exists(target)) return { status: diagnosticStatus(check, false), result: `not found: ${target}`, fix };
    const command = `${process.platform === 'win32' ? '' : 'sh '}"${target}" ${(check.args || []).join(' ')}`.trim();
    const result = spawnSync(command, { shell: true, encoding: 'utf8', windowsHide: true, timeout: check.timeoutMs || 180_000 });
    const passed = !result.error && result.status === 0 && (!check.expect || (result.stdout || '').includes(check.expect));
    const detail = passed
      ? firstOutputLine(result) || 'check completed successfully'
      : result.error ? result.error.message : firstOutputLine(result) || `exited with code ${result.status}`;
    return { status: diagnosticStatus(check, passed), result: detail, fix: passed ? '' : fix };
  }

  throw new Error(`Unknown prerequisite check type: ${check.type}`);
}

// Runs an upstream's own ./setup from a full checkout. gstack's skills call helper scripts that only its setup installs.
// On Windows a rename can fail while an editor or scanner holds the target folder, which stops setup after the runtime is in
// place, so a failed run counts as done once the probe passes. Otherwise it is retried, because setup is idempotent.
// COPILOT_HOME is removed because gstack's setup refuses to run when it is set.
function runSetup(spec, check) {
  const dir = resolveHomePath(spec.dir);
  if (!exists(path.join(dir, 'setup'))) {
    if (exists(dir) && fs.readdirSync(dir).length) {
      console.log(`Tools: ${dir} is not a checkout of ${spec.repo}, so its setup was not run.`);
      return;
    }
    fs.mkdirSync(path.dirname(dir), { recursive: true });
    console.log(`Tools: cloning ${spec.repo} to ${dir}`);
    const clone = spawnSync('git', ['clone', '--quiet', '--single-branch', '--depth', '1', spec.repo, dir], { encoding: 'utf8', windowsHide: true, timeout: 600_000 });
    if (clone.error || clone.status !== 0) {
      console.log(`Tools: git clone failed: ${clone.error ? clone.error.message : firstOutputLine(clone) || `exit ${clone.status}`}`);
      return;
    }
  }
  const env = { ...process.env };
  delete env.COPILOT_HOME;
  for (let attempt = 1; attempt <= (spec.attempts || 1); attempt++) {
    console.log(`Tools: running ./setup ${spec.args.join(' ')} in ${dir}${attempt > 1 ? ` (attempt ${attempt})` : ' (the first run can take several minutes)'}`);
    const result = spawnSync(bashExecutable(), ['./setup', ...spec.args], { cwd: dir, env, encoding: 'utf8', windowsHide: true, timeout: 900_000, maxBuffer: 256 * 1024 * 1024 });
    if (!result.error && result.status === 0) return;
    const tail = `${result.stdout || ''}\n${result.stderr || ''}`.split(/\r?\n/).filter(line => line.trim()).slice(-3).join(' | ');
    console.log(`Tools: ./setup failed: ${result.error ? result.error.message : tail || `exit ${result.status}`}`);
    if (checkPrerequisite(check).status === 'PASS') {
      console.log(`Tools: ./setup stopped early, but ${check.name} is in place. Run ./setup again in ${dir} to finish the rest.`);
      return;
    }
  }
}

// Installs the tools that a selected skill needs and astack can set up itself. A failure only warns, because doctor
// reports the same gap and a missing browser tool must not block the skills that need no browser.
function installTools(sourceSkills, { skip }) {
  for (const [sourceName] of sourceSkills) {
    for (const check of registry.sources[sourceName].prerequisites) {
      if (!check.autoInstall) continue;
      if (checkPrerequisite(check).status === 'PASS') {
        console.log(`Tools: ${check.name} is ready.`);
        continue;
      }
      if (skip) {
        const hint = check.install || (check.setup && check.fix);
        console.log(`Tools: ${check.name} is missing and was not installed (--no-tools).${hint ? ` Install it with: ${hint}` : ''}`);
        continue;
      }
      if (check.setup) runSetup(check.setup, check);
      else if (check.install) {
        for (const command of [check.install, ...(check.postInstall || [])]) {
          console.log(`Tools: running ${command}`);
          const result = spawnSync(command, { shell: true, encoding: 'utf8', windowsHide: true, cwd: store, timeout: 600_000 });
          if (result.error || result.status !== 0) {
            console.log(`Tools: ${command} failed: ${result.error ? result.error.message : firstOutputLine(result) || `exit ${result.status}`}`);
            break;
          }
        }
      }
      const after = checkPrerequisite(check);
      console.log(after.status === 'PASS'
        ? `Tools: ${check.name} installed (${after.result}).`
        : `Tools: ${check.name} is still missing (${after.result}). ${after.fix || check.install || ''}`.trim());
    }
  }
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

// Wrappers run this pinned copy (not npx), so `state` and `checkpoint` work offline and never fetch new code.
function installPackageCopy() {
  const copy = path.join(store, 'pkg');
  if (normalizePath(root) === normalizePath(copy)) return;
  fs.rmSync(copy, { recursive: true, force: true });
  for (const entry of ['bin', 'skills', 'AGENTS.md', 'registry.json']) {
    fs.cpSync(path.join(root, entry), path.join(copy, entry), { recursive: true });
  }
}

function install(commands, { hooks: enableHooks = false, skills: extra = [], tools = true } = {}) {
  for (const dir of [store, path.join(store, 'src'), path.join(store, 'skills'), path.join(store, 'pkg')]) {
    if (exists(dir) && fs.lstatSync(dir).isSymbolicLink()) throw new Error(`Refusing to use symlinked store path: ${dir}`);
  }
  if (exists(selectionFile) && fs.lstatSync(selectionFile).isSymbolicLink()) {
    throw new Error(`Refusing to use symlinked command selection: ${selectionFile}`);
  }
  const oldNames = previousNames();
  const sourceSkills = selectedSourceSkills(commands, extra);
  fs.mkdirSync(store, { recursive: true });
  for (const name of registry.precedence) {
    const selected = sourceSkills.get(name);
    if (selected) syncSource(name, registry.sources[name], selected);
  }
  installTools(sourceSkills, { skip: !tools || Boolean(process.env.ASTACK_NO_TOOLS) });
  const skills = resolvedSkills(commands, extra);
  const block = instructionBlock(commands);
  const changes = instructions(block);
  for (const dir of skillDirs) {
    for (const name of skills.keys()) {
      const dest = path.join(dir, name);
      if (exists(dest) && !ownedLink(dest)) throw new Error(`Refusing to replace non-astack path: ${dest}`);
    }
  }
  for (const name of commands) {
    const dest = commandFile(name);
    if (exists(dest) && !ownedCommand(dest)) throw new Error(`Refusing to replace non-astack path: ${dest}`);
  }
  fs.mkdirSync(path.join(store, 'skills'), { recursive: true });
  for (const wrapper of commands) {
    const source = path.join(root, 'skills', wrapper);
    if (!fs.existsSync(path.join(source, 'SKILL.md'))) throw new Error(`Missing wrapper: ${source}`);
    const installed = path.join(store, 'skills', wrapper);
    fs.cpSync(source, installed, { recursive: true });
    const skillFile = path.join(installed, 'SKILL.md');
    fs.writeFileSync(skillFile, withInstalledCommands(withAbsolutePaths(fs.readFileSync(skillFile, 'utf8')), commands));
  }
  installPackageCopy();
  fs.copyFileSync(path.join(root, 'bin', 'guard.js'), path.join(store, 'guard.js'));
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
  fs.mkdirSync(commandDir, { recursive: true });
  for (const name of wrappers) {
    const dest = commandFile(name);
    if (commands.includes(name)) fs.writeFileSync(dest, commandText(name));
    else if (ownedCommand(dest)) fs.unlinkSync(dest);
  }
  fs.writeFileSync(manifestFile, JSON.stringify([...skills.keys()], null, 2) + '\n');
  writeInstructions(changes);
  writeSelection({ commands, skills: extra });
  const projectClaude = exists(path.resolve(process.cwd(), '.claude'));
  const projectCursor = exists(path.resolve(process.cwd(), '.cursor'));
  if (enableHooks || projectClaude || projectCursor) {
    configureHooks({
      claude: enableHooks || projectClaude,
      cursor: enableHooks || projectCursor
    });
  }
  doctor({ selection: { commands, skills: extra }, includePrerequisites: false, detailed: false });
  recordSyncState();
}

function doctor({ selection = readSelection(), includePrerequisites = true, detailed = true } = {}) {
  const commands = normalizeCommands(selection.commands);
  const extra = normalizeSkills(selection.skills);
  const sourceSkills = selectedSourceSkills(commands, extra);
  const skills = resolvedSkills(commands, extra);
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

  for (const name of wrappers) {
    const dest = commandFile(name);
    if (commands.includes(name)) {
      const passed = ownedCommand(dest) && fs.readFileSync(dest, 'utf8') === commandText(name);
      diagnostics.push({
        status: passed ? 'PASS' : 'MISSING',
        check: `Command file ${dest}`,
        result: passed ? `loads the ${name} skill` : `expected the astack /${name} command`,
        fix: passed ? '' : 'npx github:haknazar22/astack update'
      });
    } else if (ownedCommand(dest)) {
      diagnostics.push({
        status: 'MISSING',
        check: `Unselected command file ${dest}`,
        result: `/${name} is linked but not selected`,
        fix: 'npx github:haknazar22/astack update'
      });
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

  const cliCopy = path.join(store, 'pkg', 'bin', 'astack.js');
  diagnostics.push({
    status: exists(cliCopy) ? 'PASS' : 'MISSING',
    check: `CLI copy ${cliCopy}`,
    result: exists(cliCopy) ? 'present' : 'missing; /plan and /build need it',
    fix: exists(cliCopy) ? '' : 'npx github:haknazar22/astack update'
  });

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

// `uninstall --all` removes what installTools set up. It is opt-in because a tool can predate astack or serve other projects.
// Checkouts are validated first, so a modified one stops the run before anything is removed.
function toolRemovals() {
  const removals = [];
  for (const source of Object.values(registry.sources)) {
    for (const check of source.prerequisites) {
      if (!check.autoInstall) continue;
      const checkout = check.setup && resolveHomePath(check.setup.dir);
      if (checkout && exists(checkout)) {
        if (fs.lstatSync(checkout).isSymbolicLink() || !exists(path.join(checkout, '.git'))) {
          throw new Error(`Refusing to delete non-checkout tool directory: ${checkout}`);
        }
        checkClean(checkout);
      }
      removals.push({ check, checkout: checkout && exists(checkout) ? checkout : null });
    }
  }
  return removals;
}

function removeTools(removals) {
  const env = { ...process.env };
  delete env.COPILOT_HOME;
  for (const { check, checkout } of removals) {
    const step = (file, args, options) => {
      const result = spawnSync(file, args, { stdio: 'inherit', windowsHide: true, timeout: 600_000, ...options });
      if (result.error || result.status !== 0) {
        throw new Error(`Removing ${check.name} failed: ${result.error ? result.error.message : `exit ${result.status}`}. astack is still installed; fix this and run uninstall --all again.`);
      }
    };
    if (check.uninstall && checkPrerequisite(check).status === 'PASS') {
      console.log(`Tools: running ${check.uninstall}`);
      step(check.uninstall, [], { shell: true, cwd: home });
    }
    const [script, ...args] = check.setup?.uninstall || [];
    if (checkout && script && exists(path.join(checkout, script))) {
      console.log(`Tools: running ${script} in ${checkout}`);
      // Run outside any project, because the script also cleans per-project state in the current git repository.
      step(bashExecutable(), [path.join(checkout, script).replace(/\\/g, '/'), ...args], { cwd: os.tmpdir(), env });
    }
    if (checkout) fs.rmSync(checkout, { recursive: true, force: true });
    for (const file of check.remove || []) fs.rmSync(resolveHomePath(file), { recursive: true, force: true });
  }
}

function uninstall({ all = false } = {}) {
  const names = new Set([...previousNames(), ...wrappers, ...Object.values(registry.sources).flatMap(source => Object.keys(source.skills)),
    'frontend-design', 'polish', 'critique', 'deslop']);
  const changes = instructions('');
  const removals = all ? toolRemovals() : [];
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
  // Tools go first: if one fails, astack stays installed and the same command can run again.
  removeTools(removals);
  for (const dir of skillDirs) {
    for (const name of names) {
      const dest = path.join(dir, safeName(name));
      if (ownedLink(dest)) fs.unlinkSync(dest);
    }
  }
  for (const name of wrappers) {
    if (ownedCommand(commandFile(name))) fs.unlinkSync(commandFile(name));
  }
  configureHooks(false);
  writeInstructions(changes);
  if (exists(store)) fs.rmSync(store, { recursive: true });
  console.log('Uninstalled astack.');
  console.log(all
    ? 'Kept: .astack/ folders inside your projects. Delete them by hand if you want them gone.'
    : 'Kept: tools astack installed (agent-browser, gstack runtime) and .astack/ folders inside your projects. Run "uninstall --all" to remove the tools too.');
}

function initializeProjectState(projectDir = process.cwd()) {
  const packageFile = path.join(projectDir, 'package.json');
  let packageJson = {};
  if (exists(packageFile)) {
    packageJson = JSON.parse(fs.readFileSync(packageFile, 'utf8'));
    if (!packageJson || typeof packageJson !== 'object' || Array.isArray(packageJson)) {
      throw new Error(`Invalid project manifest: ${packageFile}`);
    }
  }
  const dependencies = {};
  for (const section of ['dependencies', 'devDependencies']) {
    const values = packageJson[section] || {};
    if (typeof values !== 'object' || Array.isArray(values)) throw new Error(`Invalid ${section} in ${packageFile}`);
    Object.assign(dependencies, values);
  }
  const stack = [];
  if (exists(packageFile)) stack.push('Node.js');
  if (exists(path.join(projectDir, 'pyproject.toml')) || exists(path.join(projectDir, 'requirements.txt'))) {
    stack.push('Python');
  }
  if (exists(path.join(projectDir, 'go.mod'))) stack.push('Go');
  if (exists(path.join(projectDir, 'Cargo.toml'))) stack.push('Rust');
  if (dependencies.next || fs.readdirSync(projectDir).some(name => /^next\.config\./.test(name))) stack.push('Next.js');
  if (dependencies.prisma || dependencies['@prisma/client'] || exists(path.join(projectDir, 'prisma', 'schema.prisma'))) {
    stack.push('Prisma');
  }
  if (dependencies['@supabase/supabase-js'] || exists(path.join(projectDir, 'supabase', 'config.toml'))) {
    stack.push('Supabase');
  }
  const detectedStack = [...new Set(stack)];
  const stackText = detectedStack.length ? detectedStack.join(', ') : 'Not detected; inspect project manifests';
  const stateDir = path.join(projectDir, '.astack');
  fs.mkdirSync(stateDir, { recursive: true });

  const stateFile = path.join(stateDir, 'STATE.md');
  if (!exists(stateFile)) {
    fs.writeFileSync(stateFile, [
      '# astack state',
      '',
      'Goal: (not set)',
      `Stack: ${stackText}`,
      'Decisions: None yet',
      'Open Blockers: None',
      'Test Status: PENDING',
      'Last Step: state initialized',
      'Next Command: /plan',
      ''
    ].join('\n'));
  } else {
    const text = fs.readFileSync(stateFile, 'utf8');
    const migrated = text.replace(/^Next Command: \/(?:start|ideation)(?=\r?$)/m, 'Next Command: /plan')
      .replace(/^Next Command: \/test(?=\r?$)/m, 'Next Command: /build');
    if (migrated !== text) fs.writeFileSync(stateFile, migrated);
  }
  const mistakesFile = path.join(stateDir, 'mistakes.md');
  if (!exists(mistakesFile)) {
    const rules = [
      '- Keep credentials server-side; never commit `.env` files.'
    ];
    if (detectedStack.includes('Next.js')) {
      rules.push('- Keep server-only secrets out of client bundles; validate route-handler input.');
    }
    if (detectedStack.includes('Python')) {
      rules.push('- Validate API input and enforce authentication at route boundaries.');
    }
    if (detectedStack.includes('Prisma') || detectedStack.includes('Supabase')) {
      rules.push('- Use reviewed migration files; enforce RLS on database tables.');
    }
    fs.writeFileSync(mistakesFile, `# Mistakes to avoid\n\n${rules.join('\n')}\n`);
  }

  const gitRootResult = spawnSync('git', ['-C', projectDir, 'rev-parse', '--show-toplevel'], {
    encoding: 'utf8',
    windowsHide: true
  });
  if (gitRootResult.error) throw gitRootResult.error;
  let gitExcluded = false;
  if (gitRootResult.status === 0) {
    const gitRoot = gitRootResult.stdout.trim();
    const excludePath = git(['-C', projectDir, 'rev-parse', '--git-path', 'info/exclude']);
    const excludeFile = path.isAbsolute(excludePath) ? excludePath : path.resolve(gitRoot, excludePath);
    if (exists(excludeFile) && fs.lstatSync(excludeFile).isSymbolicLink()) {
      throw new Error(`Refusing to edit symlinked Git exclude file: ${excludeFile}`);
    }
    const existing = exists(excludeFile) ? fs.readFileSync(excludeFile, 'utf8') : '';
    if (!/(?:^|\r?\n)\.astack\/?(?:\s*(?:#.*)?)?(?:\r?\n|$)/.test(existing)) {
      fs.mkdirSync(path.dirname(excludeFile), { recursive: true });
      fs.writeFileSync(excludeFile, existing + (existing && !existing.endsWith('\n') ? '\n' : '') + '.astack/\n');
    }
    gitExcluded = true;
  }
  console.log(`Project state ready (${stackText})${gitExcluded ? '; .astack/ is excluded from Git' : ''}.`);
}

// Saves the working state so `rollback` can restore it. `rollback` sorts checkpoints by the UTC stamp in the name.
function checkpoint() {
  const top = spawnSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8', windowsHide: true });
  if (top.error) throw top.error;
  if (top.status !== 0) {
    console.log('No usable Git repository here: checkpoint skipped.');
    return;
  }
  const repository = top.stdout.trim();
  const head = spawnSync('git', ['-C', repository, 'rev-parse', '--verify', '--quiet', 'HEAD'], {
    encoding: 'utf8',
    windowsHide: true
  });
  if (head.status !== 0) {
    console.log('No commit yet: checkpoint skipped. Make one commit to enable rollback.');
    return;
  }
  const label = `astack-checkpoint-${new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z')}`;
  if (git(['-C', repository, 'status', '--porcelain', '--untracked-files=all'])) {
    const stashTip = () => spawnSync('git', ['-C', repository, 'rev-parse', '--quiet', '--verify', 'refs/stash'], {
      encoding: 'utf8',
      windowsHide: true
    }).stdout.trim();
    const before = stashTip();
    git(['-C', repository, 'stash', 'push', '--include-untracked', '-m', label]);
    // If nothing was stashed, applying `stash@{0}` would apply an unrelated older stash, so fall back to a tag.
    if (stashTip() !== before) {
      // `apply`, not `pop`: the stash entry must stay because it is the checkpoint.
      git(['-C', repository, 'stash', 'apply', '--index']);
      console.log(`Checkpoint saved: stash "${label}". Your changes are still in place.`);
      return;
    }
  }
  git(['-C', repository, 'tag', label]);
  console.log(`Checkpoint saved: tag ${label}.`);
}

function checkpointTime(label, fallback) {
  const match = /astack-checkpoint-(\d{8}T\d{6}Z)/.exec(label);
  if (!match) return fallback;
  const stamp = match[1];
  return Date.UTC(
    Number(stamp.slice(0, 4)),
    Number(stamp.slice(4, 6)) - 1,
    Number(stamp.slice(6, 8)),
    Number(stamp.slice(9, 11)),
    Number(stamp.slice(11, 13)),
    Number(stamp.slice(13, 15))
  ) / 1000;
}

function rollback() {
  const repository = git(['rev-parse', '--show-toplevel']);
  const checkpoints = [];
  const tags = git(['-C', repository, 'for-each-ref',
    '--format=%(refname:short)%09%(creatordate:unix)', 'refs/tags/astack-checkpoint-*']);
  for (const line of tags.split(/\r?\n/).filter(Boolean)) {
    const [name, createdAt] = line.split('\t');
    const time = Number(createdAt) || 0;
    checkpoints.push({ type: 'tag', name, createdAt: checkpointTime(name, time) });
  }
  const stashes = git(['-C', repository, 'stash', 'list', '--format=%gd%x09%gs%x09%ct']);
  for (const line of stashes.split(/\r?\n/).filter(Boolean)) {
    const [ref, message, createdAt] = line.split('\t');
    if (message.includes('astack-checkpoint-')) {
      checkpoints.push({
        type: 'stash',
        name: ref,
        sha: git(['-C', repository, 'rev-parse', ref]),
        createdAt: checkpointTime(message, Number(createdAt) || 0)
      });
    }
  }
  if (!checkpoints.length) throw new Error('No astack checkpoint tag or stash found in this repository');
  checkpoints.sort((left, right) => right.createdAt - left.createdAt);
  const checkpoint = checkpoints[0];
  if (git(['-C', repository, 'status', '--porcelain', '--untracked-files=all'])) {
    const backupName = `astack-rollback-backup-${Date.now()}`;
    git(['-C', repository, 'stash', 'push', '--include-untracked', '-m', backupName]);
    console.log(`Saved current work as ${backupName}.`);
  }
  if (checkpoint.type === 'tag') {
    git(['-C', repository, 'restore', '--source', checkpoint.name, '--staged', '--worktree', '--', '.']);
  } else {
    git(['-C', repository, 'stash', 'apply', '--index', checkpoint.sha]);
  }
  console.log(`Restored ${checkpoint.type} ${checkpoint.name}.`);
  console.log('Record a one-line lesson in .astack/mistakes.md.');
}

function runGuard(args) {
  let payload;
  if (args.length) {
    payload = { command: args.join(' ') };
  } else {
    if (process.stdin.isTTY) throw new Error('Provide a command argument or pipe a JSON hook payload to guard');
    const input = fs.readFileSync(0, 'utf8');
    if (!input.trim()) {
      throw new Error('Provide a command argument or pipe a JSON hook payload to guard');
    }
    try {
      payload = JSON.parse(input);
    } catch {
      throw new Error('guard input must be valid JSON');
    }
  }
  const violation = guard.inspect(payload);
  if (violation) throw new Error(`Guard blocked: ${violation}`);
  console.log('Guard: no violations found.');
}

function parseList(value, option, label, normalize) {
  const names = value.split(',').map(name => name.trim());
  if (!value.trim() || names.some(name => !name)) {
    throw new Error(`${option} requires a comma-separated list of ${label}`);
  }
  return normalize(names);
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
      only = parseList(value, option, 'workflow commands', normalizeCommands);
    } else {
      if (skip) throw new Error('--skip may be specified once');
      skip = parseList(value, option, 'workflow commands', normalizeCommands);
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

function parseInstallArgs(args) {
  let hooks = false;
  let tools = true;
  let skills = null;
  const selectionArgs = [];
  for (let index = 0; index < args.length; index += 1) {
    const argument = args[index];
    if (argument === '--hooks') {
      if (hooks) throw new Error('--hooks may be specified once');
      hooks = true;
    } else if (argument === '--no-tools') {
      tools = false;
    } else if (argument === '--with' || argument.startsWith('--with=')) {
      if (skills) throw new Error('--with may be specified once');
      const value = argument === '--with' ? args[index += 1] : argument.slice('--with='.length);
      if (!value || value.startsWith('--')) throw new Error('--with requires a comma-separated list of skills');
      skills = parseList(value, '--with', 'skills', normalizeSkills);
    } else {
      selectionArgs.push(argument);
    }
  }
  return { commands: parseSelectionArgs(selectionArgs), skills, hooks, tools };
}

function helpText() {
  return [
    'Usage: astack [init] [--only <commands> | --skip <commands>] [--with <skills>] [--hooks] [--no-tools]',
    '       astack update [--only <commands> | --skip <commands>] [--with <skills>] [--hooks] [--no-tools]',
    '       astack doctor [--links-only]',
    '       astack check',
    '       astack state',
    '       astack checkpoint',
    '       astack guard [command]',
    '       astack handoff <start [--mode fast]|next|done <skill> --artifact <path>|skip <skill> --reason <text>|finish|verify>',
    '       astack task <red N|done N|verify|reads>',
    '       astack test <start|run <id> [-- <command>]|note <id> <path> --result pass|fail|unproven <id> --reason <text>|add <id> <label>|scan|finish|route <build|plan> --reason <text>|verify|status>',
    '       astack ship <start|docs|todos|audit|pr|approve|deliver|finish|status>',
    '       astack ask --skill <command> --title <t> --why <w> --stakes <s> --a <o> --b <o> --c <o> --rec <a|b|c> --because <r>',
    '       astack decide <id> --choice <a|b|c> --reply "<the user\'s words>" | astack concerns',
    '       astack log <phase> <decision> <why> <evidence> <result> | astack log --start <command>',
    '       astack rollback | undo',
    '       astack uninstall [--all]',
    '',
    `Workflow commands: ${wrappers.join(', ')}`,
    `Skills for --with: ${upstreamSkillNames().join(', ')}`,
    'Selection applies to init/update; update and doctor reuse ~/.astack/selection.json by default.',
    '--with also installs the listed upstream skills as their own commands, such as /plan-ceo-review.',
    'init and update also install the tools that selected skills need, such as the agent-browser CLI and gstack\'s runtime (gstack\'s own ./setup, run from ~/gstack). --no-tools (or ASTACK_NO_TOOLS=1) skips that.',
    'init --hooks installs optional Claude Code and Cursor guard hooks.',
    'uninstall removes astack\'s links, instruction blocks, hooks and ~/.astack. --all also removes the tools init installed: the agent-browser CLI and browser, and gstack\'s runtime and ~/gstack checkout.'
  ].join('\n');
}

function main() {
  const args = process.argv.slice(2);
  // A gate command may carry a user command that contains --help or -h, so only the other commands print help.
  if (!['handoff', 'task', 'test', 'ship', 'ask', 'decide', 'concerns', 'log'].includes(args[0]) && (args.includes('--help') || args.includes('-h'))) {
    console.log(helpText());
    return;
  }

  const commands = new Set(['init', 'update', 'doctor', 'check', 'state', 'checkpoint', 'guard', 'rollback', 'undo', 'uninstall', 'handoff', 'task', 'test', 'ship', 'ask', 'decide', 'concerns', 'log']);
  let command = 'init';
  if (args.length && commands.has(args[0])) {
    command = args.shift();
  } else if (args.length && !args[0].startsWith('-')) {
    throw new Error(`Unknown command: ${args[0]}. Use init, update, doctor, check, state, checkpoint, guard, handoff, task, test, ship, ask, decide, concerns, log, rollback, or uninstall.`);
  }

  if (command === 'init' || command === 'update') {
    const parsed = parseInstallArgs(args);
    // Read the saved selection only when a flag is missing, so a bad selection.json can still be replaced.
    const saved = () => (command === 'update' ? readSelection() : { commands: [...wrappers], skills: [] });
    install(parsed.commands || saved().commands, { hooks: parsed.hooks, skills: parsed.skills || saved().skills, tools: parsed.tools });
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
  } else if (command === 'state') {
    if (args.length) throw new Error('Unexpected arguments');
    initializeProjectState();
  } else if (command === 'checkpoint') {
    if (args.length) throw new Error('Unexpected arguments');
    checkpoint();
  } else if (command === 'guard') {
    runGuard(args);
  } else if (command === 'rollback' || command === 'undo') {
    if (args.length) throw new Error('Unexpected arguments');
    rollback();
  } else if (['handoff', 'task', 'test', 'ship', 'ask', 'decide', 'concerns', 'log'].includes(command)) {
    // Loaded only here so the install and doctor commands never depend on it.
    const result = require('./flow').run(command, args, { projectDir: process.cwd(), registry });
    for (const line of result.lines) console.log(line);
    if (!result.ok) process.exitCode = 1;
  } else if (command === 'uninstall') {
    if (args.some(argument => argument !== '--all')) throw new Error('Unexpected arguments');
    uninstall({ all: args.length > 0 });
  }
}

try {
  main();
} catch (error) {
  console.error(`astack: ${error.message}`);
  process.exitCode = 1;
}
