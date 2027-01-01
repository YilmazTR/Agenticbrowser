#!/usr/bin/env python3
"""Agentic browser: give it a task, watch every step, approve or stop."""
import argparse
import sys

from agent import AgentError, check_url, ollama_model, openai_model, run


def approve(_description):
    reply = input("   Allow? [y]es / [n]o / [s]top: ").strip().lower()
    return "stop" if reply.startswith("s") else reply.startswith("y")


def main(argv=None):
    p = argparse.ArgumentParser(description="A browser that acts only with your approval.")
    p.add_argument("task")
    p.add_argument("--start", default="https://duckduckgo.com")
    p.add_argument("--provider", choices=("ollama", "openai"), default="ollama",
                   help="ollama = offline on this computer; openai = online OpenAI-compatible service")
    p.add_argument("--model", required=True)
    p.add_argument("--base-url", help="address of the model service")
    p.add_argument("--allow-site", action="append", default=[], help="limit browsing to this domain (repeatable)")
    p.add_argument("--max-steps", type=int, default=12)
    args = p.parse_args(argv)
    try:
        check_url(args.start, args.allow_site)
        make = ollama_model if args.provider == "ollama" else openai_model
        model = make(args.model, args.base_url) if args.base_url else make(args.model)
        from playwright.sync_api import sync_playwright
        with sync_playwright() as pw:
            browser = pw.chromium.launch(headless=False)
            page = browser.new_page()
            page.goto(args.start)
            answer = run(page, args.task, model, approve, max_steps=args.max_steps, allowed=args.allow_site)
            print("\nAnswer:", answer if answer is not None else "(no answer)")
            browser.close()
        return 0
    except ImportError:
        print("Install first: pip install -r requirements.txt && playwright install chromium", file=sys.stderr)
    except (AgentError, KeyboardInterrupt) as exc:
        print(exc or "Stopped.", file=sys.stderr)
    return 1


if __name__ == "__main__":
    sys.exit(main())
