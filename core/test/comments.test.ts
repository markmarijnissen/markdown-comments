// The comment rules (comments.ts): parsing, the section stripped, and each edit as SPEC.md describes it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { anchors, applyEdit, commentDate, applyToThreads, findSelection, nextId, parseComments, withoutComments, type CommentEdit } from "../comments.ts";

const NOTE = `# Note

A comment can have a [selection](#c1), no selection [c2](#c2) and can be resolved [](#c3).

## Comments

### c1
selection

#### Mark
first, with a list:

1. one
2. two

#### [Anna](mailto:anna@example.com)
second

### c2

#### Mark
message

### ~~c3~~
text

#### Mark
done
`;

// the old one-line replies, still read
const OLD = `# Note

A [selection](#c1).

## Comments

### c1
selection
- Mark: first
- [Anna](mailto:anna@example.com): second
`;

const edit = (text: string, e: CommentEdit) => {
    const done = applyEdit(text, e);
    assert.ok(done.ok, "edit applied");
    return done as { text: string; id: string };
};

test("comments parse: threads, their selection, replies and resolved", () => {
    assert.deepEqual(parseComments(NOTE), [
        { id: "c1", resolved: false, selection: "selection", replies: [{ author: "Mark", text: "first, with a list:\n\n1. one\n2. two" }, { author: "[Anna](mailto:anna@example.com)", text: "second" }] },
        { id: "c2", resolved: false, selection: "", replies: [{ author: "Mark", text: "message" }] },
        { id: "c3", resolved: true, selection: "text", replies: [{ author: "Mark", text: "done" }] },
    ]);
    assert.deepEqual(parseComments("# x\n\nNo comments."), []);
    assert.equal(nextId(NOTE), "c4");
});

test("comments withoutComments: the section goes, a later ## section stays", () => {
    assert.equal(withoutComments(NOTE), NOTE.slice(0, NOTE.indexOf("## Comments")).trimEnd());
    assert.equal(withoutComments("a\n\n## Comments\n\n### c1\n- M: x\n\n## After\nb\n"), "a\n\n## After\nb\n");
    assert.equal(withoutComments("a\n"), "a\n");
    // an example in a code block is no section
    const fenced = "a\n\n```\n## Comments\n### c1\n- M: x\n```\n\nb\n\n## Comments\n\n### c2\n- M: y\n";
    assert.equal(withoutComments(fenced), "a\n\n```\n## Comments\n### c1\n- M: x\n```\n\nb");
    assert.deepEqual(parseComments(fenced).map(t => t.id), ["c2"]);
});

