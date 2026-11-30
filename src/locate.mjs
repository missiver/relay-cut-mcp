// Find the Relay Cut app installed on this computer and the agent server it ships.
//
// An installed Relay Cut carries its own MCP server at resources/agent/mcp.mjs (on a Mac,
// Relay Cut.app/Contents/Resources/agent/mcp.mjs) and runs it on the app's own executable with
// ELECTRON_RUN_AS_NODE=1, so no separate Node is needed for the server itself. This module only
// looks: it never starts, changes or reads anything inside the app beyond that layout and
// agent/version.json.
//
// Order: RELAY_CUT_APP when it is set (and then nothing else, so a wrong override is reported, not
// silently replaced), then the standard install folders, then the installer's own records
// (Windows registry; macOS Spotlight by bundle id). Every dependency (env, platform, home, file
// checks, the registry or Spotlight query) is injectable, so tests never read this machine.
import { existsSync, readFileSync } from 'node:fs';
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import os from 'node:os';
import path from 'node:path';

export const DOWNLOAD_URL = 'https://relaycut.ai';
export const PRODUCT_NAME = 'Relay Cut';
export const APP_ID = 'com.relaycut.editor';
export const OVERRIDE = 'RELAY_CUT_APP';

// electron-builder keys a Windows install by a name-based UUID (v5) of the app id in its own
// namespace: HKCU (or HKLM)\Software\<guid> holds InstallLocation, also for a folder the person
// chose in the installer.
const BUILDER_NAMESPACE = '50e065bc-3134-11e6-9bab-38c9862bdaf3';
export function installGuid(appId = APP_ID) {
  const ns = Buffer.from(BUILDER_NAMESPACE.replace(/-/g, ''), 'hex');
  const h = createHash('sha1')
    .update(Buffer.concat([ns, Buffer.from(appId, 'utf8')]))
    .digest();
  h[6] = (h[6] & 0x0f) | 0x50;
  h[8] = (h[8] & 0x3f) | 0x80;
  const x = h.subarray(0, 16).toString('hex');
  return `${x.slice(0, 8)}-${x.slice(8, 12)}-${x.slice(12, 16)}-${x.slice(16, 20)}-${x.slice(20)}`;
}

const pathFor = (platform) => (platform === 'win32' ? path.win32 : path.posix);

// The executable, resources folder and agent server of an app named by its executable, its
// install folder (Windows, Linux) or its .app bundle (macOS). null when the name cannot be one.
export function layoutOf(target, platform = process.platform) {
  if (!target) return null;
  const p = pathFor(platform);
  if (platform === 'darwin') {
    let bundle = null;
    if (/\.app[\\/]*$/i.test(target)) bundle = target.replace(/[\\/]+$/, '');
    else {
      const m = /^(.*\.app)[\\/]Contents[\\/]MacOS[\\/][^\\/]+$/i.exec(target);
      if (m) bundle = m[1];
    }
    if (!bundle) return null;
    const resources = p.join(bundle, 'Contents', 'Resources');
    return {
      app: p.join(bundle, 'Contents', 'MacOS', PRODUCT_NAME),
      resources,
      server: p.join(resources, 'agent', 'mcp.mjs'),
    };
  }
  const exe = platform === 'win32' ? `${PRODUCT_NAME}.exe` : 'relay-cut';
  const isExe = platform === 'win32' ? /\.exe$/i.test(target) : p.basename(target) === exe;
  const folder = isExe ? p.dirname(target) : target.replace(/[\\/]+$/, '');
  const resources = p.join(folder, 'resources');
  return {
    app: isExe ? target : p.join(folder, exe),
    resources,
    server: p.join(resources, 'agent', 'mcp.mjs'),
  };
}

// The standard places, in order: [{target, source}].
export function standardPlaces({ env = process.env, platform = process.platform, home } = {}) {
  home ??= os.homedir();
  const p = pathFor(platform);
  if (platform === 'win32') {
    const local = env.LOCALAPPDATA || p.join(home, 'AppData', 'Local');
    const places = [
      { target: p.join(local, 'Programs', PRODUCT_NAME), source: 'per-user install' },
    ];
    for (const key of ['ProgramFiles', 'ProgramW6432'])
      if (env[key])
        places.push({ target: p.join(env[key], PRODUCT_NAME), source: 'all-users install' });
    if (!env.ProgramFiles && !env.ProgramW6432)
      places.push({
        target: p.join('C:\\Program Files', PRODUCT_NAME),
        source: 'all-users install',
      });
    return dedupe(places, platform);
  }
  if (platform === 'darwin')
    return [
      { target: p.join('/Applications', `${PRODUCT_NAME}.app`), source: 'Applications' },
      { target: p.join(home, 'Applications', `${PRODUCT_NAME}.app`), source: 'your Applications' },
    ];
  return []; // Linux has no installer yet: RELAY_CUT_APP names an unpacked build.
}
function dedupe(places, platform) {
  const seen = new Set();
  return places.filter(({ target }) => {
    const key = platform === 'win32' ? target.toLowerCase() : target;
    return seen.has(key) ? false : (seen.add(key), true);
  });
}

