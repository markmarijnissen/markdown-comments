// Markdown comments in VS Code (SPEC.md): the threads of a Markdown file in VS Code's own comment UI. Each thread sits
// on its link in the text ([selection](#c1)), or on its heading in `## Comments` when it has none. Every action is an
// edit of the document by the core rules (core/comments.ts: applyEdit), so it is unsaved and can be undone like typing;
// the threads are read again from the text after each change.
import * as vscode from "vscode";
import { userInfo } from "node:os";
import { anchors, applyEdit, commentDate, parseComments, splitComments, type CommentEdit, type Thread } from "../../core/comments.ts";

const isMarkdown = (doc: vscode.TextDocument) => doc.languageId === "markdown";
/** the text with \n line ends (the core rules split on \n; a Windows file has \r\n) */
const textOf = (doc: vscode.TextDocument) => doc.getText().replace(/\r\n/g, "\n");
/** a position in the \n text: its line and column are the document's too */
const positionAt = (text: string, offset: number) => {
    const before = text.slice(0, offset);
    const line = before.split("\n").length - 1;
    return new vscode.Position(line, offset - (before.lastIndexOf("\n") + 1));
};

class Reply implements vscode.Comment {
    mode = vscode.CommentMode.Preview;
    body: vscode.MarkdownString;
    author: vscode.CommentAuthorInformation;
    timestamp?: Date;
    /** "reply" can be deleted; the first comment goes with its thread */
    contextValue: string;
    constructor(public id: string, public index: number, author: string, text: string, date?: string) {
        this.body = new vscode.MarkdownString(text);
        // the reply's date (YYYY-MM-DD[ HH:mm], local time)
        if (date) this.timestamp = new Date(date.length > 10 ? date.replace(" ", "T") : `${date}T00:00`);
        // an author link ([Name](mailto:…)) shows as its name
        this.author = { name: author.replace(/^\[([^\]]+)\]\([^)]*\)$/, "$1") };
        this.contextValue = index > 0 ? "reply" : "first";
    }
}

