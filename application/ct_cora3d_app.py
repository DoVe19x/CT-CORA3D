#!/usr/bin/env python3
"""
ct_cora3d_app.py: entry point of the standalone application CT-CORA3D (macOS: “CT-CORA3D.app”, built by
                  lanceurs/creer_app_autonome.sh; Windows: CT-CORA3D.exe, built by lanceurs/creer_app_windows.bat;
                  PyInstaller: Python and all the libraries are inside the application, nothing to install, no
                  browser).

Role      : the same executable plays two roles.
            Without argument (double-click): process of the WINDOW (fenetre.py, pywebview, WebKit engine of the system).
              It starts the computation server (this same executable with --serveur), opens the window at once on
              “Starting the computations…”, then shows the interface as soon as the server answers.
              Closing the window stops the server (after the current computation).
            --serveur [options of serveur.py]: process of the COMPUTATIONS (serveur.py), no window, no Dock icon.
Why two processes: on macOS, the window (Cocoa) and the computations (VTK) both require the main thread.
Folders   : see parametres.py (folder of the project the application was built from, otherwise ~/Documents/CT-CORA3D).
Log       : ~/Library/Logs/CTCORA3D.log (macOS), %LOCALAPPDATA%\\CTCORA3D\\CTCORA3D.log (Windows)
Try without building: python ct_cora3d_app.py (with the Python environment of the project and pywebview).
"""
import os
import socket
import subprocess
import sys
import time
from pathlib import Path

if sys.platform == "darwin":
    JOURNAL = Path.home() / "Library" / "Logs" / "CTCORA3D.log"
elif os.name == "nt":                  # same log as the launcher “Run on Windows.bat”
    JOURNAL = Path(os.environ.get("LOCALAPPDATA") or Path.home() / "AppData" / "Local") / "CTCORA3D" / "CTCORA3D.log"
else:
    JOURNAL = Path.home() / ".local" / "state" / "ctcora3d" / "CTCORA3D.log"


def port_libre():
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def serveur(argv):
    """Computation process: serveur.py, without a Dock icon (VTK touches the Cocoa application for its renderings)."""
    os.environ.setdefault("MPLBACKEND", "Agg")              # matplotlib: never a window
    if sys.platform == "darwin":
        try:
            import AppKit
            AppKit.NSApplication.sharedApplication().setActivationPolicy_(AppKit.NSApplicationActivationPolicyProhibited)
        except Exception as exc:                            # pyobjc missing (trial outside the package): no consequence
            print(f"server: activation policy unchanged ({exc!r})", flush=True)
    import serveur as S
    S.main(argv)
    return 0


def fenetre():
    """Window process: starts the server, then the native window; the server follows this process."""
    import fenetre as F
    port = port_libre()
    JOURNAL.parent.mkdir(parents=True, exist_ok=True)
    journal = open(JOURNAL, "a", buffering=1, encoding="utf-8")
    journal.write(f"=== {time.ctime()}: standalone application ({sys.executable}) ===\n")
    soi = [sys.executable] if getattr(sys, "frozen", False) else [sys.executable, str(Path(__file__).resolve())]
    env = dict(os.environ, PYINSTALLER_RESET_ENVIRONMENT="1")   # 2nd independent instance of the executable
    # standard input as a pipe: it closes when this process ends, and the server then stops (--suivre-parent)
    srv = subprocess.Popen(soi + ["--serveur", "--port", str(port), "--sans-fenetre", "--suivre-parent"],
                           stdin=subprocess.PIPE, stdout=journal, stderr=subprocess.STDOUT, env=env)
    code = F.ouvrir(f"http://127.0.0.1:{port}/", serveur=srv)
    if code == F.INDISPONIBLE:
        journal.write("native window impossible: stopping the server\n")
        srv.terminate()
    return 0


def main():
    if len(sys.argv) > 1 and sys.argv[1] == "--serveur":
        return serveur(sys.argv[2:])
    return fenetre()


if __name__ == "__main__":
    sys.exit(main())
