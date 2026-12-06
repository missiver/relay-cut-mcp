# Relay Cut MCP server

[![Relay Cut MCP server](https://glama.ai/mcp/servers/missiver/relay-cut-mcp/badges/score.svg)](https://glama.ai/mcp/servers/missiver/relay-cut-mcp)

Drive the Relay Cut desktop video editor: timeline edits, captions, sound, color and export.

[Relay Cut](https://relaycut.ai) is a free timeline video editor for Windows and Mac that your AI agent can drive. Ask Claude, Codex or any MCP client for the edit. You watch every cut, caption and keyframe land on the timeline, labeled with the agent that made it, and you can take over or undo at any time.

This package is the MCP server for it. It is a small launcher: it finds the Relay Cut app installed on your computer and starts the agent server that ships inside the app. It runs that server on the app's own runtime and passes your client's messages straight through. It contains none of the editor's code. The editor is free to use but not open source, so you need the app installed: [download it free](https://relaycut.ai).

## Requirements

- Relay Cut installed, on Windows (x64) or a Mac with Apple silicon: <https://relaycut.ai>. It is free and needs no account.
- Node.js 18 or newer, to run this launcher with `npx`. The Relay Cut app and its agent server need no Node of their own.

Already have Relay Cut? Its own **Connect your agent** button (the header chip) connects Claude desktop, Codex and Claude Code in one click, without this package. Use this package for other MCP clients, or when you install from a directory or registry. Use one or the other for each client: with both, the client starts two servers and lists every tool twice.

## Set up your client

Open Relay Cut once, then add the server to your client.

**Claude Code**

```sh
claude mcp add relay-cut -- npx -y relay-cut-mcp
```

**Claude Code, as a plugin** (the server plus a short skill on how to direct an edit):

```text
/plugin install relay-cut --marketplace missiver/relay-cut-mcp
```

That one line needs Claude Code 2.1.275 or newer. On an older one, add the marketplace first:

```text
/plugin marketplace add missiver/relay-cut-mcp
/plugin install relay-cut@relay-cut
```

The plugin starts the launcher with `node`, so Node.js must be on your PATH. It does not update by itself: to get a newer skill, open `/plugin`, choose Relay Cut on the Installed tab and select Update now.

**Claude desktop** (`claude_desktop_config.json`), **Cursor** (`.cursor/mcp.json`) and most other clients:

```json
{
  "mcpServers": {
    "relay-cut": {
      "command": "npx",
      "args": ["-y", "relay-cut-mcp"]
    }
  }
}
```

**Codex** (`~/.codex/config.toml`):

```toml
[mcp_servers.relay-cut]
command = "npx"
args = ["-y", "relay-cut-mcp"]
startup_timeout_sec = 60
```

Codex gives a server 10 seconds to start unless told otherwise, and the first `npx` run downloads the launcher. Or run `codex mcp add relay-cut -- npx -y relay-cut-mcp` and add the timeout line to the table it writes.

On Windows, if your client cannot start `npx`, use `"command": "cmd"` with `"args": ["/c", "npx", "-y", "relay-cut-mcp"]`.

Then ask your agent for an edit, for example: "Open my interview in Relay Cut, cut the long pauses, add captions and export it for social."

## How it finds Relay Cut

1. `RELAY_CUT_APP`, when it is set. It can name `Relay Cut.exe` or its folder on Windows, or `Relay Cut.app` on a Mac. A wrong value is reported, and no other place is searched.
2. The standard install folders:
   - Windows: `%LOCALAPPDATA%\Programs\Relay Cut` (an install for one user), then `C:\Program Files\Relay Cut` (an install for all users).
   - Mac: `/Applications/Relay Cut.app`, then `~/Applications/Relay Cut.app`.
3. The installer's own record. On Windows that is the registry entry the Relay Cut installer writes, which also covers a folder you chose. On a Mac it is Spotlight, by the app's bundle id.

`npx -y relay-cut-mcp --where` prints where it looked and what it found.

## When Relay Cut is not installed

The server still starts and answers every request. It lists one tool, `relay_cut_setup`. That tool, the server's instructions and any other tool call all say what is missing and link to <https://relaycut.ai>, so your agent can tell you. If you install Relay Cut while the server runs, it says to restart the server.

The answer is the same, with its own reason, in four cases:

- An app too old to include an agent server: update Relay Cut.
- A `RELAY_CUT_APP` that names no app.
- A computer that is neither Windows nor a Mac.
- An app that could not be started.

## Options

Every option except the three below goes to Relay Cut's agent server:

- `--session <id>` or `--project <file>` chooses a window when several are open.
- `--tools-page <n>` sends `tools/list` in pages.

The launcher's own options:

| Option      | What it does                                                         |
| ----------- | -------------------------------------------------------------------- |
| `--where`   | Prints where Relay Cut was looked for and found, as JSON, then exits |
| `--version` | Prints this launcher's version                                       |
| `--help`    | Prints help                                                          |

## Privacy

The launcher sends nothing over the network and collects nothing. It reads only:

- the install folders above
- the app's `agent/version.json`
- on Windows, the installer's registry entry
- on a Mac, Spotlight's answer for the app's bundle id

Everything else is Relay Cut itself, which runs on your computer. Your own AI subscription (Claude, Codex) does the thinking. Optional AI generation through Missiver Studio credits is quoted first, and nothing is spent until you say yes.

## Develop

The source is at <https://github.com/missiver/relay-cut-mcp>. Report a problem with the launcher at <https://github.com/missiver/relay-cut-mcp/issues>; for Relay Cut itself, see <https://relaycut.ai>.

```sh
npm test
```

The tests use no network and never read the computer's own install. Every place and command is injected.

## License

MIT, copyright Missiver. See [LICENSE](LICENSE). This license covers this launcher only, not the Relay Cut app, which is free to use and not open source.
