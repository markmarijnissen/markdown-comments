// The comments pane (register.tsx) under `claude plugin test .`: the Markdown file Claude reads becomes the pane's
// file; the pane lists its open threads, writes a reply and a resolve through the core rules, and hands a thread to
// Claude as a prompt.
import { expect, mock, test } from 'claude-code/testing'

const PANE = {
  plugin: 'markdown-comments',
  component: 'Pane',
  requestId: 'markdown-comments',
  props: {
    title: 'Comments',
    isFocused: false,
    bodyColumns: 60,
    placement: 'dock',
    scroll: { offset: 0, bodyRows: 40 },
    view: {},
  },
} as const

const NOTE = `# Note

Some [text](#c1) here [c2](#c2).

## Comments

### c1
text

#### Anna (2026-12-07 10:00)
Why this?

### ~~c2~~

#### Anna
Old remark.
`

test('the pane shows, answers and resolves the threads of the file Claude read', { options: { author: 'Mark' } }, async ($, on) => {
  let text = NOTE
  const prompts: string[] = []
  mock.clock(on)
  on('command.register', () => ({ value: { command: 'comments' } }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('tool.call', () => ({ result: {} }))
  on('fs.read', () => ({ value: text }))
  on('fs.write', (_, e) => {
    text = (e as unknown as { text: string }).text
    return { value: undefined }
  })
  on('prompt.submit', (_, e) => {
    prompts.push(e.text)
    return { text: e.text }
  })

  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.tool.call({ tool: 'Read', file_path: '/notes/note.md' })

  for (const surface of ['terminal', 'desktop', 'vscode', 'mobile'] as const) {
    const ui = await $.ui.mount({ ...PANE, surface })
    expect((await ui.find({ type: 'Text', text: /1 open/ }))?.text).toBe('note.md: 1 open')
    expect(await ui.find({ type: 'Text', text: /c2/ })).toBeUndefined()
    await ui.unmount()
  }

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  await ui.input({ key: 'reply-c1', text: 'Because.' })
  expect(text).toMatch(/Why this\?\n\n#### Mark \(\d{4}-\d\d-\d\d \d\d:\d\d\)\nBecause\.\n/)

  await ui.press({ key: 'ask-c1' })
  expect(prompts[0]).toMatch(/comment c1 in \/notes\/note\.md/)

  await ui.press({ key: 'resolve-c1' })
  expect(text).toMatch(/### ~~c1~~/)
  expect(text).toMatch(/Some text\[\]\(#c1\)/)
  expect((await ui.find({ type: 'Text', text: /open/ }))?.text).toBe('note.md: no open comments')

  await ui.press({ key: 'show-resolved' })
  expect((await ui.find({ type: 'Text', text: /^c2/ }))?.text).toBe('c2 (resolved)')
  await ui.unmount()
})
