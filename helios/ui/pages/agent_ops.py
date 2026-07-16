"""Agent Ops — the live inventory of the user's Claude arsenal.

Scans ~/.claude on show (off the UI thread; the scanner caches for 60s) and
lists skills, agents, workflows and MCP servers. Launching happens through
the command bar: `run <skill> in <repo>` (handled by the brain)."""

from __future__ import annotations

import threading

from PySide6.QtCore import QObject, Signal
from PySide6.QtWidgets import (
    QHBoxLayout, QLabel, QListWidget, QListWidgetItem, QVBoxLayout, QWidget,
)

from .. import theme
from ..reactor import Reactor
from ...core import agent_inventory


class _OpsSignals(QObject):
    scanned = Signal(object)      # inventory dict


class AgentOpsPage(QWidget):
    def __init__(self, window):
        super().__init__()
        self.window = window
        self._signals = _OpsSignals()
        self._signals.scanned.connect(self._render)

        root = QVBoxLayout(self)
        root.setContentsMargins(0, 0, 0, 0)
        root.setSpacing(10)

        head = QHBoxLayout()
        title = QLabel("AGENT OPS")
        title.setStyleSheet(f"color:{theme.EMBER}; font-size:18px; letter-spacing:4px;")
        head.addWidget(title)
        head.addStretch()
        self.orb = Reactor(compact=True)
        self.orb.setFixedSize(140, 140)
        head.addWidget(self.orb)
        root.addLayout(head)
        window._orbs.append(self.orb)

        hint = QLabel("Launch: run <skill-or-workflow> [args] in <repo> — output "
                      "streams to the COMMAND page's agent panel.")
        hint.setStyleSheet(f"color:{theme.TEXT_DIM}; font-size:11px;")
        root.addWidget(hint)

        cols = QHBoxLayout()
        cols.setSpacing(12)
        self._lists = {}
        for key, label in (("skills", "SKILLS"), ("agents", "AGENTS"),
                           ("workflows", "WORKFLOWS"), ("mcps", "MCP SERVERS")):
            frame, lay = window._panel(label)
            lst = QListWidget()
            lst.setStyleSheet(
                "QListWidget{background:transparent;border:none;font-size:11px;}"
                "QListWidget::item{padding:4px 3px;}")
            lay.addWidget(lst, 1)
            cols.addWidget(frame, 1)
            self._lists[key] = (frame, lay.itemAt(0).widget(), lst)  # (frame, header, list)
        root.addLayout(cols, 1)

    def showEvent(self, event):
        super().showEvent(event)
        threading.Thread(
            target=lambda: self._signals.scanned.emit(agent_inventory.scan()),
            daemon=True).start()

    def _render(self, inventory: dict):
        labels = {"skills": "SKILLS", "agents": "AGENTS",
                  "workflows": "WORKFLOWS", "mcps": "MCP SERVERS"}
        for key, (_frame, header, lst) in self._lists.items():
            entries = inventory.get(key, [])
            header.setText(f"{labels[key]} ({len(entries)})")
            lst.clear()
            for e in entries:
                item = QListWidgetItem(f"• {e['name']}")
                if e.get("description"):
                    item.setToolTip(e["description"])
                lst.addItem(item)
