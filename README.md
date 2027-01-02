# Agentic Browser

[![Checks](https://github.com/YilmazTR/Agenticbrowser/actions/workflows/checks.yml/badge.svg)](https://github.com/YilmazTR/Agenticbrowser/actions/workflows/checks.yml)

A desktop web browser with an AI assistant that runs on your own computer, through [Ollama](https://ollama.com). It answers questions about the pages you read and carries out tasks for you, asking before each step.

![A question about a Wikipedia page, answered in the side panel](docs/ask.png)

[Roadmap](ROADMAP.md) · [Changes](CHANGELOG.md) · [Contributing](CONTRIBUTING.md) · [Security](SECURITY.md)

## What it does

### Faster browsing in 1.3

Open the left sidebar with **Cmd+Shift+A** (Ctrl+Shift+A on Windows and Linux). Search by page title or URL, use the up and down arrows to choose a result, then press Enter. Escape closes the sidebar.

- **Pin** a page to list it first in the sidebar and protect it from “Close Other Tabs” and “Close Tabs to the Right”. You can still close it directly.
- **Mute** an individual tab. Both pin and mute settings follow ordinary web tabs when restoring the last session.
- **Recently closed** lists the last 20 ordinary pages closed in this session. Pick one to reopen it. Private pages never enter this list.

![Tab sidebar with Istanbul pinned, Ankara muted, Antalya active, and Cappadocia available to reopen](docs/tab-sidebar.png)

**Find in Page** (Cmd+F or Ctrl+F) highlights matches and shows your position in the results. Press Enter to move forward or Shift+Enter to go back. Turn on **Match case** to distinguish “May” from “may”.

![Find in Page highlighting Istanbul with a count of 1 of 582, Match case, Previous, and Next controls](docs/find-in-page.png)

Pages shown: [Antalya](https://en.wikipedia.org/wiki/Antalya) and [Istanbul](https://en.wikipedia.org/wiki/Istanbul) by Wikipedia contributors ([CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/)). Images have their own credits on Wikipedia.

The tab strip reuses unchanged controls, background tabs restore in a batch, and address suggestions stop at eight unique results. Run `node build/bench.js` from `app/` to measure local search work and simulated view calls, not network speed.

**Ask.** Read one page, compare selected tabs, use all loaded tabs (up to eight), or choose No page. On long pages the assistant picks relevant passages. “Read the whole page” processes up to 12 sections of extracted text and reports when the page exceeds this limit.

### Compare specific pages in 1.2

1. Open the articles you want to compare. Start a new chat if you do not want earlier answers included.
2. In **Ask**, switch **This page** to **Choose tabs**. Check up to eight pages. A page that navigates or reloads must be selected again.
3. Ask a question such as “Where do these authors disagree? Name each article and flag missing evidence.”
4. Expand **Page context** to check titles, addresses and how much extracted text was selected. Copy the list or save the chat as Markdown. This is a record of inputs, not a fact check or a citation for each claim.

The list omits URL queries and fragments, so it may not identify a unique page. Page titles, paths and model answers can still contain sensitive information. Choosing tabs controls newly read pages, not earlier messages or text you explicitly quote.

**Do a task.** The assistant opens pages, clicks and types for you. It shows each step and waits for your approval. "Allow all simple steps" covers links, back, filling fields and lists on the same site; buttons and sending forms always ask.

![The assistant asks for approval before a step](docs/task.png)

**Shortcuts.** Save requests you use often and run them by typing `/`.

**Conversations** are kept on your computer, so you can search questions, answers and page titles, reopen, continue, copy, save or delete them. You can turn saving off. Switching between private and ordinary tabs stops any active task and clears the assistant panel, including unsent drafts. Saved ordinary chats remain available outside private mode.

**A full browser.** Tabs, private tabs, search from the address bar, searchable history, bookmarks with import and export, downloads, find in page, zoom and dark mode.

![Settings in dark mode](docs/settings-dark.png)

## Install
Build 1.3 from source using the instructions below. The [older 1.2 Apple silicon test package](https://github.com/YilmazTR/Agenticbrowser/releases/tag/v1.2.0-beta.1) is unsigned and not notarized. It does not include the new 1.3 features. For the current build you need:

- [Node.js](https://nodejs.org) 22.12 or newer
- [Ollama](https://ollama.com) with a model, such as `ollama pull gemma4:26b` (24 GB of memory) or `ollama pull qwen3:8b` (less memory)

Then:

    git clone --branch faster-tabs-1.3 https://github.com/YilmazTR/Agenticbrowser.git
    cd Agenticbrowser/app
    npm ci
    node node_modules/electron/install.js
    npm start              # try it
    npm run package        # makes the app in app/dist

On a Mac, drag `Agentic Browser.app` from `app/dist` to Applications. It is signed only for the Mac it was made on, so make it again on another computer instead of copying it. If `npm start` says Electron is not installed, run `node node_modules/electron/install.js` once.

The automated tests run on macOS, Windows and Linux. Everyday use with a real model has been tried only on a Mac with Apple silicon.

## Keyboard

| Keys (Ctrl instead of Cmd on Windows and Linux) | What they do |
| --- | --- |
| Cmd+J | Show or hide the assistant |
| Cmd+Shift+A | Search open and recently closed tabs |
| Cmd+Shift+P | Pin or unpin this tab |
| Cmd+Shift+M | Mute or unmute this tab |
| Cmd+T, Cmd+W, Cmd+Shift+T | New tab, close tab, reopen closed tab |
| Cmd+Shift+N | New private tab |
| Cmd+L | Address bar |
| Cmd+F | Find in page |
| Cmd+D | Bookmark the page |
| Cmd+Y (Ctrl+H) | History |
| Cmd+1 to Cmd+8, Cmd+9 | Go to a tab, go to the last tab |
| Cmd+, | Settings |

## Privacy
- The desktop app rejects redirects from Ollama. If you set `AGENTIC_OLLAMA_URL`, use the direct HTTP or HTTPS endpoint on localhost, 127.0.0.1 or [::1].
- The assistant uses only models on this computer. Ollama's cloud models are not offered.
- Passwords, security codes and card fields are never filled in by the assistant, and their contents are not given to the model.
- Bookmarks, history, open tabs and conversations stay in files on this computer. Private tabs are not saved.
- Websites and your search engine still see what you visit, as in any browser.

## Recovering saved data
If a JSON file cannot be parsed, the app preserves a recovery copy with the suffix `.damaged` before saving fresh data. If that copy already exists or the file cannot be read, a startup warning identifies which data will not be saved. Back up both files before attempting repairs. Recovery copies can contain private information and are not removed by Clear browsing data.

## Limits
- AI models make mistakes. Read each request before allowing it, and check important answers.
- No Chrome extensions, password manager or sync. Some sites, Google among them, may refuse sign-in.
- It cannot solve CAPTCHAs. Search engines may block a connection after many searches; you can choose another one in Settings.

## Command-line version
Found in `cli/`. The model drives a browser window to carry out one task, using Ollama or an OpenAI-compatible service. It asks for your approval before visiting, clicking, typing, choosing from a list or going back, and never types passwords, security codes or card details.

### Install
You need Python 3.10 or newer and, for offline use, [Ollama](https://ollama.com).

    cd cli
    python3 -m venv .venv
    source .venv/bin/activate        # Windows: .venv\Scripts\activate
    python -m pip install -r requirements.txt
    python -m playwright install chromium
    ollama pull qwen2.5:14b

### Run
    python browser.py "find the year Halifax was founded" --start https://en.wikipedia.org --model qwen2.5:14b

Answer each request with `y`, `n` or `s` (stop). Useful options (`python browser.py -h` lists them all):

- `--allow-site wikipedia.org` keeps the browser on that site, including links, redirects and new tabs
- `--max-steps 30` allows longer tasks
- `--think` lets a thinking model reason first (slower)
- `--headless` hides the browser window

For an online service, set `OPENAI_API_KEY` and add `--provider openai`. Page text is then sent to that service. `--base-url` selects another compatible service; one running on this computer needs no key.

### Choosing a model
The model makes the decisions, so a stronger one works better. In a small trial of five short tasks, `qwen2.5:14b`, `gemma4:26b` (with a longer context) and `qwen3:8b` completed all five; `qwen2.5:7b` and `llama3.1:8b` each missed one.

### How it works
- `observe.js` turns the page, including embedded frames, into text with numbered controls. Long pages are shown in parts.
- `models.py` talks to the model, which may only choose actions that are possible on the current page.
- `agent.py` checks each action, asks you, and carries it out. If the page changes after you approve, nothing is clicked.
- Numbers in an answer that were not on any visited page are questioned once, then flagged for you to check.

### Limits
- AI models make mistakes. Read each request before approving it, and check important answers.
- Avoid signed-in and payment pages. Web pages can contain text written to mislead the model.
- It cannot solve CAPTCHAs, upload or download files, or understand pages made only of images. "Are you sure?" boxes are always declined.

### Tests
    cd cli && python -m unittest

They use a real browser with scripted replies, not a real model.

## License
[MIT](LICENSE)
