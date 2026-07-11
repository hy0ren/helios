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
    ears = Ears() if cfg.voice_input else _NoEars()

    app = QApplication(sys.argv)
    app.setApplicationName("HELIOS")
    win = MainWindow(cfg, brain, ears)
    win.show()
    return app.exec()


class _NoEars:
    available = False
    reason = "voice input disabled in config"

    def start(self): ...
    def stop(self): return ""


if __name__ == "__main__":
    raise SystemExit(main())
