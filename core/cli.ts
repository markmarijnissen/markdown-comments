// The command line for the edits (SPEC.md), bundled into the Claude skill (skill/markdown-comments/scripts/comments.mjs)
// and usable on its own: `node comments.mjs <command> <file> …`. It reads the file, applies one edit by the core rules
// and writes it back; `list` only reads. Lines are 1-based here (as an editor shows them), 0-based in the core.
import { readFileSync, writeFileSync } from "node:fs";
import { anchors, applyEdit, commentDate, parseComments, splitComments, type CommentEdit } from "./comments.ts";

const USAGE = `markdown comments (SPEC.md)
  list <file> [--all] [--json]                    open threads (--all: resolved ones too)
  add <file> (--on <text> | --line <n>) [--author <a>] (--message <m> | --message -)
                                                  a new thread on that text (its first occurrence) or at the end of line n's block
  reply <file> <id> [--author <a>] (--message <m> | --message -)
  unreply <file> <id> <index>                     remove a reply (1 = the first answer; 0 is the comment itself)
  resolve | unresolve | delete <file> <id>
Options: --author (default "Claude"), --no-date (no date after the author), --message - reads the message from stdin.`;

function fail(message: string): never {
    process.stderr.write(`${message}\n`);
    process.exit(1);
}

export function run(argv: string[], stdin = () => readFileSync(0, "utf8")) {
    const [command, file, ...rest] = argv;
    if (!command || command === "help" || command === "--help" || !file) return fail(USAGE);
    const flags: Record<string, string | true> = {};
    const args: string[] = [];
    for (let i = 0; i < rest.length; i++) {
        const a = rest[i];
        if (a.startsWith("--")) {
            const next = rest[i + 1];
            if (next !== undefined && (!next.startsWith("--") || next === "-")) flags[a.slice(2)] = rest[++i];
            else flags[a.slice(2)] = true;
        } else args.push(a);
    }
    const raw = readFileSync(file, "utf8");
    const crlf = raw.includes("\r\n");
    const text = raw.replace(/\r\n/g, "\n");
    const str = (name: string) => (typeof flags[name] === "string" ? (flags[name] as string) : undefined);
    const message = () => {
        const m = str("message") === "-" ? stdin() : str("message");
        if (!m?.trim()) fail("a message is needed: --message <text>, or --message - to read it from stdin");
        return m.trim();
    };
    const author = str("author") || "Claude";
    const date = flags["no-date"] ? undefined : commentDate(new Date());
    const lineOf = (offset: number) => text.slice(0, offset).split("\n").length;

    if (command === "list") {
        const links = anchors(text);
        const threads = parseComments(text)
            .filter(t => flags.all || !t.resolved)
            .map(t => {
                const link = links.find(a => a.id === t.id);
                return { ...t, line: link ? lineOf(link.start) : null };
            });
        if (flags.json) return console.log(JSON.stringify(threads, null, 2));
        if (!threads.length) return console.log(flags.all ? "no threads" : "no open threads");
        for (const t of threads) {
            console.log(`## ${t.id}${t.resolved ? " (resolved)" : ""}${t.line ? ` line ${t.line}` : " (no link in the text)"}${t.selection ? `: “${t.selection}”` : ""}`);
            t.replies.forEach((r, i) => console.log(`[${i}] ${r.author}${r.date ? ` (${r.date})` : ""}:\n${r.text}\n`));
        }
        return;
    }

    let edit: CommentEdit;
    const id = args[0];
    const needId = () => id || fail(`${command}: the thread's id is needed (list shows them)`);
    if (command === "add") {
        const body = splitComments(text).body;
        const on = str("on");
        if (on) {
            const words = on.trim().split(/\s+/).map(w => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
            const m = new RegExp(words.join("\\s+")).exec(body);
            if (!m) fail(`add: "${on}" isn't in the text (before ## Comments)`);
            edit = { op: "add", start: lineOf(m.index) - 1, end: lineOf(m.index + m[0].length) - 1, selection: on.trim(), author, message: message(), date };
        } else if (str("line")) {
            const line = Number(str("line"));
            if (!(line >= 1 && line <= body.split("\n").length)) fail(`add: line ${str("line")} isn't in the text (before ## Comments)`);
            edit = { op: "add", start: line - 1, end: line - 1, author, message: message(), date };
        } else return fail("add: --on <text> or --line <n>");
    } else if (command === "reply") edit = { op: "reply", id: needId(), author, message: message(), date };
    else if (command === "unreply") edit = { op: "unreply", id: needId(), index: Number(args[1]) };
    else if (command === "resolve" || command === "unresolve" || command === "delete") edit = { op: command, id: needId() };
    else return fail(USAGE);

    const result = applyEdit(text, edit);
    if (!result.ok) return fail(result.error);
    writeFileSync(file, crlf ? result.text.replace(/\n/g, "\r\n") : result.text);
    console.log(`${command} ${result.id}: ${file}`);
}

if (process.argv[1] && /comments\.mjs$|cli\.ts$/.test(process.argv[1])) run(process.argv.slice(2));
