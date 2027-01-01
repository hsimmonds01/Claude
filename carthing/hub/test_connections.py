"""Tests for the Spotify and phone-session links. No network: everything is faked.
Run:  python -m unittest test_connections  (from this folder)."""

import json
import os
import shutil
import subprocess
import tempfile
import threading
import time
import unittest
import urllib.error
import urllib.request
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path

import cloud
import hub
import private
import spotify

TRACK = {"is_playing": True, "progress_ms": 1000, "item": {
    "name": "Song", "duration_ms": 200000, "artists": [{"name": "A"}, {"name": "B"}],
    "album": {"images": [{"url": "https://i.scdn.co/big", "width": 640}, {"url": "https://i.scdn.co/mid", "width": 300},
                         {"url": "https://i.scdn.co/tiny", "width": 64}]}}, "device": {"name": "PRIVATE-DEVICE"}}


class FakeSpotify:
    def __init__(self):
        self.calls, self.now_reply, self.token_reply = [], (200, TRACK, {}), (200, {"access_token": "ACCESS", "expires_in": 3600}, {})

    def __call__(self, url, form=None, bearer=None):
        self.calls.append((url, form, bearer))
        r = self.token_reply if url == spotify.TOKEN_URL else self.now_reply
        if isinstance(r, Exception):
            raise r
        return r


class SpotifyTests(unittest.TestCase):
    def setUp(self):
        d = tempfile.TemporaryDirectory()
        self.addCleanup(d.cleanup)
        self.store, self.t, self.web = Path(d.name) / "s" / "spotify.json", 1000.0, FakeSpotify()
        self.sp = spotify.Spotify(self.store, self.web, lambda: self.t)

    def save(self, **extra):
        private.write_text(self.store, json.dumps({"client_id": "c" * 32, "refresh_token": "REFRESH", "since": 1, **extra}))

    def test_not_set_up_makes_no_calls(self):
        self.assertEqual(self.sp.now(), {"setup": False})
        self.assertEqual(self.web.calls, [])

    def test_song_and_nothing_secret(self):
        self.save()
        v = self.sp.now()
        self.assertEqual((v["title"], v["artist"], v["playing"], v["art"]), ("Song", "A, B", True, "https://i.scdn.co/mid"))
        self.assertNotRegex(json.dumps(v), "REFRESH|ACCESS|PRIVATE|cccc")

    def test_many_screens_make_one_call_and_progress_keeps_moving(self):
        self.save()
        self.sp.now()
        self.t += 5
        self.assertEqual(self.sp.now()["progress"], 6000)
        self.assertEqual(len(self.web.calls), 2)  # one token, one song

    def test_nothing_playing(self):
        self.save()
        self.web.now_reply = (204, {}, {})
        self.assertEqual(self.sp.now(), {"setup": True, "playing": False})

    def test_replacement_login_is_saved(self):
        self.save()
        self.web.token_reply = (200, {"access_token": "X", "refresh_token": "NEW"}, {})
        self.sp.now()
        self.assertEqual(json.loads(self.store.read_text())["refresh_token"], "NEW")
        self.t += 11
        self.assertEqual(self.sp.now()["title"], "Song")

    def test_expired_login_asks_again_then_new_login_works_without_restart(self):
        self.save()
        self.web.token_reply = (400, {"error": "invalid_grant"}, {})
        self.assertTrue(self.sp.now()["relogin"])
        self.assertTrue(self.sp.now()["relogin"])
        self.web.token_reply = (200, {"access_token": "X"}, {})
        self.save(since=2)
        self.assertEqual(self.sp.now()["title"], "Song")

    def test_server_trouble_never_forgets_the_login(self):
        self.save()
        for bad in ((500, {}, {}), (429, {}, {"retry-after": "120"}), OSError("offline")):
            self.web.token_reply = bad
            self.assertEqual(self.sp.now(), {"setup": True, "waiting": True})
            self.assertIn("REFRESH", self.store.read_text())
            self.t += 500

    def test_told_to_slow_down_it_waits(self):
        self.save()
        self.web.now_reply = (429, {}, {"Retry-After": "300"})
        self.sp.now()
        n = len(self.web.calls)
        self.t += 299
        self.sp.now()
        self.assertEqual(len(self.web.calls), n)

    def test_pictures_only_from_spotify(self):
        for bad in ("http://i.scdn.co/x", "https://evil.com/x", "https://scdn.co.evil.com/x", "javascript:x"):
            self.assertIsNone(spotify.art_url([{"url": bad, "width": 300}]))

    def test_login_page_needs_our_own_state(self):
        out = {}

        def browser(port):
            def go():
                def get(q):
                    try:
                        return urllib.request.urlopen(f"http://127.0.0.1:{port}/{q}", timeout=5).status
                    except urllib.error.HTTPError as e:
                        return e.code
                out["forged"] = get("callback?code=EVIL&state=wrong")
                out["real"] = get("callback?code=GOOD&state=right")
            threading.Thread(target=go).start()
        self.assertEqual(spotify.wait_for_code("right", port=0, timeout=10, ready=browser), "GOOD")
        time.sleep(0.2)
        self.assertEqual(out, {"forged": 404, "real": 200})


