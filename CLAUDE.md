# markdown-comments

`SPEC.md` is the format alone (rules, what a writer does), for any implementer; the implementations, the core API, install and the to-do list are in `README.md`. Read both before a change and keep them true (git is the changelog). Meant to be open-sourced: nothing private in this repo.

Mark's project note is the vault note `wiki/markdown-comments spec.md` (install paths, what is left); the format there, `zettelkasten/markdown comments.md`, must stay the same as `SPEC.md`.

- Node is `~/.nvm/versions/node/v26.10.0/bin` (not on PATH). npm workspaces: `obsidian`, `vscode`; `core/` is plain TypeScript both bundle with esbuild.
- Checks: `npm test` (core, node:test), `npm run typecheck`, `npm run build`, and `npm run test:vscode -w vscode`: a real VS Code, downloaded into `vscode/.vscode-test/`, runs headless with `--ozone-platform=headless` (no xvfb on mark-server); the `keymapping` and AgentHost errors in its output are VS Code's own noise, look for `vscode suite: ok`.
- The Claude skill (`skill/markdown-comments/`, the plugin in `.claude-plugin/`) carries a copy of `SPEC.md` and the command line bundled from `core/cli.ts` (`scripts/comments.mjs`, committed: the plugin is installed without a build). `npm run build:skill` makes both; `npm test` fails while they differ from their sources. Try a skill change for real: `claude -p "Handle the comments in note.md." --plugin-dir <repo> --model sonnet` on a sample note (Node on PATH, else Claude edits by hand from SPEC.md).
- The Claude Code pane is a mod: `hooks/register.tsx` (+ `hooks/hooks.json`, state contract `types/index.d.ts`, option `author` in `.claude-plugin/plugin.json`). Checks: `claude plugin validate .` (the strict-TS warnings on `core/comments.ts` and the LICENSE/icon directory checks are known) and `npm run test:pane` (`hooks/register.test.tsx`). `claude plugin test` runs every `*.test.ts(x)` in the repo, so the core's node:test files are named `*.spec.ts`. A module that calls `$` takes it as a parameter of a top-level function, and the contract imports nothing (it copies the thread types).
- Every change to a file goes through `applyEdit` in `core/comments.ts`; the plugins only show threads and call it.
- The zk repo (`modules/comments/lib/comments.ts`) has a copy of `core/comments.ts`: change both, or make zk use this one.
