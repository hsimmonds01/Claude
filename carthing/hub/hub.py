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

Standard library only: no pip install needed. Python 3.10+.

Security model:
  - Listens on this PC only (127.0.0.1) unless you pass one specific --host.
    It will never listen on every network (0.0.0.0).
  - A non-local --host needs a secret token (CARTHING_TOKEN env var or
    hub/hub-token.txt, git-ignored). Other machines must send it as X-CT-Token.
  - No CORS headers, Host header checked, POSTs must be application/json:
    together these stop websites you visit from reading or poking the hub.

Run:   python hub.py            (then open http://localhost:8765/)
       python hub.py --port 9000
       python hub.py --host 172.16.42.1     (Car Thing over USB; needs a token)
"""

from __future__ import annotations

import argparse
import hmac
import ipaddress
import json
import mimetypes
import os
import re
import socket
import socketserver
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from collections import OrderedDict
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Callable

from cloud import Cloud
from spotify import Spotify

APP_DIR = (Path(__file__).resolve().parent.parent / "app").resolve()

# /proxy will only ever fetch from these hosts.
PROXY_HOSTS = {"api.tfl.gov.uk", "api.open-meteo.com", "site.api.espn.com"}
PROXY_CACHE_SECONDS = 15
PROXY_TIMEOUT = 15
PROXY_MAX_ENTRIES = 64            # cache size cap, so requests can't grow memory forever
PROXY_MAX_BYTES = 2 * 1024 * 1024  # biggest upstream reply we will hold

# --- security limits (see the review notes in README.md) ---------------------
MAX_BODY_BYTES = 256 * 1024
SOCKET_TIMEOUT = 10        # seconds a client may stall before its thread is freed
MIN_TOKEN_LENGTH = 24      # a short shared secret is guessable
TOKEN_ENV = "CARTHING_TOKEN"
TOKEN_FILE = Path(__file__).resolve().parent / "hub-token.txt"  # git-ignored
LOCAL_NAMES = {"localhost", "127.0.0.1", "::1"}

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

# Claude Code sends many kinds of Notification (auth_success, idle_prompt,
# agent_completed...). Only these mean Claude is blocked waiting for YOU; the
# rest must not turn the buddy red. A Notification with no type at all (older
# Claude Code) is treated as needs_you, as before.
NEEDS_YOU_NOTIFICATIONS = {
    "permission_prompt", "elicitation_dialog", "elicitation_url_dialog",
    "agent_needs_input", "quota_auto_resume_stale",
}
# These tools stop and wait for an answer, but fire no Notification of their
# own, so the PreToolUse hook is the only warning we get.
BLOCKING_TOOLS = {
    "AskUserQuestion": "Claude has a question for you",
    "ExitPlanMode": "Claude has a plan for you to approve",
}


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
        forced_message = None
        if not payload.get("state"):
            kind = payload.get("notification_type")
            if name == "Notification" and kind is not None and not (isinstance(kind, str) and kind in NEEDS_YOU_NOTIFICATIONS):
                return None  # not a request for you: leave the board exactly as it was
            if name == "PreToolUse" and isinstance(payload.get("tool_name"), str) and payload["tool_name"] in BLOCKING_TOOLS:
                state, forced_message = "needs_you", BLOCKING_TOOLS[payload["tool_name"]]
        if state not in VALID_STATES:
            return None  # an event we don't track (SubagentStop, PreCompact, ...)
        cwd = payload.get("cwd") or ""
        # Split on both slash kinds: on Windows, cwd looks like C:\Users\...\folder.
        project = payload.get("project") or re.split(r"[\\/]", cwd.rstrip("/\\"))[-1] or "claude"
        # Only the message text is kept; tool_input (which can hold file
        # contents or commands) is never read, let alone stored.
        message = (forced_message or payload.get("message")) if state == "needs_you" else ""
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


class ResponseTooLarge(Exception):
    pass


class NoRedirect(urllib.request.HTTPRedirectHandler):
    """Refuse to follow redirects. The allowlist is checked on the URL we were
    asked for; a redirect could otherwise hop to a host that is not on it."""

    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def read_capped(stream, limit: int) -> bytes:
    """Read at most `limit` bytes; raise if the source has more."""
    data = stream.read(limit + 1)
    if len(data) > limit:
        raise ResponseTooLarge()
    return data


_OPENER = urllib.request.build_opener(NoRedirect)


def fetch_upstream(url: str) -> tuple[int, bytes]:
    req = urllib.request.Request(url, headers={"User-Agent": "carthing-hub/1", "Accept": "application/json"})
    try:
        with _OPENER.open(req, timeout=PROXY_TIMEOUT) as resp:
            return resp.status, read_capped(resp, PROXY_MAX_BYTES)
    except urllib.error.HTTPError as exc:  # includes un-followed redirects
        try:
            return exc.code, read_capped(exc, PROXY_MAX_BYTES)
        except ResponseTooLarge:
            return 502, json.dumps({"error": "ResponseTooLarge"}).encode()
    except ResponseTooLarge:
        return 502, json.dumps({"error": "ResponseTooLarge"}).encode()
    except Exception as exc:  # network down etc.
        return 502, json.dumps({"error": exc.__class__.__name__}).encode()


def allowed_proxy_url(url: str) -> bool:
    try:
        p = urllib.parse.urlparse(url)
        # No user:pass@ tricks, and no odd ports: plain https to a listed host.
        return (
            p.scheme == "https"
            and p.hostname in PROXY_HOSTS
            and p.username is None
            and p.password is None
            and p.port in (None, 443)
        )
    except ValueError:
        return False


class ProxyCache:
    def __init__(self, fetch: Callable[[str], tuple[int, bytes]] = fetch_upstream, max_entries: int = PROXY_MAX_ENTRIES):
        self._lock = threading.Lock()
        self._cache: OrderedDict[str, tuple[float, int, bytes]] = OrderedDict()
        self._fetch = fetch
        self._max = max_entries

    def get(self, url: str) -> tuple[int, bytes]:
        if not allowed_proxy_url(url):
            return 403, json.dumps({"error": "host not allowed"}).encode()
        with self._lock:
            hit = self._cache.get(url)
            if hit and time.time() - hit[0] < PROXY_CACHE_SECONDS:
                return hit[1], hit[2]
        status, body = self._fetch(url)
        with self._lock:
            self._cache[url] = (time.time(), status, body)
            self._cache.move_to_end(url)
            while len(self._cache) > self._max:
                self._cache.popitem(last=False)  # drop the oldest
        return status, body


def is_loopback(address: str) -> bool:
    try:
        ip = ipaddress.ip_address(address.split("%")[0])
    except ValueError:
        return False
    if getattr(ip, "ipv4_mapped", None):
        ip = ip.ipv4_mapped
    return ip.is_loopback


def is_authorised(client_ip: str, supplied: str | None, token: str | None) -> bool:
    """Same-machine clients are trusted (the browser-side defences are Host
    checking, no CORS, and JSON-only POSTs). Anything else must present the
    shared token."""
    if is_loopback(client_ip):
        return True
    if not token or not supplied:
        return False
    return hmac.compare_digest(supplied.encode(), token.encode())


def load_token(env=None, path: Path = TOKEN_FILE) -> str | None:
    """Token comes from the CARTHING_TOKEN env var, else hub-token.txt (both
    stay out of git). Returns None if neither is set."""
    env = os.environ if env is None else env
    value = (env.get(TOKEN_ENV) or "").strip()
    if value:
        return value
    try:
        return path.read_text(encoding="utf-8").strip() or None
    except OSError:
        return None


def host_name(header: str | None) -> str:
    """'localhost:8765' -> 'localhost', '[::1]:8765' -> '::1'."""
    h = (header or "").strip().lower()
    if h.startswith("["):
        end = h.find("]")
        return h[1:end] if end > 0 else ""
    return h.rsplit(":", 1)[0] if h.count(":") == 1 else h


def make_handler(board: Board, proxy: ProxyCache, token: str | None = None, extra_hosts: frozenset = frozenset(), spotify=None):
    allowed_hosts = LOCAL_NAMES | set(extra_hosts)

    class Handler(BaseHTTPRequestHandler):
        server_version = "carthing-hub/1"
        timeout = SOCKET_TIMEOUT  # a silent client must not hold a thread forever

        def log_request(self, code="-", size="-"):  # quieter: only real errors
            if str(code) >= "400" and str(code) != "404":
                super().log_request(code, size)

        # NOTE: deliberately no Access-Control-Allow-* headers. Without them a
        # browser will not let a web page on another site read our replies, so
        # a site you happen to visit cannot read your Claude sessions from
        # http://localhost:8765. Our own pages are same-origin, and the device
        # kiosk runs with web security off, so neither needs CORS.
        def _send(self, status: int, body: bytes, ctype: str = "application/json"):
            self.send_response(status)
            self.send_header("Content-Type", ctype)
            self.send_header("Content-Length", str(len(body)))
            self.send_header("X-Content-Type-Options", "nosniff")
            # CORS does not cover <script> and <img> tags on other sites; this does.
            self.send_header("Cross-Origin-Resource-Policy", "same-origin")
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.wfile.write(body)

        def _json(self, status: int, obj):
            self._send(status, json.dumps(obj).encode())

        def _gate(self) -> bool:
            """Checks every request. Returns False after sending the refusal."""
            # Host check defeats DNS rebinding: a hostile site that re-points
            # its own name at 127.0.0.1 still sends its own name as Host.
            if host_name(self.headers.get("Host")) not in allowed_hosts:
                self._json(403, {"error": "bad host"})
                return False
            if not is_authorised(self.client_address[0], self.headers.get("X-CT-Token"), token):
                self._json(401, {"error": "token required"})
                return False
            return True

        def _discard_pending(self, limit: int = 64 * 1024):
            self.connection.settimeout(0.2)
            try:
                buffered = self.rfile.peek(1) if hasattr(self.rfile, "peek") else b""
                if buffered:
                    self.rfile.read(min(len(buffered), limit))
                self.connection.recv(limit)
            except (OSError, ValueError):
                pass
            finally:
                self.connection.settimeout(SOCKET_TIMEOUT)

        def do_OPTIONS(self):
            if self._gate():
                self._send(204, b"")

        def do_GET(self):
            if not self._gate():
                return
            url = urllib.parse.urlparse(self.path)
            if url.path == "/health":
                return self._json(200, {"ok": True})
            if url.path == "/claude/state":
                return self._json(200, board.snapshot())
            if url.path == "/spotify/now":  # the song only; the login never leaves spotify.py
                return self._json(200, spotify.now() if spotify else {"setup": False})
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
            # The private settings (home area, hub token) must never load as a
            # <script> on someone else's page. Browsers say where they came from.
            if target.name.lower() == "config.local.js" and self.headers.get("Sec-Fetch-Site") in ("cross-site", "same-site"):
                return self._json(403, {"error": "private"})
            if not target.is_file():
                return self._json(404, {"error": "not found"})
            ctype = mimetypes.guess_type(target.name)[0] or "application/octet-stream"
            if ctype.startswith("text/") or ctype.endswith("javascript"):
                ctype += "; charset=utf-8"
            self._send(200, target.read_bytes(), ctype)

        def do_POST(self):
            if not self._gate():
                return
            url = urllib.parse.urlparse(self.path)
            declared = self.headers.get("Content-Length")
            if declared is None:
                length = 0
            elif re.fullmatch(r"[0-9]{1,9}", declared.strip()):
                length = int(declared)
            else:
                # We can't tell how much body follows. Swallow what has already
                # arrived, or closing with unread data makes the OS reset the
                # connection and the client never sees our 400.
                self._discard_pending()
                return self._json(400, {"error": "bad Content-Length"})
            if length > MAX_BODY_BYTES:
                return self._json(413, {"error": "body too large"})
            raw = self.rfile.read(length) if length else b""
            # Browsers let any web page send text/plain or form POSTs with no
            # permission check; JSON forces a permission check that we refuse.
            ctype = (self.headers.get("Content-Type") or "").split(";")[0].strip().lower()
            if ctype != "application/json":
                return self._json(415, {"error": "send application/json"})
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


def serve_many(hosts: list[str], port: int, token: str | None = None, board: Board | None = None, spotify=None) -> list[ThreadingHTTPServer]:
    """One server per address, all sharing one scoreboard and one proxy cache.
    Used so the PC's hooks (127.0.0.1) and the Car Thing (USB-link address)
    see the same sessions. Every address is validated before any is opened."""
    board, proxy = board or Board(), ProxyCache()
    for host in hosts:
        _check_bind(host, token)
    servers: list[ThreadingHTTPServer] = []
    try:
        for host in hosts:
            servers.append(_make_server(host, port, token, board, proxy, spotify))
    except OSError:
        for s in servers:
            s.server_close()
        raise
    return servers


def serve(host: str, port: int, token: str | None = None) -> ThreadingHTTPServer:
    return serve_many([host], port, token)[0]


def _check_bind(host: str, token: str | None) -> None:
    if host in ("", "0.0.0.0", "::"):
        raise ValueError("Refusing to listen on every network. Give one address, e.g. --host 172.16.42.1")
    on_this_pc_only = host == "localhost" or is_loopback(host)
    if not on_this_pc_only and (not token or len(token) < MIN_TOKEN_LENGTH):
        raise ValueError(
            f"Listening on {host} lets other machines connect, so a token of at least "
            f"{MIN_TOKEN_LENGTH} characters is required ({TOKEN_ENV} or {TOKEN_FILE.name})."
        )


class HubServer(ThreadingHTTPServer):
    daemon_threads = True

    def __init__(self, address, handler):
        if ":" in address[0]:
            self.address_family = socket.AF_INET6
        super().__init__(address, handler)

    def server_bind(self):
        # The stock version calls socket.getfqdn(), a reverse-DNS lookup that
        # took ~5s per address on Windows and tells us nothing we use.
        socketserver.TCPServer.server_bind(self)
        self.server_name, self.server_port = self.server_address[:2]


def _make_server(host: str, port: int, token: str | None, board: Board, proxy: ProxyCache, spotify=None) -> ThreadingHTTPServer:
    # Accept the address we are bound to as a Host value too (e.g. 172.16.42.1).
    return HubServer((host, port), make_handler(board, proxy, token, frozenset({host.lower()}), spotify))


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    # Same-PC only by default. For the Car Thing, pass the PC's address on the
    # USB link (see device/BRINGUP.md) and set a token.
    ap.add_argument("--host", action="append", help="address to listen on; repeat for more (default 127.0.0.1 only)")
    ap.add_argument("--port", type=int, default=8765)
    args = ap.parse_args()
    hosts = args.host or ["127.0.0.1"]
    board = Board()
    try:
        servers = serve_many(hosts, args.port, load_token(), board, Spotify())
    except ValueError as exc:
        raise SystemExit(f"Not started: {exc}")
    except OSError as exc:
        raise SystemExit(f"Not started: could not listen on {', '.join(hosts)}:{args.port} ({exc.strerror or exc})")
    Cloud(board).start()  # does nothing until phone-setup.bat has been run
    for s in servers[1:]:
        threading.Thread(target=s.serve_forever, daemon=True).start()
    print(f"Car Thing hub running on {', '.join(hosts)}. Preview: http://localhost:{args.port}/   (Ctrl+C to stop)")
    try:
        servers[0].serve_forever()
    except KeyboardInterrupt:
        print("\nstopped")


if __name__ == "__main__":
    main()
