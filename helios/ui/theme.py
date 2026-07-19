"""Visual language for HELIOS — the Observatory system.

HELIOS is a solar instrument, so its palette is the sun's own: the false-color
canon NASA's Solar Dynamics Observatory assigns to each wavelength of the AIA
imager. Each channel isolates plasma at a different temperature, and the mission
renders each in a fixed hue — 171Å gold, 304Å chromospheric red, 211Å active-
region violet, 131Å flaring teal, 094Å green. HELIOS borrows that mapping so
colour *means* something: the reactor's state is a wavelength, and the hue tells
you which layer of the machine is lit — receiving, thinking, emitting — the way
an AIA frame tells you which layer of the corona is active.

The core stays gold in every state: the photosphere doesn't change colour, only
the corona around it does. Boldness is spent on the reactor; the chrome is quiet
hairline instrument plating. This is the single source of truth for colour.
"""

from __future__ import annotations

from PySide6.QtGui import QColor, QFont

# --- palette (hex) --------------------------------------------------------
# Warm void + the AIA 171Å gold that is HELIOS's resting colour.
VOID = "#070505"          # space — warm near-black background
PANEL = "#0e0a08"         # panel fill, barely lifted off the void
PANEL_EDGE = "#241811"    # hairline frame
PANEL_LIT = "#14100b"     # panel fill under a hovered / active row

EMBER = "#f0a838"         # AIA 171Å — the signature gold, primary accent
EMBER_BRIGHT = "#ffe0a0"  # filament / photosphere highlight
EMBER_DIM = "#7c5320"     # receded gold
EMBER_FAINT = "#33220f"   # faintest structure

TEXT = "#f1ddb9"          # warm off-white text
TEXT_DIM = "#9c7e55"      # secondary text

# Wavelength accents — each keyed to what that layer of plasma means, reused as
# HELIOS state colours so the hue encodes what the machine is doing.
WAVE_131 = "#57d6c6"      # 131Å teal   — listening (an open, receptive channel)
WAVE_211 = "#b083dd"      # 211Å violet — thinking (an active region churning)
WAVE_335 = "#5fa3ea"      # 335Å blue   — structural accent: links, data focus

OK = "#84d98f"            # AIA 094Å green — clean / success / delegating
ALERT = "#ff6f57"         # AIA 304Å chromospheric red — dirty / error

# State -> (accent hex, wavelength label). One source of truth so the reactor
# ring, the status readout, and the mic tint all agree on a state's colour.
STATE_ACCENT = {
    "idle":       (EMBER,     "171"),
    "listening":  (WAVE_131,  "131"),
    "thinking":   (WAVE_211,  "211"),
    "speaking":   (EMBER_BRIGHT, "171"),
    "delegating": (OK,        "094"),
}


# QColor helpers (with alpha) for the painter
def c(hex_str: str, alpha: int = 255) -> QColor:
    col = QColor(hex_str)
    col.setAlpha(alpha)
    return col


# --- fonts ----------------------------------------------------------------
# Only name fonts that exist on this platform: any missing family in the list
# makes Qt scan every installed font for aliases at startup, and (worse) a
# missing family in a Qt stylesheet is treated as a literal, not skipped.
import sys as _sys

_MONO_FAMILIES = ["Menlo"] if _sys.platform == "darwin" else ["Consolas"]
MONO_FAMILY = ", ".join(_MONO_FAMILIES)

# Display face: Rockwell, a geometric slab serif — observatory plate lettering,
# the engineer's blueprint slab. Verified present on this Mac; Charter (a
# transitional serif that also ships) is the fallback so the chrome degrades to
# a serif rather than the system sans if Rockwell ever goes missing.
_DISPLAY_FAMILIES = (["Rockwell", "Charter"] if _sys.platform == "darwin"
                     else ["Rockwell", "Georgia"])
DISPLAY_FAMILY = ", ".join(_DISPLAY_FAMILIES)


def mono(size: int, weight: QFont.Weight = QFont.Normal, spacing: float = 0.0) -> QFont:
    f = QFont()
    f.setFamilies(_MONO_FAMILIES)
    f.setStyleHint(QFont.StyleHint.Monospace)
    f.setPointSize(size)
    f.setWeight(weight)
    if spacing:
        f.setLetterSpacing(QFont.PercentageSpacing, 100 + spacing)
    return f


def display(size: int, weight: QFont.Weight = QFont.Normal, spacing: float = 0.0) -> QFont:
    f = QFont()
    f.setFamilies(_DISPLAY_FAMILIES)
    f.setStyleHint(QFont.StyleHint.Serif)
    f.setPointSize(size)
    f.setWeight(weight)
    if spacing:
        f.setLetterSpacing(QFont.PercentageSpacing, 100 + spacing)
    return f


