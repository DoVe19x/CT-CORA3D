"""
test_guide.py: checks the construction of the printable guides (etape7_guide.py).

1. Synthetic bent bone (two cylinders of radius 8 mm, bent by 15° in varus, spherical epiphyses) with
   prescriptions written by hand, like those of the CORA tab (format v2.2): closing wedge, then opening
   wedge with a derotation of 12°. Checks: no warning; watertight STL; clearance ≥ 0.3 mm and no
   interpenetration; 2 halves after cutting the bridges, each one removable without hitting the bone or the other one;
   slots empty over their whole width (0.8 mm) and in the right plane, walls present on both sides, chamfered entry; pin
   holes empty and coaxial with the prescribed pins; top of each tower (measured by ray casting on the STL) at the
   guidance height g above the shell, and blade depth announced in guide.json = distance measured from the top
   of the tower to the hinge (or to the opposite cortex); reduction guide, checked on the files alone (STL and
   pins after the correction from guide.json): each pin passes in its sleeve, and an offset of 0.3 mm blocks
   it.
   Then the closing wedge with a neighbouring bone (cylinder of radius 4 mm, 1.5 mm from the bone, which encroaches on
   the sector of the shell) and a band of cartilage under the distal end of the shell: clearance ≥ 1 mm to the
   neighbour, no interpenetration, shell outside the cartilage, no warning.
2. Segmented real bones (optional: if node and exemples/*/cora_<bone>.json exist): prescriptions exported by the
   JavaScript computation core (femur, closing wedge + test torsion; tibia valgus, advised closing wedge),
   guides without warning; tibia valgus, forced opening wedge (lateral face, fibula in the path of the blade): guide
   refused (GuideImpossible: it would occupy the space between the tibia and the fibula); femur, opening wedge with a
   plate zone of 40 mm: plate zone free (pins and reduction guide outside it, bar above it).

Usage (from code_source/): ../../.venv/bin/python tests/test_guide.py [--rapide]   (--rapide: without part 2)
"""
import json
import shutil
import subprocess
import sys
import tempfile
import time
from pathlib import Path

import manifold3d as m3d
import numpy as np

ICI = Path(__file__).resolve().parent
sys.path.insert(0, str(ICI.parent))
import etape7_guide as E7      # noqa: E402
import parametres as P         # noqa: E402

ECHECS = []


def verifier(cond, texte):
    print(("  ok   " if cond else "  FAIL  ") + texte)
    if not cond:
        ECHECS.append(texte)


def rotation(axe, angle_deg):
    """Rotation matrix (Rodrigues) around the unit axis, angle in degrees (right-hand rule)."""
    k = E7.unitaire(axe)
    a = np.radians(angle_deg)
    K = np.array([[0, -k[2], k[1]], [k[2], 0, -k[0]], [-k[1], k[0], 0]])
    return np.eye(3) + np.sin(a) * K + (1 - np.cos(a)) * K @ K


def autour(point, axe, angle_deg):
    """4 × 4 transformation: rotation around the line (point, axe)."""
    T = np.eye(4)
    T[:3, :3] = rotation(axe, angle_deg)
    T[:3, 3] = point - T[:3, :3] @ point
    return T


def appliquer(T, p):
    return T[:3, :3] @ p + T[:3, 3]


def os_coude(theta=15.0, R=8.0, L=90.0):
    """Bone bent by θ in varus (right limb: X lateral, Y proximal, Z caudal), apex at the origin."""
    u = np.array([0.0, -1.0, 0.0])                                       # proximal axis, towards distal
    v = np.array([-np.sin(np.radians(theta)), -np.cos(np.radians(theta)), 0.0])   # distal axis (varus: towards medial)
    parts = [E7.cylindre_m(np.zeros(3), -u, 0.0, L, R, 96), E7.cylindre_m(np.zeros(3), v, 0.0, L, R, 96),
             m3d.Manifold.sphere(R, 96), m3d.Manifold.sphere(11.0, 96).translate(tuple(-u * L)),
             m3d.Manifold.sphere(11.0, 96).translate(tuple(v * L))]
    man = m3d.Manifold.batch_boolean(parts, m3d.OpType.Add)
    return man, u, v