class HubRouteTests(unittest.TestCase):
    def test_song_route_has_no_cors_and_works_when_not_set_up(self):
        s = hub.serve("127.0.0.1", 0)
        self.addCleanup(s.server_close)
        self.addCleanup(s.shutdown)
        threading.Thread(target=s.serve_forever, daemon=True).start()
        r = urllib.request.urlopen(f"http://127.0.0.1:{s.server_address[1]}/spotify/now", timeout=5)
        self.assertEqual(json.loads(r.read()), {"setup": False})
        self.assertIsNone(r.headers["Access-Control-Allow-Origin"])


class PrivateSettingsTests(unittest.TestCase):
    """config.local.js says where you live. A <script> tag on any website can
    load a localhost file without CORS, so that needs its own lock."""

    def setUp(self):
        s = hub.serve("127.0.0.1", 0)
        self.addCleanup(s.server_close)
        self.addCleanup(s.shutdown)
        threading.Thread(target=s.serve_forever, daemon=True).start()
        self.base = f"http://127.0.0.1:{s.server_address[1]}"

    def get(self, path, site=None):
        try:
            r = urllib.request.urlopen(urllib.request.Request(self.base + path, headers={"Sec-Fetch-Site": site} if site else {}), timeout=5)
            return r.status, r.headers
        except urllib.error.HTTPError as e:
            return e.code, e.headers

    def test_other_sites_cannot_load_private_settings(self):
        for path in ("/app/config.local.js", "/app/js/../config.local.js", "/app/config%2elocal.js", "/app/CONFIG.LOCAL.JS"):
            for site in ("cross-site", "same-site"):
                self.assertEqual(self.get(path, site)[0], 403, path)
        self.assertNotEqual(self.get("/app/config.local.js", "same-origin")[0], 403)

    def test_every_reply_tells_browsers_to_keep_it_to_our_own_pages(self):
        for path in ("/app/index.html", "/spotify/now", "/claude/state", "/nope"):
            self.assertEqual(self.get(path)[1]["Cross-Origin-Resource-Policy"], "same-origin")


class CloudTests(unittest.TestCase):
    def setUp(self):
        self.board = hub.Board(clock=lambda: 5000.0)
        self.c = cloud.Cloud(self.board, clock=lambda: 5000.0)

    def note(self, s, sid="0123abcd", t=5000, **extra):
        return self.c.line(json.dumps({"id": "m1", "event": "message", "time": t, "message": json.dumps({"s": s, "id": sid, **extra})}).encode())

    def test_lifecycle(self):
        for s in ("working", "needs_you", "done"):
            self.assertTrue(self.note(s))
            self.assertEqual(self.board.snapshot()["sessions"][0]["state"], s)
        self.note("end")
        self.assertEqual(self.board.snapshot()["sessions"], [])

    def test_junk_and_injected_text_are_ignored(self):
        self.assertFalse(self.note("hacked"))
        self.assertFalse(self.note("done", sid="../../etc"))
        for raw in (b"", b"nope", b"[]", b"null", b'{"event":"message"}', b'{"event":"message","time":1,"message":"[]"}', b'{"event":"keepalive"}'):
            self.assertFalse(self.c.line(raw))
        self.note("needs_you", project="EVIL", message="EVIL")
        self.assertNotIn("EVIL", json.dumps(self.board.snapshot()))

    def test_flood_is_capped(self):
        for i in range(100):
            self.note("done", sid=f"{i:08x}")
        self.assertEqual(len(self.board.snapshot()["sessions"]), cloud.MAX_SESSIONS)

    def test_old_work_is_skipped_but_old_question_still_shows(self):
        self.assertFalse(self.note("working", t=100))
        self.assertTrue(self.note("needs_you", t=100))

    def test_channel_name_must_be_long(self):
        with tempfile.TemporaryDirectory() as d:
            p = Path(d) / "t"
            for bad in ("short", "x" * 30 + "/../y", "x" * 65):
                p.write_text(bad)
                self.assertIsNone(cloud.load_topic(p))


