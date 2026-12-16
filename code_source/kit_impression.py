"""
kit_impression.py : kit de démonstration à imprimer en 3D pour la présentation. Fémur du lévrier (vrai scanner) avec une
déformité FICTIVE valgus + procurvatum, corrigée par un coin de fermeture.

Rôle    : planifie le cas avec le cœur de calcul JavaScript (comme l'onglet CORA et refaire_exemples.py), construit
          les guides avec l'étape 7, puis prépare les pièces à imprimer :
            os_1_fragment_proximal.stl   os déformé déjà coupé : fragment proximal (trous P1, P2)
            os_2_coin.stl                coin d'os entre les deux traits de scie (amovible)
            os_3_fragment_distal.stl     fragment distal (trous D1, D2)
            guide_coupe.stl              guide de coupe (étape 7)
            guide_reduction.stl          guide de réduction (étape 7)
            broches_x4.stl               les 4 broches, imprimées à part
          Les 3 morceaux forment UN seul os : coin en place, c'est l'os déformé (le guide de coupe s'y pose et les
          broches passent de ses manchons dans les trous) ; coin retiré et fragment distal tourné jusqu'au contact,
          c'est l'os corrigé (les 4 broches sont parallèles et le guide de réduction s'enfile dessus).
          Les fragments sont coupés comme dans l'étape 7 (os_corrige) : chaque trait enlève l'épaisseur de la lame,
          si bien que les fragments refermés tombent exactement sous le guide de réduction. Le coin reprend ces deux
          épaisseurs de lame : remis en place, il redonne exactement l'os déformé, sous le guide de coupe.
Réglages : imprimante à fil (FDM). Broches de 3 mm (des broches de 1,6 mm imprimées casseraient), trous des os et des
          manchons à 3,4 mm (jeu de 0,4 mm), jeu de 0,5 mm entre l'os et la coque du guide. Ces réglages passent par
          la planification : manchons et entraxe des broches s'y adaptent.
Sorties : CT-CORA3D/Impression 3D/greyhound_fémur_déformé/ (dossier ignoré par git), avec apercu.png et LISEZ-MOI.txt
Usage   : python kit_impression.py  (depuis code_source/ ; il faut node)
"""
import json
import functools
import shutil
import subprocess
import sys
import tempfile
import unicodedata
from pathlib import Path

import manifold3d as m3d
import numpy as np

import etape7_guide as E7
import parametres as P
import rendu_apercu as RA
from refaire_exemples import lire_bin

SERIE, OS, CAS, COIN = "greyhound_hindlimb_hip_to_knee", "femur", "femur-valgus-procurvatum", "fermeture"
REGLAGES = {"thetaF": 15, "thetaS": 10, "niveau": 0.62}   # angles projetés (°), apex à 62 % depuis proximal, sans torsion
IMPRESSION = {"broche_mm": 3.0, "jeu_broche_mm": 0.4, "jeu_mm": 0.5}   # imprimante à fil
DEPASSE_MM = 12.0          # longueur de broche qui dépasse au-dessus du manchon le plus haut (pour la saisir)
SORTIE_MM = 3.0            # longueur de broche qui sort de l'os du côté opposé
DOSSIER = P.RACINE / "Impression 3D" / unicodedata.normalize("NFC", "greyhound_fémur_déformé")

