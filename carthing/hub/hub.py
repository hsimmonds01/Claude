#!/usr/bin/env python3
"""Car Thing hub -- a tiny web server that runs on your PC.

What it does:
  1. Hears from Claude Code. Claude Code "hooks" (see claude-hooks.json) run a
     one-line curl on every prompt / tool use / notification / finish, which
     POSTs the event here. The hub keeps a little scoreboard of your sessions.
  2. Tells the Car Thing. The Claude buddy screen polls /claude/state.
  3. Serves the screens to a normal browser, so you can see everything on your
     PC before the Car Thing is even set up:  http://localhost:8765/
  4. Forwards a few outside-world requests (/proxy) for that browser preview,
     because browsers block cross-site requests the device kiosk doesn't.

Standard library only: no pip install needed. Python 3.9+.

Run:   python hub.py            (then open http://localhost:8765/)
       python hub.py --port 9000 --host 127.0.0.1
"""

from __future__ import annotations

import argparse
import json
import mimetypes
import re
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

APP_DIR = (Path(__file__).resolve().parent.parent / "app").resolve()

# /proxy will only ever fetch from these hosts.
PROXY_HOSTS = {"api.tfl.gov.uk", "api.open-meteo.com", "site.api.espn.com"}
PROXY_CACHE_SECONDS = 15
PROXY_TIMEOUT = 15

# A session that has said nothing for this long while "working" is assumed to
# have died (closed window, crash) and is shown as idle.
WORKING_STALE_SECONDS = 20 * 60
# Forget sessions entirely after this long with no events.
FORGET_SECONDS = 12 * 60 * 60

# Claude Code hook event name -> buddy state. (Event names per the Claude Code
# hooks docs; verify against the version you run -- see PLAN.md.)
EVENT_STATE = {
    "SessionStart": "idle",
    "UserPromptSubmit": "working",
    "PreToolUse": "working",
    "PostToolUse": "working",
    "Notification": "needs_you",
    "Stop": "done",
}
VALID_STATES = {"idle", "working", "needs_you", "done"}


class Board:
    """Thread-safe scoreboard of Claude sessions."""

    def __init__(self, clock=time.time):
        self._lock = threading.Lock()
        self._sessions: dict[str, dict] = {}
        self._clock = clock

    def event(self, payload: dict) -> dict | None:
        sid = str(payload.get("session_id") or "default")[:80]
        name = payload.get("hook_event_name")
        if name == "SessionEnd":
            with self._lock:
                self._sessions.pop(sid, None)
            return None
        state = payload.get("state") or EVENT_STATE.get(name)
        if state not in VALID_STATES:
            return None  # an event we don't track (SubagentStop, PreCompact, ...)
        cwd = payload.get("cwd") or ""
        # Split on both slash kinds: on Windows, cwd looks like C:\Users\...\folder.
        project = payload.get("project") or re.split(r"[\\/]", cwd.rstrip("/\\"))[-1] or "claude"
        message = payload.get("message") if state == "needs_you" else ""
        now = self._clock()
        with self._lock:
            s = self._sessions.setdefault(sid, {"id": sid})
            # Tool events right after a permission prompt mean you answered it.
            s.update(state=state, project=str(project)[:60], message=str(message or "")[:160], updated=now, seen=False)
            return dict(s)

    def ack(self) -> int:
        with self._lock:
            n = 0
            for s in self._sessions.values():
                if s["state"] in ("needs_you", "done") and not s["seen"]:
                    s["seen"] = True
                    n += 1
            return n

    def snapshot(self) -> dict:
        now = self._clock()
        out = []
        with self._lock:
            for sid in list(self._sessions):
                s = self._sessions[sid]
                age = now - s["updated"]
                if age > FORGET_SECONDS:
                    del self._sessions[sid]
                    continue
                item = dict(s)
                if item["state"] == "working" and age > WORKING_STALE_SECONDS:
                    item["state"] = "idle"
                item["updated"] = int(item["updated"] * 1000)  # ms, like JS
                out.append(item)
        return {"sessions": out, "now": int(now * 1000)}


