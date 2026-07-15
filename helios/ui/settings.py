"""In-app settings — edit config.json without leaving HELIOS.

Saving writes the config file and applies what can change live (agent keys,
active agent, projects dir, streaming/tools/tts). Voice-input and wake changes
that need the microphone are applied where possible and otherwise take effect
on restart; the dialog says so.
"""

from __future__ import annotations

from dataclasses import asdict

from PySide6.QtWidgets import (
    QDialog, QVBoxLayout, QFormLayout, QLineEdit, QComboBox, QCheckBox,
    QPushButton, QLabel, QHBoxLayout,
)

from . import theme
from ..core import config as config_mod


class SettingsDialog(QDialog):
    def __init__(self, config, parent=None):
        super().__init__(parent)
        self.config = config
        self.setWindowTitle("HELIOS · Settings")
        self.setModal(True)
        self.setMinimumWidth(460)
        self.setStyleSheet(
            f"QDialog{{background:{theme.PANEL};}}"
            f"*{{color:{theme.TEXT};font-family:{theme.MONO_FAMILY};font-size:12px;}}"
            f"QLineEdit,QComboBox{{background:{theme.VOID};border:1px solid {theme.EMBER_DIM};"
            f"border-radius:3px;padding:6px 8px;}}"
            f"QLineEdit:focus,QComboBox:focus{{border-color:{theme.EMBER};}}"
        )
        self._build()

    def _build(self):
        root = QVBoxLayout(self)
        root.setContentsMargins(20, 18, 20, 18)
        root.setSpacing(12)

        head = QLabel("SETTINGS")
        head.setStyleSheet(f"color:{theme.EMBER}; letter-spacing:4px; font-size:13px;")
        root.addWidget(head)

        form = QFormLayout()
        form.setSpacing(9)

        self.projects_dir = QLineEdit(self.config.projects_dir)
        form.addRow("Projects folder", self.projects_dir)

        self.active_agent = QComboBox()
        self.active_agent.addItems(["echo", "gemini", "claude"])
        self.active_agent.setCurrentText(self.config.active_agent)
        form.addRow("Active agent", self.active_agent)

        self.gemini_key = QLineEdit(self.config.gemini_key)
        self.gemini_key.setEchoMode(QLineEdit.Password)
        self.gemini_key.setPlaceholderText("free at aistudio.google.com/apikey")
        form.addRow("Gemini key", self.gemini_key)

        self.anthropic_key = QLineEdit(self.config.anthropic_key)
        self.anthropic_key.setEchoMode(QLineEdit.Password)
        form.addRow("Anthropic key", self.anthropic_key)

        self.anthropic_model = QLineEdit(self.config.anthropic_model)
        form.addRow("Claude model", self.anthropic_model)

        from ..core import voice as voice_mod
        self.tts_voice = QComboBox()
        self.tts_voice.addItem("auto")
        for v in voice_mod.installed_voices():
            if v.lang.startswith("en"):
                self.tts_voice.addItem(v.name)
        self.tts_voice.setCurrentText(self.config.tts_voice or "auto")
        form.addRow("Voice", self.tts_voice)

        self.tts_rate = QLineEdit(str(self.config.tts_rate or 0))
        self.tts_rate.setPlaceholderText("words/min, 0 = default")
        form.addRow("Speech rate", self.tts_rate)

        root.addLayout(form)

        self.tts = self._check("Speak responses aloud", self.config.tts)
        self.streaming = self._check("Stream responses live", self.config.streaming)
        self.tools_enabled = self._check("Let the agent use project tools", self.config.tools_enabled)
        self.voice_input = self._check("Microphone input (needs voice extras)", self.config.voice_input)
        self.wake_word = self._check("Always-listening wake word", self.config.wake_word)
        self.conversation = self._check("Back-and-forth voice conversation", self.config.conversation)
        self.agent_shell = self._check("Let the agent run shell commands (safe-guarded)", self.config.agent_shell)
        self.wisperflow_format = self._check("Clean spoken commands with Wisperflow", self.config.wisperflow_format)
        for c in (self.tts, self.streaming, self.tools_enabled, self.voice_input,
                  self.wake_word, self.conversation, self.agent_shell, self.wisperflow_format):
            root.addWidget(c)

        self.wake_phrase = QLineEdit(self.config.wake_phrase)
        wp = QFormLayout()
        wp.addRow("Wake phrase", self.wake_phrase)
        root.addLayout(wp)

        note = QLabel("Keys are stored locally in ~/.config/helios/config.json.\n"
                      "Microphone / wake changes take effect on restart.")
        note.setStyleSheet(f"color:{theme.TEXT_DIM}; font-size:10px;")
        root.addWidget(note)

        buttons = QHBoxLayout()
        buttons.addStretch()
        cancel = QPushButton("Cancel")
        save = QPushButton("Save")
        for b in (cancel, save):
            b.setStyleSheet(
                f"QPushButton{{background:transparent;border:1px solid {theme.EMBER_DIM};"
                f"border-radius:3px;padding:8px 18px;color:{theme.EMBER};}}"
                f"QPushButton:hover{{background:{theme.EMBER_FAINT};}}"
            )
        cancel.clicked.connect(self.reject)
        save.clicked.connect(self._save)
        buttons.addWidget(cancel)
        buttons.addWidget(save)
        root.addLayout(buttons)

    def _check(self, label, value):
        c = QCheckBox(label)
        c.setChecked(value)
        c.setStyleSheet(f"QCheckBox{{color:{theme.TEXT};}}")
        return c

    def _save(self):
        self.config.projects_dir = self.projects_dir.text().strip() or self.config.projects_dir
        self.config.active_agent = self.active_agent.currentText()
        self.config.gemini_key = self.gemini_key.text().strip()
        self.config.anthropic_key = self.anthropic_key.text().strip()
        self.config.anthropic_model = self.anthropic_model.text().strip() or "claude-opus-4-8"
        self.config.tts_voice = self.tts_voice.currentText() or "auto"
        try:
            self.config.tts_rate = max(0, int(self.tts_rate.text().strip() or "0"))
        except ValueError:
            self.config.tts_rate = 0
        self.config.tts = self.tts.isChecked()
        self.config.streaming = self.streaming.isChecked()
        self.config.tools_enabled = self.tools_enabled.isChecked()
        self.config.voice_input = self.voice_input.isChecked()
        self.config.wake_word = self.wake_word.isChecked()
        self.config.wake_phrase = self.wake_phrase.text().strip() or "helios"
        self.config.conversation = self.conversation.isChecked()
        self.config.agent_shell = self.agent_shell.isChecked()
        self.config.wisperflow_format = self.wisperflow_format.isChecked()
        config_mod.save(self.config)
        self.accept()
