# Markdown Comments

Threaded comments that live inside a Markdown file, in plain Markdown: a link in the text marks what a thread is about, and the threads are a section at the end of the file. Any Markdown viewer shows them as ordinary links and headings, so nothing is lost without a plugin; with one (Obsidian, VS Code, a website) they become a comment UI.

## Format

```markdown
A comment can have a [selection](#c1), no selection [c2](#c2) and can be resolved [](#c3).

## Comments

### c1
selection

#### Mark (2026-12-07 14:05)
A remark. It can have **markdown**:

- a list
- and more paragraphs

#### [Anna](mailto:anna@example.com) (2026-12-07)
An answer.

### c2
- Mark (2026-12-07 14:10): a one-line remark without a selection

### ~~c3~~
text
- Mark: a resolved remark
```

1. **Section:** all threads are under one `## Comments` heading at the end of the file. It ends at the next `## ` heading or the end of the file. A `## Comments` inside a code block is not one.
2. **Thread ids:** every thread has an id `c1`, `c2`, … and is a level-3 heading in the section: `### c1`. A new thread takes one above the highest id in the file, in a link or a heading. A thread runs to the next `###` or `##` heading.
3. **Link:** the text links its thread. `[selection](#c1)` wraps the text it is about; `[c1](#c1)` marks a place without a selection. Links inside code are not links.
4. **Selection:** the first paragraph under the heading, before the replies, repeats the selected text. Optional.
5. **Replies as headings:** `#### <author>`, then the message as Markdown (lists, paragraphs, code) up to the next `####`, `###` or `##` heading. A heading inside a message is written as `#####`, so it can't end the reply. Replies are oldest first; the first is the comment itself. Implementations write this form.
6. **Replies as bullets:** a one-line reply may also be a bullet, `- <author>: <message>`. Implementations read it.
7. **Author:** a name, or a link: `[Name](mailto:name@example.com)`.
8. **Date:** optional, in parentheses after the author, before the `:` or the end of the heading: `#### Mark (2026-12-07 14:05)`, `- Mark (2026-12-07): …`. `YYYY-MM-DD` or `YYYY-MM-DD HH:mm`, the writer's local time.
9. **Resolve:** the link becomes invisible after its text, `selection[](#c1)` (or `[](#c1)` without a selection), and the heading is struck through: `### ~~c1~~`.
10. **Reopen:** the reverse: `selection[](#c1)` becomes `[selection](#c1)`, `[](#c1)` becomes `[c1](#c1)`, and the strikethrough goes.
11. **Delete:** the link goes (its text stays) and so does the whole thread block. An empty section is removed.

## Edits

Every implementation changes a file only through these edits, which `core/comments.ts` implements as pure functions (`applyEdit(text, edit)` → the new text). The rules read no clock: the caller passes `date` (`commentDate(new Date())`).

| Edit | Does |
|---|---|
| `add {start, end, selection?, author, message, date?}` | a new thread on lines `start`–`end` (0-based): wraps `selection` when it is found there (whitespace may differ; not across a blank line, a link or code), else puts ` [cN](#cN)` at the end of that block; appends the thread, creating the section when missing |
| `reply {id, author, message, date?}` | adds a reply as a `####` heading (rule 5) |
| `unreply {id, index}` | removes a reply (not the first) |
| `resolve {id}` / `unresolve {id}` | rules 9 and 10 |
| `delete {id}` | rule 11 |

An edit of a thread that doesn't exist changes nothing and answers `not_found`.

## Implementations

| Folder | What | Status |
|---|---|---|
| `core/` | the format's rules: `parseComments`, `anchors`, `withoutComments`, `applyEdit`, `applyToThreads`, `splitAuthor`, `commentDate`; no dependencies | tested (`npm test`) |
| `vscode/` | VS Code extension: threads in VS Code's comment UI on their links, "+" on a line or selection or "Add Comment" in the editor's right-click menu, reply, resolve, reopen, delete, delete a reply; each action an undoable edit of the document. the date as the comment's time. Setting `markdownComments.author` (default: the user name) | tested in a headless VS Code (`npm run test:vscode -w vscode`) |
| `obsidian/` | Obsidian plugin: a side panel with the threads (messages rendered as Markdown, with their dates), add, reply, remove a reply, resolve, delete; uses `core/` | builds, not tested |

The Zettelkasten wiki (`zk` repo, module `comments`) has its own copy of `core/comments.ts`; it writes the date in Europe/Amsterdam time.

## Known issues and to do

- A selection across two paragraphs is not wrapped; its link goes at the end of the block.
- No license yet; to choose before publishing. The VS Code extension is not on the Marketplace (install the `.vsix`).
