"""
modele_cora.py: reads the procedural bone model of CORA 3D (code_source/cora/build/bones_pack.*) from Python.

Role    : gives the tests bones whose anatomical landmarks are known exactly (femur, tibia, fibula of the
          synthetic model, right limb, frame X lateral, Y proximal, Z caudal), to check the automatic
          detection of the landmarks (etape6_reperes.py).
Inputs  : cora/build/bones_pack.json and bones_pack.bin.gz (same decoding as loadBones() of the application).
Outputs : dictionary {bone: (vertices float64 (n, 3), triangles int (m, 3))} and landmarks {bone: {name: [x, y, z]}}.
"""
import gzip
import json
from pathlib import Path

import numpy as np

DOSSIER = Path(__file__).resolve().parent.parent / "cora" / "build"


def charger(noms=("femur", "tibia", "fibula")):
    meta = json.loads((DOSSIER / "bones_pack.json").read_text(encoding="utf-8"))
    brut = gzip.decompress((DOSSIER / "bones_pack.bin.gz").read_bytes())
    os_ = {}
    for nom in noms:
        info = meta["bones"][nom]
        off, taille = info["pos"]
        q = np.frombuffer(brut, np.uint16, taille // 2, off).astype(np.float64).reshape(-1, 3)
        sommets = np.asarray(info["lo"]) + q * np.asarray(info["scale"])
        off, taille = info["idx"]
        typ = np.uint32 if info["index32"] else np.uint16
        faces = np.frombuffer(brut, typ, taille // np.dtype(typ).itemsize, off).astype(np.int64).reshape(-1, 3)
        os_[nom] = (sommets, faces)
    reperes = {k: {n: list(map(float, p)) for n, p in meta["landmarks"][k].items()} for k in noms}
    return os_, reperes, meta
