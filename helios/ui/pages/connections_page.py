"""Friends & Connections — a people knowledgebase.

A list of the people you know on the left; a detail form on the right with how
you met, context, notes, and links. Edits save as you make them (on field
focus-out), so there's no save button to forget.
"""

from __future__ import annotations

from PySide6.QtCore import Qt
from PySide6.QtWidgets import (
    QFrame, QHBoxLayout, QLabel, QLineEdit, QListWidget, QListWidgetItem,
    QPlainTextEdit, QVBoxLayout, QWidget,
)

from .. import theme
from ..reactor import Reactor

_FIELD_CSS = (
    f"background:{theme.PANEL};border:1px solid {theme.PANEL_EDGE};"
    f"border-radius:3px;padding:7px 9px;color:{theme.TEXT};font-size:12px;")


class ConnectionsPage(QWidget):
    def __init__(self, window, page: dict):
        super().__init__()
        self.window = window
        self.page = page
        self.store = window.brain.connections_for(page["slug"])
        self._current = -1          # selected person index, -1 = none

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
        root.addLayout(head)
        window._orbs.append(self.orb)

        body = window._splitter(
            f"conn.{page['slug']}", Qt.Horizontal,
            [self._people_panel(), self._detail_panel()], default_sizes=[320, 680])
        root.addWidget(body, 1)

        self.refresh()
        self._show_detail(None)

    # -- left: the roster ----------------------------------------------------
    def _people_panel(self):
        frame, lay = self.window._panel("PEOPLE")
        self.people_list = QListWidget()
        self.people_list.setStyleSheet(
            "QListWidget{background:transparent;border:none;font-size:12px;}"
            "QListWidget::item{padding:6px 5px;}"
            f"QListWidget::item:selected{{background:{theme.EMBER_FAINT};color:{theme.EMBER_BRIGHT};}}")
        self.people_list.currentRowChanged.connect(self._select)
        lay.addWidget(self.people_list, 1)

        self.add_input = QLineEdit()
        self.add_input.setPlaceholderText("add person…")
        self.add_input.setStyleSheet(_FIELD_CSS)
        self.add_input.returnPressed.connect(self._add)
        lay.addWidget(self.add_input)
        return frame

    # -- right: the dossier --------------------------------------------------
    def _detail_panel(self):
        frame, lay = self.window._panel("DETAIL")
        self.detail = QWidget()
        form = QVBoxLayout(self.detail)
        form.setContentsMargins(0, 0, 0, 0)
        form.setSpacing(9)

        self.f_name = self._line(form, "NAME")
        self.f_met = self._line(form, "HOW / WHERE WE MET")
        self.f_context = self._line(form, "CONTEXT")
        self.f_notes = self._text(form, "NOTES")
        self.f_links = self._text(form, "LINKS · one per line", short=True)

        # save whenever a field loses focus
        for w in (self.f_name, self.f_met, self.f_context):
            w.editingFinished.connect(self._save_current)
        self.f_notes.focusOutEvent = self._wrap_focus_out(self.f_notes)
        self.f_links.focusOutEvent = self._wrap_focus_out(self.f_links)

        lay.addWidget(self.detail, 1)

        self.empty = QLabel("Select a person, or add one to begin.")
        self.empty.setAlignment(Qt.AlignCenter)
        self.empty.setStyleSheet(f"color:{theme.TEXT_DIM};font-size:12px;")
        lay.addWidget(self.empty, 1)
        return frame

    def _line(self, form, label):
        cap = QLabel(label)
        cap.setStyleSheet(f"color:{theme.TEXT_DIM};font-size:10px;letter-spacing:2px;")
        edit = QLineEdit()
        edit.setStyleSheet(_FIELD_CSS)
        form.addWidget(cap)
        form.addWidget(edit)
        return edit

    def _text(self, form, label, short=False):
        cap = QLabel(label)
        cap.setStyleSheet(f"color:{theme.TEXT_DIM};font-size:10px;letter-spacing:2px;")
        edit = QPlainTextEdit()
        edit.setStyleSheet(_FIELD_CSS)
        edit.setFixedHeight(64 if short else 120)
        form.addWidget(cap)
        form.addWidget(edit)
        return edit

    def _wrap_focus_out(self, widget):
        orig = type(widget).focusOutEvent

        def handler(event):
            self._save_current()
            orig(widget, event)
        return handler

    # -- data <-> widgets ----------------------------------------------------
    def refresh(self):
        self.people_list.blockSignals(True)
        self.people_list.clear()
        for p in self.store.people:
            self.people_list.addItem(QListWidgetItem(p["name"] or "(unnamed)"))
        self.people_list.blockSignals(False)
        if 0 <= self._current < len(self.store.people):
            self.people_list.setCurrentRow(self._current)

    def _add(self):
        person = self.store.add_person(self.add_input.text())
        if not person:
            return
        self.add_input.clear()
        self.refresh()
        self.people_list.setCurrentRow(len(self.store.people) - 1)

    def _select(self, row):
        self._current = row
        self._show_detail(row if 0 <= row < len(self.store.people) else None)

    def _show_detail(self, row):
        has = row is not None
        self.detail.setVisible(has)
        self.empty.setVisible(not has)
        if not has:
            return
        p = self.store.people[row]
        self.f_name.setText(p["name"])
        self.f_met.setText(p["met"])
        self.f_context.setText(p["context"])
        self.f_notes.setPlainText(p["notes"])
        self.f_links.setPlainText("\n".join(p["links"]))

    def _save_current(self):
        if not 0 <= self._current < len(self.store.people):
            return
        links = [l.strip() for l in self.f_links.toPlainText().splitlines() if l.strip()]
        changed_name = self.f_name.text().strip()
        self.store.update_person(
            self._current,
            name=changed_name,
            met=self.f_met.text().strip(),
            context=self.f_context.text().strip(),
            notes=self.f_notes.toPlainText().strip(),
            links=links,
        )
        # keep the roster label in sync if the name changed
        item = self.people_list.item(self._current)
        if item and item.text() != (changed_name or "(unnamed)"):
            item.setText(changed_name or "(unnamed)")
