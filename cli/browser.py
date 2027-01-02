#!/usr/bin/env python3
"""Agentic browser: give it a task, watch every step, approve or stop."""
import argparse
import sys

from agent import AgentError, ModelError, check_url, ollama_model, openai_model, run

INSTALL = "Install first: python -m pip install -r requirements.txt && python -m playwright install chromium"


def approve(_description):
    while True:
        try:
            reply = input("   Allow? [y]es / [n]o / [s]top: ").strip().lower()
        except EOFError:
            return "stop"
        if reply in ("y", "yes"):
            return True
        if reply in ("n", "no"):
            return False
        if reply in ("s", "stop"):
            return "stop"


def main(argv=None):
    p = argparse.ArgumentParser(description="A browser that acts only with your approval.")
    p.add_argument("task")
    p.add_argument("--start", default="https://duckduckgo.com", help="first page (default: %(default)s)")
    p.add_argument("--provider", choices=("ollama", "openai"), default="ollama",
                   help="ollama = offline on this computer; openai = online OpenAI-compatible service")
    p.add_argument("--model", required=True)
    p.add_argument("--base-url", help="address of the model service")
    p.add_argument("--allow-site", action="append", default=[], help="limit browsing to this domain (repeatable)")
    p.add_argument("--max-steps", type=int, default=20)
    p.add_argument("--think", action="store_true", help="let an Ollama thinking model reason first (slower)")
    p.add_argument("--headless", action="store_true", help="do not show the browser window")
    args = p.parse_args(argv)
    try:
        start = args.start if "://" in args.start else "https://" + args.start
        check_url(start, args.allow_site)
        try:
            from playwright.sync_api import Error, sync_playwright
        except ImportError:
            print(INSTALL, file=sys.stderr)
            return 1
        extra = {"base_url": args.base_url} if args.base_url else {}
        if args.provider == "ollama":
            model = ollama_model(args.model, *extra.values(), think=args.think)
        else:
            model = openai_model(args.model, *extra.values())
        try:
            with sync_playwright() as pw:
                browser = pw.chromium.launch(headless=args.headless)
                page = browser.new_context(accept_downloads=False).new_page()
                page.goto(start, wait_until="domcontentloaded")
                answer = run(page, args.task, model, approve, max_steps=args.max_steps, allowed=args.allow_site)
                print("\nAnswer:", answer if answer is not None else "(no answer)")
                if not args.headless and sys.stdin.isatty():
                    input("\nPress Enter to close the browser. ")
                browser.close()
            return 0 if answer is not None else 1
        except Error as exc:
            first = str(exc).splitlines()[0]
            print(INSTALL if "Executable doesn't exist" in str(exc) else f"Browser problem: {first}", file=sys.stderr)
    except (AgentError, ModelError) as exc:
        print(exc, file=sys.stderr)
    except (KeyboardInterrupt, EOFError):
        print("\nStopped.", file=sys.stderr)
    return 1


if __name__ == "__main__":
    sys.exit(main())
