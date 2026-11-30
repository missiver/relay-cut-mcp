# Releasing relay-cut-mcp

For maintainers. One release goes to npm (`relay-cut-mcp`), then to the official MCP Registry (`ai.relaycut/relay-cut`). Glama, the Claude plugin directory and other lists read this repository.

## When to release

The launcher needs no change when Relay Cut adds tools: it passes the app's own server through. Release a new version when any of these changes in the app:

- the install layout (where `resources/agent/mcp.mjs` sits)
- the executable name or the app id
- how the app runs its agent server

## Steps

1. **One version everywhere.** Set the same version in `package.json`, `server.json` (both `version` and `packages[0].version`), `manifest.json` and `.claude-plugin/plugin.json`.
2. **Check.** Both must pass:

   ```sh
   npm test
   node tools/check-release.mjs
   ```

   `check-release` prints "Ready to publish" only when the license, the owner, the repository, the author and the homepage agree in every manifest, and `server.json` matches `package.json` (`mcpName`, the package name, a description of 100 characters or fewer). npm runs it again before publishing.

3. **Tag** the commit `v<version>` and push the tag.
4. **npm.** Signed in as the publisher, from the repository root:

   ```sh
   npm publish
   npx -y relay-cut-mcp@<version> --version
   ```

5. **MCP Registry.** The registry checks that the npm package's `mcpName` is `ai.relaycut/relay-cut`, so npm comes first. The namespace is proved by the file `https://relaycut.ai/.well-known/mcp-registry-auth`, which holds the line `v=MCPv1; k=ed25519; p=<public key>`. The maintainers keep the matching private key; it is never in this repository.

   ```sh
   mcp-publisher login http --domain relaycut.ai --private-key "<private key, hex>"
   mcp-publisher publish
   curl "https://registry.modelcontextprotocol.io/v0/servers?search=ai.relaycut/relay-cut"
   ```

6. **MCPB file** (optional, for Claude desktop's local install). `npx @anthropic-ai/mcpb pack . relay-cut-mcp-<version>.mcpb` packs the files `.mcpbignore` leaves in. Attach it to the GitHub release.
