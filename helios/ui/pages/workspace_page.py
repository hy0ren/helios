"""A workspace page: tasks, notes & links, page log — plus the live orb."""

from __future__ import annotations

import html

from PySide6.QtCore import Qt, QUrl
from PySide6.QtGui import QDesktopServices
from PySide6.QtWidgets import (
    QFrame, QHBoxLayout, QLabel, QListWidget, QListWidgetItem, QTextEdit,
    QVBoxLayout, QWidget,
)

from .. import theme
from ..reactor import Reactor


class WorkspacePage(QWidget):
    def __init__(self, window, page: dict):
        super().__init__()
        self.window = window
        self.page = page
        self.workspace = window.brain.workspace_for(page["slug"])

        root = QVBoxLayout(self)
        root.setContentsMargins(0, 0, 0, 0)
        root.setSpacing(10)

        head = QHBoxLayout()
        title = QLabel(page["title"])
        title.setProperty("class", "plate_title")
        head.addWidget(title)
        head.addStretch()
        self.orb = Reactor(compact=True)
        self.orb.setFixedSize(140, 140)
        head.addWidget(self.orb)
        root.addLayout(head)              # fixed title bar
        window._orbs.append(self.orb)

        frame, lay = window._panel("PAGE LOG")
        self.log = QTextEdit()
        self.log.setReadOnly(True)
        self.log.setStyleSheet(
            f"QTextEdit{{background:transparent;border:none;font-size:12px;color:{theme.TEXT};}}")
        lay.addWidget(self.log, 1)

        # Tasks | notes side by side, log beneath — all dividers draggable and
        # persisted per page (the slug keys the saved sizes).
        slug = page["slug"]
        cols = window._splitter(
            f"ws.{slug}.cols", Qt.Horizontal,
            [self._tasks_panel(), self._notes_panel()], default_sizes=[500, 500])
        body = window._splitter(
            f"ws.{slug}.body", Qt.Vertical, [cols, frame], default_sizes=[420, 220])
        root.addWidget(body, 1)

        self.refresh()

    def _tasks_panel(self):
        frame, lay = self.window._panel("TASKS")
        hint = QLabel("add task: <text> · done <n> · remove task <n>")
        hint.setStyleSheet(f"color:{theme.TEXT_DIM}; font-size:10px;")
        self.task_list = QListWidget()
        self.task_list.setStyleSheet(
            "QListWidget{background:transparent;border:none;font-size:12px;}"
            "QListWidget::item{padding:5px 4px;}")
        self.task_list.itemChanged.connect(self._task_toggled)
        lay.addWidget(self.task_list, 1)
        lay.addWidget(hint)
        return frame

    def _notes_panel(self):
        frame, lay = self.window._panel("NOTES & LINKS")
        hint = QLabel("add note: <text> · add link: <url> [label]")
        hint.setStyleSheet(f"color:{theme.TEXT_DIM}; font-size:10px;")
        self.notes_list = QListWidget()
        self.notes_list.setWordWrap(True)
        self.notes_list.setStyleSheet(
            "QListWidget{background:transparent;border:none;font-size:12px;}"
            "QListWidget::item{padding:5px 4px;}")
        self.notes_list.itemActivated.connect(self._open_link)
        lay.addWidget(self.notes_list, 1)
        lay.addWidget(hint)
        return frame

    # -- data <-> widgets ------------------------------------------------------
    def refresh(self):
        self.task_list.blockSignals(True)
        self.task_list.clear()
        for t in self.workspace.tasks:
            item = QListWidgetItem(t["text"])
            item.setFlags(item.flags() | Qt.ItemIsUserCheckable)
            item.setCheckState(Qt.Checked if t["done"] else Qt.Unchecked)
            if t["done"]:
                item.setForeground(theme.c(theme.TEXT_DIM))
            self.task_list.addItem(item)
        self.task_list.blockSignals(False)

        self.notes_list.clear()
        for n in self.workspace.notes:
            self.notes_list.addItem(QListWidgetItem(f"• {n}"))
        for l in self.workspace.links:
            label = l["label"] or l["url"]
            item = QListWidgetItem(f"↗ {label}")
            item.setData(Qt.UserRole, l["url"])
            item.setForeground(theme.c(theme.EMBER))
            item.setToolTip(l["url"])
            self.notes_list.addItem(item)

    def _task_toggled(self, item):
        n = self.task_list.row(item) + 1
        self.workspace.set_done(n, item.checkState() == Qt.Checked)
        self.refresh()

    def _open_link(self, item):
        url = item.data(Qt.UserRole)
        if url:
            QDesktopServices.openUrl(QUrl(url))

    def append_log(self, who, text, level):
        colors = {"you": theme.TEXT_DIM, "assistant": theme.TEXT,
                  "system": theme.EMBER_DIM, "error": theme.ALERT}
        safe = html.escape(text).replace("\n", "<br>")
        self.log.append(
            f'<span style="color:{theme.TEXT_DIM};font-size:10px;">{who} </span>'
            f'<span style="color:{colors.get(level, theme.TEXT)};">{safe}</span>')
