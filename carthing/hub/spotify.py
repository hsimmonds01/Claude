#!/usr/bin/env python3
"""Spotify "what's playing", kept private.

  python spotify.py login     one-off: connect your account (opens the browser)
  python spotify.py logout    forget the login on this PC

How it stays private:
  - It asks Spotify for ONE permission, user-read-currently-playing. It cannot
    control playback or see playlists, history or your email.
  - It uses PKCE, so there is no client secret to leak.
  - The login is stored in ~/.carthing/ on this PC, outside the repo. The
    screens only ever receive the song, never the login.

Spotify logins last 180 days, then `login` has to be run again.
"""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import re
import secrets
import sys
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
import webbrowser
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path

import private

STORE = private.PRIVATE_DIR / "spotify.json"
SCOPE = "user-read-currently-playing"
AUTH_URL = "https://accounts.spotify.com/authorize"
TOKEN_URL = "https://accounts.spotify.com/api/token"
NOW_URL = "https://api.spotify.com/v1/me/player/currently-playing"
CALLBACK_PORT = 8766
REDIRECT = f"http://127.0.0.1:{CALLBACK_PORT}/callback"
LOGIN_TIMEOUT = 300

CACHE_PLAYING = 10   # seconds between real calls to Spotify, however often screens ask
CACHE_QUIET = 30
MAX_REPLY = 1024 * 1024
ART_HOSTS = (".scdn.co", ".spotifycdn.com")


def http(url: str, form: dict | None = None, bearer: str | None = None) -> tuple[int, dict, dict]:
    """Returns (status, json, headers). Never raises for an HTTP error status."""
    req = urllib.request.Request(url, data=urllib.parse.urlencode(form).encode() if form else None,
                                 headers={"User-Agent": "carthing-hub/1"})
    if bearer:
        req.add_header("Authorization", "Bearer " + bearer)
    try:
        with urllib.request.urlopen(req, timeout=10) as r:
            status, raw, headers = r.status, r.read(MAX_REPLY), dict(r.headers)
    except urllib.error.HTTPError as e:
        status, raw, headers = e.code, e.read(MAX_REPLY), dict(e.headers)
    try:
        body = json.loads(raw) if raw else {}
    except ValueError:
        body = {}
    return status, body if isinstance(body, dict) else {}, headers


def art_url(images) -> str | None:
    """Smallest picture that is still sharp at 88px, from Spotify's own hosts only."""
    ok = []
    for i in images or []:
        url = i.get("url") if isinstance(i, dict) else None
        p = urllib.parse.urlparse(url or "")
        if p.scheme == "https" and (p.hostname or "").endswith(ART_HOSTS):
            ok.append((i.get("width") or 0, url))
    big = sorted(x for x in ok if x[0] >= 88)
    return (big or ok or [(0, None)])[0][1]


def simplify(body: dict) -> dict:
    """Only what the screen draws. Nothing about the account or device."""
    item = body.get("item")
    if not isinstance(item, dict):
        return {"setup": True, "playing": False}
    show = item.get("show") or {}
    return {
        "setup": True,
        "playing": bool(body.get("is_playing")),
        "title": str(item.get("name") or "")[:200],
        "artist": (", ".join(a.get("name", "") for a in item.get("artists") or []) or show.get("name") or "")[:200],
        "art": art_url((item.get("album") or {}).get("images") or item.get("images")),
        "progress": int(body.get("progress_ms") or 0),
        "duration": int(item.get("duration_ms") or 0),
    }


class Spotify:
    def __init__(self, store: Path = STORE, call=http, clock=time.time):
        self._store, self._call, self._clock = store, call, clock
        self._lock = threading.Lock()
        self._access, self._access_until = None, 0.0
        self._last, self._last_at, self._next = None, 0.0, 0.0
        self._for = None  # the saved login the cached values belong to

    def now(self) -> dict:
        with self._lock:
            raw = private.read_text(self._store)
            try:
                login = json.loads(raw) if raw else {}
            except ValueError:
                login = {}
            if not login.get("client_id"):
                return {"setup": False}
            if not login.get("refresh_token"):
                return {"setup": True, "relogin": True}
            key = (login["client_id"], login.get("since"))
            if key != self._for:  # first run, or a fresh login while we were running
                self._for, self._access, self._last, self._next = key, None, None, 0.0
            if self._clock() >= self._next:
                try:
                    self._fetch(login)
                except OSError:  # network down: keep showing the last song, try again soon
                    self._next = self._clock() + CACHE_PLAYING
            return self._view()

    def _view(self) -> dict:
        if not self._last:
            return {"setup": True, "waiting": True}
        out = dict(self._last)
        if out.get("playing") and out.get("duration"):  # the song moved on since we asked
            out["progress"] = min(out["duration"], out["progress"] + int((self._clock() - self._last_at) * 1000))
        return out

    def _set(self, value: dict, wait: float) -> None:
        self._last, self._last_at, self._next = value, self._clock(), self._clock() + wait

    def _fetch(self, login: dict) -> None:
        if not self._access or self._clock() >= self._access_until:
            if not self._refresh(login):
                return
        status, body, headers = self._call(NOW_URL, bearer=self._access)
        if status == 401:
            self._access = None  # get a new one next time
            self._next = self._clock() + 2
        elif status == 200:
            v = simplify(body)
            self._set(v, CACHE_PLAYING if v["playing"] else CACHE_QUIET)
        elif status == 204:
            self._set({"setup": True, "playing": False}, CACHE_QUIET)
        else:
            self._back_off(headers)

    def _back_off(self, headers: dict) -> None:
        wait = next((v for k, v in headers.items() if k.lower() == "retry-after"), "")
        self._next = self._clock() + max(60, int(wait) if str(wait).isdigit() else 60)

    def _refresh(self, login: dict) -> bool:
        status, body, headers = self._call(TOKEN_URL, form={
            "grant_type": "refresh_token", "refresh_token": login["refresh_token"], "client_id": login["client_id"]})
        if status == 200 and body.get("access_token"):
            self._access = body["access_token"]
            self._access_until = self._clock() + int(body.get("expires_in") or 3600) - 60
            new = body.get("refresh_token")
            if new and new != login["refresh_token"]:  # the old one stops working: save at once
                private.write_text(self._store, json.dumps({**login, "refresh_token": new}))
            return True
        if status == 400 and body.get("error") == "invalid_grant":  # expired or access removed
            private.write_text(self._store, json.dumps({"client_id": login["client_id"]}))
            self._last = None
            self._set({"setup": True, "relogin": True}, CACHE_QUIET)
        else:
            self._back_off(headers)
        return False


