"""The HELIOS main window: reactor, project rail, telemetry log, command bar.

Design intent (per the frontend-design pass): the reactor is the one loud
element; everything around it is quiet hairline instrument chrome. All heavy
work (agent calls, tool loops, git, transcription) runs off the UI thread and
reports back through Qt signals so the reactor keeps breathing smoothly.
"""

from __future__ import annotations

import html
import threading
import time

from PySide6.QtCore import Qt, QObject, QTimer, Signal
from PySide6.QtGui import QTextCursor, QTextCharFormat, QColor
from PySide6.QtWidgets import (
    QWidget, QFrame, QLabel, QLineEdit, QPushButton, QListWidget, QListWidgetItem,
    QTextEdit, QVBoxLayout, QHBoxLayout, QSizePolicy,
)

from . import theme
from .reactor import Reactor
from .settings import SettingsDialog
from ..core import voice as voice_mod
from ..core import loop as loop_mod
from ..core.agents import Registry
from ..core.brain import Reply


class Signals(QObject):
    replied = Signal(object)          # core.brain.Reply
    projects_ready = Signal(object)   # list[Project]
    transcribed = Signal(str)
    stream_start = Signal()
    stream_delta = Signal(str)
    stream_done = Signal(str)
    loop_event = Signal(str, str)     # (kind, payload)
    wake_command = Signal(str)
    wake_state = Signal(str)


