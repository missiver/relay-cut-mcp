import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  installGuid,
  layoutOf,
  locate,
  parseInstallLocation,
  recordedPlaces,
  runQuiet,
  standardPlaces,
} from '../src/locate.mjs';

// A fake file system: the set of paths that exist, and file contents.
const fs = (paths, files = {}) => {
  const set = new Set([...paths, ...Object.keys(files)]);
  return {
    exists: (p) => set.has(p),
    readText: (p) => {
      if (p in files) return files[p];
      throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' });
    },
  };
};
const noRecords = async () => '';
const winEnv = {
  LOCALAPPDATA: 'C:\\Users\\Ann\\AppData\\Local',
  ProgramFiles: 'C:\\Program Files',
  ProgramW6432: 'C:\\Program Files',
  SystemRoot: 'C:\\Windows',
};
const winApp = (folder) => [`${folder}\\Relay Cut.exe`, `${folder}\\resources\\agent\\mcp.mjs`];
const macApp = (bundle) => [
  `${bundle}/Contents/MacOS/Relay Cut`,
  `${bundle}/Contents/Resources/agent/mcp.mjs`,
];
const perUser = 'C:\\Users\\Ann\\AppData\\Local\\Programs\\Relay Cut';

test('the install key is the UUID v5 electron-builder makes from the app id', () => {
  // As the installed Relay Cut writes it under HKCU\Software (read from a real install, 2026-11-29).
  assert.equal(installGuid(), '33c75700-d416-5dd9-8e0f-795b577a21b1');
  assert.equal(installGuid('com.example.other') === installGuid(), false);
});

test('layoutOf names the executable, resources and agent server of each platform', () => {
  assert.deepEqual(layoutOf('D:\\Apps\\Relay Cut\\Relay Cut.exe', 'win32'), {
    app: 'D:\\Apps\\Relay Cut\\Relay Cut.exe',
    resources: 'D:\\Apps\\Relay Cut\\resources',
    server: 'D:\\Apps\\Relay Cut\\resources\\agent\\mcp.mjs',
  });
  assert.deepEqual(
    layoutOf('D:\\Apps\\Relay Cut\\', 'win32'),
    layoutOf('D:\\Apps\\Relay Cut\\Relay Cut.exe', 'win32'),
  );
  assert.deepEqual(layoutOf('/Applications/Relay Cut.app', 'darwin'), {
    app: '/Applications/Relay Cut.app/Contents/MacOS/Relay Cut',
    resources: '/Applications/Relay Cut.app/Contents/Resources',
    server: '/Applications/Relay Cut.app/Contents/Resources/agent/mcp.mjs',
  });
  assert.deepEqual(
    layoutOf('/Applications/Relay Cut.app/Contents/MacOS/Relay Cut', 'darwin'),
    layoutOf('/Applications/Relay Cut.app/', 'darwin'),
  );
  assert.equal(layoutOf('/Users/ann/Downloads', 'darwin'), null);
  assert.equal(layoutOf('', 'win32'), null);
  assert.deepEqual(layoutOf('/opt/relay/linux-unpacked', 'linux'), {
    app: '/opt/relay/linux-unpacked/relay-cut',
    resources: '/opt/relay/linux-unpacked/resources',
    server: '/opt/relay/linux-unpacked/resources/agent/mcp.mjs',
  });
});

test('standard places: per-user first, then Program Files once; Mac Applications then ~/Applications', () => {
  assert.deepEqual(
    standardPlaces({ env: winEnv, platform: 'win32', home: 'C:\\Users\\Ann' }).map((p) => p.target),
    [perUser, 'C:\\Program Files\\Relay Cut'],
  );
  assert.deepEqual(
    standardPlaces({ env: {}, platform: 'win32', home: 'C:\\Users\\Ann' }).map((p) => p.target),
    [perUser, 'C:\\Program Files\\Relay Cut'],
  );
  assert.deepEqual(
    standardPlaces({ env: {}, platform: 'darwin', home: '/Users/ann' }).map((p) => p.target),
    ['/Applications/Relay Cut.app', '/Users/ann/Applications/Relay Cut.app'],
  );
  assert.deepEqual(standardPlaces({ env: {}, platform: 'linux', home: '/home/ann' }), []);
});

test('Windows: the per-user install is found and its version read', async () => {
  const hit = await locate({
    env: winEnv,
    platform: 'win32',
    home: 'C:\\Users\\Ann',
    run: noRecords,
    ...fs(winApp(perUser), {
      [`${perUser}\\resources\\agent\\version.json`]: '{"version":"0.4.33","build":"a5b4f204af30"}',
    }),
  });
  assert.equal(hit.found, true);
  assert.equal(hit.app, `${perUser}\\Relay Cut.exe`);
  assert.equal(hit.server, `${perUser}\\resources\\agent\\mcp.mjs`);
  assert.equal(hit.source, 'per-user install');
  assert.equal(hit.version, '0.4.33');
  assert.equal(hit.build, 'a5b4f204af30');
});

