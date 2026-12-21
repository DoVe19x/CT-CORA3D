"""
kit_impression.py: demonstration kit to be 3D printed for the presentation. Greyhound femur (real CT scan) with a
SIMULATED valgus + procurvatum deformity, corrected by a closing wedge.

Role    : plans the case with the JavaScript computation core (like the CORA tab and refaire_exemples.py), builds
          the guides with step 7, then prepares the parts to print:
            os_1_fragment_proximal.stl   deformed bone already cut: proximal fragment (holes P1, P2)
            os_2_coin.stl                bone wedge between the two saw cuts (removable)
            os_3_fragment_distal.stl     distal fragment (holes D1, D2)
            guide_coupe.stl              cutting guide (step 7)
            guide_reduction.stl          reduction guide (step 7)
            broches_x4.stl               the 4 pins, printed separately
          The 3 pieces form ONE bone: with the wedge in place, it is the deformed bone (the cutting guide sits on it and
          the pins go from its sleeves into the holes); with the wedge removed and the distal fragment turned until contact,
          it is the corrected bone (the 4 pins are parallel and the reduction guide slides onto them).
          The fragments are cut as in step 7 (os_corrige): each cut removes the thickness of the blade,
          so that the closed fragments fall exactly under the reduction guide. The wedge includes these two
          blade thicknesses: put back in place, it gives exactly the deformed bone, under the cutting guide.
Settings: filament printer (FDM). 3 mm pins (printed 1.6 mm pins would break), holes of the bones and
          sleeves at 3.4 mm (0.4 mm clearance), 0.5 mm clearance between the bone and the shell of the guide. These settings
          go through the planning: sleeves and pin spacing adapt to them.
Outputs : CT-CORA3D/Impression 3D/greyhound_fémur_déformé/ (folder ignored by git), with apercu.png and README.txt
Usage   : python kit_impression.py  (from code_source/; node is needed)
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
REGLAGES = {"thetaF": 15, "thetaS": 10, "niveau": 0.62}   # projected angles (°), apex at 62 % from proximal, no torsion
IMPRESSION = {"broche_mm": 3.0, "jeu_broche_mm": 0.4, "jeu_mm": 0.5}   # filament printer
DEPASSE_MM = 12.0          # length of pin that sticks out above the highest sleeve (to hold it)
SORTIE_MM = 3.0            # length of pin that comes out of the bone on the opposite side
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
    """Planning (JavaScript core): prescription.json, os.bin (deformed bone), neighbours, cartilage."""
    node = shutil.which("node")
    if not node:
        sys.exit("node not found: Node.js is needed to plan the case (JavaScript computation core)")
    (tmp / "planifier.mjs").write_text(PLANIFIER_JS, encoding="utf-8")
    cfg = {"serie": SERIE, "os": OS, "cas": CAS, "coin": COIN, "reglages": REGLAGES, "impression": IMPRESSION}
    r = subprocess.run([node, str(tmp / "planifier.mjs"), str(Path(__file__).resolve().parent), str(tmp), json.dumps(cfg)],
                       capture_output=True, text=True, encoding="utf-8")
    if r.returncode:
        sys.exit(f"planning impossible: {r.stderr.strip()[-600:]}")


def traverse(man, a, d):
    """Abscissas (along the pin a + t·d) of the entry into and exit from the bone."""
    v, _ = E7.depuis_manifold(man ^ E7.cylindre_m(a, d, -80.0, 80.0, 0.3, 12))
    t = (v - a) @ d
    return float(t.min()), float(t.max())


def broche_m(longueur, r, chanfrein=0.4):
    """Pin lying along X on the build plate (z ≥ 0), chamfered ends."""
    c = chanfrein
    z = (m3d.Manifold.cylinder(c, r - c, r, 48)
         + m3d.Manifold.cylinder(longueur - 2 * c, r, r, 48).translate((0, 0, c))
         + m3d.Manifold.cylinder(c, r, r - c, 48).translate((0, 0, longueur - c)))
    return z.rotate((0, 90, 0)).translate((0, 0, r))


def fr(x, n=1):
    """Number written with a decimal point."""
    return f"{x:.{n}f}"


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
        sys.exit("closing wedge expected (two saw cuts)")
    broches = E7.lire_broches(pr)
    with E7.parametres_du_cas(pr):
        T = E7.transformation_reelle(pr, plans)
        s2 = 0.5 * P.GUIDE_LAME_MM
        r_trou = 0.5 * (P.GUIDE_BROCHE_MM + P.GUIDE_JEU_BROCHE_MM)
        r_broche = 0.5 * P.GUIDE_BROCHE_MM
    R = T[:3, :3]
    (p1, n1), (p2, n2) = plans

    # fragments: same cutting as step 7 (os_corrige), saw kerf included
    man = E7.vers_manifold(v, f)
    prox = man.trim_by_plane(tuple(-n1), float(-n1 @ p1) + s2)
    dist = man.trim_by_plane(tuple(n2), float(n2 @ p2) + s2).trim_by_plane(tuple(n1), float(n1 @ p1) + s2)
    # wedge: between the two cuts, thickness of both blades included (put back in place, the deformed bone is complete)
    coin = man.trim_by_plane(tuple(n1), float(n1 @ p1) - s2).trim_by_plane(tuple(-n2), float(-n2 @ p2) - s2)

    # holes: along each pin, through the whole bone
    cyl = {b["nom"]: E7.cylindre_m(b["a"], b["d"], -60.0, 60.0, r_trou) for b in broches}
    trous_p = [cyl[b["nom"]] for b in broches if b["fragment"] == "proximal"]
    trous_d = [cyl[b["nom"]] for b in broches if b["fragment"] == "distal"]
    prox_t = prox - union(trous_p)
    dist_t = dist - union(trous_d)
    coin_t = coin - union(trous_p + trous_d)

    # pins after the correction (the distal ones follow the distal fragment)
    apres = [{**b, "a": E7.appliquer(T, b["a"]) if b["fragment"] == "distal" else b["a"],
              "d": R @ b["d"] if b["fragment"] == "distal" else b["d"]} for b in broches]
    dP = [b["d"] for b in broches if b["fragment"] == "proximal"]
    dD = [b["d"] for b in broches if b["fragment"] == "distal"]
    dD_c = [b["d"] for b in apres if b["fragment"] == "distal"]
    angle_avant = max(E7.angle_deg(a, b) for a in dP for b in dD)
    angle_apres = max(E7.angle_deg(a, b) for a in dP for b in dD_c)

    # length of the pins (the larger of the two, + DEPASSE_MM to hold it):
    #   cutting guide: from the top of the sleeve to the tip, 3 mm below the opposite cortex (max drilling depth);
    #   reduction guide: crossing of the bone + SORTIE_MM + length outside the bone that it needs (bar and sleeves)
    g = json.loads((e7 / "guide.json").read_text(encoding="utf-8"))
    forage = max(x["profondeur_forage_max_mm"] for x in g["guide_coupe"]["broches"])
    hors_os = g["guide_reduction"]["longueur_broche_hors_os_min_mm"]
    traversees = {b["nom"]: traverse(prox if b["fragment"] == "proximal" else dist, b["a"], b["d"]) for b in broches}
    besoin = max(forage, max(t1 - t0 for t0, t1 in traversees.values()) + SORTIE_MM + hors_os)
    longueur = float(np.ceil((besoin + DEPASSE_MM) / 5) * 5)
    une = broche_m(longueur, r_broche)
    quatre = union([une.translate((0, 8.0 * i, 0)) for i in range(4)])

    # writing
    if DOSSIER.exists():
        shutil.rmtree(DOSSIER)
    DOSSIER.mkdir(parents=True)
    pieces = [("os_1_fragment_proximal.stl", prox_t, "proximal fragment"), ("os_2_coin.stl", coin_t, "coin"),
              ("os_3_fragment_distal.stl", dist_t, "distal fragment"), ("broches_x4.stl", quatre, "4 pins")]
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

    # checks: the 3 pieces do not overlap and give back the deformed bone; closed bone identical to the
    # corrected bone of step 7 (apart from the holes); wedge not drilled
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

    # preview: deformed bone + cutting guide; separated fragments; corrected bone + reduction guide
    vg, fg = RA.lire_stl(DOSSIER / "guide_coupe.stl")
    vr, fr_ = RA.lire_stl(DOSSIER / "guide_reduction.stl")
    face = E7.unitaire(pr["guide"]["face_appui"])
    haut = -E7.unitaire(pr["guide"]["axe_os"])
    vue = RA.vue(face, haut)

    def tiges(liste, couleur="#2f6fb5"):
        """Drawn pins: same position along each pin (end SORTIE_MM below the bone), frame of your choice."""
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
    sorti = 30.0 * vue["x"]                                         # wedge placed beside (image only)
    W, H = 560, 900
    panneaux = [
        ("1. Wedge in place: deformed bone + cutting guide",
         RA.image([(p1v, p1f, os_c), (cv, cf, coin_c), (dv, df, os_c), (vg, fg, "#5fa8d3")] + tiges(broches), vue, W, H)),
        ("2. Wedge removed: pins not parallel",
         RA.image([(p1v, p1f, os_c), (cv + sorti, cf, coin_c), (dv, df, os_c)] + tiges(broches), vue, W, H)),
        ("3. Distal fragment rotated: pins parallel,\nreduction guide slid on",
         RA.image([(p1v, p1f, os_c), (dcv, df, os_c), (vr, fr_, "#5cb85c")] + tiges(apres), vue, W, H)),
    ]
    RA.assembler(DOSSIER / "apercu.png", panneaux, largeur_px=1700, hauteur_px=950)

    lisez_moi = f"""CT-CORA3D demonstration kit: greyhound femur (real CT scan), FICTITIOUS deformity valgus {REGLAGES['thetaF']}° + procurvatum {REGLAGES['thetaS']}°,