// A command's stdout, or '' when it fails or takes longer than 5 s (never throws).
export function runQuiet(command, args) {
  return new Promise((resolve) => {
    try {
      execFile(
        command,
        args,
        { timeout: 5000, windowsHide: true, encoding: 'utf8' },
        (error, stdout) => resolve(error ? '' : String(stdout || '')),
      );
    } catch {
      resolve('');
    }
  });
}

// InstallLocation from reg.exe output, with %VARIABLES% of a REG_EXPAND_SZ expanded.
export function parseInstallLocation(text, env = {}) {
  const m = /^\s*InstallLocation\s+REG_(EXPAND_)?SZ\s+(.+?)\s*$/im.exec(text || '');
  if (!m) return null;
  return m[1] ? m[2].replace(/%([^%]+)%/g, (all, name) => env[name] ?? all) : m[2];
}

// The installers' own records: [{target, source}].
export async function recordedPlaces({
  env = process.env,
  platform = process.platform,
  run = runQuiet,
} = {}) {
  if (platform === 'win32') {
    const reg = path.win32.join(
      env.SystemRoot || env.windir || 'C:\\Windows',
      'System32',
      'reg.exe',
    );
    const out = [];
    for (const hive of ['HKCU', 'HKLM']) {
      const location = parseInstallLocation(
        await run(reg, ['query', `${hive}\\Software\\${installGuid()}`, '/v', 'InstallLocation']),
        env,
      );
      if (location) out.push({ target: location, source: `installer record (${hive})` });
    }
    return out;
  }
  if (platform === 'darwin') {
    const text = await run('/usr/bin/mdfind', [`kMDItemCFBundleIdentifier == "${APP_ID}"`]);
    return text
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => /\.app$/i.test(l) && !/\/\.Trash\//.test(l))
      .map((target) => ({ target, source: 'Spotlight' }));
  }
  return [];
}

function readVersion(resources, readText, platform) {
  try {
    const v = JSON.parse(readText(pathFor(platform).join(resources, 'agent', 'version.json')));
    return { version: typeof v.version === 'string' ? v.version : null, build: v.build ?? null };
  } catch {
    return { version: null, build: null };
  }
}

// → {found: true, app, server, resources, version, build, source, looked}
//   or {found: false, reason, looked, app?} with reason
//   override_invalid (RELAY_CUT_APP names no app), no_agent_server (an app too old to carry one),
//   unsupported_platform, not_installed.
export async function locate({
  env = process.env,
  platform = process.platform,
  home,
  exists = existsSync,
  readText = (file) => readFileSync(file, 'utf8'),
  run = runQuiet,
} = {}) {
  const looked = [];
  const check = ({ target, source }) => {
    const layout = layoutOf(target, platform);
    if (!layout) {
      looked.push({ target, source, result: 'not an app name' });
      return null;
    }
    if (!exists(layout.app)) {
      looked.push({ target, source, result: 'no app' });
      return null;
    }
    if (!exists(layout.server)) {
      looked.push({ target, source, result: 'app without an agent server' });
      return { ...layout, source, incomplete: true };
    }
    looked.push({ target, source, result: 'found' });
    return { ...layout, source, ...readVersion(layout.resources, readText, platform) };
  };

  const named = env[OVERRIDE];
  if (named) {
    const hit = check({ target: named, source: OVERRIDE });
    if (hit && !hit.incomplete) return { found: true, ...hit, looked };
    return {
      found: false,
      reason: hit ? 'no_agent_server' : 'override_invalid',
      named,
      app: hit?.app,
      looked,
    };
  }
  if (platform !== 'win32' && platform !== 'darwin')
    return { found: false, reason: 'unsupported_platform', platform, looked };

  let old = null;
  const tried = new Set();
  const tryAll = (places) => {
    for (const place of places) {
      const key = platform === 'win32' ? place.target.toLowerCase() : place.target;
      if (tried.has(key)) continue;
      tried.add(key);
      const hit = check(place);
      if (hit && !hit.incomplete) return hit;
      if (hit) old ??= hit;
    }
    return null;
  };
  const hit =
    tryAll(standardPlaces({ env, platform, home })) ||
    tryAll(await recordedPlaces({ env, platform, run }));
  if (hit) return { found: true, ...hit, looked };
  if (old) return { found: false, reason: 'no_agent_server', app: old.app, looked };
  return { found: false, reason: 'not_installed', looked };
}
