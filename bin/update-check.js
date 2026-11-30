'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const registry = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'registry.json'), 'utf8'));
const cacheFile = () => path.join(os.homedir(), '.astack', 'update-cache.json');
const maxAge = 7 * 24 * 60 * 60 * 1000;

function repoKey(repo) {
  try {
    const url = new URL(repo);
    if (url.hostname.toLowerCase() !== 'github.com') return null;
    const parts = url.pathname.split('/').filter(Boolean);
    if (parts.length !== 2) return null;
    const name = parts[1].replace(/\.git$/i, '');
    return name ? `${parts[0]}/${name}` : null;
  } catch {
    return null;
  }
}

function emptyCache() {
  return { lastCheckedAt: null, lastUpdatedAt: null, upstreamShas: {}, availableUpdates: [] };
}

function readCache() {
  let contents;
  try {
    contents = fs.readFileSync(cacheFile(), 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') return emptyCache();
    throw error;
  }

  const cache = JSON.parse(contents);
  if (!cache || typeof cache !== 'object' || Array.isArray(cache) ||
      !cache.upstreamShas || typeof cache.upstreamShas !== 'object' || Array.isArray(cache.upstreamShas)) {
    throw new Error(`Invalid update cache: ${cacheFile()}`);
  }
  for (const [repo, sha] of Object.entries(cache.upstreamShas)) {
    if (typeof sha !== 'string') throw new Error(`Invalid SHA for ${repo} in update cache`);
  }
  for (const field of ['lastCheckedAt', 'lastUpdatedAt']) {
    if (cache[field] !== undefined && cache[field] !== null && !Number.isFinite(cache[field])) {
      throw new Error(`Invalid ${field} in update cache`);
    }
  }
  if (cache.availableUpdates !== undefined &&
      (!Array.isArray(cache.availableUpdates) || cache.availableUpdates.some(repo => typeof repo !== 'string'))) {
    throw new Error(`Invalid availableUpdates in update cache`);
  }
  return {
    lastCheckedAt: cache.lastCheckedAt ?? null,
    lastUpdatedAt: cache.lastUpdatedAt ?? null,
    upstreamShas: cache.upstreamShas,
    availableUpdates: cache.availableUpdates || []
  };
}

function writeCache(cache) {
  const file = cacheFile();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(cache, null, 2) + '\n');
}

function recordSyncState() {
  const store = path.join(os.homedir(), '.astack');
  const upstreamShas = {};
  for (const [name, source] of Object.entries(registry.sources)) {
    const key = repoKey(source.repo);
    if (!key) continue;
    const checkout = path.join(store, 'src', name);
    if (!fs.existsSync(path.join(checkout, '.git'))) continue;
    const result = spawnSync('git', ['-C', checkout, 'rev-parse', 'HEAD'], {
      encoding: 'utf8',
      windowsHide: true
    });
    if (result.error) throw result.error;
    if (result.status !== 0) {
      throw new Error(`git rev-parse HEAD failed in ${checkout}: ${(result.stderr || result.stdout).trim()}`);
    }
    upstreamShas[key] = result.stdout.trim();
  }

  const cache = readCache();
  writeCache({
    lastCheckedAt: cache.lastCheckedAt,
    lastUpdatedAt: Date.now(),
    upstreamShas,
    availableUpdates: []
  });
}

async function fetchSha(repo) {
  try {
    const response = await fetch(`https://api.github.com/repos/${repo}/commits?per_page=1`, {
      headers: { 'User-Agent': 'astack-cli' },
      signal: AbortSignal.timeout(3000)
    });
    if (!response.ok) return null;
    const commits = await response.json();
    return Array.isArray(commits) && commits[0] && typeof commits[0].sha === 'string'
      ? commits[0].sha
      : null;
  } catch {
    return null;
  }
}

async function checkUpstreamUpdates({ force = false } = {}) {
  const cache = readCache();
  if (!force && Number.isFinite(cache.lastCheckedAt) && Date.now() - cache.lastCheckedAt < maxAge) {
    return { updates: cache.availableUpdates, cached: true, lastCheckedAt: cache.lastCheckedAt };
  }

  const repos = [...new Set(Object.values(registry.sources).map(source => repoKey(source.repo)).filter(Boolean))];
  const remoteShas = await Promise.all(repos.map(async repo => [repo, await fetchSha(repo)]));
  const updates = new Set(cache.availableUpdates);
  for (const [repo, sha] of remoteShas) {
    if (sha === null || typeof cache.upstreamShas[repo] !== 'string') continue;
    if (sha === cache.upstreamShas[repo]) updates.delete(repo);
    else updates.add(repo);
  }

  const lastCheckedAt = Date.now();
  const availableUpdates = [...updates].sort();
  writeCache({ ...cache, lastCheckedAt, availableUpdates });
  return { updates: availableUpdates, cached: false, lastCheckedAt };
}

module.exports = { recordSyncState, checkUpstreamUpdates };