class ProxyCache:
    def __init__(self):
        self._lock = threading.Lock()
        self._cache: dict[str, tuple[float, int, bytes]] = {}

    def get(self, url: str) -> tuple[int, bytes]:
        host = urllib.parse.urlparse(url).hostname or ""
        if urllib.parse.urlparse(url).scheme != "https" or host not in PROXY_HOSTS:
            return 403, json.dumps({"error": f"host not allowed: {host}"}).encode()
        with self._lock:
            hit = self._cache.get(url)
            if hit and time.time() - hit[0] < PROXY_CACHE_SECONDS:
                return hit[1], hit[2]
        req = urllib.request.Request(url, headers={"User-Agent": "carthing-hub/1", "Accept": "application/json"})
        try:
            with urllib.request.urlopen(req, timeout=PROXY_TIMEOUT) as resp:
                status, body = resp.status, resp.read()
        except urllib.error.HTTPError as exc:
            status, body = exc.code, exc.read()
        except Exception as exc:  # network down etc.
            return 502, json.dumps({"error": exc.__class__.__name__}).encode()
        with self._lock:
            self._cache[url] = (time.time(), status, body)
        return status, body


def make_handler(board: Board, proxy: ProxyCache):
    class Handler(BaseHTTPRequestHandler):
        server_version = "carthing-hub/1"

        def log_request(self, code="-", size="-"):  # quieter: only real errors
            if str(code) >= "400" and str(code) != "404":
                super().log_request(code, size)

        def _send(self, status: int, body: bytes, ctype: str = "application/json"):
            self.send_response(status)
            self.send_header("Content-Type", ctype)
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Access-Control-Allow-Origin", "*")
            self.send_header("Access-Control-Allow-Headers", "Content-Type")
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.wfile.write(body)

        def _json(self, status: int, obj):
            self._send(status, json.dumps(obj).encode())

        def do_OPTIONS(self):
            self._send(204, b"")

        def do_GET(self):
            url = urllib.parse.urlparse(self.path)
            if url.path == "/health":
                return self._json(200, {"ok": True})
            if url.path == "/claude/state":
                return self._json(200, board.snapshot())
            if url.path == "/proxy":
                target = urllib.parse.parse_qs(url.query).get("url", [""])[0]
                status, body = proxy.get(target)
                return self._send(status, body)
            if url.path == "/":
                # Preview in a browser: same-origin hub, proxy on.
                self.send_response(302)
                self.send_header("Location", "/app/index.html?proxy=1")
                self.end_headers()
                return
            if url.path.startswith("/app/"):
                return self._static(url.path[len("/app/"):])
            self._json(404, {"error": "not found"})

        def _static(self, rel: str):
            rel = urllib.parse.unquote(rel) or "index.html"
            target = (APP_DIR / rel).resolve()
            if APP_DIR not in target.parents and target != APP_DIR:
                return self._json(403, {"error": "outside app folder"})
            if not target.is_file():
                return self._json(404, {"error": "not found"})
            ctype = mimetypes.guess_type(target.name)[0] or "application/octet-stream"
            if ctype.startswith("text/") or ctype.endswith("javascript"):
                ctype += "; charset=utf-8"
            self._send(200, target.read_bytes(), ctype)

        def do_POST(self):
            url = urllib.parse.urlparse(self.path)
            length = min(int(self.headers.get("Content-Length") or 0), 256 * 1024)
            raw = self.rfile.read(length) if length else b""
            try:
                payload = json.loads(raw.decode("utf-8-sig") or "{}")
            except ValueError:
                return self._json(400, {"error": "body is not JSON"})
            if url.path == "/claude/event":
                if not isinstance(payload, dict):
                    return self._json(400, {"error": "expected a JSON object"})
                return self._json(200, {"ok": True, "session": board.event(payload)})
            if url.path == "/claude/ack":
                return self._json(200, {"ok": True, "cleared": board.ack()})
            self._json(404, {"error": "not found"})

    return Handler


def serve(host: str, port: int) -> ThreadingHTTPServer:
    server = ThreadingHTTPServer((host, port), make_handler(Board(), ProxyCache()))
    server.daemon_threads = True
    return server


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    # 0.0.0.0 so the Car Thing can reach it over the USB network link.
    ap.add_argument("--host", default="0.0.0.0")
    ap.add_argument("--port", type=int, default=8765)
    args = ap.parse_args()
    server = serve(args.host, args.port)
    print(f"Car Thing hub running. Preview: http://localhost:{args.port}/   (Ctrl+C to stop)")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nstopped")


if __name__ == "__main__":
    main()
