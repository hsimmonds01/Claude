"""Tests for the PC hub. Run:  python -m unittest test_hub  (from this folder)."""

import http.client
import io
import json
import tempfile
import threading
import time
import unittest
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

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

    # ---- which Notification types really mean "you are needed" ----------
    def test_only_blocking_notification_types_need_you(self):
        for kind in ("permission_prompt", "elicitation_dialog", "elicitation_url_dialog", "agent_needs_input", "quota_auto_resume_stale"):
            with self.subTest(kind=kind):
                self.ev("Notification", sid=kind, notification_type=kind, message="m")
                self.assertEqual(self.states()[kind], "needs_you")

    def test_notification_without_type_still_needs_you(self):
        self.ev("Notification", message="older Claude Code")
        self.assertEqual(self.states(), {"s1": "needs_you"})

    def test_other_notification_types_leave_the_board_untouched(self):
        self.ev("UserPromptSubmit")
        before = self.board.snapshot()["sessions"]
        self.clock.t += 5
        for kind in ("auth_success", "idle_prompt", "agent_completed", "plugin_notification", "something_new"):
            with self.subTest(kind=kind):
                self.assertIsNone(self.ev("Notification", notification_type=kind, message="hello"))
                self.assertEqual(self.board.snapshot()["sessions"], before)

    def test_ignored_notification_keeps_needs_you_and_seen(self):
        self.ev("Notification", notification_type="permission_prompt", message="allow?")
        self.board.ack()
        before = self.board.snapshot()["sessions"]
        self.clock.t += 5
        self.ev("Notification", notification_type="idle_prompt", message="waiting")
        self.assertEqual(self.board.snapshot()["sessions"], before)

    def test_ignored_notification_does_not_create_a_session(self):
        self.ev("Notification", notification_type="auth_success")
        self.assertEqual(self.states(), {})

    def test_blocking_tools_mean_needs_you(self):
        for tool, text in (("AskUserQuestion", "Claude has a question for you"), ("ExitPlanMode", "Claude has a plan for you to approve")):
            with self.subTest(tool=tool):
                self.ev("PreToolUse", sid=tool, tool_name=tool, tool_input={"secret": "do not store"})
                snap = {s["id"]: s for s in self.board.snapshot()["sessions"]}[tool]
                self.assertEqual(snap["state"], "needs_you")
                self.assertEqual(snap["message"], text)
                self.assertNotIn("do not store", json.dumps(self.board.snapshot()))

    def test_ordinary_tools_still_mean_working(self):
        self.ev("PreToolUse", tool_name="Bash", tool_input={"command": "ls"})
        self.assertEqual(self.states(), {"s1": "working"})
        self.assertEqual(self.board.snapshot()["sessions"][0]["message"], "")

    def test_answering_a_question_tool_goes_back_to_working(self):
        self.ev("PreToolUse", tool_name="AskUserQuestion")
        self.ev("PostToolUse", tool_name="AskUserQuestion")
        self.assertEqual(self.states(), {"s1": "working"})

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
        headers = {"Content-Type": "application/json"} if data is not None else {}
        r = urllib.request.Request(self.base + path, data=data, method="POST" if data is not None else "GET", headers=headers)
        try:
            with urllib.request.urlopen(r, timeout=5) as resp:
                return resp.status, resp.read(), resp.headers
        except urllib.error.HTTPError as e:
            return e.code, e.read(), e.headers

    def test_event_roundtrip(self):
        code, _, _ = self.req("/claude/event", {"hook_event_name": "Notification", "session_id": "x", "cwd": "/a/b", "message": "m"})
        self.assertEqual(code, 200)
        code, body, headers = self.req("/claude/state")
        self.assertEqual(code, 200)
        self.assertEqual(json.loads(body)["sessions"][0]["state"], "needs_you")

    def test_bad_json(self):
        r = urllib.request.Request(self.base + "/claude/event", data=b"not json", method="POST", headers={"Content-Type": "application/json"})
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


class RawClient:
    """Talks HTTP by hand so tests can send headers urllib would fix up for us
    (a forged Host, a bogus Content-Length, a browser-style text/plain POST)."""

    def __init__(self, port):
        self.port = port

    def send(self, method, path, headers=None, body=b"", host="127.0.0.1"):
        conn = http.client.HTTPConnection("127.0.0.1", self.port, timeout=5)
        try:
            conn.putrequest(method, path, skip_host=True, skip_accept_encoding=True)
            conn.putheader("Host", host)
            for k, v in (headers or {}).items():
                conn.putheader(k, v)
            conn.endheaders(body)
            resp = conn.getresponse()
            return resp.status, resp.read(), resp
        finally:
            conn.close()


