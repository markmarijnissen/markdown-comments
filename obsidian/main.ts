import {
  App,
  Editor,
  ItemView,
  MarkdownRenderer,
  MarkdownView,
  Menu,
  Modal,
  Notice,
  Plugin,
  PluginSettingTab,
  Setting,
  TFile,
  WorkspaceLeaf,
} from "obsidian";
import { applyEdit, commentDate, parseComments, splitComments, type CommentEdit } from "../core/comments.ts";

const VIEW_TYPE_COMMENTS = "markdown-thread-comments-view";

interface PluginSettings {
  authorName: string;
  showResolved: boolean;
}

const DEFAULT_SETTINGS: PluginSettings = {
  authorName: "User",
  showResolved: false,
};

// the smallest change from the editor's text to next, as one replaceRange: the cursor, scroll and undo stay
function replaceInEditor(editor: Editor, next: string) {
  const text = editor.getValue();
  let from = 0;
  while (from < text.length && from < next.length && text[from] === next[from]) from++;
  let end = 0;
  while (end < text.length - from && end < next.length - from && text[text.length - 1 - end] === next[next.length - 1 - end]) end++;
  editor.replaceRange(next.slice(from, next.length - end), editor.offsetToPos(from), editor.offsetToPos(text.length - end));
}

// a textarea that grows: Ctrl/Cmd+Enter submits, Enter is a new line (a message is markdown)
function submitOnCtrlEnter(textarea: HTMLTextAreaElement, submit: () => void) {
  textarea.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      submit();
    }
  });
}

export default class MarkdownCommentsPlugin extends Plugin {
  settings!: PluginSettings;

  async onload() {
    await this.loadSettings();

    // 1. Register Sidebar View
    this.registerView(
      VIEW_TYPE_COMMENTS,
      (leaf) => new CommentsSidebarView(leaf, this)
    );

    // 2. Ribbon Icon & Commands
    this.addRibbonIcon("message-square", "Open Comments Sidebar", () => {
      this.activateView();
    });

    this.addCommand({
      id: "open-comments-sidebar",
      name: "Open Comments Sidebar",
      callback: () => this.activateView(),
    });

    this.addCommand({
      id: "add-comment",
      name: "Add comment",
      checkCallback: (checking: boolean) => {
        const mdView = this.app.workspace.getActiveViewOfType(MarkdownView);
        if (!mdView || !mdView.file) return false;
        if (!checking) {
          if (mdView.getMode() === "preview") {
            const selectedText = window.getSelection()?.toString() || "";
            this.promptAndAddCommentInPreview(mdView.file, selectedText);
          } else {
            this.promptAndAddComment(mdView.editor);
          }
        }
        return true;
      },
    });

    // Right-click context menu item in Editor (Live Preview & Source)
    this.registerEvent(
      this.app.workspace.on("editor-menu", (menu: Menu, editor: Editor) => {
        menu.addItem((item) => {
          item
            .setTitle("Add comment")
            .setIcon("message-square-plus")
            .onClick(() => {
              this.promptAndAddComment(editor);
            });
        });
      })
    );

    // Right-click context menu item in Reading View
    this.registerDomEvent(document, "contextmenu", (evt: MouseEvent) => {
      const target = evt.target as HTMLElement | null;
      if (!target || !target.closest(".markdown-preview-view")) return;
      if (target.closest("a, button, input")) return;

      const mdView = this.app.workspace.getActiveViewOfType(MarkdownView);
      if (!mdView || !mdView.file || mdView.getMode() !== "preview") return;

      const selectedText = window.getSelection()?.toString() || "";
      const menu = new Menu();

      if (selectedText.trim().length > 0) {
        menu.addItem((item) => {
          item
            .setTitle("Copy")
            .setIcon("copy")
            .onClick(() => {
              navigator.clipboard.writeText(selectedText);
            });
        });
      }

      menu.addItem((item) => {
        item
          .setTitle("Add comment")
          .setIcon("message-square-plus")
          .onClick(() => {
            if (mdView.file) {
              this.promptAndAddCommentInPreview(mdView.file, selectedText);
            }
          });
      });

      evt.preventDefault();
      menu.showAtMouseEvent(evt);
    });

    // 3. Reading View Post-Processor (Strips ## Comments section & unwraps [#cN] links)
    this.registerMarkdownPostProcessor((el, ctx) => {
      const sectionInfo = ctx.getSectionInfo(el);
      if (sectionInfo) {
        const { body, section } = splitComments(sectionInfo.text);
        const first = body.split("\n").length - 1;
        const last = first + section.replace(/\n$/, "").split("\n").length - 1;
        if (section && sectionInfo.lineStart >= first && sectionInfo.lineStart <= last) {
          el.empty();
          el.addClass("mtc-hidden");
          return;
        }
      }

      // Fallback if sectionInfo is unavailable
      const headings = el.querySelectorAll("h2");
      headings.forEach((h2) => {
        if (h2.textContent?.trim().toLowerCase() === "comments") {
          let current: Element | null = h2;
          while (current) {
            const nextEl: Element | null = current.nextElementSibling;
            current.remove();
            current = nextEl;
          }
          if (el.childElementCount === 0) {
            el.addClass("mtc-hidden");
          }
        }
      });

      // Unwrap inline comment links:
      // - [phrase](#c1) -> <span class="mtc-reading-anchor">phrase</span>
      // - [c1](#c1), [#c1](#c1), or [](#c1) -> hidden in Reading View
      const links = el.querySelectorAll("a.internal-link");
      links.forEach((link) => {
        const href = link.getAttribute("href");
        if (href && /^#c\d+$/i.test(href)) {
          const id = href.slice(1).toLowerCase();
          const text = (link.textContent || "").trim();

          if (text === "" || text.toLowerCase() === id || text.toLowerCase() === `#${id}`) {
            link.remove();
            return;
          }

          const span = document.createElement("span");
          span.className = "mtc-reading-anchor";
          span.textContent = link.textContent || "";
          span.dataset.commentId = id;
          span.onclick = () => this.activateView(id);
          link.replaceWith(span);
        }
      });
    });

    // Refresh sidebar when active file or content changes
    this.registerEvent(
      this.app.workspace.on("active-leaf-change", () => this.refreshSidebar())
    );
    this.registerEvent(
      this.app.vault.on("modify", (file) => {
        if (file === this.app.workspace.getActiveFile()) {
          this.refreshSidebar();
        }
      })
    );

    this.addSettingTab(new CommentsSettingTab(this.app, this));
  }

