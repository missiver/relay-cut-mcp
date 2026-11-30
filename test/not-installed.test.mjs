import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PassThrough } from 'node:stream';
import {
  PROTOCOL_VERSIONS,
  SETUP_TOOL,
  answer,
  answerLine,
  serve,
  setupMessage,
} from '../src/not-installed.mjs';

const LINK = 'https://relaycut.ai';
const miss = {
  reason: 'not_installed',
  looked: [{ target: 'C:\\P\\Relay Cut', source: 'per-user install', result: 'no app' }],
};
const state = { message: setupMessage(miss), version: '0.1.0' };
const call = (method, params, id = 1) => answer({ jsonrpc: '2.0', id, method, params }, state);

test('every miss says what is wrong and gives the download link', () => {
  const cases = {
    not_installed: miss,
    override_invalid: { reason: 'override_invalid', named: 'D:\\Nowhere', looked: [] },
    no_agent_server: { reason: 'no_agent_server', app: 'C:\\Old\\Relay Cut.exe', looked: [] },
    unsupported_platform: { reason: 'unsupported_platform', platform: 'linux' },
    start_failed: { reason: 'start_failed', app: 'C:\\A\\Relay Cut.exe', error: 'EACCES' },
  };
  for (const [reason, value] of Object.entries(cases)) {
    const text = setupMessage(value);
    assert.ok(text.includes(LINK), `${reason} names the link`);
    assert.doesNotMatch(text, /undefined/, reason);
  }
  assert.match(
    setupMessage(cases.not_installed),
    /not installed on this computer.*RELAY_CUT_APP.*Looked in: C:\\P\\Relay Cut \(per-user install: no app\)/s,
  );
  assert.match(setupMessage(cases.override_invalid), /RELAY_CUT_APP names D:\\Nowhere/);
  assert.match(setupMessage(cases.no_agent_server), /too old.*Update Relay Cut/s);
  assert.match(setupMessage(cases.unsupported_platform), /runs linux/);
  assert.match(setupMessage(cases.start_failed), /could not be started \(EACCES\)/);
  assert.match(
    setupMessage({ reason: 'installed_since', app: 'C:\\A\\Relay Cut.exe' }),
    /installed now .*Restart/,
  );
});

test('initialize answers the asked protocol version when known, else the newest, with the message as instructions', () => {
  const asked = call('initialize', {
    protocolVersion: '2025-03-26',
    capabilities: {},
    clientInfo: { name: 't', version: '1' },
  });
  assert.equal(asked.result.protocolVersion, '2025-03-26');
  assert.equal(asked.result.serverInfo.name, 'relay-cut');
  assert.equal(asked.result.serverInfo.version, '0.1.0');
  assert.deepEqual(asked.result.capabilities, { tools: { listChanged: false } });
  assert.equal(asked.result.instructions, state.message);
  assert.equal(
    call('initialize', { protocolVersion: '1999-01-01' }).result.protocolVersion,
    PROTOCOL_VERSIONS[0],
  );
});

test('tools/list holds only the setup tool; calling it is the message, any other tool is an error naming it', () => {
  const { tools } = call('tools/list').result;
  assert.deepEqual(
    tools.map((t) => t.name),
    [SETUP_TOOL],
  );
  assert.equal(tools[0].inputSchema.type, 'object');
  assert.ok(tools[0].description.includes(LINK));
  const setup = call('tools/call', { name: SETUP_TOOL, arguments: {} }).result;
  assert.equal(setup.isError, false);
  assert.equal(setup.content[0].text, state.message);
  const other = call('tools/call', { name: 'relay_state', arguments: {} }).result;
  assert.equal(other.isError, true);
  assert.match(
    other.content[0].text,
    /^The tool relay_state is not available: Relay Cut is not installed/,
  );
});

test('other methods: ping, empty lists, and a method-not-found error that carries the message', () => {
  assert.deepEqual(call('ping').result, {});
  assert.deepEqual(call('resources/list').result, { resources: [] });
  assert.deepEqual(call('resources/templates/list').result, { resourceTemplates: [] });
  assert.deepEqual(call('prompts/list').result, { prompts: [] });
  const unknown = call('resources/read', { uri: 'relay://guide' }, 'a');
  assert.equal(unknown.id, 'a');
  assert.equal(unknown.error.code, -32601);
  assert.ok(unknown.error.message.includes(LINK));
});

test('notifications and replies get no answer; bad input gets JSON-RPC errors; batches answer as one array', () => {
  assert.equal(answer({ jsonrpc: '2.0', method: 'notifications/initialized' }, state), null);
  assert.equal(answer({ jsonrpc: '2.0', id: 3, result: {} }, state), null);
  assert.equal(answer('x', state).error.code, -32600);
  assert.equal(JSON.parse(answerLine('{oops', state)).error.code, -32700);
  assert.equal(answerLine('   ', state), null);
  const batch = JSON.parse(
    answerLine(
      JSON.stringify([
        { jsonrpc: '2.0', id: 1, method: 'ping' },
        { jsonrpc: '2.0', method: 'notifications/x' },
      ]),
      state,
    ),
  );
  assert.deepEqual(batch, [{ jsonrpc: '2.0', id: 1, result: {} }]);
  assert.equal(answerLine(JSON.stringify([{ jsonrpc: '2.0', method: 'n' }]), state), null);
});

test('a recheck that finds the app replaces the message', () => {
  const later = { ...state, recheck: () => 'Relay Cut is installed now.' };
  assert.equal(
    answer({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: SETUP_TOOL } }, later)
      .result.content[0].text,
    'Relay Cut is installed now.',
  );
});

test('serve speaks newline-delimited JSON on streams until input ends', async () => {
  const input = new PassThrough(),
    output = new PassThrough();
  let text = '';
  output.on('data', (d) => (text += d));
  const done = serve(state, { input, output });
  input.write(
    `${JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } })}\n`,
  );
  input.write(`${JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' })}\r\n`);
  input.end(`${JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list' })}\n`);
  await done;
  const replies = text
    .trim()
    .split('\n')
    .map((l) => JSON.parse(l));
  assert.deepEqual(
    replies.map((r) => r.id),
    [1, 2],
  );
  assert.equal(replies[0].result.protocolVersion, '2025-06-18');
  assert.equal(replies[1].result.tools[0].name, SETUP_TOOL);
});