test("comments add: on the selection found in the lines, else a link at the block's end; the section made", () => {
    const text = "# T\n\nOne **two** three four.\n\nNext [[link]] here.\n";
    const a = edit(text, { op: "add", start: 2, end: 2, selection: "three  four", author: "Mark", message: "hi\nthere" });
    assert.equal(a.id, "c1");
    assert.equal(a.text, "# T\n\nOne **two** [three four](#c1).\n\nNext [[link]] here.\n\n## Comments\n\n### c1\nthree four\n\n#### Mark\nhi\nthere\n");
    // inside a wiki link: not wrapped, the link at the end of the block, the selection as the paragraph
    const b = edit(a.text, { op: "add", start: 4, end: 4, selection: "link", author: "Mark", message: "x" });
    assert.equal(b.id, "c2");
    assert.match(b.text, /Next \[\[link\]\] here\. \[c2\]\(#c2\)\n/);
    assert.match(b.text, /### c1\nthree four\n\n#### Mark\nhi\nthere\n\n### c2\nlink\n\n#### Mark\nx\n$/);
    // no selection
    const c = edit(text, { op: "add", start: 2, end: 2, author: "Mark", message: "x" });
    assert.match(c.text, /^# T\n\nOne \*\*two\*\* three four\. \[c1\]\(#c1\)\n/);
    // lines past the body stay in the body
    const d = edit(NOTE, { op: "add", start: 99, end: 99, author: "Mark", message: "x" });
    assert.match(d.text, /resolved \[\]\(#c3\)\. \[c4\]\(#c4\)\n\n## Comments/);
    assert.match(d.text, /### ~~c3~~\ntext\n\n#### Mark\ndone\n\n### c4\n\n#### Mark\nx\n$/);
});

test("comments findSelection: not across paragraphs, tables or code", () => {
    assert.equal(findSelection("a b\n\nc d", "b c"), null);
    assert.deepEqual(findSelection("| a | b |", "a"), [2, 3]);
    assert.deepEqual(findSelection("`code` code", "code"), [7, 11]);
});

test("comments reply and unreply", () => {
    const r = edit(NOTE, { op: "reply", id: "c2", author: "Mark", message: "again\n\n- a\n- b\n\n" });
    assert.match(r.text, /### c2\n\n#### Mark\nmessage\n\n#### Mark\nagain\n\n- a\n- b\n\n### ~~c3~~/);
    const u = edit(NOTE, { op: "unreply", id: "c1", index: 0 });
    assert.match(u.text, /### c1\nselection\n\n#### \[Anna\]\(mailto:anna@example.com\)\nsecond\n\n### c2/);
    const u2 = edit(NOTE, { op: "unreply", id: "c1", index: 1 });
    assert.match(u2.text, /\n2\. two\n\n### c2/);
    // the old form
    assert.match(edit(OLD, { op: "unreply", id: "c1", index: 0 }).text, /### c1\nselection\n- \[Anna\]/);
    assert.match(edit(OLD, { op: "reply", id: "c1", author: "Mark", message: "x" }).text, /: second\n\n#### Mark\nx\n$/);
    assert.equal(applyEdit(NOTE, { op: "unreply", id: "c1", index: 5 }).ok, false);
    assert.equal(applyEdit(NOTE, { op: "reply", id: "c9", author: "M", message: "x" }).ok, false);
});

test("comments replies: markdown up to the next reply or thread, headings in code kept, a heading in a message made #####", () => {
    assert.deepEqual(parseComments(OLD)[0].replies, [{ author: "Mark", text: "first" }, { author: "[Anna](mailto:anna@example.com)", text: "second" }]);
    const code = "# N\n\n[x](#c1)\n\n## Comments\n\n### c1\n\n#### Mark\n```\n### c9\n## Not a section\n#### Not a reply\n```\nafter\n\n### c2\n\n#### Mark\ny\n";
    const threads = parseComments(code);
    assert.deepEqual(threads.map(t => t.id), ["c1", "c2"]);
    assert.equal(threads[0].replies[0].text, "```\n### c9\n## Not a section\n#### Not a reply\n```\nafter");
    assert.match(edit(code, { op: "reply", id: "c1", author: "M", message: "z" }).text, /after\n\n#### M\nz\n\n### c2/);
    const h = edit(NOTE, { op: "reply", id: "c2", author: "Mark", message: "## big\n\n```\n# code\n```" });
    assert.match(h.text, /#### Mark\n##### big\n\n```\n# code\n```\n/);
    assert.equal(parseComments(h.text)[1].replies.length, 2);
});

test("comments resolve and unresolve: the link made invisible and back", () => {
    const r1 = edit(NOTE, { op: "resolve", id: "c1" });
    assert.match(r1.text, /have a selection\[\]\(#c1\), no/);
    assert.match(r1.text, /### ~~c1~~\nselection/);
    const r2 = edit(NOTE, { op: "resolve", id: "c2" });
    assert.match(r2.text, /no selection \[\]\(#c2\) and/);
    assert.equal(edit(r1.text, { op: "unresolve", id: "c1" }).text, NOTE);
    assert.equal(edit(r2.text, { op: "unresolve", id: "c2" }).text, NOTE);
    // c3: "text" is not right before its link: the id
    const u3 = edit(NOTE, { op: "unresolve", id: "c3" });
    assert.match(u3.text, /be resolved \[c3\]\(#c3\)\./);
    assert.match(u3.text, /### c3\ntext/);
});

test("comments delete: the link unwrapped, the thread gone, an empty section too", () => {
    const d1 = edit(NOTE, { op: "delete", id: "c1" });
    assert.match(d1.text, /have a selection, no/);
    assert.doesNotMatch(d1.text, /### c1/);
    assert.match(d1.text, /## Comments\n\n### c2/);
    const d2 = edit(edit(d1.text, { op: "delete", id: "c2" }).text, { op: "delete", id: "c3" });
    assert.equal(d2.text, "# Note\n\nA comment can have a selection, no selection  and can be resolved .\n");
});

test("comments applyToThreads: the browser's view of an edit", () => {
    const threads = parseComments(NOTE);
    assert.equal(applyToThreads(threads, { op: "delete", id: "c1" }).length, 2);
    assert.equal(applyToThreads(threads, { op: "resolve", id: "c1" })[0].resolved, true);
    assert.deepEqual(applyToThreads(threads, { op: "add", start: 0, end: 0, selection: "x", author: "Mark", message: "m" }, "new").at(-1),
        { id: "new", resolved: false, selection: "x", replies: [{ author: "Mark", text: "m" }] });
    assert.equal(applyToThreads(threads, { op: "reply", id: "c2", author: "Mark", message: "a\nb\n" })[1].replies[1].text, "a\nb");
});

test("anchors: the links outside code, with their offsets", () => {
    const text = "A [word](#c1) and `[x](#c2)` and [c3](#c3).\n\n## Comments\n\n### c1\n- Mark: hi\n";
    const found = anchors(text);
    assert.deepEqual(found.map(a => a.id), ["c1", "c3"]);
    assert.equal(text.slice(found[0].start, found[0].end), "[word](#c1)");
});

test("dates: read after the author in both reply forms, written by add and reply", () => {
    const text = "Some [text](#c1).\n\n## Comments\n\n### c1\n- Mark (2026-12-07 14:05): bullet\n- [Anna](mailto:anna@example.com) (2026-12-07): linked\n\n#### Bob (2026-12-08 09:30)\nheading\n\n#### Eve\nno date\n";
    const [t] = parseComments(text);
    assert.deepEqual(t.replies.map(r => [r.author, r.date, r.text]), [
        ["Mark", "2026-12-07 14:05", "bullet"],
        ["[Anna](mailto:anna@example.com)", "2026-12-07", "linked"],
        ["Bob", "2026-12-08 09:30", "heading"],
        ["Eve", undefined, "no date"],
    ]);
    const replied = applyEdit(text, { op: "reply", id: "c1", author: "Mark", message: "later", date: "2026-12-09 10:00" });
    assert.ok(replied.ok && replied.text.includes("#### Mark (2026-12-09 10:00)\nlater"));
    const added = applyEdit("A line.\n", { op: "add", start: 0, end: 0, author: "Mark", message: "new", date: "2026-12-09" });
    assert.ok(added.ok && added.text.includes("#### Mark (2026-12-09)\nnew"));
    assert.equal(applyToThreads([], { op: "add", start: 0, end: 0, author: "Mark", message: "x", date: "2026-12-09" })[0].replies[0].date, "2026-12-09");
});

test("commentDate: YYYY-MM-DD HH:mm in a time zone", () => {
    assert.equal(commentDate(new Date("2026-12-07T13:05:00Z"), "Europe/Amsterdam"), "2026-12-07 14:05");
    assert.equal(commentDate(new Date("2026-12-07T23:30:00Z"), "Europe/Amsterdam"), "2026-12-08 00:30");
});
