# Roadmap

What has been done and what comes next. Dates are left out on purpose: items move up when they are ready or when people ask for them. To suggest something, [open an issue](https://github.com/YilmazTR/Agenticbrowser/issues/new/choose).

## Principles
1. The AI runs on your computer. Page text is never sent to an online AI service by the desktop app.
2. You stay in charge. The assistant asks before it acts, and never fills in passwords, security codes or card details.
3. Every feature is tested in the real app before it is released.

## Done

### 1.0 A working browser
- [x] Tabs, address bar with search, bookmarks, history, downloads, find in page, zoom, dark mode
- [x] Assistant that answers questions about a page and carries out tasks with approval
- [x] Local models through Ollama

### 1.1 Everyday use
- [x] **Foundations:** code split into small modules, checked settings storage, recovery from damaged files, code checks, automated tests on macOS, Windows and Linux
- [x] **Browsing:** settings page, searchable history, bookmark import and export, private tabs, full menus, "Not secure" label
- [x] **Assistant:** saved conversations, shortcuts, questions about all open tabs, better reading of long pages
- [x] **Safety:** the packaged app cannot be started as a debugging or Node.js tool, and loads only its own packaged code
- [x] **Project:** roadmap, changelog, contribution and security guides, issue forms

### 1.2 Research and privacy
- [x] Select up to eight loaded pages for a question and reject stale selections.
- [x] Display page context and coverage, with copy and Markdown export.
- [x] Search saved conversations by question, answer or source.
- [x] Separate private and normal assistant sessions. Bind long reads to the original document.

### 1.3 Browsing and responsiveness
- [x] Search, pin, mute and reopen tabs from a vertical sidebar.
- [x] Count matches and move both ways through a page.
- [x] Batch tab restoration, reuse tab controls and benchmark local search and layout operations.

## Planned

### Easy to install
- [ ] Signed and notarized Mac download (needs a paid Apple Developer account)
- [ ] Windows and Linux installers
- [ ] Automatic updates (needs signed downloads first)

### More private, more languages
- [ ] Turkish interface
- [ ] Tracker and ad blocking
- [ ] Per-site permissions page

### 1.4 A more capable assistant
- [ ] Read PDF files
- [ ] Understand images with models that can see
- [ ] Tasks that work across several tabs
- [ ] A published set of test tasks for comparing models

### Later
- [ ] Named tab groups and saved workspaces
- [ ] Filling in passwords from the system's password store
- [ ] Support for some Chrome extensions

## Not planned
- Solving CAPTCHAs or getting around a site's blocks
- Acting without approval on purchases, messages or other steps that are hard to undo
