"""Rendus 3D de la présentation (fond transparent), à partir du kit imprimé (Impression 3D/greyhound_fémur_déformé).

Séquence « moment de vérité » : vue le long de l'axe de correction k. Les deux plans de coupe contiennent k, donc vus
par la tranche, et la fermeture du coin devient une simple rotation dans le plan de l'image : PowerPoint peut l'animer
(transition Morph) en tournant l'image du fragment distal autour de son centre, placé sur le pivot de la correction.

Lancer avec le Python de l'application :
  "$HOME/Library/Application Support/CTCORA3D/venv/bin/python" documents/presentation/script/rendus.py
"""
import json
import sys
import unicodedata
from pathlib import Path

import numpy as np
from PIL import Image

ICI = Path(__file__).resolve().parent
RACINE = ICI.parents[2]
sys.path.insert(0, str(RACINE / "code_source"))

import rendu_apercu as RA                       # noqa: E402
from dessin_guide import _projeter, _rendu      # noqa: E402

KIT = RACINE / "Impression 3D" / unicodedata.normalize("NFC", "greyhound_fémur_déformé")
SORTIE = ICI.parent / "images" / "rendus"
PX_MM = 7.0                                     # résolution finale (pixels par mm)
SUR = 2                                         # suréchantillonnage (bords lissés)
COUL = {"os": "#E8DCC4", "coin": "#E5574C", "guide_coupe": "#3E92D6", "guide_reduction": "#43B57F",
        "broche": "#C9D2DC"}
LONG_BROCHE, R_BROCHE, SORTIE_MM = 60.0, 1.5, 3.0


def rgb(h):
    return np.array([int(h[i:i + 2], 16) / 255 for i in (1, 3, 5)])


def unit(v):
    v = np.asarray(v, float)
    return v / np.linalg.norm(v)


def ombrer(s, t, couleur, v_):
    """Couleur par triangle : lumière en haut à gauche devant l'observateur, reflet doux."""
    n = np.cross(s[t[:, 1]] - s[t[:, 0]], s[t[:, 2]] - s[t[:, 0]])
    n /= np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-12)
    n *= np.where(n @ v_["z"] < 0, -1.0, 1.0)[:, None]          # faces tournées vers l'observateur
    L = unit(v_["z"] + 0.55 * v_["y"] - 0.35 * v_["x"])
    H = unit(L + v_["z"])
    dif = np.clip(n @ L, 0, 1)[:, None]
    spec = np.clip(n @ H, 0, 1)[:, None] ** 40
    return np.clip(rgb(couleur) * (0.30 + 0.70 * dif) + 0.20 * spec, 0, 1)


def rendre(objets, v_, lims, ids=False):
    """objets : [(sommets, triangles, couleur, numéro)]. Renvoie (RGB, numéro par pixel, −1 = fond), lignes 0 = haut."""
    tris, cols, num = [], [], []
    for s, t, c, k in objets:
        tris.append(_projeter(s, v_)[t])
        cols.append(ombrer(s, t, c, v_))
        num.append(np.full(len(t), k))
    tris, cols, num = np.vstack(tris), np.vstack(cols), np.concatenate(num)
    pas = 1.0 / (PX_MM * SUR)
    prof, img, _ = _rendu(tris, cols, lims, pas)
    fond = ~np.isfinite(prof)
    out_ids = None
    if ids:
        _, im2, _ = _rendu(tris, np.repeat(((num + 1) / 255.0)[:, None], 3, 1), lims, pas)
        out_ids = np.where(fond, -1, np.rint(im2[..., 0] * 255).astype(int) - 1)[::-1]
    return img[::-1], fond[::-1], out_ids