def prescription(u, v, theta, kind, R=8.0, derotation=0.0):
    """Prescription v2.2 “by hand” (same conventions as prescription() of the JavaScript core)."""
    A = np.zeros(3)                                                      # CORA = centre of the section
    c = E7.unitaire(u - v)                                               # convex side
    b = E7.unitaire(u + v)                                               # normal of the bisector plane
    k = E7.unitaire(np.cross(v, u))                                      # correction axis: turns v towards u
    H = A - c * (R - 2) if kind == "fermeture" else A + c * (R - 2)      # hinge 2 mm inside the cortex
    plans = [(H, u), (H, v)] if kind == "fermeture" else [(H, b)]
    face = c if kind == "fermeture" else -c
    Tang = autour(H, k, theta)
    if derotation:                                                       # opening: around the realigned axis, afterwards
        T = autour(A, -u, derotation) @ Tang
    else:
        T = Tang
    Ti = np.linalg.inv(T)
    e = 1.2 * 2 * R
    prox = [(A - u * e, -face), (A - u * (e + 10), -face)]               # two pins per fragment
    dist = [(appliquer(Ti, A + u * e), Ti[:3, :3] @ -face), (appliquer(Ti, A + u * (e + 10)), Ti[:3, :3] @ -face)]
    r = lambda x: [round(float(y), 6) for y in x]
    br = [{"fragment": "proximal", "point_axe": r(p), "direction": r(d), "diametre_mm": 1.6} for p, d in prox] + \
         [{"fragment": "distal", "point_axe": r(p), "direction": r(d), "diametre_mm": 1.6} for p, d in dist]
    apres = [{"fragment": x["fragment"], "point_axe": r(appliquer(T, np.array(x["point_axe"])) if x["fragment"] == "distal" else x["point_axe"]),
              "direction": r(T[:3, :3] @ np.array(x["direction"]) if x["fragment"] == "distal" else x["direction"])} for x in br]
    return {
        "schema_version": "v2.2", "os": "tibia", "cote": "droit", "unites": "mm",
        "repere": "X lateral, Y proximal, Z caudal",
        "deformite": {"theta_deg": theta, "cora": r(A)},
        "strategie": {"type_coin": kind, "regle_paley": 1},
        "charniere": {"point": r(H), "direction": r(k), "marge_mm": 2},
        "plans_coupe": [{"point": r(p), "normale": r(n)} for p, n in plans],
        "correction": {"axe": r(k), "angle_deg": theta, "point": r(H), "derotation_deg": derotation,
                       "T_4x4": [r(l) for l in T]},
        "broches_reduction": br, "broches": [br[0], br[2]],
        "guide_reduction": {"broches_apres_correction": apres},
        "guide": {"face_appui": r(face), "axe_os": r(u), "axe_distal": r(v), "centre_section": r(A)},
    }


def volume_dans(guide, outil):
    return float((guide ^ outil).volume())


