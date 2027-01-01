"""Where the hub keeps private things: a folder in your user profile, OUTSIDE
the repo, so a login or a topic name can never be committed by accident."""

from __future__ import annotations

import os
from pathlib import Path

PRIVATE_DIR = Path(os.environ.get("CARTHING_PRIVATE_DIR") or Path.home() / ".carthing")


def read_text(path: Path) -> str | None:
    try:
        return path.read_text(encoding="utf-8").strip() or None
    except OSError:
        return None


def write_text(path: Path, text: str) -> None:
    """Write to a side file, then swap it in: a crash half way through must not
    leave a broken login behind. Owner-only where the OS supports it."""
    path.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
    tmp = path.with_name(path.name + ".tmp")
    fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, "w", encoding="utf-8") as f:
        f.write(text)
    os.replace(tmp, path)