test('Windows: an all-users install is found when there is no per-user one; a bad version.json is no version', async () => {
  const folder = 'C:\\Program Files\\Relay Cut';
  const hit = await locate({
    env: winEnv,
    platform: 'win32',
    home: 'C:\\Users\\Ann',
    run: noRecords,
    ...fs(winApp(folder), { [`${folder}\\resources\\agent\\version.json`]: 'not json' }),
  });
  assert.equal(hit.found, true);
  assert.equal(hit.source, 'all-users install');
  assert.equal(hit.version, null);
  assert.deepEqual(
    hit.looked.map((l) => l.result),
    ['no app', 'found'],
  );
});

test('Windows: a folder chosen in the installer is found through its install record', async () => {
  const folder = 'E:\\Video Tools\\Relay Cut';
  const queries = [];
  const hit = await locate({
    env: winEnv,
    platform: 'win32',
    home: 'C:\\Users\\Ann',
    run: async (command, args) => {
      queries.push([command, ...args]);
      return args[1].startsWith('HKCU')
        ? `\r\nHKEY_CURRENT_USER\\Software\\33c75700-d416-5dd9-8e0f-795b577a21b1\r\n    InstallLocation    REG_SZ    ${folder}\r\n\r\n`
        : '';
    },
    ...fs(winApp(folder)),
  });
  assert.equal(hit.found, true);
  assert.equal(hit.app, `${folder}\\Relay Cut.exe`);
  assert.equal(hit.source, 'installer record (HKCU)');
  assert.deepEqual(queries[0], [
    'C:\\Windows\\System32\\reg.exe',
    'query',
    'HKCU\\Software\\33c75700-d416-5dd9-8e0f-795b577a21b1',
    '/v',
    'InstallLocation',
  ]);
  assert.equal(queries[1][2], 'HKLM\\Software\\33c75700-d416-5dd9-8e0f-795b577a21b1');
});

test('Windows: a standard folder is not checked twice when the install record names it too', async () => {
  const hit = await locate({
    env: winEnv,
    platform: 'win32',
    home: 'C:\\Users\\Ann',
    run: async (c, args) =>
      args[1].startsWith('HKCU')
        ? `    InstallLocation    REG_SZ    ${perUser.toUpperCase()}\r\n`
        : '',
    ...fs([]),
  });
  assert.equal(hit.found, false);
  assert.equal(hit.reason, 'not_installed');
  assert.equal(hit.looked.length, 2);
});

test('RELAY_CUT_APP wins, and a wrong one is reported, never replaced by another install', async () => {
  const files = fs([...winApp(perUser), ...winApp('D:\\Portable\\Relay Cut')]);
  const named = await locate({
    env: { ...winEnv, RELAY_CUT_APP: 'D:\\Portable\\Relay Cut\\Relay Cut.exe' },
    platform: 'win32',
    run: noRecords,
    ...files,
  });
  assert.equal(named.found, true);
  assert.equal(named.source, 'RELAY_CUT_APP');
  assert.equal(named.app, 'D:\\Portable\\Relay Cut\\Relay Cut.exe');

  let asked = false;
  const wrong = await locate({
    env: { ...winEnv, RELAY_CUT_APP: 'D:\\Nowhere' },
    platform: 'win32',
    run: async () => ((asked = true), ''),
    ...files,
  });
  assert.equal(wrong.found, false);
  assert.equal(wrong.reason, 'override_invalid');
  assert.equal(wrong.named, 'D:\\Nowhere');
  assert.equal(asked, false, 'no other place is searched');
  assert.deepEqual(wrong.looked, [
    { target: 'D:\\Nowhere', source: 'RELAY_CUT_APP', result: 'no app' },
  ]);

  const notApp = await locate({
    env: { RELAY_CUT_APP: '/Users/ann' },
    platform: 'darwin',
    ...fs([]),
  });
  assert.equal(notApp.reason, 'override_invalid');
  assert.equal(notApp.looked[0].result, 'not an app name');
});

test('an empty RELAY_CUT_APP (an extension setting left blank) is no override', async () => {
  const hit = await locate({
    env: { ...winEnv, RELAY_CUT_APP: '' },
    platform: 'win32',
    home: 'C:\\Users\\Ann',
    run: noRecords,
    ...fs(winApp(perUser)),
  });
  assert.equal(hit.found, true);
  assert.equal(hit.source, 'per-user install');
});

