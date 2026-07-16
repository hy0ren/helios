"""The COMMAND page — the original mission-control layout, now one page
among several. It borrows the MainWindow's builder methods so all existing
attribute wiring (project_list, reactor, agent_panel, log) stays intact."""

from __future__ import annotations

from PySide6.QtWidgets import QHBoxLayout, QVBoxLayout, QWidget


class CommandPage(QWidget):
    def __init__(self, window):
        super().__init__()
        root = QVBoxLayout(self)
        root.setContentsMargins(0, 0, 0, 0)
        root.setSpacing(12)
        middle = QHBoxLayout()
        middle.setSpacing(12)
        middle.addWidget(window._build_projects_panel(), 3)
        middle.addWidget(window._build_reactor_panel(), 4)
        middle.addWidget(window._build_agent_panel(), 4)
        root.addLayout(middle, 3)
        root.addWidget(window._build_log_panel(), 1)