def verifier_fentes_et_trous(pr, guide_stl, os_man):
    """Slots: a box 0.76 mm thick centred on each plane (above the bone, in the middle of the slot) contains
    no material; the same box shifted by 1.4 mm into the wall contains some. Holes: a cylinder of radius
    0.87 mm on the axis of each pin (inside the sleeve) is empty; a ring from 1.2 to 2.5 mm around it is solid."""
    g = E7.vers_manifold(*E7.lire_maillage(guide_stl))
    ws = P.GUIDE_LAME_MM + P.GUIDE_JEU_FENTE_MM
    face = np.array(pr["guide"]["face_appui"])
    poly = E7.polydata(*E7.depuis_manifold(os_man))
    K = np.array(pr["guide"]["centre_section"])
    for i, pl in enumerate(pr["plans_coupe"]):
        p, n = np.array(pl["point"]), E7.unitaire(pl["normale"])
        hh = E7.perp(face, n)
        ll = np.cross(n, hh)
        sec = E7.section_os(poly, p, n, hh, ll, K)
        larg = sec["lmax"] - sec["lmin"]
        h0, h1 = sec["hmax"] + 1.0, sec["hmax"] + P.GUIDE_EPAISSEUR_MM + P.GUIDE_GUIDAGE_MM - 1.0
        centre = p + 0.5 * (h0 + h1) * hh + 0.5 * (sec["lmin"] + sec["lmax"]) * ll
        demi = (ws / 2 - 0.02, 0.5 * (h1 - h0), 0.35 * larg)
        vide = volume_dans(g, E7.boite_m(centre, (n, hh, ll), demi))
        paroi = volume_dans(g, E7.boite_m(centre + n * (ws / 2 + 1.0), (n, hh, ll), (0.4, demi[1], demi[2])))
        verifier(vide < 1e-3 and paroi > 0.5 * 0.8 * 2 * demi[1] * 2 * demi[2],
                 f"slot {i + 1}: empty in the prescribed plane ({vide:.4f} mm³ of material), solid wall next to it ({paroi:.1f} mm³)")
    rh = (P.GUIDE_BROCHE_MM + P.GUIDE_JEU_BROCHE_MM) / 2
    pires = []
    for b in pr["broches_reduction"]:
        a, o = np.array(b["point_axe"]), -E7.unitaire(b["direction"])
        # height of the top of the bone along the pin (sleeve above)
        t_os = max(float((q - a) @ o) for q in E7.echantillons(*E7.depuis_manifold(os_man), 1.0)
                   if np.linalg.norm((q - a) - ((q - a) @ o) * o) < 1.0)
        t0, t1 = t_os + P.GUIDE_EPAISSEUR_MM, t_os + P.GUIDE_EPAISSEUR_MM + P.GUIDE_GUIDAGE_MM - 1.0
        trou = volume_dans(g, E7.cylindre_m(a, o, t0, t1, rh - 0.03, 64))
        mur = volume_dans(g, E7.cylindre_m(a, o, t0, t1, rh + 1.6, 64) - E7.cylindre_m(a, o, t0 - 1, t1 + 1, rh + 0.3, 64))
        pires.append((trou, mur))
    verifier(all(t < 1e-3 for t, _ in pires) and all(m > 10 for _, m in pires),
             f"pin holes empty and coaxial (material in the holes ≤ {max(t for t, _ in pires):.4f} mm³), solid sleeves "
             f"(≥ {min(m for _, m in pires):.0f} mm³)")


