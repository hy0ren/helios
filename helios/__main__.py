"""Launch HELIOS."""

from __future__ import annotations

import sys


def main() -> int:
    from .core import config as config_mod
    from .core.agents import Registry
    from .core.brain import Brain
    from .core.voice import Ears

    cfg = config_mod.load()
    # Ensure a config file exists so it's easy to edit / add keys.
    config_mod.save(cfg)

    try:
        import PySide6
        _unhide_qt_plugins(PySide6)
        from PySide6.QtWidgets import QApplication
    except ImportError:
        sys.stderr.write(
            "HELIOS needs PySide6 for its interface.\n"
            "  pip install PySide6\n"
            "(Core logic works without it — see the tests.)\n"
        )
        return 1

    from .ui.window import MainWindow

    registry = Registry(cfg)
    brain = Brain(cfg, registry)
    ears = Ears(model=cfg.whisper_model, compute=cfg.whisper_compute,
                beam=cfg.whisper_beam) if cfg.voice_input else _NoEars()

    app = QApplication(sys.argv)
    app.setApplicationName("HELIOS")
    win = MainWindow(cfg, brain, ears)
    win.show()
    return app.exec()


def _unhide_qt_plugins(pyside6_module) -> None:
    """macOS: if Qt's plugin files carry the UF_HIDDEN flag (something on some
    machines re-flags venv contents), Qt's plugin scanner skips them and the
    cocoa platform plugin is 'not found', aborting launch. Clear the flag."""
    if sys.platform != "darwin":
        return
    import os
    import stat
    from pathlib import Path

    try:
        plugins = Path(pyside6_module.__file__).parent / "Qt" / "plugins"
        for p in (plugins, *plugins.rglob("*")):
            st = os.stat(p, follow_symlinks=False)
            if st.st_flags & stat.UF_HIDDEN:
                os.chflags(p, st.st_flags & ~stat.UF_HIDDEN, follow_symlinks=False)
    except Exception:
        pass  # best effort — a normal install never needs this


class _NoEars:
    available = False
    reason = "voice input disabled in config"

    def start(self): ...
    def stop(self): return ""


if __name__ == "__main__":
    raise SystemExit(main())
