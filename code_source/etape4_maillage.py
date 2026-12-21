"""
etape4_maillage.py: turns each segmented bone into a watertight 3D mesh (STL), like 3D Slicer.

Role    : for each named bone (or group of bones: “tarse” = talus + calcaneus + other tarsal bones):
          (1) filling: morphological closing (pores of the cortex) then filling of the cavities (medullary
              canal, cancellous bone); a bone cut by the border of the scan field first receives a “lid”
              (its filled section) so that its canal is closed;
          (2) surface: light blur of the mask then “marching cubes” (vtkFlyingEdges3D, isovalue 0.5);
          (3) “windowed sinc” smoothing (does not shrink the mesh), decimation if there are too many triangles;
          (4) change to the scanner coordinates (LPS, mm) with the matrix of step 1, normals pointing outwards;
          (5) check: watertightness (each edge shared by exactly 2 triangles), consistent orientation,
              Euler number (2 per piece without a hole), volume; writing of the binary STL.
          Also writes segmentation.seg.nrrd: all the labels, with names and colours, readable by 3D Slicer.
Inputs  : named Segmentation (steps 2 and 3).
Outputs : resultats/<series>/<bone>.stl, segmentation.seg.nrrd; dictionary of the measurements of each mesh.
"""
import gzip
from pathlib import Path

import numpy as np
import SimpleITK as sitk
import trimesh
import vtk_leger as vtk                  # only the classes used (see vtk_leger.py)
from scipy import ndimage as ndi
from vtkmodules.util import numpy_support as vns

import parametres as P
from etape2_segmentation import boite_englobante


# =============================================================================== names and groups
def base(nom):
    """“femur_gauche” -> “femur”."""
    return nom.split("_")[0] if nom else ""


def cote(nom):
    return nom.split("_", 1)[1] if nom and "_" in nom else ""


def libelle(nom):
    """Readable name: “left femur”, “bone 12”."""
    if not nom:
        return "unidentified bone"
    return (f"{P.COTES.get(cote(nom), cote(nom))} " if cote(nom) else "") + P.NOMS_OS.get(base(nom), base(nom))


def couleur(nom):
    return P.COULEURS.get(base(nom), P.COULEURS["autre"])


def exports(seg):
    """{file (without .stl): [labels]}: one file per named bone, plus the groups (tarse = the whole tarsus)."""
    sortie = {}
    for e, n in seg.noms.items():
        if not n or base(n) in ("objet", "autre"):           # “other”: unidentified (or refused by the user)
            if P.EXPORTER_AUTRES and base(n) != "objet":
                sortie[f"autre_{e}"] = [e]
            continue
        sortie.setdefault(n, []).append(e)
    for groupe, membres in P.GROUPES_EXPORT.items():
        cotes = {cote(n) for n in seg.noms.values() if base(n) in membres}
        for c in cotes:
            etiq = [e for e, n in seg.noms.items() if base(n) in membres and cote(n) == c]
            nom = groupe + (f"_{c}" if c else "")
            sortie[nom] = sorted(etiq)                   # replaces the export of “tarse” alone by the complete group
    return sortie


