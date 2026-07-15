"""AI agent backends.

An agent takes a prompt (plus some context about your projects) and returns
text. Backends are pluggable; the registry lets HELIOS switch between them by
voice or command. All HTTP is done with the standard library so the core has
no third-party dependencies.
"""

from __future__ import annotations

import json
import urllib.error
import urllib.request
from abc import ABC, abstractmethod
from typing import Iterator

SYSTEM = (
    "You are HELIOS, a terse, capable voice assistant that helps a developer "
    "manage their projects and think through problems. Answers are spoken "
    "aloud, so keep them short and clear — a sentence or two unless asked for "
    "detail. No markdown, no preamble."
)


class Agent(ABC):
    name: str = "agent"

    @abstractmethod
    def available(self) -> bool: ...

    @abstractmethod
    def ask(self, prompt: str, context: str = "") -> str: ...

    def stream(self, prompt: str, context: str = "") -> Iterator[str]:
        """Yield the answer in chunks. Default: one chunk from ask()."""
        yield self.ask(prompt, context)


class EchoAgent(Agent):
    """Offline default — works with zero configuration.

    It doesn't call a model; it acknowledges the command and reflects it back,
    so HELIOS is fully functional (project commands, voice, HUD) before you
    connect a real model.
    """

    name = "echo"

    def available(self) -> bool:
        return True

    def ask(self, prompt: str, context: str = "") -> str:
        return (
            f"I heard: {prompt.strip()}. I'm running offline — connect Gemini "
            f"or Claude in settings to have me actually think about that."
        )

    def stream(self, prompt: str, context: str = "") -> Iterator[str]:
        # Reveal the canned answer word-by-word so streaming UI is exercised
        # even before a real model is connected.
        for word in self.ask(prompt, context).split(" "):
            yield word + " "


class GeminiAgent(Agent):
    name = "gemini"
    ENDPOINT = "https://generativelanguage.googleapis.com/v1beta/models"

    def __init__(self, api_key: str, model: str = "gemini-flash-latest"):
        self.api_key = api_key
        self.model = model

    def available(self) -> bool:
        return bool(self.api_key)

    def ask(self, prompt: str, context: str = "") -> str:
        if not self.api_key:
            raise RuntimeError("No Gemini key set.")
        body = {
            "system_instruction": {"parts": [{"text": SYSTEM}]},
            "contents": [{"role": "user", "parts": [{"text": _joined(prompt, context)}]}],
            "generationConfig": {"temperature": 0.5},
        }
        url = f"{self.ENDPOINT}/{self.model}:generateContent"
        data = _post_json(url, body, {"x-goog-api-key": self.api_key})
        try:
            return "".join(
                p.get("text", "") for p in data["candidates"][0]["content"]["parts"]
            ).strip() or "(no response)"
        except (KeyError, IndexError):
            reason = data.get("promptFeedback", {}).get("blockReason")
            raise RuntimeError(f"Gemini returned no answer{f' ({reason})' if reason else ''}.")

    def stream(self, prompt, context=""):
        if not self.api_key:
            raise RuntimeError("No Gemini key set.")
        body = {
            "system_instruction": {"parts": [{"text": SYSTEM}]},
            "contents": [{"role": "user", "parts": [{"text": _joined(prompt, context)}]}],
            "generationConfig": {"temperature": 0.5},
        }
        url = f"{self.ENDPOINT}/{self.model}:streamGenerateContent?alt=sse"
        for evt in _sse(url, body, {"x-goog-api-key": self.api_key}):
            try:
                chunk = json.loads(evt)
                for part in chunk["candidates"][0]["content"]["parts"]:
                    if part.get("text"):
                        yield part["text"]
            except (json.JSONDecodeError, KeyError, IndexError):
                continue


