"""
etape5_controle.py: checks and documents the result of a series.

Role    : (1) sensitivity to the threshold (BP, hypothesis H2): each main bone is segmented again at SEUIL_OS_HU ± 50 HU
              in the same zone, and the distance between the surfaces is measured in mm (mean, 95th percentile);
          (2) previews: 3D rendering of the exported bones and orthogonal slices with the bones in colour;
          (3) reports: rapport.json (everything), rapport.md (readable), reperes_auto.mrk.json (femoral head,
              Markups format of 3D Slicer, readable by Planificateur_CORA_3Dv2).
Inputs  : Volume (step 1), named Segmentation (steps 2-3), measurements of the meshes (step 4).
Outputs : in resultats/<series>/: rapport.json, rapport.md, apercu_3d.png, apercu_coupes.png, reperes_auto.mrk.json.
"""
import json
from datetime import datetime
from pathlib import Path

import numpy as np
import SimpleITK as sitk
from scipy import ndimage as ndi

import etape4_maillage as E4
import parametres as P
from etape2_segmentation import boite_englobante

OS_CONTROLES = ("femur", "tibia", "fibula", "talus", "calcaneus", "tarse", "patella")


# =============================================================================== sensitivity to the threshold (H2)
def champ(plein, esp):
    """Solid mask lightly blurred (as before the meshing): the surface is the isovalue 0.5."""
    return ndi.gaussian_filter(plein.astype(np.float32), sigma=P.SIGMA_MAILLAGE_MM / np.asarray(esp))


def sommets_surface(g):
    """Vertices (fractional indices k, j, i) of the isosurface 0.5 of a field (marching cubes of VTK)."""
    import vtk_leger as vtk
    from vtkmodules.util import numpy_support as vns
    im = vtk.vtkImageData()
    im.SetDimensions(g.shape[2], g.shape[1], g.shape[0])
    im.GetPointData().SetScalars(vns.numpy_to_vtk(np.ascontiguousarray(g).ravel(), deep=True))
    fe = vtk.vtkFlyingEdges3D()
    fe.SetInputData(im)
    fe.SetValue(0, 0.5)
    fe.Update()
    return vns.vtk_to_numpy(fe.GetOutput().GetPoints().GetData())[:, ::-1].astype(float)


def sensibilite_seuil(seg, etiquettes, delta=None):
    """Segments the bone again at threshold ± delta (same zone: the bone dilated by 3 mm, without the other bones), fills
    it in the same way, then measures the distance from each vertex of the new surface to the reference surface, with
    an accuracy better than the voxel: d ≈ (0.5 - g) / |grad g|, g = blurred reference mask (the one of the STL)."""
    delta = delta or P.VARIATION_SEUIL_HU
    esp = np.array(seg.espacement)
    m = np.isin(seg.etiquettes, etiquettes)
    b = boite_englobante(m)
    r = np.ceil((3.0 + P.RAYON_FERMETURE_MM) / esp).astype(int) + 4
    lo = np.maximum(np.array([s.start for s in b]) - r, 0)
    hi = np.minimum(np.array([s.stop for s in b]) + r, m.shape)
    boite = tuple(slice(a, z) for a, z in zip(lo, hi))
    ref, _ = E4.remplir(seg, masque=m, boite=(lo, hi))
    g_ref = champ(ref, esp)
    grad = np.sqrt(sum(x ** 2 for x in np.gradient(g_ref, *esp)))
    img = sitk.GetImageFromArray(ref.astype(np.uint8))
    img.SetSpacing(tuple(float(x) for x in esp[::-1]))
    loin = sitk.GetArrayFromImage(sitk.SignedMaurerDistanceMap(img, insideIsPositive=False, squaredDistance=False,
                                                               useImageSpacing=True))   # fallback far from the surface
    autres = (seg.etiquettes[boite] > 0) & ~m[boite]
    zone = ndi.binary_dilation(m[boite], iterations=int(np.ceil(3.0 / esp.min()))) & ~autres
    resultat = {}
    for signe, cle in ((-1, "moins"), (1, "plus")):
        seuil = P.SEUIL_OS_HU + signe * delta
        variante = (seg.image[boite] >= seuil) & zone
        lab, _ = ndi.label(variante, np.ones((3, 3, 3), bool))
        garde = np.unique(lab[variante & m[boite]])
        mv = np.zeros(m.shape, bool)
        mv[boite] = np.isin(lab, garde[garde > 0])
        plein, _ = E4.remplir(seg, masque=mv, boite=(lo, hi))
        p = sommets_surface(champ(plein, esp))
        g = ndi.map_coordinates(g_ref, p.T, order=1)
        n = ndi.map_coordinates(grad, p.T, order=1)
        d = (0.5 - g) / np.maximum(n, 1e-6)                    # > 0: the new surface is outside
        hors = (g < 0.02) | (g > 0.98)                          # far from the reference: distance to the nearest voxel
        q = np.clip(np.rint(p[hors]).astype(int), 0, np.array(ref.shape) - 1)
        d[hors] = loin[tuple(q.T)]                              # signed distance (< 0 inside), to the nearest voxel
        resultat[cle] = {"seuil_hu": seuil, "ecart_moyen_mm": round(float(d.mean()), 3),
                         "ecart_absolu_moyen_mm": round(float(np.abs(d).mean()), 3),
                         "ecart_p95_mm": round(float(np.percentile(np.abs(d), 95)), 3),
                         "ecart_max_mm": round(float(np.abs(d).max()), 2),
                         "variation_volume_pct": round(float((plein.sum() - ref.sum()) / ref.sum() * 100), 2)}
    return resultat


