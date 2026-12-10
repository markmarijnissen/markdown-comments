// The skill's script (skill/markdown-comments/scripts/comments.mjs, built from core/cli.ts): its commands on a file,
// and the skill's copies (SPEC.md, the bundle) the same as their sources (npm run build:skill).
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { build } from "esbuild";

const root = join(import.meta.dirname, "../..");
const script = join(root, "skill/markdown-comments/scripts/comments.mjs");
const cli = (...args: string[]) => (input?: string) => execFileSync(process.execPath, [script, ...args], { encoding: "utf8", input, stdio: "pipe" });

test("the script adds, answers, lists and resolves threads in a file", () => {
    const file = join(mkdtempSync(join(tmpdir(), "mc-")), "note.md");
    writeFileSync(file, "# Note\n\nA first paragraph with some words.\n\nA second one.\n");
    assert.match(cli("add", file, "--on", "some  words", "--message", "Why these words?")(), /^add c1: /);
    assert.match(cli("add", file, "--line", "5", "--author", "Anna", "--no-date", "--message", "Shorter?")(), /^add c2: /);
    cli("reply", file, "c1", "--message", "-")("Because:\n\n- one\n- two\n");
    let text = readFileSync(file, "utf8");
    assert.match(text, /A first paragraph with \[some words\]\(#c1\)\./);
    assert.match(text, /A second one\. \[c2\]\(#c2\)/);
    assert.match(text, /### c1\nsome words\n\n#### Claude \(\d{4}-\d\d-\d\d \d\d:\d\d\)\nWhy these words\?\n\n#### Claude \(.+\)\nBecause:\n\n- one\n- two\n/);
    assert.match(text, /### c2\n\n#### Anna\nShorter\?/);
    assert.match(cli("list", file)(), /## c1 line 3: “some words”\n\[0\] Claude \(.+\):\nWhy these words\?/);
    cli("resolve", file, "c2")();
    assert.match(readFileSync(file, "utf8"), /### ~~c2~~/);
    assert.doesNotMatch(cli("list", file)(), /c2/);
    assert.equal(JSON.parse(cli("list", file, "--all", "--json")()).length, 2);
    assert.throws(() => cli("reply", file, "c9", "--message", "x")(), /c9|not/);
});

test("the skill's SPEC.md and script are built from the current sources", async () => {
    assert.equal(readFileSync(join(root, "skill/markdown-comments/SPEC.md"), "utf8"), readFileSync(join(root, "SPEC.md"), "utf8"));
    const out = await build({ entryPoints: [join(root, "core/cli.ts")], bundle: true, platform: "node", format: "esm", target: "node18", write: false, absWorkingDir: root });
    assert.equal(out.outputFiles[0].text, readFileSync(script, "utf8"), "run npm run build:skill");
});
