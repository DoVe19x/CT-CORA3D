"""
etape2_segmentation.py: thresholding + region growing, separates each bone of the CT volume.

Role    : (1) crop the volume around the bones and smooth it lightly (noise);
          (2) threshold the bone (≥ SEUIL_OS_HU): this is the “bone mask”;
          (3) find one SEED per bone: the threshold is raised step by step (500 → 1500 HU); when a dense block
              splits into pieces that persist, each piece becomes a seed (the joint spaces,
              less dense, give way before the bone);
          (4) competitive REGION GROWING: all the seeds grow at the same time in the bone
              mask, each one through its densest voxels first (SimpleITK watershed on
              the inverted intensity); two bones meet in the least dense zone, the joint space;
          (5) MERGING of the over-segmentations (one bone cut in two, recognised by its contact over the whole section).
          Tools for step 3: new growing in a zone with imposed seeds (sphere of the femoral
          head, fibula, points of the user).
Inputs  : Volume of step 1.
Outputs : object Segmentation (in memory): one integer label per bone in the cropped zone.
"""
import time
from dataclasses import dataclass, field

import numpy as np
import SimpleITK as sitk
from scipy import ndimage as ndi

import parametres as P

S26 = np.ones((3, 3, 3), bool)                   # complete 3D neighbourhood (26 neighbours)


def boite_englobante(m):
    """Bounding box (tuple of 3 slices) of a non-empty 3D boolean mask: the same result as
    ndi.find_objects(m.astype(np.uint8))[0], ≈ 50 times faster (measured: 2 ms instead of 120 ms on 72 M voxels),
    because the volume is not copied: one np.any projection on the first axis, then a second one on the (j, i) box only."""
    p = m.any(axis=0)
    j, i = np.flatnonzero(p.any(axis=1)), np.flatnonzero(p.any(axis=0))
    k = np.flatnonzero(m[:, j[0]:j[-1] + 1, i[0]:i[-1] + 1].any(axis=(1, 2)))
    return slice(int(k[0]), int(k[-1]) + 1), slice(int(j[0]), int(j[-1]) + 1), slice(int(i[0]), int(i[-1]) + 1)


@dataclass
class Segmentation:
    etiquettes: np.ndarray                       # uint16 (k, j, i), 0 = no bone; cropped zone
    image: np.ndarray                            # int16: smoothed HU, same zone
    origine_kji: tuple                           # corner of the cropped zone in the complete volume
    forme_volume: tuple                          # size of the complete volume
    espacement: tuple                            # (dk, dj, di) in mm
    affine: np.ndarray                           # 4 × 4 of the cropped zone: [i, j, k, 1] -> LPS (mm)
    noms: dict = field(default_factory=dict)     # label -> bone name ("": not named)
    raisons: dict = field(default_factory=dict)  # label -> reason for the name
    reperes: dict = field(default_factory=dict)  # landmarks obtained on the way (femoral head…)
    avertissements: list = field(default_factory=list)
    duree_s: dict = field(default_factory=dict)

    @property
    def volume_voxel(self):
        return float(np.prod(self.espacement))

    def vers_lps(self, kji):
        kji = np.atleast_2d(np.asarray(kji, float))
        return kji[:, ::-1] @ self.affine[:3, :3].T + self.affine[:3, 3]

    def vers_indices(self, lps):
        lps = np.atleast_2d(np.asarray(lps, float))
        return (np.linalg.solve(self.affine[:3, :3], (lps - self.affine[:3, 3]).T).T)[:, ::-1]

    def nouvelle_etiquette(self):
        return int(self.etiquettes.max()) + 1


