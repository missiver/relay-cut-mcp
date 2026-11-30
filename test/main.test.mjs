import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch, main, serverCommand, version } from '../src/main.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const bin = path.join(here, '..', 'bin', 'relay-cut-mcp.mjs');
const echo = path.join(here, 'fixtures', 'echo-server.mjs');
const sink = () => {
  const s = { text: '', write: (t) => ((s.text += t), true) };
  return s;
};
const found = {
  found: true,
  app: 'C:\\A\\Relay Cut.exe',
  server: 'C:\\A\\resources\\agent\\mcp.mjs',
  version: '0.4.34',
  source: 'per-user install',
  looked: [],
};

// Run a child with stdin lines; resolve {code, replies, stderr} once it exits.
function run(command, args, { env, lines = [], closeAfter = lines.length } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { env, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
    let out = '',
      err = '';
    const timer = setTimeout(
      () => (child.kill(), reject(new Error(`timed out; stdout ${out} stderr ${err}`))),
      20_000,
    );
    child.stdout.on('data', (d) => {
      out += d;
      if (out.split('\n').filter(Boolean).length >= closeAfter) child.stdin.end();
    });
    child.stderr.on('data', (d) => (err += d));
    child.on('error', reject);
    child.on('exit', (code) => {
      clearTimeout(timer);
      resolve({
        code,
        replies: out
          .split('\n')
          .filter(Boolean)
          .map((l) => JSON.parse(l)),
        stderr: err,
      });
    });
    for (const line of lines) child.stdin.write(`${JSON.stringify(line)}\n`);
    if (!closeAfter) child.stdin.end();
  });
}

test('--help, --version and --where answer on stdout and exit', async () => {
  const out = sink();
  assert.equal(
    await main(['--help'], { out, find: async () => assert.fail('no search for help') }),
    0,
  );
  assert.match(out.text, /npx -y relay-cut-mcp/);
  assert.match(out.text, /RELAY_CUT_APP/);
  assert.match(out.text, /https:\/\/relaycut\.ai/);
  const v = sink();
  assert.equal(await main(['--version'], { out: v }), 0);
  assert.equal(v.text, `${version}\n`);
  const w = sink();
  assert.equal(await main(['--where'], { out: w, find: async () => found }), 0);
  assert.equal(JSON.parse(w.text).app, found.app);
  const m = sink();
  assert.equal(
    await main(['--where'], {
      out: m,
      find: async () => ({ found: false, reason: 'not_installed', looked: [] }),
    }),
    1,
  );
  assert.equal(JSON.parse(m.text).reason, 'not_installed');
});

test('a found app starts its agent server with every other argument, and its exit code is ours', async () => {
  let started;
  const err = sink();
  const code = await main(['--session', 'abc', '--tools-page', '50'], {
    err,
    find: async () => found,
    start: async (f, args) => ((started = { f, args }), { code: 3 }),
    answerMcp: () => assert.fail('no fallback when the server ran'),
  });
  assert.equal(code, 3);
  assert.deepEqual(started.args, ['--session', 'abc', '--tools-page', '50']);
  assert.equal(started.f.server, found.server);
  assert.match(
    err.text,
    /starting the agent server of Relay Cut 0\.4\.34 at C:\\A\\Relay Cut\.exe/,
  );
});

test('a server that cannot start, or no app at all, is answered by the setup server', async () => {
  let state;
  const code = await main([], {
    err: sink(),
    find: async () => found,
    start: async () => ({ error: Object.assign(new Error('spawn EACCES'), { code: 'EACCES' }) }),
    answerMcp: async (s) => (state = s),
  });
  assert.equal(code, 0);
  assert.match(state.message, /could not be started \(EACCES\)/);

  let finds = 0;
  const err = sink();
  await main([], {
    err,
    find: async () =>
      ++finds === 1 ? { found: false, reason: 'not_installed', looked: [] } : found,
    answerMcp: async (s) => (state = s),
  });
  assert.match(err.text, /not installed on this computer/);
  assert.match(state.message, /not installed/);
  assert.equal(state.recheck(), null, 'the first look again runs in the background');
  await new Promise((r) => setImmediate(r));
  assert.match(state.recheck(), /installed now \(C:\\A\\Relay Cut\.exe\)/);
  assert.equal(finds, 2);
});

test('serverCommand is the app on its agent server with ELECTRON_RUN_AS_NODE=1, other env kept', () => {
  const cmd = serverCommand(found, ['--project', 'x.relay'], {
    PATH: 'p',
    ELECTRON_RUN_AS_NODE: '0',
  });
  assert.equal(cmd.command, found.app);
  assert.deepEqual(cmd.args, [found.server, '--project', 'x.relay']);
  assert.deepEqual(cmd.env, { PATH: 'p', ELECTRON_RUN_AS_NODE: '1' });
});

