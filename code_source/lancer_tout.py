"""
lancer_tout.py: from the DICOM folder to the bones in STL, then to the landmarks for CORA 3D, in one command (PMD2).

Role    : for each DICOM series found: reading (step 1), segmentation by thresholding and region growing
          (step 2), identification of the bones and anatomical corrections (step 3), watertight meshes (step 4),
          check and report (step 5), anatomical landmarks of the complete femur, tibia and radius for the
          CORA planning (step 6).
Inputs  : a DICOM folder (default: CT-CORA3D/dicom/, see parametres.py); optional: resultats/<series>/graines.json
          (points named by the user, for example with the application).
Outputs : resultats/<series>/: <bone>.stl, segmentation.seg.nrrd, rapport.md, rapport.json, PNG previews,
          reperes_auto.mrk.json (femoral head), cora_<bone>.json (+ .bin, .png): landmarks for CORA.

Examples:
    python lancer_tout.py                         # all the series of the folder
    python lancer_tout.py --liste                 # inventory only
    python lancer_tout.py --serie hip_to_knee     # one series (a piece of its name is enough if it is unique)
    python lancer_tout.py --dossier "D:/CT dog 12" --sortie "D:/results" --seuil 250 --ras
"""
import argparse
import json
import sys
import time
from pathlib import Path

import etape1_lecture_dicom as E1
import etape2_segmentation as E2
import etape3_identification as E3
import etape4_maillage as E4
import etape5_controle as E5
import etape6_reperes as E6
import parametres as P


def lire_graines(dossier):
    """Named points {"points": [{"nom": "femur", "position": [x, y, z], "systeme": "LPS"}, …]}."""
    f = Path(dossier) / "graines.json"
    if not f.exists():
        return []
    return json.loads(f.read_text(encoding="utf-8")).get("points", [])


def traiter(serie, sortie=None, points=None, avec_sensibilite=True, avec_images=None, journal=print, etape=None,
            volume=None):
    """The whole chain for one series. `etape(n)` is called at the beginning of each step (progress in the application);
    `volume`: volume already loaded (the application has it in memory). Returns (report, volume, segmentation, results)."""
    debut = time.time()
    dossier = Path(sortie or P.RESULTATS) / serie.nom
    dossier.mkdir(parents=True, exist_ok=True)
    points = lire_graines(dossier) if points is None else points
    journal(f"── {serie.nom} ──")
    (etape or (lambda n: None))(1)
    journal("Step 1: DICOM reading")
    volume = volume or E1.charger(serie, journal)
    i = volume.infos
    journal(f"  {i['dimensions_kji'][0]} slices of {i['dimensions_kji'][1]} × {i['dimensions_kji'][2]} pixels, voxel "
            f"{i['espacement_kji_mm'][2]:.3f} × {i['espacement_kji_mm'][1]:.3f} × {i['espacement_kji_mm'][0]:.3f} mm")
    (etape or (lambda n: None))(2)
    journal(f"Step 2: thresholding ({P.SEUIL_OS_HU} HU) and region growing")
    seg = E2.segmenter(volume, journal)
    (etape or (lambda n: None))(3)
    journal("Step 3: bone identification" + (f" ({len(points)} point(s) named by the user)" if points else ""))
    E3.identifier(seg, points, journal)
    (etape or (lambda n: None))(4)
    journal(f"Step 4: watertight meshes (STL, {P.SYSTEME_COORDONNEES}, mm) → {dossier}")
    bilan = E4.exporter(seg, dossier, journal)
    (etape or (lambda n: None))(5)
    journal("Step 5: checks (threshold ± 50 HU), previews and report")
    rapport = E5.controler(seg, volume, bilan, dossier, debut, avec_sensibilite, avec_images, journal)
    (etape or (lambda n: None))(6)
    journal("Step 6: anatomical landmarks for CORA 3D (complete femur, tibia and radius)")
    for ancien in dossier.glob("cora_*"):                # landmarks of a previous computation: made again
        ancien.unlink()
    cora = E6.traiter_serie(dossier, journal, images=P.IMAGES_CONTROLE if avec_images is None else avec_images)
    E6.ajouter_au_rapport(dossier, cora)
    cas = E6.choisir_cible(dossier, cora)
    journal(f"  bone to plan: {cas['cible'] or 'none'} ({cas['raison']})")
    rapport["cora"] = {k: {"complet": r.get("complet"), "raison": r.get("raison")} for k, r in cora.items()}
    journal(f"  finished in {time.time() - debut:.0f} s, report: {dossier / 'rapport.md'}")
    return rapport, volume, seg, bilan


def main():
    a = argparse.ArgumentParser(description="DICOM CT → bone segmentation → watertight STL (PMD2, part 1)")
    a.add_argument("--dossier", type=Path, default=P.DOSSIER_DICOM, help="folder containing the DICOM files")
    a.add_argument("--sortie", type=Path, default=P.RESULTATS, help="results folder")
    a.add_argument("--serie", action="append", help="name (or part of the name) of a series; can be repeated")
    a.add_argument("--liste", action="store_true", help="show the series found and stop")
    a.add_argument("--seuil", type=float, help=f"bone threshold in HU (default {P.SEUIL_OS_HU})")
    a.add_argument("--ras", action="store_true", help="STL in RAS instead of LPS")
    a.add_argument("--sans-controle", action="store_true", help="without the threshold sensitivity (± 50 HU)")
    a.add_argument("--sans-images", action="store_true", help="without the PNG previews")
    x = a.parse_args()
    if x.seuil:
        P.SEUIL_OS_HU = int(x.seuil)
    if x.ras:
        P.SYSTEME_COORDONNEES = "RAS"
    print(f"DICOM inventory of {x.dossier} …")
    series = E1.inventaire(x.dossier)
    if not series:
        sys.exit("No DICOM series found.")
    for s in series:
        print("  " + E1.decrire(s))
    if x.liste:
        return
    choix = [E1.trouver(series, n) for n in x.serie] if x.serie else series
    debut = time.time()
    for s in choix:
        traiter(s, x.sortie, avec_sensibilite=not x.sans_controle, avec_images=not x.sans_images)
    print(f"\n{len(choix)} series processed in {time.time() - debut:.0f} s. Results: {x.sortie}")


if __name__ == "__main__":
    main()
