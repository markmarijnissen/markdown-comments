# markdown-comments

The format, the edits, the implementations and the to-do list are in `SPEC.md`: read it before a change and keep it true (it is the spec; git is the changelog). Meant to be open-sourced: nothing private in this repo.

Mark's project note is the vault note `wiki/markdown-comments spec.md` (install paths, what is left); the format there, `zettelkasten/markdown comments.md`, must stay the same as `SPEC.md`.

- Node is `~/.nvm/versions/node/v26.10.0/bin` (not on PATH). npm workspaces: `obsidian`, `vscode`; `core/` is plain TypeScript both bundle with esbuild.
- Checks: `npm test` (core, node:test), `npm run typecheck`, `npm run build`, and `npm run test:vscode -w vscode`: a real VS Code, downloaded into `vscode/.vscode-test/`, runs headless with `--ozone-platform=headless` (no xvfb on mark-server); the `keymapping` and AgentHost errors in its output are VS Code's own noise, look for `vscode suite: ok`.
- Every change to a file goes through `applyEdit` in `core/comments.ts`; the plugins only show threads and call it.
- The zk repo (`modules/comments/lib/comments.ts`) has a copy of `core/comments.ts`: change both, or make zk use this one.
