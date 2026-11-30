// A stand-in for Relay Cut's agent server in tests: answers each line of stdin with what it
// received, its arguments and ELECTRON_RUN_AS_NODE, then exits with ECHO_EXIT when input ends.
import { createInterface } from 'node:readline';

process.stderr.write('echo server: ready\n');
const lines = createInterface({ input: process.stdin, crlfDelay: Infinity });
lines.on('line', (line) => {
  process.stdout.write(
    `${JSON.stringify({ echo: JSON.parse(line), argv: process.argv.slice(2), runAsNode: process.env.ELECTRON_RUN_AS_NODE ?? null })}\n`,
  );
});
lines.on('close', () => process.exit(Number(process.env.ECHO_EXIT || 0)));
