# Markdown Comments

Threaded comments inside Markdown files, in plain Markdown: `[selection](#c1)` in the text, the threads under `## Comments` at the end. The format and the edits are in [SPEC.md](SPEC.md).

- `core/`: the rules, no dependencies (`npm test`)
- `vscode/`: VS Code extension (`npm run package -w vscode` → `vscode/markdown-comments-<version>.vsix`; install with *Extensions: Install from VSIX…*)
- `obsidian/`: Obsidian plugin (`npm run build -w obsidian` → `obsidian/main.js`; copy `main.js`, `manifest.json` and `styles.css` to `<vault>/.obsidian/plugins/markdown-comments/`)
