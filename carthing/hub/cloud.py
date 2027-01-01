#!/usr/bin/env python3
"""Lets Claude sessions started on your phone or the web reach the fox.

  python cloud.py setup     make a secret channel name and copy the setup line

Those sessions run on Anthropic's computers and cannot reach this PC, so they
leave a note on ntfy.sh (a public relay) and the hub listens for it. Because
the relay is not ours, a note holds ONLY a state word and a random-looking
number: never a project name, message or code (see cloud/notify.sh). The channel
name is long and random, lives in ~/.carthing/, and must never be committed.
"""

from __future__ import annotations

import json
import re
import secrets
import subprocess
import sys
import threading
import time
import urllib.error
import urllib.request
from pathlib import Path

import private

TOPIC_FILE = private.PRIVATE_DIR / "cloud-topic.txt"
SERVER = "https://ntfy.sh"
TOPIC_RE = re.compile(r"[A-Za-z0-9_-]{24,64}")
STATES = {"working", "needs_you", "done", "end"}
MAX_SESSIONS = 20             # so a flood cannot fill the screen or memory
MAX_LINE = 8192
STALE_WORKING = 20 * 60
READ_TIMEOUT = 120            # ntfy sends a keepalive about every 45 s
LABEL = "Phone or web"
ASK = "Claude is waiting for you on your phone or the web"


def load_topic(path: Path = TOPIC_FILE) -> str | None:
    t = private.read_text(path)
    return t if t and TOPIC_RE.fullmatch(t) else None


class Cloud:
    def __init__(self, board, clock=time.time):
        self._board, self._clock = board, clock
        self._ids: list[str] = []
        self.last_id: str | None = None

    def line(self, raw: bytes) -> bool:
        """One line from the relay. True if it changed the board. Everything in
        it is untrusted: only exact, expected values get through, and no text
        from it is ever shown."""
        try:
            msg = json.loads(raw)
            if msg.get("event") != "message":
                return False
            if isinstance(msg.get("id"), str) and re.fullmatch(r"[A-Za-z0-9]{1,32}", msg["id"]):
                self.last_id = msg["id"]
            note = json.loads(msg.get("message") or "")
            state, sid = note.get("s"), note.get("id")
            age = self._clock() - float(msg.get("time") or 0)
        except (ValueError, TypeError, AttributeError):
            return False
        if state not in STATES or not isinstance(sid, str) or not re.fullmatch(r"[0-9a-f]{8}", sid):
            return False
        if state == "working" and age > STALE_WORKING:
            return False  # caught up after the PC slept: that work is long over
        key = "cloud-" + sid
        if state == "end":
            if key in self._ids:
                self._ids.remove(key)
            self._board.event({"session_id": key, "hook_event_name": "SessionEnd"})
            return True
        if key not in self._ids:
            self._ids.append(key)
            if len(self._ids) > MAX_SESSIONS:
                self._board.event({"session_id": self._ids.pop(0), "hook_event_name": "SessionEnd"})
        self._board.event({"session_id": key, "state": state, "project": LABEL, "message": ASK if state == "needs_you" else ""})
        return True

    def listen_once(self, topic: str) -> None:
        since = self.last_id or "10m"
        req = urllib.request.Request(f"{SERVER}/{topic}/json?since={since}", headers={"User-Agent": "carthing-hub/1"})
        with urllib.request.urlopen(req, timeout=READ_TIMEOUT) as r:
            while True:
                raw = r.readline(MAX_LINE)
                if not raw:
                    return
                self.line(raw)

    def run(self) -> None:
        wait = 5
        while True:
            topic = load_topic()
            if not topic:
                time.sleep(30)  # not set up (yet): notice without a restart
                continue
            began = time.monotonic()
            try:
                self.listen_once(topic)
            except urllib.error.HTTPError as e:
                wait = max(wait, 300 if e.code == 429 else 60)
            except (OSError, ValueError):
                pass  # offline, or the PC just woke up. Never log: errors can contain the topic
            except Exception as e:  # e.g. a half-read reply; the listener must outlive it
                print("cloud listener:", type(e).__name__)
            if time.monotonic() - began > 60:
                wait = 5
            time.sleep(wait)
            wait = min(wait * 2, 300)

    def start(self) -> None:
        threading.Thread(target=self.run, daemon=True).start()


def setup() -> None:
    topic = load_topic()
    if not topic:
        topic = "ct-" + secrets.token_urlsafe(30)
        private.write_text(TOPIC_FILE, topic)
    line = "CARTHING_TOPIC=" + topic
    try:
        subprocess.run(["clip"], input=line.encode("ascii"), check=True)
        print("\nCopied. Paste it into Environment variables on claude.ai/code.")
        print("Treat it like a password: don't post it anywhere or put it in the repo.")
    except (OSError, subprocess.CalledProcessError):
        print(f"\nOpen this file and add CARTHING_TOPIC= in front of what's in it:\n{TOPIC_FILE}")


if __name__ == "__main__":
    setup() if sys.argv[1:] == ["setup"] else print(__doc__)
