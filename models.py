"""Connections to the AI model: Ollama on this computer, or an OpenAI-compatible service."""
import http.client
import json
import os
import urllib.error
import urllib.parse
import urllib.request

TIMEOUT = 300


class ModelError(Exception):
    """The model service cannot be used. Retrying the same step will not help."""


def _request(url, body=None, headers=None, timeout=TIMEOUT):
    """Return (status, decoded JSON). Network trouble becomes a ModelError."""
    data = None if body is None else json.dumps(body).encode()
    req = urllib.request.Request(url, data=data, headers={"Content-Type": "application/json", **(headers or {})})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as res:
            return res.status, json.load(res)
    except urllib.error.HTTPError as exc:
        with exc:
            raw = exc.read().decode(errors="replace")
        try:
            detail = json.loads(raw)["error"]
            detail = detail.get("message", detail) if isinstance(detail, dict) else detail
        except (ValueError, KeyError, TypeError):
            detail = raw[:200] or exc.reason
        return exc.code, {"error": str(detail)}
    except ValueError:
        raise ModelError(f"{url} did not answer like a model service.") from None
    except (urllib.error.URLError, http.client.HTTPException, OSError) as exc:
        raise ModelError(f"No answer from {url}: {getattr(exc, 'reason', exc)}") from None


def _text(getter, res):
    try:
        return getter(res) or ""
    except (KeyError, IndexError, TypeError):
        raise ModelError("The model service sent a reply in an unexpected format.") from None


def ollama_model(name, host="http://127.0.0.1:11434", think=False):
    """A model running on this computer. Checks that Ollama is up and the model is installed."""
    host = host.rstrip("/")
    try:
        status, tags = _request(host + "/api/tags", timeout=10)
    except ModelError:
        raise ModelError(f"Ollama is not running at {host}. Open the Ollama app or run: ollama serve") from None
    if status != 200:
        raise ModelError(f"Ollama at {host} answered with error {status}: {tags.get('error')}")
    installed = [m["name"] for m in tags.get("models", [])]
    if name not in installed and f"{name}:latest" not in installed:
        raise ModelError(f"Model '{name}' is not installed. Run: ollama pull {name}\n"
                         f"Installed: {', '.join(installed) or 'none'}")

    def ask(messages, schema=None):
        options = {"temperature": 0, "num_ctx": 16384 if think else 8192, "num_predict": 6000 if think else 900}
        status, res = _request(host + "/api/chat", {"model": name, "messages": messages, "stream": False, "think": think,
                                                    "format": schema or "json", "options": options})
        if status != 200:
            raise ModelError(f"Ollama error {status}: {res['error']}")
        return _text(lambda r: r["message"]["content"], res)
    return ask


def openai_model(name, base="https://api.openai.com/v1"):
    """Any OpenAI-compatible service. The key comes from OPENAI_API_KEY; servers on this computer need none."""
    parts = urllib.parse.urlparse(base)
    local = parts.hostname in ("localhost", "127.0.0.1", "::1")
    key = os.environ.get("OPENAI_API_KEY", "")
    if not key and not local:
        raise ModelError("Set the OPENAI_API_KEY environment variable first.")
    if parts.scheme != "https" and not local:
        raise ModelError("Use an https address for an online service, so your key is not sent unprotected.")
    headers = {"Authorization": "Bearer " + key} if key else {}
    formats = ["schema", "json", "none"]  # services differ in what they support; fall back once and remember

    def ask(messages, schema=None):
        while True:
            body = {"model": name, "messages": messages}
            if formats[0] == "schema" and schema:
                body["response_format"] = {"type": "json_schema", "json_schema": {"name": "action", "schema": schema}}
            elif formats[0] != "none":
                body["response_format"] = {"type": "json_object"}
            status, res = _request(base.rstrip("/") + "/chat/completions", body, headers)
            if status in (400, 422) and len(formats) > 1:
                formats.pop(0)
                continue
            if status != 200:
                raise ModelError(f"The model service answered with error {status}: {res.get('error')}")
            return _text(lambda r: r["choices"][0]["message"]["content"], res)
    return ask
