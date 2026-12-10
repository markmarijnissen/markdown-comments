# Markdown Comments

Threaded comments inside Markdown files, in plain Markdown: `[selection](#c1)` in the text, the threads under `## Comments` at the end. Any Markdown viewer shows them as ordinary links and headings; with a plugin they become a comment UI. The format is in [SPEC.md](SPEC.md).

## Implementations

| Folder | What | Status |
|---|---|---|
| `core/` | the format's rules (`comments.ts`, no dependencies) and a command line for them (`cli.ts`) | tested (`npm test`) |
| `skill/markdown-comments/` | Claude skill: Claude reads, answers, adds and resolves comments through the command line, bundled in `scripts/comments.mjs` (Node 18+), with a copy of `SPEC.md` | the script is tested |
| `hooks/`, `types/` | Claude Code pane beside the chat: the threads of the Markdown file Claude last read or changed (or `/comments <file.md>`), each with a reply field, *Resolve*/*Reopen* and *Ask Claude*, which hands the thread to the session as a prompt; *Ask Claude about all*, *Show resolved*. It reads the file again after each tool call and every 2 s. Option `author` (default "Me") | tested (`claude plugin test .`) on the terminal, desktop, VS Code and mobile surfaces; not yet tried in a live session |
| `vscode/` | VS Code extension: the threads in VS Code's comment UI on their links; "+" on a line or selection, or *Add Comment* in the editor's right-click menu; reply, resolve, reopen, delete, delete a reply; each action an undoable edit. Setting `markdownComments.author` (default: the user name) | tested in a headless VS Code |
| `obsidian/` | Obsidian plugin: a side panel with the threads (rendered Markdown, dates); add, reply, remove a reply, resolve, delete | builds, not tested |

The Zettelkasten wiki (`zk`, module `comments`) has its own copy of `core/comments.ts`.

## Install

- **Claude Code:** `/plugin marketplace add <this repo>`, then `/plugin install markdown-comments@markdown-comments`: the skill and the pane (`/comments <file.md>`). Or copy `skill/markdown-comments/` into `~/.claude/skills/`. On claude.ai: upload that folder, zipped, as a skill.
- **VS Code:** `npm run package -w vscode` → `vscode/markdown-comments-<version>.vsix`; *Extensions: Install from VSIX…*
- **Obsidian:** `npm run build -w obsidian`; copy `obsidian/main.js`, `manifest.json` and `styles.css` to `<vault>/.obsidian/plugins/markdown-comments/`.

## The core API

`applyEdit(text, edit)` → `{ ok, text, id }` or `{ ok: false, reason: "not_found" }`, a pure function; every implementation changes a file only through it. The rules read no clock: the caller passes `date` (`commentDate(new Date())`, `YYYY-MM-DD HH:mm` local time).

| Edit | Does (SPEC.md, *Writing*) |
|---|---|
| `add {start, end, selection?, author, message, date?}` | a new thread on lines `start`–`end` (0-based), on `selection` when it is found there |
| `reply {id, author, message, date?}` | a reply |
| `unreply {id, index}` | removes a reply (not the first) |
| `resolve {id}` / `unresolve {id}` / `delete {id}` | rules 9, 10, 11 |

Also: `parseComments` (the threads), `anchors` (the links in the text and their offsets), `withoutComments` (the text without the section), `applyToThreads` (an edit on parsed threads, for an optimistic UI), `splitAuthor`, `commentDate`.

The command line: `node skill/markdown-comments/scripts/comments.mjs help`.

## Development

`npm install`, then `npm test`, `npm run typecheck`, `npm run test:pane` (the Claude Code pane, `claude plugin test .`), `npm run build` (the skill's script and spec copy, Obsidian, VS Code) and `npm run test:vscode -w vscode`.

## Known issues and to do

- A selection across two paragraphs is not wrapped; its link goes at the end of the block.
- No license yet; to choose before publishing. The VS Code extension is not on the Marketplace.
