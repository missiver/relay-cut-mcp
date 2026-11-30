---
name: relay-cut
description: "Edit video in the Relay Cut desktop app through its MCP tools: cut and trim, captions, titles, music and sound, color, export. Use when the person asks to edit, caption, score, mix, grade or export a video, names Relay Cut, or a relay_ tool is listed."
---

# Relay Cut

Relay Cut is a desktop video editor the person watches while you edit. Every change you make lands on their timeline, labeled with your name, and they can take over or undo at any time.

The app's own server sends its current rules when it connects. Where they differ from this page, follow the server: it is updated with the app, and this page is not.

1. Call `relay_status` before your first write. It returns your access level (full, medium or low), set only by the person. At medium and low some writes become proposals for the person to accept. Never work around a held write.
2. Call `relay_guide {}` next. It is one short screen: the rules and a table of jobs with the tool for each. For the job you picked, read its card with `relay_guide {topic: "<row id>", card: true}` (about 1 KB). Open a whole chapter only when the card is not enough: a chapter can pass 200 KB, more than your client may pass on.
3. Read `relay_state {summary: true}` for the session and revision, and `{clips: true}` when you need clip ids. Every write carries `session` and `expectedRevision`. The person may keep editing while you work: on a revision conflict, read the state again and keep their changes.
4. Use Relay Cut's own tools for captions, sound, color, motion and encoding. Never drive the window with screenshots or keystrokes.
5. Check before you say it is done. The export is the source of truth, and the window is a preview: look at `relay_review`, and measure sound with `relay_mix_check` (and `relay_verifyJoins` after cutting speech). Export with `relay_export`.
6. Most of Relay Cut is free and runs on this computer. Before any call that spends credits, get the price (`estimateOnly: true` or `dryRun: true`), tell the person and wait for their yes, at every access level. If a call answers that it is waiting for the person's yes, say where they confirm it and wait. Never raise a cap or try another route to the same spend.
7. Use paths in full (absolute).
8. Take irreversible actions (removing assets, discarding changes, overwriting a file) only when the person asked for that action.
9. When a reply refuses, read its `hint` and `pointers` first.

## When the tools are missing

If no `relay_` tool is listed at all, the server did not start. This plugin runs it with Node.js 18 or newer: ask the person to install Node.js, or to run `npx -y relay-cut-mcp --where` in a terminal and read you the answer.

If the only tool is `relay_cut_setup`, Relay Cut is not available on this computer. Call it and read its message to the person: it gives the reason and the free download link, <https://relaycut.ai>.

If a tool answers that Relay Cut is not running, ask the person to open the Relay Cut app, then try again.

If every tool is listed twice (once under `plugin:relay-cut`), the person also connected Relay Cut from the app's Connect your agent button. Use either set, and tell them one of the two can be removed.