class MainWindow(QWidget):
    def __init__(self, config, brain, ears):
        super().__init__()
        self.config = config
        self.brain = brain
        self.ears = ears
        self.signals = Signals()
        self._listening = False

        # wake-word listener (only if the mic is actually available)
        self.wake = None
        if getattr(ears, "available", False):
            self.wake = voice_mod.WakeListener(
                ears, config.wake_phrase,
                on_state=self.signals.wake_state.emit,
                on_command=self.signals.wake_command.emit,
            )
        self._wake_on = False

        self.setObjectName("root")
        self.setWindowTitle("HELIOS")
        self.resize(1160, 760)
        self.setStyleSheet(theme.STYLESHEET)

        self._build()
        self._connect()

        self._log("HELIOS", "online.", "system")
        self.reactor.set_state("speaking")
        if self.config.tts:
            voice_mod.speak("Helios online.")
        QTimer.singleShot(900, lambda: self._set_state("idle"))
        self._scan_projects()

        if self.config.wake_word and self.wake:
            self._set_wake(True)

        self._clock = QTimer(self)
        self._clock.timeout.connect(self._update_telemetry)
        self._clock.start(1000)
        self._update_telemetry()

    # -- layout -------------------------------------------------------------
    def _build(self):
        root = QVBoxLayout(self)
        root.setContentsMargins(18, 14, 18, 16)
        root.setSpacing(12)
        root.addLayout(self._build_topbar())

        middle = QHBoxLayout()
        middle.setSpacing(12)
        middle.addWidget(self._build_projects_panel(), 3)
        middle.addWidget(self._build_reactor_panel(), 5)
        middle.addWidget(self._build_log_panel(), 4)
        root.addLayout(middle, 1)

        root.addLayout(self._build_command_bar())

    def _build_topbar(self):
        bar = QHBoxLayout()
        left = QVBoxLayout()
        left.setSpacing(0)
        eyebrow = QLabel("AGENTIC COMMAND CENTER")
        eyebrow.setStyleSheet(f"color:{theme.TEXT_DIM}; font-size:10px; letter-spacing:2px;")
        wordmark = QLabel("H E L I O S")
        wordmark.setStyleSheet(f"color:{theme.EMBER}; font-size:22px; letter-spacing:6px;")
        left.addWidget(eyebrow)
        left.addWidget(wordmark)
        bar.addLayout(left)
        bar.addStretch()

        self.wake_btn = QPushButton("WAKE")
        self.wake_btn.setStyleSheet(self._btn_css())
        self.wake_btn.setEnabled(self.wake is not None)
        self.wake_btn.clicked.connect(lambda: self._set_wake(not self._wake_on))
        if self.wake is None:
            self.wake_btn.setToolTip("Wake word needs the voice extras + a mic.")
        bar.addWidget(self.wake_btn)

        gear = QPushButton("SETTINGS")
        gear.setStyleSheet(self._btn_css())
        gear.clicked.connect(self._open_settings)
        bar.addWidget(gear)

        self.telemetry = QLabel("")
        self.telemetry.setStyleSheet(f"color:{theme.TEXT_DIM}; font-size:11px;")
        self.telemetry.setAlignment(Qt.AlignRight | Qt.AlignVCenter)
        bar.addSpacing(14)
        bar.addWidget(self.telemetry)
        return bar

    def _panel(self, title):
        frame = QFrame()
        frame.setStyleSheet(
            f"QFrame{{background:{theme.PANEL};border:1px solid {theme.PANEL_EDGE};border-radius:4px;}}"
        )
        lay = QVBoxLayout(frame)
        lay.setContentsMargins(14, 12, 14, 14)
        lay.setSpacing(10)
        head = QLabel(title)
        head.setStyleSheet(f"color:{theme.TEXT_DIM}; font-size:10px; letter-spacing:3px;")
        lay.addWidget(head)
        return frame, lay

    def _build_projects_panel(self):
        frame, lay = self._panel("PROJECTS")
        self.project_list = QListWidget()
        self.project_list.setHorizontalScrollBarPolicy(Qt.ScrollBarAlwaysOff)
        self.project_list.setTextElideMode(Qt.ElideRight)
        self.project_list.setWordWrap(False)
        self.project_list.setStyleSheet(
            f"QListWidget{{background:transparent;border:none;font-size:12px;}}"
            f"QListWidget::item{{padding:6px 6px;}}"
            f"QListWidget::item:selected{{background:{theme.EMBER_FAINT};color:{theme.EMBER_BRIGHT};}}"
        )
        self.project_list.itemDoubleClicked.connect(self._open_selected)
        lay.addWidget(self.project_list, 1)
        rescan = QPushButton("RESCAN")
        rescan.setStyleSheet(self._btn_css())
        rescan.clicked.connect(self._scan_projects)
        lay.addWidget(rescan)
        return frame

    def _build_reactor_panel(self):
        wrap = QWidget()
        lay = QVBoxLayout(wrap)
        lay.setContentsMargins(0, 0, 0, 0)
        lay.setSpacing(6)
        self.reactor = Reactor()
        self.reactor.setSizePolicy(QSizePolicy.Expanding, QSizePolicy.Expanding)
        lay.addWidget(self.reactor, 1)
        self.state_label = QLabel("IDLE")
        self.state_label.setAlignment(Qt.AlignCenter)
        self.state_label.setStyleSheet(f"color:{theme.EMBER_DIM}; font-size:11px; letter-spacing:4px;")
        lay.addWidget(self.state_label)
        return wrap

    def _build_log_panel(self):
        frame, lay = self._panel("TELEMETRY")
        self.log = QTextEdit()
        self.log.setReadOnly(True)
        self.log.setStyleSheet(
            f"QTextEdit{{background:transparent;border:none;font-size:12px;color:{theme.TEXT};}}"
        )
        lay.addWidget(self.log, 1)
        return frame

    def _build_command_bar(self):
        bar = QHBoxLayout()
        bar.setSpacing(10)
        self.command = QLineEdit()
        self.command.setPlaceholderText("Speak or type a command…  (try: list projects)")
        self.command.setStyleSheet(
            f"QLineEdit{{background:{theme.PANEL};border:1px solid {theme.EMBER_DIM};"
            f"border-radius:4px;padding:10px 14px;color:{theme.TEXT};font-size:14px;}}"
            f"QLineEdit:focus{{border:1px solid {theme.EMBER};}}"
        )
        self.command.returnPressed.connect(self._submit_typed)
        bar.addWidget(self.command, 1)

        self.mic = QPushButton("🎙  HOLD")
        self.mic.setStyleSheet(self._btn_css())
        mic_ok = getattr(self.ears, "available", False) and self.config.voice_input
        self.mic.setEnabled(mic_ok)
        self.mic.pressed.connect(self._mic_down)
        self.mic.released.connect(self._mic_up)
        if not mic_ok:
            self.mic.setToolTip(getattr(self.ears, "reason", "voice input disabled"))
        bar.addWidget(self.mic)

        send = QPushButton("SEND")
        send.setStyleSheet(self._btn_css())
        send.clicked.connect(self._submit_typed)
        bar.addWidget(send)
        return bar

    def _btn_css(self):
        return (
            f"QPushButton{{background:transparent;border:1px solid {theme.EMBER_DIM};"
            f"border-radius:4px;padding:9px 15px;color:{theme.EMBER};font-size:12px;letter-spacing:1px;}}"
            f"QPushButton:hover{{background:{theme.EMBER_FAINT};border-color:{theme.EMBER};}}"
            f"QPushButton:disabled{{color:{theme.EMBER_DIM};border-color:{theme.EMBER_FAINT};}}"
            f"QPushButton:checked{{background:{theme.EMBER}; color:{theme.VOID};}}"
        )

    # -- signal wiring ------------------------------------------------------
    def _connect(self):
        s = self.signals
        s.replied.connect(self._on_reply)
        s.projects_ready.connect(self._on_projects)
        s.transcribed.connect(self._on_transcribed)
        s.stream_start.connect(self._on_stream_start)
        s.stream_delta.connect(self._on_stream_delta)
        s.stream_done.connect(self._on_stream_done)
        s.loop_event.connect(self._on_loop_event)
        s.wake_command.connect(self._on_wake_command)
        s.wake_state.connect(self._set_state)

    # -- command flow -------------------------------------------------------
    def _submit_typed(self):
        text = self.command.text().strip()
        if text:
            self.command.clear()
            self.submit(text)

    def submit(self, text: str):
        self._log("YOU", text, "you")
        self._set_state("thinking")
        action = self.brain.dispatch(text)
        if action.kind == "reply":
            self._on_reply(action.reply)
        else:
            threading.Thread(target=self._agent_turn, args=(action,), daemon=True).start()

    def _agent_turn(self, action):
        """Runs off the UI thread: tool loop, or streaming, or a plain ask."""
        agent = action.agent
        try:
            if self.config.tools_enabled:
                def emit(kind, payload):
                    if kind in ("tool", "observation", "error"):
                        self.signals.loop_event.emit(kind, payload)
                final = loop_mod.run(agent, self.brain, action.prompt, emit, action.context)
                self.signals.replied.emit(Reply(final))
            elif self.config.streaming:
                self.signals.stream_start.emit()
                acc = []
                for chunk in agent.stream(action.prompt, action.context):
                    acc.append(chunk)
                    self.signals.stream_delta.emit(chunk)
                self.signals.stream_done.emit("".join(acc).strip())
            else:
                self.signals.replied.emit(Reply(agent.ask(action.prompt, action.context)))
        except Exception as e:
            self.signals.replied.emit(Reply(f"{self.brain.registry.active} agent failed: {e}",
                                            level="error", speak=False))

    def _on_reply(self, reply):
        if reply.text:
            self._log("HELIOS", reply.text, reply.level)
            if self.config.tts and reply.speak and reply.level != "system":
                self._set_state("speaking")
                voice_mod.speak(reply.text)
                QTimer.singleShot(min(6000, 400 + len(reply.text) * 55),
                                  lambda: self._set_state("idle"))
                self._update_telemetry()
                return
        self._set_state("idle")
        self._update_telemetry()

    def _on_loop_event(self, kind, payload):
        if kind == "tool":
            self._log("→", payload, "system")
        elif kind == "observation":
            short = payload if len(payload) < 160 else payload[:157] + "…"
            self._log("·", short.replace("\n", " "), "system")
        elif kind == "error":
            self._log("HELIOS", payload, "error")

    # -- streaming display --------------------------------------------------
    def _on_stream_start(self):
        self._set_state("speaking")
        cur = self.log.textCursor()
        cur.movePosition(QTextCursor.End)
        fmt = QTextCharFormat()
        fmt.setForeground(QColor(theme.EMBER))
        cur.insertText("\nHELIOS ", fmt)
        self.log.setTextCursor(cur)

    def _on_stream_delta(self, chunk):
        cur = self.log.textCursor()
        cur.movePosition(QTextCursor.End)
        fmt = QTextCharFormat()
        fmt.setForeground(QColor(theme.TEXT))
        cur.insertText(chunk, fmt)
        sb = self.log.verticalScrollBar()
        sb.setValue(sb.maximum())

    def _on_stream_done(self, full):
        cur = self.log.textCursor()
        cur.movePosition(QTextCursor.End)
        cur.insertText("\n")
        if self.config.tts and full:
            voice_mod.speak(full)
            QTimer.singleShot(min(6000, 400 + len(full) * 55),
                              lambda: self._set_state("idle"))
        else:
            self._set_state("idle")

    # -- projects -----------------------------------------------------------
    def _scan_projects(self):
        self._set_state("thinking")
        threading.Thread(target=self._scan_work, daemon=True).start()

    def _scan_work(self):
        self.signals.projects_ready.emit(self.brain.refresh_projects())

    def _on_projects(self, found):
        self.project_list.clear()
        for p in found:
            dot, color = "○", theme.TEXT_DIM
            if p.is_git and p.dirty:
                dot, color = "●", theme.ALERT
            elif p.is_git:
                dot, color = "●", theme.OK
            item = QListWidgetItem(f" {dot}  {p.name}")
            item.setData(Qt.UserRole, p.name)
            item.setForeground(theme.c(color))
            item.setToolTip(p.status_label)
            self.project_list.addItem(item)
        self._set_state("idle")
        self._update_telemetry()

    def _open_selected(self, item):
        self.submit(f"open {item.data(Qt.UserRole)}")

    # -- voice: push-to-talk ------------------------------------------------
    def _mic_down(self):
        if not (getattr(self.ears, "available", False) and self.config.voice_input):
            return
        self._listening = True
        self._set_state("listening")
        self.mic.setText("● REC")
        threading.Thread(target=self.ears.start, daemon=True).start()

    def _mic_up(self):
        if not self._listening:
            return
        self._listening = False
        self.mic.setText("🎙  HOLD")
        self._set_state("thinking")
        threading.Thread(target=self._transcribe_work, daemon=True).start()

    def _transcribe_work(self):
        try:
            text = self.ears.stop()
        except Exception as e:
            self.signals.replied.emit(Reply(f"Mic error: {e}", level="error", speak=False))
            text = ""
        self.signals.transcribed.emit(text)

    def _on_transcribed(self, text):
        if text.strip():
            self.submit(text)
        else:
            self._set_state("idle")
            self._log("HELIOS", "I didn't catch that.", "system")

    # -- voice: wake word ---------------------------------------------------
    def _set_wake(self, on: bool):
        if self.wake is None:
            return
        self._wake_on = on
        self.wake_btn.setText("WAKE ●" if on else "WAKE")
        self.wake_btn.setStyleSheet(
            self._btn_css() + (f"QPushButton{{background:{theme.EMBER}; color:{theme.VOID};}}" if on else "")
        )
        if on:
            self.wake.start()
            self._log("HELIOS", f"Listening for '{self.config.wake_phrase}'.", "system")
        else:
            self.wake.stop()

    def _on_wake_command(self, text):
        if text.strip():
            self.submit(text)

    # -- chrome -------------------------------------------------------------
    def _open_settings(self):
        dlg = SettingsDialog(self.config, self)
        if dlg.exec():
            # Apply what can change live.
            self.brain.registry = Registry(self.config)
            self.brain.config = self.config
            if self.wake:
                self.wake.phrase = self.config.wake_phrase.lower().strip()
            self._log("HELIOS", "Settings saved.", "system")
            self._scan_projects()
            self._update_telemetry()

    def _set_state(self, state):
        if state not in ("idle", "listening", "thinking", "speaking"):
            state = "listening"
        self.reactor.set_state(state)
        self.state_label.setText(state.upper())
        col = {"idle": theme.EMBER_DIM, "listening": theme.EMBER,
               "thinking": theme.EMBER, "speaking": theme.EMBER_BRIGHT}[state]
        self.state_label.setStyleSheet(f"color:{col}; font-size:11px; letter-spacing:4px;")

    def _update_telemetry(self):
        clock = time.strftime("%H:%M:%S")
        agent = self.brain.registry.active.upper()
        n = len(self.brain.projects)
        mode = []
        if self.config.tools_enabled:
            mode.append("TOOLS")
        if self.config.streaming:
            mode.append("STREAM")
        if self._wake_on:
            mode.append("WAKE")
        tag = " ".join(mode) or "PLAIN"
        self.telemetry.setText(f"AGENT {agent}  ·  {n} PROJECTS  ·  {tag}  ·  {clock}")

    def _log(self, who, text, level):
        colors = {"you": theme.TEXT_DIM, "assistant": theme.TEXT,
                  "system": theme.EMBER_DIM, "error": theme.ALERT}
        color = colors.get(level, theme.TEXT)
        safe = html.escape(text).replace("\n", "<br>")
        who_col = theme.EMBER if level == "assistant" else theme.TEXT_DIM
        self.log.append(
            f'<div style="margin:2px 0;">'
            f'<span style="color:{who_col};font-size:10px;letter-spacing:1px;">{who} </span>'
            f'<span style="color:{color};">{safe}</span></div>'
        )
        sb = self.log.verticalScrollBar()
        sb.setValue(sb.maximum())