# =============================================================================== building blocks
def recadrage(hu, espacement):
    """Box enclosing the dense bones (≥ SEUIL_GRAINE_DEPART_HU), computed on a volume 2 × smaller: the
    scanner table and the soft tissues are excluded, and the memory needed is divided by ~5."""
    petit = hu[::2, ::2, ::2] >= P.SEUIL_GRAINE_DEPART_HU
    lab, n = ndi.label(petit, S26)
    taille = np.bincount(lab.ravel())
    taille[0] = 0
    v8 = 8 * float(np.prod(espacement))
    garde = np.nonzero(taille * v8 >= P.VOLUME_MIN_GRAINE_MM3)[0]
    if len(garde) == 0:
        raise ValueError(f"no bone found: no area ≥ {P.SEUIL_GRAINE_DEPART_HU} HU (is this really a CT scan?)")
    boites = ndi.find_objects(lab)
    lo = np.min([[boites[g - 1][a].start for a in range(3)] for g in garde], axis=0) * 2
    hi = np.max([[boites[g - 1][a].stop for a in range(3)] for g in garde], axis=0) * 2
    marge = np.ceil(P.MARGE_RECADRAGE_MM / np.array(espacement)).astype(int)
    lo = np.maximum(lo - marge, 0)
    hi = np.minimum(hi + marge, hu.shape)
    return tuple(int(x) for x in lo), tuple(int(x) for x in hi)


def lisser(hu, espacement, sigma_mm=None):
    """Gaussian blur (sigma in mm, hence identical in the 3 directions despite non-cubic voxels)."""
    img = sitk.GetImageFromArray(hu.astype(np.float32))
    img.SetSpacing(tuple(float(s) for s in espacement[::-1]))
    out = sitk.GetArrayFromImage(sitk.SmoothingRecursiveGaussian(img, sigma_mm or P.SIGMA_LISSAGE_MM))
    return np.clip(np.rint(out), -32768, 32767).astype(np.int16)


def graines_automatiques(I, espacement, volume_morceau_mm3=None, persistance_hu=None):
    """One seed per bone: connected components of a threshold raised step by step (threshold tree).
    A block is split when, at one step, it gives at least two pieces that are large enough (VOLUME_MIN_MORCEAU_MM3)
    and still exist PERSISTANCE_HU higher; each piece is then examined at the following steps.
    Both settings can be relaxed to refine a segment (step 3)."""
    vox = float(np.prod(espacement))
    persistance = persistance_hu or P.PERSISTANCE_HU
    paliers = list(range(P.SEUIL_GRAINE_DEPART_HU + P.PAS_SEUIL_HU, P.SEUIL_GRAINE_MAX_HU + 1, P.PAS_SEUIL_HU))
    v_morceau = (volume_morceau_mm3 or P.VOLUME_MIN_MORCEAU_MM3) / vox
    v_persist, v_graine = P.VOLUME_PERSISTANCE_MM3 / vox, P.VOLUME_MIN_GRAINE_MM3 / vox

    def couper(region, boite, seuil):
        s = I[boite]
        for palier in paliers:
            if palier <= seuil:
                continue
            lab, n = ndi.label((s >= palier) & region, S26)
            if n < 2:
                continue
            taille = np.bincount(lab.ravel())
            taille[0] = 0
            candidats = np.nonzero(taille >= v_morceau)[0]
            if len(candidats) < 2:
                continue
            haut = s >= palier + persistance
            retenus = [c for c in candidats if np.count_nonzero(haut[lab == c]) >= v_persist]
            if len(retenus) >= 2:
                morceaux, boites = [], ndi.find_objects(lab)
                for c in retenus:
                    b = boites[c - 1]
                    globale = tuple(slice(boite[a].start + b[a].start, boite[a].start + b[a].stop) for a in range(3))
                    morceaux += couper(lab[b] == c, globale, palier)
                return morceaux
        return [(region, boite)]

    lab0, _ = ndi.label(I >= P.SEUIL_GRAINE_DEPART_HU, S26)
    taille = np.bincount(lab0.ravel())
    taille[0] = 0
    boites = ndi.find_objects(lab0)
    graines = np.zeros(I.shape, np.uint16)
    n = 0
    for c in np.nonzero(taille >= v_graine)[0]:
        b = boites[c - 1]
        for region, boite in couper(lab0[b] == c, b, P.SEUIL_GRAINE_DEPART_HU):
            n += 1
            graines[boite][region] = n
    return graines, n