test('an app without an agent server is too old, also when named; a newer one elsewhere still wins', async () => {
  const old = await locate({
    env: winEnv,
    platform: 'win32',
    home: 'C:\\Users\\Ann',
    run: noRecords,
    ...fs([`${perUser}\\Relay Cut.exe`]),
  });
  assert.equal(old.found, false);
  assert.equal(old.reason, 'no_agent_server');
  assert.equal(old.app, `${perUser}\\Relay Cut.exe`);

  const named = await locate({
    env: { RELAY_CUT_APP: perUser },
    platform: 'win32',
    ...fs([`${perUser}\\Relay Cut.exe`]),
  });
  assert.equal(named.reason, 'no_agent_server');

  const newer = await locate({
    env: winEnv,
    platform: 'win32',
    home: 'C:\\Users\\Ann',
    run: noRecords,
    ...fs([`${perUser}\\Relay Cut.exe`, ...winApp('C:\\Program Files\\Relay Cut')]),
  });
  assert.equal(newer.found, true);
  assert.equal(newer.source, 'all-users install');
});

test('nothing installed: not_installed with every place looked', async () => {
  const miss = await locate({
    env: winEnv,
    platform: 'win32',
    home: 'C:\\Users\\Ann',
    run: noRecords,
    ...fs([]),
  });
  assert.equal(miss.found, false);
  assert.equal(miss.reason, 'not_installed');
  assert.deepEqual(
    miss.looked.map((l) => l.target),
    [perUser, 'C:\\Program Files\\Relay Cut'],
  );
});

test('Mac: /Applications, then ~/Applications, then Spotlight by bundle id (not the Trash)', async () => {
  const sys = await locate({
    env: {},
    platform: 'darwin',
    home: '/Users/ann',
    run: noRecords,
    ...fs(macApp('/Applications/Relay Cut.app')),
  });
  assert.equal(sys.found, true);
  assert.equal(sys.app, '/Applications/Relay Cut.app/Contents/MacOS/Relay Cut');
  assert.equal(sys.source, 'Applications');

  const mine = await locate({
    env: {},
    platform: 'darwin',
    home: '/Users/ann',
    run: noRecords,
    ...fs(macApp('/Users/ann/Applications/Relay Cut.app')),
  });
  assert.equal(mine.source, 'your Applications');

  let query;
  const spot = await locate({
    env: {},
    platform: 'darwin',
    home: '/Users/ann',
    run: async (command, args) => {
      query = [command, ...args];
      return '/Users/ann/.Trash/Relay Cut.app\n/Volumes/Work/Relay Cut 2.app\n';
    },
    ...fs([
      ...macApp('/Users/ann/.Trash/Relay Cut.app'),
      ...macApp('/Volumes/Work/Relay Cut 2.app'),
    ]),
  });
  assert.deepEqual(query, [
    '/usr/bin/mdfind',
    'kMDItemCFBundleIdentifier == "com.relaycut.editor"',
  ]);
  assert.equal(spot.found, true);
  assert.equal(spot.app, '/Volumes/Work/Relay Cut 2.app/Contents/MacOS/Relay Cut');
  assert.equal(spot.source, 'Spotlight');
});

test('Linux: unsupported unless RELAY_CUT_APP names an unpacked build', async () => {
  const miss = await locate({ env: {}, platform: 'linux', ...fs([]) });
  assert.equal(miss.reason, 'unsupported_platform');
  assert.equal(miss.platform, 'linux');
  const hit = await locate({
    env: { RELAY_CUT_APP: '/opt/linux-unpacked' },
    platform: 'linux',
    ...fs(['/opt/linux-unpacked/relay-cut', '/opt/linux-unpacked/resources/agent/mcp.mjs']),
  });
  assert.equal(hit.found, true);
});

test('parseInstallLocation reads REG_SZ and expands REG_EXPAND_SZ', () => {
  assert.equal(
    parseInstallLocation(
      '    InstallLocation    REG_SZ    C:\\Users\\Ann\\AppData\\Local\\Programs\\Relay Cut\r\n',
    ),
    'C:\\Users\\Ann\\AppData\\Local\\Programs\\Relay Cut',
  );
  assert.equal(
    parseInstallLocation(
      '    InstallLocation    REG_EXPAND_SZ    %LOCALAPPDATA%\\Programs\\Relay Cut\n',
      {
        LOCALAPPDATA: 'C:\\L',
      },
    ),
    'C:\\L\\Programs\\Relay Cut',
  );
  assert.equal(
    parseInstallLocation(
      'ERROR: The system was unable to find the specified registry key or value.',
    ),
    null,
  );
  assert.equal(parseInstallLocation(''), null);
});

test('recordedPlaces asks reg.exe from the system folder, and nothing on Linux', async () => {
  const calls = [];
  await recordedPlaces({
    env: { windir: 'D:\\Win' },
    platform: 'win32',
    run: async (c) => (calls.push(c), ''),
  });
  assert.deepEqual(calls, ['D:\\Win\\System32\\reg.exe', 'D:\\Win\\System32\\reg.exe']);
  assert.deepEqual(await recordedPlaces({ env: {}, platform: 'linux', run: async () => 'x' }), []);
});

test('runQuiet answers empty for a program that is not there', async () => {
  assert.equal(await runQuiet('relay-cut-mcp-no-such-program-xyz', []), '');
});
