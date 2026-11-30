#!/usr/bin/env node
// The MCP server for Relay Cut: starts the agent server of the Relay Cut app installed on this
// computer (see ../src/main.mjs). Run as an MCP stdio server: npx -y relay-cut-mcp
import { main } from '../src/main.mjs';

main().then(
  (code) => {
    process.exitCode = code;
  },
  (error) => {
    process.stderr.write(`relay-cut-mcp: ${error?.stack || error}\n`);
    process.exitCode = 1;
  },
);