def verifier_profondeur_et_chanfreins(pr, info, guide_stl, os_man):
    """Top of the towers and entry of the slots, on the STL alone. Top of each tower: vertical ray casting (along
    hh) on the flat band on either side of the slot, in the middle of its length. It must be at the guidance height
    g above the shell (bone + j + e + g), and the blade depth announced (guide.json) must be the distance from this
    top to the hinge, or to the opposite cortex for a complete cut. Entry: at the top, the slot is open over
    ws + 2c."""
    g = E7.vers_manifold(*E7.lire_maillage(guide_stl))
    ws, ch = P.GUIDE_LAME_MM + P.GUIDE_JEU_FENTE_MM, P.GUIDE_CHANFREIN_MM
    face, K = np.array(pr["guide"]["face_appui"]), np.array(pr["guide"]["centre_section"])
    H, kdir = np.array(pr["charniere"]["point"]), E7.unitaire(pr["charniere"]["direction"])
    poly = E7.polydata(*E7.depuis_manifold(os_man))
    ecarts_g, ecarts_d, ouvert, plein = [], [], [], []
    for i, pl in enumerate(pr["plans_coupe"]):
        p, n = np.array(pl["point"]), E7.unitaire(pl["normale"])
        ll = E7.unitaire(kdir - (kdir @ n) * n)                  # slot parallel to the hinge
        hh = np.cross(ll, n)
        hh = hh if hh @ face > 0 else -hh
        ll = np.cross(n, hh)
        sec = E7.section_os(poly, p, n, hh, ll, K)
        f_ = info["guide_coupe"]["fentes"][i]
        h_stop = sec["hmin"] if f_["profondeur"] == "complete" else float((H - p) @ hh)
        h_top = sec["hmax"] + P.GUIDE_JEU_MM + P.GUIDE_EPAISSEUR_MM + P.GUIDE_GUIDAGE_MM
        lc = 0.5 * (sec["lmin"] + sec["lmax"])
        for cote in (-1, 1):
            q = p + cote * (ws / 2 + ch + 0.45) * n + lc * ll
            hits = g.ray_cast(tuple(q + 80 * hh), tuple(q - 10 * hh))
            if hits:
                haut = float((np.array(hits[0].position) - p) @ hh)
                ecarts_g.append(abs(haut - h_top))
                ecarts_d.append(abs(haut - h_stop - f_["profondeur_lame_mm"]))
        L = 0.5 * (sec["lmax"] - sec["lmin"])
        ouvert.append(float((g ^ E7.boite_m(p + (h_top - 0.06) * hh + lc * ll, (n, hh, ll), (ws / 2 + ch - 0.15, 0.05, L))).volume()))
        plein.append(float((g ^ E7.boite_m(p + (h_top - 0.3) * hh + lc * ll + (ws / 2 + ch + 0.5) * n, (n, hh, ll), (0.2, 0.2, L))).volume()))
    verifier(len(ecarts_g) == 2 * len(pr["plans_coupe"]) and max(ecarts_g) < 0.1,
             f"top of the towers at g = {P.GUIDE_GUIDAGE_MM:g} mm above the shell (ray casting on the STL: difference ≤ "
             f"{max(ecarts_g or [99]):.3f} mm)")
    verifier(ecarts_d and max(ecarts_d) < 0.15,
             "announced blade depth = distance measured from the top of the tower to the stop of the blade ("
             + ", ".join(f"{f_['profondeur_lame_mm']:g} mm down to the {f_['arret_lame']}" for f_ in info["guide_coupe"]["fentes"])
             + f"; difference ≤ {max(ecarts_d or [99]):.3f} mm)")
    verifier(max(ouvert) < 1e-3 and min(plein) > 0.05,
             f"chamfered slot entry: open over {ws + 2 * ch:.1f} mm at the top ({max(ouvert):.4f} mm³ of material), "
             "solid wall right next to it")


def verifier_reduction(info, dossier, decale=0.3):
    """Reduction guide, on the files alone: STL read back and pins after the correction (guide.json). Each pin
    (radius of the pins, from 5 mm inside the bone to 40 mm above) touches no material; shifted by 0.3 mm
    perpendicular to its axis (2 directions), it hits its sleeve."""
    R = info["guide_reduction"]
    verifier(R is not None and R["etanche_stl"] and R["parallelisme_manchons_deg"] < 0.01
             and R["jeu_minimal_mesure_mm"] >= P.GUIDE_JEU_MM - 0.05,
             "reduction guide built: watertight STL, parallel sleeves "
             + (f"({R['parallelisme_manchons_deg']}°), clearance {R['jeu_minimal_mesure_mm']} mm with the corrected bone" if R else "(missing)"))
    if R is None:
        return
    red = E7.vers_manifold(*E7.lire_maillage(dossier / "guide_reduction.stl"))
    rp = P.GUIDE_BROCHE_MM / 2
    passe, bloque = [], []
    for b in R["broches_apres_correction"]:
        a, o = np.array(b["point_axe"]), -E7.unitaire(b["direction"])
        passe.append(float((red ^ E7.cylindre_m(a, o, -5.0, 40.0, rp - 0.01, 64)).volume()))
        e1 = E7.perp([1.0, 0, 0] if abs(o[0]) < 0.9 else [0, 1.0, 0], o)
        for e in (e1, np.cross(o, e1)):
            bloque.append(float((red ^ E7.cylindre_m(a + decale * e, o, -5.0, 40.0, rp - 0.01, 64)).volume()))
    verifier(max(passe) < 1e-3 and min(bloque) > 1e-3,
             f"pins after the correction: each one passes in its sleeve ({max(passe):.4f} mm³ of material), blocked by an "
             f"offset of {decale} mm (≥ {min(bloque):.3f} mm³)")


