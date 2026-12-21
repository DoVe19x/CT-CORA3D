"""reperes_femur_en.py : figure des repères du fémur du lévrier, titres en anglais (même dessin que
etape6_reperes._sauver_png). Lit exemples/greyhound_hindlimb_hip_to_knee/cora_femur.{bin,json} (repère de l'os).
Lancer : <python du projet> script/reperes_femur_en.py"""
import json
from pathlib import Path
import numpy as np
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt

ICI = Path(__file__).resolve().parent.parent
SRC = ICI.parent.parent / "exemples" / "greyhound_hindlimb_hip_to_knee"
b = (SRC / "cora_femur.bin").read_bytes()
nv = int(np.frombuffer(b[:4], np.uint32)[0])
v = np.frombuffer(b[8:8 + 12 * nv], np.float32).reshape(-1, 3)
res = json.loads((SRC / "cora_femur.json").read_text(encoding="utf-8"))
R = {k: np.array(p) for k, p in res["reperes"].items()}
cote = {"gauche": "left", "droit": "right"}.get(res["cote"], res["cote"])
fig, ax = plt.subplots(1, 3, figsize=(14, 8))
for a, (i, j, t) in zip(ax, [(0, 1, "frontal view (X lateral →, Y proximal ↑)"), (2, 1, "lateral view (Z caudal →)"),
                             (0, 2, "axial view (X lateral →, Z caudal ↑)")]):
    a.scatter(v[::5, i], v[::5, j], s=0.2, c="0.6")
    for k, p in R.items():
        a.plot(p[i], p[j], "o", ms=4, color="crimson")
        a.annotate(k, (p[i], p[j]), fontsize=6, color="crimson", xytext=(3, 2), textcoords="offset points")
    a.set_aspect("equal")
    a.set_title(t, fontsize=9)
    a.grid(alpha=0.25)
fig.suptitle(f"greyhound_hindlimb_hip_to_knee · femur ({cote} limb): landmarks for CORA 3D")
fig.tight_layout()
fig.savefig(ICI / "images" / "reperes_femur.png", dpi=110)
print("ok", res["cote"], len(R))