# =============================================================================== previews
def apercu_3d(dossier, bilan, chemin):
    """Rendering of the exported STL files (two views), without a window: numpy engine of rendu_apercu.py (neither VTK nor pyvista)."""
    import rendu_apercu as R
    noms = [n for n in bilan if not (n == "tarse" and any(k in bilan for k in ("talus", "calcaneus")))]
    if not noms:
        return
    objets = [(*R.lire_stl(Path(dossier) / bilan[n]["fichier"]), E4.couleur(n)) for n in noms]
    # LPS frame: front view from the front (−y), side view from the left (+x); the head (+z) at the top
    R.assembler(chemin, [("front view (x, z)", R.image(objets, R.vue([0, -1, 0], [0, 0, 1]), 780, 840)),
                         ("side view (y, z)", R.image(objets, R.vue([1, 0, 0], [0, 0, 1]), 780, 840))],
                largeur_px=1600, hauteur_px=900)


def apercu_coupes(seg, volume, chemin):
    """Three orthogonal slices (axial, coronal, sagittal) through the centre of the main bone (femur,
    otherwise tibia, otherwise the largest named bone); outline and name of each bone in colour."""
    import matplotlib
    matplotlib.use("Agg")
    import matplotlib.pyplot as plt
    lab = seg.etiquettes
    nommes = {e: n for e, n in seg.noms.items() if n and E4.base(n) != "objet"}
    if not nommes:
        return
    taille = np.bincount(lab.ravel())
    principal = next((e for b in ("femur", "tibia") for e, n in nommes.items() if E4.base(n) == b),
                     max(nommes, key=lambda e: taille[e]))
    c = np.median(np.argwhere(lab[::2, ::2, ::2] == principal) * 2, axis=0).astype(int)
    o = np.array(seg.origine_kji)
    esp = seg.espacement
    vues = [("axial", (c[0], slice(None), slice(None)), 1.0, False),
            ("coronal", (slice(None), c[1], slice(None)), esp[0] / esp[2], True),
            ("sagittal", (slice(None), slice(None), c[2]), esp[0] / esp[1], True)]
    fig, ax = plt.subplots(1, 3, figsize=(18, 8))
    for a, (titre, sl, aspect, retourner) in zip(ax, vues):
        sl_vol = tuple(x + o[n] if isinstance(x, (int, np.integer)) else slice(o[n], o[n] + lab.shape[n]) for n, x in enumerate(sl))
        img, l = volume.hu[sl_vol], lab[sl]
        if retourner:                                    # coronal or sagittal slice: the head (increasing k) at the top
            img, l = img[::-1], l[::-1]
        a.imshow(np.clip(img, -250, 1750), cmap="gray", aspect=aspect, interpolation="nearest")
        for e, n in nommes.items():
            mk = l == e
            if mk.sum() < 4:
                continue
            col = E4.couleur(n)
            a.contour(mk, [0.5], colors=[col], linewidths=1.2)
            a.imshow(np.dstack([np.broadcast_to(np.array(col), mk.shape + (3,)), mk * 0.25]), aspect=aspect)
            y, x = np.argwhere(mk).mean(0)
            a.text(x, y, E4.libelle(n), color=col, fontsize=9, ha="center", va="center", weight="bold")
        a.set_title(f"{titre} slice")
        a.axis("off")
    fig.suptitle("Segmented bones on the CT scan (bone window), slices through the centre of the main bone")
    fig.tight_layout()
    fig.savefig(chemin, dpi=80)
    plt.close(fig)


