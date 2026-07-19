"""The HELIOS main window: reactor, project rail, telemetry log, command bar.

Design intent (per the frontend-design pass): the reactor is the one loud
element; everything around it is quiet hairline instrument chrome. All heavy
work (agent calls, tool loops, git, transcription) runs off the UI thread and
reports back through Qt signals so the reactor keeps breathing smoothly.
"""

from __future__ import annotations

import html
import re
import threading
import time

from PySide6.QtCore import Qt, QObject, QTimer, Signal, QByteArray
from PySide6.QtGui import QTextCursor, QTextCharFormat, QColor, QShortcut, QKeySequence
from PySide6.QtWidgets import (
    QWidget, QFrame, QLabel, QLineEdit, QPushButton, QListWidget, QListWidgetItem,
    QTextEdit, QVBoxLayout, QHBoxLayout, QSizePolicy, QStackedWidget, QSplitter,
)

from . import theme
from .agent_panel import AgentPanel
from .reactor import Reactor
from .settings import SettingsDialog
from .pages.agent_ops import AgentOpsPage
from .pages.command import CommandPage
from .pages.workspace_page import WorkspacePage
from .pages.connections_page import ConnectionsPage
from ..core import config as core_config
from ..core import voice as voice_mod
from ..core import loop as loop_mod
from ..core import dictation as dictation_mod
from ..core import shell as shell_mod
from ..core import hub_github
from ..core.cmd_history import CommandHistory
from ..core.agent_session import AgentSession
from ..core.agents import Registry
from ..core.brain import Reply
from ..core.converse import ConversationController


class HistoryLineEdit(QLineEdit):
    """The command input, with shell-style Up/Down recall of past commands.

    Call remember(text) when a command is submitted; Up/Down then walk the
    history the way a terminal does. Enter still fires returnPressed as usual.
    """

    def __init__(self, parent=None):
        super().__init__(parent)
        self._history = CommandHistory()

    def remember(self, command: str) -> None:
        self._history.add(command)

    def keyPressEvent(self, event):
        if event.key() == Qt.Key_Up:
            recalled = self._history.up()
            if recalled is not None:
                self.setText(recalled)
                self.end(False)
            return
        if event.key() == Qt.Key_Down:
            recalled = self._history.down()
            if recalled is not None:
                self.setText(recalled)
                self.end(False)
            return
        super().keyPressEvent(event)


class Signals(QObject):
    replied = Signal(object)          # core.brain.Reply
    projects_ready = Signal(object)   # list[Project]
    badge_ready = Signal(str, str)    # (project name, badge)
    transcribed = Signal(str)
    stream_start = Signal()
    stream_delta = Signal(str)
    stream_done = Signal(str)
    loop_event = Signal(str, str)     # (kind, payload)
    wake_command = Signal(str)
    wake_state = Signal(str)
    speech_done = Signal()            # TTS finished speaking a reply
    barged_in = Signal()              # user talked over HELIOS; speech was cut
    converse_utterance = Signal(str)  # user's spoken turn in conversation mode
    converse_end = Signal()           # conversation loop ended
    agent_event = Signal(str, str)    # (kind, text) from an embedded agent session


