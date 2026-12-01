#!/usr/bin/env node
'use strict';

const fs = require('node:fs');

const secretName = '\\b[A-Z0-9_]*(?:API[_-]?KEY|SECRET|TOKEN|PASSWORD|PRIVATE[_-]?KEY|ACCESS[_-]?KEY)[A-Z0-9_]*["\']?';
const notPlaceholder = '(?!\\s*(?:<|\\$|\\{|https?:|your[_ -]?|change[_ -]?me|placeholder|example|xxx|process\\.env))';
const bareValue = '[^\'"`\\s;|&$()<>]{8,}';
// In code, an unquoted value is an expression (getToken(), config.key, os.environ[...]); only a quoted literal is a hardcoded secret.
const quotedSecret = new RegExp(`${secretName}\\s*[:=]\\s*(['"])${notPlaceholder}[^'"\\s]{8,}\\1`, 'i');
// In a shell command, NAME=value is always a literal, so a bare value counts there too.
const shellSecret = new RegExp(`${secretName}\\s*=\\s*${notPlaceholder}${bareValue}`, 'i');
// Config files never evaluate values, so a bare `NAME: value` or `NAME=value` is a literal there as well.
const configSecret = new RegExp(`${secretName}\\s*[:=]\\s*${notPlaceholder}${bareValue}`, 'i');
const configFile = /\.(?:ya?ml|ini|properties|conf|cfg|sh|bash|zsh|env)$/i;
// Templates such as .env.example are meant to be committed, so they are not protected.
const envTemplate = /\.(?:example|sample|template|dist)$/i;
const envWrite = /(?:>\s*|>>\s*|\b(?:tee|touch|cp|mv|install|nano|vim|vi)\b[^;\n]*?)["']?(?:[^;\s"'`]*[\\/])?\.env(?![^\\/\s"'`]*\.(?:example|sample|template|dist)(?:$|[\s"'`;]))[^\\/\s"'`]*/i;
const destructiveCommands = [
  [/\brm\s+-(?:[a-z]*r[a-z]*f[a-z]*|[a-z]*f[a-z]*r[a-z]*)\s+\/(?:\*|[\s;|&]|$)/i, 'recursive force removal of the filesystem root'],
  [/\bgit\s+reset\b[^\n;|&]*\s--hard(?:\s|$)/i, 'git reset --hard'],
  [/\bgit\s+push\b[^\n;|&]*(?:--force(?:-with-lease)?(?:\s|$)|(?:^|\s)-f(?:\s|$))/i, 'forced git push'],
  [/\bDROP\s+TABLE\b/i, 'DROP TABLE']
];

function isEnvPath(value) {
  return typeof value === 'string' && /(?:^|[\\/])\.env[^\\/]*$/i.test(value) && !envTemplate.test(value);
}

function inspect(payload) {
  const input = payload && typeof payload === 'object' && !Array.isArray(payload)
    ? (payload.tool_input || payload.input || payload)
    : {};
  const paths = [input.file_path, input.filePath, input.path, input.target];
  for (const file of paths) {
    if (isEnvPath(file)) return `writes to protected environment file ${file}`;
  }

  const commands = [input.command, input.cmd, input.script].filter(value => typeof value === 'string');
  for (const command of commands) {
    if (envWrite.test(command)) return 'shell command writes to a protected .env* file';
    const dangerous = destructiveCommands.find(([pattern]) => pattern.test(command));
    if (dangerous) return `blocked ${dangerous[1]}`;
  }

  const content = [input.content, input.new_string, input.newString, input.text, input.code]
    .filter(value => typeof value === 'string');
  const target = paths.find(value => typeof value === 'string') || '';
  const contentSecrets = configFile.test(target) ? [quotedSecret, configSecret] : [quotedSecret];
  if (content.some(text => contentSecrets.some(pattern => pattern.test(text))) ||
      commands.some(text => quotedSecret.test(text) || shellSecret.test(text))) {
    return 'write contains a hardcoded secret assignment';
  }
  return null;
}

function printHookDenial(reason, mode) {
  const message = `astack guard: ${reason}`;
  if (mode === '--hook-claude') {
    console.log(JSON.stringify({
      hookSpecificOutput: {
        hookEventName: 'PreToolUse',
        permissionDecision: 'deny',
        permissionDecisionReason: message
      }
    }));
  } else if (mode === '--hook-cursor') {
    console.log(JSON.stringify({ permission: 'deny', user_message: message }));
  } else {
    console.log(JSON.stringify({
      permission: 'deny',
      user_message: message,
      hookSpecificOutput: {
        hookEventName: 'PreToolUse',
        permissionDecision: 'deny',
        permissionDecisionReason: message
      }
    }));
  }
}

function main() {
  const hookMode = process.argv.find(arg => arg === '--hook-claude' || arg === '--hook-cursor');
  const hook = Boolean(hookMode) || process.argv.includes('--hook');
  let payload;
  const command = process.argv.slice(2)
    .filter(arg => arg !== '--hook' && arg !== '--hook-claude' && arg !== '--hook-cursor')
    .join(' ');
  if (command) {
    payload = { command };
  } else {
    if (process.stdin.isTTY) throw new Error('Provide a command or pipe a JSON hook payload');
    const raw = fs.readFileSync(0, 'utf8');
    if (!raw.trim()) {
      if (hook) {
        printHookDenial('guard received no input', hookMode);
        return;
      }
      throw new Error('Provide a command or pipe a JSON hook payload');
    }
    try {
      payload = JSON.parse(raw);
    } catch {
      const reason = 'guard input must be valid JSON';
      if (hook) {
        printHookDenial(reason, hookMode);
        return;
      }
      throw new Error(reason);
    }
  }

  const violation = inspect(payload);
  if (!violation) {
    if (!hook) console.log('Guard: no violations found.');
    return;
  }
  if (hook) {
    printHookDenial(violation, hookMode);
    return;
  }
  console.error(`Guard blocked: ${violation}`);
  process.exitCode = 1;
}

if (require.main === module) {
  try {
    main();
  } catch (error) {
    console.error(`astack guard: ${error.message}`);
    process.exitCode = 1;
  }
}

module.exports = { inspect, isEnvPath };
