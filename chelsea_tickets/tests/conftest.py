"""Pin the clock for the whole suite.

The watcher reads the clock to decide whether a dated window has opened yet, and
the saved feed it is tested against was captured on 22 Aug 2026. Left on the real
clock, the tests pass or fail depending on today's date -- and on 1 Jan 2027 one
started failing, which blocked the live watcher (the tests gate it) for hours.

Tests that care about time pass `now` explicitly and are unaffected. To check the
suite does not depend on the pinned date, run it at another one:

    CHELSEA_TEST_NOW=2027-01-01T12:00:00+00:00 python -m pytest -q
"""

from __future__ import annotations

import os
from datetime import datetime, timezone

import pytest

import check_tickets
from chelsea import model

CAPTURED_AT = "2026-08-22T12:00:00+00:00"


@pytest.fixture(autouse=True)
def frozen_clock(monkeypatch):
    fixed = datetime.fromisoformat(os.environ.get("CHELSEA_TEST_NOW", CAPTURED_AT))

    class Frozen(datetime):
        @classmethod
        def now(cls, tz=None):
            return fixed if tz is None else fixed.astimezone(tz)

    monkeypatch.setattr(model, "datetime", Frozen)
    monkeypatch.setattr(check_tickets, "datetime", Frozen)
    yield fixed