def test_synthetique():
    print("1. Synthetic bent bone (15° of varus), prescriptions written by hand")
    os_man, u, v = os_coude()
    vv, ff = E7.depuis_manifold(os_man)
    for kind, derot in (("fermeture", 0.0), ("ouverture", 12.0)):
        pr = prescription(u, v, 15.0, kind, derotation=derot)
        dossier = Path(tempfile.mkdtemp(prefix=f"guide_{kind}_"))
        t0 = time.time()
        info = E7.generer(pr, (vv, ff), dossier, journal=lambda *_: None, image=False)
        C = info["guide_coupe"]
        print(f" {P.TYPES_COIN[kind]}{f' + derotation {derot:g}°' if derot else ''} ({time.time() - t0:.1f} s)")
        verifier(not info["alertes"], f"no warning{': ' + '; '.join(info['alertes']) if info['alertes'] else ''}")
        verifier(C["etanche_stl"], "watertight STL of the cutting guide")
        verifier(C["jeu_minimal_mesure_mm"] >= P.GUIDE_JEU_MM - 0.05 and (C["volume_interpenetration_mm3"] or 0) < 0.01,
                 f"minimum clearance {C['jeu_minimal_mesure_mm']} mm (required {P.GUIDE_JEU_MM}), interpenetration "
                 f"{C['volume_interpenetration_mm3']} mm³")
        verifier(C["moities_apres_coupe_des_ponts"] == 2 and all(x["libre"] for x in C["retrait"].values()),
                 f"2 halves after cutting the bridges, free removal ({', '.join(f'{k} {x['points_bloques']}/{x['points_testes']} blocked, '
                                                                                   f'{x['heurte_autre_moitie_mm3']} mm³' for k, x in C['retrait'].items())}), "
                 f"order: {' then '.join(C['ordre_retrait'])}")
        attendu = "distal" if kind == "fermeture" else "proximal"
        verifier(C["ordre_retrait"][0] == attendu, f"the {attendu} half comes out first (it moves away from the other one)")
        verifier(abs(C["angle_broches_deg"] - E7.angle_deg(-np.array(pr["guide"]["face_appui"]),
                                                                   pr["broches_reduction"][2]["direction"])) < 0.01
                 and C["parallelisme_paire_proximale_deg"] < 1e-3 and C["parallelisme_paire_distale_deg"] < 1e-3,
                 f"4 pins: parallel pairs, angle between the pairs = the one of the prescription ({C['angle_broches_deg']}°)")
        verifier_fentes_et_trous(pr, dossier / "guide_coupe.stl", os_man)
        verifier_profondeur_et_chanfreins(pr, info, dossier / "guide_coupe.stl", os_man)
        verifier_reduction(info, dossier)
        shutil.rmtree(dossier, ignore_errors=True)


