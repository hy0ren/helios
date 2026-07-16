"""The agent session panel — watch an embedded agent work, step by step."""

from __future__ import annotations

import time

from PySide6.QtCore import Qt, QTimer, Signal
from PySide6.QtWidgets import (
    QFrame, QHBoxLayout, QLabel, QListWidget, QListWidgetItem, QPushButton,
    QVBoxLayout,
)

from . import theme


class AgentPanel(QFrame):
    stop_clicked = Signal()
    diff_clicked = Signal()
    continue_clicked = Signal()

    def __init__(self, parent=None):
        super().__init__(parent)
        self.setStyleSheet(
            f"QFrame{{background:{theme.PANEL};border:1px solid {theme.PANEL_EDGE};"
            f"border-radius:4px;}}"
        )
        self._started = 0.0
        lay = QVBoxLayout(self)
        lay.setContentsMargins(14, 12, 14, 14)
        lay.setSpacing(8)

        head = QLabel("AGENT")
        head.setStyleSheet(f"color:{theme.TEXT_DIM};font-size:10px;letter-spacing:3px;")
        lay.addWidget(head)

        self.title = QLabel("no session")
        self.title.setStyleSheet(f"color:{theme.EMBER};font-size:12px;")
        self.title.setWordWrap(True)
        lay.addWidget(self.title)

        self.elapsed = QLabel("")
        self.elapsed.setStyleSheet(f"color:{theme.TEXT_DIM};font-size:10px;")
        lay.addWidget(self.elapsed)

        self.steps = QListWidget()
        self.steps.setWordWrap(True)
        self.steps.setStyleSheet(
            "QListWidget{background:transparent;border:none;font-size:11px;}"
            "QListWidget::item{padding:3px 2px;}"
        )
        lay.addWidget(self.steps, 1)

        row = QHBoxLayout()
        self.diff_btn = QPushButton("DIFF")
        self.cont_btn = QPushButton("CONTINUE")
        self.stop_btn = QPushButton("STOP")
        for b in (self.diff_btn, self.cont_btn, self.stop_btn):
            b.setStyleSheet(
                f"QPushButton{{background:transparent;border:1px solid {theme.EMBER_DIM};"
                f"border-radius:3px;padding:6px 10px;color:{theme.EMBER};font-size:10px;}}"
                f"QPushButton:hover{{background:{theme.EMBER_FAINT};}}"
                f"QPushButton:disabled{{color:{theme.TEXT_DIM};border-color:{theme.PANEL_EDGE};}}"
            )
            row.addWidget(b)
        lay.addLayout(row)
        self.diff_btn.clicked.connect(self.diff_clicked.emit)
        self.cont_btn.clicked.connect(self.continue_clicked.emit)
        self.stop_btn.clicked.connect(self.stop_clicked.emit)
        self.set_idle()

        self._clock = QTimer(self)
        self._clock.timeout.connect(self._tick)

    # -- session lifecycle ---------------------------------------------------
    def begin(self, provider: str, project: str, task: str) -> None:
        self._started = time.monotonic()
        self.title.setText(f"{provider} · {project} — {task}")
        self.steps.clear()
        self.add_step(f"session started ({provider})")
        for b in (self.diff_btn, self.cont_btn, self.stop_btn):
            b.setEnabled(True)
        self._clock.start(1000)
        self._tick()

    def add_step(self, text: str) -> None:
        item = QListWidgetItem(f"⚙ {text}")
        self.steps.addItem(item)
        self.steps.scrollToBottom()

    def add_text(self, text: str) -> None:
        item = QListWidgetItem(text.strip())
        item.setForeground(Qt.GlobalColor.lightGray)
        self.steps.addItem(item)
        self.steps.scrollToBottom()

    def finish(self, summary: str) -> None:
        self.add_step("✓ finished")
        if summary.strip():
            self.add_text(summary.strip())
        self._clock.stop()
        self.stop_btn.setEnabled(False)

    def fail(self, message: str) -> None:
        self.add_step(f"✗ {message}")
        self._clock.stop()
        self.stop_btn.setEnabled(False)

    def set_idle(self) -> None:
        self.title.setText("no session — try: have claude <task>")
        self.elapsed.setText("")
        for b in (self.diff_btn, self.cont_btn, self.stop_btn):
            b.setEnabled(False)

    def _tick(self) -> None:
        secs = int(time.monotonic() - self._started)
        self.elapsed.setText(f"{secs // 60}:{secs % 60:02d} elapsed")