corrected by a closing wedge (rule {pr['strategie']['regle_paley']}, {pr['strategie']['abord']} approach). File produced by code_source/kit_impression.py.

Parts (units: mm)
  os_1_fragment_proximal.stl   top of the deformed femur, holes P1 and P2
  os_2_coin.stl                removable wedge (thickness of the two saw cuts included)
  os_3_fragment_distal.stl     bottom of the femur, holes D1 and D2
  guide_coupe.stl              cutting guide (sits on the bone, wedge in place)
  guide_reduction.stl          reduction guide (slides onto the 4 pins, wedge removed and bone closed)
  broches_x4.stl               the 4 pins Ø {fr(2 * r_broche)} mm × {longueur:.0f} mm
  apercu.png                   the 3 steps of the demonstration
  The 3 pieces os_1, os_2, os_3 form ONE single bone: print them in the same colour, or the wedge in red.

Settings (filament printer)
  pins Ø {fr(2 * r_broche)} mm; holes of the bones and sleeves Ø {fr(2 * r_trou)} mm; bone/shell clearance {fr(IMPRESSION['jeu_mm'])} mm.
  Bones: PLA, 0.2 mm layers, 15 % infill, supports. Wedge: flat on its large face.
  Pins: lying down, 100 % infill. If a pin is tight: drill the hole again at {fr(2 * r_trou)} mm.

Demonstration
  1. Wedge in place, the 3 pieces held together: this is the deformed bone. Fit the cutting guide, push the 4 pins
     through the sleeves into the bone: they are not parallel (up to {angle_avant:.0f}° between a proximal
     and a distal one).
  2. Remove the pins and the cutting guide, put the pins back in the holes of the bone, then remove the wedge.
  3. Rotate the distal fragment until it touches the proximal fragment: the 4 pins become parallel
     ({fr(angle_apres, 2)}°) and the reduction guide slides onto them.
  4. To start again: put the wedge back.
"""
    (DOSSIER / "README.txt").write_text(lisez_moi, encoding="utf-8")
    shutil.rmtree(tmp, ignore_errors=True)
    print(json.dumps({"dossier": str(DOSSIER), "pieces": bilan, "controles": controles}, ensure_ascii=False, indent=1))


if __name__ == "__main__":
    main()
