#!/usr/bin/env python3
"""
tout_tester.py: runs all the tests of CT-CORA3D in one command and gives a summary (≈ 1 min).

Usage (from code_source/):
    ../../.venv/bin/python tests/tout_tester.py            # the 6 suites
    ../../.venv/bin/python tests/tout_tester.py guide cas  # only the suites whose name contains “guide” or “cas”

Suites:
    test_parametres.py   same parameters of the guide in Python and in JavaScript
    test_reperes.py      automatic landmarks (step 6) on the example series
    test_chaine.py       complete chain (steps 1 to 5) on a synthetic scan
    test_guide.py        construction and checks of the guides (step 7)
    test_cas.mjs         CORA planning on the synthetic bone (known deformities); Node.js
    test_reel.mjs        CORA planning on the segmented bones (examples); Node.js

The details of each suite are only shown if it fails. Exit code: 0 if everything passes, 1 otherwise.
"""
import shutil
import subprocess
import sys
import time
from pathlib import Path

CODE = Path(__file__).resolve().parent.parent          # code_source/
SUITES = [
    ("test_parametres", [sys.executable, "tests/test_parametres.py"]),
    ("test_reperes", [sys.executable, "tests/test_reperes.py"]),
    ("test_chaine", [sys.executable, "tests/test_chaine.py"]),
    ("test_guide", [sys.executable, "tests/test_guide.py"]),
    ("test_cas", ["node", "cora/tests/test_cas.mjs"]),
    ("test_reel", ["node", "cora/tests/test_reel.mjs"]),
]


def main():
    filtres = sys.argv[1:]
    choix = [(n, c) for n, c in SUITES if not filtres or any(f in n for f in filtres)]
    if not choix:
        sys.exit(f"no suite matches {filtres}")
    debut, bilan = time.time(), []
    for nom, commande in choix:
        if commande[0] == "node" and shutil.which("node") is None:
            print(f"  ?    {nom:16s} not run: Node.js missing (https://nodejs.org)", flush=True)
            bilan.append((nom, None))
            continue
        t = time.time()
        if sys.stdout.isatty():                          # “running”, erased by the line of the result
            print(f"  …    {nom:16s}", end="\r", flush=True)
        r = subprocess.run(commande, cwd=CODE, capture_output=True, text=True, encoding="utf-8", errors="replace")
        ok = r.returncode == 0
        print(f"  {'ok  ' if ok else 'FAIL '} {nom:16s} {time.time() - t:5.0f} s", flush=True)
        if not ok:                                       # details: the last lines of the suite that fails
            print("\n".join("        " + ligne for ligne in (r.stdout + r.stderr).strip().splitlines()[-25:]))
        bilan.append((nom, ok))
    echecs = [n for n, ok in bilan if ok is False]
    absents = [n for n, ok in bilan if ok is None]
    print(f"\n{len(bilan) - len(echecs) - len(absents)}/{len(bilan)} suites passed in {time.time() - debut:.0f} s"
          + (f"; FAILED: {', '.join(echecs)}" if echecs else "")
          + (f"; not run: {', '.join(absents)}" if absents else ""))
    sys.exit(1 if echecs else 0)


if __name__ == "__main__":
    main()
