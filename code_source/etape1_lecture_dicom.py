"""
etape1_lecture_dicom.py: reads a DICOM folder like the “DICOM” module of 3D Slicer.

Role    : (1) inventory: search a folder (subfolders included, any extension) and group the
              files by series (SeriesInstanceUID);
          (2) loading: sort the slices along the normal to their plane, check the geometry (identical
              orientation, regular spacing, thickness ≤ 1 mm), convert the values to Hounsfield units, and
              compute the matrix that goes from the voxel indices to the scanner coordinates (LPS, mm).
Inputs  : a folder containing DICOM files.
Outputs : objects Serie and Volume (in memory). Optional: volume.nrrd, readable by 3D Slicer.

DICOM reminders used here:
  * ImagePositionPatient (IPP): position (mm) of the centre of the first pixel of the slice;
  * ImageOrientationPatient (IOP): direction cosines of the rows (direction of increasing columns), then of the columns;
  * PixelSpacing = [distance between rows, distance between columns] (mm);
  * HU = stored value × RescaleSlope + RescaleIntercept.
The scanner frame is LPS: x towards the left of the patient, y towards the back, z towards the head.
"""
import os
import re
import sys
from collections import Counter
from dataclasses import dataclass, field
from pathlib import Path

import numpy as np
import pydicom
from pydicom.misc import is_dicom

import parametres as P

ETIQUETTES = ["SeriesInstanceUID", "SeriesNumber", "SeriesDescription", "StudyDescription", "StudyDate", "Modality",
              "PatientName", "PatientID", "PatientPosition", "BodyPartExamined", "Manufacturer", "ManufacturerModelName",
              "ConvolutionKernel", "KVP", "XRayTubeCurrent", "SliceThickness", "PixelSpacing", "Rows", "Columns",
              "ImagePositionPatient", "ImageOrientationPatient", "InstanceNumber", "NumberOfFrames", "ImageType"]
# Identity of the animal and of its owner (PatientName, PatientID): shown in the list of series of the
# application, but never written to a file (report, log): the clinical series carry the name of the owner.
PRIVES = ("patient", "id_patient")
EXTENSIONS_IGNOREES = {".png", ".jpg", ".jpeg", ".txt", ".json", ".stl", ".nrrd", ".py", ".md", ".pdf", ".csv",
                       ".zip", ".html", ".js", ".css", ".tex", ".log", ".app", ".bat", ".sh", ".ds_store"}


@dataclass
class Serie:
    uid: str
    nom: str                       # safe name, used for resultats/<name>/
    dossier: Path                  # folder that contains the files
    fichiers: list                 # [(path, IPP, IOP, instance number)]
    infos: dict = field(default_factory=dict)


@dataclass
class Volume:
    hu: np.ndarray                 # int16, axes (k, j, i) = (slice, row, column)
    affine: np.ndarray             # 4 × 4: [i, j, k, 1] -> [x, y, z, 1] in LPS (mm)
    infos: dict
    avertissements: list

    @property
    def espacement(self):
        """Size of the voxels (mm) in the order of the numpy axes (k, j, i)."""
        return tuple(float(np.linalg.norm(self.affine[:3, a])) for a in (2, 1, 0))

    def vers_lps(self, kji):
        """Indices (k, j, i), possibly fractional, -> LPS coordinates (mm)."""
        kji = np.atleast_2d(np.asarray(kji, float))
        return kji[:, ::-1] @ self.affine[:3, :3].T + self.affine[:3, 3]

    def vers_indices(self, lps):
        """LPS coordinates (mm) -> fractional indices (k, j, i)."""
        lps = np.atleast_2d(np.asarray(lps, float))
        return (np.linalg.solve(self.affine[:3, :3], (lps - self.affine[:3, 3]).T).T)[:, ::-1]


def texte(v):
    return "" if v is None else str(v).strip()


def nom_sur(texte_, defaut="serie"):
    """Safe folder name: lower case, digits, hyphen and underscore."""
    t = re.sub(r"[^a-z0-9_-]+", "_", texte_.lower()).strip("_")[:60]
    return t or defaut


# =============================================================================== inventory
def fichiers_candidats(dossier):
    for racine, sous, noms in os.walk(dossier):
        sous[:] = sorted(s for s in sous if s not in P.IGNORES and not s.startswith(".") and not s.endswith(".app"))
        for n in sorted(noms):
            if n.startswith(".") or Path(n).suffix.lower() in EXTENSIONS_IGNOREES:
                continue
            yield Path(racine) / n


