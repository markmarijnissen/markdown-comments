// The comments pane beside the chat (README.md: Claude): the Markdown Comments threads of one file, with a reply field
// per thread, Resolve/Reopen, and "Ask Claude", which hands the thread to the session as a prompt. The file is the
// Markdown file Claude last read or changed, or the one `/comments <file>` names. Every change goes through the core
// rules (applyEdit), on the file as it is right then; the pane reads the file again after each tool call and every 2 s.
import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import { applyEdit, commentDate, parseComments, type CommentEdit } from '../core/comments'
import type { PaneFile } from '../types'

const PANE = 'markdown-comments'
const file = atom({ plugin: 'markdown-comments', key: 'file' } as const, null as PaneFile, { shape: 'file-1' })
const showResolved = atom({ plugin: 'markdown-comments', key: 'showResolved' } as const, false, { shape: 'resolved-1' })

const isMarkdown = (path: unknown): path is string => typeof path === 'string' && /\.(md|markdown)$/i.test(path)
const nameOf = (path: string) => path.split(/[\\/]/).pop() ?? path
// an author link ([Name](mailto:…)) shows as its name
const plainAuthor = (author: string) => author.replace(/^\[([^\]]+)\]\([^)]*\)$/, '$1')

let lastText = ''

/** the file read again: its threads into the pane (only when the text changed, so the pane doesn't redraw for nothing) */
async function refresh($: EngineInterface, path?: string) {
  const current = await read($, file)
  const target = path ?? current?.path
  if (!target) return
  let text: string
  try {
    text = (await $.fs.read(target)).replace(/\r\n/g, '\n')
  } catch {
    if (current?.path === target && current.error) return
    lastText = ''
    await update($, file, () => ({ path: target, threads: [], error: 'not found' }))
    return
  }
  if (target === current?.path && text === lastText && !current.error) return
  lastText = text
  await update($, file, () => ({ path: target, threads: parseComments(text) }))
}

/** one edit by the core rules on the file as it is now; the pane shows the result at once */
async function change($: EngineInterface, edit: CommentEdit) {
  const current = await read($, file)
  if (!current) return
  const raw = await $.fs.read(current.path)
  const result = applyEdit(raw.replace(/\r\n/g, '\n'), edit)
  if (!result.ok) {
    $.ui.toast(`Markdown Comments: ${result.error}`)
    return
  }
  await $.fs.write(current.path, raw.includes('\r\n') ? result.text.replace(/\n/g, '\r\n') : result.text)
  await refresh($, current.path)
}

export const register: Register = (on, options) => {
  const author = () => String(options?.author || '').trim() || 'Me'
  on('session.start', async ($, e, next) => {
    await $.command.register({
      name: 'comments',
      description: 'Show the Markdown Comments of a file in a pane: /comments <file.md> (default: the Markdown file Claude last used)',
    })
    $.clock.every(2000, () => void refresh($))
    return next(e)
  })

  on('command.run', { command: 'comments' }, async ($, e) => {
    const path = e.args.trim()
    if (path && !isMarkdown(path)) return { text: `Not a Markdown file: ${path}` }
    if (path) await refresh($, path)
    const current = await read($, file)
    if (!current) return { text: 'No Markdown file yet: /comments <file.md>' }
    const opened = await $.ui.open({ id: PANE, title: `Comments: ${nameOf(current.path)}` })
    const what = current.error ? `${current.path}: ${current.error}` : `Comments of ${current.path}`
    if (!opened.isPlaced) return { text: `${what}; the pane is not shown: ${opened.reason}` }
    return { text: `${what} in the pane.` }
  })

  // the Markdown file Claude reads or changes becomes the pane's file; any tool call may change it (the skill's script)
  on('tool.call', async ($, e, next) => {
    const result = await next(e)
    const path = (e as { file_path?: unknown }).file_path
    // the pane never fails the tool call: a file it can't read is left out
    try {
      if (isMarkdown(path)) {
        const before = await read($, file)
        await refresh($, path)
        const now = await read($, file)
        if (now && now.path !== before?.path && now.threads.length) void $.ui.open({ id: PANE, title: `Comments: ${nameOf(now.path)}` })
      } else await refresh($)
    } catch {}
    return result
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Text, Button, Input, Markdown } = $.ui.resolve(e)
    const current = await read($, file)
    if (!current) return <Text dimColor>No Markdown file yet. Use /comments file.md, or let Claude open one.</Text>
    if (current.error) return <Text dimColor>{nameOf(current.path)}: {current.error}</Text>
    const all = await read($, showResolved)
    const resolved = current.threads.filter(t => t.resolved).length
    const shown = current.threads.filter(t => all || !t.resolved)
    const open = current.threads.length - resolved
    const ask = (text: string) => void $.prompt.submit({ text })

    return (
      <Box flexDirection="column" gap={1}>
        <Text bold>{nameOf(current.path)}: {open ? `${open} open` : 'no open comments'}</Text>
        {shown.map(t => (
          <Box key={t.id} flexDirection="column">
            <Text bold dimColor={t.resolved}>
              {t.resolved ? `${t.id} (resolved)` : t.id}{t.selection ? `: “${t.selection}”` : ''}
            </Text>
            {t.replies.map(r => (
              <Markdown text={`**${plainAuthor(r.author)}**${r.date ? ` · ${r.date}` : ''}\n\n${r.text}`} dimColor={t.resolved} />
            ))}
            {!t.resolved && (
              <Input
                key={`reply-${t.id}`}
                placeholder="Reply"
                submitLabel="reply"
                onSubmit={text => {
                  if (text.trim()) void change($, { op: 'reply', id: t.id, author: author(), message: text.trim(), date: commentDate(new Date()) })
                }}
              />
            )}
            <Box flexDirection="row" gap={1}>
              {!t.resolved && (
                <Button key={`ask-${t.id}`} onPress={() => ask(`Handle comment ${t.id} in ${current.path} (Markdown Comments): do what it asks, reply, and resolve it when done.`)}>
                  Ask Claude
                </Button>
              )}
              <Button key={`resolve-${t.id}`} onPress={() => change($, { op: t.resolved ? 'unresolve' : 'resolve', id: t.id })}>
                {t.resolved ? 'Reopen' : 'Resolve'}
              </Button>
            </Box>
          </Box>
        ))}
        <Box flexDirection="row" gap={1}>
          {open > 1 && (
            <Button key="ask-all" onPress={() => ask(`Handle the open comments in ${current.path} (Markdown Comments).`)}>
              Ask Claude about all
            </Button>
          )}
          {resolved > 0 && (
            <Button key="show-resolved" dimColor onPress={() => update($, showResolved, v => !v)}>
              {all ? 'Hide resolved' : `Show resolved (${resolved})`}
            </Button>
          )}
        </Box>
      </Box>
    )
  })
}
