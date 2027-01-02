# Agenticbrowser

A web browser with an AI assistant that runs on your own computer, through [Ollama](https://ollama.com). It comes in two forms:

- **Agentic Browser**, a desktop app in `app/` (described first)
- a command-line version in Python, for single tasks ([below](#command-line-version))

## Desktop app
It has tabs, an address bar with search and suggestions, bookmarks, history, downloads, find in page, zoom and dark mode. Open the assistant with Cmd+J (Ctrl+J on other systems):

- **Ask** answers questions about the page you are on.
- **Do a task** works in the browser for you. It asks before it clicks, types or opens a page. "Allow all simple steps" covers links, back, filling fields and lists on the same site; buttons and sending forms always ask.

### Make the app
You need [Node.js](https://nodejs.org) 22.12 or newer, and Ollama with a model, such as `ollama pull gemma4:26b` (24 GB of memory) or `ollama pull qwen3:8b` (less memory).

    cd app
    npm install
    npm start              # try it
    npm run package        # makes the app in app/dist

On a Mac, drag `Agentic Browser.app` from `app/dist` to Applications. If `npm start` says Electron is not installed, run `node node_modules/electron/install.js` once.

The app is signed only for the Mac it was made on. Make it again on another computer instead of copying it. It has been tested only on a Mac with Apple silicon.

### Privacy
- The assistant uses only models on this computer. Ollama's cloud models are not offered.
- Passwords, security codes and card fields are never filled in by the assistant, and their contents are not given to the model.
- Bookmarks, history and open tabs stay in a file on this computer. Websites and your search engine still see what you visit, as in any browser.

### Limits
- AI models make mistakes. Read each request before allowing it, and check important answers.
- No Chrome extensions, password manager or sync. Some sites, Google among them, may refuse sign-in.
- It cannot solve CAPTCHAs. Search engines may block a connection after many searches; choose another one under the assistant.

### Tests
    cd app && npm test

They drive the real app with scripted model replies.

## Command-line version
The model drives a browser window to carry out one task, using Ollama or an OpenAI-compatible service. It asks for your approval before visiting, clicking, typing, choosing from a list or going back, and never types passwords, security codes or card details.

### Install
You need Python 3.10 or newer and, for offline use, [Ollama](https://ollama.com).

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
    python -m unittest

They use a real browser with scripted replies, not a real model.
