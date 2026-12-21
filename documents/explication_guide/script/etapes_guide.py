"""
etapes_guide.py : capte les étapes intermédiaires de la construction du guide de coupe (étape 7) pour la page
explicative explication_guide.html.

Principe : on refait exactement la construction du kit de démonstration (fémur de lévrier, déformité fictive valgus 15°
+ procurvatum 10°, coin de fermeture) avec kit_impression.planifier puis etape7_guide.generer. Pendant la construction,
quelques fonctions de l'étape 7 sont « enveloppées » : elles font exactement la même chose, mais on note leur durée et
on garde une copie des champs et des solides intermédiaires (coque seule, primitives, contraintes, outils des booléens).
Rien n'est modifié dans code_source/.

Sorties (dossier de ce script) :
  scene.json     métadonnées (broches, plans, correction, chiffres mesurés, temps par phase, maillages : décalages)
  scene.bin.gz   maillages décimés (sommets quantifiés sur 16 bits, triangles) + image de la coupe du champ
Usage   : python etapes_guide.py   (Python de l'application : ~/Library/Application Support/CTCORA3D/venv)
Ensuite : python construire.py      (assemble la page HTML)
"""
import gzip
import io
import json
import sys
import tempfile
import time
from pathlib import Path

import numpy as np

ICI = Path(__file__).resolve().parent
RACINE = ICI.parents[2]
sys.path.insert(0, str(RACINE / "code_source"))

import etape7_guide as E7          # noqa: E402
import kit_impression as KI        # noqa: E402
import parametres as P             # noqa: E402
from refaire_exemples import lire_bin  # noqa: E402

# --------------------------------------------------------------------------- espionnage des fonctions de l'étape 7
TEMPS = []          # (nom, parent, durée en s)
PILE = []
CAP = {}            # copies des champs et solides intermédiaires
ORIG = {}


def chrono(nom):
    """Remplace E7.<nom> par une version qui mesure sa durée (même résultat)."""
    f = getattr(E7, nom)
    ORIG[nom] = f

    def enveloppe(*a, **k):
        parent = PILE[-1] if PILE else None
        PILE.append(nom)
        t0 = time.perf_counter()
        try:
            r = f(*a, **k)
        finally:
            PILE.pop()
        TEMPS.append((nom, parent, time.perf_counter() - t0))
        espion(nom, a, r)
        return r

    setattr(E7, nom, enveloppe)


def espion(nom, args, resultat):
    """Copie des valeurs intermédiaires de guide_coupe, lues dans ses variables locales au moment de l'appel."""
    cadre = sys._getframe(2)                       # cadre de la fonction qui a appelé l'enveloppe
    if cadre.f_code.co_name != "guide_coupe":
        return
    loc = cadre.f_locals
    if nom == "distance_signee" and "n_exact" not in CAP:
        CAP["n_exact"] = int(resultat[1])          # nœuds où la distance est calculée exactement (près de l'os)
    elif nom == "champ_boite_arrondie" and "F_coque" not in CAP:
        # 1er appel : la coque est construite, les tours pas encore
        CAP["F_coque"] = loc["F"].copy()
        CAP["d"] = loc["d"].copy()
        CAP["gr"] = loc["gr"]
    elif nom == "sans_parties_fines" and "F_primitives" not in CAP:
        CAP["F_primitives"] = loc["F"].copy()      # coque + tours + manchons (union lisse), avant les contraintes
        CAP["F_contraint"] = resultat[0].copy()    # après les contraintes dures et le retrait des parties fines
    elif nom == "volume_pieces" and "outils" in loc and "corps" not in CAP:
        for k in ("corps", "outils", "dalle", "ponts_m", "trous", "coupes"):
            CAP[k] = loc[k]
        CAP["tours"] = loc["tours"]
        CAP["broches"], CAP["Rs"], CAP["conge"] = loc["broches"], float(loc["Rs"]), float(loc["k"])
        CAP["fp"], CAP["fd"] = loc["fp"], loc["fd"]


for n in ("guide_coupe", "distance_signee", "distance_voisin", "ombre", "sans_parties_fines", "isosurface",
          "volume_pieces", "champ_boite_arrondie", "champ_cylindre", "echantillons", "section_os", "assurer_jeu",
          "exporter", "controles_coupe", "controles_voisins", "os_corrige", "guide_reduction", "controles_reduction"):
    chrono(n)


