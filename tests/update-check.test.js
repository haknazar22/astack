'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { test } = require('node:test');

const registry = require('../registry.json');
const { recordSyncState, checkUpstreamUpdates } = require('../bin/update-check');
const ttl = 7 * 24 * 60 * 60 * 1000;
const repos = [...new Set(Object.values(registry.sources).map(source => {
  const url = new URL(source.repo);
  return `${url.pathname.split('/').filter(Boolean).slice(0, 2).join('/')}`.replace(/\.git$/i, '');
}))];

function useHome(t) {
  const previous = { HOME: process.env.HOME, USERPROFILE: process.env.USERPROFILE };
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'astack-update-test-'));
  process.env.HOME = home;
  process.env.USERPROFILE = home;
  t.after(() => {
    for (const [name, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
    fs.rmSync(home, { recursive: true, force: true });
  });
  return home;
}

function cacheFile(home) {
  return path.join(home, '.astack', 'update-cache.json');
}

function saveCache(home, cache) {
  fs.mkdirSync(path.dirname(cacheFile(home)), { recursive: true });
  fs.writeFileSync(cacheFile(home), JSON.stringify(cache));
}

function mockFetch(t, fetcher) {
  const previous = globalThis.fetch;
  globalThis.fetch = fetcher;
  t.after(() => { globalThis.fetch = previous; });
}

function git(args) {
  const result = spawnSync('git', args, { encoding: 'utf8', windowsHide: true });
  assert.equal(result.status, 0, `git ${args.join(' ')} failed: ${result.stderr}`);
  return result.stdout.trim();
}

test('uses cached results until the seven-day TTL expires', async t => {
  const home = useHome(t);
  let calls = 0;
  const baseline = Object.fromEntries(repos.map(repo => [repo, `sha-${repo}`]));
  mockFetch(t, async url => {
    calls += 1;
    const repo = new URL(url).pathname.split('/').slice(2, 4).join('/');
    return { ok: true, json: async () => [{ sha: baseline[repo] }] };
  });

  saveCache(home, {
    lastCheckedAt: Date.now() - ttl + 1_000,
    lastUpdatedAt: Date.now(),
    upstreamShas: baseline,
    availableUpdates: ['cached/repo']
  });
  const cached = await checkUpstreamUpdates();
  assert.deepEqual(cached.updates, ['cached/repo']);
  assert.equal(cached.cached, true);
  assert.equal(calls, 0);

  saveCache(home, {
    lastCheckedAt: Date.now() - ttl - 1,
    lastUpdatedAt: Date.now(),
    upstreamShas: baseline,
    availableUpdates: []
  });
  const expired = await checkUpstreamUpdates();
  assert.equal(expired.cached, false);
  assert.equal(calls, repos.length);
});

test('ignores offline errors and times out stalled upstream requests', async t => {
  const home = useHome(t);
  const baseline = Object.fromEntries(repos.map(repo => [repo, `sha-${repo}`]));
  saveCache(home, {
    lastCheckedAt: null,
    lastUpdatedAt: Date.now(),
    upstreamShas: baseline,
    availableUpdates: [repos[0]]
  });

  let calls = 0;
  mockFetch(t, async () => {
    calls += 1;
    throw new Error('offline');
  });
  const offline = await checkUpstreamUpdates({ force: true });
  assert.deepEqual(offline.updates, [repos[0]]);
  assert.equal(calls, repos.length);

  const previous = globalThis.fetch;
  globalThis.fetch = async (_url, options) => {
    calls += 1;
    assert.ok(options.signal instanceof AbortSignal);
    assert.equal(options.headers['User-Agent'], 'astack-cli');
    return new Promise((resolve, reject) => {
      const abort = () => reject(options.signal.reason);
      if (options.signal.aborted) abort();
      else options.signal.addEventListener('abort', abort, { once: true });
    });
  };
  t.after(() => { globalThis.fetch = previous; });
  const keepAlive = setTimeout(() => {}, 4_000);
  const startedAt = Date.now();
  const timedOut = await checkUpstreamUpdates({ force: true });
  const elapsed = Date.now() - startedAt;
  clearTimeout(keepAlive);
  assert.ok(elapsed >= 2_500 && elapsed < 6_000, `timed out after ${elapsed}ms`);
  assert.deepEqual(timedOut.updates, [repos[0]]);
  assert.equal(calls, repos.length * 2);
});

test('detects changed upstream SHAs and persists cached notices', async t => {
  const home = useHome(t);
  const changedRepo = repos[0];
  const baseline = Object.fromEntries(repos.map(repo => [repo, `sha-${repo}`]));
  saveCache(home, {
    lastCheckedAt: null,
    lastUpdatedAt: Date.now(),
    upstreamShas: baseline,
    availableUpdates: []
  });

  let calls = 0;
  mockFetch(t, async (url, options) => {
    calls += 1;
    const parsed = new URL(url);
    const repo = parsed.pathname.split('/').slice(2, 4).join('/');
    assert.equal(parsed.searchParams.get('per_page'), '1');
    assert.equal(options.headers['User-Agent'], 'astack-cli');
    return {
      ok: true,
      json: async () => [{ sha: repo === changedRepo ? 'new-upstream-sha' : baseline[repo] }]
    };
  });

  const result = await checkUpstreamUpdates({ force: true });
  assert.deepEqual(result.updates, [changedRepo]);
  assert.equal(calls, repos.length);
  const saved = JSON.parse(fs.readFileSync(cacheFile(home), 'utf8'));
  assert.deepEqual(saved.upstreamShas, baseline);
  assert.deepEqual(saved.availableUpdates, [changedRepo]);
  assert.equal(typeof saved.lastCheckedAt, 'number');
});

test('records local checkout HEAD SHAs after a sync', t => {
  const home = useHome(t);
  const source = path.join(home, 'git-source');
  fs.mkdirSync(source);
  git(['init', source]);
  git(['-C', source, '-c', 'user.name=Test', '-c', 'user.email=test@example.invalid',
    '-c', 'commit.gpgsign=false', 'commit', '--allow-empty', '-m', 'fixture']);
  const sha = git(['-C', source, 'rev-parse', 'HEAD']);

  for (const name of Object.keys(registry.sources)) {
    const checkout = path.join(home, '.astack', 'src', name);
    fs.mkdirSync(path.dirname(checkout), { recursive: true });
    git(['clone', '--quiet', source, checkout]);
  }

  recordSyncState();
  const saved = JSON.parse(fs.readFileSync(cacheFile(home), 'utf8'));
  assert.deepEqual(saved.upstreamShas, Object.fromEntries(repos.map(repo => [repo, sha])));
  assert.equal(saved.lastCheckedAt, null);
  assert.equal(typeof saved.lastUpdatedAt, 'number');
});
