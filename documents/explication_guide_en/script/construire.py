"""
construire.py: assembles the standalone English page guide_explanation.html.

Inputs: modele.html and reglages.js (the page, with markers {{name}} for the figures), scene.json and scene.bin.gz
        (shared with the French version, produced by ../../explication_guide/script/etapes_guide.py), three.js of the
        application (application/interface/vendor/three_bundle.js).
Output: documents/explication_guide_en/guide_explanation.html, a single file that works offline (three.js and the
        meshes are inside it).
Usage:  python3 construire.py   (any Python 3, no library)
"""
import base64
import json
import re
from pathlib import Path

ICI = Path(__file__).resolve().parent
RACINE = ICI.parents[2]
SCENE = ICI.parents[1] / "explication_guide" / "script"      # 3D data shared with the French page
SORTIE = ICI.parent / "guide_explanation.html"

# names of the phases of scene.json (written in French by etapes_guide.py)
PHASES = {
    "Champ de distance à l'os": "Distance field to the bone", "Contre-dépouille": "Undercut",
    "Primitives (tours, manchons)": "Primitives (towers, sleeves)", "Parties trop fines": "Parts that are too thin",
    "Isosurface": "Isosurface", "Booléens exacts": "Exact booleans",
    "Autres calculs du guide de coupe": "Other computations of the cutting guide",
    "Jeu garanti et export STL": "Guaranteed clearance and STL export", "Contrôles": "Checks",
    "Os corrigé et guide de réduction": "Corrected bone and reduction guide",
    "Lecture, écriture des fichiers": "Reading and writing the files",
}


def fr(x, n=1):
    """Number in the English style: decimal point, comma between the thousands."""
    return f"{x:,.{n}f}"


def main():
    m = json.loads((SCENE / "scene.json").read_text(encoding="utf-8"))
    p, c, r, dim = m["parametres"], m["controles"], m["reduction"], m["dimensions"]
    t = m["temps_s"]
    t["phases"] = [[PHASES[n], x] for n, x in t["phases"]]
    phases = t["phases"]
    total = t["etape7"]
    gc = dim["guide_coupe"]
    ret = {("distal" if k.startswith("distal") else "proximal"): v for k, v in c["retrait"].items()}
    val = {
        "theta": fr(m["deformite"]["theta_deg"]), "frontal": fr(abs(m["deformite"]["frontal_deg"]), 0),
        "sagittal": fr(abs(m["deformite"]["sagittal_deg"]), 0),
        "os_tri": fr(m["triangles_reels"]["os"], 0),
        "grille": " × ".join(str(x) for x in m["grille"]["n"]), "noeuds": fr(m["grille"]["noeuds"] / 1e6),
        "exact": fr(m["grille"]["noeuds_distance_exacte"] / 1e6, 2), "pas": fr(m["grille"]["pas_mm"]),
        "J": fr(p["jeu_mm"]), "E": fr(p["epaisseur_coque_mm"], 0), "secteur": fr(p["secteur_deg"], 0),
        "marge": fr(p["marge_mm"], 0), "guidage": fr(p["guidage_mm"], 0), "paroi": fr(p["paroi_mm"], 0),
        "conge": fr(p["conge_mm"]), "depouille": fr(p["depouille_deg"], 0), "epmin": "1.2",
        "lame": fr(p["lame_mm"]), "jfente": fr(p["jeu_fente_mm"]), "fente": fr(c["fentes"][0]["largeur_mm"]),
        "broche": fr(p["broche_mm"], 0), "trou": fr(dim["trou_broche_mm"]),
        "manchon_ext": fr(dim["manchon_diametre_exterieur_mm"]), "entraxe": fr(dim["ecart_broches_mm"]["proximal"]),
        "angle_broches": fr(c["angle_broches_deg"], 2),
        "jeu_min": fr(c["jeu_minimal_mesure_mm"], 3), "interp": fr(c["volume_interpenetration_mm3"], 0),
        "pts_testes": fr(ret["distal"]["points_testes"], 0),
        "pts_bloques": fr(ret["distal"]["points_bloques"] + ret["proximal"]["points_bloques"], 0),
        "vol": fr(m["pieces"]["guide_coupe"]["volume_cm3"]), "masse": fr(m["pieces"]["guide_coupe"]["masse_g"]),
        "dims": f'{fr(gc["longueur_axe_os_mm"], 0)} × {fr(gc["largeur_mm"], 0)} × {fr(gc["hauteur_mm"], 0)}',
        "pont": " × ".join(fr(x, 0) for x in p["pont_mm"]),
        "prof_lame": fr(c["fentes"][0]["profondeur_lame_mm"]),
        "para": fr(r["parallelisme_manchons_deg"], 3), "barre": fr(r["distance_barre_os_mm"]),
        "ecart_red": fr(p["reduction_ecart_mm"], 0), "hors_os": fr(r["longueur_broche_hors_os_min_mm"]),
        "tri_guide": fr(m["triangles_reels"]["guide_coupe"], 0), "tri_red": fr(m["triangles_reels"]["guide_reduction"], 0),
        "red_vol": fr(m["pieces"]["guide_reduction"]["volume_cm3"]),
        "total": fr(total), "t_plan": fr(t["planification_js"], 2),
        "part_distance": fr(100 * phases[0][1] / total, 0), "date": m["date"],
        "lame_comp": fr(p["lame_mm"]), "retire": fr(m["volumes_cm3"]["retire"] * 1000, 0),
    }
    for k, v in m["versions"].items():
        val["v_" + k] = v

    page = (ICI / "modele.html").read_text(encoding="utf-8")
    manque = sorted(set(re.findall(r"\{\{(\w+)\}\}", page)) - set(val))
    if manque:
        raise SystemExit(f"markers without a value: {manque}")
    page = re.sub(r"\{\{(\w+)\}\}", lambda x: val[x.group(1)], page)

    three = (RACINE / "application" / "interface" / "vendor" / "three_bundle.js").read_text(encoding="utf-8")
    licence = (RACINE / "application" / "interface" / "vendor" / "LICENSE-three.txt").read_text(encoding="utf-8")
    donnees = base64.b64encode((SCENE / "scene.bin.gz").read_bytes()).decode("ascii")
    meta = json.dumps({k: m[k] for k in ("maillages", "coupe", "broches", "broches_apres", "plans", "charniere",
                                         "correction", "face_appui", "retrait", "parametres", "controles", "temps_s",
                                         "jeu_mm", "epaisseur_mm", "long", "dimensions")}, ensure_ascii=False, separators=(",", ":"))
    page = page.replace("/*__THREE__*/", "/*\n" + licence.replace("*/", "* /") + "*/\n" + three)
    page = page.replace("/*__REGLAGES__*/", (ICI / "reglages.js").read_text(encoding="utf-8"))
    page = page.replace("__META__", meta.replace("</", "<\\/"))
    page = page.replace("__SCENE__", donnees)
    SORTIE.write_text(page, encoding="utf-8")
    print(f"{SORTIE.name}: {SORTIE.stat().st_size / 1e6:.2f} MB")


if __name__ == "__main__":
    main()
