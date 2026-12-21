#!/bin/bash
# creer_app_autonome.sh: builds the STANDALONE application “CT-CORA3D.app” in ~/Applications (macOS).
#
# Difference with creer_app_mac.sh (small launcher in the project folder): here Python and all the libraries are
# copied INTO the application (PyInstaller, ≈ 500 MB). It opens in its own window (WebKit engine of the system),
# without a browser and without a Python environment to install, and can be copied to another Mac (Apple Silicon).
# Its results go to the project folder as long as it exists, otherwise to ~/Documents/CT-CORA3D.
#
# Built outside OneDrive (thousands of files): ~/Library/Caches/CTCORA3D/ (build environment, intermediate files).
# Duration: ≈ 5 min the first time (download of the libraries), then ≈ 2-3 min.
# To run again after each change of the program (code_source/ or application/).
# Usage: bash creer_app_autonome.sh          (Python 3.10+: PYTHON=/path/python3 to choose another one)
set -euo pipefail
ICI="$(cd "$(dirname "$0")" && pwd)"
APPLI="$(cd "$ICI/.." && pwd)"
PROJET="$(cd "$APPLI/.." && pwd)"
CACHE="$HOME/Library/Caches/CTCORA3D"
VENV="$CACHE/venv-construction"
CIBLE="$HOME/Applications"
export PATH="/Library/Frameworks/Python.framework/Versions/Current/bin:/opt/homebrew/bin:/usr/local/bin:$PATH"
BASE="${PYTHON:-$(command -v python3)}"

echo "1/4 build environment ($VENV)"
[ -x "$VENV/bin/python" ] || "$BASE" -m venv "$VENV"
"$VENV/bin/python" -m pip install -q --disable-pip-version-check -r "$APPLI/requirements.txt" "pywebview>=5.0" "pyinstaller>=6.16"

echo "2/4 CORA interface and calibration of the landmarks up to date (the application cannot rewrite them)"
"$VENV/bin/python" "$PROJET/code_source/cora/build_app.py"
(cd "$PROJET/code_source" && "$VENV/bin/python" -c "import etape6_reperes as E; E.calibration()")

echo "3/4 PyInstaller"
export CTCORA3D_CONSTRUCTION="$CACHE/construction"
"$VENV/bin/python" -m PyInstaller --noconfirm --log-level WARN --distpath "$CACHE/dist" \
  --workpath "$CTCORA3D_CONSTRUCTION" "$ICI/ct_cora3d.spec"

echo "4/4 installation in $CIBLE"
mkdir -p "$CIBLE"
rm -rf "$CIBLE/CT-CORA3D.app"
ditto "$CACHE/dist/CT-CORA3D.app" "$CIBLE/CT-CORA3D.app"
codesign --force --deep --sign - "$CIBLE/CT-CORA3D.app" 2>/dev/null || true    # local (ad hoc) signature
touch "$CIBLE/CT-CORA3D.app"
echo "OK: $CIBLE/CT-CORA3D.app ($(du -sh "$CIBLE/CT-CORA3D.app" | cut -f1))"