# =============================================================================== reports
def markups(reperes):
    """Landmarks in the Markups format of 3D Slicer (readable by Planificateur_CORA_3Dv2: geometrie.charger_reperes)."""
    points = [{"id": str(n + 1), "label": nom, "position": [round(x, 4) for x in r["centre_lps"]],
               "description": f"fitted sphere, radius {r['rayon_mm']} mm"} for n, (nom, r) in enumerate(sorted(reperes.items()))]
    return {"@schema": "https://raw.githubusercontent.com/slicer/slicer/master/Modules/Loadable/Markups/Resources/Schema/markups-schema-v1.0.3.json#",
            "markups": [{"type": "Fiducial", "coordinateSystem": "LPS", "coordinateUnits": "mm", "controlPoints": points}]}


def rapport_md(r):
    i = r["serie"]
    lignes = [f"# Bone segmentation: {i['nom']}", "",
              f"*Computed on {r['date']} (duration {r['duree_s']} s).*", "",
              "## DICOM series", "",
              "| Item | Value |", "|---|---|",
              f"| Study | {i.get('date', '')} · {i.get('description', '')} |",
              f"| Scanner | {i.get('fabricant', '')}, kernel {i.get('noyau', '')}, {i.get('kv', '')} kV |",
              f"| Volume | {' × '.join(map(str, i['dimensions_kji']))} voxels (slices × rows × columns) |",
              f"| Voxel | {i['espacement_kji_mm'][0]:.3f} × {i['espacement_kji_mm'][1]:.3f} × {i['espacement_kji_mm'][2]:.3f} mm |",
              f"| STL system | {r['parametres']['SYSTEME_COORDONNEES']} (mm, scanner coordinates) |", "",
              "## Exported bones", "",
              "| File | Bone | Volume (cm³) | Triangles | Watertight | Euler | Refinement (mean, mm) | Deviation ±50 HU (mean / P95, mm) |",
              "|---|---|---|---|---|---|---|---|"]
    for nom, m in r["os"].items():
        s = m.get("sensibilite_seuil")
        sens = (f"{s['moins']['ecart_absolu_moyen_mm']:.2f} / {s['moins']['ecart_p95_mm']:.2f}; "
                f"{s['plus']['ecart_absolu_moyen_mm']:.2f} / {s['plus']['ecart_p95_mm']:.2f}") if s else "n/a"
        aff = m.get("affinage_demi_hauteur")
        aff_txt = f"{aff['moyen_mm']:+.2f}" if aff else "n/a"
        lignes.append(f"| `{m['fichier']}` | {m['libelle']} | {m['volume_cm3'] or m['volume_voxels_cm3']} | {m['triangles']} | "
                      f"{'yes' if m['etanche'] and m['orientation_coherente'] else '**no**'} | {m['euler']} | "
                      f"{aff_txt} | {sens} |")
    lignes += ["", "Euler = 2 for a one-piece bone without hole (topology of a sphere); a group of n bones without hole "
                   "gives 2n. Refinement: mean displacement of the vertices towards the “half-height” edge (negative = "
                   "inwards; corrects the bias of a low threshold, see code_source/README.md). "
                   "Deviation ± 50 HU: mean distance and 95th percentile between the surface at the reference threshold "
                   f"({r['parametres']['SEUIL_OS_HU']} HU) and the surface at {r['parametres']['SEUIL_OS_HU'] - 50} HU then "
                   f"{r['parametres']['SEUIL_OS_HU'] + 50} HU (BP, hypothesis H2: target < {P.ECART_SURFACE_CIBLE_MM} mm).", "",
               "## Identification", "", "| Segment | Name | Volume (cm³) | Reason |", "|---|---|---|---|"]
    for s in r["segments"]:
        if s["nom"]:
            lignes.append(f"| {s['etiquette']} | {E4.libelle(s['nom'])} | {s['volume_cm3']} | {s['raison']} |")
    autres = [s for s in r["segments"] if not s["nom"]]
    if autres:
        lignes.append(f"| … | {len(autres)} unidentified segment(s) | {sum(s['volume_cm3'] for s in autres):.1f} | "
                      "vertebrae, small bones, debris: visible in segmentation.seg.nrrd |")
    if r["reperes"]:
        lignes += ["", "## Landmarks found", ""]
        for nom, x in r["reperes"].items():
            c = x["centre_lps"]
            lignes.append(f"* **{nom}**: centre ({c[0]:.1f}, {c[1]:.1f}, {c[2]:.1f}) mm LPS, radius {x['rayon_mm']} mm "
                          f"({x['points']} points of the joint space, coverage {x['couverture']:.0%}) → `reperes_auto.mrk.json`")
    if r["avertissements"]:
        lignes += ["", "## Warnings", ""] + [f"* {a}" for a in r["avertissements"]]
    lignes += ["", "## Files", "",
               "* `*.stl`: one watertight mesh per bone (scanner coordinates, mm); `tarse.stl` = all the tarsal bones;",
               "* `segmentation.seg.nrrd`: all the labels with their names, to open in 3D Slicer with the DICOM series;",
               "* `apercu_3d.png`, `apercu_coupes.png`: visual check;",
               "* `graines.json` (if present): points named by the user, applied again at each computation;",
               "* `rapport.json`: all the values of this report.", ""]
    return "\n".join(lignes)