# --------------------------------------------------------------------------- maillages pour la page
def decimer(v, f, cible):
    """Moins de triangles pour le navigateur (décimation quadrique de VTK, volume préservé)."""
    from vtkmodules.util import numpy_support as ns
    from vtkmodules.vtkFiltersCore import vtkQuadricDecimation
    v, f = np.asarray(v, float), np.asarray(f, np.int64)
    if len(f) > cible:
        dec = vtkQuadricDecimation()
        dec.SetInputData(E7.polydata(v, f))
        dec.SetTargetReduction(1.0 - cible / len(f))
        dec.VolumePreservationOn()
        dec.Update()
        out = dec.GetOutput()
        v = ns.vtk_to_numpy(out.GetPoints().GetData()).astype(float)
        f = ns.vtk_to_numpy(out.GetPolys().GetConnectivityArray()).reshape(-1, 3).astype(np.int64)
    return v, f


def aretes_vives(v, f, angle=40.0):
    """Sommets dédoublés le long des arêtes vives : la page lisse les normales, sauf sur ces arêtes."""
    import trimesh
    m = trimesh.Trimesh(v, f, process=False)
    s = trimesh.graph.smooth_shade(m, angle=np.radians(angle), facet_minarea=None)
    return np.asarray(s.vertices, float), np.asarray(s.faces, np.int64)


BIN = io.BytesIO()
MAILLAGES = {}


def ajouter(nom, v, f, cible, vives=True):
    v, f = decimer(v, f, cible)
    if vives:
        v, f = aretes_vives(v, f)
    lo, hi = v.min(0), v.max(0)
    q = np.round((v - lo) / np.maximum(hi - lo, 1e-9) * 65535).astype("<u2")
    idx = f.astype("<u2" if len(v) < 65536 else "<u4")
    while BIN.tell() % 4:
        BIN.write(b"\0")
    o_v = BIN.tell()
    BIN.write(q.tobytes())
    while BIN.tell() % 4:
        BIN.write(b"\0")
    o_f = BIN.tell()
    BIN.write(idx.tobytes())
    MAILLAGES[nom] = {"lo": [round(float(x), 4) for x in lo], "hi": [round(float(x), 4) for x in hi],
                      "nv": int(len(v)), "nf": int(len(f)), "ov": o_v, "of": o_f, "u32": bool(len(v) >= 65536)}
    print(f"  {nom:22s} {len(f):7d} triangles")


def maillage_m(man):
    return E7.depuis_manifold(man)


def versions():
    """Versions des bibliothèques installées (environnement de l'application)."""
    import importlib.metadata as im
    noms = {"numpy": "numpy", "scipy": "scipy", "SimpleITK": "simpleitk", "vtk": "vtk", "manifold3d": "manifold3d",
            "trimesh": "trimesh", "pydicom": "pydicom", "matplotlib": "matplotlib", "Pillow": "pillow"}
    out = {k: im.version(v) for k, v in noms.items()}
    out["python"] = sys.version.split()[0]
    return out


# --------------------------------------------------------------------------- explorateur des réglages
def ecrire_champ(ch):
    """Champ 2D en centièmes de mm (entiers 16 bits) dans le fichier binaire ; renvoie son décalage."""
    while BIN.tell() % 4:
        BIN.write(b"\0")
    o = BIN.tell()
    BIN.write(np.round(np.clip(ch, -300, 300) * 100).astype("<i2").tobytes())
    return o


def distance_signee_points(vv, ff, pts):
    """Distance signée (négative dans l'os) de points quelconques à un maillage fermé (VTK)."""
    from vtkmodules.util import numpy_support as ns
    from vtkmodules.vtkFiltersCore import vtkImplicitPolyDataDistance
    imp = vtkImplicitPolyDataDistance()
    imp.SetInput(E7.polydata(vv, ff))
    ent = ns.numpy_to_vtk(np.ascontiguousarray(pts, np.float64), deep=1)
    sor = ns.numpy_to_vtk(np.zeros(len(pts)), deep=1)
    imp.FunctionValue(ent, sor)
    return ns.vtk_to_numpy(sor).astype(np.float32)