# --- application stylesheet -----------------------------------------------
STYLESHEET = f"""
* {{
    color: {TEXT};
    font-family: {MONO_FAMILY};
    outline: none;
}}
QWidget#root {{ background: {VOID}; }}

QToolTip {{
    background: {PANEL_LIT};
    color: {TEXT};
    border: 1px solid {EMBER_DIM};
    padding: 5px 8px;
}}

/* --- plates: quiet hairline instrument panels --- */
QFrame.panel {{
    background: {PANEL};
    border: 1px solid {PANEL_EDGE};
    border-radius: 3px;
}}

QLabel.eyebrow {{
    color: {TEXT_DIM};
    font-size: 10px;
    letter-spacing: 3px;
}}
QLabel.wordmark {{
    font-family: {DISPLAY_FAMILY};
    color: {EMBER};
    font-size: 25px;
    letter-spacing: 7px;
}}
QLabel.plate_title {{
    font-family: {DISPLAY_FAMILY};
    color: {EMBER};
    font-size: 17px;
    letter-spacing: 3px;
}}
QLabel.panel_head {{
    color: {TEXT_DIM};
    font-size: 10px;
    letter-spacing: 3px;
}}
QLabel.telemetry {{ color: {TEXT_DIM}; font-size: 11px; }}
QLabel.hint {{ color: {TEXT_DIM}; font-size: 10px; }}
QLabel.status_ok {{ color: {OK}; font-size: 11px; }}
QLabel.status_alert {{ color: {ALERT}; font-size: 11px; }}

/* --- splitter handles: draggable dividers between panels --- */
QSplitter::handle {{ background: transparent; }}
QSplitter::handle:horizontal {{ width: 7px; }}
QSplitter::handle:vertical {{ height: 7px; }}
QSplitter::handle:hover {{ background: {EMBER_FAINT}; }}
QSplitter::handle:pressed {{ background: {EMBER_DIM}; }}

/* --- scrollbars: thin warm rails --- */
QScrollArea, QScrollArea > QWidget > QWidget {{ background: transparent; border: none; }}
QScrollBar:vertical {{ background: transparent; width: 6px; margin: 0; }}
QScrollBar::handle:vertical {{ background: {EMBER_FAINT}; border-radius: 3px; min-height: 24px; }}
QScrollBar::handle:vertical:hover {{ background: {EMBER_DIM}; }}
QScrollBar::add-line, QScrollBar::sub-line {{ height: 0; }}
QScrollBar::add-page, QScrollBar::sub-page {{ background: transparent; }}

/* --- command bar --- */
QLineEdit#command {{
    background: {PANEL};
    border: 1px solid {EMBER_DIM};
    border-radius: 3px;
    padding: 11px 15px;
    color: {TEXT};
    font-size: 14px;
    selection-background-color: {EMBER_DIM};
}}
QLineEdit#command:focus {{ border: 1px solid {EMBER}; background: {PANEL_LIT}; }}

/* --- action buttons: gold hairline, fills on press --- */
QPushButton.action {{
    background: transparent;
    border: 1px solid {EMBER_DIM};
    border-radius: 3px;
    padding: 9px 16px;
    color: {EMBER};
    font-size: 12px;
    letter-spacing: 1px;
}}
QPushButton.action:hover {{ background: {EMBER_FAINT}; border-color: {EMBER}; }}
QPushButton.action:pressed {{ background: {EMBER_DIM}; color: {VOID}; }}
QPushButton.action:checked {{ background: {EMBER}; color: {VOID}; border-color: {EMBER}; }}
QPushButton.action:disabled {{ color: {EMBER_DIM}; border-color: {EMBER_FAINT}; }}
QPushButton.mic[listening="true"] {{
    background: {WAVE_131}; color: {VOID}; border-color: {WAVE_131};
}}

/* --- dock: page navigation with a lit limb when active --- */
QPushButton.dock {{
    background: transparent;
    border: none;
    border-left: 2px solid transparent;
    border-radius: 0;
    padding: 9px 10px 9px 13px;
    color: {TEXT_DIM};
    font-size: 10px;
    letter-spacing: 1px;
    text-align: left;
}}
QPushButton.dock:hover {{ background: {PANEL_LIT}; color: {TEXT}; }}
QPushButton.dock:checked {{
    background: {PANEL_LIT};
    border-left: 2px solid {EMBER};
    color: {EMBER};
}}

/* --- lists --- */
QListWidget.projects {{
    background: transparent; border: none; font-size: 12px;
}}
QListWidget.projects::item {{ padding: 7px 8px; border-radius: 2px; }}
QListWidget.projects::item:selected {{ background: {EMBER_FAINT}; color: {EMBER_BRIGHT}; }}
QListWidget.projects::item:hover {{ background: {PANEL_LIT}; }}
"""