def test_voisin_cartilage():
    print(" closing wedge + neighbouring bone + cartilage")
    os_man, u, v = os_coude()
    os_man = os_man.refine_to_length(1.0)              # vertices every ≈ 1 mm (like a real bone): cartilage map
    vv, ff = E7.depuis_manifold(os_man)
    pr = prescription(u, v, 15.0, "fermeture")
    # neighbouring bone: cylinder parallel to the proximal segment, caudolateral side (60° from the lateral bearing face), 1.5
    # mm from the surface of the bone: the shell (± 75° around the face) would cover it
    a = np.array([13.5 * np.cos(np.radians(60)), 2.0, 13.5 * np.sin(np.radians(60))])
    vois_v, vois_f = E7.depuis_manifold(E7.cylindre_m(a, u, 0.0, 62.0, 4.0, 64))
    # cartilage: band of the distal segment between 36 and 48 mm from the apex (under the end of the distal shell)
    s_v = vv @ v
    art = ((s_v > 36) & (s_v < 48)).astype(np.uint8) * 255
    dossier = Path(tempfile.mkdtemp(prefix="guide_voisin_"))
    t0 = time.time()
    info = E7.generer(pr, (vv, ff), dossier, journal=lambda *_: None, image=False,
                      voisins=[("fibula", vois_v, vois_f)], articulaire=art)
    vc = info["voisins_et_cartilage"]
    print(f"  ({time.time() - t0:.1f} s)")
    verifier(not info["alertes"], f"no warning{': ' + '; '.join(info['alertes']) if info['alertes'] else ''}")
    r = vc["voisins"]["fibula"]
    verifier(r["distance_guide_mm"] >= P.GUIDE_JEU_VOISIN_MM - 0.1 and (r["interpenetration_mm3"] or 0) < 0.01
             and "fibula" in vc["voisins_evites_guide_coupe"],
             f"cutting guide at {r['distance_guide_mm']} mm from the neighbouring bone (required {P.GUIDE_JEU_VOISIN_MM}), "
             f"interpenetration {r['interpenetration_mm3']} mm³")
    verifier(vc["cartilage"]["distance_guide_mm"] >= 1.0 and vc["noeuds_coque_retires_cartilage"] > 0,
             f"shell outside the cartilage ({vc['cartilage']['distance_guide_mm']} mm; "
             f"{vc['noeuds_coque_retires_cartilage']} shell nodes removed)")
    C = info["guide_coupe"]
    verifier(C["etanche_stl"] and all(x["libre"] for x in C["retrait"].values())
             and min(a_["surface_mm2"] for a_ in C["appui_moities"].values()) >= 100,
             "watertight STL, free removal, bearing of each half ≥ 100 mm² ("
             + ", ".join(f"{k} {a_['surface_mm2']:.0f} mm²" for k, a_ in C["appui_moities"].items()) + ")")
    verifier_reduction(info, dossier)
    shutil.rmtree(dossier, ignore_errors=True)


