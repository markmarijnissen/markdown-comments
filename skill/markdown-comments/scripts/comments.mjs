// core/cli.ts
import { readFileSync, writeFileSync } from "node:fs";

// core/comments.ts
var HEADING_re = /^##[ \t]+Comments[ \t]*$/i;
var THREAD_re = /^###[ \t]+(~~)?(c\d+)(~~)?[ \t]*$/i;
var REPLY_re = /^####[ \t]+(.+?)[ \t]*$/;
var OLD_REPLY_re = /^-[ \t]+((?:\[[^\]]+\]\([^)]+\)|[^:(\[]+?)(?:[ \t]*\(\d{4}-\d{2}-\d{2}(?:[ T]\d{2}:\d{2})?\))?)[ \t]*:[ \t]*(.*)$/;
var DATE_re = /^(.*?)[ \t]*\((\d{4}-\d{2}-\d{2}(?:[ T]\d{2}:\d{2})?)\)$/;
var ENDS_THREAD_re = /^#{2,3}[ \t]/;
var ID_re = /^c\d+$/;
var escapeRegex = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
var linkRe = (id) => new RegExp(`\\[([^\\]]*)\\]\\(#${escapeRegex(id)}\\)`, "gi");
var oneLine = (text) => text.replace(/\s+/g, " ").trim();
var codeLines = () => {
  let fence = "";
  return (line) => {
    const marker = /^[ \t]*(`{3,}|~{3,})/.exec(line)?.[1];
    if (marker && (!fence || marker[0] === fence[0] && marker.length >= fence.length)) {
      fence = fence ? "" : marker;
      return true;
    }
    return !!fence;
  };
};
var threadBlocks = (lines) => {
  const inCode = codeLines();
  const blocks = [];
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
var threadParts = (block) => {
  const inCode = codeLines();
  const selection = [];
  const replies = [];
  let open = null;
  block.forEach((line, i) => {
    if (!i) return;
    const code = inCode(line);
    const heading = !code && REPLY_re.exec(line);
    if (heading) replies.push(open = { author: heading[1], lines: [], start: i, end: i + 1 });
    else if (open) {
      open.lines.push(line);
      if (line.trim()) open.end = i + 1;
    } else if (!code && OLD_REPLY_re.test(line)) {
      const [, author, text] = OLD_REPLY_re.exec(line);
      replies.push({ author, lines: [text], start: i, end: i + 1 });
    } else if (!replies.length && line.trim()) selection.push(line.trim());
  });
  return {
    selection: oneLine(selection.join(" ")),
    replies: replies.map(({ author, lines, start, end }) => ({ author: author.trim(), text: lines.join("\n").replace(/^\s*\n/, "").trimEnd(), start, end }))
  };
};
var messageLines = (message) => {
  const inCode = codeLines();
  return message.replace(/\r\n?/g, "\n").replace(/^\s*\n/, "").trimEnd().split("\n").map((line) => !inCode(line) && /^#{1,4}[ \t]/.test(line) ? line.replace(/^#{1,4}/, "#####") : line);
};
var replyBlock = (author, message, date) => ["", `#### ${author}${date ? ` (${date})` : ""}`, ...messageLines(message)];
var splitAuthor = (line) => {
  const match = DATE_re.exec(line.trim());
  return match ? { author: match[1], date: match[2].replace("T", " ") } : { author: line.trim() };
};
var commentDate = (when, timeZone) => {
  const part = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(when).map((p) => [p.type, p.value]));
  return `${part.year}-${part.month}-${part.day} ${part.hour}:${part.minute}`;
};
var splitComments = (text) => {
  const headings = [];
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
var parseComments = (text) => {
  const { body, section } = splitComments(text);
  if (!section) return [];
  const anchors2 = /* @__PURE__ */ new Map();
  const code = /```[\s\S]*?```|~~~[\s\S]*?~~~|`[^`\n]*`/g;
  for (const match of body.replace(code, "").matchAll(/\[([^\]]*)\]\(#(c\d+)\)/gi)) {
    const id = match[2].toLowerCase(), label = oneLine(match[1]);
    if (label && label.toLowerCase() !== id) anchors2.set(id, label);
  }
  const lines = section.split("\n");
  return threadBlocks(lines).map(({ id, resolved, at, end }) => {
    const { selection, replies } = threadParts(lines.slice(at, end));
    return { id, resolved, selection: selection || anchors2.get(id) || "", replies: replies.map(({ author, text: text2 }) => ({ ...splitAuthor(author), text: text2 })) };
  });
};
var anchors = (text) => {
  const { body } = splitComments(text);
  const plain = body.replace(/```[\s\S]*?```|~~~[\s\S]*?~~~|`[^`\n]*`/g, (m) => m.replace(/[^\n]/g, " "));
  return [...plain.matchAll(/\[([^\]]*)\]\(#(c\d+)\)/gi)].map((m) => ({ id: m[2].toLowerCase(), start: m.index, end: m.index + m[0].length, label: m[1] }));
};
var nextId = (text) => {
  let max = 0;
  for (const match of text.matchAll(/#c(\d+)\b|^###[ \t]+(?:~~)?c(\d+)/gim)) max = Math.max(max, Number(match[1] || match[2]));
  return `c${max + 1}`;
};
var threadLines = (lines, id) => threadBlocks(lines).find((block) => block.id === id) ?? null;
var UNWRAPPABLE_re = /!?\[\[[^\]]*\]\]|!?\[[^\]]*\]\([^)]*\)|`[^`]*`|<[^>]+>/g;
var findSelection = (block, selection) => {
  const words = oneLine(selection).split(" ").filter(Boolean);
  if (!words.length) return null;
  const blocked = [...block.matchAll(UNWRAPPABLE_re)].map((m) => [m.index, m.index + m[0].length]);
  const re = new RegExp(words.map(escapeRegex).join("\\s+"), "g");
  for (const match of block.matchAll(re)) {
    const from = match.index, to = from + match[0].length;
    if (/\n[ \t]*\n|[|[\]]/.test(match[0])) continue;
    if (blocked.some(([a, b]) => from < b && to > a)) continue;
    return [from, to];
  }
  return null;
};
var threadBlock = (id, selection, author, message, date) => [`### ${id}`, ...selection ? [selection] : [], ...replyBlock(author, message, date)].join("\n");
var appendThread = (text, block) => {
  const { body, section, rest } = splitComments(text);
  if (!section) return `${text.replace(/\s+$/, "")}

## Comments

${block}
`;
  return `${body}${section.replace(/\s+$/, "")}

${block}
${rest ? `
${rest}` : ""}`;
};
var add = (text, { start, end, selection = "", author, message, date }) => {
  const id = nextId(text);
  const { body } = splitComments(text);
  const lines = text.split("\n");
  const last = Math.max(0, body.replace(/\s+$/, "").split("\n").length - 1);
  const to = Math.min(Math.max(end, 0), last);
  const from = Math.min(Math.max(start, 0), to);
  const offset = lines.slice(0, from).join("\n").length + (from ? 1 : 0);
  const block = lines.slice(from, to + 1).join("\n");
  const quote = oneLine(selection);
  const found = quote ? findSelection(block, quote) : null;
  let updated;
  if (found) {
    const [a, b] = found.map((n) => offset + n);
    updated = `${text.slice(0, a)}[${text.slice(a, b)}](#${id})${text.slice(b)}`;
  } else {
    const at = offset + block.length;
    updated = `${text.slice(0, at).replace(/[ \t]+$/, "")} [${id}](#${id})${text.slice(at)}`;
  }
  return { ok: true, id, text: appendThread(updated, threadBlock(id, quote, author, message, date)) };
};
var inThread = (text, id, change) => {
  const { body, section, rest } = splitComments(text);
  const lines = section.split("\n");
  const found = section ? threadLines(lines, id) : null;
  const changed = found && change(lines.slice(found.at, found.end));
  if (!found || !changed) return { ok: false, reason: "not_found", error: `No comment ${id}` };
  lines.splice(found.at, found.end - found.at, ...changed);
  return { ok: true, id, text: body + lines.join("\n") + rest };
};
var notFound = (id) => ({ ok: false, reason: "not_found", error: `No comment ${id}` });
var applyEdit = (text, edit) => {
  if (edit.op === "add") return add(text, edit);
  const id = edit.id.toLowerCase();
  if (!ID_re.test(id)) return notFound(edit.id);
  switch (edit.op) {
    case "reply":
      return inThread(text, id, (block) => [...block, ...replyBlock(edit.author, edit.message, edit.date)]);
    case "unreply":
      return inThread(text, id, (block) => {
        const reply = threadParts(block).replies[edit.index];
        if (!reply) return null;
        let from = reply.start;
        while (from > 1 && !block[from - 1].trim()) from--;
        return [...block.slice(0, from), ...block.slice(reply.end)];
      });
    case "resolve": {
      const done = inThread(text, id, ([, ...lines]) => [`### ~~${id}~~`, ...lines]);
      if (!done.ok) return done;
      const { body, section, rest } = splitComments(done.text);
      const unlinked = body.replace(linkRe(id), (_, label) => !label.trim() || label.trim().toLowerCase() === id ? `[](#${id})` : `${label}[](#${id})`);
      return { ok: true, id, text: unlinked + section + rest };
    }
    case "unresolve": {
      const thread = parseComments(text).find((t) => t.id === id);
      const done = inThread(text, id, ([, ...lines]) => [`### ${id}`, ...lines]);
      if (!done.ok || !thread) return done;
      const { body, section, rest } = splitComments(done.text);
      const invisible = new RegExp(`\\[\\]\\(#${id}\\)`, "gi");
      const before = thread.selection ? new RegExp(`${escapeRegex(thread.selection).replace(/ /g, "\\s+")}\\[\\]\\(#${id}\\)`, "i") : null;
      const linked = before && before.test(body) ? body.replace(before, (match) => `[${match.slice(0, match.lastIndexOf("[]"))}](#${id})`) : body.replace(invisible, `[${id}](#${id})`);
      return { ok: true, id, text: linked + section + rest };
    }
    case "delete": {
      const done = inThread(text, id, () => []);
      if (!done.ok) return done;
      const { body, section, rest } = splitComments(done.text);
      const unlinked = body.replace(linkRe(id), (_, label) => label.trim().toLowerCase() === id ? "" : label);
      const squeezed = section.replace(/\n{3,}/g, "\n\n");
      const tidy = rest ? squeezed : squeezed.replace(/\s+$/, "") + "\n";
      const empty = !tidy.split("\n").slice(1).some((line) => line.trim());
      const result = empty ? rest ? unlinked + rest : unlinked.replace(/\s+$/, "") + "\n" : unlinked + tidy + rest;
      return { ok: true, id, text: result };
    }
  }
};

// core/cli.ts
var USAGE = `markdown comments (SPEC.md)
  list <file> [--all] [--json]                    open threads (--all: resolved ones too)
  add <file> (--on <text> | --line <n>) [--author <a>] (--message <m> | --message -)
                                                  a new thread on that text (its first occurrence) or at the end of line n's block
  reply <file> <id> [--author <a>] (--message <m> | --message -)
  unreply <file> <id> <index>                     remove a reply (1 = the first answer; 0 is the comment itself)
  resolve | unresolve | delete <file> <id>
Options: --author (default "Claude"), --no-date (no date after the author), --message - reads the message from stdin.`;
function fail(message) {
  process.stderr.write(`${message}
`);
  process.exit(1);
}
function run(argv, stdin = () => readFileSync(0, "utf8")) {
  const [command, file, ...rest] = argv;
  if (!command || command === "help" || command === "--help" || !file) return fail(USAGE);
  const flags = {};
  const args = [];
  for (let i = 0; i < rest.length; i++) {
    const a = rest[i];
    if (a.startsWith("--")) {
      const next = rest[i + 1];
      if (next !== void 0 && (!next.startsWith("--") || next === "-")) flags[a.slice(2)] = rest[++i];
      else flags[a.slice(2)] = true;
    } else args.push(a);
  }
  const raw = readFileSync(file, "utf8");
  const crlf = raw.includes("\r\n");
  const text = raw.replace(/\r\n/g, "\n");
  const str = (name) => typeof flags[name] === "string" ? flags[name] : void 0;
  const message = () => {
    const m = str("message") === "-" ? stdin() : str("message");
    if (!m?.trim()) fail("a message is needed: --message <text>, or --message - to read it from stdin");
    return m.trim();
  };
  const author = str("author") || "Claude";
  const date = flags["no-date"] ? void 0 : commentDate(/* @__PURE__ */ new Date());
  const lineOf = (offset) => text.slice(0, offset).split("\n").length;
  if (command === "list") {
    const links = anchors(text);
    const threads = parseComments(text).filter((t) => flags.all || !t.resolved).map((t) => {
      const link = links.find((a) => a.id === t.id);
      return { ...t, line: link ? lineOf(link.start) : null };
    });
    if (flags.json) return console.log(JSON.stringify(threads, null, 2));
    if (!threads.length) return console.log(flags.all ? "no threads" : "no open threads");
    for (const t of threads) {
      console.log(`## ${t.id}${t.resolved ? " (resolved)" : ""}${t.line ? ` line ${t.line}` : " (no link in the text)"}${t.selection ? `: \u201C${t.selection}\u201D` : ""}`);
      t.replies.forEach((r, i) => console.log(`[${i}] ${r.author}${r.date ? ` (${r.date})` : ""}:
${r.text}
`));
    }
    return;
  }
  let edit;
  const id = args[0];
  const needId = () => id || fail(`${command}: the thread's id is needed (list shows them)`);
  if (command === "add") {
    const body = splitComments(text).body;
    const on = str("on");
    if (on) {
      const words = on.trim().split(/\s+/).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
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
export {
  run
};
