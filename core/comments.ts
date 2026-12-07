// Markdown comments (SPEC.md): threads under a `## Comments` heading at the bottom, each `### c1` with the selected
// text as a paragraph and the replies as `#### author` headings, each with its message as markdown up to the next
// `####`, `###` or `##` heading (the short one-line `- author: message` is read too); the text links a thread with
// `[selection](#c1)`, `[c1](#c1)` without a selection, and `[](#c1)` once it is resolved (its heading struck through:
// `### ~~c1~~`). Pure and without dependencies: an editor applies applyEdit to the document's text,
// a viewer can use applyToThreads for an optimistic update.

export interface Reply {
    /** a name or a link, [name](mailto:…) */
    author: string;
    /** when it was written: YYYY-MM-DD or YYYY-MM-DD HH:mm, in parentheses after the author (absent in older replies) */
    date?: string;
    /** the message, markdown */
    text: string;
    /** the message as html, when a viewer renders it (the zk wiki's data); not set by this file */
    html?: string;
}
export interface Thread {
    id: string;
    resolved: boolean;
    /** the selected text: the thread's paragraph, else its link's text in the note ("" without a selection) */
    selection: string;
    replies: Reply[];
}

/** One change to a note's comments. add: a new thread on lines start…end (0-based, as data-start/data-end), on
 *  `selection` there when it is found in them; its id is the next free one (nextId). `date` (commentDate) goes after
 *  the author; the rules read no clock, so the caller passes it. */
export type CommentEdit =
    | { op: "add"; start: number; end: number; selection?: string; author: string; message: string; date?: string }
    | { op: "reply"; id: string; author: string; message: string; date?: string }
    | { op: "unreply"; id: string; index: number }
    | { op: "resolve"; id: string }
    | { op: "unresolve"; id: string }
    | { op: "delete"; id: string };

/** → the new text and the thread's id; not_found: no such thread (or reply), nothing changed */
export type EditResult = { ok: true; text: string; id: string } | { ok: false; reason: "not_found"; error: string };

const HEADING_re = /^##[ \t]+Comments[ \t]*$/i;
const THREAD_re = /^###[ \t]+(~~)?(c\d+)(~~)?[ \t]*$/i;
const REPLY_re = /^####[ \t]+(.+?)[ \t]*$/;
// a bullet reply: the author (a link, or a name without : or parentheses) and its date before the first `:`
const OLD_REPLY_re = /^-[ \t]+((?:\[[^\]]+\]\([^)]+\)|[^:(\[]+?)(?:[ \t]*\(\d{4}-\d{2}-\d{2}(?:[ T]\d{2}:\d{2})?\))?)[ \t]*:[ \t]*(.*)$/;
const DATE_re = /^(.*?)[ \t]*\((\d{4}-\d{2}-\d{2}(?:[ T]\d{2}:\d{2})?)\)$/;
const ENDS_THREAD_re = /^#{2,3}[ \t]/;
const ID_re = /^c\d+$/;

const escapeRegex = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const linkRe = (id: string) => new RegExp(`\\[([^\\]]*)\\]\\(#${escapeRegex(id)}\\)`, "gi");
const oneLine = (text: string) => text.replace(/\s+/g, " ").trim();