# =============================================================================== filling
def remplir(seg, etiquettes=None, masque=None, boite=None):
    """Solid mask of a bone: closing (RAYON_FERMETURE_MM) + lids at the borders of the volume + 3D filling.
    The bone is given by its labels, or by a boolean mask of the cropped zone. Returns (mask, corner):
    boolean mask of an enlarged bounding box (or of the imposed box), and corner of this box."""
    esp = np.array(seg.espacement)
    m = np.isin(seg.etiquettes, etiquettes) if masque is None else masque
    b = boite_englobante(m)
    debut, fin = np.array([s.start for s in b]), np.array([s.stop for s in b])
    r = np.ceil(P.RAYON_FERMETURE_MM / esp).astype(int)
    lo, hi = (debut - r - 2, fin + r + 2) if boite is None else (np.array(boite[0]), np.array(boite[1]))
    # borders of the COMPLETE volume (the scan field) touched by the bone: the bone is cut there
    coupe_bas = np.array(seg.origine_kji) + debut == 0
    coupe_haut = np.array(seg.origine_kji) + fin == np.array(seg.forme_volume)
    bloc = np.zeros(hi - lo, bool)
    src_lo, src_hi = np.maximum(lo, 0), np.minimum(hi, m.shape)
    bloc[tuple(slice(a - l, c - l) for a, c, l in zip(src_lo, src_hi, lo))] = m[tuple(slice(a, c) for a, c in zip(src_lo, src_hi))]
    img = sitk.GetImageFromArray(bloc.astype(np.uint8))
    img.SetSpacing(tuple(float(s) for s in esp[::-1]))
    ferme = sitk.GetArrayFromImage(sitk.BinaryMorphologicalClosing(img, [int(x) for x in r[::-1]], sitk.sitkBall)).astype(bool)
    ferme |= bloc
    # lids: where the bone leaves the field, the border slice is closed by its filled section (2D)
    for axe in range(3):
        for cote_, touche in (("bas", coupe_bas[axe]), ("haut", coupe_haut[axe])):
            if not touche:
                continue
            idx = int(debut[axe] - lo[axe]) if cote_ == "bas" else int(fin[axe] - 1 - lo[axe])
            tranche = np.take(ferme, idx, axis=axe)
            plein = ndi.binary_fill_holes(tranche)
            sl = [slice(None)] * 3
            sl[axe] = slice(0, idx + 1) if cote_ == "bas" else slice(idx, None)
            ferme[tuple(sl)] = False
            sl[axe] = idx
            ferme[tuple(sl)] = plein
    plein = sitk.GetArrayFromImage(sitk.BinaryFillhole(sitk.GetImageFromArray(ferme.astype(np.uint8)), fullyConnected=False)).astype(bool)
    return plein, lo


# =============================================================================== mesh
def affiner_demi_hauteur(seg, pts_lps, faces):
    """Sub-voxel refinement of the surface (local “half-height”): each vertex is moved along its
    normal to the point where the intensity is halfway between the peak of the cortex (inside) and the background
    (outside). For a symmetric blurred edge, this point is the true edge, whatever the threshold: this
    removes the bias of a low threshold (surface too far outside by about one standard deviation of the blur).
    Displacement limited to ±DEPLACEMENT_MAX_MM, ignored if the contrast is too low, then smoothed over the mesh.
    Returns (new vertices, displacements in mm)."""
    tm = trimesh.Trimesh(pts_lps, faces, process=False)
    n = np.asarray(tm.vertex_normals)                      # outward normals (volume > 0 checked before)
    pas = 0.1
    s = np.arange(-P.PROFIL_INTERIEUR_MM, P.PROFIL_EXTERIEUR_MM + 1e-9, pas)
    echant = pts_lps[:, None, :] + s[None, :, None] * n[:, None, :]
    kji = seg.vers_indices(echant.reshape(-1, 3))
    prof = ndi.map_coordinates(seg.image.astype(np.float32), kji.T, order=1, mode="nearest").reshape(len(pts_lps), len(s))
    interieur = s <= 0.5
    i_pic = np.argmax(np.where(interieur[None, :], prof, -1e9), axis=1)
    pic = prof[np.arange(len(prof)), i_pic]
    apres = np.arange(len(s))[None, :] >= i_pic[:, None]
    fond = np.min(np.where(apres, prof, 1e9), axis=1)
    h = (pic + fond) / 2
    sous = apres & (prof < h[:, None])
    i_x = np.argmax(sous, axis=1)                          # first sample below the half-height after the peak
    trouve = sous[np.arange(len(prof)), i_x]
    i0 = np.maximum(i_x - 1, 0)
    p0, p1 = prof[np.arange(len(prof)), i0], prof[np.arange(len(prof)), i_x]
    t = np.clip((p0 - h) / np.maximum(p0 - p1, 1e-6), 0, 1)
    d = s[i0] + t * pas
    valide = trouve & (pic - fond >= P.CONTRASTE_MIN_HU) & (np.abs(d) <= P.DEPLACEMENT_MAX_MM)
    d = np.where(valide, d, 0.0)
    # smoothing of the displacement field (average with the neighbours, a few passes): no voxel-by-voxel noise
    voisins = tm.vertex_neighbors
    lignes = np.repeat(np.arange(len(voisins)), [len(v) for v in voisins])
    cols = np.concatenate([np.asarray(v, int) for v in voisins]) if len(lignes) else np.zeros(0, int)
    deg = np.bincount(lignes, minlength=len(d)).astype(float)
    for _ in range(P.LISSAGE_DEPLACEMENT):
        moy = np.bincount(lignes, weights=d[cols], minlength=len(d)) / np.maximum(deg, 1)
        d = 0.5 * d + 0.5 * moy
    return pts_lps + d[:, None] * n, d, float(valide.mean())