def coupes_longitudinales(pr, g, v, f, prox, dist, art, pas=0.4):
    """Deux coupes de l'os dans le plan (axe de l'os, face d'appui), pour l'explorateur des réglages de la page :
    B avant correction (guide de coupe : tours, fentes, ponts, manchons, coque, cartilage) ;
    C après correction (guide de réduction, zone de la plaque, vis), avec la largeur de l'os vue de dessus.
    Chaque coupe : distance signée à l'os sur une grille 2D (pas 0,4 mm), et les éléments du cas projetés dans le plan."""
    from scipy.spatial import cKDTree
    gd = pr["guide"]
    K = np.array(gd["centre_section"], float)
    u, vd = E7.unitaire(gd["axe_os"]), E7.unitaire(gd["axe_distal"])
    face = E7.unitaire(gd["face_appui"])
    T = np.array(g["correction_reelle"]["T_4x4"], float)
    plans = [(np.array(p_["point"], float), E7.unitaire(p_["normale"])) for p_ in pr["plans_coupe"]]
    r1 = lambda x: round(float(x), 3)                       # noqa: E731

    def vue(morceaux, ax, dessus=40.0):
        fz = E7.perp(face, ax)
        w = np.cross(ax, fz)
        V = np.vstack([m_[0] for m_ in morceaux])
        x, y, z = (V - K) @ ax, (V - K) @ fz, (V - K) @ w
        pres = np.abs(z) < 12
        x0, x1 = x.min() - 4, x.max() + 4
        y0, y1 = y[pres].min() - 6, y[pres].max() + dessus
        xs, ys = np.arange(x0, x1 + 1e-9, pas), np.arange(y0, y1 + 1e-9, pas)
        X, Y = np.meshgrid(xs, ys)                          # lignes : y croissant ; colonnes : x croissant
        pts = K + X.reshape(-1, 1) * ax + Y.reshape(-1, 1) * fz
        d = np.min([distance_signee_points(vv, ff, pts) for vv, ff in morceaux], axis=0)
        if distance_signee_points(*morceaux[0], (K + 300 * fz)[None])[0] < 0:   # normales vers l'intérieur : signe inversé
            d = -d
        d = d.reshape(len(ys), len(xs))
        # largeur de l'os vue depuis la face d'appui (vue de dessus), par tranches de 0,5 mm le long de l'os
        nb = int(np.ceil((x1 - x0) / 0.5)) + 1
        ib = np.clip(((x - x0) / 0.5).astype(int), 0, nb - 1)
        zmin, zmax = np.full(nb, np.inf), np.full(nb, -np.inf)
        np.minimum.at(zmin, ib, z)
        np.maximum.at(zmax, ib, z)
        ok = np.isfinite(zmin)
        idx = np.arange(nb)
        zmin, zmax = np.interp(idx, idx[ok], zmin[ok]), np.interp(idx, idx[ok], zmax[ok])
        info = {"x0": r1(x0), "y0": r1(y0), "pas": pas, "nx": int(len(xs)), "ny": int(len(ys)),
                "dessus": {"zmin": [round(float(a), 1) for a in zmin], "zmax": [round(float(a), 1) for a in zmax]},
                "o": ecrire_champ(d)}
        p2 = lambda p: [r1((np.asarray(p, float) - K) @ ax), r1((np.asarray(p, float) - K) @ fz)]   # noqa: E731
        v2 = lambda a: [r1(np.asarray(a, float) @ ax), r1(np.asarray(a, float) @ fz)]                # noqa: E731
        return info, pts, p2, v2

    # B : avant correction, plan (bissectrice des axes proximal et distal, face d'appui)
    B, ptsB, p2, v2 = vue([(v, f)], E7.unitaire(u + vd))
    mart = E7.masque_cartilage(art, len(v))
    if mart is not None:
        dc, _ = cKDTree(v[mart]).query(ptsB, distance_upper_bound=60.0)
        B["o_cartilage"] = ecrire_champ(np.minimum(dc, 60.0).reshape(B["ny"], B["nx"]))
    B["plans"] = [{"p": p2(p), "n": v2(n), "c": r1((p - K) @ n)} for p, n in plans]
    B["tours"] = [{"p": p2(t["p"]), "n": v2(t["n"]), "hh": v2(t["hh"]), "hmax": r1(t["sec"]["hmax"]),
                   "hmin": r1(t["sec"]["hmin"]), "hc": r1(t["sec"]["hc"]), "h_stop": r1(t["h_stop"]),
                   "lmin": r1(t["sec"]["lmin"]), "lmax": r1(t["sec"]["lmax"]), "separation": bool(t["separation"])}
                  for t in CAP["tours"]]
    B["broches"] = [{"nom": x["nom"], "fragment": x["fragment"], "a": p2(x["a"]), "o": v2(-np.asarray(x["d"])),
                     "t_os": r1(x["t_os"]), "t_haut": r1(x["t_haut"]), "t_sortie": r1(x["t_sortie"])}
                    for x in CAP["broches"]]
    B["u"], B["vd"], B["c_face"] = v2(u), v2(vd), v2(face)
    B["bouts"] = {"u_min": r1(((v - K) @ u).min()), "vd_max": r1(((v - K) @ vd).max())}

    # C : après correction (fragment proximal fixe, fragment distal déplacé par T). Verticale : direction des broches
    # (toutes parallèles, le long de la face d'appui), comme le repère du guide de réduction dans l'étape 7
    vP, fP = maillage_m(prox)
    vD, fD = maillage_m(dist.transform(T[:3, :4]))
    C, _, p2, v2 = vue([(vP, fP), (vD, fD)], E7.perp(u, face))
    p1, n1 = plans[0]
    C["trait"] = {"p": p2(p1), "n": v2(n1), "c": r1((p1 - K) @ n1)}
    C["broches"] = [{"nom": b["nom"], "a": p2(b["point_axe"]), "o": v2(-np.asarray(b["direction"]))}
                    for b in g["guide_reduction"]["broches_apres_correction"]]
    print(f"  coupe B {B['nx']} × {B['ny']}, coupe C {C['nx']} × {C['ny']}, cartilage : {mart is not None}")
    print("  clés de pr['guide'] :", sorted(gd.keys()))
    return {"B": B, "C": C, "distance_min_articulation_mm": P.DISTANCE_MIN_ARTICULATION_MM}