def inventaire(dossier=P.DOSSIER_DICOM, progression=None):
    """All the image series (CT, MRI…) of the folder, like the DICOM database of 3D Slicer."""
    groupes = {}
    candidats = list(fichiers_candidats(dossier))
    for n, f in enumerate(candidats):
        if progression and n % 200 == 0:
            progression(n, len(candidats))
        try:
            if not is_dicom(f):
                continue
            ds = pydicom.dcmread(f, stop_before_pixels=True, specific_tags=ETIQUETTES)
        except Exception:
            continue                                     # unreadable or non-DICOM file: ignored
        if "ImagePositionPatient" not in ds or "ImageOrientationPatient" not in ds or "SeriesInstanceUID" not in ds:
            continue                                     # not a slice image (report, DICOMDIR…)
        g = groupes.setdefault(ds.SeriesInstanceUID, {"fichiers": [], "entete": ds})
        g["fichiers"].append((f, np.array(ds.ImagePositionPatient, float), np.array(ds.ImageOrientationPatient, float),
                              int(ds.get("InstanceNumber") or 0)))
    series = []
    for uid, g in groupes.items():
        ds = g["entete"]
        dossier_commun = Path(os.path.commonpath([str(f[0].parent) for f in g["fichiers"]]))
        epaisseur = ds.get("SliceThickness")
        series.append(Serie(uid=uid, nom="", dossier=dossier_commun, fichiers=g["fichiers"], infos={
            "description": texte(ds.get("SeriesDescription")), "etude": texte(ds.get("StudyDescription")),
            "date": texte(ds.get("StudyDate")), "modalite": texte(ds.get("Modality")),
            "patient": texte(ds.get("PatientName")), "id_patient": texte(ds.get("PatientID")),
            "position_patient": texte(ds.get("PatientPosition")), "numero_serie": texte(ds.get("SeriesNumber")),
            "fabricant": " ".join(x for x in (texte(ds.get("Manufacturer")), texte(ds.get("ManufacturerModelName"))) if x),
            "noyau": texte(ds.get("ConvolutionKernel")), "kv": texte(ds.get("KVP")), "ma": texte(ds.get("XRayTubeCurrent")),
            "epaisseur_mm": float(epaisseur) if epaisseur not in (None, "") else None,
            "pixel_mm": [float(x) for x in ds.get("PixelSpacing", [0, 0])],
            "taille_image": [int(ds.get("Rows") or 0), int(ds.get("Columns") or 0)],
            "nb_fichiers": len(g["fichiers"]), "dossier": str(dossier_commun),
        }))
    # readable names: the name of the folder, completed with the series number if the folder contains several. The folder
    # brought by the surgeon is often the folder of the series itself: its name is then kept too (the
    # DICOM description, for example “PELVIS”, is the same for all the series of an examination).
    par_dossier = Counter(s.dossier for s in series)
    for s in series:
        base = s.dossier.name or s.infos["description"] or "serie"
        s.nom = nom_sur(base if par_dossier[s.dossier] == 1 else f"{base}_s{s.infos['numero_serie'] or s.uid[-6:]}")
    noms = Counter(s.nom for s in series)
    for s in series:                                     # two series with the same name: unique suffix
        if noms[s.nom] > 1:
            s.nom = f"{s.nom}_{s.uid[-6:].replace('.', '')}"
    return sorted(series, key=lambda s: s.nom)


def decrire(serie):
    i = serie.infos
    return (f"{serie.nom}: {i['nb_fichiers']} {i['modalite']} slices, {i['description'] or 'no description'}, "
            f"{i['date'][6:8]}/{i['date'][4:6]}/{i['date'][:4]}, "
            f"pixel {i['pixel_mm'][0]:.3f} mm, thickness {i['epaisseur_mm']} mm")


# =============================================================================== loading
def lire_pixels(chemin):
    """Values in HU of a slice (float). pydicom first; SimpleITK (GDCM) if the image is compressed
    in a format that pydicom cannot decode without a plug-in."""
    ds = pydicom.dcmread(chemin)
    pente, origine = float(ds.get("RescaleSlope", 1) or 1), float(ds.get("RescaleIntercept", 0) or 0)
    try:
        brut = ds.pixel_array
    except Exception:
        import SimpleITK as sitk
        brut = sitk.GetArrayFromImage(sitk.ReadImage(str(chemin)))[0]
        return brut.astype(np.float32)                   # SimpleITK already applies slope and intercept
    return brut.astype(np.float32) * pente + origine