EXPORT_JS = r"""
import fs from 'fs'; import path from 'path';
const [ROOT, OUT] = process.argv.slice(2);
const C = await import(path.join(ROOT, 'code_source/cora/app/cora_simple.js'));
const RES = path.join(ROOT, 'exemples');
const lire = (f) => { const b = fs.readFileSync(f), ab = b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); const [nv, nf] = new Uint32Array(ab, 0, 2); return { pos: new Float32Array(ab, 8, nv * 3).slice(), idx: new Uint32Array(ab, 8 + nv * 12, nf * 3).slice() }; };
const faits = [];
// tibia valgus: closing (medial side, recommended); forced opening: lateral side, fibula in the path of the blade
// femur, opening wedge with a 40 mm plate area: plate placed with the reduction guide in position
for (const [bone, cas, kind, tau, Lp = 0] of [['femur', 'femur-varus-procurvatum', 'fermeture', 15], ['tibia', 'tibia-valgus-none', 'fermeture', 0], ['tibia', 'tibia-valgus-none', 'ouverture', 0], ['femur', 'femur-varus-procurvatum', 'ouverture', 0, 40]]) {
  const serie = fs.readdirSync(RES).find((s) => { try { return JSON.parse(fs.readFileSync(path.join(RES, s, `cora_${bone}.json`))).complet; } catch (e) { return false; } });
  if (!serie) continue;
  const json = JSON.parse(fs.readFileSync(path.join(RES, serie, `cora_${bone}.json`)));
  const meshes = Object.fromEntries(Object.entries(json.maillages).map(([n, f]) => [n, lire(path.join(RES, serie, f))]));
  const pg = Lp ? { plaque_longueur_mm: Lp } : {};
  const P = C.planifier(C.modeleReel(json, meshes), C.casDe(cas), { reference: 'sain', torsion: tau, parametresGuide: pg });
  const d = path.join(OUT, `${bone}_${kind}${Lp ? '_plaque' : ''}`); fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(path.join(d, 'prescription.json'), JSON.stringify(C.prescription(P, kind, { parametresGuide: pg })));
  const pos = Float32Array.from(P.pos[bone]), idx = Uint32Array.from(meshes[bone].idx);
  fs.writeFileSync(path.join(d, 'os.bin'), Buffer.concat([Buffer.from(new Uint32Array([pos.length / 3, idx.length / 3]).buffer), Buffer.from(pos.buffer), Buffer.from(idx.buffer)]));
  faits.push(`${bone}_${kind} (${serie})`);
}
console.log(faits.join(', '));
"""


def test_reel():
    print("\n2. Segmented real bones (prescriptions exported by the JavaScript planning core)")
    node = shutil.which("node")
    if not node or not list(P.EXEMPLES.glob("*/cora_*.json")):
        print("  (skipped: node or results of step 6 missing)")
        return
    tmp = Path(tempfile.mkdtemp(prefix="guides_reels_"))
    script = tmp / "export.mjs"
    script.write_text(EXPORT_JS, encoding="utf-8")
    r = subprocess.run([node, str(script), str(P.RACINE), str(tmp)], capture_output=True, text=True, encoding="utf-8")
    if r.returncode:
        verifier(False, f"export of the prescriptions: {r.stderr.strip()[-300:]}")
        return
    print(f"  exported cases: {r.stdout.strip() or 'none'}")
    plans_a_verifier = True                                     # preview and 2D drawings: once is enough (≈ 4 s)
    for d in sorted(x for x in tmp.iterdir() if x.is_dir()):
        t0 = time.time()
        st = json.loads((d / "prescription.json").read_text(encoding="utf-8"))["strategie"]
        if st.get("abord_non_usuel") and st.get("voisin_sur_lame"):
            # wedge face behind the fibula: the guide would occupy the space between the two bones; justified refusal expected
            try:
                E7.generer(d / "prescription.json", d / "os.bin", d / "sortie", journal=lambda *_: None, image=False)
                verifier(False, f"{d.name}: guide built although {st['voisin_sur_lame']} is in the path of the blade")
            except E7.GuideImpossible as exc:
                verifier("fibula" in str(exc) and "advised" in str(exc),
                         f"{d.name}: guide refused ({st['voisin_sur_lame']} in the path of the blade): “{str(exc)[:110]}…”")
            continue
        info = E7.generer(d / "prescription.json", d / "os.bin", d / "sortie", journal=lambda *_: None, image=plans_a_verifier)
        C, R = info["guide_coupe"], info["guide_reduction"]
        verifier(not info["alertes"] and C["etanche_stl"] and C["moities_apres_coupe_des_ponts"] == 2 and R is not None,
                 f"{d.name} ({time.time() - t0:.0f} s): clearance {C['jeu_minimal_mesure_mm']} mm, bearing {C['surface_appui_mm2']:.0f} mm², "
                 f"{C['moities_apres_coupe_des_ponts']} halves, blade depth "
                 + " and ".join(f"{f_['profondeur_lame_mm']:g} mm" for f_ in C["fentes"])
                 + f", reduction guide {'built' if R else 'missing'}"
                 + (f", warnings: {'; '.join(info['alertes'])}" if info["alertes"] else ""))
        verifier_reduction(info, d / "sortie")
        if plans_a_verifier:                                   # step 7 only logs a drawing error: it must be checked here
            manque = [n for n in ("guide.png", "plan_guide.pdf", "plan_guide.png", "plan_generique.pdf", "plan_generique.png")
                      if not (d / "sortie" / n).is_file()]
            verifier(not manque, f"{d.name}: preview and 2D drawings written" + (f" (missing: {', '.join(manque)})" if manque else ""))
            plans_a_verifier = False
        nb = {fr_: sum(b["fragment"] == fr_ for b in C["broches"]) for fr_ in ("proximal", "distal")}
        verifier(nb == {"proximal": 2, "distal": 2}, f"{d.name}: 4 pins (2 per fragment)")
        if d.name.endswith("_plaque"):
            z = info.get("plaque") or {}
            verifier(z.get("libre") is True and z.get("volume_guide_reduction_dans_la_zone_mm3") == 0,
                     f"{d.name}: plate zone free (bar {z.get('barre_au_dessus_de_la_zone_mm')} mm above, pins at "
                     f"{z.get('distance_broches_zone_mm')} mm, reduction guide outside the zone)")
    shutil.rmtree(tmp, ignore_errors=True)