export function activate(context: vscode.ExtensionContext) {
    const controller = vscode.comments.createCommentController("markdown-comments", "Markdown Comments");
    context.subscriptions.push(controller);
    // a new comment can go on any line of the text before the section
    controller.commentingRangeProvider = {
        provideCommentingRanges(doc) {
            if (!isMarkdown(doc)) return [];
            const lines = splitComments(textOf(doc)).body.split("\n").length;
            return [new vscode.Range(0, 0, Math.max(0, lines - 1), 0)];
        },
    };

    const shown = new Map<string, Map<string, vscode.CommentThread>>(); // uri → id → thread
    const idOf = new WeakMap<vscode.CommentThread, string>();
    const expand = new Set<string>(); // "uri#id": open this thread once it is shown (just edited)

    function show(doc: vscode.TextDocument) {
        if (!isMarkdown(doc)) return;
        const uri = doc.uri.toString(), text = textOf(doc);
        const old = shown.get(uri) ?? new Map<string, vscode.CommentThread>();
        const now = new Map<string, vscode.CommentThread>();
        const links = anchors(text);
        const section = splitComments(text);
        for (const t of parseComments(text)) {
            const link = links.find(a => a.id === t.id);
            let range: vscode.Range;
            if (link) range = new vscode.Range(positionAt(text, link.start), positionAt(text, link.end));
            else {
                const at = section.section.search(new RegExp(`^###[ \\t]+(~~)?${t.id}\\b`, "im"));
                const line = positionAt(text, section.body.length + Math.max(0, at)).line;
                range = new vscode.Range(line, 0, line, 0);
            }
            const thread = old.get(t.id) ?? controller.createCommentThread(doc.uri, range, []);
            old.delete(t.id);
            fill(thread, t, range);
            idOf.set(thread, t.id);
            if (expand.delete(`${uri}#${t.id}`)) thread.collapsibleState = vscode.CommentThreadCollapsibleState.Expanded;
            now.set(t.id, thread);
        }
        for (const thread of old.values()) thread.dispose();
        shown.set(uri, now);
    }

    function fill(thread: vscode.CommentThread, t: Thread, range: vscode.Range) {
        thread.range = range;
        thread.label = t.selection ? `${t.id}: “${t.selection}”` : t.id;
        thread.comments = t.replies.map((r, i) => new Reply(t.id, i, r.author, r.text, r.date));
        thread.contextValue = t.resolved ? "resolved" : "open";
        thread.state = t.resolved ? vscode.CommentThreadState.Resolved : vscode.CommentThreadState.Unresolved;
        thread.canReply = !t.resolved;
    }

    function hide(doc: vscode.TextDocument) {
        for (const thread of shown.get(doc.uri.toString())?.values() ?? []) thread.dispose();
        shown.delete(doc.uri.toString());
    }

    /** the edit applied to the document's text (unsaved, undoable); false when the rules refuse it */
    async function edit(uri: vscode.Uri, change: CommentEdit) {
        const doc = await vscode.workspace.openTextDocument(uri);
        const result = applyEdit(textOf(doc), change);
        if (!result.ok) {
            vscode.window.showErrorMessage(`Markdown Comments: ${result.error}`);
            return false;
        }
        const text = doc.eol === vscode.EndOfLine.CRLF ? result.text.replace(/\n/g, "\r\n") : result.text;
        const all = new vscode.Range(doc.positionAt(0), doc.positionAt(doc.getText().length));
        const change_ = new vscode.WorkspaceEdit();
        change_.replace(uri, all, text);
        expand.add(`${uri.toString()}#${result.id}`);
        const ok = await vscode.workspace.applyEdit(change_);
        if (ok) show(doc);
        return ok;
    }

    const author = () => vscode.workspace.getConfiguration("markdownComments").get<string>("author") || userInfo().username;
    const threadId = (thread: vscode.CommentThread) => idOf.get(thread) ?? "";

    let timer: ReturnType<typeof setTimeout> | undefined;
    context.subscriptions.push(
        vscode.workspace.onDidOpenTextDocument(show),
        vscode.workspace.onDidCloseTextDocument(hide),
        vscode.workspace.onDidChangeTextDocument(e => {
            if (!isMarkdown(e.document)) return;
            clearTimeout(timer);
            timer = setTimeout(() => show(e.document), 300);
        }),

        // "Add Comment" in the editor's context menu: VS Code's own new-comment box on the selection or the cursor's line
        // (its submit is markdownComments.create below)
        vscode.commands.registerCommand("markdownComments.add", () => vscode.commands.executeCommand("workbench.action.addComment")),
        // the "+" in the gutter or on a selection: a new thread on those lines, on the selected text when there is one
        vscode.commands.registerCommand("markdownComments.create", async (reply: vscode.CommentReply) => {
            const range = reply.thread.range ?? new vscode.Range(0, 0, 0, 0);
            const editor = vscode.window.visibleTextEditors.find(e => e.document.uri.toString() === reply.thread.uri.toString());
            const sel = editor?.selection;
            const selection = sel && !sel.isEmpty && sel.intersection(range) ? editor!.document.getText(sel).replace(/\s+/g, " ").trim() : "";
            const done = await edit(reply.thread.uri, {
                op: "add", start: range.start.line, end: range.end.line, selection: selection || undefined, author: author(), message: reply.text.trim(), date: commentDate(new Date()),
            });
            if (done) reply.thread.dispose();
        }),
        vscode.commands.registerCommand("markdownComments.reply", (reply: vscode.CommentReply) =>
            edit(reply.thread.uri, { op: "reply", id: threadId(reply.thread), author: author(), message: reply.text.trim(), date: commentDate(new Date()) })),
        vscode.commands.registerCommand("markdownComments.resolve", (thread: vscode.CommentThread) =>
            edit(thread.uri, { op: "resolve", id: threadId(thread) })),
        vscode.commands.registerCommand("markdownComments.unresolve", (thread: vscode.CommentThread) =>
            edit(thread.uri, { op: "unresolve", id: threadId(thread) })),
        vscode.commands.registerCommand("markdownComments.delete", async (thread: vscode.CommentThread) => {
            const sure = await vscode.window.showWarningMessage(`Delete thread ${threadId(thread)} and its replies?`, { modal: true }, "Delete");
            if (sure === "Delete") await edit(thread.uri, { op: "delete", id: threadId(thread) });
        }),
        vscode.commands.registerCommand("markdownComments.deleteReply", (comment: Reply) => {
            const doc = vscode.workspace.textDocuments.find(d => shown.get(d.uri.toString())?.get(comment.id)?.comments.includes(comment));
            if (doc) return edit(doc.uri, { op: "unreply", id: comment.id, index: comment.index });
        }),
    );

    vscode.workspace.textDocuments.forEach(show);
    // for the integration test (test/run.cjs): the threads shown for a document
    return { threadsOf: (uri: vscode.Uri) => [...(shown.get(uri.toString())?.values() ?? [])] };
}

export function deactivate() {}