def charger(serie, journal=print):
    """Builds the Volume (HU, geometry) of a series, with the same checks as 3D Slicer."""
    avert = []
    f = serie.fichiers
    # 1) a single orientation (the “scout” localiser images have another orientation: discarded)
    iops = Counter(tuple(np.round(x[2], 3)) for x in f)
    iop_ref = np.array(iops.most_common(1)[0][0])
    garde = [x for x in f if np.abs(x[2] - iop_ref).max() <= P.TOLERANCE_ORIENTATION + 1e-3]
    if len(garde) < len(f):
        avert.append(f"{len(f) - len(garde)} file(s) with a different orientation left out (scout views?)")
    ligne, colonne = iop_ref[:3], iop_ref[3:]
    normale = np.cross(ligne, colonne)
    # 2) sorting along the normal (and not by image number, which is not reliable)
    garde.sort(key=lambda x: float(x[1] @ normale))
    d = np.array([float(x[1] @ normale) for x in garde])
    doublons = np.nonzero(np.diff(d) < 1e-3)[0]
    if len(doublons):
        avert.append(f"{len(doublons)} duplicate slice(s) (same position) left out")
        en_double = set(doublons + 1)                    # the second slice of each pair is discarded
        garde = [x for n, x in enumerate(garde) if n not in en_double]
        d = np.array([float(x[1] @ normale) for x in garde])
    if len(garde) < 2:
        raise ValueError("the series has fewer than two slices: no 3D volume possible")
    ecarts = np.diff(d)
    pas = float(np.median(ecarts))
    irregulier = np.abs(ecarts - pas).max() > P.TOLERANCE_ESPACEMENT * pas
    # 3) reading of the pixels
    journal(f"  reading {len(garde)} slices…")
    coupes = [lire_pixels(x[0]) for x in garde]
    formes = Counter(c.shape for c in coupes)
    if len(formes) > 1:
        raise ValueError(f"the slices do not all have the same size: {dict(formes)}")
    vol = np.stack(coupes)
    # 4) irregular spacing (missing slice): linear resampling on a regular grid
    if irregulier:
        avert.append(f"irregular slice spacing ({ecarts.min():.3f} to {ecarts.max():.3f} mm): volume "
                     f"resampled with a {pas:.3f} mm step (missing slices?)")
        cible = np.arange(d[0], d[-1] + 1e-6, pas)
        k = np.clip(np.searchsorted(d, cible) - 1, 0, len(d) - 2)
        w = ((cible - d[k]) / (d[k + 1] - d[k]))[:, None, None]
        vol = vol[k] * (1 - w) + vol[k + 1] * w
        n = len(cible)
        pas_vec = normale * pas if n < 2 else (garde[-1][1] - garde[0][1]) / (d[-1] - d[0]) * pas
    else:
        n = len(garde)
        pas_vec = (garde[-1][1] - garde[0][1]) / (n - 1)
    hu = np.clip(np.rint(vol), -32768, 32767).astype(np.int16)
    del vol, coupes
    # 5) tilt of the gantry: the step between slices is not parallel to the normal
    inclinaison = float(np.degrees(np.arccos(np.clip(abs(pas_vec @ normale) / np.linalg.norm(pas_vec), 0, 1))))
    if inclinaison > 0.5:
        avert.append(f"gantry tilted by {inclinaison:.1f}°: the transformation matrix takes it into account exactly")
    # 6) voxel -> LPS matrix
    ds = pydicom.dcmread(garde[0][0], stop_before_pixels=True)
    dl, dc = (float(x) for x in ds.PixelSpacing)       # distance between rows, distance between columns
    A = np.eye(4)
    A[:3, 0] = ligne * dc                              # i: along a row (increasing columns)
    A[:3, 1] = colonne * dl                            # j: along a column (increasing rows)
    A[:3, 2] = pas_vec                                 # k: from one slice to the next
    A[:3, 3] = garde[0][1]
    epaisseur = serie.infos.get("epaisseur_mm") or pas
    if max(epaisseur, abs(pas)) > P.EPAISSEUR_MAX_MM + 1e-6:
        avert.append(f"slices of {max(epaisseur, abs(pas)):.2f} mm: thicker than the {P.EPAISSEUR_MAX_MM} mm "
                     f"required (BP §3.1); the accuracy of the surfaces suffers")
    infos = {k: v for k, v in serie.infos.items() if k not in PRIVES}     # this dictionary goes into rapport.json
    infos.update({"nom": serie.nom, "dimensions_kji": list(hu.shape), "espacement_kji_mm": [abs(pas), dl, dc],
                  "etendue_mm": [round(abs(pas) * (hu.shape[0] - 1), 1), round(dl * hu.shape[1], 1), round(dc * hu.shape[2], 1)],
                  "hu_min": int(hu.min()), "hu_max": int(hu.max()), "inclinaison_statif_deg": round(inclinaison, 2),
                  "systeme": "LPS"})
    for a in avert:
        journal(f"  ⚠ {a}")
    return Volume(hu=hu, affine=A, infos=infos, avertissements=avert)


def trouver(series, nom):
    """Series by its exact name, or by a piece of its name if it is unique."""
    exact = [s for s in series if s.nom == nom]
    if exact:
        return exact[0]
    partiel = [s for s in series if nom.lower() in s.nom]
    if len(partiel) == 1:
        return partiel[0]
    raise ValueError(f"series “{nom}” not found or ambiguous; series: {[s.nom for s in series]}")


if __name__ == "__main__":
    dossier = Path(sys.argv[1]) if len(sys.argv) > 1 else P.DOSSIER_DICOM
    for s in inventaire(dossier):
        print(decrire(s))