def rgba(img, masque):
    """Image RGBA réduite (moyenne SUR × SUR, couleurs prémultipliées : bords lissés)."""
    a = masque.astype(float)
    h, w = a.shape[0] // SUR * SUR, a.shape[1] // SUR * SUR
    a, c = a[:h, :w], img[:h, :w] * a[:h, :w, None]

    def red(x):
        return x.reshape(h // SUR, SUR, w // SUR, SUR, *x.shape[2:]).mean((1, 3))
    A, Cp = red(a), red(c)
    C = np.where(A[..., None] > 0, Cp / np.maximum(A[..., None], 1e-9), 0)
    return np.dstack([C, A])


def ecrire(nom, arr, lims, rogner=True, centre=None):
    """PNG RGBA rogné ; renvoie sa boîte en mm dans le plan de la vue (x à droite, y en haut)."""
    xa, xb, ya, yb = lims
    A = arr[..., 3]
    lignes, cols = np.nonzero(A > 0.004)
    if centre is not None:                      # image centrée sur un point (rotation dans PowerPoint)
        cx = (centre[0] - xa) * PX_MM
        cy = (yb - centre[1]) * PX_MM
        dx = max(cx - cols.min(), cols.max() + 1 - cx) + 2
        dy = max(cy - lignes.min(), lignes.max() + 1 - cy) + 2
        c0, c1, l0, l1 = int(np.floor(cx - dx)), int(np.ceil(cx + dx)), int(np.floor(cy - dy)), int(np.ceil(cy + dy))
    elif rogner:
        c0, c1, l0, l1 = cols.min() - 2, cols.max() + 3, lignes.min() - 2, lignes.max() + 3
    else:
        c0, c1, l0, l1 = 0, arr.shape[1], 0, arr.shape[0]
    pad = np.zeros((l1 - l0, c1 - c0, 4))
    s0, s1 = max(l0, 0), min(l1, arr.shape[0])
    t0, t1 = max(c0, 0), min(c1, arr.shape[1])
    pad[s0 - l0:s1 - l0, t0 - c0:t1 - c0] = arr[s0:s1, t0:t1]
    Image.fromarray(np.uint8(np.round(pad * 255)), "RGBA").save(SORTIE / f"{nom}.png", optimize=True)
    return {"x_mm": float(xa + c0 / PX_MM), "y_haut_mm": float(yb - l0 / PX_MM), "w_mm": float((c1 - c0) / PX_MM),
            "h_mm": float((l1 - l0) / PX_MM), "px": [int(c1 - c0), int(l1 - l0)]}


def dessiner_axes(forme, lims, c2, p2, d2, haut_os, bas_os, couleur=(242, 184, 75)):
    """Calque RGBA (même cadre que l'image de l'os) : axe proximal prolongé sous le CORA, axe distal, secteur de
    l'angle entre les deux. c2 : CORA ; p2, d2 : directions (vers le bas) des axes proximal et distal, dans la vue."""
    from PIL import ImageDraw
    K = 4                                               # dessin à 4 × puis réduction (traits lissés)
    h, w = forme[0], forme[1]
    im = Image.new("RGBA", (w * K, h * K), (0, 0, 0, 0))
    dr = ImageDraw.Draw(im)
    xa, _, _, yb = lims

    def px(p):
        return ((p[0] - xa) * PX_MM * K, (yb - p[1]) * PX_MM * K)
    ep = int(0.9 * PX_MM * K)
    r = 30.0
    a0 = np.degrees(np.arctan2(-p2[1], p2[0]))          # angles écran (y vers le bas)
    a1 = np.degrees(np.arctan2(-d2[1], d2[0]))
    lo, hi = sorted((a0, a1))
    if hi - lo > 180:
        lo, hi = hi, lo + 360
    cx, cy = px(c2)
    R_ = r * PX_MM * K
    dr.pieslice((cx - R_, cy - R_, cx + R_, cy + R_), lo, hi, fill=couleur + (110,))
    dr.line([px(c2 - haut_os * p2), px(c2 + 0.55 * bas_os * p2)], fill=couleur + (255,), width=ep)
    dr.line([px(c2), px(c2 + bas_os * d2)], fill=couleur + (255,), width=ep)
    rc = 1.6 * PX_MM * K
    dr.ellipse((cx - rc, cy - rc, cx + rc, cy + rc), fill=couleur + (255,))
    im = im.resize((w, h), Image.LANCZOS)
    return np.asarray(im, float) / 255.0


def compo(dessous, dessus):
    """Superpose deux images RGBA (0-1)."""
    a1, a2 = dessous[..., 3:], dessus[..., 3:]
    a = a2 + a1 * (1 - a2)
    c = (dessus[..., :3] * a2 + dessous[..., :3] * a1 * (1 - a2)) / np.maximum(a, 1e-9)
    return np.dstack([c, a])


def os_sans_trous(pr):
    """Os déformé du kit sans les trous des broches : planification refaite (kit_impression.planifier), puis même
    découpe en trois morceaux que le kit (trait de scie compris)."""
    import tempfile
    import etape7_guide as E7
    import kit_impression as KI
    import parametres as P_
    from refaire_exemples import lire_bin
    tmp = Path(tempfile.mkdtemp(prefix="rendus_"))
    KI.planifier(tmp)
    v, f = lire_bin(tmp / "os.bin")
    (p1, n1), (p2, n2) = [(np.array(p["point"], float), E7.unitaire(p["normale"])) for p in pr["plans_coupe"]]
    with E7.parametres_du_cas(pr):
        s2 = 0.5 * P_.GUIDE_LAME_MM
    man = E7.vers_manifold(v, f)
    prox = man.trim_by_plane(tuple(-n1), float(-n1 @ p1) + s2)
    dist = man.trim_by_plane(tuple(n2), float(n2 @ p2) + s2).trim_by_plane(tuple(n1), float(n1 @ p1) + s2)
    coin = man.trim_by_plane(tuple(n1), float(n1 @ p1) - s2).trim_by_plane(tuple(-n2), float(-n2 @ p2) - s2)
    out = []
    for m, c, i in ((prox, "os", 0), (coin, "coin", 1), (dist, "os", 2)):
        vv, ff = E7.depuis_manifold(m)
        out.append((vv, ff, COUL[c], i))
    return out


def bornes(objets, v_, marge=4.0):
    p = np.vstack([_projeter(s, v_) for s, *_ in objets])
    lo, hi = p[:, :2].min(0) - marge, p[:, :2].max(0) + marge
    return (lo[0], hi[0], lo[1], hi[1])


def main():
    SORTIE.mkdir(parents=True, exist_ok=True)
    pr = json.loads((KIT / "prescription.json").read_text(encoding="utf-8"))
    g = json.loads((KIT / "guide.json").read_text(encoding="utf-8"))
    T = np.array(pr["correction"]["T_4x4"], float)
    R, tr = T[:3, :3], T[:3, 3]

    def app(v):
        return v @ R.T + tr

    piece = {n: RA.lire_stl(KIT / f) for n, f in (("prox", "os_1_fragment_proximal.stl"), ("coin", "os_2_coin.stl"),
                                                   ("dist", "os_3_fragment_distal.stl"),
                                                   ("guide_coupe", "guide_coupe.stl"),
                                                   ("guide_reduction", "guide_reduction.stl"))}
    # broches : pointe à SORTIE_MM sous la corticale opposée (comme sur la table d'opération)
    broches = {}
    for b in g["guide_coupe"]["broches"]:
        d = unit(b["direction"])
        pointe = np.array(b["sortie_os"], float) + SORTIE_MM * d
        s, t = RA.cylindre(pointe - d * LONG_BROCHE / 2, d, R_BROCHE, LONG_BROCHE, segments=40)
        broches[b["nom"]] = (s, t, b["fragment"], d)

    k = unit(pr["correction"]["axe"])
    face = unit(pr["guide"]["face_appui"])
    haut = np.array([0.0, 1.0, 0.0])                            # Y proximal
    meta = {"px_mm": PX_MM}

    # ---------- séquence (vue le long de k) ----------
    for signe in (1.0, -1.0):
        v_ = RA.vue(signe * k, haut)
        if (face @ v_["x"]) > 0:                                # guide à droite de l'os
            break
    P = [(broches[n][0], broches[n][1], COUL["broche"], 9) for n in ("P1", "P2")]
    D = [(broches[n][0], broches[n][1], COUL["broche"], 9) for n in ("D1", "D2")]
    Dc = [(app(broches[n][0]), broches[n][1], COUL["broche"], 9) for n in ("D1", "D2")]
    os_ = lambda n, c="os", i=0: (piece[n][0], piece[n][1], COUL[c], i)   # noqa: E731
    sceneA = [os_("prox"), os_("coin", "coin", 1), os_("dist", i=2), os_("guide_coupe", "guide_coupe", 3)] + P + D
    sceneD = [os_("prox"), (app(piece["dist"][0]), piece["dist"][1], COUL["os"], 2),
              os_("guide_reduction", "guide_reduction", 4)] + P + Dc
    lims = bornes(sceneA + sceneD, v_, marge=25.0)
    seq = {}
    for nom, objs, centre in (("seq_prox", [os_("prox")] + P, None), ("seq_coin", [os_("coin", "coin", 1)], None)):
        img, fond, _ = rendre(objs, v_, lims)
        seq[nom] = ecrire(nom, rgba(img, ~fond), lims)
    # pivot : point de l'axe de correction, projeté
    piv = _projeter(np.array(pr["correction"]["point"], float)[None], v_)[0, :2]
    img, fond, _ = rendre([os_("dist", i=2)] + D, v_, lims)
    seq["seq_dist"] = ecrire("seq_dist", rgba(img, ~fond), lims, centre=piv)
    for nom, scene, num in (("seq_guide_coupe", sceneA, 3), ("seq_guide_reduction", sceneD, 4)):
        seul = [o for o in scene if o[3] == num]
        img, fond, _ = rendre(seul, v_, lims)
        _, _, ids = rendre(scene, v_, lims, ids=True)
        seq[nom] = ecrire(nom, rgba(img, (~fond) & (ids == num)), lims)
    # rotation du fragment distal vue à l'écran (PowerPoint : degrés, sens horaire positif)
    u = v_["x"]
    Ru = R @ u
    ccw = np.degrees(np.arctan2(Ru @ v_["y"], Ru @ v_["x"]))
    dir_P = _projeter(np.vstack([np.zeros(3), broches["P1"][3]]), v_)
    bp = unit((dir_P[1] - dir_P[0])[:2])
    sortie_coin = unit((_projeter(np.vstack([np.zeros(3), face]), v_)[1] - _projeter(np.zeros((1, 3)), v_)[0])[:2])
    meta["sequence"] = {"cadre_mm": dict(zip(("x0", "x1", "y0", "y1"), map(float, lims))),
                        "calques": seq, "pivot_mm": piv.tolist(), "rotation_ppt_deg": float(-ccw),
                        "angle_3d_deg": float(pr["correction"]["angle_deg"]),
                        "direction_broches_P": bp.tolist(), "sortie_coin": sortie_coin.tolist(),
                        "vue_dir": v_["z"].tolist()}

    # ---------- l'os déformé vu de face, de profil et dans le plan vrai (même échelle) ----------
    os_complet = [os_("prox"), os_("coin", "coin", 1), os_("dist", i=2)]
    # l'os montré au public n'est pas encore percé : os déformé sans trous (planification du kit), même découpe
    sans_trous = os_sans_trous(pr)
    vues = {"vue_face": RA.vue([0, 0, -1.0], haut),             # depuis crânial (Z caudal)
            "vue_profil": RA.vue([1.0, 0, 0], haut),            # depuis latéral
            "vue_k": v_}
    cora = np.array(pr["deformite"]["cora"], float)
    a_prox = np.array([0.0, -1.0, 0.0])                          # axe proximal, vers le bas (os déformé)
    a_dist = R.T @ a_prox                                         # axe distal de l'os déformé (T le ramène sur a_prox)
    tout = np.vstack([piece[n][0] for n in ("prox", "coin", "dist")])
    meta["vues"] = {}
    for nom, vv in vues.items():
        lm = bornes(sans_trous, vv)
        img, fond, _ = rendre(sans_trous, vv, lm)
        arr = rgba(img, ~fond)
        meta["vues"][nom] = ecrire(nom, arr, lm)
        # axes et angle projetés dans cette vue
        c2 = _projeter(cora[None], vv)[0, :2]
        p2 = unit(_projeter(np.vstack([np.zeros(3), a_prox]), vv)[1, :2] - _projeter(np.zeros((1, 3)), vv)[0, :2])
        d2 = unit(_projeter(np.vstack([np.zeros(3), a_dist]), vv)[1, :2] - _projeter(np.zeros((1, 3)), vv)[0, :2])
        ang = float(np.degrees(np.arccos(np.clip(p2 @ d2, -1, 1))))
        q = _projeter(tout, vv)[:, :2]
        haut_os = float(((q - c2) @ -p2).max()) - 6               # du CORA vers le haut de l'os
        bas_os = float(((q - c2) @ d2).max()) - 6                 # du CORA vers le bas de l'os
        meta["vues"][nom]["angle_deg"] = ang
        axes = dessiner_axes(arr.shape, lm, c2, p2, d2, haut_os, bas_os)
        Image.fromarray(np.uint8(np.round(np.clip(compo(arr, axes), 0, 1) * 255)), "RGBA").save(
            SORTIE / f"{nom}_axes.png.tmp", format="PNG")
        # même rognage que l'image sans axes
        L = meta["vues"][nom]
        im = Image.open(SORTIE / f"{nom}_axes.png.tmp")
        c0 = int(round((L["x_mm"] - lm[0]) * PX_MM))
        l0 = int(round((lm[3] - L["y_haut_mm"]) * PX_MM))
        im.crop((c0, l0, c0 + L["px"][0], l0 + L["px"][1])).save(SORTIE / f"{nom}_axes.png", optimize=True)
        (SORTIE / f"{nom}_axes.png.tmp").unlink()

    # ---------- vue héros : os déformé + guide de coupe + 4 broches, 3/4 avant ----------
    vh = RA.vue(unit(face + 0.75 * v_["z"] + 0.25 * haut), haut)
    hero = os_complet + [os_("guide_coupe", "guide_coupe", 3)] + P + D
    lm = bornes(hero, vh)
    img, fond, _ = rendre(hero, vh, lm)
    meta["hero"] = ecrire("hero", rgba(img, ~fond), lm)

    (SORTIE / "calques.json").write_text(json.dumps(meta, indent=1, ensure_ascii=False), encoding="utf-8")
    print(json.dumps({k_: v for k_, v in meta["sequence"].items() if k_ != "calques"}, indent=1))
    for n, c in {**seq, **meta["vues"], "hero": meta["hero"]}.items():
        print(n, c["px"], round(c["w_mm"], 1), "x", round(c["h_mm"], 1), "mm")


if __name__ == "__main__":
    main()