def test_vis_plaque():
    print("\n3. Plate screws against the pins (controle_vis_plaque)")
    # cut at 0, bone along y (proximal towards +y); screws at 5 and 15 mm on each side; pins Ø 1.6 and screws Ø 2.7
    pr = {"vis_plaque": {"par_fragment": 2, "distances_coupe_mm": [5.0, 15.0], "diametre_mm": 2.7, "marge_mm": 1.5,
                         "centre_trait": [0, 0, 0], "axe_proximal": [0, 1, 0]}}
    T = np.eye(4)
    br = lambda nom, fr, y: {"nom": nom, "fragment": fr, "entree_os": [5, y, 0], "sortie_os": [-5, y + 0.5, 0]}
    r = E7.controle_vis_plaque(pr, [br("P1", "proximal", 9.5), br("D1", "distal", -10.0)], T)
    # P1 from 9.5 to 10 mm: 4.5 mm to the screw at 5 mm, minus 0.8 + 1.35 = 2.35 mm of bone; D1 from 9.5 to 10 mm on the distal side
    verifier(r["libre"] and abs(r["degagement_min_mm"] - 2.35) < 1e-6,
             f"pins between the screws: free, {r['degagement_min_mm']} mm of bone (expected 2.35 mm)")
    r = E7.controle_vis_plaque(pr, [br("P1", "proximal", 14.8)], T)
    verifier(not r["libre"] and r["degagement_min_mm"] < 0,
             f"critical scenario (pin on a screw, plate over the reduction guide): detected ({r['degagement_min_mm']} mm)")
    # distal fragment brought back by T (here a translation of 3 mm towards proximal): the screw at 5 mm goes to 2.35 - 3 < 0
    T2 = np.eye(4); T2[1, 3] = 3.0
    r = E7.controle_vis_plaque(pr, [br("D1", "distal", -10.0)], T2)
    verifier(not r["libre"], f"distal pin checked in the corrected configuration ({r['degagement_min_mm']} mm)")
    verifier(E7.controle_vis_plaque({}, [], T) is None, "without screws in the prescription: no check")


if __name__ == "__main__":
    t = time.time()
    test_synthetique()
    test_voisin_cartilage()
    test_vis_plaque()
    if "--rapide" not in sys.argv:
        test_reel()
    print(f"\n{len(ECHECS)} failure(s) in {time.time() - t:.0f} s" if ECHECS else f"\nAll the checks passed ({time.time() - t:.0f} s).")
    sys.exit(1 if ECHECS else 0)
