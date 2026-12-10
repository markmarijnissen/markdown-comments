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
3. **Link:** the text links its thread. `[selection](#c1)` wraps the text it is about; `[c1](#c1)` marks a place without a selection. Never in the title (`#`): a thread about the whole note links its first sentence. A `##` heading or deeper may hold a link, for a thread about its section. Links inside code are not links.
4. **Selection:** the first paragraph under the heading, before the replies, repeats the selected text. Optional.
5. **Replies as headings:** `#### <author>`, then the message as Markdown (lists, paragraphs, code) up to the next `####`, `###` or `##` heading. A heading inside a message is written as `#####`, so it can't end the reply. Replies are oldest first; the first is the comment itself. Implementations write this form.
6. **Replies as bullets:** a one-line reply may also be a bullet, `- <author>: <message>`. Implementations read it.
7. **Author:** a name, or a link: `[Name](mailto:name@example.com)`.
8. **Date:** optional, in parentheses after the author, before the `:` or the end of the heading: `#### Mark (2026-12-07 14:05)`, `- Mark (2026-12-07): …`. `YYYY-MM-DD` or `YYYY-MM-DD HH:mm`, the writer's local time.
9. **Resolve:** the link becomes invisible after its text, `selection[](#c1)` (or `[](#c1)` without a selection), and the heading is struck through: `### ~~c1~~`.
10. **Reopen:** the reverse: `selection[](#c1)` becomes `[selection](#c1)`, `[](#c1)` becomes `[c1](#c1)`, and the strikethrough goes.
11. **Delete:** the link goes (its text stays) and so does the whole thread block. An empty section is removed.

## Writing

What a writer does to a file; everything else in it stays as it is.

- **New thread:** it takes the next id (rule 2). When the text it is about is found in one block (a paragraph, a list item; whitespace may differ, not across a blank line, a link or code), that text is wrapped: `[text](#cN)`; else ` [cN](#cN)` goes at the end of the block. The thread goes at the end of the section, with the selection (rule 4) and the first reply; a missing section is created at the end of the file.
- **Reply:** a `####` reply (rule 5) at the end of its thread, with the date (rule 8).
- **Remove a reply:** its block goes. The first reply goes only with its thread (rule 11).
- **Resolve, reopen, delete:** rules 9, 10 and 11.
- A change to a thread that doesn't exist changes nothing.