# --------------------------------------------------------------------------- programme
def main():
    tmp = Path(tempfile.mkdtemp(prefix="explication_guide_"))
    print("planification (cœur JavaScript de l'application)…")
    t0 = time.perf_counter()
    KI.planifier(tmp)
    t_plan = time.perf_counter() - t0
    pr = json.loads((tmp / "prescription.json").read_text(encoding="utf-8"))
    v, f = lire_bin(tmp / "os.bin")
    voisins = [(fv.stem[len("voisin_"):], *lire_bin(fv)) for fv in sorted(tmp.glob("voisin_*.bin"))]
    art = np.frombuffer((tmp / "articulaire.u8").read_bytes(), np.uint8) if (tmp / "articulaire.u8").exists() else None
    e7 = tmp / "etape7"
    e7.mkdir()
    journal = []
    print("étape 7 (construction réelle, fonctions chronométrées)…")
    t0 = time.perf_counter()
    info = E7.generer(tmp / "prescription.json", (v, f), e7, journal=journal.append, image=False, voisins=voisins,
                      articulaire=art)
    t_e7 = time.perf_counter() - t0
    for ligne in journal:
        print("  ", ligne)

    gr = CAP["gr"]
    with E7.parametres_du_cas(pr):
        J, E_, lame = P.GUIDE_JEU_MM, P.GUIDE_EPAISSEUR_MM, P.GUIDE_LAME_MM
    iso = ORIG["isosurface"]

    print("maillages des étapes intermédiaires…")
    m_coque = iso(gr, CAP["F_coque"])
    m_prim = iso(gr, CAP["F_primitives"])
    # matière retirée par les contraintes, hors de la bande de jeu (contre-dépouille, parties fines) : dans les
    # primitives, hors du guide contraint, à plus de J + 0,3 mm de l'os
    F_ret = np.maximum(np.maximum(CAP["F_primitives"], -CAP["F_contraint"]), np.float32(J + 0.3) - CAP["d"])
    m_ret = iso(gr, F_ret)
    corps = CAP["corps"]
    # outils des booléens, rognés à la boîte du guide (la dalle de séparation fait 400 mm)
    vc_, _ = maillage_m(corps)
    lo, hi = vc_.min(0) - 3, vc_.max(0) + 3
    boite = E7.boite_m((lo + hi) / 2, (np.array([1.0, 0, 0]), np.array([0, 1.0, 0]), np.array([0, 0, 1.0])), (hi - lo) / 2)
    outils = CAP["outils"] ^ boite

    # os sans trous, en trois morceaux (fragment proximal, coin, fragment distal), comme le kit
    (p1, n1), (p2, n2) = [(np.array(p_["point"], float), E7.unitaire(p_["normale"])) for p_ in pr["plans_coupe"]]
    s2 = 0.5 * lame
    man = E7.vers_manifold(v, f)
    prox = man.trim_by_plane(tuple(-n1), float(-n1 @ p1) + s2)
    dist = man.trim_by_plane(tuple(n2), float(n2 @ p2) + s2).trim_by_plane(tuple(n1), float(n1 @ p1) + s2)
    coin = man.trim_by_plane(tuple(n1), float(n1 @ p1) - s2).trim_by_plane(tuple(-n2), float(-n2 @ p2) - s2)

    ajouter("os_prox", *maillage_m(prox), 26000, vives=False)
    ajouter("os_coin", *maillage_m(coin), 3000)
    ajouter("os_dist", *maillage_m(dist), 22000, vives=False)
    ajouter("coque", *maillage_m(m_coque), 16000, vives=False)
    ajouter("primitives", *maillage_m(m_prim), 22000)
    ajouter("corps", *maillage_m(corps), 22000)
    ajouter("retire", *maillage_m(m_ret), 12000, vives=False)
    ajouter("outils", *maillage_m(outils), 6000)
    for nom in ("guide_coupe_proximal", "guide_coupe_distal", "guide_coupe_ponts", "guide_reduction"):
        ajouter(nom, *lire_bin(e7 / f"{nom}.bin"), 16000 if nom != "guide_coupe_ponts" else 2000)

    # coupe du champ de distance, perpendiculaire à l'os, au niveau de la broche P2
    g = json.loads((e7 / "guide.json").read_text(encoding="utf-8"))
    br = {b["nom"]: b for b in g["guide_coupe"]["broches"]}
    k2 = int(np.clip(np.rint((gr.vers(np.array(br["P2"]["point_axe"]))[2] - gr.lo[2]) / gr.h), 0, gr.n[2] - 1))
    d2 = CAP["d"][:, :, k2]
    F2 = CAP["F_contraint"][:, :, k2]
    Fp2 = CAP["F_primitives"][:, :, k2]
    q0, q1, q2 = gr.q[0], gr.q[1], float(gr.q[2][k2])
    coupe = {"q0": [float(q0[0]), float(q0[-1])], "q1": [float(q1[0]), float(q1[-1])], "n": [int(len(q0)), int(len(q1))],
             "coins": [[round(float(c), 3) for c in gr.depuis(np.array([a, b, q2]))]
                       for a, b in ((q0[0], q1[0]), (q0[-1], q1[0]), (q0[-1], q1[-1]), (q0[0], q1[-1]))]}
    # manchon de P2 dans la coupe (explication 2D) : point de l'axe dans le plan de coupe, direction dans le plan,
    # étendue du manchon le long de cette direction (du pied, 4 mm dans l'os, au haut du manchon)
    x2 = next(x for x in CAP["broches"] if x["nom"] == "P2")
    aq, oq = gr.vers(x2["a"]), gr.vec(-x2["d"])
    s_ = (q2 - aq[2]) / oq[2] if abs(oq[2]) > 1e-6 else 0.0
    p0 = aq + s_ * oq
    n_ip = float(np.hypot(oq[0], oq[1]))
    coupe["manchon"] = {"p": [float(p0[0]), float(p0[1])], "o": [float(oq[0] / n_ip), float(oq[1] / n_ip)],
                        "t0": float((x2["t_os"] - 4 - s_) * n_ip), "t1": float((x2["t_haut"] - s_) * n_ip),
                        "rs": CAP["Rs"]}
    coupe["conge_mm"] = CAP["conge"]
    # les trois champs de la coupe (centièmes de mm, entiers 16 bits) pour l'image et l'explication 2D
    while BIN.tell() % 4:
        BIN.write(b"\0")
    coupe["o"] = BIN.tell()
    for ch in (d2, Fp2, F2):
        BIN.write(np.round(np.clip(ch, -300, 300) * 100).astype("<i2").tobytes())

    long_ = coupes_longitudinales(pr, g, v, f, prox, dist, art)

    # temps par phase (secondes) : enfants directs de guide_coupe, puis le reste de _generer
    def somme(nom, parent=None):
        return sum(dt for n_, p_, dt in TEMPS if n_ == nom and (parent is None or p_ == parent))
    t_gc = somme("guide_coupe")
    phases = [
        ("Champ de distance à l'os", somme("distance_signee", "guide_coupe") + somme("distance_voisin", "guide_coupe")),
        ("Contre-dépouille", somme("ombre", "guide_coupe")),
        ("Primitives (tours, manchons)", somme("champ_boite_arrondie", "guide_coupe") + somme("champ_cylindre", "guide_coupe")),
        ("Parties trop fines", somme("sans_parties_fines", "guide_coupe")),
        ("Isosurface", somme("isosurface", "guide_coupe")),
        ("Booléens exacts", somme("volume_pieces", "guide_coupe")),
    ]
    phases.append(("Autres calculs du guide de coupe", t_gc - sum(t for _, t in phases)))
    phases += [
        ("Jeu garanti et export STL", somme("assurer_jeu") + somme("exporter")),
        ("Contrôles", somme("controles_coupe") + somme("controles_voisins") + somme("controles_reduction")),
        ("Os corrigé et guide de réduction", somme("os_corrige") + somme("guide_reduction")),
    ]
    phases.append(("Lecture, écriture des fichiers", t_e7 - sum(t for _, t in phases)))

    vol = lambda m_: round(float(m_.volume()) / 1000, 3)   # noqa: E731  cm³
    gc, gred = g["guide_coupe"], g["guide_reduction"]
    T = np.array(g["correction_reelle"]["T_4x4"], float)
    meta = {
        "unites": "mm, repère de l'os (X latéral, Y proximal, Z caudal)",
        "machine": "Apple M5", "date": time.strftime("%d/%m/%Y"),
        "parametres": g["parametres"],
        "deformite": {k: pr["deformite"][k] for k in ("theta_deg", "frontal_deg", "sagittal_deg")},
        "coin": pr["coin"], "strategie": {k: pr["strategie"][k] for k in ("type_coin", "abord", "regle_paley")},
        "plans": [{"point": p_["point"], "normale": p_["normale"]} for p_ in pr["plans_coupe"]],
        "charniere": pr["charniere"], "correction": {"axe": pr["correction"]["axe"], "point": pr["correction"]["point"],
                                                    "angle_deg": pr["correction"]["angle_deg"], "T_reel": T.tolist()},
        "face_appui": pr["guide"]["face_appui"], "retrait": {"proximale": list(map(float, CAP["fp"])),
                                                             "distale": list(map(float, CAP["fd"]))},
        "broches": [{k: b[k] for k in ("nom", "fragment", "point_axe", "direction", "entree_os", "sortie_os")}
                    for b in gc["broches"]],
        "broches_apres": gred["broches_apres_correction"],
        "grille": {"n": [int(x) for x in gr.n], "pas_mm": round(float(gr.h), 3), "noeuds": int(np.prod(gr.n)),
                   "noeuds_distance_exacte": CAP.get("n_exact")},
        "journal": journal,
        "volumes_cm3": {"retire": vol(m_ret), "corps": vol(corps),
                        "guide_coupe": gc["pieces"][0]["volume_cm3"], "guide_reduction": gred["pieces"][0]["volume_cm3"]},
        "triangles_reels": {"guide_coupe": gc["pieces"][0]["triangles"], "guide_reduction": gred["pieces"][0]["triangles"],
                            "os": int(len(f))},
        "controles": {k: gc[k] for k in ("jeu_demande_mm", "jeu_minimal_mesure_mm", "volume_interpenetration_mm3",
                                         "surface_appui_mm2", "moities_apres_coupe_des_ponts", "ordre_retrait", "retrait",
                                         "angle_broches_deg", "etanche_stl", "fentes", "epaisseur_entre_fentes_mm")},
        "reduction": {k: gred[k] for k in ("jeu_minimal_mesure_mm", "distance_barre_os_mm", "parallelisme_manchons_deg",
                                           "longueur_broche_hors_os_min_mm", "etanche_stl")},
        "pieces": {"guide_coupe": gc["pieces"][0], "guide_reduction": gred["pieces"][0]},
        "dimensions": g["dimensions"],
        "temps_s": {"planification_js": round(t_plan, 2), "etape7": round(t_e7, 2),
                    "phases": [[n_, round(t_, 3)] for n_, t_ in phases]},
        "coupe": coupe, "long": long_, "maillages": MAILLAGES,
        "jeu_mm": J, "epaisseur_mm": E_,
        "versions": versions(),
    }
    (ICI / "scene.json").write_text(json.dumps(meta, ensure_ascii=False, indent=1), encoding="utf-8")
    (ICI / "scene.bin.gz").write_bytes(gzip.compress(BIN.getvalue(), 9))
    print(f"scene.json, scene.bin.gz ({len(BIN.getvalue()) / 1e6:.2f} Mo, {(ICI / 'scene.bin.gz').stat().st_size / 1e6:.2f} Mo compressé)")
    print(f"planification {t_plan:.1f} s, étape 7 {t_e7:.1f} s")
    for n_, t_ in phases:
        print(f"  {n_:36s} {t_:6.2f} s")


if __name__ == "__main__":
    main()
