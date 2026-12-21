#!/bin/bash
# build.sh: rebuilds the complete CT-CORA3D dossier (PDF) from the LaTeX sources of this folder.
#
#   bash build.sh            the PDF only (three XeLaTeX passes, about 1 minute)
#   bash build.sh figures    first redoes the draw.io diagrams and the computed figures, then the PDF
#
# Needed: XeLaTeX (TinyTeX is fine), the Libertinus and Inconsolata fonts (supplied with TeX Live); for the figures:
# draw.io (desktop application) and the Python of the project.
# The PDF is copied to documents/CT-CORA3D_Complete_dossier.pdf.
set -euo pipefail
cd "$(dirname "$0")"
NAME="CT-CORA3D_Complete_dossier"

if [ "${1:-}" = "figures" ]; then
  DRAWIO=/Applications/draw.io.app/Contents/MacOS/draw.io
  PY="$HOME/Library/Application Support/CTCORA3D/venv/bin/python"
  echo "1. draw.io diagrams"
  (cd schemas && python3 schemas_dossier.py > /dev/null)
  for f in schemas/*.drawio; do
    n="$(basename "${f%.drawio}")"
    "$DRAWIO" --export --format pdf --crop --output "figures/$n.pdf" "$f" > /dev/null 2>&1 \
      || echo "   export failed: $f (is draw.io already open? close it and start again)"
  done
  echo "2. Computed figures (matplotlib)"
  "$PY" figures_maths.py > /dev/null
  "$PY" figures_external.py > /dev/null
fi

echo "3. Document (XeLaTeX, three passes)"
mkdir -p build
for pass in 1 2 3; do
  xelatex -interaction=nonstopmode -halt-on-error -output-directory=build "$NAME.tex" > build/console.txt 2>&1 \
    || { echo "   failure at pass $pass: see build/$NAME.log"; tail -30 build/console.txt; exit 1; }
done
cp "build/$NAME.pdf" "../$NAME.pdf"
echo "   done: documents/$NAME.pdf ($(grep -c 'Warning' "build/$NAME.log" || true) LaTeX warnings)"
