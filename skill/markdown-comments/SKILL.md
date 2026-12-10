---
name: markdown-comments
description: Read, answer, add, resolve and delete Markdown Comments, the threaded comments kept inside a Markdown file (links like [text](#c1) in the text, threads under a "## Comments" heading at the end, "### c1" per thread). Use when a Markdown file has such a section or links, or when the user asks to comment on a Markdown file, to answer, handle or resolve its comments, or to leave remarks in a note instead of in the chat.
---

# Markdown Comments

The format is in [SPEC.md](SPEC.md) (in this folder): read it before the first change. In short: `[selected text](#c1)` in the text links thread `c1`; the threads are `### c1` headings under `## Comments` at the end of the file; each reply is a `#### Author (YYYY-MM-DD HH:mm)` heading followed by its Markdown; a resolved thread is `### ~~c1~~`.

## Changing comments: the script

Change the comments only with `scripts/comments.mjs` (Node 18 or later; no install), so links, ids and the section stay valid. It edits the file in place and prints what it did:

```sh
node scripts/comments.mjs list note.md            # the open threads: id, line, selection, replies (--all: resolved too; --json)
node scripts/comments.mjs add note.md --on "the exact text" --message "Remark"   # a thread on that text
node scripts/comments.mjs add note.md --line 12 --message "Remark"               # a thread at the end of line 12's block
node scripts/comments.mjs reply note.md c1 --message "Answer"
node scripts/comments.mjs resolve note.md c1      # also: unresolve, delete; unreply note.md c1 <index>
```

Run it from this skill's folder or give its full path. The author is `Claude` unless `--author` says otherwise; the date and time are added (`--no-date` leaves them out). A message with several lines or quotes goes in on stdin: `--message -` with a heredoc. `--on` takes text from one paragraph or list item, without Markdown syntax; when it isn't found, use `--line`.

Without Node, edit by hand, following SPEC.md exactly: the next id is one above the highest in the file; a new thread goes at the end of the section; never renumber or reorder threads.

## Working with a file's comments

- **Answering the comments** ("handle the comments", "go through the remarks"): `list` them, read the text around each thread's line, then per thread do what it asks (change the text, answer the question) and `reply` with what you did or your answer, briefly. A change you made is said in the reply ("Done: shortened the paragraph").
- **Resolve** a thread only when the user asked you to, or when its request is fully done and the user asked you to handle the comments; leave a question for the user open. Never `delete` a thread unless asked: deleting removes the discussion.
- **Commenting on a file** (a review, remarks for the author): one thread per point, on the text it is about (`--on`), the message short and concrete. **Never on the title** (the `#` heading) **or the top links** (the lines of only links right under it, which tools such as zk read as one block for a note's status): a remark about the whole file goes on its first sentence (`--on` with that sentence). Never put a comment link on a line of its own there, and never leave a blank line inside the top links. A `##` heading or deeper may carry a thread about its section.
- Text that is a thread's link stays a link: when you rewrite that text, keep `[…](#cN)` around the new text (or put `[cN](#cN)` where it was).
- The `## Comments` section is not the document: don't summarize, translate or rewrite it along with the text, and don't add its threads to the document's content.
