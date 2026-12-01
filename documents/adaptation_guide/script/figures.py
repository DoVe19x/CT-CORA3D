"""Figures du document « Du guide générique au guide sur mesure » (radius gauche du chien A).

Usage (depuis CT-CORA3D/) : ../.venv/bin/python -B documents/adaptation_guide/script/figures.py <dossier_guide>
<dossier_guide> : dossier d'une construction de l'étape 7 pour le radius gauche (guide_coupe_*.bin, os, ulna).
Écrit documents/adaptation_guide/images/cylindre_et_radius.png.
"""
import json, sys
from pathlib import Path
import numpy as np
import pyvista as pv

RACINE = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(RACINE / "code_source"))
import etape7_guide as E                                    # noqa: E402

pv.OFF_SCREEN = True
D = Path(sys.argv[1])
GEN = RACINE / "documents" / "plan_guide_generique"
IMG = Path(__file__).resolve().parents[1] / "images"


def pvm(v, f):
    return pv.PolyData(np.asarray(v, float), np.column_stack([np.full(len(f), 3), f]).ravel())


def stl(p):
    m = pv.read(str(p))
    return m


pr = json.loads((D.parent / "prescription.json").read_text()) if (D.parent / "prescription.json").exists() \
    else json.loads((D / "prescription.json").read_text())
pl = pv.Plotter(shape=(1, 2), window_size=(2000, 1050), border=False)
# (a) guide générique sur le cylindre de 16 mm : axe de l'os = y, face d'appui = +z
pl.subplot(0, 0)
pl.add_text("a) guide générique, cylindre de 16 mm", font_size=13)
pl.add_mesh(pv.Cylinder(center=(0, 0, 0), direction=(0, 1, 0), radius=8.0, height=100, resolution=180), color="#e8dcc4", smooth_shading=True)   # os générique : cylindre l = 16 mm
pl.add_mesh(stl(GEN / "guide_coupe_generique.stl"), color="#2f6db5", smooth_shading=True)
pl.camera.focal_point = (0, -4, 8)
pl.camera.position = (0, -4, 8) + 200 * E.unitaire([0.55, 0.15, 1.0])
pl.camera.up = (0, 1, 0)
pl.camera.view_angle = 22
# (b) guide sur le radius gauche du chien A : face d'appui médiale, ulna en transparence
pl.subplot(0, 1)
pl.add_text("b) guide sur le radius gauche du chien A", font_size=13)
v, f = E.lire_maillage(D.parent / "radius.bin")
vu, fu = E.lire_maillage(D.parent / "ulna.bin")
pl.add_mesh(pvm(v, f), color="#e8dcc4", smooth_shading=True)
pl.add_mesh(pvm(vu, fu), color="#b9b4ac", opacity=0.45, smooth_shading=True)
for nom, c in (("guide_coupe_proximal", "#2f6db5"), ("guide_coupe_distal", "#2aa198"), ("guide_coupe_ponts", "#e8822b")):
    pl.add_mesh(pvm(*E.lire_maillage(D / f"{nom}.bin")), color=c, smooth_shading=True)
for b in pr["broches_reduction"]:
    a, d = np.array(b["point_axe"]), E.unitaire(b["direction"])
    pl.add_mesh(pv.Cylinder(center=a - 6 * d, direction=d, radius=0.8, height=48), color="#8a9097")
g = pr["guide"]
K, u, fa = np.array(g["centre_section"]), E.unitaire(g["axe_os"]), E.unitaire(g["face_appui"])
lat = np.cross(u, fa)
pl.camera.focal_point = K - 2 * u
pl.camera.position = K - 2 * u + 200 * E.unitaire(fa + 0.55 * lat)
pl.camera.up = -u
pl.camera.view_angle = 22
pl.screenshot(str(IMG / "cylindre_et_radius.png"))
print("écrit", IMG / "cylindre_et_radius.png")
