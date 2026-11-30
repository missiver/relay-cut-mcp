# For directories that build a server to inspect it (Glama runs tools/list in a sandbox).
# Relay Cut is a desktop app, so inside a container this server answers in its not-installed
# mode: one tool, relay_cut_setup, with the download link. Nothing is fetched at build time.
FROM node:22-alpine
WORKDIR /app
COPY package.json README.md LICENSE ./
COPY bin ./bin
COPY src ./src
ENTRYPOINT ["node", "/app/bin/relay-cut-mcp.mjs"]
