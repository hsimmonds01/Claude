"""Tests for the PC hub. Run:  python -m unittest test_hub  (from this folder)."""

import json
import threading
import unittest
import urllib.error
import urllib.parse
import urllib.request

import hub


class FakeClock:
    def __init__(self, t=1_000_000.0):
        self.t = t

    def __call__(self):
        return self.t


class BoardTests(unittest.TestCase):
    def setUp(self):
        self.clock = FakeClock()
        self.board = hub.Board(clock=self.clock)

    def ev(self, name, sid="s1", **extra):
        return self.board.event(dict({"hook_event_name": name, "session_id": sid, "cwd": "C:\\Users\\me\\GitHub\\carthing"}, **extra))

    def states(self):
        return {s["id"]: s["state"] for s in self.board.snapshot()["sessions"]}

    def test_lifecycle(self):
        self.ev("UserPromptSubmit")
        self.assertEqual(self.states(), {"s1": "working"})
        self.ev("Notification", message="Claude needs your permission to use Bash")
        snap = self.board.snapshot()["sessions"][0]
        self.assertEqual(snap["state"], "needs_you")
        self.assertEqual(snap["message"], "Claude needs your permission to use Bash")
        self.ev("PostToolUse")  # you approved; it carried on
        self.assertEqual(self.states(), {"s1": "working"})
        self.assertEqual(self.board.snapshot()["sessions"][0]["message"], "")
        self.ev("Stop")
        self.assertEqual(self.states(), {"s1": "done"})
        self.ev("SessionEnd")
        self.assertEqual(self.states(), {})

    def test_project_from_windows_and_unix_paths(self):
        self.ev("UserPromptSubmit")
        self.assertEqual(self.board.snapshot()["sessions"][0]["project"], "carthing")
        self.board.event({"hook_event_name": "Stop", "session_id": "s2", "cwd": "/home/u/dock-alerter/"})
        names = {s["id"]: s["project"] for s in self.board.snapshot()["sessions"]}
        self.assertEqual(names["s2"], "dock-alerter")

    def test_untracked_events_ignored(self):
        self.assertIsNone(self.ev("PreCompact"))
        self.assertEqual(self.states(), {})

    def test_ack_marks_seen_and_new_event_unmarks(self):
        self.ev("Notification", message="x")
        self.assertEqual(self.board.ack(), 1)
        self.assertTrue(self.board.snapshot()["sessions"][0]["seen"])
        self.assertEqual(self.board.ack(), 0)
        self.ev("Notification", message="again")
        self.assertFalse(self.board.snapshot()["sessions"][0]["seen"])

    def test_working_goes_stale_then_forgotten(self):
        self.ev("UserPromptSubmit")
        self.clock.t += hub.WORKING_STALE_SECONDS + 1
        self.assertEqual(self.states(), {"s1": "idle"})
        self.clock.t += hub.FORGET_SECONDS
        self.assertEqual(self.states(), {})

    def test_manual_state_post(self):
        self.board.event({"session_id": "phone", "state": "needs_you", "project": "cloud", "message": "hi"})
        self.assertEqual(self.states(), {"phone": "needs_you"})


class ServerTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.server = hub.serve("127.0.0.1", 0)
        cls.base = f"http://127.0.0.1:{cls.server.server_address[1]}"
        threading.Thread(target=cls.server.serve_forever, daemon=True).start()

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()

    def req(self, path, body=None):
        data = json.dumps(body).encode() if body is not None else None
        r = urllib.request.Request(self.base + path, data=data, method="POST" if data is not None else "GET")
        try:
            with urllib.request.urlopen(r, timeout=5) as resp:
                return resp.status, resp.read(), resp.headers
        except urllib.error.HTTPError as e:
            return e.code, e.read(), e.headers

    def test_event_roundtrip_and_cors(self):
        code, _, _ = self.req("/claude/event", {"hook_event_name": "Notification", "session_id": "x", "cwd": "/a/b", "message": "m"})
        self.assertEqual(code, 200)
        code, body, headers = self.req("/claude/state")
        self.assertEqual(code, 200)
        self.assertEqual(headers["Access-Control-Allow-Origin"], "*")
        self.assertEqual(json.loads(body)["sessions"][0]["state"], "needs_you")

    def test_bad_json(self):
        r = urllib.request.Request(self.base + "/claude/event", data=b"not json", method="POST")
        with self.assertRaises(urllib.error.HTTPError) as cm:
            urllib.request.urlopen(r, timeout=5)
        self.assertEqual(cm.exception.code, 400)

    def test_static_and_traversal(self):
        code, body, headers = self.req("/app/index.html")
        self.assertEqual(code, 200)
        self.assertIn(b"<div id=\"app\">", body)
        code, _, _ = self.req("/app/../hub/hub.py")
        self.assertIn(code, (403, 404))
        code, _, _ = self.req("/app/%2e%2e/hub/hub.py")
        self.assertIn(code, (403, 404))

    def test_proxy_refuses_other_hosts(self):
        code, body, _ = self.req("/proxy?url=" + urllib.parse.quote("https://example.com/x"))
        self.assertEqual(code, 403)
        code, _, _ = self.req("/proxy?url=" + urllib.parse.quote("http://api.tfl.gov.uk/x"))
        self.assertEqual(code, 403)


if __name__ == "__main__":
    unittest.main()
