"""Visual language for HELIOS — palette, fonts, stylesheet.

Palette derived from the reference image: warm void black, ember gold, bright
filament gold. Boldness is spent on the reactor; panels are quiet hairline
chrome. This is the single source of truth for color.
"""

from __future__ import annotations

from PySide6.QtGui import QColor, QFont

# --- palette (hex) ---
VOID = "#070503"          # warm near-black background
PANEL = "#0d0a06"         # panel fill, barely lifted
PANEL_EDGE = "#2a1c0c"    # hairline frame
EMBER = "#ff9d2f"         # the signature amber
EMBER_BRIGHT = "#ffd98a"  # filament highlight / core
EMBER_DIM = "#7a4e1c"     # receded amber
EMBER_FAINT = "#3a2610"   # faintest structure
TEXT = "#f3d9ab"          # warm off-white text
TEXT_DIM = "#977449"      # secondary text
OK = "#8fd48a"            # clean / success
ALERT = "#e8663f"         # dirty / error

# QColor helpers (with alpha) for the painter
def c(hex_str: str, alpha: int = 255) -> QColor:
    col = QColor(hex_str)
    col.setAlpha(alpha)
    return col

# --- fonts ---
# Only name fonts that exist on this platform: any missing family in the list
# (SF Mono isn't exposed to third-party apps; Consolas is Windows-only) makes
# Qt scan every installed font for aliases at startup.
import sys as _sys

# Qt stylesheets treat every name in font-family as a literal family (even
# "monospace"), so list only fonts that ship with the platform.
_MONO_FAMILIES = ["Menlo"] if _sys.platform == "darwin" else ["Consolas"]
MONO_FAMILY = ", ".join(_MONO_FAMILIES)

def mono(size: int, weight: QFont.Weight = QFont.Normal, spacing: float = 0.0) -> QFont:
    f = QFont()
    f.setFamilies(_MONO_FAMILIES)
    f.setStyleHint(QFont.StyleHint.Monospace)
    f.setPointSize(size)
    f.setWeight(weight)
    if spacing:
        f.setLetterSpacing(QFont.PercentageSpacing, 100 + spacing)
    return f

# --- application stylesheet ---
STYLESHEET = f"""
* {{
    color: {TEXT};
    font-family: {MONO_FAMILY};
    outline: none;
}}
QWidget#root {{ background: {VOID}; }}

QFrame.panel {{
    background: {PANEL};
    border: 1px solid {PANEL_EDGE};
    border-radius: 4px;
}}

QLabel.eyebrow {{
    color: {TEXT_DIM};
    font-size: 10px;
    letter-spacing: 2px;
}}
QLabel.wordmark {{
    color: {EMBER};
    font-size: 22px;
    letter-spacing: 8px;
}}
QLabel.telemetry {{ color: {TEXT_DIM}; font-size: 11px; }}
QLabel.status_ok {{ color: {OK}; font-size: 11px; }}
QLabel.status_alert {{ color: {ALERT}; font-size: 11px; }}

QScrollArea, QScrollArea > QWidget > QWidget {{ background: transparent; border: none; }}
QScrollBar:vertical {{ background: transparent; width: 6px; margin: 0; }}
QScrollBar::handle:vertical {{ background: {EMBER_FAINT}; border-radius: 3px; }}
QScrollBar::add-line, QScrollBar::sub-line {{ height: 0; }}

QLineEdit#command {{
    background: {PANEL};
    border: 1px solid {EMBER_DIM};
    border-radius: 4px;
    padding: 10px 14px;
    color: {TEXT};
    font-size: 14px;
    selection-background-color: {EMBER_DIM};
}}
QLineEdit#command:focus {{ border: 1px solid {EMBER}; }}

QPushButton.action {{
    background: transparent;
    border: 1px solid {EMBER_DIM};
    border-radius: 4px;
    padding: 9px 16px;
    color: {EMBER};
    font-size: 12px;
    letter-spacing: 1px;
}}
QPushButton.action:hover {{ background: {EMBER_FAINT}; border-color: {EMBER}; }}
QPushButton.action:pressed {{ background: {EMBER_DIM}; }}
QPushButton.mic[listening="true"] {{
    background: {ALERT}; color: {VOID}; border-color: {ALERT};
}}

QListWidget.projects {{
    background: transparent; border: none; font-size: 12px;
}}
QListWidget.projects::item {{ padding: 7px 8px; border-radius: 3px; }}
QListWidget.projects::item:selected {{ background: {EMBER_FAINT}; color: {EMBER_BRIGHT}; }}
QListWidget.projects::item:hover {{ background: #140d05; }}
"""