def vers_numpy(pd):
    pts = vns.vtk_to_numpy(pd.GetPoints().GetData()).astype(np.float64)
    faces = vns.vtk_to_numpy(pd.GetPolys().GetConnectivityArray()).reshape(-1, 3)
    return pts, faces


def vers_vtk(pts, faces):
    pd = vtk.vtkPolyData()
    p = vtk.vtkPoints()
    p.SetData(vns.numpy_to_vtk(np.ascontiguousarray(pts, dtype=np.float64), deep=True))
    pd.SetPoints(p)
    cells = vtk.vtkCellArray()
    off = np.arange(0, 3 * len(faces) + 1, 3, dtype=np.int64)
    cells.SetData(vns.numpy_to_vtkIdTypeArray(off, deep=True), vns.numpy_to_vtkIdTypeArray(faces.astype(np.int64).ravel(), deep=True))
    pd.SetPolys(cells)
    return pd


def controle(pts, faces):
    tm = trimesh.Trimesh(pts, faces, process=False)
    return {"etanche": bool(tm.is_watertight), "orientation_coherente": bool(tm.is_winding_consistent),
            "euler": int(tm.euler_number), "morceaux": int(tm.body_count),
            "volume_cm3": round(float(tm.volume) / 1000, 3) if tm.is_watertight else None,
            "surface_cm2": round(float(tm.area) / 100, 2), "triangles": int(len(faces)), "sommets": int(len(pts))}