def controler(seg, volume, bilan, dossier, debut, avec_sensibilite=True, avec_images=None, journal=print,
              seulement=None):
    """Sensitivity to the threshold, previews and reports of a series (with `seulement`: sensitivity of these bones only)."""
    dossier = Path(dossier)
    avec_images = P.IMAGES_CONTROLE if avec_images is None else avec_images
    if avec_sensibilite:
        for nom, m in bilan.items():
            if E4.base(nom) in OS_CONTROLES and (seulement is None or nom in seulement or "sensibilite_seuil" not in m):
                try:
                    m["sensibilite_seuil"] = s = sensibilite_seuil(seg, m["etiquettes"])
                    journal(f"  threshold ± {P.VARIATION_SEUIL_HU} HU, {nom}: mean deviation {s['moins']['ecart_absolu_moyen_mm']:.2f} / "
                            f"{s['plus']['ecart_absolu_moyen_mm']:.2f} mm, P95 {s['moins']['ecart_p95_mm']:.2f} / "
                            f"{s['plus']['ecart_p95_mm']:.2f} mm, volume {s['moins']['variation_volume_pct']:+.1f} / "
                            f"{s['plus']['variation_volume_pct']:+.1f} %")
                except Exception as exc:
                    journal(f"  ⚠ threshold sensitivity impossible for {nom}: {exc}")
    if avec_images:
        try:
            apercu_3d(dossier, bilan, dossier / "apercu_3d.png")
            apercu_coupes(seg, volume, dossier / "apercu_coupes.png")
        except Exception as exc:
            journal(f"  ⚠ previews not produced: {exc}")
    vox = seg.volume_voxel
    taille = np.bincount(seg.etiquettes.ravel())
    segments = [{"etiquette": int(e), "nom": n, "volume_cm3": round(float(taille[e]) * vox / 1000, 2),
                 "raison": seg.raisons.get(e, "")} for e, n in sorted(seg.noms.items()) if e < len(taille)]
    params = {k: getattr(P, k) for k in dir(P) if k.isupper() and isinstance(getattr(P, k), (int, float, str, tuple))}
    r = {"programme": P.PROGRAMME, "date": datetime.now().isoformat(" ", "seconds"), "duree_s": round(float(__import__("time").time() - debut), 1),
         "serie": volume.infos, "parametres": params, "durees_segmentation_s": seg.duree_s, "os": bilan,
         "segments": segments, "reperes": seg.reperes,
         "avertissements": list(volume.avertissements) + list(seg.avertissements)}
    (dossier / "rapport.json").write_text(json.dumps(r, ensure_ascii=False, indent=1, default=lambda o: o.tolist() if hasattr(o, "tolist") else str(o)), encoding="utf-8")
    (dossier / "rapport.md").write_text(rapport_md(r), encoding="utf-8")
    mrk = dossier / "reperes_auto.mrk.json"
    if seg.reperes:
        mrk.write_text(json.dumps(markups(seg.reperes), ensure_ascii=False, indent=1), encoding="utf-8")
    elif mrk.exists():
        mrk.unlink()
    return r
