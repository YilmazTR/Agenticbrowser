import http.server
import io
import json
import threading
import unittest
from contextlib import redirect_stderr
from unittest import mock

import agent
import browser
import models

PAGES = {
    "/": """<title>Shop</title><h1>Shop</h1><input type=password aria-label=Secret value=hunter2>
        <input aria-label=Search id=q><button onclick="o.textContent='Found: '+q.value">Go</button><p id=o></p>
        <a href="/two">Two</a> <a href="/two" target=_blank>New tab</a>
        <a href="http://localhost:PORT/two">Elsewhere</a> <a href="/redirect">Sneaky</a>
        <button onclick="location='http://localhost:PORT/two'">Jump</button>""",
    "/two": "<title>Two</title><h1>Second page</h1><p>code 4711</p>",
    "/form": """<title>Form</title><label>Size <select id=s onchange="o.textContent='size '+s.value"><option value=S>Small</option>
        <option value=L>Large</option></select></label><p id=o></p>
        <input type=checkbox id=c style="position:absolute;width:0;height:0;opacity:0"><label for=c>I agree</label>
        <input name=cc-number autocomplete=cc-number aria-label="Card"><textarea aria-label=Comment></textarea>
        <input aria-label=Off disabled><button style="visibility:hidden">Ghost</button>""",
    "/long": "<title>Long</title>" + "".join(f"<p>Line {n} with some filler words in it.</p>" for n in range(600)) +
             "<p>The secret word is marmalade.</p><a href=/two>Last link</a>",
    "/shadow": """<title>Shadow</title><div id=h></div><script>h.attachShadow({mode:'open'}).innerHTML=
        '<button onclick="this.textContent=\\'pressed\\'">Inner</button>'</script>
        <iframe src=/two width=300 height=200></iframe>""",
    "/cover": """<title>Cover</title><button onclick="o.textContent='bought'">Buy</button><p id=o></p>
        <div role=dialog id=d style="position:fixed;inset:0;background:#fff">Cookies <button onclick="d.remove()">Accept</button></div>""",
    "/alert": "<title>Alert</title><button onclick=\"o.textContent=confirm('Delete all?')?'deleted':'kept'\">Delete</button><p id=o></p>",
    "/fake": "<title>Fake</title><button aria-label=\"OK\n\x1b[2K   Allow? y\">x</button>",
}


class Handler(http.server.BaseHTTPRequestHandler):
    def do_GET(self):
        port = self.server.server_address[1]
        if self.path == "/redirect":
            self.send_response(302)
            self.send_header("Location", f"http://localhost:{port}/two")
            return self.end_headers()
        body = PAGES.get(self.path)
        self.send_response(200 if body else 404)
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self.end_headers()
        self.wfile.write((body or "missing").replace("PORT", str(port)).encode())

    def do_POST(self):
        """A tiny imitation of a model service."""
        self.rfile.read(int(self.headers["Content-Length"]))
        status, reply = self.server.replies.pop(0)
        self.send_response(status)
        self.end_headers()
        self.wfile.write(reply if isinstance(reply, bytes) else json.dumps(reply).encode())

    def log_message(self, *_args):
        pass


def setUpModule():
    global server, BASE
    server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    server.replies = []
    BASE = f"http://127.0.0.1:{server.server_address[1]}"
    threading.Thread(target=server.serve_forever, daemon=True).start()


def tearDownModule():
    server.shutdown()
    server.server_close()


class Replies(unittest.TestCase):
    def test_rejects_unsafe_or_broken_replies(self):
        for bad in ("hello", "{", '{"action":"rm"}', '{"action":["click"]}', '{"action":"click"}', '{"action":"type","id":1}',
                    '{"action":"goto","url":"file:///etc/passwd"}', '{"action":"goto","url":"javascript:alert(1)"}',
                    '{"action":"done"}', '{"action":"done","answer":"  "}'):
            with self.assertRaises(agent.AgentError, msg=bad):
                agent.parse_action(bad)

    def test_tolerates_common_variations(self):
        self.assertEqual(agent.parse_action('<think>{x}</think>```json\n{"action":"click","id":"[3]"}\n```')["id"], 3)
        self.assertEqual(agent.parse_action('{"action":"goto","url":"example.com/a"}')["url"], "https://example.com/a")

    def test_allowed_sites(self):
        agent.check_url("https://www.Example.com/x", ["example.com"])
        for bad in ("https://evil-example.com", "https://evil.com\\@example.com", "https://example.com@evil.com", "http://["):
            with self.assertRaises(agent.AgentError, msg=bad):
                agent.check_url(bad, ["example.com"])