def mailler(seg, etiquettes, systeme=None):
    """Watertight mesh of a bone (or of a group): (vertices in mm, triangles, measurements)."""
    systeme = systeme or P.SYSTEME_COORDONNEES
    esp = np.array(seg.espacement)
    plein, lo = remplir(seg, etiquettes)
    volume_voxels = float(plein.sum()) * seg.volume_voxel
    f = np.pad(plein, 2).astype(np.float32)
    sigma = P.SIGMA_MAILLAGE_MM / esp
    g = ndi.gaussian_filter(f, sigma=sigma)
    im = vtk.vtkImageData()
    im.SetDimensions(g.shape[2], g.shape[1], g.shape[0])
    im.GetPointData().SetScalars(vns.numpy_to_vtk(g.ravel(), deep=True))
    fe = vtk.vtkFlyingEdges3D()
    fe.SetInputData(im)
    fe.SetValue(0, 0.5)
    fe.ComputeNormalsOff()
    fe.ComputeGradientsOff()
    fe.Update()
    pts, faces = vers_numpy(fe.GetOutput())
    if len(faces) == 0:
        raise ValueError("empty mesh")
    # indices (i, j, k) of the padded block -> indices of the cropped zone -> LPS
    ijk = pts + (lo[::-1] - 2)
    pts = ijk @ seg.affine[:3, :3].T + seg.affine[:3, 3]
    pd = vers_vtk(pts, faces)
    # pieces: a single bone keeps its significant pieces; a group (pelvis, metatarsals…) keeps them all
    cf = vtk.vtkPolyDataConnectivityFilter()
    cf.SetInputData(pd)
    cf.SetExtractionModeToAllRegions()
    cf.ColorRegionsOn()
    cf.Update()
    aires = vns.vtk_to_numpy(cf.GetRegionSizes()).astype(float)
    if len(aires) > 1:
        garde = np.nonzero(aires >= 0.02 * aires.max())[0]
        cf2 = vtk.vtkPolyDataConnectivityFilter()
        cf2.SetInputData(pd)
        cf2.SetExtractionModeToSpecifiedRegions()
        for r in garde:
            cf2.AddSpecifiedRegion(int(r))
        cf2.Update()
        nettoie = vtk.vtkCleanPolyData()
        nettoie.SetInputConnection(cf2.GetOutputPort())
        nettoie.Update()
        pd = nettoie.GetOutput()
    lisse = vtk.vtkWindowedSincPolyDataFilter()
    lisse.SetInputData(pd)
    lisse.SetNumberOfIterations(P.ITERATIONS_LISSAGE)
    lisse.SetPassBand(P.BANDE_PASSANTE_LISSAGE)
    lisse.BoundarySmoothingOff()
    lisse.FeatureEdgeSmoothingOff()
    lisse.NonManifoldSmoothingOn()
    lisse.NormalizeCoordinatesOn()
    lisse.Update()
    pd = lisse.GetOutput()
    pts_l, faces_l = vers_numpy(pd)
    if len(faces_l) > P.TRIANGLES_MAX:
        dec = vtk.vtkQuadricDecimation()
        dec.SetInputData(pd)
        dec.SetTargetReduction(min(P.REDUCTION_MAX, 1.0 - P.TRIANGLES_MAX / len(faces_l)))
        dec.VolumePreservationOn()
        dec.Update()
        pts_d, faces_d = vers_numpy(dec.GetOutput())
        if controle(pts_d, faces_d)["etanche"]:          # the decimation must never open the mesh
            pts_l, faces_l = pts_d, faces_d
    tm = trimesh.Trimesh(pts_l, faces_l, process=True)
    if tm.is_watertight and tm.volume < 0:
        tm.invert()                                      # normals pointing outwards
    pts_l, faces_l = np.asarray(tm.vertices), np.asarray(tm.faces)
    deplacement = None
    if P.AFFINAGE_DEMI_HAUTEUR and tm.is_watertight:
        nouveaux, d, part = affiner_demi_hauteur(seg, pts_l, faces_l)
        if controle(nouveaux, faces_l)["etanche"]:
            pts_l = nouveaux
            deplacement = {"moyen_mm": round(float(d.mean()), 3), "p95_mm": round(float(np.percentile(np.abs(d), 95)), 3),
                           "sommets_affines_pct": round(100 * part, 1)}
    bords = bords_touches(seg, etiquettes)
    if systeme.upper() == "RAS":
        pts_l = pts_l * [-1.0, -1.0, 1.0]               # rotation of 180° around z: orientation kept
        for b in bords:
            b["point"], b["normale"] = [round(float(x), 3) for x in np.array(b["point"]) * [-1, -1, 1]], \
                [round(float(x), 6) for x in np.array(b["normale"]) * [-1, -1, 1]]
    mesures = controle(pts_l, faces_l)
    mesures["affinage_demi_hauteur"] = deplacement
    mesures["volume_voxels_cm3"] = round(volume_voxels / 1000, 3)
    mesures["systeme"] = systeme.upper()
    mesures["bords_volume"] = bords
    return pts_l, faces_l, mesures


