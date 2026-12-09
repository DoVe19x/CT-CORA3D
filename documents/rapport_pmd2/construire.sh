#!/bin/bash
# Construit le rapport PMD2 : schémas draw.io, figures matplotlib, puis PDF.
#   ./construire.sh            compile seulement (les figures de images/ sont gardées)
#   ./construire.sh --figures  régénère aussi les schémas et les figures avant de compiler
# La compilation se fait dans un dossier temporaire (OneDrive n'aime pas les fichiers auxiliaires de LaTeX).
set -e
ICI="$(cd "$(dirname "$0")" && pwd)"
PY="$HOME/Library/Application Support/CTCORA3D/venv/bin/python"
DRAWIO="/Applications/draw.io.app/Contents/MacOS/draw.io"

if [ "$1" = "--figures" ]; then
  echo "Schémas draw.io"
  "$PY" "$ICI/script/schemas_rapport.py"
  python3 "$ICI/script/workflow_partie2.py"
  for nom in workflow workflow_partie2 mode_operatoire niveaux_validation; do
    "$DRAWIO" --export --format pdf --crop --output "$ICI/images/$nom.pdf" "$ICI/schemas/$nom.drawio" >/dev/null 2>&1
  done
  echo "Figures matplotlib"
  "$PY" "$ICI/script/figures_rapport.py"
fi

TMP="$(mktemp -d)"
cp -R "$ICI/main.tex" "$ICI/images" "$TMP/"
cd "$TMP"
for passe in 1 2 3; do
  pdflatex -interaction=nonstopmode -halt-on-error main.tex >/dev/null || { tail -40 main.log; exit 1; }
done
grep -E "Warning|undefined" main.log | grep -v "Font shape" || true
cp main.pdf "$ICI/rapport_pmd2.pdf"
echo "OK : $ICI/rapport_pmd2.pdf ($(pdfinfo main.pdf 2>/dev/null | grep Pages || echo '?'))"
rm -rf "$TMP"
