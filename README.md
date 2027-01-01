# Agenticbrowser

A browser that an AI model drives to carry out a task, using a local (Ollama) or OpenAI-compatible model. It asks for your approval before visiting, clicking, typing or going back, and never types passwords.

## Install
    pip install -r requirements.txt
    python3 -m playwright install chromium

## Run
    python3 browser.py "your task" --start https://example.com --model MODEL

`python3 browser.py -h` lists the options. Online providers read `OPENAI_API_KEY`, and page text is sent to them.

## Limits
Early version: read each request before approving it, and avoid signed-in or payment pages. Tests (`python3 -m unittest`) use scripted replies, not a real model.