SH = shutil.which("sh") or (r"C:\Program Files\Git\bin\sh.exe" if os.path.exists(r"C:\Program Files\Git\bin\sh.exe") else None)


@unittest.skipUnless(SH, "needs a Unix shell")
class NotifyScriptTests(unittest.TestCase):
    """Runs the real script against a pretend relay, and reads what it sent."""

    def setUp(self):
        got = self.got = []

        class H(BaseHTTPRequestHandler):
            def do_POST(self):
                got.append((self.path, dict(self.headers), self.rfile.read(int(self.headers["Content-Length"])).decode()))
                self.send_response(200)
                self.end_headers()

            def log_message(self, *a):
                pass
        self.srv = HTTPServer(("127.0.0.1", 0), H)
        threading.Thread(target=self.srv.serve_forever, daemon=True).start()
        self.addCleanup(self.srv.server_close)
        self.addCleanup(self.srv.shutdown)
        d = tempfile.TemporaryDirectory()
        self.addCleanup(d.cleanup)
        self.tmp = d.name.replace("\\", "/")

    def run_hook(self, state, payload=None, **env):
        e = {**os.environ, "CLAUDE_CODE_REMOTE": "true", "CARTHING_TOPIC": "test-topic", "TMPDIR": self.tmp,
             "CARTHING_SERVER": f"http://127.0.0.1:{self.srv.server_port}", **env}
        body = json.dumps({"session_id": "SECRET-SESSION", "cwd": "/home/SECRET-PROJECT", "message": "SECRET-TEXT", **(payload or {})})
        r = subprocess.run([SH, str(Path(__file__).parent.parent / "cloud" / "notify.sh"), state], input=body.encode(), env=e, capture_output=True, timeout=20)
        self.assertEqual((r.returncode, r.stdout), (0, b""))

    def test_sends_only_a_state_and_a_number(self):
        self.run_hook("working")
        path, headers, body = self.got[0]
        self.assertEqual(path, "/test-topic")
        self.assertRegex(body, r'^\{"s":"working","id":"[0-9a-f]{8}"\}$')
        self.assertNotIn("SECRET", json.dumps(self.got))

    def test_only_changes_are_sent(self):
        for s in ("working", "working", "done", "done", "working"):
            self.run_hook(s)
        self.assertEqual([json.loads(b)["s"] for _, _, b in self.got], ["working", "done", "working"])

    def test_notifications_are_filtered(self):
        self.run_hook("notification", {"notification_type": "auth_success"})
        self.assertEqual(self.got, [])
        self.run_hook("notification", {"notification_type": "permission_prompt"})
        self.assertEqual(json.loads(self.got[0][2])["s"], "needs_you")

    def test_silent_on_a_pc_or_when_not_set_up(self):
        self.run_hook("working", CLAUDE_CODE_REMOTE="")
        self.run_hook("working", CARTHING_TOPIC="")
        self.run_hook("working", CARTHING_TOPIC="bad/../topic")
        self.assertEqual(self.got, [])

    def test_relay_down_never_fails(self):
        self.run_hook("working", CARTHING_SERVER="http://127.0.0.1:1")


if __name__ == "__main__":
    unittest.main()