  promptAndAddComment(editor: Editor) {
    const from = editor.getCursor("from");
    const to = editor.getCursor("to");
    const selection = editor.getSelection();

    new AddCommentModal(this.app, selection, async (message) => {
      const done = applyEdit(editor.getValue(), { op: "add", start: from.line, end: to.line, selection: selection || undefined, author: this.author(), message, date: commentDate(new Date()) });
      if (!done.ok) return;
      replaceInEditor(editor, done.text);
      await this.activateView(done.id);
    }).open();
  }

  promptAndAddCommentInPreview(file: TFile, selectedText: string) {
    new AddCommentModal(this.app, selectedText, async (message) => {
      let createdId = "";
      // no lines known in Reading View: the selection is looked for in the whole body (else the link goes at its end)
      await this.app.vault.process(file, (content) => {
        const done = applyEdit(content, { op: "add", start: 0, end: content.split("\n").length, selection: selectedText || undefined, author: this.author(), message, date: commentDate(new Date()) });
        if (!done.ok) return content;
        createdId = done.id;
        return done.text;
      });
      if (createdId) await this.activateView(createdId);
    }).open();
  }

  author() {
    return this.settings.authorName || "User";
  }

  async activateView(focusId?: string) {
    const { workspace } = this.app;
    let leaf = workspace.getLeavesOfType(VIEW_TYPE_COMMENTS)[0];

    if (!leaf) {
      const rightLeaf = workspace.getRightLeaf(false);
      if (rightLeaf) {
        leaf = rightLeaf;
        await leaf.setViewState({ type: VIEW_TYPE_COMMENTS, active: true });
      }
    }

    if (leaf) {
      workspace.revealLeaf(leaf);
      const view = leaf.view as CommentsSidebarView;
      await view.render();
      if (focusId) view.highlightThread(focusId);
    }
  }

  refreshSidebar() {
    const leaves = this.app.workspace.getLeavesOfType(VIEW_TYPE_COMMENTS);
    for (const leaf of leaves) {
      (leaf.view as CommentsSidebarView).render();
    }
  }

  async loadSettings() {
    this.settings = Object.assign({}, DEFAULT_SETTINGS, await this.loadData());
  }

