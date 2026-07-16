"""Tests for shell-style command history recall."""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from helios.core.cmd_history import CommandHistory


def test_empty_history_up_down_noops():
    h = CommandHistory()
    assert h.up() is None
    assert h.down() is None


def test_up_walks_from_newest_to_oldest():
    h = CommandHistory()
    for c in ("$ git status", "$ npm test", "focus helios"):
        h.add(c)
    assert h.up() == "focus helios"     # newest first
    assert h.up() == "$ npm test"
    assert h.up() == "$ git status"     # oldest
    assert h.up() == "$ git status"     # stays at oldest


def test_down_returns_toward_fresh_line():
    h = CommandHistory()
    for c in ("a", "b", "c"):
        h.add(c)
    h.up(); h.up(); h.up()              # now at oldest "a"
    assert h.down() == "b"
    assert h.down() == "c"
    assert h.down() == ""               # back on the fresh, empty line
    assert h.down() is None             # already fresh — nothing newer


def test_blanks_and_immediate_repeats_ignored():
    h = CommandHistory()
    h.add("$ ls")
    h.add("   ")                        # blank ignored
    h.add("$ ls")                       # immediate dup ignored
    h.add("$ pwd")
    assert h.up() == "$ pwd"
    assert h.up() == "$ ls"
    assert h.up() == "$ ls"             # only one "$ ls" recorded


def test_add_resets_cursor_to_fresh_line():
    h = CommandHistory()
    h.add("one")
    h.add("two")
    h.up()                             # showing "two"
    h.add("three")                     # submitting resets the cursor
    assert h.up() == "three"           # next Up starts from the newest again
