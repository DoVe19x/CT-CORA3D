"""guide_radius_en.py : guides du radius de l'os fictif (exemples/_os_fictif/guide_radius_fermeture), rendus par
l'étape 7 SANS l'os voisin et avec des titres en anglais. Le guide est reconstruit avec les mêmes entrées (identique).
Lancer : <python du projet> script/guide_radius_en.py"""
import sys, shutil, tempfile
from pathlib import Path
import numpy as np
ICI = Path(__file__).resolve().parent.parent
RACINE = ICI.parent.parent
sys.path.insert(0, str(RACINE / "code_source"))
import etape7_guide as E7
import rendu_apercu as R
src = RACINE / "exemples/_os_fictif/guide_radius_fermeture"

def lire_bin(f):
    b = Path(f).read_bytes(); nv, nf = np.frombuffer(b[:8], np.uint32)
    return (np.frombuffer(b[8:8 + 12 * nv], np.float32).reshape(-1, 3).astype(float),
            np.frombuffer(b[8 + 12 * nv:], np.uint32).reshape(-1, 3).astype(np.int64))

TITRES = {"Guide de coupe : vue de la face d'appui": "Cutting guide: view of the bearing face",
          "Guide de coupe : vue de profil": "Cutting guide: lateral view",
          "Après correction : guide de réduction": "After correction: reduction guide"}
assembler = R.assembler
R.assembler = lambda chemin, panneaux, **k: assembler(chemin, [(TITRES.get(t, t), im) for t, im in panneaux], **k)
apercu = E7.apercu
E7.apercu = lambda chemin, *a, **k: apercu(chemin, *list(a)[:10])        # sans voisins ni voisins_c
v, f = lire_bin(src / "os_planifie.bin")
tmp = Path(tempfile.mkdtemp())
E7.generer(src / "prescription.json", (v, f), tmp, journal=lambda *_: None, voisins=[("ulna", *lire_bin(src / "voisin_ulna.bin"))])
shutil.copy(tmp / "guide.png", ICI / "images" / "guide_radius.png")
shutil.rmtree(tmp, ignore_errors=True)
print("ok")