def croissance(I, marqueurs, masque, avec_fond=True):
    """Competitive region growing: watershed from markers (SimpleITK) on
    the inverted intensity, limited to the mask. Each marker first moves into the densest voxels;
    two bones meet where the density is the lowest, that is in the joint space.
    avec_fond=True: the background (outside the mask, not dense) is a competing marker (complete segmentation).
    avec_fond=False: outside the mask, the relief is maximal and nobody goes there; the only competitors are
    the markers given (new growing in a zone surrounded by other dense bones, which must not invade it)."""
    relief = np.clip(3000 - I.astype(np.int32), 0, 4500).astype(np.uint16)
    m = marqueurs.astype(np.uint16, copy=True)
    fond = int(m.max()) + 1
    if avec_fond:
        m[(~masque) & (m == 0)] = fond                   # the “background” (outside the bone) is a marker too
    else:
        relief[~masque] = np.iinfo(np.uint16).max
    ws = sitk.MorphologicalWatershedFromMarkers(sitk.GetImageFromArray(relief), sitk.GetImageFromArray(m),
                                                markWatershedLine=False, fullyConnected=True)
    lab = sitk.GetArrayFromImage(ws).astype(np.uint16)
    lab[~masque] = 0
    lab[lab == fond] = 0
    return lab


def contacts(etiquettes, espacement):
    """Contact surface (mm²) between each pair of neighbouring labels (shared voxel faces)."""
    dk, dj, di = espacement
    paires = {}
    for axe, aire in zip(range(3), (dj * di, dk * di, dk * dj)):
        a = np.moveaxis(etiquettes, axe, 0)
        e1, e2 = a[:-1], a[1:]
        m = e1 != e2
        m &= e1 > 0
        m &= e2 > 0
        x, y = e1[m].astype(np.int64), e2[m].astype(np.int64)
        if not len(x):
            continue
        # one pair (small label, large label) = a single integer: np.unique on a 1D array is much
        # faster than on rows (axis=0). Measured on hip_to_knee (107 million voxels): 1.5 s -> 0.7 s per
        # call, bit-identical result (6 calls per segmentation).
        cles, nb = np.unique(np.minimum(x, y) << 32 | np.maximum(x, y), return_counts=True)
        for cle, c in zip(cles.tolist(), nb.tolist()):
            k = (cle >> 32, cle & 0xFFFFFFFF)
            paires[k] = paires.get(k, 0.0) + c * aire
    return paires


def fusionner_surdecoupages(etiquettes, espacement, proteges=None, journal=print):
    """Puts the pieces of one bone back together: contact / V_min^(2/3) ≥ RAPPORT_CONTACT_FUSION. Computed on the
    table of contacts (when A and B merge, contact(A∪B, C) = contact(A, C) + contact(B, C) exactly).
    Two “protected” labels with different names are never merged."""
    proteges = dict(proteges or {})
    vox = float(np.prod(espacement))
    vol = np.bincount(etiquettes.ravel()).astype(float) * vox
    paires = contacts(etiquettes, espacement)
    parent = {}

    def racine(x):
        while parent.get(x, x) != x:
            x = parent[x]
        return x

    fusions = []
    while True:
        meilleur = None
        for (a, b), aire in paires.items():
            if proteges.get(a) and proteges.get(b) and proteges[a] != proteges[b]:
                continue
            c = aire / min(vol[a], vol[b]) ** (2 / 3)
            if c >= P.RAPPORT_CONTACT_FUSION and (meilleur is None or c > meilleur[0]):
                meilleur = (c, a, b)
        if meilleur is None:
            break
        c, a, b = meilleur
        if bool(proteges.get(a)) != bool(proteges.get(b)):       # the label that carries an imposed name is kept
            garde, enleve = (a, b) if proteges.get(a) else (b, a)
        else:                                                    # otherwise the largest one
            garde, enleve = (a, b) if vol[a] >= vol[b] else (b, a)
        parent[enleve] = garde
        vol[garde] += vol[enleve]
        if enleve in proteges and garde not in proteges:
            proteges[garde] = proteges[enleve]
        nouvelles = {}
        for (x, y), aire in paires.items():
            x2, y2 = (garde if x == enleve else x), (garde if y == enleve else y)
            if x2 != y2:
                cle = (min(x2, y2), max(x2, y2))
                nouvelles[cle] = nouvelles.get(cle, 0.0) + aire
        paires = nouvelles
        fusions.append((enleve, garde, round(c, 2)))
    if fusions:
        table = np.arange(int(etiquettes.max()) + 1, dtype=np.uint16)
        for x in range(len(table)):
            table[x] = racine(x)
        etiquettes = table[etiquettes]
        journal(f"  {len(fusions)} bone(s) merged back (same bone cut in two, c* ≥ {P.RAPPORT_CONTACT_FUSION}): "
                + ", ".join(f"{a}→{b} (c*={c})" for a, b, c in fusions))
    return etiquettes


