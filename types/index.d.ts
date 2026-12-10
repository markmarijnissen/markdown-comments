// The comments pane's state (hooks/register.tsx): the Markdown file it shows, that file's threads (as core/comments.ts
// parses them: keep the two the same; a contract can't import), and whether resolved threads are shown.
export type PaneReply = { author: string; date?: string; text: string; html?: string }
export type PaneThread = { id: string; resolved: boolean; selection: string; replies: PaneReply[] }
export type PaneFile = { path: string; threads: PaneThread[]; error?: string } | null

declare module 'claude-code' {
  interface PluginState {
    'markdown-comments': {
      file: Shaped<PaneFile>
      showResolved: Shaped<boolean>
    }
  }
}
