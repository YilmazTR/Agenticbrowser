import json
import unittest

import agent

HOME = """<title>Shop</title><input type=password aria-label=Secret><input aria-label=Search id=q>
<button onclick="document.body.insertAdjacentHTML('beforeend','<p>Found: '+q.value+'</p>')">Go</button>"""


def scripted(*actions):
    queue = [json.dumps(a) if isinstance(a, dict) else a for a in actions]
    return lambda _messages: queue.pop(0)


class Parsing(unittest.TestCase):
    def test_rejects_unsafe_or_broken_replies(self):
        for bad in ("hello", '{"action":"rm"}', '{"action":"click"}', '{"action":"goto","url":"file:///etc/passwd"}'):
            with self.assertRaises(agent.AgentError):
                agent.parse_action(bad)
        with self.assertRaises(agent.AgentError):
            agent.check_url("https://evil-example.com", ["example.com"])
        agent.check_url("https://www.example.com", ["example.com"])


class WithBrowser(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        try:
            from playwright.sync_api import sync_playwright
            cls.pw = sync_playwright().start()
            cls.browser = cls.pw.chromium.launch()
        except Exception as exc:
            raise unittest.SkipTest(f"browser not installed: {exc}") from None

    @classmethod
    def tearDownClass(cls):
        cls.browser.close()
        cls.pw.stop()

    def setUp(self):
        self.page = self.browser.new_page()
        self.page.set_content(HOME)
        self.log = []

    def test_types_clicks_and_answers(self):
        model = scripted({"action": "type", "id": 2, "text": "tea"}, {"action": "click", "id": 3},
                         {"action": "done", "text": "found it"})
        self.assertEqual(agent.run(self.page, "find tea", model, lambda _d: True, self.log.append), "found it")
        self.assertIn("Found: tea", self.page.inner_text("body"))

    def test_password_refusal_and_stop(self):
        model = scripted({"action": "type", "id": 1, "text": "x"}, {"action": "click", "id": 3})
        answers = iter([True, "stop"])
        self.assertIsNone(agent.run(self.page, "t", model, lambda _d: next(answers), self.log.append))
        self.assertEqual(self.page.input_value("input[type=password]"), "")
        self.assertTrue(any("password" in line for line in self.log))

    def test_refused_action_does_nothing(self):
        model = scripted({"action": "click", "id": 3}, {"action": "done", "text": "ok"})
        agent.run(self.page, "t", model, lambda _d: False, self.log.append)
        self.assertNotIn("Found:", self.page.inner_text("body"))


if __name__ == "__main__":
    unittest.main()
