// Runs inside VS Code: a Markdown file with two threads; resolve, reply and delete go into the document's text.
const vscode = require("vscode");
const assert = require("node:assert/strict");
const wait = ms => new Promise(r => setTimeout(r, ms));
exports.run = async () => {
    const doc = await vscode.workspace.openTextDocument({ language: "markdown", content: "# Note\n\nSome [text](#c1) here [c2](#c2).\n\n## Comments\n\n### c1\ntext\n- Mark: first\n\n### c2\n\n#### Anna (2026-12-07 14:05)\nsecond\n\nwith a second paragraph\n" });
    await vscode.window.showTextDocument(doc);
    const api = await vscode.extensions.getExtension("markmarijnissen.markdown-comments").activate();
    await wait(200);
    let threads = api.threadsOf(doc.uri);
    assert.deepEqual(threads.map(t => t.label), ["c1: “text”", "c2"]);
    assert.equal(threads[0].range.start.line, 2);
    assert.equal(threads[1].comments[0].author.name, "Anna");
    assert.equal(threads[1].comments[0].timestamp.getHours(), 14);
    assert.match(threads[1].comments[0].body.value, /second\n\nwith a second paragraph/);
    await vscode.commands.executeCommand("markdownComments.resolve", threads[0]);
    assert.match(doc.getText(), /text\[\]\(#c1\)/);
    assert.match(doc.getText(), /### ~~c1~~/);
    threads = api.threadsOf(doc.uri);
    assert.equal(threads[0].state, vscode.CommentThreadState.Resolved);
    await vscode.commands.executeCommand("markdownComments.reply", { thread: threads[1], text: "an answer" });
    assert.match(doc.getText(), /with a second paragraph\n\n#### \S+ \(\d{4}-\d\d-\d\d \d\d:\d\d\)\nan answer/);
    await vscode.commands.executeCommand("markdownComments.deleteReply", api.threadsOf(doc.uri)[1].comments[1]);
    assert.doesNotMatch(doc.getText(), /an answer/);
    // a new thread on the selected word "Note" (line 0)
    const editor = vscode.window.activeTextEditor;
    editor.selection = new vscode.Selection(0, 2, 0, 6);
    let disposed = false;
    await vscode.commands.executeCommand("markdownComments.create", { thread: { uri: doc.uri, range: new vscode.Range(0, 0, 0, 6), dispose: () => { disposed = true; } }, text: "a new one" });
    assert.match(doc.getText(), /^# \[Note\]\(#c3\)/);
    assert.match(doc.getText(), /### c3\nNote\n\n#### \S+ \(\d{4}-\d\d-\d\d \d\d:\d\d\)\na new one/);
    assert.ok(disposed);
    await wait(100);
    assert.equal(api.threadsOf(doc.uri).length, 3);
    // "Add Comment" in the editor's context menu opens VS Code's new-comment box (it runs without an error)
    const menu = vscode.extensions.getExtension("markmarijnissen.markdown-comments").packageJSON.contributes.menus["editor/context"];
    assert.equal(menu[0].command, "markdownComments.add");
    await vscode.commands.executeCommand("markdownComments.add");
    console.log("vscode suite: ok");
};