def bords_touches(seg, etiquettes):
    """Borders of the COMPLETE volume (scan field) touched by the bone: there, the bone is cut and closed by a lid.
    Each border is a plane (point, outward normal) in LPS; step 6 uses it to know whether a joint
    end is missing (CORA method impossible)."""
    m = np.isin(seg.etiquettes, etiquettes)
    b = boite_englobante(m)
    debut, fin = np.array([s.start for s in b]), np.array([s.stop for s in b])
    o, forme = np.array(seg.origine_kji), np.array(seg.forme_volume)
    out = []
    for axe in range(3):                                 # axes (k, j, i); column of the affine: i = 0, j = 1, k = 2
        col = seg.affine[:3, 2 - axe]
        for cote_, touche, indice in (("bas", o[axe] + debut[axe] == 0, -o[axe]),
                                      ("haut", o[axe] + fin[axe] == forme[axe], forme[axe] - 1 - o[axe])):
            if not touche:
                continue
            ijk = np.zeros(3)
            ijk[2 - axe] = indice
            point = seg.affine[:3, :3] @ ijk + seg.affine[:3, 3]
            normale = (col if cote_ == "haut" else -col) / np.linalg.norm(col)
            out.append({"axe": "kji"[axe], "cote": cote_, "point": [round(float(x), 3) for x in point],
                        "normale": [round(float(x), 6) for x in normale]})
    return out


def ecrire_stl(chemin, pts, faces, titre=""):
    """Binary STL (80 bytes of header: program, version and title; number of triangles; then normal + 3 vertices
    per triangle). Also used by step 7 (guides) and by the server."""
    v = np.asarray(pts, np.float32)[np.asarray(faces)]
    n = np.cross(v[:, 1] - v[:, 0], v[:, 2] - v[:, 0])
    n /= np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-12)
    donnees = np.zeros(len(faces), dtype=[("n", "<f4", 3), ("v", "<f4", (3, 3)), ("attr", "<u2")])
    donnees["n"], donnees["v"] = n, v
    with open(chemin, "wb") as f:
        f.write(f"{P.PROGRAMME} {titre}".strip().encode("ascii", "replace")[:80].ljust(80, b" "))
        f.write(np.uint32(len(faces)).tobytes())
        f.write(donnees.tobytes())


# =============================================================================== segmentation for 3D Slicer
def ecrire_seg_nrrd(seg, chemin):
    """All the labels in one .seg.nrrd file (“Segmentation” format of 3D Slicer): each segment has
    its name and colour; the geometry (origin, directions) puts the cropped zone in the right place."""
    lab = seg.etiquettes
    ids = [int(e) for e in np.unique(lab) if e]
    type_ = "unsigned char" if max(ids, default=0) < 256 else "unsigned short"
    data = lab.astype(np.uint8 if type_ == "unsigned char" else np.uint16)
    A = seg.affine
    vec = lambda v: "(" + ",".join(f"{x:.10g}" for x in v) + ")"
    lignes = ["NRRD0004", f"# file written by {P.PROGRAMME}", f"type: {type_}", "dimension: 3",
              "space: left-posterior-superior", f"sizes: {lab.shape[2]} {lab.shape[1]} {lab.shape[0]}",
              f"space directions: {vec(A[:3, 0])} {vec(A[:3, 1])} {vec(A[:3, 2])}", "kinds: domain domain domain",
              "encoding: gzip", f"space origin: {vec(A[:3, 3])}",
              "Segmentation_MasterRepresentation:=Binary labelmap",
              "Segmentation_ContainedRepresentationNames:=Binary labelmap|",
              "Segmentation_ReferenceImageExtentOffset:=0 0 0"]
    boites = ndi.find_objects(lab)
    for n, e in enumerate(ids):
        nom = seg.noms.get(e) or f"os_{e}"
        b = boites[e - 1]
        r, g, bl = couleur(seg.noms.get(e, ""))
        lignes += [f"Segment{n}_ID:=Segment_{e}", f"Segment{n}_Name:={nom}", f"Segment{n}_Color:={r} {g} {bl}",
                   f"Segment{n}_LabelValue:={e}", f"Segment{n}_Layer:=0",
                   f"Segment{n}_Extent:={b[2].start} {b[2].stop - 1} {b[1].start} {b[1].stop - 1} {b[0].start} {b[0].stop - 1}",
                   f"Segment{n}_Tags:=Segmentation.Status:completed|"]
    with open(chemin, "wb") as f:
        f.write(("\n".join(lignes) + "\n\n").encode("utf-8"))
        f.write(gzip.compress(np.ascontiguousarray(data).tobytes(), compresslevel=6))