  async saveSettings() {
    await this.saveData(this.settings);
  }
}

class AddCommentModal extends Modal {
  selectedText: string;
  onSubmit: (text: string) => void;

  constructor(app: App, selectedText: string, onSubmit: (text: string) => void) {
    super(app);
    this.selectedText = typeof selectedText === "string" ? selectedText : "";
    this.onSubmit = onSubmit;
  }

  onOpen() {
    const { contentEl } = this;
    contentEl.empty();
    contentEl.addClass("mtc-modal");

    contentEl.createEl("h3", { text: "Add comment" });

    if (this.selectedText.trim()) {
      const preview =
        this.selectedText.length > 120
          ? `${this.selectedText.slice(0, 120)}...`
          : this.selectedText;
      contentEl.createEl("div", {
        text: `"${preview}"`,
        cls: "mtc-quote mtc-modal-quote",
      });
    }

    const textarea = contentEl.createEl("textarea", {
      cls: "mtc-modal-input",
      attr: { placeholder: "Write a comment (markdown; Ctrl+Enter to add)", rows: "6" },
    });

    const actions = contentEl.createEl("div", { cls: "mtc-modal-actions" });
    const cancelBtn = actions.createEl("button", { text: "Cancel" });
    const submitBtn = actions.createEl("button", {
      text: "Add comment",
      cls: "mod-cta",
    });

    const submit = () => {
      const val = textarea.value.trim();
      if (!val) return;
      this.close();
      this.onSubmit(val);
    };

    cancelBtn.onclick = () => this.close();
    submitBtn.onclick = submit;
    submitOnCtrlEnter(textarea, submit);

    setTimeout(() => textarea.focus(), 10);
  }

  onClose() {
    this.contentEl.empty();
  }
}

class CommentsSidebarView extends ItemView {
  plugin: MarkdownCommentsPlugin;

  constructor(leaf: WorkspaceLeaf, plugin: MarkdownCommentsPlugin) {
    super(leaf);
    this.plugin = plugin;
  }

  getViewType(): string {
    return VIEW_TYPE_COMMENTS;
  }

  getDisplayText(): string {
    return "Comments";
  }

  getIcon(): string {
    return "message-square";
  }

  async onOpen() {
    await this.render();
  }

