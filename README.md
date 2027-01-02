# Agenticbrowser

A browser that an AI model drives to carry out a task, using a local (Ollama) or OpenAI-compatible model. It asks for your approval before visiting, clicking, typing, choosing from a list or going back, and never types passwords, security codes or card details.

## Install
You need Python 3.10 or newer and, for offline use, [Ollama](https://ollama.com).

    python3 -m venv .venv
    source .venv/bin/activate        # Windows: .venv\Scripts\activate
    python -m pip install -r requirements.txt
    python -m playwright install chromium
    ollama pull qwen2.5:14b

## Run
    python browser.py "find the year Halifax was founded" --start https://en.wikipedia.org --model qwen2.5:14b

Answer each request with `y`, `n` or `s` (stop). Useful options (`python browser.py -h` lists them all):

- `--allow-site wikipedia.org` keeps the browser on that site, including links, redirects and new tabs
- `--max-steps 30` allows longer tasks
- `--think` lets a thinking model reason first (slower)
- `--headless` hides the browser window

For an online service, set `OPENAI_API_KEY` and add `--provider openai`. Page text is then sent to that service. `--base-url` selects another compatible service; one running on this computer needs no key.

## Choosing a model
The model makes the decisions, so a stronger one works better. In a small trial of five short tasks, `qwen2.5:14b`, `gemma4:26b` (with a longer context) and `qwen3:8b` completed all five; `qwen2.5:7b` and `llama3.1:8b` each missed one.

## How it works
- `observe.js` turns the page, including embedded frames, into text with numbered controls. Long pages are shown in parts.
- `models.py` talks to the model, which may only choose actions that are possible on the current page.
- `agent.py` checks each action, asks you, and carries it out. If the page changes after you approve, nothing is clicked.
- Numbers in an answer that were not on any visited page are questioned once, then flagged for you to check.

## Limits
- AI models make mistakes. Read each request before approving it, and check important answers.
- Avoid signed-in and payment pages. Web pages can contain text written to mislead the model.
- It cannot solve CAPTCHAs, upload or download files, or understand pages made only of images. "Are you sure?" boxes are always declined.

## Tests
    python -m unittest

They use a real browser with scripted replies, not a real model.
