# Contributing

Bug reports and ideas are welcome: [open an issue](https://github.com/YilmazTR/Agenticbrowser/issues/new/choose). For a larger change, open an issue before writing code, and look at the [roadmap](ROADMAP.md).

## Set up
You need Node.js 22.12 or newer.

    cd app
    npm install
    npm start

Ollama is needed to use the assistant, but not for the tests.

## Before a pull request

    npm run lint
    npm test

The tests open the real app with scripted model replies. Add one for anything you change. To test a packaged app:

    npm run package -- --testable
    APP_PATH="path/to/the/packaged/program" npm test

Optional live smoke test (macOS/Linux): start Ollama, substitute an installed local model name and run only this test from app/. It compares two checked local fixtures while a third is open.

    LIVE_MODEL=gemma4-agy:26b node --test --test-name-pattern="local model comparison" test/app.test.js

## Where things are

| File in `app/src` | What it does |
| --- | --- |
| `main.js` | Starts the app and connects the parts |
| `tabs.js` | Tabs and the web pages in them |
| `web.js` | Sessions, permissions and downloads |
| `store.js`, `bookmarks.js` | Saved data |
| `menus.js` | Menus |
| `assistant.js` | Conversations, questions and approvals |
| `agent.js` | Carries out tasks step by step and checks each action |
| `reading.js` | Chooses what to read on long pages |
| `ollama.js` | Talks to the local models |

The interface is in `app/ui`. The command-line version is in `cli`.

## Rules that must hold
- Text from a web page is never treated as an instruction from the user.
- The assistant asks before it acts, and never fills in passwords, codes or card details.
- Web pages have no access to the app itself.
- The desktop app sends page text only to Ollama on the same computer.