def nettoyer(etiquettes, espacement):
    """Segments that are too small: attached to the neighbour with the largest contact, or deleted if isolated;
    then renumbering 1, 2, 3… by decreasing volume."""
    vox = float(np.prod(espacement))
    taille = np.bincount(etiquettes.ravel())
    petits = [e for e in np.nonzero(taille)[0] if e and taille[e] * vox < P.VOLUME_MIN_SEGMENT_MM3]
    if petits:
        paires = contacts(etiquettes, espacement)
        table = np.arange(len(taille), dtype=np.uint16)
        for e in petits:
            voisins = [(aire, b if a == e else a) for (a, b), aire in paires.items() if e in (a, b) and (b if a == e else a) not in petits]
            table[e] = max(voisins)[1] if voisins else 0
        etiquettes = table[etiquettes]
        taille = np.bincount(etiquettes.ravel(), minlength=len(taille))
    ordre = [e for e in np.argsort(taille)[::-1] if e and taille[e] > 0]
    table = np.zeros(len(taille), np.uint16)
    for n, e in enumerate(ordre, 1):
        table[e] = n
    return table[etiquettes]


def boule(centre_kji, rayon_mm, espacement, forme, rayon_min_mm=None):
    """Indices (N × 3: k, j, i) of the voxels of a ball (or of a shell if rayon_min_mm), in the grid."""
    c = np.asarray(centre_kji, float)
    r = np.ceil(rayon_mm / np.asarray(espacement)).astype(int) + 1
    lo = np.maximum(np.floor(c).astype(int) - r, 0)
    hi = np.minimum(np.floor(c).astype(int) + r + 1, forme)
    if np.any(hi <= lo):
        return np.zeros((0, 3), int)
    k, j, i = (np.arange(lo[a], hi[a]) - c[a] for a in range(3))
    d2 = ((k[:, None, None] * espacement[0]) ** 2 + (j[None, :, None] * espacement[1]) ** 2
          + (i[None, None, :] * espacement[2]) ** 2)
    m = d2 <= rayon_mm ** 2
    if rayon_min_mm is not None:
        m &= d2 >= rayon_min_mm ** 2
    return np.argwhere(m) + lo