def lire_seg_nrrd(chemin):
    """Reads back a .seg.nrrd written by ecrire_seg_nrrd (or by 3D Slicer, as labels on one layer): returns
    (labels (k, j, i), LPS origin, directions (columns i, j, k), {label: name})."""
    brut = Path(chemin).read_bytes()
    fin = brut.index(b"\n\n")
    entete = brut[:fin].decode("utf-8", "replace").splitlines()
    champs, segments = {}, {}
    for ligne in entete[1:]:
        if ligne.startswith("#"):
            continue
        if ":=" in ligne:
            k, v = ligne.split(":=", 1)
            if k.startswith("Segment") and "_" in k:
                n, cle = k[len("Segment"):].split("_", 1)
                segments.setdefault(n, {})[cle] = v
            continue
        if ":" in ligne:
            k, v = ligne.split(":", 1)
            champs[k.strip()] = v.strip()
    tailles = [int(x) for x in champs["sizes"].split()]
    vecteurs = [[float(c) for c in v.strip("()").split(",")] for v in champs["space directions"].replace(") (", ")|(").split("|")]
    origine = np.array([float(c) for c in champs["space origin"].strip("()").split(",")])
    types = {"unsigned char": np.uint8, "uchar": np.uint8, "unsigned short": np.uint16, "ushort": np.uint16,
             "short": np.int16, "int": np.int32, "unsigned int": np.uint32}
    donnees = brut[fin + 2:]
    if champs.get("encoding", "raw") in ("gzip", "gz"):
        donnees = gzip.decompress(donnees)
    lab = np.frombuffer(donnees, dtype=types[champs["type"]]).reshape(tailles[::-1]).astype(np.uint16)
    noms = {}
    for v in segments.values():
        if "LabelValue" in v:
            n = v.get("Name", "")
            noms[int(v["LabelValue"])] = "" if n.startswith("os_") else n
    return lab, origine, np.array(vecteurs).T, noms


def exporter(seg, dossier, journal=print, seulement=None, precedent=None):
    """STL files of the series + segmentation for Slicer. Returns {file: measurements}. With `seulement` (file names),
    only these bones are meshed again (correction in the application); the others keep their measurements `precedent`."""
    dossier = Path(dossier)
    dossier.mkdir(parents=True, exist_ok=True)
    a_faire = exports(seg)
    for ancien in dossier.glob("*.stl"):                 # STL files of bones that no longer exist, or to be made again
        if seulement is None or ancien.stem in seulement or ancien.stem not in a_faire:
            ancien.unlink()
    bilan = {}
    for nom, etiq in sorted(a_faire.items()):
        if seulement is not None and nom not in seulement and precedent and nom in precedent \
                and (dossier / f"{nom}.stl").exists():
            bilan[nom] = dict(precedent[nom], etiquettes=[int(e) for e in etiq])
            continue
        try:
            pts, faces, mesures = mailler(seg, etiq)
        except Exception as exc:                         # a failed bone does not block the others
            journal(f"  ⚠ {nom}: mesh impossible ({exc})")
            continue
        chemin = dossier / f"{nom}.stl"
        ecrire_stl(chemin, pts, faces, f"{nom} ({mesures['systeme']}, mm)")
        mesures.update({"fichier": chemin.name, "etiquettes": [int(e) for e in etiq], "libelle": libelle(nom)})
        bilan[nom] = mesures
        etat = "watertight" if mesures["etanche"] and mesures["orientation_coherente"] else "⚠ NOT WATERTIGHT"
        journal(f"  {nom + '.stl':22s} {mesures['volume_cm3'] or mesures['volume_voxels_cm3']:7.2f} cm³  "
                f"{mesures['triangles']:7d} triangles  {mesures['morceaux']} piece(s)  Euler {mesures['euler']:3d}  {etat}")
    ecrire_seg_nrrd(seg, dossier / "segmentation.seg.nrrd")
    return bilan
