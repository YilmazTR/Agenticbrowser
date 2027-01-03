# Changelog

## [1.3.1 (public test build)](https://github.com/YilmazTR/Agenticbrowser/releases/tag/v1.3.1-beta.1)

- Keep usable history, bookmarks and shortcuts when some saved entries are malformed.
- Preserve existing recovery copies and warn if an affected data file cannot safely be saved.
- Require a direct local HTTP or HTTPS endpoint for Ollama and reject redirects.
- Preserve unrelated release files when packaging fails and update the packaging dependency override.

## 1.3.0 (public test build)

- Added a searchable sidebar, pinned tabs, per-tab muting and selective reopening of the last 20 ordinary pages closed this session.
- Bulk close commands skip pinned tabs and tabs in the other privacy mode.
- Added live match counts, backward navigation and case-sensitive page search.
- Reduced repeated native view updates, tab strip reconstruction and session restore work. Local suggestions and history search now stop at their result limits.

## 1.2.0

- Ask about selected tabs without reading every open page. Reloads and navigations invalidate the selection.
- Inspect page inputs and sampled text coverage, copy the list, and retain it in saved chats and Markdown exports.
- Search conversations by question, answer, page title or address.
- Switching privacy modes stops the current task and clears chat, draft, quote and selections. Private mode cannot reopen the ordinary chat list.
- A long-page follow-up now checks the original document before reading.

## 1.1.0

### Added
- Settings page: search engine, startup, appearance, downloads, saved conversations
- History page with search, and deletion of single entries
- Bookmarks page with search, rename, and import and export in the format other browsers use
- Private tabs, kept apart from normal tabs and never saved
- Saved conversations that can be reopened, continued, copied and deleted
- Shortcuts: save a request and run it by typing `/`
- Questions about all open tabs at once
- "Read the whole page" for long pages
- "Not secure" label, and full menus for the app, tabs and pages
- Automated checks on macOS, Windows and Linux

### Changed
- On long pages the assistant reads the passages that fit the question, instead of only the beginning
- The search engine choice moved from the assistant panel to Settings
- The command-line version moved to `cli/`

### Security
- The packaged app can no longer be started as a Node.js or debugging tool, and loads only its packaged code

## 1.0.0
- First desktop app: a browser with an assistant that uses local models through Ollama
- The command-line version was repaired: it asks for approval, keeps to allowed sites and has tests