class HardeningTests(unittest.TestCase):
    """Regression tests for the security review (20 Dec 2026)."""

    @classmethod
    def setUpClass(cls):
        cls.server = hub.serve("127.0.0.1", 0)
        cls.port = cls.server.server_address[1]
        cls.raw = RawClient(cls.port)
        threading.Thread(target=cls.server.serve_forever, daemon=True).start()

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()

    JSON = {"Content-Type": "application/json"}

    # -- other websites must not be able to read or write the hub ------------

    def test_no_cors_headers_on_any_response(self):
        # With no Access-Control-Allow-Origin, a browser refuses to hand the
        # response to a page on another site.
        for method, path in (("GET", "/claude/state"), ("GET", "/health"), ("OPTIONS", "/claude/event")):
            _, _, resp = self.raw.send(method, path)
            self.assertIsNone(resp.getheader("Access-Control-Allow-Origin"), f"{method} {path}")

    def test_post_must_be_json_content_type(self):
        # A web page can send a text/plain POST without any permission check,
        # so refusing everything but application/json shuts that door.
        body = b'{"state": "needs_you", "session_id": "evil"}'
        for ctype in ("text/plain", "application/x-www-form-urlencoded"):
            status, _, _ = self.raw.send("POST", "/claude/event", {"Content-Type": ctype, "Content-Length": str(len(body))}, body)
            self.assertEqual(status, 415, ctype)
        status, _, _ = self.raw.send("POST", "/claude/event", {"Content-Length": str(len(body))}, body)
        self.assertEqual(status, 415)

    def test_json_content_type_with_charset_is_accepted(self):
        body = b"{}"
        status, _, _ = self.raw.send("POST", "/claude/ack", {"Content-Type": "application/json; charset=utf-8", "Content-Length": "2"}, body)
        self.assertEqual(status, 200)

    # -- DNS rebinding --------------------------------------------------------

    def test_forged_host_header_is_refused(self):
        for host in ("evil.example.com", "evil.example.com:8765", "127.0.0.1.evil.com", ""):
            status, _, _ = self.raw.send("GET", "/claude/state", host=host)
            self.assertEqual(status, 403, repr(host))

    def test_local_host_names_are_accepted(self):
        for host in ("localhost", f"localhost:{self.port}", "127.0.0.1", f"127.0.0.1:{self.port}", f"[::1]:{self.port}"):
            status, _, _ = self.raw.send("GET", "/health", host=host)
            self.assertEqual(status, 200, host)

    # -- malformed input ------------------------------------------------------

    def test_bad_content_length_is_rejected(self):
        for value in ("abc", "-5", "1e3", ""):
            status, _, _ = self.raw.send("POST", "/claude/event", dict(self.JSON, **{"Content-Length": value}), b"{}")
            self.assertEqual(status, 400, repr(value))

    def test_oversize_body_is_rejected_not_truncated(self):
        too_big = hub.MAX_BODY_BYTES + 1
        status, _, _ = self.raw.send("POST", "/claude/event", dict(self.JSON, **{"Content-Length": str(too_big)}), b"")
        self.assertEqual(status, 413)

    def test_handler_has_a_socket_timeout(self):
        # Without one, a client that connects and says nothing holds a thread forever.
        handler = hub.make_handler(hub.Board(), hub.ProxyCache())
        self.assertIsNotNone(handler.timeout)
        self.assertLessEqual(handler.timeout, 30)

    def test_nosniff_header(self):
        _, _, resp = self.raw.send("GET", "/health")
        self.assertEqual(resp.getheader("X-Content-Type-Options"), "nosniff")


class BindAndTokenTests(unittest.TestCase):
    def test_refuses_to_listen_on_every_interface(self):
        for host in ("0.0.0.0", "", "::"):
            with self.assertRaises(ValueError, msg=repr(host)):
                hub.serve(host, 0, token="x" * 32)

    def test_non_loopback_address_needs_a_token(self):
        with self.assertRaises(ValueError):
            hub.serve("192.168.1.5", 0)  # refused before it even tries to bind

    def test_short_token_is_refused(self):
        with self.assertRaises(ValueError):
            hub.serve("192.168.1.5", 0, token="short")

    def test_loopback_clients_need_no_token(self):
        self.assertTrue(hub.is_authorised("127.0.0.1", None, "t" * 32))
        self.assertTrue(hub.is_authorised("::1", None, None))

    def test_remote_clients_need_the_right_token(self):
        token = "a-long-random-token-1234567890abcd"
        self.assertTrue(hub.is_authorised("172.16.42.2", token, token))
        self.assertFalse(hub.is_authorised("172.16.42.2", None, token))
        self.assertFalse(hub.is_authorised("172.16.42.2", "wrong", token))
        self.assertFalse(hub.is_authorised("172.16.42.2", token + "x", token))

    def test_remote_client_with_no_token_configured_is_refused(self):
        self.assertFalse(hub.is_authorised("172.16.42.2", "anything", None))

    def test_token_loaded_from_env_then_file(self):
        with tempfile.TemporaryDirectory() as d:
            f = Path(d) / "tok.txt"
            f.write_text("  file-token-file-token-file-token-12  \n")
            self.assertEqual(hub.load_token(env={"CARTHING_TOKEN": "env-token-env-token-env-token-1234"}, path=f),
                             "env-token-env-token-env-token-1234")
            self.assertEqual(hub.load_token(env={}, path=f), "file-token-file-token-file-token-12")
            self.assertIsNone(hub.load_token(env={}, path=Path(d) / "missing.txt"))


