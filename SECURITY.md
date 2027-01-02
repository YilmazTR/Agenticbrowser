# Security

## Report a problem
Please do not describe a security problem in a public issue. Use [private reporting](https://github.com/YilmazTR/Agenticbrowser/security/advisories/new). Only the newest version gets fixes.

## How the app protects you
- Web pages run in Chromium's sandbox, without access to the app or to Node.js.
- The assistant can only choose from a fixed list of actions, and each is checked before it runs.
- It asks before acting. Buttons and sending forms always ask, even when simple steps are allowed.
- Passwords, security codes and card fields are never filled in, and their contents are not given to the model.

## What to know
- A web page can contain text written to mislead an AI model. Read each request before allowing it.
- Saved history, bookmarks and conversations are not encrypted by the app. Use your computer's disk encryption.
- The app contains its own copy of Chromium. There are no automatic updates yet, so update and rebuild it regularly.