PLANIFIER_JS = r"""
import fs from 'fs'; import path from 'path';
const [CODE, OUT, CFG] = process.argv.slice(2);
const cfg = JSON.parse(CFG);
const C = await import(path.join(CODE, 'cora/app/cora_simple.js'));
const lireBin = (f) => { const b = fs.readFileSync(f), ab = b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
  const [nv, nf] = new Uint32Array(ab, 0, 2); return { pos: new Float32Array(ab, 8, nv * 3).slice(), idx: new Uint32Array(ab, 8 + nv * 12, nf * 3).slice() }; };
const ecrireBin = (f, pos, idx) => fs.writeFileSync(f, Buffer.concat([Buffer.from(new Uint32Array([pos.length / 3, idx.length / 3]).buffer),
  Buffer.from(Float32Array.from(pos).buffer), Buffer.from(Uint32Array.from(idx).buffer)]));
const dir = path.join(CODE, '..', 'exemples', cfg.serie);
const json = JSON.parse(fs.readFileSync(path.join(dir, `cora_${cfg.os}.json`)));
const meshes = Object.fromEntries(Object.entries(json.maillages).map(([n, f]) => [n, lireBin(path.join(dir, f))]));
const model = C.modeleReel(json, meshes);
const P = C.planifier(model, C.casDe(cfg.cas), { reference: 'sain', torsion: 0, ...cfg.reglages, parametresGuide: cfg.impression });
if (!P.osteo[cfg.coin]) throw new Error(`${cfg.cas} : pas de coin de ${cfg.coin}`);
fs.writeFileSync(path.join(OUT, 'prescription.json'), JSON.stringify(C.prescription(P, cfg.coin, { parametresGuide: cfg.impression }), null, 2));
ecrireBin(path.join(OUT, 'os.bin'), P.pos[cfg.os], meshes[cfg.os].idx);
const voisins = { ...Object.fromEntries(P.meshes.filter((n) => n !== cfg.os).map((n) => [n, P.pos[n]])), ...(P.voisins || {}) };
for (const [nom, pos] of Object.entries(voisins)) if (meshes[nom]) ecrireBin(path.join(OUT, `voisin_${nom}.bin`), pos, meshes[nom].idx);
if (P.articulaire) fs.writeFileSync(path.join(OUT, 'articulaire.u8'), Uint8Array.from(P.articulaire, (x) => (x ? 255 : 0)));
"""


def planifier(tmp):
    """Planification (cœur JavaScript) : prescription.json, os.bin (os déformé), voisins, cartilage."""
    node = shutil.which("node")
    if not node:
        sys.exit("node est introuvable : il faut Node.js pour planifier le cas (cœur de calcul JavaScript)")
    (tmp / "planifier.mjs").write_text(PLANIFIER_JS, encoding="utf-8")
    cfg = {"serie": SERIE, "os": OS, "cas": CAS, "coin": COIN, "reglages": REGLAGES, "impression": IMPRESSION}
    r = subprocess.run([node, str(tmp / "planifier.mjs"), str(Path(__file__).resolve().parent), str(tmp), json.dumps(cfg)],
                       capture_output=True, text=True, encoding="utf-8")
    if r.returncode:
        sys.exit(f"planification impossible : {r.stderr.strip()[-600:]}")


def traverse(man, a, d):
    """Abscisses (le long de la broche a + t·d) de l'entrée et de la sortie de l'os."""
    v, _ = E7.depuis_manifold(man ^ E7.cylindre_m(a, d, -80.0, 80.0, 0.3, 12))
    t = (v - a) @ d
    return float(t.min()), float(t.max())


def broche_m(longueur, r, chanfrein=0.4):
    """Broche couchée le long de X sur le plateau (z ≥ 0), bouts chanfreinés."""
    c = chanfrein
    z = (m3d.Manifold.cylinder(c, r - c, r, 48)
         + m3d.Manifold.cylinder(longueur - 2 * c, r, r, 48).translate((0, 0, c))
         + m3d.Manifold.cylinder(c, r, r - c, 48).translate((0, 0, longueur - c)))
    return z.rotate((0, 90, 0)).translate((0, 0, r))


def fr(x, n=1):
    """Nombre écrit à la française (virgule décimale)."""
    return f"{x:.{n}f}".replace(".", ",")


def union(liste):
    return functools.reduce(lambda a, b: a + b, liste)