class MultiHostTests(unittest.TestCase):
    """The PC hooks use 127.0.0.1 while the Car Thing uses the USB-link address;
    both must see the same scoreboard."""

    def test_two_addresses_share_one_scoreboard(self):
        started = time.monotonic()
        servers = hub.serve_many(["127.0.0.1", "127.0.0.2"], 0)
        # http.server normally does a reverse-DNS lookup when binding, which
        # took ~5s per address on Windows. Starting must stay quick.
        self.assertLess(time.monotonic() - started, 1.5)
        try:
            for s in servers:
                threading.Thread(target=s.serve_forever, daemon=True).start()
            a, b = (f"http://{s.server_address[0]}:{s.server_address[1]}" for s in servers)
            post = urllib.request.Request(a + "/claude/event", method="POST", headers={"Content-Type": "application/json"},
                                          data=json.dumps({"hook_event_name": "Notification", "session_id": "m", "cwd": "/x/proj", "message": "hi"}).encode())
            urllib.request.urlopen(post, timeout=5).read()
            seen = json.loads(urllib.request.urlopen(b + "/claude/state", timeout=5).read())
            self.assertEqual([s["project"] for s in seen["sessions"]], ["proj"])
        finally:
            for s in servers:
                s.shutdown()
                s.server_close()

    def test_every_address_is_checked_for_the_token_rule(self):
        with self.assertRaises(ValueError):
            hub.serve_many(["127.0.0.1", "192.168.1.5"], 0)  # second one is non-local, no token


class ProxyHardeningTests(unittest.TestCase):
    def test_redirects_are_not_followed(self):
        handler = hub.NoRedirect()
        req = urllib.request.Request("https://api.tfl.gov.uk/x")
        self.assertIsNone(handler.redirect_request(req, None, 302, "Found", {}, "https://evil.example.com/"))

    def test_cache_is_bounded(self):
        calls = []

        def fetch(url):
            calls.append(url)
            return 200, b"{}"

        cache = hub.ProxyCache(fetch=fetch, max_entries=3)
        for i in range(10):
            cache.get(f"https://api.tfl.gov.uk/x?{i}")
        self.assertLessEqual(len(cache._cache), 3)

    def test_cache_serves_repeat_requests(self):
        calls = []

        def fetch(url):
            calls.append(url)
            return 200, b"{}"

        cache = hub.ProxyCache(fetch=fetch)
        cache.get("https://api.tfl.gov.uk/x")
        cache.get("https://api.tfl.gov.uk/x")
        self.assertEqual(len(calls), 1)

    def test_other_hosts_never_reach_fetch(self):
        cache = hub.ProxyCache(fetch=lambda url: self.fail("fetched a disallowed host"))
        for url in ("https://example.com/", "http://api.tfl.gov.uk/", "https://api.tfl.gov.uk.evil.com/",
                    "https://user@evil.com@api.tfl.gov.uk/", "file:///etc/passwd"):
            status, _ = cache.get(url)
            self.assertEqual(status, 403, url)

    def test_oversize_upstream_response_is_refused(self):
        with self.assertRaises(hub.ResponseTooLarge):
            hub.read_capped(io.BytesIO(b"x" * 101), 100)
        self.assertEqual(hub.read_capped(io.BytesIO(b"x" * 100), 100), b"x" * 100)


class LocalOnlyTests(unittest.TestCase):
    def test_app_cannot_redirect_hub_via_url_parameter(self):
        # ?hub=https://evil.example would point the page at another server.
        core = (Path(hub.__file__).resolve().parent.parent / "app" / "js" / "core.js").read_text(encoding="utf-8")
        self.assertNotIn('params.get("hub")', core)


if __name__ == "__main__":
    unittest.main()