test('launch passes stdin and stdout straight through to a real child and returns its exit code', async () => {
  const script = `import(${JSON.stringify(new URL('../src/main.mjs', import.meta.url).href)}).then(async (m) => {
    const r = await m.launch({ app: process.execPath, server: ${JSON.stringify(echo)} }, ['--session', 's1']);
    process.exit(r.error ? 99 : r.code);
  });`;
  const r = await run(process.execPath, ['-e', script], {
    env: { ...process.env, ECHO_EXIT: '7' },
    lines: [{ jsonrpc: '2.0', id: 1, method: 'tools/list' }],
  });
  assert.equal(r.code, 7);
  assert.deepEqual(r.replies[0].echo, { jsonrpc: '2.0', id: 1, method: 'tools/list' });
  assert.deepEqual(r.replies[0].argv, ['--session', 's1']);
  assert.equal(r.replies[0].runAsNode, '1');
  assert.match(r.stderr, /echo server: ready/);
});

test('launch reports a program that is not there as an error, not an exit', async () => {
  const r = await launch(
    { app: path.join(os.tmpdir(), 'relay-cut-mcp-missing', 'Relay Cut.exe'), server: echo },
    [],
    { env: {} },
  );
  assert.ok(r.error);
  assert.equal(r.error.code, 'ENOENT');
});

// End to end through bin/: a fake installed app whose executable is this Node (copied on Windows,
// linked elsewhere) and whose agent server is the echo fixture.
let root, appTarget;
before(() => {
  root = mkdtempSync(path.join(os.tmpdir(), 'relay-cut-mcp-test-'));
  if (process.platform === 'darwin') {
    appTarget = path.join(root, 'Relay Cut.app');
    mkdirSync(path.join(appTarget, 'Contents', 'MacOS'), { recursive: true });
    symlinkSync(process.execPath, path.join(appTarget, 'Contents', 'MacOS', 'Relay Cut'));
    mkdirSync(path.join(appTarget, 'Contents', 'Resources', 'agent'), { recursive: true });
    copyFileSync(echo, path.join(appTarget, 'Contents', 'Resources', 'agent', 'mcp.mjs'));
    writeFileSync(
      path.join(appTarget, 'Contents', 'Resources', 'agent', 'version.json'),
      '{"version":"9.9.9"}',
    );
  } else {
    appTarget = path.join(root, 'Relay Cut');
    mkdirSync(path.join(appTarget, 'resources', 'agent'), { recursive: true });
    const exe = path.join(appTarget, process.platform === 'win32' ? 'Relay Cut.exe' : 'relay-cut');
    if (process.platform === 'win32') copyFileSync(process.execPath, exe);
    else symlinkSync(process.execPath, exe);
    copyFileSync(echo, path.join(appTarget, 'resources', 'agent', 'mcp.mjs'));
    writeFileSync(
      path.join(appTarget, 'resources', 'agent', 'version.json'),
      '{"version":"9.9.9"}',
    );
  }
});
after(() => rmSync(root, { recursive: true, force: true }));

test('bin: RELAY_CUT_APP names an app, whose agent server gets the stdio and the arguments', async () => {
  const r = await run(process.execPath, [bin, '--session', 'abc'], {
    env: { ...process.env, RELAY_CUT_APP: appTarget, ECHO_EXIT: '0' },
    lines: [{ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} }],
  });
  assert.equal(r.code, 0, r.stderr);
  assert.equal(r.replies[0].echo.method, 'initialize');
  assert.deepEqual(r.replies[0].argv, ['--session', 'abc']);
  assert.equal(r.replies[0].runAsNode, '1');
  assert.match(r.stderr, /starting the agent server of Relay Cut 9\.9\.9/);
});

test('bin: a RELAY_CUT_APP with no app behind it answers MCP with the reason and the link', async () => {
  const r = await run(process.execPath, [bin], {
    env: { ...process.env, RELAY_CUT_APP: path.join(root, 'nowhere') },
    lines: [
      { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } },
      { jsonrpc: '2.0', method: 'notifications/initialized' },
      { jsonrpc: '2.0', id: 2, method: 'tools/list' },
      {
        jsonrpc: '2.0',
        id: 3,
        method: 'tools/call',
        params: { name: 'relay_state', arguments: {} },
      },
    ],
    closeAfter: 3,
  });
  assert.equal(r.code, 0);
  assert.deepEqual(
    r.replies.map((x) => x.id),
    [1, 2, 3],
  );
  assert.match(
    r.replies[0].result.instructions,
    /RELAY_CUT_APP names .*nowhere, but no Relay Cut app is there/,
  );
  assert.deepEqual(
    r.replies[1].result.tools.map((t) => t.name),
    ['relay_cut_setup'],
  );
  assert.equal(r.replies[2].result.isError, true);
  assert.match(r.replies[2].result.content[0].text, /https:\/\/relaycut\.ai/);
  assert.match(r.stderr, /no Relay Cut app is there/);
});
