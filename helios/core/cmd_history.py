"""Command-line history — shell-style Up/Down recall for the command bar.

Pure logic (no Qt) so it's testable on its own. The UI's command input owns
one CommandHistory and calls add() on submit, up()/down() on arrow keys.
"""

from __future__ import annotations


class CommandHistory:
    def __init__(self) -> None:
        self._entries: list[str] = []
        # Cursor points at the "slot" the input is showing. len(entries) means
        # the fresh, not-yet-submitted line below the newest entry.
        self._cursor = 0

    def add(self, command: str) -> None:
        """Record a submitted command. Blanks and immediate repeats are
        ignored (like a shell with ignoredups)."""
        command = (command or "").strip()
        if not command:
            self._reset_cursor()
            return
        if not self._entries or self._entries[-1] != command:
            self._entries.append(command)
        self._reset_cursor()

    def up(self) -> str | None:
        """Move to an older command. Returns the text to show, or None if
        there's nothing older (empty history)."""
        if not self._entries:
            return None
        if self._cursor > 0:
            self._cursor -= 1
        return self._entries[self._cursor]

    def down(self) -> str | None:
        """Move to a newer command. Returns the text to show — "" when moving
        back onto the fresh line — or None if already on the fresh line."""
        if self._cursor >= len(self._entries):
            return None
        self._cursor += 1
        if self._cursor >= len(self._entries):
            return ""
        return self._entries[self._cursor]

    def _reset_cursor(self) -> None:
        self._cursor = len(self._entries)
