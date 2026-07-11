"""Agent tool-use loop (provider-agnostic).

Rather than depend on each provider's function-calling API, HELIOS uses a small
JSON protocol that works over any text model: the agent may reply with a single
JSON object `{"tool": name, "args": {...}}` to call a tool; HELIOS runs it and
feeds the result back; the loop repeats until the agent replies with plain text
(its final spoken answer). This keeps Echo/Gemini/Claude on one code path.
"""

from __future__ import annotations

import json
import re

from . import tools as tools_mod

MAX_STEPS = 6

_JSON_OBJ = re.compile(r"\{.*\}", re.DOTALL)


def _extract_tool_call(text: str):
    """Return (name, args) if the reply is a tool call, else None."""
    m = _JSON_OBJ.search(text.strip())
    if not m:
        return None
    try:
        obj = json.loads(m.group(0))
    except json.JSONDecodeError:
        return None
    if isinstance(obj, dict) and "tool" in obj:
        return obj["tool"], obj.get("args", {}) or {}
    return None


def system_instructions() -> str:
    return (
        "You can use tools to inspect and act on the developer's projects.\n"
        "To use a tool, reply with ONLY a JSON object on its own, no prose:\n"
        '  {"tool": "<name>", "args": { ... }}\n'
        "Available tools:\n"
        f"{tools_mod.describe()}\n"
        "After you receive a tool result, either call another tool or give your "
        "final answer as plain text (no JSON). Keep final answers to a sentence "
        "or two — they are spoken aloud."
    )


def run(agent, brain, user_text: str, emit, project_context: str = "") -> str:
    """Drive the loop. `emit(kind, payload)` is called for UI updates with
    kind in {"tool", "observation", "final", "error"}. Returns the final text.
    """
    context = system_instructions()
    if project_context:
        context += "\n\n" + project_context

    convo = f"User: {user_text}\n"
    for _ in range(MAX_STEPS):
        try:
            reply = agent.ask(f"{convo}HELIOS:", context=context)
        except Exception as e:
            emit("error", str(e))
            return f"Agent failed: {e}"

        call = _extract_tool_call(reply)
        if not call:
            emit("final", reply.strip())
            return reply.strip()

        name, args = call
        emit("tool", f"{name}({', '.join(f'{k}={v}' for k, v in args.items())})")
        observation = tools_mod.execute(name, args, brain)
        emit("observation", observation)
        convo += (
            f'HELIOS: {{"tool": "{name}", "args": {json.dumps(args)}}}\n'
            f"TOOL[{name}]: {observation}\n"
        )

    # Ran out of steps — ask for a wrap-up.
    try:
        final = agent.ask(convo + "HELIOS (final answer, no tools):", context=context)
    except Exception as e:
        return f"Agent failed: {e}"
    emit("final", final.strip())
    return final.strip()