def recroissance(seg, etiquettes_zone, marqueurs, marge=3):
    """New region growing limited to a zone (union of the labels given), from imposed
    seeds: {final label: indices (N × 3) of the voxels of its seed}. The zone is entirely redistributed."""
    zone = np.isin(seg.etiquettes, list(etiquettes_zone))
    b = boite_englobante(zone)
    b = tuple(slice(max(s.start - marge, 0), min(s.stop + marge, n)) for s, n in zip(b, zone.shape))
    z = zone[b]
    m = np.zeros(z.shape, np.uint16)
    finales = sorted(marqueurs)
    origine = np.array([s.start for s in b])
    for n, e in enumerate(finales, 1):
        q = np.asarray(marqueurs[e], int).reshape(-1, 3) - origine
        q = q[np.all((q >= 0) & (q < z.shape), axis=1)]
        q = q[z[tuple(q.T)]]
        m[tuple(q.T)] = n
    lab = croissance(seg.image[b], m, z, avec_fond=False)
    sortie = seg.etiquettes[b].copy()
    sortie[z] = 0
    for n, e in enumerate(finales, 1):
        sortie[lab == n] = e
    seg.etiquettes[b] = sortie


def lisser_frontiere(etiquettes, a, b, espacement, rayon_mm=1.5, bande_mm=4.0, iterations=12):
    """Majority filter at the boundary between two bones a and b (array modified in place). When a joint
    space is too thin to be seen, the region growing may “overflow”: one bone sends fingers or
    islands into its neighbour (case of the right elbow of dog A from Zurich: the radius entered the condyle of the humerus).
    Each voxel close to the boundary (less than `bande_mm`) takes the majority label among the voxels of a and
    b located in a small box of half-side `rayon_mm` around it; this is repeated until it is stable. The islands
    disappear and the thin fingers retract; a boundary that is already smooth hardly moves.
    Returns the number of voxels reassigned."""
    union = (etiquettes == a) | (etiquettes == b)
    if not union.any():
        return 0
    bx = boite_englobante(union)
    L = etiquettes[bx]
    A, B = L == a, L == b
    itf = np.zeros_like(A)
    for ax in range(3):
        for s in (1, -1):
            itf |= A & np.roll(B, s, axis=ax)
    if not itf.any():
        return 0
    marge = np.ceil((bande_mm + 2 * rayon_mm) / np.asarray(espacement)).astype(int)
    idx = np.argwhere(itf)
    lo, hi = np.maximum(idx.min(0) - marge, 0), np.minimum(idx.max(0) + marge + 1, L.shape)
    bi = tuple(slice(l, h) for l, h in zip(lo, hi))
    M = L[bi].copy()
    u = (M == a) | (M == b)
    da = ndi.distance_transform_edt(M != a, sampling=espacement)
    db = ndi.distance_transform_edt(M != b, sampling=espacement)
    bande = u & (np.where(M == a, db, da) < bande_mm)
    taille = 2 * np.ceil(rayon_mm / np.asarray(espacement)).astype(int) + 1
    fu = ndi.uniform_filter(u.astype(np.float32), taille, mode="constant")
    changes = 0
    for _ in range(iterations):
        fa = ndi.uniform_filter((M == a).astype(np.float32), taille, mode="constant")
        nouveau = np.where(fa > 0.5 * np.maximum(fu, 1e-6), a, b).astype(M.dtype)
        diff = bande & (nouveau != M)
        if not diff.any():
            break
        changes += int(diff.sum())
        M[diff] = nouveau[diff]
    L[bi] = M
    etiquettes[bx] = L
    return changes


