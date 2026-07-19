"""The COMMAND page — the original mission-control layout, now one page
among several. It borrows the MainWindow's builder methods so all existing
attribute wiring (project_list, reactor, agent_panel, log) stays intact."""

from __future__ import annotations

from PySide6.QtCore import Qt
from PySide6.QtWidgets import QVBoxLayout, QWidget


class CommandPage(QWidget):
    def __init__(self, window):
        super().__init__()
        root = QVBoxLayout(self)
        root.setContentsMargins(0, 0, 0, 0)
        root.setSpacing(0)
        # Projects | reactor | agent across the top, telemetry below — every
        # divider draggable, the whole layout remembered across launches.
        top = window._splitter(
            "cmd.top", Qt.Horizontal,
            [window._build_projects_panel(),
             window._build_reactor_panel(),
             window._build_agent_panel()],
            default_sizes=[300, 440, 440])
        whole = window._splitter(
            "cmd.main", Qt.Vertical,
            [top, window._build_log_panel()],
            default_sizes=[560, 200])
        root.addWidget(whole)
