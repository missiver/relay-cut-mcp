// relay-cut-mcp: start the agent server of the Relay Cut app installed on this computer and hand
// it this process's stdin, stdout and stderr, exactly as the app's own "Connect your agent" entry
// does ({command: <Relay Cut executable>, args: [<resources/agent/mcp.mjs>], env:
// {ELECTRON_RUN_AS_NODE: "1"}}). Bytes pass straight through: the launcher reads none of them.
// When there is no server to start, it answers MCP itself with what is missing and where to get
// Relay Cut (not-installed.mjs).
import { spawn as nodeSpawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { DOWNLOAD_URL, OVERRIDE, PRODUCT_NAME, locate } from './locate.mjs';
import { serve, setupMessage } from './not-installed.mjs';

export const version = JSON.parse(
  readFileSync(fileURLToPath(new URL('../package.json', import.meta.url)), 'utf8'),
).version;

const OWN_FLAGS = ['--help', '-h', '--version', '--where'];

export const usage = `relay-cut-mcp ${version}: the MCP server for ${PRODUCT_NAME}, the desktop video editor your agent can drive.

Usage (as an MCP stdio server, in your agent app's config):
  npx -y relay-cut-mcp [server options]

It finds the ${PRODUCT_NAME} app installed on this computer and starts the agent server the app
ships with, on the app's own runtime. Every other option goes to that server, for example
--session <id> or --project <file> to choose a window, or --tools-page <n>.

  --where     print where ${PRODUCT_NAME} was looked for and found (JSON), then exit
  --version   print this launcher's version
  --help      print this help

Environment:
  ${OVERRIDE}   the ${PRODUCT_NAME} app, when it is not in a standard place
                  (Windows: ${PRODUCT_NAME}.exe or its folder; Mac: ${PRODUCT_NAME}.app)

${PRODUCT_NAME} is free: ${DOWNLOAD_URL}
`;

// What to run for a found app: {command, args, env}.
export function serverCommand(found, argv = [], env = process.env) {
  return {
    command: found.app,
    args: [found.server, ...argv],
    env: { ...env, ELECTRON_RUN_AS_NODE: '1' },
  };
}

// Start the app's agent server with inherited stdio. Resolves {code} when it exits, or
// {error} when it could not be started at all (nothing was read from stdin then).
export function launch(found, argv = [], { env = process.env, spawn = nodeSpawn } = {}) {
  const { command, args, env: childEnv } = serverCommand(found, argv, env);
  return new Promise((resolve) => {
    let child;
    try {
      child = spawn(command, args, { stdio: 'inherit', env: childEnv, windowsHide: true });
    } catch (error) {
      resolve({ error });
      return;
    }
    let started = false;
    child.once('spawn', () => (started = true));
    child.once('error', (error) => {
      if (!started) resolve({ error });
    });
    child.once('exit', (code, signal) => resolve({ code: signal ? 1 : (code ?? 1), signal }));
    const forward = (signal) => {
      try {
        child.kill(signal);
      } catch {}
    };
    for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'])
      process.once(signal, () => forward(signal));
  });
}

// → the exit code.
export async function main(
  argv = process.argv.slice(2),
  {
    env = process.env,
    out = process.stdout,
    err = process.stderr,
    find = () => locate({ env }),
    start = (found, args) => launch(found, args, { env }),
    answerMcp = (state) => serve(state),
  } = {},
) {
  if (argv.includes('--help') || argv.includes('-h')) {
    out.write(usage);
    return 0;
  }
  if (argv.includes('--version')) {
    out.write(`${version}\n`);
    return 0;
  }
  const found = await find();
  if (argv.includes('--where')) {
    out.write(`${JSON.stringify({ launcher: version, ...found }, null, 2)}\n`);
    return found.found ? 0 : 1;
  }
  const passed = argv.filter((a) => !OWN_FLAGS.includes(a));
  let miss = found;
  if (found.found) {
    err.write(
      `relay-cut-mcp ${version}: starting the agent server of ${PRODUCT_NAME}${found.version ? ` ${found.version}` : ''} at ${found.app}\n`,
    );
    const result = await start(found, passed);
    if (!result.error) return result.code;
    miss = {
      reason: 'start_failed',
      app: found.app,
      error: result.error.code || result.error.message,
    };
  }
  const message = setupMessage(miss);
  err.write(`relay-cut-mcp ${version}: ${message}\n`);
  // Relay Cut installed while this server runs: say to restart instead of to download.
  let installedAt = null;
  const recheck = () => {
    if (miss.reason !== 'not_installed') return null;
    if (installedAt) return setupMessage({ reason: 'installed_since', app: installedAt });
    return null;
  };
  const state = { message, version, recheck };
  if (miss.reason === 'not_installed') {
    // Look again at most every 10 s, off the request path.
    let last = 0;
    state.recheck = () => {
      const now = Date.now();
      if (!installedAt && now - last > 10_000) {
        last = now;
        Promise.resolve(find())
          .then((again) => {
            if (again.found) installedAt = again.app;
          })
          .catch(() => {});
      }
      return recheck();
    };
  }
  await answerMcp(state);
  return 0;
}
