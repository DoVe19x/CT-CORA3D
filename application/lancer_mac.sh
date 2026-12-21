#!/bin/bash
# lancer_mac.sh: starts the “CT-CORA3D” application on macOS (called by “CT-CORA3D.app”).
#
# Python: 1) the environment of this computer, ~/Library/Application Support/CTCORA3D/venv, if it exists and holds
#            the libraries (outside OneDrive: fast);
#         2) otherwise the environment of the project PMD2/.venv if it holds the libraries (slow if OneDrive has made
#            its files “online only”: they are downloaded again at import, sometimes for several minutes);
#         3) otherwise the environment of this computer is created (first start, a few minutes).
# Window: native (fenetre.py, pywebview library installed once in this same folder, outside OneDrive);
#         if it cannot be installed (no internet), the application opens in Chrome.
# Log: ~/Library/Logs/CTCORA3D.log
ICI="$(cd "$(dirname "$0")" && pwd)"
PMD2="$(cd "$ICI/../.." && pwd)"
LOCAL="$HOME/Library/Application Support/CTCORA3D/venv"
JOURNAL="$HOME/Library/Logs/CTCORA3D.log"
export PATH="/opt/homebrew/bin:/usr/local/bin:/Library/Frameworks/Python.framework/Versions/Current/bin:$PATH"
# quick check: are the libraries present? (without loading them: 0.02 s instead of 2 s; the server imports them
# just after)
MODULES="import importlib.util as u, sys; sys.exit(any(u.find_spec(m) is None for m in 'numpy scipy pydicom SimpleITK vtk trimesh matplotlib PIL manifold3d'.split()))"

message() { osascript -e "display notification \"$1\" with title \"CT-CORA3D\"" >/dev/null 2>&1; }
alerte() { osascript -e "display alert \"CT-CORA3D\" message \"$1\" as critical" >/dev/null 2>&1; }

exec >>"$JOURNAL" 2>&1
echo "=== $(date) ==="

PY=""
if [ -x "$LOCAL/bin/python" ] && "$LOCAL/bin/python" -c "$MODULES" 2>/dev/null; then
  PY="$LOCAL/bin/python"
elif [ -x "$PMD2/.venv/bin/python" ] && "$PMD2/.venv/bin/python" -c "$MODULES" 2>/dev/null; then
  PY="$PMD2/.venv/bin/python"
else
  BASE="$(command -v python3)"
  if [ -z "$BASE" ] || ! "$BASE" -c "import sys; assert sys.version_info >= (3, 10)" 2>/dev/null; then
    alerte "Python 3.10 or newer was not found. Install it from python.org, then start the application again."
    exit 1
  fi
  message "First start: installing the Python libraries (a few minutes)…"
  mkdir -p "$(dirname "$LOCAL")"
  "$BASE" -m venv "$LOCAL" && "$LOCAL/bin/python" -m pip install --upgrade pip \
    && "$LOCAL/bin/python" -m pip install -r "$ICI/requirements.txt"
  if ! "$LOCAL/bin/python" -c "$MODULES" 2>/dev/null; then
    alerte "The installation of the libraries failed (internet connection?). Details: $JOURNAL"
    exit 1
  fi
  PY="$LOCAL/bin/python"
fi
echo "python: $PY"
if ! "$PY" "$ICI/fenetre.py" --verifier; then
  message "First start: installing the window of the application (one minute)…"
  "$PY" "$ICI/fenetre.py" --installer
fi
exec "$PY" "$ICI/serveur.py"
