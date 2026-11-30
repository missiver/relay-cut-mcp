// The answer when there is no Relay Cut agent server to start: a small MCP server on stdio that
// answers every request with what is missing and where to get Relay Cut. It holds no editing
// tools; its one tool, relay_cut_setup, returns the same message so an agent can read it to the
// person. Newline-delimited JSON-RPC 2.0, as MCP's stdio transport is.
import { createInterface } from 'node:readline';
import { DOWNLOAD_URL, OVERRIDE, PRODUCT_NAME } from './locate.mjs';

export const SETUP_TOOL = 'relay_cut_setup';
// Protocol versions this answer speaks; a client asking for another gets the newest.
export const PROTOCOL_VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];

const lookedLine = (looked = []) =>
  looked.length
    ? ` Looked in: ${looked.map((l) => `${l.target} (${l.source}: ${l.result})`).join('; ')}.`
    : '';

// One plain message for a locate() miss (or a start that failed).
export function setupMessage(miss) {
  const where = `If ${PRODUCT_NAME} is installed somewhere else, set ${OVERRIDE} to the app (Windows: ${PRODUCT_NAME}.exe or its folder; Mac: ${PRODUCT_NAME}.app) in this server's environment.`;
  switch (miss?.reason) {
    case 'override_invalid':
      return `${OVERRIDE} names ${miss.named}, but no ${PRODUCT_NAME} app is there. Point ${OVERRIDE} at the ${PRODUCT_NAME} app (Windows: ${PRODUCT_NAME}.exe or its folder; Mac: ${PRODUCT_NAME}.app), or remove it to search the standard places. ${PRODUCT_NAME} is free at ${DOWNLOAD_URL}.${lookedLine(miss.looked)}`;
    case 'no_agent_server':
      return `The ${PRODUCT_NAME} app at ${miss.app} is too old to include its agent server. Update ${PRODUCT_NAME} (Help > Check for updates, or download the latest free version at ${DOWNLOAD_URL}), then restart this MCP server or your agent app.${lookedLine(miss.looked)}`;
    case 'unsupported_platform':
      return `${PRODUCT_NAME} runs on Windows and Mac (Apple silicon); this computer runs ${miss.platform}. Download ${PRODUCT_NAME} for a Windows or Mac computer at ${DOWNLOAD_URL}. A Linux test build is not installed by default: set ${OVERRIDE} to its unpacked folder to use one.`;
    case 'start_failed':
      return `${PRODUCT_NAME} was found at ${miss.app}, but its agent server could not be started (${miss.error}). Reinstall or update ${PRODUCT_NAME} from ${DOWNLOAD_URL}, then restart this MCP server or your agent app.`;
    case 'installed_since':
      return `${PRODUCT_NAME} is installed now (${miss.app}). Restart this MCP server (or your agent app) to connect to it.`;
    default:
      return `${PRODUCT_NAME} is not installed on this computer. ${PRODUCT_NAME} is a free desktop video editor for Windows and Mac that your agent drives through this MCP server. Download it at ${DOWNLOAD_URL}, install it and open it once, then restart this MCP server (or your agent app). ${where}${lookedLine(miss?.looked)}`;
  }
}

const setupTool = {
  name: SETUP_TOOL,
  title: `Get ${PRODUCT_NAME}`,
  description: `${PRODUCT_NAME} is not available on this computer yet, so its editing tools are not listed. Call this to get the reason, the free download link (${DOWNLOAD_URL}) and the steps to connect, and read them to the person.`,
  inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  annotations: { title: `Get ${PRODUCT_NAME}`, readOnlyHint: true, openWorldHint: false },
};

// The reply to one JSON-RPC message (an object), or null for a notification or a reply.
// state: {message, version, recheck?: () => string | null} where recheck answers a newer message
// (Relay Cut was installed while this server ran) or null.
export function answer(request, state) {
  if (!request || typeof request !== 'object' || Array.isArray(request))
    return { jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Invalid request' } };
  const { id, method, params } = request;
  if (id === undefined || id === null) return null; // a notification (initialized, cancelled, …)
  if (typeof method !== 'string') return null; // a reply to something we never sent
  const message = state.recheck?.() || state.message;
  const ok = (result) => ({ jsonrpc: '2.0', id, result });
  switch (method) {
    case 'initialize': {
      const asked = params?.protocolVersion;
      return ok({
        protocolVersion: PROTOCOL_VERSIONS.includes(asked) ? asked : PROTOCOL_VERSIONS[0],
        capabilities: { tools: { listChanged: false } },
        serverInfo: {
          name: 'relay-cut',
          title: `${PRODUCT_NAME} (not available)`,
          version: state.version,
        },
        instructions: message,
      });
    }
    case 'ping':
      return ok({});
    case 'tools/list':
      return ok({ tools: [setupTool] });
    case 'tools/call': {
      const name = params?.name;
      const text =
        name === SETUP_TOOL
          ? message
          : `${name ? `The tool ${name} is not available: ` : ''}${message}`;
      return ok({ content: [{ type: 'text', text }], isError: name !== SETUP_TOOL });
    }
    case 'resources/list':
      return ok({ resources: [] });
    case 'resources/templates/list':
      return ok({ resourceTemplates: [] });
    case 'prompts/list':
      return ok({ prompts: [] });
    default:
      return {
        jsonrpc: '2.0',
        id,
        error: { code: -32601, message: `${method} is not available: ${message}` },
      };
  }
}

// Reply to one line of input: a JSON string to write, or null.
export function answerLine(line, state) {
  const text = line.trim();
  if (!text) return null;
  let request;
  try {
    request = JSON.parse(text);
  } catch {
    return JSON.stringify({
      jsonrpc: '2.0',
      id: null,
      error: { code: -32700, message: 'Parse error' },
    });
  }
  if (Array.isArray(request)) {
    const replies = request.map((r) => answer(r, state)).filter(Boolean);
    return replies.length ? JSON.stringify(replies) : null;
  }
  const reply = answer(request, state);
  return reply ? JSON.stringify(reply) : null;
}

// Serve on input/output until input ends. Resolves when it does.
export function serve(state, { input = process.stdin, output = process.stdout } = {}) {
  return new Promise((resolve) => {
    const lines = createInterface({ input, crlfDelay: Infinity });
    lines.on('line', (line) => {
      const reply = answerLine(line, state);
      if (reply) output.write(`${reply}\n`);
    });
    lines.on('close', resolve);
  });
}