// line by line: whether a line is a code fence or inside a code block (a heading there is none)
const codeLines = () => {
    let fence = "";
    return (line: string) => {
        const marker = /^[ \t]*(`{3,}|~{3,})/.exec(line)?.[1];
        if (marker && (!fence || marker[0] === fence[0] && marker.length >= fence.length)) { fence = fence ? "" : marker; return true; }
        return !!fence;
    };
};

// the threads in the section's lines: each from its `### cN` heading up to the next ### or ## heading outside code
// (blank lines at its end not included)
const threadBlocks = (lines: string[]) => {
    const inCode = codeLines();
    const blocks: { id: string; resolved: boolean; at: number; end: number }[] = [];
    lines.forEach((line, i) => {
        if (inCode(line) || !ENDS_THREAD_re.test(line)) return;
        const open = blocks.at(-1);
        if (open && open.end === lines.length) open.end = i;
        const heading = THREAD_re.exec(line);
        if (heading) blocks.push({ id: heading[2].toLowerCase(), resolved: !!(heading[1] && heading[3]), at: i, end: lines.length });
    });
    for (const block of blocks) while (block.end > block.at + 1 && !lines[block.end - 1].trim()) block.end--;
    return blocks;
};

// a thread's lines (its heading first): the selection (the paragraph before the first reply) and the replies, each
// with its lines in the block [start, end)
const threadParts = (block: string[]) => {
    const inCode = codeLines();
    const selection: string[] = [];
    const replies: { author: string; lines: string[]; start: number; end: number }[] = [];
    let open: (typeof replies)[number] | null = null;
    block.forEach((line, i) => {
        if (!i) return;
        const code = inCode(line);
        const heading = !code && REPLY_re.exec(line);
        if (heading) replies.push(open = { author: heading[1], lines: [], start: i, end: i + 1 });
        else if (open) { open.lines.push(line); if (line.trim()) open.end = i + 1; }
        else if (!code && OLD_REPLY_re.test(line)) {
            const [, author, text] = OLD_REPLY_re.exec(line)!;
            replies.push({ author, lines: [text], start: i, end: i + 1 });
        } else if (!replies.length && line.trim()) selection.push(line.trim());
    });
    return {
        selection: oneLine(selection.join(" ")),
        replies: replies.map(({ author, lines, start, end }) => ({ author: author.trim(), text: lines.join("\n").replace(/^\s*\n/, "").trimEnd(), start, end })),
    };
};

// a message as a reply's lines: its line ends kept, blank lines at its ends gone, and a heading in it made a #####
// (outside code), so it can't end the reply
const messageLines = (message: string) => {
    const inCode = codeLines();
    return message.replace(/\r\n?/g, "\n").replace(/^\s*\n/, "").trimEnd().split("\n")
        .map(line => (!inCode(line) && /^#{1,4}[ \t]/.test(line) ? line.replace(/^#{1,4}/, "#####") : line));
};
const replyBlock = (author: string, message: string, date?: string) => ["", `#### ${author}${date ? ` (${date})` : ""}`, ...messageLines(message)];

/** A reply's author line split into the author and its date: `Mark (2026-12-07 14:05)` → {author: "Mark", date} */
export const splitAuthor = (line: string): { author: string; date?: string } => {
    const match = DATE_re.exec(line.trim());
    return match ? { author: match[1], date: match[2].replace("T", " ") } : { author: line.trim() };
};

/** A moment as a comment's date, YYYY-MM-DD HH:mm, in `timeZone` (default: the computer's) */
export const commentDate = (when: Date, timeZone?: string) => {
    const part = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
        .formatToParts(when).map(p => [p.type, p.value]));
    return `${part.year}-${part.month}-${part.day} ${part.hour}:${part.minute}`;
};
const messageText = (message: string) => messageLines(message).join("\n");

/** The text split at the `## Comments` heading: body (before it), section (the heading up to the next `## ` heading or
 *  the end, "" without one) and rest (after the section) */
export const splitComments = (text: string) => {
    // the headings outside code blocks (an example of the format in a ``` block is no section): [offset, line]
    const headings: [number, string][] = [];
    const inCode = codeLines();
    let offset = 0;
    for (const line of text.split("\n")) {
        if (!inCode(line) && /^##[ \t]/.test(line)) headings.push([offset, line]);
        offset += line.length + 1;
    }
    const at = headings.findIndex(([, line]) => HEADING_re.test(line));
    if (at < 0) return { body: text, section: "", rest: "" };
    const start = headings[at][0];
    const end = headings[at + 1]?.[0] ?? text.length;
    return { body: text.slice(0, start), section: text.slice(start, end), rest: text.slice(end) };
};

/** The text without its comments section (what a page shows) */
export const withoutComments = (text: string) => {
    const { body, section, rest } = splitComments(text);
    if (!section) return text;
    return rest ? body + rest : body.replace(/\s+$/, "");
};

/** The threads of a note's text, in their order */
export const parseComments = (text: string): Thread[] => {
    const { body, section } = splitComments(text);
    if (!section) return [];
    const anchors = new Map<string, string>();
    // the links outside code (an example of the format in backticks is no link)
    const code = /```[\s\S]*?```|~~~[\s\S]*?~~~|`[^`\n]*`/g;
    for (const match of body.replace(code, "").matchAll(/\[([^\]]*)\]\(#(c\d+)\)/gi)) {
        const id = match[2].toLowerCase(), label = oneLine(match[1]);
        if (label && label.toLowerCase() !== id) anchors.set(id, label);
    }
    const lines = section.split("\n");
    return threadBlocks(lines).map(({ id, resolved, at, end }) => {
        const { selection, replies } = threadParts(lines.slice(at, end));
        return { id, resolved, selection: selection || anchors.get(id) || "", replies: replies.map(({ author, text }) => ({ ...splitAuthor(author), text })) };
    });
};

/** The threads' links in the text before the section, outside code: offsets in `text`, in their order (an editor
 *  puts a thread there). A thread without a link has none. */
export const anchors = (text: string): { id: string; start: number; end: number; label: string }[] => {
    const { body } = splitComments(text);
    // code blanked out at the same length, so the offsets stay those of the text
    const plain = body.replace(/```[\s\S]*?```|~~~[\s\S]*?~~~|`[^`\n]*`/g, m => m.replace(/[^\n]/g, " "));
    return [...plain.matchAll(/\[([^\]]*)\]\(#(c\d+)\)/gi)].map(m => ({ id: m[2].toLowerCase(), start: m.index!, end: m.index! + m[0].length, label: m[1] }));
};

/** The next free thread id: one above the highest c<n> in a link or a thread heading */
export const nextId = (text: string) => {
    let max = 0;
    for (const match of text.matchAll(/#c(\d+)\b|^###[ \t]+(?:~~)?c(\d+)/gim)) max = Math.max(max, Number(match[1] || match[2]));
    return `c${max + 1}`;
};

// the lines of a thread's block in the section's lines (threadBlocks), or null
const threadLines = (lines: string[], id: string) => threadBlocks(lines).find(block => block.id === id) ?? null;

// where text may not be wrapped in a link: links, wiki links, inline code, tables, html
const UNWRAPPABLE_re = /!?\[\[[^\]]*\]\]|!?\[[^\]]*\]\([^)]*\)|`[^`]*`|<[^>]+>/g;

/** Where `selection` is in `block` as plain text (whitespace may differ), outside links and code, within one paragraph;
 *  → [from, to) or null */
export const findSelection = (block: string, selection: string): [number, number] | null => {
    const words = oneLine(selection).split(" ").filter(Boolean);
    if (!words.length) return null;
    const blocked = [...block.matchAll(UNWRAPPABLE_re)].map(m => [m.index!, m.index! + m[0].length]);
    const re = new RegExp(words.map(escapeRegex).join("\\s+"), "g");
    for (const match of block.matchAll(re)) {
        const from = match.index!, to = from + match[0].length;
        if (/\n[ \t]*\n|[|[\]]/.test(match[0])) continue;
        if (blocked.some(([a, b]) => from < b && to > a)) continue;
        return [from, to];
    }
    return null;
};

// the thread block for a new thread
const threadBlock = (id: string, selection: string, author: string, message: string, date?: string) =>
    [`### ${id}`, ...(selection ? [selection] : []), ...replyBlock(author, message, date)].join("\n");

// a new thread's block at the end of the comments section, which is made at the end of the text when there is none
const appendThread = (text: string, block: string) => {
    const { body, section, rest } = splitComments(text);
    if (!section) return `${text.replace(/\s+$/, "")}\n\n## Comments\n\n${block}\n`;
    return `${body}${section.replace(/\s+$/, "")}\n\n${block}\n${rest ? `\n${rest}` : ""}`;
};

const add = (text: string, { start, end, selection = "", author, message, date }: Extract<CommentEdit, { op: "add" }>): EditResult => {
    const id = nextId(text);
    const { body } = splitComments(text);
    const lines = text.split("\n");
    // the lines given, kept in the body (a comment on the comments goes at the end of the body)
    const last = Math.max(0, body.replace(/\s+$/, "").split("\n").length - 1);
    const to = Math.min(Math.max(end, 0), last);
    const from = Math.min(Math.max(start, 0), to);
    const offset = lines.slice(0, from).join("\n").length + (from ? 1 : 0);
    const block = lines.slice(from, to + 1).join("\n");
    const quote = oneLine(selection);
    const found = quote ? findSelection(block, quote) : null;
    let updated: string;
    if (found) {
        const [a, b] = found.map(n => offset + n);
        updated = `${text.slice(0, a)}[${text.slice(a, b)}](#${id})${text.slice(b)}`;
    } else {
        // no selection, or not found as plain text: a link with the id at the end of the block
        const at = offset + block.length;
        updated = `${text.slice(0, at).replace(/[ \t]+$/, "")} [${id}](#${id})${text.slice(at)}`;
    }
    return { ok: true, id, text: appendThread(updated, threadBlock(id, quote, author, message, date)) };
};

// the text with the thread's block changed (lines → lines), or not_found
const inThread = (text: string, id: string, change: (block: string[]) => string[] | null): EditResult => {
    const { body, section, rest } = splitComments(text);
    const lines = section.split("\n");
    const found = section ? threadLines(lines, id) : null;
    const changed = found && change(lines.slice(found.at, found.end));
    if (!found || !changed) return { ok: false, reason: "not_found", error: `No comment ${id}` };
    lines.splice(found.at, found.end - found.at, ...changed);
    return { ok: true, id, text: body + lines.join("\n") + rest };
};

const notFound = (id: string): EditResult => ({ ok: false, reason: "not_found", error: `No comment ${id}` });

/** The text with one change to its comments (CommentEdit), or not_found */
export const applyEdit = (text: string, edit: CommentEdit): EditResult => {
    if (edit.op === "add") return add(text, edit);
    const id = edit.id.toLowerCase();
    if (!ID_re.test(id)) return notFound(edit.id);
    switch (edit.op) {
        case "reply":
            return inThread(text, id, block => [...block, ...replyBlock(edit.author, edit.message, edit.date)]);
        case "unreply":
            return inThread(text, id, block => {
                const reply = threadParts(block).replies[edit.index];
                if (!reply) return null;
                // with the blank lines before it
                let from = reply.start;
                while (from > 1 && !block[from - 1].trim()) from--;
                return [...block.slice(0, from), ...block.slice(reply.end)];
            });
        case "resolve": {
            const done = inThread(text, id, ([, ...lines]) => [`### ~~${id}~~`, ...lines]);
            if (!done.ok) return done;
            const { body, section, rest } = splitComments(done.text);
            // [selection](#c1) → selection[](#c1); [c1](#c1) → [](#c1)
            const unlinked = body.replace(linkRe(id), (_, label: string) => (!label.trim() || label.trim().toLowerCase() === id ? `[](#${id})` : `${label}[](#${id})`));
            return { ok: true, id, text: unlinked + section + rest };
        }
        case "unresolve": {
            const thread = parseComments(text).find(t => t.id === id);
            const done = inThread(text, id, ([, ...lines]) => [`### ${id}`, ...lines]);
            if (!done.ok || !thread) return done;
            const { body, section, rest } = splitComments(done.text);
            // selection[](#c1) → [selection](#c1) when the selection is right before it; else [c1](#c1)
            const invisible = new RegExp(`\\[\\]\\(#${id}\\)`, "gi");
            const before = thread.selection ? new RegExp(`${escapeRegex(thread.selection).replace(/ /g, "\\s+")}\\[\\]\\(#${id}\\)`, "i") : null;
            const linked = before && before.test(body)
                ? body.replace(before, match => `[${match.slice(0, match.lastIndexOf("[]"))}](#${id})`)
                : body.replace(invisible, `[${id}](#${id})`);
            return { ok: true, id, text: linked + section + rest };
        }
        case "delete": {
            const done = inThread(text, id, () => []);
            if (!done.ok) return done;
            const { body, section, rest } = splitComments(done.text);
            // the link unwrapped (its text kept, unless it is the id), the invisible one gone
            const unlinked = body.replace(linkRe(id), (_, label: string) => (label.trim().toLowerCase() === id ? "" : label));
            // the thread's blank lines and an empty section go too
            const squeezed = section.replace(/\n{3,}/g, "\n\n");
            const tidy = rest ? squeezed : squeezed.replace(/\s+$/, "") + "\n";
            const empty = !tidy.split("\n").slice(1).some(line => line.trim());
            const result = empty ? (rest ? unlinked + rest : unlinked.replace(/\s+$/, "") + "\n") : unlinked + tidy + rest;
            return { ok: true, id, text: result };
        }
    }
};

/** The threads after an edit, as the server will have them: the browser shows this before the server answers. An add's
 *  id is the server's to give: `id` is a placeholder until the note comes back. */
export const applyToThreads = (threads: Thread[], edit: CommentEdit, id = "new"): Thread[] => {
    if (edit.op === "add") return [...threads, { id, resolved: false, selection: oneLine(edit.selection || ""), replies: [{ author: edit.author, ...(edit.date ? { date: edit.date } : {}), text: messageText(edit.message) }] }];
    const target = edit.id.toLowerCase();
    if (edit.op === "delete") return threads.filter(t => t.id !== target);
    return threads.map(t => {
        if (t.id !== target) return t;
        switch (edit.op) {
            case "reply": return { ...t, replies: [...t.replies, { author: edit.author, ...(edit.date ? { date: edit.date } : {}), text: messageText(edit.message) }] };
            case "unreply": return { ...t, replies: t.replies.filter((_, i) => i !== edit.index) };
            case "resolve": return { ...t, resolved: true };
            case "unresolve": return { ...t, resolved: false };
        }
    });
};