def raffiner(seg, e, journal=print, finesse=2):
    """Splits again a segment that probably contains several bones (e.g. talus fused to a metatarsal, fabella stuck
    to the femur): finer seeds (minimum size and persistence divided by `finesse`) searched in this segment
    only, region growing, then merging of the over-segmentations. Returns the labels (the first one is e)."""
    m = seg.etiquettes == e
    b = boite_englobante(m)
    I = np.where(m[b], seg.image[b], np.int16(-1000))
    graines, n = graines_automatiques(I, seg.espacement, P.VOLUME_MIN_MORCEAU_MM3 / finesse, P.PERSISTANCE_HU // finesse)
    if n < 2:
        return [e]
    lab = croissance(I, graines, m[b])
    lab = nettoyer(fusionner_surdecoupages(lab, seg.espacement, journal=lambda *a: None), seg.espacement)
    restants = [int(x) for x in np.unique(lab) if x]
    if len(restants) < 2:
        return [e]
    base = seg.nouvelle_etiquette()
    sortie = seg.etiquettes[b].copy()
    nouvelles = [e] + [base + k for k in range(len(restants) - 1)]
    taille = {x: int((lab == x).sum()) for x in restants}
    for x, nv in zip(sorted(restants, key=lambda z: -taille[z]), nouvelles):
        sortie[lab == x] = nv
    sortie[m[b] & (lab == 0)] = e
    seg.etiquettes[b] = sortie
    journal(f"    segment {e} refined into {len(nouvelles)} bones: " + ", ".join(
        f"{(seg.etiquettes == x).sum() * seg.volume_voxel / 1000:.1f} cm³" for x in nouvelles))
    return nouvelles


def depuis_fichier(volume, etiquettes, origine_lps, noms):
    """Rebuilds a Segmentation from a file read again (segmentation.seg.nrrd): makes it possible to correct a
    result in the application without running the segmentation again."""
    coin = np.rint(volume.vers_indices(origine_lps)[0]).astype(int)
    if np.any(coin < 0) or np.any(coin + etiquettes.shape > np.array(volume.hu.shape)):
        raise ValueError("the saved segmentation does not match this volume")
    boite = tuple(slice(int(a), int(a) + n) for a, n in zip(coin, etiquettes.shape))
    affine = volume.affine.copy()
    affine[:3, 3] = volume.affine[:3, :3] @ np.array(coin[::-1], float) + volume.affine[:3, 3]
    seg = Segmentation(etiquettes=etiquettes.copy(), image=lisser(volume.hu[boite], volume.espacement),
                       origine_kji=tuple(int(x) for x in coin), forme_volume=volume.hu.shape,
                       espacement=volume.espacement, affine=affine)
    seg.noms = {int(e): noms.get(int(e), "") for e in np.unique(etiquettes) if e}
    return seg


# =============================================================================== complete chain
def segmenter(volume, journal=print):
    """Steps (1) to (5): from the volume in HU to one bone per label (without the names: step 3)."""
    t = {"debut": time.time()}
    esp = volume.espacement
    lo, hi = recadrage(volume.hu, esp)
    boite = tuple(slice(a, b) for a, b in zip(lo, hi))
    journal(f"  useful area: {hi[0]-lo[0]} × {hi[1]-lo[1]} × {hi[2]-lo[2]} voxels "
            f"({np.prod(np.subtract(hi, lo)) / np.prod(volume.hu.shape) * 100:.0f} % of the volume)")
    I = lisser(volume.hu[boite], esp)
    t["lissage"] = time.time()
    masque = I >= P.SEUIL_OS_HU
    graines, n = graines_automatiques(I, esp)
    t["graines"] = time.time()
    journal(f"  {n} automatic seeds (dense cores, thresholds {P.SEUIL_GRAINE_DEPART_HU} to {P.SEUIL_GRAINE_MAX_HU} HU)")
    etiquettes = croissance(I, graines, masque)
    del graines
    t["croissance"] = time.time()
    etiquettes = fusionner_surdecoupages(etiquettes, esp, journal=journal)
    etiquettes = nettoyer(etiquettes, esp)
    t["fusion"] = time.time()
    affine = volume.affine.copy()
    affine[:3, 3] = volume.affine[:3, :3] @ np.array(lo[::-1], float) + volume.affine[:3, 3]
    seg = Segmentation(etiquettes=etiquettes, image=I, origine_kji=lo, forme_volume=volume.hu.shape, espacement=esp,
                       affine=affine)
    seg.noms = {int(e): "" for e in np.unique(etiquettes) if e}
    cles = ["debut", "lissage", "graines", "croissance", "fusion"]
    seg.duree_s = {k: round(t[k] - t[p], 1) for p, k in zip(cles, cles[1:])}
    journal(f"  {len(seg.noms)} bone segments (bones or groups of bones) in {t['fusion'] - t['debut']:.0f} s")
    return seg