class MainWindow(QWidget):
    def __init__(self, config, brain, ears):
        super().__init__()
        self.config = config
        self.brain = brain
        self.ears = ears
        self.signals = Signals()
        self._listening = False
        self._badges: dict[str, str] = {}
        self._orbs: list = []
        self.page_widgets: dict = {}
        # State a background thread asked for while speech held the core.
        self._pending_state: str | None = None

        # Resizable-panel bookkeeping: dragging a divider coalesces into one
        # debounced config write instead of hammering the file every pixel.
        self._splitter_pending: dict = {}
        self._splitter_save = QTimer(self)
        self._splitter_save.setSingleShot(True)
        self._splitter_save.setInterval(500)
        self._splitter_save.timeout.connect(self._flush_splitter_states)

        # Completion-aware TTS + the back-and-forth conversation controller.
        self.speaker = voice_mod.Speaker(voice=self._resolve_voice(),
                                         rate=config.tts_rate)
        self.conversation = ConversationController(
            self.speaker, ears,
            on_state=self.signals.wake_state.emit,
            on_user=self.signals.converse_utterance.emit,
            on_end=self.signals.converse_end.emit,
            listen_seconds=6.0,
        )
        self._converse_on = False
        self.session = None

        # Cuts speech off when you talk over it. Only armed if you've enabled
        # it and the mic actually works.
        self.barge_in = None
        if config.barge_in and getattr(ears, "available", False):
            self.barge_in = voice_mod.BargeInWatcher(
                self.speaker,
                on_trigger=self.signals.barged_in.emit,
                threshold=config.barge_in_threshold,
            )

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
        self.resize(1380, 800)
        self.setStyleSheet(theme.STYLESHEET)

        self._build()
        self._connect()

        self._log("HELIOS", "online.", "system")
        # Warm the speech-to-text model now so the first mic press is instant.
        if self.config.voice_input and getattr(self.ears, "available", False):
            self.ears.preload()
        voices = voice_mod.installed_voices()
        if voices and all(v.quality == "compact" for v in voices):
            self._log("HELIOS", "Tip: download a Premium voice (System Settings → "
                      "Accessibility → Spoken Content → Manage Voices, e.g. 'Ava "
                      "(Premium)') and I'll use it automatically.", "system")
        self._set_state("speaking")
        # Greet with real completion timing; if conversing, listen afterwards.
        if self.config.tts and self.speaker.available:
            self.speaker.speak("Helios online.", on_done=self._greeting_done)
        else:
            QTimer.singleShot(900, lambda: self._set_state("idle"))
        self._scan_projects()

        if self.config.wake_word and self.wake:
            self._set_wake(True)
        if self.config.conversation and self.conversation.available:
            self._set_converse(True)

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

        body = QHBoxLayout()
        body.setSpacing(12)
        self.dock = QVBoxLayout()
        self.dock.setSpacing(6)
        dock_wrap = QWidget()
        dock_wrap.setLayout(self.dock)
        dock_wrap.setFixedWidth(178)
        body.addWidget(dock_wrap)

        self.stack = QStackedWidget()
        body.addWidget(self.stack, 1)
        root.addLayout(body, 1)

        root.addLayout(self._build_command_bar())
        self._rebuild_pages()

    # -- pages ----------------------------------------------------------------
    def _rebuild_pages(self):
        """(Re)build the dock buttons and page stack from config.pages."""
        # Retire the previous rebuild's shortcuts — QShortcuts are parented to
        # the window, so without this every create/delete stacks another set.
        for sc in getattr(self, "_page_shortcuts", []):
            sc.setEnabled(False)
            sc.deleteLater()
        self._page_shortcuts = []
        while self.dock.count():
            item = self.dock.takeAt(0)
            if item.widget():
                item.widget().deleteLater()
        while self.stack.count():
            w = self.stack.widget(0)
            self.stack.removeWidget(w)
            if w not in self.page_widgets.values():
                w.deleteLater()
        self._dock_buttons = {}

        for i, page in enumerate(self.config.pages):
            slug = page["slug"]
            if slug not in self.page_widgets:
                self.page_widgets[slug] = self._make_page(page)
            self.stack.addWidget(self.page_widgets[slug])
            btn = QPushButton(page["title"])
            btn.setCheckable(True)
            btn.setCursor(Qt.PointingHandCursor)
            btn.setProperty("class", "dock")
            btn.clicked.connect(lambda _=False, s=slug: self._show_page(s))
            self.dock.addWidget(btn)
            self._dock_buttons[slug] = btn
            if i < 9:
                self._page_shortcuts.append(
                    QShortcut(QKeySequence(f"Ctrl+{i + 1}"), self,
                              activated=lambda s=slug: self._show_page(s)))
        self.dock.addStretch()
        active = self.config.active_page or "command"
        if active not in self.page_widgets:
            active = "command"
        self._show_page(active)
        # Pages own the reactors, so (re)wire amplitude once they exist.
        self._wire_levels()

    def _make_page(self, page: dict) -> QWidget:
        if page["kind"] == "command":
            return CommandPage(self)
        if page["kind"] == "workspace":
            return WorkspacePage(self, page)
        if page["kind"] == "agent_ops":
            return AgentOpsPage(self)
        if page["kind"] == "connections":
            return ConnectionsPage(self, page)
        placeholder = QLabel(f"{page['title']} — page under construction")
        placeholder.setAlignment(Qt.AlignCenter)
        placeholder.setStyleSheet(f"color:{theme.TEXT_DIM};")
        return placeholder

    def _show_page(self, slug: str):
        widget = self.page_widgets.get(slug)
        if widget is None:
            return
        self.stack.setCurrentWidget(widget)
        if self.config.active_page != slug:
            # Persist dock-click navigation too, so HELIOS reopens on the
            # page that was actually showing (voice nav already saves).
            self.config.active_page = slug
            core_config.save(self.config)
        for s, b in self._dock_buttons.items():
            b.setChecked(s == slug)

    def _build_topbar(self):
        bar = QHBoxLayout()
        left = QVBoxLayout()
        left.setSpacing(1)
        eyebrow = QLabel("SOLAR OBSERVATORY · AGENTIC COMMAND")
        eyebrow.setProperty("class", "eyebrow")
        wordmark = QLabel("HELIOS")
        wordmark.setProperty("class", "wordmark")
        left.addWidget(eyebrow)
        left.addWidget(wordmark)
        bar.addLayout(left)
        bar.addStretch()

        self.dictate_btn = self._action_btn("DICTATE", checkable=True)
        self.dictate_btn.setEnabled(self.brain.dictation.available)
        self.dictate_btn.clicked.connect(self._toggle_dictation)
        if not self.brain.dictation.available:
            self.dictate_btn.setToolTip("Install Wisperflow to enable: pip install <path>/wisperflow")
        bar.addWidget(self.dictate_btn)

        self.converse_btn = self._action_btn("CONVERSE", checkable=True)
        self.converse_btn.setEnabled(self.conversation.available)
        self.converse_btn.clicked.connect(lambda: self._set_converse(not self._converse_on))
        if not self.conversation.available:
            self.converse_btn.setToolTip("Back-and-forth voice needs TTS + the voice extras + a mic.")
        bar.addWidget(self.converse_btn)

        self.wake_btn = self._action_btn("WAKE", checkable=True)
        self.wake_btn.setEnabled(self.wake is not None)
        self.wake_btn.clicked.connect(lambda: self._set_wake(not self._wake_on))
        if self.wake is None:
            self.wake_btn.setToolTip("Wake word needs the voice extras + a mic.")
        bar.addWidget(self.wake_btn)

        gear = self._action_btn("SETTINGS")
        gear.clicked.connect(self._open_settings)
        bar.addWidget(gear)

        self.telemetry = QLabel("")
        self.telemetry.setProperty("class", "telemetry")
        self.telemetry.setAlignment(Qt.AlignRight | Qt.AlignVCenter)
        bar.addSpacing(14)
        bar.addWidget(self.telemetry)
        return bar

    def _splitter(self, name, orientation, panes, default_sizes=None):
        """A resizable group: drag the handles between panes to re-size them.

        `name` must be stable across launches — it keys the saved divider
        positions, restored here if present so a dragged layout survives a
        restart. Panes never collapse to nothing, so a panel can't be lost
        behind a divider dragged to the edge.
        """
        sp = QSplitter(orientation)
        sp.setObjectName(name)
        sp.setChildrenCollapsible(False)
        sp.setHandleWidth(7)
        for w in panes:
            sp.addWidget(w)
        saved = self.config.splitter_states.get(name)
        restored = False
        if saved:
            restored = sp.restoreState(QByteArray.fromBase64(saved.encode()))
        if not restored and default_sizes:
            sp.setSizes(default_sizes)
        sp.splitterMoved.connect(lambda *_: self._queue_splitter_save(name, sp))
        return sp

    def _queue_splitter_save(self, name, sp):
        self._splitter_pending[name] = bytes(sp.saveState().toBase64()).decode()
        self._splitter_save.start()          # debounce; coalesces a drag

    def _flush_splitter_states(self):
        if not self._splitter_pending:
            return
        self.config.splitter_states.update(self._splitter_pending)
        self._splitter_pending.clear()
        core_config.save(self.config)

    def _panel(self, title):
        frame = QFrame()
        frame.setProperty("class", "panel")
        lay = QVBoxLayout(frame)
        lay.setContentsMargins(15, 13, 15, 15)
        lay.setSpacing(10)
        head = QLabel(title)
        head.setProperty("class", "panel_head")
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
        self.project_list.itemClicked.connect(self._focus_selected)      # single click = focus
        self.project_list.itemDoubleClicked.connect(self._open_selected)  # double = open
        lay.addWidget(self.project_list, 1)
        rescan = self._action_btn("RESCAN")
        rescan.clicked.connect(self._scan_projects)
        lay.addWidget(rescan)
        return frame

    def _build_reactor_panel(self):
        wrap = QWidget()
        lay = QVBoxLayout(wrap)
        lay.setContentsMargins(0, 0, 0, 0)
        lay.setSpacing(8)
        self.reactor = Reactor()
        self.reactor.setSizePolicy(QSizePolicy.Expanding, QSizePolicy.Expanding)
        lay.addWidget(self.reactor, 1)
        # Spectral readout: the state's wavelength beside its name, the one
        # place the AIA mapping is spelled out as an instrument caption.
        self.state_label = QLabel()
        self.state_label.setAlignment(Qt.AlignCenter)
        lay.addWidget(self.state_label)
        return wrap

    def _build_agent_panel(self):
        self.agent_panel = AgentPanel()
        self.agent_panel.stop_clicked.connect(self._stop_session)
        self.agent_panel.diff_clicked.connect(self._session_diff)
        self.agent_panel.continue_clicked.connect(
            lambda: (self.command.setFocus(), self.command.setText("continue ")))
        return self.agent_panel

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
        self.command = HistoryLineEdit()
        self.command.setObjectName("command")
        self.command.setPlaceholderText("Command, or $ to run a shell command (↑/↓ for history)…")
        self.command.returnPressed.connect(self._submit_typed)
        bar.addWidget(self.command, 1)

        self.mic = self._action_btn("🎙  HOLD")
        self.mic.setProperty("class", "action mic")
        mic_ok = getattr(self.ears, "available", False) and self.config.voice_input
        self.mic.setEnabled(mic_ok)
        self.mic.pressed.connect(self._mic_down)
        self.mic.released.connect(self._mic_up)
        if not mic_ok:
            self.mic.setToolTip(getattr(self.ears, "reason", "voice input disabled"))
        bar.addWidget(self.mic)

        send = self._action_btn("SEND")
        send.clicked.connect(self._submit_typed)
        bar.addWidget(send)
        return bar

    def _action_btn(self, text, checkable=False):
        """A gold hairline button styled by the shared .action stylesheet rule.

        Toggle buttons pass checkable=True and drive their lit state through
        setChecked — .action:checked fills them gold, so no per-widget CSS.
        """
        btn = QPushButton(text)
        btn.setProperty("class", "action")
        btn.setCursor(Qt.PointingHandCursor)
        if checkable:
            btn.setCheckable(True)
        return btn

    # -- signal wiring ------------------------------------------------------
    def _connect(self):
        s = self.signals
        s.replied.connect(self._on_reply)
        s.projects_ready.connect(self._on_projects)
        s.badge_ready.connect(self._on_badge)
        s.transcribed.connect(self._on_transcribed)
        s.stream_start.connect(self._on_stream_start)
        s.stream_delta.connect(self._on_stream_delta)
        s.stream_done.connect(self._on_stream_done)
        s.loop_event.connect(self._on_loop_event)
        s.wake_command.connect(self._on_wake_command)
        s.wake_state.connect(self._set_state)
        s.speech_done.connect(self._on_speech_done)
        s.barged_in.connect(self._on_barged_in)
        s.converse_utterance.connect(self._on_converse_utterance)
        s.converse_end.connect(self._on_converse_end)
        s.agent_event.connect(self._on_agent_event)

    # -- command flow -------------------------------------------------------
    def _submit_typed(self):
        text = self.command.text().strip()
        if text:
            self.command.remember(text)
            self.command.clear()
            self.submit(text)

    def submit(self, text: str):
        self._log("YOU", text, "you")
        self._set_state("thinking")
        prev_active = self.brain.active
        action = self.brain.dispatch(text)
        if action.kind == "reply":
            self._on_reply(action.reply)
            if self.brain.active != prev_active:   # a focus command changed the working project
                self._on_projects(self.brain.projects)
            if re.match(r"(?:use|set)\s+voice\s", text.strip(), re.I):
                self._apply_voice_config()          # live-apply, don't wait for restart
            return
        if action.kind == "page":
            self._on_reply(action.reply)
            self._show_page(action.prompt)
            return
        if action.kind in ("page_created", "page_deleted"):
            self._on_reply(action.reply)
            if action.kind == "page_deleted":
                self.page_widgets.pop(action.prompt, None)
                self._orbs[:] = [w.orb for w in self.page_widgets.values()
                                 if hasattr(w, "orb")]
            self._rebuild_pages()
            if action.kind == "page_created":
                self._show_page(action.prompt)
            return
        if action.kind == "session":
            self._start_session(action.provider, action.prompt)
            return
        if action.kind == "session_continue":
            self._continue_session(action.prompt)
            return
        if action.kind == "session_stop":
            self._stop_session()
            return
        if action.kind == "session_status":
            self._session_status()
            return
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

    # -- embedded agent sessions ---------------------------------------------
    def _start_session(self, provider: str, task: str, resume_id: str | None = None):
        if self.session and self.session.running:
            self._log("HELIOS", "An agent is already working — say 'stop agent' "
                      "first, or 'continue <instruction>' to add to it.", "error")
            self._set_state("delegating")
            return
        project = self.brain.active or "?"
        self.session = AgentSession(
            provider, task, cwd=self.brain.current_cwd(),
            on_event=self.signals.agent_event.emit, resume_id=resume_id)
        self.agent_panel.begin(provider, project, task)
        self._log("HELIOS", f"Delegating to {provider} in {project}: {task}", "system")
        self._set_state("delegating")
        self.session.start()

    def _continue_session(self, instruction: str):
        if not self.session or not self.session.session_id:
            self._log("HELIOS", "No session to continue — start one with "
                      "'have claude <task>'.", "error")
            self._set_state("idle")
            return
        if self.session.running:
            self._log("HELIOS", "The agent is still working — let it finish "
                      "or say 'stop agent'.", "error")
            self._set_state("delegating")
            return
        self._start_session(self.session.provider_name, instruction,
                            resume_id=self.session.session_id)

    def _stop_session(self):
        if self.session and self.session.running:
            self.session.stop()
            self._log("HELIOS", "Agent session stopped.", "system")
        self._set_state("idle")

    def _session_status(self):
        if self.session and self.session.running:
            mins = int(time.monotonic() - self.session.started_at) // 60
            self._log("HELIOS", f"{self.session.provider_name} is working on "
                      f"'{self.session.task}' ({mins}m in).", "system")
            self._set_state("delegating")
        else:
            self._log("HELIOS", "No agent session running.", "system")
            self._set_state("idle")

    def _session_diff(self):
        cwd = self.brain.current_cwd()

        def work():
            _code, out, _secs = shell_mod.run("git diff --stat", cwd=cwd, timeout=15)
            self.signals.replied.emit(
                Reply(out or "No changes in the working tree.",
                      level="system", speak=False))

        threading.Thread(target=work, daemon=True).start()

    def _on_agent_event(self, kind: str, text: str):
        if kind == "step":
            self.agent_panel.add_step(text)
        elif kind == "text":
            self.agent_panel.add_text(text)
        elif kind == "done":
            self.agent_panel.finish(text)
            self._set_state("idle")
            summary = text.strip() or "Agent finished."
            first = summary.split("\n")[0][:200]
            self._log(self.session.provider_name if self.session else "agent",
                      summary, "assistant")
            if self.config.tts:
                self._voice_reply(first)
        elif kind == "stopped":
            self.agent_panel.fail("stopped by you")
            self._set_state("idle")
        elif kind == "error":
            self.agent_panel.fail(text)
            self._set_state("idle")
            self._log("HELIOS", text, "error")

    def _on_reply(self, reply):
        if reply.text:
            self._log("HELIOS", reply.text, reply.level)
            spoken = self.config.tts and reply.speak and reply.level != "system"
            if spoken:
                self._voice_reply(reply.text)
                self._update_telemetry()
                return
            # Not spoken (utility/system reply). Keep the conversation going.
            if self._converse_on:
                self.conversation.prompt_turn()
                self._update_telemetry()
                return
        self._set_state("idle")
        self._update_telemetry()

    def _resolve_voice(self) -> str:
        if self.config.tts_voice and self.config.tts_voice != "auto":
            return self.config.tts_voice
        return voice_mod.best_voice(voice_mod.installed_voices())

    def _apply_voice_config(self):
        """Push the current config's voice/rate onto the live Speaker, so
        changes take effect immediately instead of only on next launch."""
        self.speaker.voice = self._resolve_voice()
        self.speaker.rate = self.config.tts_rate

    def _voice_reply(self, text: str):
        """Speak a reply. In conversation mode, listen for the reply afterward;
        otherwise just return to idle when speech actually ends."""
        self._set_state("speaking")
        if self._converse_on and self.conversation.active:
            self.conversation.deliver(text)          # speaks, then listens
        elif self.speaker.available:
            self.speaker.speak(text, on_done=self.signals.speech_done.emit)
        else:
            self._set_state("idle")
            return
        if self.barge_in:
            self.barge_in.start()

    def _on_speech_done(self):
        # Real TTS completion (replaces the old character-count estimate).
        # Hand the core to whatever asked for it while speech held it — a scan
        # that started mid-sentence is still running and should show through.
        if self.barge_in:
            self.barge_in.stop()
        if not self._converse_on:
            self._set_state(self._pending_state or "idle")

    def _on_barged_in(self):
        """You talked over HELIOS: speech is already cut, so take your turn."""
        self._log("HELIOS", "— interrupted —", "system")
        if self._converse_on and self.conversation.available:
            self.conversation.prompt_turn()
        else:
            self._set_state("idle")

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
            self._voice_reply(full)
        elif self._converse_on:
            self.conversation.prompt_turn()
        else:
            self._set_state("idle")

    # -- projects -----------------------------------------------------------
    def _scan_projects(self):
        self._set_state("thinking")
        # Drop cached badges so a repo whose PRs closed (or that went offline)
        # doesn't keep showing a stale △/✓; the scan re-populates the live ones.
        self._badges.clear()
        threading.Thread(target=self._scan_work, daemon=True).start()

    def _scan_work(self):
        found = self.brain.refresh_projects()
        self.signals.projects_ready.emit(found)
        for p in found:
            if not p.is_git:
                continue
            b = hub_github.badge(str(p.path))
            if b:
                self.signals.badge_ready.emit(p.name, b)

    def _on_projects(self, found):
        self.project_list.clear()
        for p in found:
            dot, color = "○", theme.TEXT_DIM
            if p.is_git and p.dirty:
                dot, color = "●", theme.ALERT
            elif p.is_git:
                dot, color = "●", theme.OK
            marker = "▸" if p.name == self.brain.active else " "
            base = f"{marker}{dot}  {p.name}"
            badge = self._badges.get(p.name, "")
            item = QListWidgetItem(f"{base}  {badge}" if badge else base)
            item.setData(Qt.UserRole, p.name)
            item.setData(Qt.UserRole + 1, base)
            item.setForeground(theme.c(theme.EMBER_BRIGHT if p.name == self.brain.active else color))
            item.setToolTip(p.status_label)
            self.project_list.addItem(item)
        self._set_state("idle")
        self._update_telemetry()

    def _focus_selected(self, item):
        # Single click focuses the project (sets the working directory) without
        # a round-trip through the agent.
        self.brain.active = item.data(Qt.UserRole)
        self._log("HELIOS", f"Now working in {self.brain.active}.", "system")
        self._on_projects(self.brain.projects)   # refresh the ▸ marker
        self._update_telemetry()

    def _open_selected(self, item):
        self.submit(f"open {item.data(Qt.UserRole)}")

    def _on_badge(self, name: str, badge: str):
        self._badges[name] = badge
        for i in range(self.project_list.count()):
            item = self.project_list.item(i)
            if item.data(Qt.UserRole) == name:
                item.setText(f"{item.data(Qt.UserRole + 1)}  {badge}")

    # -- voice: push-to-talk ------------------------------------------------
    def _mic_down(self):
        if not (getattr(self.ears, "available", False) and self.config.voice_input):
            return
        self._listening = True
        self._set_state("listening")
        self.mic.setText("● REC")
        self._set_mic_listening(True)
        threading.Thread(target=self.ears.start, daemon=True).start()

    def _mic_up(self):
        if not self._listening:
            return
        self._listening = False
        self.mic.setText("🎙  HOLD")
        self._set_mic_listening(False)
        self._set_state("thinking")
        threading.Thread(target=self._transcribe_work, daemon=True).start()

    def _set_mic_listening(self, on: bool):
        # Drive the .mic[listening="true"] rule (teal, matching the listening
        # state). Dynamic-property selectors need a manual repolish to take.
        self.mic.setProperty("listening", "true" if on else "false")
        self.mic.style().unpolish(self.mic)
        self.mic.style().polish(self.mic)

    def _transcribe_work(self):
        try:
            text = self.ears.stop()
        except Exception as e:
            self.signals.replied.emit(Reply(f"Mic error: {e}", level="error", speak=False))
            text = ""
        self.signals.transcribed.emit(text)

    def _on_transcribed(self, text):
        text = self._clean_voice(text)
        if text.strip():
            self.submit(text)
            return
        self._set_state("idle")
        # Distinguish "no audio reached us" (a permission/device problem) from
        # "audio arrived but held no words" — the former needs a real fix.
        if getattr(self.ears, "last_peak", 1.0) < 1e-3:
            dev = self.ears.input_device_name() or "your input device"
            self._log("HELIOS", f"No audio came through — input is “{dev}”. "
                      "Grant HELIOS microphone access in System Settings → "
                      "Privacy & Security → Microphone, then pick the right "
                      "input device.", "error")
        else:
            self._log("HELIOS", "I didn't catch that.", "system")

    def _clean_voice(self, text: str) -> str:
        """Run a raw voice transcript through Wisperflow's formatter when
        enabled — so spoken commands come out clean (fillers gone, spoken
        punctuation applied, your dictionary honored)."""
        if not text or not getattr(self.config, "wisperflow_format", True):
            return text
        return dictation_mod.format_transcript(text, getattr(self.config, "dictionary", {}))

    # -- Wisperflow dictation daemon ----------------------------------------
    def _toggle_dictation(self):
        daemon = self.brain.dictation
        if daemon.running:
            ok, msg = daemon.stop()
        else:
            ok, msg = daemon.start()
        self._log("HELIOS", msg, "system" if ok else "error")
        self._reflect_dictation()

    def _reflect_dictation(self):
        on = self.brain.dictation.running
        self.dictate_btn.setText("DICTATE ●" if on else "DICTATE")
        self.dictate_btn.setChecked(on)

    # -- voice: wake word ---------------------------------------------------
    def _set_wake(self, on: bool):
        if self.wake is None:
            return
        self._wake_on = on
        self.wake_btn.setText("WAKE ●" if on else "WAKE")
        self.wake_btn.setChecked(on)
        if on:
            if self._converse_on:        # one mic user at a time
                self._set_converse(False)
            self.wake.start()
            self._log("HELIOS", f"Listening for '{self.config.wake_phrase}'.", "system")
        else:
            self.wake.stop()

    def _on_wake_command(self, text):
        text = self._clean_voice(text)
        if text.strip():
            self.submit(text)

    # -- voice: back-and-forth conversation ---------------------------------
    def _greeting_done(self):
        if self.config.conversation and self.conversation.available:
            self.conversation.prompt_turn()   # start listening after "Helios online."
        else:
            # The boot project scan runs under the greeting; let it show now.
            self._set_state(self._pending_state or "idle")

    def _set_converse(self, on: bool):
        if not self.conversation.available:
            return
        self._converse_on = on
        self.converse_btn.setText("CONVERSE ●" if on else "CONVERSE")
        self.converse_btn.setChecked(on)
        if on:
            if self._wake_on:            # mutually exclusive with wake word
                self._set_wake(False)
            self.conversation.start()
            self._log("HELIOS", "Conversation mode on — I'll listen after I speak. "
                                 "Say 'stop' to end.", "system")
            self.conversation.prompt_turn()   # open the first turn immediately
        else:
            self.conversation.stop()

    def _on_converse_utterance(self, text):
        text = self._clean_voice(text)
        if text.strip():
            self.submit(text)            # produces a reply, which re-enters the loop

    def _on_converse_end(self):
        self._converse_on = False
        self.converse_btn.setText("CONVERSE")
        self.converse_btn.setChecked(False)
        self._log("HELIOS", "Conversation ended.", "system")
        self._set_state("idle")
        self._update_telemetry()

    # -- chrome -------------------------------------------------------------
    def _open_settings(self):
        dlg = SettingsDialog(self.config, self)
        if dlg.exec():
            # Apply what can change live.
            self.brain.registry = Registry(self.config)
            self.brain.config = self.config
            if self.wake:
                self.wake.phrase = self.config.wake_phrase.lower().strip()
            self._apply_voice_config()
            self._log("HELIOS", "Settings saved.", "system")
            self._scan_projects()
            self._update_telemetry()

    def _wire_levels(self):
        """Point every reactor at the speaker's live amplitude.

        Called after each page rebuild because workspace pages carry their own
        compact orb. When the speaker can't report amplitude the source stays
        None and the cores use their synthesized envelope instead.
        """
        source = (lambda: self.speaker.level) if self.speaker.has_live_level else None
        for orb in [self.reactor, *self._orbs]:
            orb.set_level_source(source)

    def _set_state(self, state):
        if state not in ("idle", "listening", "thinking", "speaking", "delegating"):
            state = "listening"
        # Speech owns the core for as long as sound is actually playing. Several
        # threads race to set state — a project scan finishing would otherwise
        # stomp "speaking" and blank the glow mid-sentence. Park the requested
        # state and apply it when the utterance ends.
        if state != "speaking" and self.speaker.is_speaking:
            self._pending_state = state
            return
        self._pending_state = None
        self._apply_state(state)

    def _apply_state(self, state):
        self.reactor.set_state(state)
        accent, wave = theme.STATE_ACCENT[state]
        # e.g.  171 Å · IDLE  — the wavelength dim, the state name in its hue.
        self.state_label.setText(
            f'<span style="color:{theme.TEXT_DIM};letter-spacing:2px;">{wave} Å</span>'
            f'<span style="color:{theme.TEXT_DIM};"> · </span>'
            f'<span style="color:{accent};letter-spacing:4px;">{state.upper()}</span>')
        self.state_label.setStyleSheet("font-size:11px;")
        for orb in self._orbs:
            orb.set_state(state)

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
        if self._converse_on:
            mode.append("CONVERSE")
        if self.brain.dictation.running:
            mode.append("DICTATE")
        tag = " ".join(mode) or "PLAIN"
        focus = f"FOCUS {self.brain.active.upper()}  ·  " if self.brain.active else ""
        self.telemetry.setText(f"AGENT {agent}  ·  {focus}{n} PROJECTS  ·  {tag}  ·  {clock}")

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

        page_widget = self.page_widgets.get(self.config.active_page)
        if isinstance(page_widget, WorkspacePage):
            page_widget.append_log(who, text, level)
            page_widget.refresh()