  renderAuthor(container: HTMLElement, author: string) {
    const linkMatch = author.match(/^\[([^\]]+)\]\(([^)]+)\)$/);
    const strong = container.createEl("strong");
    if (linkMatch) {
      const a = strong.createEl("a", {
        text: linkMatch[1],
        attr: { href: linkMatch[2] },
      });
      a.addClass("mtc-author-link");
    } else {
      strong.setText(author);
    }
  }

  async render() {
    const container = this.containerEl.children[1];
    container.empty();
    container.addClass("mtc-sidebar");

    const file = this.app.workspace.getActiveFile();
    if (!file || file.extension !== "md") {
      container.createEl("div", {
        text: "Open a Markdown note to view comments.",
        cls: "mtc-empty",
      });
      return;
    }

    // Header bar with toggle for resolved threads
    const header = container.createEl("div", { cls: "mtc-header" });
    header.createEl("span", { text: "Threads", cls: "mtc-title" });

    const toggleBtn = header.createEl("button", {
      text: this.plugin.settings.showResolved ? "Hide Resolved" : "Show Resolved",
      cls: "mtc-toggle-btn",
    });
    toggleBtn.onclick = async () => {
      this.plugin.settings.showResolved = !this.plugin.settings.showResolved;
      await this.plugin.saveSettings();
      this.render();
    };

    const mdView = this.app.workspace.getActiveViewOfType(MarkdownView);
    const content =
      mdView && mdView.file?.path === file.path
        ? mdView.editor.getValue()
        : await this.app.vault.read(file);

    const allThreads = parseComments(content);
    const visibleThreads = allThreads.filter(
      (t) => this.plugin.settings.showResolved || !t.resolved
    );

    if (visibleThreads.length === 0) {
      container.createEl("div", {
        text: "No comments found.",
        cls: "mtc-empty",
      });
      return;
    }

    for (const thread of visibleThreads) {
      const card = container.createEl("div", {
        cls: `mtc-card ${thread.resolved ? "is-resolved" : ""}`,
      });
      card.dataset.threadId = thread.id;

      // Card Top: Resolve checkbox + ID + Delete button
      const cardTop = card.createEl("div", { cls: "mtc-card-top" });
      const titleLabel = cardTop.createEl("label", { cls: "mtc-title-label" });
      const checkbox = titleLabel.createEl("input", {
        type: "checkbox",
        cls: "mtc-resolve-checkbox",
      });
      checkbox.checked = thread.resolved;
      checkbox.onchange = async () => {
        if (checkbox.checked) {
          await this.edit(file, { op: "resolve", id: thread.id }, `Resolved ${thread.id}`);
        } else {
          await this.edit(file, { op: "unresolve", id: thread.id }, `Reopened ${thread.id}`);
        }
      };

      titleLabel.createEl("span", {
        text: thread.id,
        cls: "mtc-id",
      });

      const deleteBtn = cardTop.createEl("button", {
        text: "×",
        cls: "mtc-delete-btn",
        attr: { title: "Delete comment", "aria-label": "Delete comment" },
      });
      deleteBtn.onclick = () => this.edit(file, { op: "delete", id: thread.id }, `Deleted ${thread.id}`);

      if (thread.selection) {
        card.createEl("div", {
          text: `"${thread.selection}"`,
          cls: "mtc-quote",
        });
      }

      // Messages list
      const msgList = card.createEl("div", { cls: "mtc-messages" });
      thread.replies.forEach((reply, index) => {
        const row = msgList.createEl("div", { cls: "mtc-msg" });
        const head = row.createEl("div", { cls: "mtc-msg-author" });
        this.renderAuthor(head, reply.author);
        if (reply.date) head.createEl("span", { text: reply.date, cls: "mtc-msg-date" });
        if (index > 0) {
          const remove = head.createEl("button", { text: "×", cls: "mtc-unreply-btn", attr: { title: "Remove reply", "aria-label": "Remove reply" } });
          remove.onclick = () => this.edit(file, { op: "unreply", id: thread.id, index });
        }
        // the reply's markdown, rendered as Obsidian renders a note
        const body = row.createEl("div", { cls: "mtc-msg-text markdown-rendered" });
        void MarkdownRenderer.render(this.app, reply.text, body, file.path, this);
      });

      // Reply box (for open threads)
      if (!thread.resolved) {
        const replyRow = card.createEl("div", { cls: "mtc-reply-row" });
        const input = replyRow.createEl("textarea", {
          placeholder: "Reply (markdown; Ctrl+Enter)",
          cls: "mtc-input",
          attr: { rows: "1" },
        });
        const sendBtn = replyRow.createEl("button", {
          text: "Reply",
          cls: "mtc-reply-btn",
        });

        const submit = async () => {
          const val = input.value.trim();
          if (!val) return;
          input.value = "";
          await this.edit(file, { op: "reply", id: thread.id, author: this.plugin.author(), message: val, date: commentDate(new Date()) });
        };

        sendBtn.onclick = submit;
        submitOnCtrlEnter(input, submit);
      }
    }
  }

  highlightThread(id: string) {
    const el = this.containerEl.querySelector(`[data-thread-id="${id}"]`);
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "center" });
      el.addClass("is-highlighted");
      setTimeout(() => el.removeClass("is-highlighted"), 1500);
    }
  }

  // one edit of the file's comments (core/comments applyEdit); the sidebar refreshes on the file's modify event
  async edit(file: TFile, edit: CommentEdit, notice?: string) {
    let failed = "";
    await this.app.vault.process(file, (content) => {
      const done = applyEdit(content, edit);
      if (done.ok) return done.text;
      failed = done.error;
      return content;
    });
    if (failed) new Notice(failed);
    else if (notice) new Notice(notice);
  }
}

class CommentsSettingTab extends PluginSettingTab {
  plugin: MarkdownCommentsPlugin;

  constructor(app: App, plugin: MarkdownCommentsPlugin) {
    super(app, plugin);
    this.plugin = plugin;
  }

  display(): void {
    const { containerEl } = this;
    containerEl.empty();

    new Setting(containerEl)
      .setName("Author Name")
      .setDesc("Prefix used when posting replies from the sidebar.")
      .addText((text) =>
        text
          .setValue(this.plugin.settings.authorName)
          .onChange(async (value) => {
            this.plugin.settings.authorName = value || "User";
            await this.plugin.saveSettings();
          })
      );
  }
}
