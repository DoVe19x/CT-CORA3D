#!/bin/bash
# Construit le rapport PMD2 en anglais (traduction de ../rapport_pmd2).
#   ./construire.sh            compile seulement (les figures de images/ sont gardées)
#   ./construire.sh --figures  exporte aussi les schémas draw.io (schemas/*.drawio) en PDF avant de compiler
# Les figures matplotlib anglaises se refont une par une avec les scripts de script/ (*_en.py, Python du projet).
# La compilation se fait dans un dossier temporaire (OneDrive n'aime pas les fichiers auxiliaires de LaTeX).
set -e
ICI="$(cd "$(dirname "$0")" && pwd)"
DRAWIO="/Applications/draw.io.app/Contents/MacOS/draw.io"

if [ "$1" = "--figures" ]; then
  echo "Schémas draw.io"
  for nom in workflow workflow_partie2 mode_operatoire niveaux_validation construction_guide; do
    "$DRAWIO" --export --format pdf --crop --output "$ICI/images/$nom.pdf" "$ICI/schemas/$nom.drawio" >/dev/null 2>&1
  done
fi

TMP="$(mktemp -d)"
cp -R "$ICI/main.tex" "$ICI/images" "$TMP/"
cd "$TMP"
for passe in 1 2 3; do
  pdflatex -interaction=nonstopmode -halt-on-error main.tex >/dev/null || { tail -40 main.log; exit 1; }
done
grep -E "Warning|undefined" main.log | grep -v "Font shape" || true
cp main.pdf "$ICI/report_pmd2_en.pdf"
echo "OK : $ICI/report_pmd2_en.pdf ($(pdfinfo main.pdf 2>/dev/null | grep Pages || echo '?'))"
rm -rf "$TMP"
