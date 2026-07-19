"""Agent Ops — the live inventory of the user's Claude arsenal.

Scans ~/.claude on show (off the UI thread; the scanner caches for 60s) and
lists skills, agents, workflows and MCP servers. Launching happens through
the command bar: `run <skill> in <repo>` (handled by the brain)."""

from __future__ import annotations

import threading

from PySide6.QtCore import Qt, QObject, Signal
from PySide6.QtWidgets import (
    QHBoxLayout, QLabel, QListWidget, QListWidgetItem, QTreeWidget,
    QTreeWidgetItem, QVBoxLayout, QWidget,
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
        title.setProperty("class", "plate_title")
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

        frames = []

        # Skills column: a folder tree grouped by source plugin, so a large
        # pack (28 vercel skills, 23 personal) collapses into one clickable
        # folder instead of scrolling forever.
        sk_frame, sk_lay = window._panel("SKILLS")
        self.skills_header = sk_lay.itemAt(0).widget()
        self.skills_tree = QTreeWidget()
        self.skills_tree.setHeaderHidden(True)
        self.skills_tree.setIndentation(14)
        self.skills_tree.setStyleSheet(
            "QTreeWidget{background:transparent;border:none;font-size:11px;}"
            "QTreeWidget::item{padding:3px 2px;}"
            f"QTreeWidget::item:selected{{background:{theme.EMBER_FAINT};color:{theme.EMBER_BRIGHT};}}")
        self.skills_tree.itemActivated.connect(self._skill_activated)
        sk_lay.addWidget(self.skills_tree, 1)
        frames.append(sk_frame)

        # The remaining columns stay flat lists.
        self._lists = {}
        for key, label in (("agents", "AGENTS"), ("workflows", "WORKFLOWS"),
                           ("mcps", "MCP SERVERS")):
            frame, lay = window._panel(label)
            lst = QListWidget()
            lst.setStyleSheet(
                "QListWidget{background:transparent;border:none;font-size:11px;}"
                "QListWidget::item{padding:4px 3px;}")
            lay.addWidget(lst, 1)
            frames.append(frame)
            self._lists[key] = (frame, lay.itemAt(0).widget(), lst)  # (frame, header, list)
        # Four columns, each divider draggable and remembered.
        cols = window._splitter("ops.cols", Qt.Horizontal, frames,
                                default_sizes=[1, 1, 1, 1])
        root.addWidget(cols, 1)

    def showEvent(self, event):
        super().showEvent(event)
        threading.Thread(
            target=lambda: self._signals.scanned.emit(agent_inventory.scan()),
            daemon=True).start()

    def _render(self, inventory: dict):
        self._render_skills(inventory.get("skills", []))
        labels = {"agents": "AGENTS", "workflows": "WORKFLOWS", "mcps": "MCP SERVERS"}
        for key, (_frame, header, lst) in self._lists.items():
            entries = inventory.get(key, [])
            header.setText(f"{labels[key]} ({len(entries)})")
            lst.clear()
            for e in entries:
                item = QListWidgetItem(f"• {e['name']}")
                if e.get("description"):
                    item.setToolTip(e["description"])
                lst.addItem(item)

    def _render_skills(self, entries: list):
        # Fold skills under their source folder; each folder shows its count
        # and stays collapsed so the column reads as a short list of packs.
        groups: dict[str, list] = {}
        for e in entries:
            groups.setdefault(e.get("group") or "other", []).append(e)
        self.skills_header.setText(f"SKILLS ({len(entries)} · {len(groups)} folders)")
        self.skills_tree.clear()
        for group in sorted(groups):
            items = sorted(groups[group], key=lambda e: e["name"])
            folder = QTreeWidgetItem(self.skills_tree, [f"{group}  ({len(items)})"])
            folder.setForeground(0, theme.c(theme.EMBER))
            folder.setFirstColumnSpanned(True)
            for e in items:
                child = QTreeWidgetItem(folder, [e["name"]])
                child.setForeground(0, theme.c(theme.TEXT))
                child.setData(0, Qt.UserRole, e["name"])
                if e.get("description"):
                    child.setToolTip(0, e["description"])
        self.skills_tree.collapseAll()

    def _skill_activated(self, item, _col):
        # A leaf skill drops its launch command into the command bar, ready to
        # add a repo; folders just toggle open/closed.
        name = item.data(0, Qt.UserRole)
        if not name:
            item.setExpanded(not item.isExpanded())
            return
        self.window.command.setText(f"run {name} in ")
        self.window.command.setFocus()