class ClaudeAgent(Agent):
    name = "claude"
    ENDPOINT = "https://api.anthropic.com/v1/messages"

    def __init__(self, api_key: str, model: str = "claude-opus-4-8"):
        self.api_key = api_key
        self.model = model

    def available(self) -> bool:
        return bool(self.api_key)

    def ask(self, prompt: str, context: str = "") -> str:
        if not self.api_key:
            raise RuntimeError("No Anthropic key set.")
        body = {
            "model": self.model,
            "max_tokens": 1024,
            "system": SYSTEM,
            "messages": [{"role": "user", "content": _joined(prompt, context)}],
        }
        headers = {
            "x-api-key": self.api_key,
            "anthropic-version": "2023-06-01",
        }
        data = _post_json(self.ENDPOINT, body, headers)
        try:
            if data.get("stop_reason") == "refusal":
                return "I can't help with that one."
            return "".join(
                b.get("text", "") for b in data["content"] if b.get("type") == "text"
            ).strip() or "(no response)"
        except (KeyError, TypeError):
            raise RuntimeError(f"Claude error: {data.get('error', {}).get('message', 'unknown')}")

    def stream(self, prompt, context=""):
        if not self.api_key:
            raise RuntimeError("No Anthropic key set.")
        body = {
            "model": self.model,
            "max_tokens": 1024,
            "system": SYSTEM,
            "stream": True,
            "messages": [{"role": "user", "content": _joined(prompt, context)}],
        }
        headers = {"x-api-key": self.api_key, "anthropic-version": "2023-06-01"}
        for evt in _sse(self.ENDPOINT, body, headers):
            try:
                data = json.loads(evt)
            except json.JSONDecodeError:
                continue
            if data.get("type") == "content_block_delta":
                delta = data.get("delta", {})
                if delta.get("type") == "text_delta" and delta.get("text"):
                    yield delta["text"]


class Registry:
    """Holds all agents and tracks which one is active."""

    def __init__(self, config):
        self._agents: dict[str, Agent] = {
            "echo": EchoAgent(),
            "gemini": GeminiAgent(config.gemini_key, config.gemini_model),
            "claude": ClaudeAgent(config.anthropic_key, config.anthropic_model),
        }
        self.active = config.active_agent if config.active_agent in self._agents else "echo"

    def names(self) -> list[str]:
        return list(self._agents)

    def get(self, name: str) -> Agent | None:
        return self._agents.get(name)

    def current(self) -> Agent:
        return self._agents[self.active]

    def switch(self, name: str) -> tuple[bool, str]:
        agent = self._agents.get(name)
        if not agent:
            return False, f"No agent called '{name}'. I have: {', '.join(self._agents)}."
        if not agent.available():
            return False, f"{name.title()} isn't configured — add its API key in settings first."
        self.active = name
        return True, f"Switched to {name.title()}."


def _joined(prompt: str, context: str) -> str:
    return f"{context}\n\n{prompt}".strip() if context else prompt


def _sse(url: str, body: dict, headers: dict, timeout: int = 90):
    """Yield the `data:` payloads from a Server-Sent-Events stream."""
    req = urllib.request.Request(
        url,
        data=json.dumps(body).encode(),
        headers={"Content-Type": "application/json", "Accept": "text/event-stream", **headers},
        method="POST",
    )
    try:
        resp = urllib.request.urlopen(req, timeout=timeout)
    except urllib.error.HTTPError as e:
        detail = e.read().decode(errors="replace")
        if e.code == 429:
            raise RuntimeError("Rate limited — give it a moment.")
        raise RuntimeError(f"HTTP {e.code}: {detail[:200]}")
    except urllib.error.URLError as e:
        raise RuntimeError(f"Network error: {e.reason}")
    with resp:
        for raw in resp:
            line = raw.decode("utf-8", errors="replace").rstrip("\n")
            if line.startswith("data:"):
                payload = line[5:].strip()
                if payload and payload != "[DONE]":
                    yield payload


def _post_json(url: str, body: dict, headers: dict, timeout: int = 60) -> dict:
    req = urllib.request.Request(
        url,
        data=json.dumps(body).encode(),
        headers={"Content-Type": "application/json", **headers},
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            return json.loads(resp.read().decode())
    except urllib.error.HTTPError as e:
        detail = e.read().decode(errors="replace")
        try:
            detail = json.loads(detail).get("error", {}).get("message", detail)
        except json.JSONDecodeError:
            pass
        if e.code == 429:
            raise RuntimeError("Rate limited — give it a moment.")
        raise RuntimeError(f"HTTP {e.code}: {detail}")
    except urllib.error.URLError as e:
        raise RuntimeError(f"Network error: {e.reason}")