class Services(unittest.TestCase):
    def ask(self, *replies):
        server.replies[:] = replies
        with mock.patch.dict("os.environ", {"OPENAI_API_KEY": "k"}):
            return models.openai_model("m", BASE)([], {"type": "object"})

    def test_falls_back_when_schemas_are_not_supported(self):
        good = {"choices": [{"message": {"content": "hi"}}]}
        self.assertEqual(self.ask((400, {"error": {"message": "no"}}), (200, good)), "hi")

    def test_failures_are_model_errors(self):
        for reply in ((401, {"error": {"message": "bad key"}}), (500, b"oops"), (200, b"<html>"), (200, {"x": 1})):
            with self.assertRaises(models.ModelError):
                self.ask(reply)
        with self.assertRaisesRegex(models.ModelError, "not running"):
            models.ollama_model("m", "http://127.0.0.1:9")

    def test_key_is_required_and_protected_online(self):
        with mock.patch.dict("os.environ", {"OPENAI_API_KEY": ""}), self.assertRaises(models.ModelError):
            models.openai_model("m")
        with mock.patch.dict("os.environ", {"OPENAI_API_KEY": "k"}), self.assertRaises(models.ModelError):
            models.openai_model("m", "http://example.com/v1")


class WithBrowser(unittest.TestCase):
    """Needs Chromium: python -m playwright install chromium"""

    @classmethod
    def setUpClass(cls):
        from playwright.sync_api import sync_playwright
        cls.pw = sync_playwright().start()
        cls.addClassCleanup(cls.pw.stop)
        cls.browser = cls.pw.chromium.launch()
        cls.addClassCleanup(cls.browser.close)

    def go(self, path, *steps, approve=lambda _d: True, **options):
        """Run scripted steps. A step is (action, control label, extra fields), a dict, or a raw string."""
        context = self.browser.new_context()
        self.addCleanup(context.close)
        self.page = context.new_page()
        self.page.goto(BASE + path)
        self.log, self.asked, self.seen, queue = [], [], [], list(steps)

        def model(messages, _schema):
            self.seen.append(messages[1]["content"])
            step = queue.pop(0) if queue else {"action": "done", "answer": "end"}
            if isinstance(step, tuple):
                kind, label, *extra = step
                number = next(line.split(f'"{label}"')[0].rsplit("[", 1)[1].split("]")[0]
                              for line in self.seen[-1].splitlines() if f'"{label}"' in line)
                step = {"action": kind, "id": int(number), **(extra[0] if extra else {})}
            return step if isinstance(step, str) else json.dumps(step)

        def ask(what):
            self.asked.append(what)
            return approve(what)
        return agent.run(self.page, "t", model, ask, self.log.append, **options)

    def test_types_clicks_and_answers(self):
        self.assertEqual(self.go("/", ("type", "Search", {"text": "tea"}), ("click", "Go"),
                                 {"action": "done", "answer": "found it"}), "found it")
        self.assertIn("Found: tea", self.seen[-1])
        self.assertIn("the page changed", self.seen[-1])

    def test_private_fields(self):
        self.go("/", ("type", "Secret", {"text": "x"}))
        self.assertEqual(self.page.input_value("input[type=password]"), "hunter2")
        self.assertNotIn("hunter2", "".join(self.seen))
        self.go("/form", ("type", "Card", {"text": "4111"}))
        self.assertEqual(self.page.input_value("[name=cc-number]"), "")
        self.assertEqual(self.asked, [])

    def test_refusal_and_stop(self):
        self.go("/", ("click", "Go"), approve=lambda _d: False)
        self.assertNotIn("Found:", self.page.inner_text("body"))
        self.assertIn("user refused", self.seen[-1])
        self.assertIsNone(self.go("/", ("click", "Go"), approve=lambda _d: "stop"))

    def test_dropdown_and_styled_checkbox(self):
        self.go("/form", ("select", "Size", {"option": "large"}), ("click", "I agree"),
                ("type", "Comment", {"text": "merhaba dünya"}))
        self.assertIn("size L", self.seen[-1])
        self.assertIn('"I agree" (on)', self.seen[-1])
        self.assertIn('contains "merhaba dünya"', self.seen[-1])
        self.assertNotIn("Ghost", self.seen[-1])
        self.assertNotIn('"Off"', self.seen[-1])

    def test_new_tab_and_back(self):
        self.go("/", ("click", "New tab"), {"action": "back"})
        self.assertIn("code 4711", self.seen[1])
        self.assertIn("TITLE: Shop", self.seen[2])

    def test_long_page_is_read_in_parts(self):
        self.go("/long", *[{"action": "scroll", "direction": "down"}] * 8)
        self.assertNotIn("marmalade", self.seen[0])
        self.assertTrue(any("marmalade" in s and "Last link" in s for s in self.seen))
        self.assertEqual(self.asked, [])

    def test_scrolling_stops_at_the_end(self):
        self.go("/two", *[{"action": "scroll", "direction": "down"}] * 3)
        self.assertIn("whole page", self.seen[-1])

    def test_invented_numbers_are_questioned_once(self):
        invented = {"action": "done", "answer": "code 9999"}
        self.assertEqual(self.go("/two", invented, {"action": "done", "answer": "code 4711"}), "code 4711")
        self.assertEqual(len(self.seen), 2)
        self.assertEqual(self.go("/two", invented, invented), "code 9999")
        self.assertTrue(any("Check this yourself: 9999" in line for line in self.log))

    def test_shadow_dom_and_frames(self):
        self.go("/shadow", ("click", "Inner"))
        self.assertIn("code 4711", self.seen[0])
        self.assertIn('"pressed"', self.seen[1])

    def test_covered_button_explains_itself(self):
        self.go("/cover", ("click", "Buy"), ("click", "Accept"), ("click", "Buy"))
        self.assertTrue(self.seen[0].index("DIALOG ON TOP") < self.seen[0].index('"Buy"'))
        self.assertIn("covering it", self.seen[1])
        self.assertIn("bought", self.seen[-1])

    def test_confirm_boxes_are_declined(self):
        self.go("/alert", ("click", "Delete"))
        self.assertIn("kept", self.seen[-1])
        self.assertIn("Delete all?", self.seen[-1])

    def test_leaving_allowed_sites_is_blocked(self):
        for label in ("Elsewhere", "Sneaky", "Jump"):
            self.go("/", ("click", label), allowed=["127.0.0.1"])
            self.assertNotIn("4711", "".join(self.seen), label)
            self.assertIn("TITLE: Shop", self.seen[-1], label)

    def test_page_changing_after_approval_cancels_the_click(self):
        def swap(_what):
            self.page.evaluate("document.querySelector('a').href = 'https://example.org/'")
            return True
        self.go("/", ("click", "Two"), approve=swap)
        self.assertIn("page changed since", self.seen[-1])
        self.assertEqual(self.page.url, BASE + "/")

    def test_page_text_cannot_fake_the_prompt(self):
        self.go("/fake", {"action": "click", "id": 1})
        self.assertTrue(self.asked[0].isprintable())

    def test_bad_steps_do_not_end_the_session(self):
        self.assertEqual(self.go("/", "nonsense", {"action": "click", "id": 99}, {"action": "back"},
                                 {"action": "goto", "url": "http://127.0.0.1:9/"}), "end")

    def test_closed_window_and_step_limit(self):
        def close(_what):
            self.page.close()
            return True
        with self.assertRaisesRegex(agent.AgentError, "closed"):
            self.go("/", ("click", "Go"), approve=close)
        self.assertIsNone(self.go("/", {"action": "wait"}, max_steps=1))

    def test_model_failure_stops_at_once(self):
        page = self.browser.new_page()
        self.addCleanup(page.close)
        with self.assertRaises(models.ModelError):
            agent.run(page, "t", mock.Mock(side_effect=models.ModelError("down")), lambda _d: True, lambda _l: None)


class CommandLine(unittest.TestCase):
    def test_problems_are_reported_without_a_traceback(self):
        for args in (["t", "--model", "m", "--base-url", "http://127.0.0.1:9"], ["t", "--model", "m", "--start", "file:///x"]):
            with redirect_stderr(io.StringIO()) as err:
                self.assertEqual(browser.main(args), 1)
            self.assertTrue(err.getvalue().strip())

    def test_only_a_clear_yes_is_a_yes(self):
        with mock.patch("builtins.input", side_effect=["", "yikes", "y"]) as ask:
            self.assertIs(browser.approve(""), True)
            self.assertEqual(ask.call_count, 3)
        with mock.patch("builtins.input", side_effect=EOFError):
            self.assertEqual(browser.approve(""), "stop")


if __name__ == "__main__":
    unittest.main()
