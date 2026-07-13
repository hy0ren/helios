"""Back-and-forth voice conversation.

Ties the Speaker (completion-aware TTS) and Ears (mic transcription) into a
hands-free loop: HELIOS speaks a reply, and only *after* speech actually ends
does it open the mic for the user's next turn — so it never transcribes its own
voice. The transcribed turn is handed back to the app (on_user), which produces
the next reply and calls deliver() again, continuing the exchange.

This module is UI-agnostic and fully testable with fake speaker/ears.
"""

from __future__ import annotations

import threading

# Utterances that end the conversation.
STOP_PHRASES = (
    "stop", "exit", "goodbye", "good bye", "cancel", "never mind",
    "nevermind", "that's all", "thats all", "quiet", "shut up", "end conversation",
)


class ConversationController:
    def __init__(self, speaker, ears, on_state, on_user, on_end=None,
                 listen_seconds: float = 6.0, stop_phrases=STOP_PHRASES):
        self.speaker = speaker
        self.ears = ears
        self.on_state = on_state          # (state_str) -> None   e.g. "listening"
        self.on_user = on_user            # (text) -> None        the user's turn
        self.on_end = on_end              # () -> None            conversation ended
        self.listen_seconds = listen_seconds
        self.stop_phrases = tuple(stop_phrases)
        self.active = False

    @property
    def available(self) -> bool:
        return getattr(self.ears, "available", False) and getattr(self.speaker, "available", False)

    def start(self) -> bool:
        if not self.available:
            return False
        self.active = True
        return True

    def stop(self) -> None:
        was = self.active
        self.active = False
        self.speaker.stop()
        if was and self.on_end:
            self.on_end()

    def deliver(self, text: str) -> None:
        """Speak a reply; when it finishes, listen for the user's next turn."""
        self.speaker.speak(text, on_done=self._after_speaking)

    def prompt_turn(self) -> None:
        """Listen for the user's turn without speaking first (e.g. after a
        silent/utility reply). Runs off the caller's thread."""
        if not self.active:
            return
        threading.Thread(target=self._after_speaking, daemon=True).start()

    # -- internal -----------------------------------------------------------
    def _after_speaking(self) -> None:
        if not self.active:
            return
        self.on_state("listening")
        heard = self.ears.listen_for(self.listen_seconds)
        if not self.active:
            return
        low = heard.lower().strip()
        if not low or self._is_stop(low):
            self.stop()               # silence or a stop phrase ends the loop
            return
        self.on_user(heard.strip())

    def _is_stop(self, low: str) -> bool:
        cleaned = low.strip(" .!,?")
        return any(cleaned == p or low.startswith(p + " ") for p in self.stop_phrases)
