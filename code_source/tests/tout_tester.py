#!/usr/bin/env python3
"""
tout_tester.py — lance tous les tests de CT-CORA3D en une commande et donne un bilan (≈ 1 min).

Usage (depuis code_source/) :
    ../../.venv/bin/python tests/tout_tester.py            # les 6 suites
    ../../.venv/bin/python tests/tout_tester.py guide cas  # seulement les suites dont le nom contient « guide » ou « cas »

Suites :
    test_parametres.py   mêmes paramètres du guide en Python et en JavaScript
    test_reperes.py      repères automatiques (étape 6) sur les séries d'exemple
    test_chaine.py       chaîne complète (étapes 1 à 5) sur un scanner synthétique
    test_guide.py        construction et contrôles des guides (étape 7)
    test_cas.mjs         planification CORA sur l'os fictif (déformations connues) ; Node.js
    test_reel.mjs        planification CORA sur les os segmentés (exemples) ; Node.js

Le détail de chaque suite est affiché seulement si elle échoue. Code de sortie : 0 si tout passe, 1 sinon.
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
        sys.exit(f"aucune suite ne correspond à {filtres}")
    debut, bilan = time.time(), []
    for nom, commande in choix:
        if commande[0] == "node" and shutil.which("node") is None:
            print(f"  ?    {nom:16s} non lancé : Node.js absent (https://nodejs.org)", flush=True)
            bilan.append((nom, None))
            continue
        t = time.time()
        if sys.stdout.isatty():                          # « en cours », effacé par la ligne du résultat
            print(f"  …    {nom:16s}", end="\r", flush=True)
        r = subprocess.run(commande, cwd=CODE, capture_output=True, text=True, encoding="utf-8", errors="replace")
        ok = r.returncode == 0
        print(f"  {'ok  ' if ok else 'ÉCHEC'} {nom:16s} {time.time() - t:5.0f} s", flush=True)
        if not ok:                                       # détail : les dernières lignes de la suite qui échoue
            print("\n".join("        " + ligne for ligne in (r.stdout + r.stderr).strip().splitlines()[-25:]))
        bilan.append((nom, ok))
    echecs = [n for n, ok in bilan if ok is False]
    absents = [n for n, ok in bilan if ok is None]
    print(f"\n{len(bilan) - len(echecs) - len(absents)}/{len(bilan)} suites passées en {time.time() - debut:.0f} s"
          + (f" ; ÉCHEC : {', '.join(echecs)}" if echecs else "")
          + (f" ; non lancées : {', '.join(absents)}" if absents else ""))
    sys.exit(1 if echecs else 0)


if __name__ == "__main__":
    main()