# ---- one-off login -----------------------------------------------------------

def challenge(verifier: str) -> str:
    return base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).rstrip(b"=").decode()


def wait_for_code(state: str, port: int = CALLBACK_PORT, timeout: float = LOGIN_TIMEOUT, ready=lambda p: None) -> str | None:
    """Tiny web server on this PC only, that accepts one reply carrying our own
    random `state` (so no other page can slip its own login in)."""
    got: dict = {}

    class H(BaseHTTPRequestHandler):
        timeout = 5

        def log_message(self, *a):
            pass  # the address contains the login code: never print it

        def do_GET(self):
            u = urllib.parse.urlparse(self.path)
            q = {k: v[0] for k, v in urllib.parse.parse_qs(u.query).items()}
            good = (u.path == "/callback" and (self.headers.get("Host") or "") == f"127.0.0.1:{srv.server_port}"
                    and hmac.compare_digest(q.get("state", "").encode(), state.encode()))
            if good:
                got["code"] = q.get("code")
            text = ("Done. You can close this tab." if got.get("code") else "Spotify was not connected.") if good else "Not found"
            self.send_response(200 if good else 404)
            self.send_header("Content-Type", "text/plain; charset=utf-8")
            self.send_header("Referrer-Policy", "no-referrer")
            self.end_headers()
            self.wfile.write(text.encode())

    srv = HTTPServer(("127.0.0.1", port), H)
    srv.timeout = 1
    end = time.monotonic() + timeout
    try:
        ready(srv.server_port)
        while "code" not in got and time.monotonic() < end:
            srv.handle_request()
    finally:
        srv.server_close()
    return got.get("code")


def login() -> None:
    try:
        old = json.loads(private.read_text(STORE) or "{}").get("client_id", "")
    except ValueError:
        old = ""
    print("\nConnect Spotify to the Car Thing\n")
    print("Paste the Client ID from your app page on developer.spotify.com, then press Enter.")
    if old:
        print("(Or just press Enter to use the same one as last time.)")
    client_id = input("Client ID: ").strip() or old
    if not re.fullmatch(r"[0-9a-fA-F]{32}", client_id):
        raise SystemExit("That doesn't look like a Client ID (32 letters and numbers). Nothing was changed.")
    verifier, state = secrets.token_urlsafe(64), secrets.token_urlsafe(24)
    url = AUTH_URL + "?" + urllib.parse.urlencode({
        "client_id": client_id, "response_type": "code", "redirect_uri": REDIRECT, "state": state,
        "scope": SCOPE, "code_challenge_method": "S256", "code_challenge": challenge(verifier)})
    print("\nOpening Spotify in your browser. Log in there and click Agree.")
    try:
        code = wait_for_code(state, ready=lambda p: webbrowser.open(url))
    except OSError:
        raise SystemExit(f"Port {CALLBACK_PORT} is busy. Close any other login window and try again.")
    if not code:
        raise SystemExit("Spotify was not connected. Nothing was changed.")
    status, body, _ = http(TOKEN_URL, form={"grant_type": "authorization_code", "code": code, "redirect_uri": REDIRECT,
                                           "client_id": client_id, "code_verifier": verifier})
    if status != 200 or not body.get("refresh_token"):
        raise SystemExit(f"Spotify said no ({status} {body.get('error', '')}). Nothing was changed.")
    private.write_text(STORE, json.dumps({"client_id": client_id, "refresh_token": body["refresh_token"], "since": int(time.time())}))
    print("\nConnected. Play something, and the fox puts its headphones on.")


if __name__ == "__main__":
    what = sys.argv[1] if len(sys.argv) > 1 else ""
    if what == "login":
        login()
    elif what == "logout":
        STORE.unlink(missing_ok=True)
        print("Forgotten. To cut access completely, also remove the app at spotify.com/account/apps")
    else:
        print(__doc__)