def main():
    tmp = Path(tempfile.mkdtemp(prefix="kit_impression_"))
    planifier(tmp)
    pr = json.loads((tmp / "prescription.json").read_text(encoding="utf-8"))
    v, f = lire_bin(tmp / "os.bin")
    voisins = [(fv.stem[len("voisin_"):], *lire_bin(fv)) for fv in sorted(tmp.glob("voisin_*.bin"))]
    art = np.frombuffer((tmp / "articulaire.u8").read_bytes(), np.uint8) if (tmp / "articulaire.u8").exists() else None
    e7 = tmp / "etape7"
    e7.mkdir()
    info = E7.generer(tmp / "prescription.json", (v, f), e7, journal=lambda *_: None, voisins=voisins, articulaire=art)

    plans = [(np.array(p["point"], float), E7.unitaire(p["normale"])) for p in pr["plans_coupe"]]
    if len(plans) != 2:
        sys.exit("coin de fermeture attendu (deux traits de scie)")
    broches = E7.lire_broches(pr)
    with E7.parametres_du_cas(pr):
        T = E7.transformation_reelle(pr, plans)
        s2 = 0.5 * P.GUIDE_LAME_MM
        r_trou = 0.5 * (P.GUIDE_BROCHE_MM + P.GUIDE_JEU_BROCHE_MM)
        r_broche = 0.5 * P.GUIDE_BROCHE_MM
    R = T[:3, :3]
    (p1, n1), (p2, n2) = plans

    # fragments : même découpe que l'étape 7 (os_corrige), trait de scie compris
    man = E7.vers_manifold(v, f)
    prox = man.trim_by_plane(tuple(-n1), float(-n1 @ p1) + s2)
    dist = man.trim_by_plane(tuple(n2), float(n2 @ p2) + s2).trim_by_plane(tuple(n1), float(n1 @ p1) + s2)
    # coin : entre les deux traits, épaisseur des deux lames comprise (remis en place, l'os déformé est complet)
    coin = man.trim_by_plane(tuple(n1), float(n1 @ p1) - s2).trim_by_plane(tuple(-n2), float(-n2 @ p2) - s2)

    # trous : le long de chaque broche, à travers tout l'os
    cyl = {b["nom"]: E7.cylindre_m(b["a"], b["d"], -60.0, 60.0, r_trou) for b in broches}
    trous_p = [cyl[b["nom"]] for b in broches if b["fragment"] == "proximal"]
    trous_d = [cyl[b["nom"]] for b in broches if b["fragment"] == "distal"]
    prox_t = prox - union(trous_p)
    dist_t = dist - union(trous_d)
    coin_t = coin - union(trous_p + trous_d)

    # broches après la correction (les distales suivent le fragment distal)
    apres = [{**b, "a": E7.appliquer(T, b["a"]) if b["fragment"] == "distal" else b["a"],
              "d": R @ b["d"] if b["fragment"] == "distal" else b["d"]} for b in broches]
    dP = [b["d"] for b in broches if b["fragment"] == "proximal"]
    dD = [b["d"] for b in broches if b["fragment"] == "distal"]
    dD_c = [b["d"] for b in apres if b["fragment"] == "distal"]
    angle_avant = max(E7.angle_deg(a, b) for a in dP for b in dD)
    angle_apres = max(E7.angle_deg(a, b) for a in dP for b in dD_c)

    # longueur des broches (la plus grande des deux, + DEPASSE_MM pour la saisir) :
    #   guide de coupe : du haut du manchon à la pointe, 3 mm sous la corticale opposée (profondeur de forage max) ;
    #   guide de réduction : traversée de l'os + SORTIE_MM + longueur hors de l'os qu'il demande (barre et manchons)
    g = json.loads((e7 / "guide.json").read_text(encoding="utf-8"))
    forage = max(x["profondeur_forage_max_mm"] for x in g["guide_coupe"]["broches"])
    hors_os = g["guide_reduction"]["longueur_broche_hors_os_min_mm"]
    traversees = {b["nom"]: traverse(prox if b["fragment"] == "proximal" else dist, b["a"], b["d"]) for b in broches}
    besoin = max(forage, max(t1 - t0 for t0, t1 in traversees.values()) + SORTIE_MM + hors_os)
    longueur = float(np.ceil((besoin + DEPASSE_MM) / 5) * 5)
    une = broche_m(longueur, r_broche)
    quatre = union([une.translate((0, 8.0 * i, 0)) for i in range(4)])

    # écriture
    if DOSSIER.exists():
        shutil.rmtree(DOSSIER)
    DOSSIER.mkdir(parents=True)
    pieces = [("os_1_fragment_proximal.stl", prox_t, "fragment proximal"), ("os_2_coin.stl", coin_t, "coin"),
              ("os_3_fragment_distal.stl", dist_t, "fragment distal"), ("broches_x4.stl", quatre, "4 broches")]
    bilan = {}
    for nom, m_, titre in pieces:
        _m, vv, ff, ctl = E7.exporter(m_, DOSSIER / nom, titre)
        bilan[nom] = {"volume_mm3": round(float(m_.volume()), 1), "pieces": len(m_.decompose()),
                      "etanche": ctl["etanche_stl"], "dimensions_mm": [round(float(x), 1) for x in np.ptp(vv, axis=0)]}
    for nom in ("guide_coupe.stl", "guide_reduction.stl"):
        shutil.copy(e7 / nom, DOSSIER / nom)
        vv, _ = RA.lire_stl(DOSSIER / nom)
        bilan[nom] = {"etanche": E7.etanche_stl(DOSSIER / nom)[0], "dimensions_mm": [round(float(x), 1) for x in np.ptp(vv, axis=0)]}
    shutil.copy(tmp / "prescription.json", DOSSIER / "prescription.json")
    shutil.copy(e7 / "guide.json", DOSSIER / "guide.json")

    # contrôles : les 3 morceaux ne se chevauchent pas et redonnent l'os déformé ; os refermé identique à l'os
    # corrigé de l'étape 7 (aux trous près) ; coin non percé
    chevauchement = sum(float((x ^ y).volume()) for x, y in ((prox, coin), (coin, dist), (prox, dist)))
    manque = float(man.volume() - prox.volume() - coin.volume() - dist.volume())
    vol_ref = float(E7.vers_manifold(*lire_bin(e7 / "os_corrige.bin")).volume())
    vol_corr_plein = float((prox + dist.transform(T[:3, :])).volume())
    controles = {
        "angle_max_broches_avant_deg": round(angle_avant, 2),
        "angle_max_broches_apres_deg": round(angle_apres, 3),
        "chevauchement_des_3_morceaux_mm3": round(chevauchement, 3),
        "os_deforme_manquant_mm3": round(manque, 2),
        "volume_os_corrige_etape7_mm3": round(vol_ref, 1),
        "volume_os_corrige_kit_sans_trous_mm3": round(vol_corr_plein, 1),
        "coin_perce_mm3": round(float(coin.volume() - coin_t.volume()), 2),
        "longueur_broche_mm": longueur,
        "traversees_mm": {k: round(t1 - t0, 1) for k, (t0, t1) in traversees.items()},
        "forage_guide_coupe_max_mm": forage, "broche_hors_os_reduction_mm": hors_os,
        "alertes_etape7": info["alertes"],
    }

    # aperçu : os déformé + guide de coupe ; fragments écartés ; os corrigé + guide de réduction
    vg, fg = RA.lire_stl(DOSSIER / "guide_coupe.stl")
    vr, fr_ = RA.lire_stl(DOSSIER / "guide_reduction.stl")
    face = E7.unitaire(pr["guide"]["face_appui"])
    haut = -E7.unitaire(pr["guide"]["axe_os"])
    vue = RA.vue(face, haut)

    def tiges(liste, couleur="#2f6fb5"):
        """Broches dessinées : même position le long de chaque broche (bout à SORTIE_MM sous l'os), repère au choix."""
        out = []
        for b, b0 in zip(liste, broches):
            t1 = traversees[b0["nom"]][1]
            c = b["a"] + b["d"] * (t1 + SORTIE_MM - longueur / 2)
            out.append((*RA.cylindre(c, b["d"], r_broche, longueur), couleur))
        return out

    os_c, coin_c = "#e8dcc4", "#d9534f"
    p1v, p1f = E7.depuis_manifold(prox_t)
    dv, df = E7.depuis_manifold(dist_t)
    cv, cf = E7.depuis_manifold(coin_t)
    dcv = E7.appliquer(T, dv)
    sorti = 30.0 * vue["x"]                                         # coin posé à côté (image seulement)
    W, H = 560, 900
    panneaux = [
        ("1. Coin en place : os déformé + guide de coupe",
         RA.image([(p1v, p1f, os_c), (cv, cf, coin_c), (dv, df, os_c), (vg, fg, "#5fa8d3")] + tiges(broches), vue, W, H)),
        ("2. Coin retiré : broches pas parallèles",
         RA.image([(p1v, p1f, os_c), (cv + sorti, cf, coin_c), (dv, df, os_c)] + tiges(broches), vue, W, H)),
        ("3. Fragment distal tourné : broches parallèles,\nguide de réduction enfilé",
         RA.image([(p1v, p1f, os_c), (dcv, df, os_c), (vr, fr_, "#5cb85c")] + tiges(apres), vue, W, H)),
    ]
    RA.assembler(DOSSIER / "apercu.png", panneaux, largeur_px=1700, hauteur_px=950)

    lisez_moi = f"""Kit de démonstration CT-CORA3D : fémur de lévrier (vrai scanner), déformité FICTIVE valgus {REGLAGES['thetaF']}° + procurvatum {REGLAGES['thetaS']}°,
corrigée par un coin de fermeture (règle {pr['strategie']['regle_paley']}, abord {pr['strategie']['abord']}). Fichier produit par code_source/kit_impression.py.

Pièces (unités : mm)
  os_1_fragment_proximal.stl   haut du fémur déformé, trous P1 et P2
  os_2_coin.stl                coin amovible (épaisseur des deux traits de scie comprise)
  os_3_fragment_distal.stl     bas du fémur, trous D1 et D2
  guide_coupe.stl              guide de coupe (se pose sur l'os, coin en place)
  guide_reduction.stl          guide de réduction (s'enfile sur les 4 broches, coin retiré et os refermé)
  broches_x4.stl               les 4 broches Ø {fr(2 * r_broche)} mm × {longueur:.0f} mm
  apercu.png                   les 3 étapes de la démonstration
  Les 3 morceaux os_1, os_2, os_3 forment UN seul os : imprimez-les dans la même couleur, ou le coin en rouge.

Réglages (imprimante à fil)
  broches Ø {fr(2 * r_broche)} mm ; trous des os et des manchons Ø {fr(2 * r_trou)} mm ; jeu os/coque {fr(IMPRESSION['jeu_mm'])} mm.
  Os : PLA, couches de 0,2 mm, remplissage 15 %, supports. Coin : à plat sur sa grande face.
  Broches : couchées, remplissage 100 %. Si une broche force : repercer le trou à {fr(2 * r_trou)} mm.

Démonstration
  1. Coin en place, les 3 morceaux tenus ensemble : c'est l'os déformé. Poser le guide de coupe, enfiler les 4 broches
     dans les manchons jusque dans l'os : elles ne sont pas parallèles (jusqu'à {angle_avant:.0f}° entre une proximale
     et une distale).
  2. Retirer les broches et le guide de coupe, remettre les broches dans les trous de l'os, puis retirer le coin.
  3. Tourner le fragment distal jusqu'au contact avec le fragment proximal : les 4 broches deviennent parallèles
     ({fr(angle_apres, 2)}°) et le guide de réduction s'enfile dessus.
  4. Pour recommencer : remettre le coin.
"""
    (DOSSIER / "LISEZ-MOI.txt").write_text(lisez_moi, encoding="utf-8")
    shutil.rmtree(tmp, ignore_errors=True)
    print(json.dumps({"dossier": str(DOSSIER), "pieces": bilan, "controles": controles}, ensure_ascii=False, indent=1))


if __name__ == "__main__":
    main()
