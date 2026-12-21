"""
etape3_identification.py: names each bone (femur, tibia, fibula…) and applies the anatomical corrections.

Role    : (1) describe each segment: volume, length and elongation (principal component analysis),
              density, contacts with its neighbours, contact with the border of the volume (bone cut by the scan field);
          (2) discard the non-bone objects (calibration phantom: homogeneous density, no cancellous bone);
          (3) recognise the bones by their shapes and their neighbourhoods:
              front limb (first): radius and ulna = two parallel long bones of similar volumes, which touch each other
                       and both touch the humerus at the elbow; ulna = the one that goes beyond the elbow (olecranon);
                       then scapula, carpus, metacarpals and phalanges (membre_thoracique);
              femur  = long bone with a sphere at one end (femoral head) in contact with a large bone (pelvis);
              tibia  = long bone alongside a thin long bone (fibula), or in contact with the femur at the stifle;
              patella, fabellae = small compact bones at the distal end of the femur;
              tarsus = compact bones at the distal end of the tibia (talus: largest contact with the tibia;
                       calcaneus: the longest one); metatarsals: long bones beyond the tarsus; then phalanges;
          (4) corrections: sphere of the femoral head (the head is given back to the femur), separation tibia / fibula,
              points named by the user (rename, or split a segment that contains two bones).
Inputs  : Segmentation of step 2; optional named points (resultats/<series>/graines.json).
Outputs : seg.noms, seg.raisons, seg.reperes (femoral head: centre, radius) completed.
"""
import numpy as np
import SimpleITK as sitk
from scipy import ndimage as ndi

import etape2_segmentation as E2
import etape4_maillage as E4
import parametres as P


# =============================================================================== description of the segments
def decrire(seg, etiquettes=None):
    """Shape and density descriptors of each segment (LPS coordinates, mm)."""
    lab, I = seg.etiquettes, seg.image
    boites = ndi.find_objects(lab)
    vox = seg.volume_voxel
    bord_lo = np.array(seg.origine_kji)
    plein = np.array(seg.forme_volume)
    d = {}
    for e in (etiquettes or [x for x in range(1, len(boites) + 1) if boites[x - 1] is not None]):
        b = boites[e - 1]
        if b is None:
            continue
        m = lab[b] == e
        kji = np.argwhere(m) + [s.start for s in b]
        if len(kji) < 10:
            continue
        p = seg.vers_lps(kji)
        c = p.mean(0)
        _, _, vt = np.linalg.svd(p - c, full_matrices=False)
        proj = (p - c) @ vt.T
        lo, hi = np.percentile(proj, 1, axis=0), np.percentile(proj, 99, axis=0)
        L = hi - lo
        t = proj[:, 0]
        ext = [p[t <= lo[0] + 0.05 * L[0]].mean(0), p[t >= hi[0] - 0.05 * L[0]].mean(0)]
        valeurs = I[b][m].astype(float)
        coeur = ndi.binary_erosion(m, iterations=2)          # inside: without the border voxels (blur)
        interieur = I[b][coeur].astype(float) if coeur.sum() >= 50 else valeurs
        touche = [bool((np.array([s.start for s in b]) + bord_lo == 0)[a] or (np.array([s.stop for s in b]) + bord_lo == plein)[a])
                  for a in range(3)]
        d[e] = {"volume_mm3": float(len(kji) * vox), "centre": c, "axes": vt, "longueurs": L,
                "allongement": float(L[0] / max(L[1], 1e-6)), "extremites": ext,
                "hu_moyen": float(valeurs.mean()), "cv": float(interieur.std() / max(interieur.mean(), 1.0)),
                "frac_spongieux": float((interieur < 600).mean()), "bord": touche,
                "tronque": any(touche), "boite": b}
    return d


def base_nom(n):
    return (n or "").split("_")[0]


def voisins(paires, e):
    """{neighbour: contact surface (mm²)} of a label."""
    return {(b if a == e else a): s for (a, b), s in paires.items() if e in (a, b)}




# =============================================================================== geometric tools
def angle_axes(a, b):
    """Angle (degrees, 0 to 90) between two unoriented directions."""
    return float(np.degrees(np.arccos(np.clip(abs(float(np.dot(a, b))), 0.0, 1.0))))


def est_objet(x):
    """Non-bone object (calibration phantom, rod…): homogeneous density, no cancellous bone."""
    return x["frac_spongieux"] < P.FRACTION_SPONGIEUX_MAX_OBJET and x["cv"] < P.CV_MAX_OBJET


def est_os_long(x):
    """Long bone: long enough and elongated; a bone cut by the border of the volume may look stocky."""
    e_min = P.ALLONGEMENT_OS_LONG if not x["tronque"] else 2.0
    return x["longueurs"][0] >= P.LONGUEUR_OS_LONG_MM and x["allongement"] >= e_min


def recouvrement(a, b):
    """Fraction of the length of b (projected on the axis of a) that overlaps the length of a: ≈ 1 for a fibula
    along the tibia, ≈ 0 for two bones end to end."""
    u = a["axes"][0]
    ia = sorted(((e - a["centre"]) @ u) for e in a["extremites"])
    ib = sorted(((e - a["centre"]) @ u) for e in b["extremites"])
    return max(0.0, min(ia[1], ib[1]) - max(ia[0], ib[0])) / max(ib[1] - ib[0], 1e-6)


def est_compact(x):
    return x["allongement"] < P.ALLONGEMENT_COMPACT


def extremite_proche(x, point):
    """Index (0 or 1) of the end of a bone closest to a point."""
    return int(np.argmin([np.linalg.norm(e - point) for e in x["extremites"]]))


def profil_sections(seg, e, x, n=20):
    """Mean area of the sections (mm²) in the first and last fifth of the bone, along its axis:
    the widest end of a tibia is its plateau (proximal)."""
    b = x["boite"]
    kji = np.argwhere(seg.etiquettes[b] == e) + [s.start for s in b]
    t = (seg.vers_lps(kji) - x["centre"]) @ x["axes"][0]
    lo, hi = np.percentile(t, 1), np.percentile(t, 99)
    pas = (hi - lo) / n
    vols = np.histogram(t, bins=n, range=(lo, hi))[0] * seg.volume_voxel / pas
    return float(vols[: n // 5].mean()), float(vols[-(n // 5):].mean())


# =============================================================================== femoral head (sphere)
def ajuster_sphere(points, rng, iterations=4000):
    """RANSAC: sphere that best passes through points (mm); bounded radius; then least squares on the inliers."""
    meilleur = (0, None)
    rmin, rmax = P.RAYON_TETE_MM
    n = len(points)
    if n < 20:
        return None
    for _ in range(iterations):
        q = points[rng.choice(n, 4, replace=False)]
        A = np.c_[2 * q, np.ones(4)]
        try:
            s = np.linalg.solve(A, (q ** 2).sum(1))
        except np.linalg.LinAlgError:
            continue
        c = s[:3]
        r2 = s[3] + c @ c
        if r2 <= 0 or not (rmin <= np.sqrt(r2) <= rmax):
            continue
        nb = int((np.abs(np.linalg.norm(points - c, axis=1) - np.sqrt(r2)) < P.TOLERANCE_SPHERE_MM).sum())
        if nb > meilleur[0]:
            meilleur = (nb, (c, float(np.sqrt(r2))))
    if meilleur[1] is None:
        return None
    c, r = meilleur[1]
    for _ in range(3):                                   # refinement by least squares on the inliers
        inl = np.abs(np.linalg.norm(points - c, axis=1) - r) < P.TOLERANCE_SPHERE_MM
        q = points[inl]
        s = np.linalg.lstsq(np.c_[2 * q, np.ones(len(q))], (q ** 2).sum(1), rcond=None)[0]
        c, r = s[:3], float(np.sqrt(s[3] + s[:3] @ s[:3]))
    inl = np.abs(np.linalg.norm(points - c, axis=1) - r) < P.TOLERANCE_SPHERE_MM
    # coverage: fraction of 200 regular directions that have a point of the sphere within 25°
    u = (points[inl] - c) / np.linalg.norm(points[inl] - c, axis=1)[:, None]
    g = np.arange(200) + 0.5
    phi, th = np.arccos(1 - 2 * g / 200), np.pi * (1 + 5 ** 0.5) * g
    F = np.c_[np.cos(th) * np.sin(phi), np.sin(th) * np.sin(phi), np.cos(phi)]
    couverture = float(((F @ u.T) > np.cos(np.radians(25))).any(1).mean())
    return {"centre_mm": c, "rayon_mm": r, "inliers": int(inl.sum()), "candidats": n, "couverture": couverture}


def tete_femorale(seg, femur, voisin, journal=print, longueur_mm=None):
    """Looks for the femoral head at the contact femur / large neighbour (pelvis): the joint space, a dark line between
    the head and the acetabulum, is revealed by a “black top-hat” (greyscale closing - image),
    then a sphere is fitted to it. If it is valid, the zone femur + pelvis is redistributed: “femur” seed
    = inside of the sphere (radius - margin) + shaft, “pelvis” seed = beyond the sphere (radius + margin).
    Safeguards: a bone that carries teeth (enamel) is not a femur; the sphere must be small compared with the bone
    (longueur_mm: length of the bone if it is not cut by the scan field).
    Returns the centre (LPS) and the radius, or None."""
    esp = np.array(seg.espacement)
    lab = seg.etiquettes
    F, N = lab == femur, lab == voisin
    dents = int((seg.image[F] > P.HU_EMAIL_DENTS).sum())
    if dents >= P.VOXELS_MIN_DENTS:
        journal(f"    no femoral head: the bone carries teeth ({dents} enamel voxels > {P.HU_EMAIL_DENTS} HU), "
                "it is a mandible")
        return None
    contact = ndi.binary_dilation(F, E2.S26) & N
    if not contact.any():
        return None
    c0 = np.argwhere(contact).mean(0)
    r = np.ceil(P.RAYON_RECHERCHE_TETE_MM / esp).astype(int)
    lo = np.maximum(np.floor(c0).astype(int) - r, 0)
    hi = np.minimum(np.floor(c0).astype(int) + r + 1, lab.shape)
    b = tuple(slice(a, z) for a, z in zip(lo, hi))
    img = sitk.GetImageFromArray(seg.image[b].astype(np.float32))
    img.SetSpacing(tuple(float(s) for s in esp[::-1]))
    rayon_vox = [max(1, int(round(P.RAYON_VALLEE_MM / s))) for s in esp[::-1]]
    vallee = sitk.GetArrayFromImage(sitk.GrayscaleMorphologicalClosing(img, rayon_vox, sitk.sitkBall)) - seg.image[b]
    pres = ndi.binary_dilation(F[b] | N[b], iterations=int(np.ceil(3.0 / esp.min())))
    cand = (vallee > P.PROFONDEUR_VALLEE_HU) & (seg.image[b] > P.HU_MIN_VALLEE) & pres
    pts = (np.argwhere(cand) + lo) * esp
    pts = pts[np.linalg.norm(pts - c0 * esp, axis=1) < P.RAYON_RECHERCHE_TETE_MM]
    s = ajuster_sphere(pts, np.random.default_rng(0))
    if s is None or s["couverture"] < P.COUVERTURE_MIN_SPHERE or s["inliers"] < P.INLIERS_MIN_SPHERE:
        if s is not None:
            journal(f"    sphere rejected (radius {s['rayon_mm']:.1f} mm, {s['inliers']} points, coverage {s['couverture']:.2f})")
        return None
    c_vox, R = s["centre_mm"] / esp, s["rayon_mm"]
    if np.linalg.norm(s["centre_mm"] - c0 * esp) > R + 15:
        journal("    sphere too far from the femur / pelvis contact: rejected")
        return None
    if longueur_mm and R > P.RAPPORT_TETE_FEMUR_MAX * longueur_mm:
        journal(f"    sphere rejected: radius {R:.1f} mm for a bone of {longueur_mm:.0f} mm ({R / longueur_mm:.0%}; "
                f"a femoral head is ≈ 5 %, at most {P.RAPPORT_TETE_FEMUR_MAX:.0%})")
        return None
    # redistribution of the zone femur + neighbour from seeds separated by the sphere
    zone = np.argwhere(F | N)
    d = np.linalg.norm((zone - c_vox) * esp, axis=1)
    est_f = F[tuple(zone.T)]
    graine_f = zone[(d <= R - P.MARGE_SPHERE_MM) | (est_f & (d > R + 3.0))]
    graine_n = zone[(~est_f) & (d >= R + P.MARGE_SPHERE_MM)]
    avant = int(F.sum())
    E2.recroissance(seg, {femur, voisin}, {femur: graine_f, voisin: graine_n})
    apres = int((seg.etiquettes == femur).sum())
    centre_lps = seg.vers_lps(c_vox)[0]
    journal(f"    femoral head: sphere of radius {R:.1f} mm ({s['inliers']} points, coverage {s['couverture']:.0%}), "
            f"centre LPS ({centre_lps[0]:.1f}, {centre_lps[1]:.1f}, {centre_lps[2]:.1f}); "
            f"femur {avant * seg.volume_voxel / 1000:.1f} → {apres * seg.volume_voxel / 1000:.1f} cm³")
    return {"centre_lps": [float(v) for v in centre_lps], "rayon_mm": round(R, 2), "points": s["inliers"],
            "couverture": round(s["couverture"], 3)}


# =============================================================================== fibula stuck to the tibia
def separer_fibula(seg, tibia, x, journal=print):
    """If the fibula belongs to the “tibia” segment: on slices perpendicular to the bone, it appears in the
    middle of the leg as a small separate spot. These spots are used as the “fibula” seed, the large ones as
    the “tibia” seed, then a region growing redistributes the segment. Returns the label of the fibula."""
    esp = np.array(seg.espacement)
    b = x["boite"]
    kji = np.argwhere(seg.etiquettes[b] == tibia) + [s.start for s in b]
    p = kji * esp
    c = p.mean(0)
    _, _, vt = np.linalg.svd(p - c, full_matrices=False)
    t, u, v = ((p - c) @ vt[0]), ((p - c) @ vt[1]), ((p - c) @ vt[2])
    px = float(esp.min())
    ui = np.round((u - u.min()) / px).astype(int)
    vi = np.round((v - v.min()) / px).astype(int)
    tmin, tmax = np.percentile(t, 0.5), np.percentile(t, 99.5)
    L = tmax - tmin
    tranches = []
    for tc in np.arange(tmin + 0.05 * L, tmin + 0.95 * L, P.PAS_TRANCHES_MM):
        sel = np.nonzero(np.abs(t - tc) < P.PAS_TRANCHES_MM / 2)[0]
        img = np.zeros((ui.max() + 1, vi.max() + 1), bool)
        img[ui[sel], vi[sel]] = True
        lab2, n = ndi.label(ndi.binary_fill_holes(img), np.ones((3, 3), bool))
        a = np.bincount(lab2.ravel()) * px * px
        a[0] = 0
        o = np.argsort(a)[::-1]
        ok = n >= 2 and a[o[1]] >= P.AIRE_MIN_FIBULA_MM2 and a[o[1]] / a[o[0]] < P.RAPPORT_AIRE_FIBULA_MAX
        lv = lab2[ui[sel], vi[sel]]
        centre = np.c_[u[sel], v[sel]][lv == o[1]].mean(0) if ok else None      # position of the small spot
        tranches.append((sel, lv, o[0], o[1] if n >= 2 else -1, ok, centre))
    # longest continuous series: the small spot exists and moves by less than SAUT_MAX_FIBULA_MM per slice
    meilleure, debut = (0, 0, -1), None
    for n_, tr in enumerate(tranches):
        suite = tr[4] and debut is not None and np.linalg.norm(tr[5] - tranches[n_ - 1][5]) < P.SAUT_MAX_FIBULA_MM
        debut = (debut if suite else n_) if tr[4] else None
        if debut is not None and n_ - debut + 1 > meilleure[0]:
            meilleure = (n_ - debut + 1, debut, n_)
    longueur = meilleure[0] * P.PAS_TRANCHES_MM
    if longueur < P.SERIE_MIN_FIBULA * L:
        return None
    gf, gt = [], []
    for sel, lv, grand, petit, _, _ in tranches[meilleure[1]:meilleure[2] + 1]:
        gf.append(kji[sel][lv == petit])
        gt.append(kji[sel][lv == grand])
    fibula = seg.nouvelle_etiquette()
    E2.recroissance(seg, {tibia}, {tibia: np.concatenate(gt), fibula: np.concatenate(gf)})
    qf = np.argwhere(seg.etiquettes[b] == fibula) + [s.start for s in b]
    vf, vt_ = len(qf), int((seg.etiquettes == tibia).sum())
    tf = (qf * esp - c) @ vt[0] if len(qf) else np.zeros(1)
    etendue = float(np.percentile(tf, 99.5) - np.percentile(tf, 0.5))
    if not (0.02 <= vf / max(vt_, 1) <= 0.25) or etendue < 0.4 * L:
        seg.etiquettes[seg.etiquettes == fibula] = tibia      # implausible result: cancelled
        journal(f"    fibula: separation cancelled (volume {vf / max(vt_, 1):.0%} of the tibia, length {etendue:.0f} mm)")
        return None
    journal(f"    fibula separated from the tibia (seen apart over {longueur:.0f} mm, {longueur / L:.0%} of the length): "
            f"{vf * seg.volume_voxel / 1000:.1f} cm³")
    return fibula


# =============================================================================== points named by the user
def points_par_etiquette(seg, points, journal=print):
    """{label: {name: [indices k, j, i of the points]}}; a point outside the bones is attached to the closest bone
    (within 3 mm), otherwise ignored."""
    groupes = {}
    esp = np.array(seg.espacement)
    for pt in points or []:
        lps = np.array(pt["position"], float)
        if str(pt.get("systeme", "LPS")).upper() == "RAS":
            lps = lps * [-1, -1, 1]
        kji = np.rint(seg.vers_indices(lps)[0]).astype(int)
        r = np.ceil(3.0 / esp).astype(int)
        lo, hi = np.maximum(kji - r, 0), np.minimum(kji + r + 1, seg.etiquettes.shape)
        if np.any(hi <= lo):
            journal(f"  ⚠ point “{pt['nom']}” outside the bone area: ignored")
            continue
        bloc = seg.etiquettes[tuple(slice(a, b) for a, b in zip(lo, hi))]
        if not bloc.any():
            journal(f"  ⚠ point “{pt['nom']}” more than 3 mm away from any bone: ignored")
            continue
        q = np.argwhere(bloc > 0)
        proche = q[np.argmin(np.linalg.norm((q + lo - kji) * esp, axis=1))] + lo   # the point itself if it is inside a bone
        groupes.setdefault(int(seg.etiquettes[tuple(proche)]), {}).setdefault(pt["nom"], []).append(proche)
    return groupes


def separer_par_points(seg, e, par_nom, journal=print):
    """A segment contains points with several names: new region growing from balls
    (RAYON_GRAINE_MM) centred on the points; one label per name. Returns {label: name}."""
    esp = np.array(seg.espacement)
    noms = sorted(par_nom)
    base = seg.nouvelle_etiquette()
    etiq = {n: (e if k == 0 else base + k - 1) for k, n in enumerate(noms)}
    marqueurs = {}
    for n in noms:
        q = [E2.boule(p, P.RAYON_GRAINE_MM, esp, seg.etiquettes.shape) for p in par_nom[n]]
        marqueurs[etiq[n]] = np.concatenate(q)
    E2.recroissance(seg, {e}, marqueurs)
    journal(f"  segment {e} split with the user's points: " + ", ".join(
        f"{n} ({(seg.etiquettes == etiq[n]).sum() * seg.volume_voxel / 1000:.1f} cm³)" for n in noms))
    return {v: k for k, v in etiq.items()}


# =============================================================================== identification
def membre_thoracique(seg, d, paires, nommer, libre, journal=print):
    """Front limb. The forearm is made of two parallel long bones, of similar volumes, which touch each other (radius and
    ulna) and which both touch, at the elbow, a larger bone (the humerus). The fibula of the hind limb is
    much thinner than the tibia and does not touch the femur: the two limbs cannot be mixed up. The ulna is the one of the
    two bones that goes furthest beyond the elbow (olecranon, the point of the elbow). Then: scapula (large flat bone at
    the other end of the humerus, the shoulder), carpus (compact bones at the distal end of the radius and ulna),
    metacarpals (thin long bones beyond the carpus) and phalanges. Returns the list of forearms found: (humerus, radius,
    ulna)."""
    cand = [e for e in d if libre(e) and d[e]["longueurs"][0] >= P.LONGUEUR_OS_LONG_MM and d[e]["allongement"] >= 2.5
            and not est_objet(d[e])]
    paires_ab = []
    for i, a in enumerate(cand):
        for b in cand[i + 1:]:
            xa, xb = d[a], d[b]
            if not 0.4 <= xa["volume_mm3"] / xb["volume_mm3"] <= 2.5:
                continue                                   # similar volumes (a fibula is 5 to 10 times smaller)
            if angle_axes(xa["axes"][0], xb["axes"][0]) > 25 or min(recouvrement(xa, xb), recouvrement(xb, xa)) < 0.6:
                continue                                   # side by side, over almost their whole length
            va, vb = voisins(paires, a), voisins(paires, b)
            if va.get(b, 0.0) < 5:
                continue                                   # radioulnar joints: they touch each other
            communs = [h for h in set(va) & set(vb) if h in d and libre(h) and min(va[h], vb[h]) >= 20
                       and d[h]["volume_mm3"] >= 1.3 * max(xa["volume_mm3"], xb["volume_mm3"])
                       and d[h]["longueurs"][0] >= 0.8 * max(xa["longueurs"][0], xb["longueurs"][0])]
            if communs:
                h = max(communs, key=lambda z: va[z] + vb[z])
                paires_ab.append((va[h] + vb[h], a, b, h))
    trouves = []
    for _, a, b, h in sorted(paires_ab, reverse=True):
        if not (libre(a) and libre(b) and libre(h)):
            continue
        c_ab = (d[a]["centre"] + d[b]["centre"]) / 2
        i_coude = extremite_proche(d[h], c_ab)
        coude, epaule = d[h]["extremites"][i_coude], d[h]["extremites"][1 - i_coude]
        w = d[a]["axes"][0] if (c_ab - coude) @ d[a]["axes"][0] > 0 else -d[a]["axes"][0]   # from the elbow to the carpus
        depasse = {e: -min((p - coude) @ w for p in d[e]["extremites"]) for e in (a, b)}
        ulna = max((a, b), key=lambda e: depasse[e])
        radius = b if ulna == a else a
        nommer(h, "humerus", f"large bone in contact with both forearm bones (elbow, segments {radius} and {ulna})")
        nommer(ulna, "ulna", f"forearm bone that extends {depasse[ulna] - depasse[radius]:.0f} mm further beyond the elbow "
                             "than the other one (olecranon)")
        nommer(radius, "radius", "forearm bone parallel to the ulna, with a similar volume (carries the carpus)")
        trouves.append((h, radius, ulna))
        # elbow: the joint space is thin; a region growing that overflowed (islands, fingers of one bone in the other)
        # is corrected by a majority filter at each boundary
        n = sum(E2.lisser_frontiere(seg.etiquettes, x, y, seg.espacement) for x, y in ((radius, h), (ulna, h), (radius, ulna)))
        if n:
            journal(f"    elbow: humerus / radius / ulna borders smoothed ({n * seg.volume_voxel:.0f} mm³ reassigned)")
        # scapula: large flat bone in contact with the other end of the humerus (shoulder)
        sc = [(s, f) for f, s in voisins(paires, h).items() if f in d and libre(f) and s >= 20 and not est_os_long(d[f])
              and d[f]["volume_mm3"] >= 0.3 * d[h]["volume_mm3"]
              and np.linalg.norm(d[f]["centre"] - epaule) < np.linalg.norm(d[f]["centre"] - coude)]
        if sc:
            nommer(max(sc)[1], "scapula", "large bone in contact with the humeral head (shoulder)")
        # carpus: compact bones linked to the distal end of the radius or ulna, step by step. Safeguards (the paw
        # may touch the head when it is stretched forwards): a carpal bone is smaller than the radius and
        # stays close to the distal end of the forearm
        bouts = [d[e]["extremites"][1 - extremite_proche(d[e], coude)] for e in (radius, ulna)]
        L_ab = d[radius]["longueurs"][0]
        t_bout = max((b_ - coude) @ w for b_ in bouts)        # distal end of the forearm, along the forearm
        au_dela = lambda f: float((d[f]["centre"] - coude) @ w - t_bout)
        # the carpus touches the radius or the ulna, or stays within a quarter of a radius beyond their end; further,
        # these are the metacarpals (stocky in a small dog: their elongation is not enough to recognise them)
        a_voir = [(f, True) for e, bout in zip((radius, ulna), bouts) for f, s in voisins(paires, e).items() if s >= 10
                  and f in d and np.linalg.norm(d[f]["centre"] - bout) < np.linalg.norm(d[f]["centre"] - coude)]
        carpe = []
        while a_voir:
            f, direct = a_voir.pop()
            if (f in carpe or f not in d or not libre(f) or not est_compact(d[f]) or d[f]["volume_mm3"] < P.VOLUME_MIN_NOMME_MM3
                    or d[f]["volume_mm3"] > d[radius]["volume_mm3"] or not (direct or au_dela(f) <= 0.25 * L_ab)):
                continue
            carpe.append(f)
            nommer(f, "carpe", "compact bone of the carpus (at the distal end of the radius and ulna)")
            a_voir += [(g, False) for g, s in voisins(paires, f).items() if s >= 10]
        # metacarpals: elongated bones in contact with the carpus, beyond it; phalanges: further (not larger than a metacarpal)
        meta = sorted({f for c in carpe for f, s in voisins(paires, c).items() if s >= 5 and f in d and libre(f)
                       and d[f]["allongement"] >= 2.5 and d[f]["volume_mm3"] >= P.VOLUME_MIN_NOMME_MM3
                       and d[f]["longueurs"][0] < L_ab and au_dela(f) > 0})
        for f in meta:
            nommer(f, "metacarpes", "long thin bone beyond the carpus (ray of the paw)")
        v_meta = max([d[f]["volume_mm3"] for f in meta], default=0.0)
        a_voir = [g for f in meta for g in voisins(paires, f)]
        while a_voir:
            g = a_voir.pop()
            if g in d and libre(g) and P.VOLUME_MIN_NOMME_MM3 <= d[g]["volume_mm3"] <= 1.5 * v_meta:
                nommer(g, "phalanges", "beyond the metacarpals (digits)")
                a_voir += list(voisins(paires, g))
    if trouves:
        journal(f"  forelimb: {len(trouves)} forearm(s) (radius and ulna) in contact with a humerus")
    return trouves


def identifier(seg, points=None, journal=print):
    """Names the segments (seg.noms) and applies the anatomical corrections. Order: objects, tibia (fibula),
    femur (sphere of the head), stifle, internal fibula, metatarsals, default tibia (foot alone), tarsus,
    phalanges, patella and fabellae, pelvis, points of the user, sides (two limbs)."""
    noms, raisons = seg.noms, seg.raisons

    def nommer(e, nom, raison):
        noms[e], raisons[e] = nom, raison

    def libre(e):
        return not noms.get(e)

    d = decrire(seg)
    paires = E2.contacts(seg.etiquettes, seg.espacement)
    groupes = points_par_etiquette(seg, points, journal)
    for e, par_nom in groupes.items():                    # imposed names (only one name in the segment)
        if len(par_nom) == 1:
            nommer(e, next(iter(par_nom)), "named by the user")

    def jambe_():
        return [e for e in d if noms.get(e) in ("tibia", "fibula")]

    def rafraichir(*etiq):
        nonlocal paires
        presents = set(np.unique(seg.etiquettes).tolist())
        for x in etiq:
            if x and x not in presents:
                d.pop(x, None)
        d.update(decrire(seg, [x for x in etiq if x and x in presents]))
        paires = E2.contacts(seg.etiquettes, seg.espacement)

    # 1) non-bone objects: homogeneous and dense inside, and no cavity to fill
    for e, x in d.items():
        if libre(e) and est_objet(x):
            plein, _ = E4.remplir(seg, [e])
            cavite = plein.sum() / max((seg.etiquettes == e).sum(), 1) - 1
            if cavite < P.CAVITE_MAX_OBJET:
                nommer(e, "objet", f"homogeneous inside ({x['hu_moyen']:.0f} HU, {x['frac_spongieux']:.0%} of voxels "
                                   f"< 600 HU) and without cavity ({cavite:+.0%}): phantom or object, not a bone")
    # 1 bis) front limb (humerus, radius, ulna, scapula, carpus, metacarpals, phalanges): before the rules of the hind
    #        limb, which then only apply to the bones that still have no name
    membre_thoracique(seg, d, paires, nommer, libre, journal)
    os_ = [e for e in d if noms.get(e) != "objet"]
    longs = [e for e in os_ if est_os_long(d[e])]
    v_max = max([d[e]["volume_mm3"] for e in longs], default=0.0)
    v_os_max = max([d[e]["volume_mm3"] for e in os_], default=0.0)
    grands = sorted([e for e in longs if d[e]["volume_mm3"] >= 0.25 * v_max], key=lambda e: -d[e]["volume_mm3"])
    tibias, femurs = [], []

    # 2) tibia: a thin parallel long bone (fibula) touches it
    for e in grands:
        if noms.get(e) not in ("", "tibia"):
            continue
        for f, s in voisins(paires, e).items():
            y = d.get(f)
            if (y and libre(f) and s >= 10 and y["allongement"] >= 6 and y["volume_mm3"] < 0.25 * d[e]["volume_mm3"]
                    and angle_axes(y["axes"][0], d[e]["axes"][0]) < 20 and recouvrement(d[e], y) >= 0.5):
                nommer(e, "tibia", f"long bone with a thin parallel long bone alongside (fibula, segment {f})")
                nommer(f, "fibula", f"thin long bone parallel to the tibia (elongation {y['allongement']:.1f})")
                tibias.append(e)
                break

    # 3) femur: a sphere (femoral head) in contact with a large neighbour (pelvis)
    for e in grands:
        if noms.get(e) not in ("", "femur"):
            continue
        cand = sorted(((s, f) for f, s in voisins(paires, e).items() if f in d and noms.get(f) not in ("objet", "tibia", "fibula")
                       and s >= 100 and d[f]["volume_mm3"] >= max(0.5 * d[e]["volume_mm3"], 0.25 * v_os_max)
                       and not est_os_long(d[f])), reverse=True)
        for s, f in cand[:2]:
            journal(f"  searching for the femoral head between segments {e} and {f} (contact {s:.0f} mm²)…")
            tete = tete_femorale(seg, e, f, journal, None if d[e]["tronque"] else d[e]["longueurs"][0])
            if tete:
                nommer(e, "femur", f"long bone with a spherical head (radius {tete['rayon_mm']} mm) in contact with the pelvis")
                if libre(f):
                    nommer(f, "bassin", "large bone in contact with the femoral head (acetabulum)")
                seg.reperes[f"tete_femorale#{e}"] = tete
                femurs.append(e)
                rafraichir(e, f)
                break

    # 4) stifle: the large bone in contact with the wide end of the tibia is the femur, and vice versa
    def apparier():
        for t in tibias:
            if any(noms.get(f) == "femur" for f in voisins(paires, t)):
                continue
            a, b = profil_sections(seg, t, d[t])
            large = d[t]["extremites"][int(b > a)]
            for f, s in sorted(voisins(paires, t).items(), key=lambda z: -z[1]):
                y = d.get(f)
                if (y and libre(f) and y["volume_mm3"] >= 0.3 * d[t]["volume_mm3"] and
                        np.linalg.norm(y["centre"] - large) < np.linalg.norm(y["centre"] - d[t]["extremites"][int(b <= a)])):
                    nommer(f, "femur", f"large bone in contact with the tibial plateau (stifle, segment {t})")
                    femurs.append(f)
                    break
        for fe in femurs:
            if any(noms.get(t) == "tibia" for t in voisins(paires, fe)):
                continue
            for t, s in sorted(voisins(paires, fe).items(), key=lambda z: -z[1]):
                if t in grands and libre(t):
                    nommer(t, "tibia", f"long bone in contact with the femur at the stifle (segment {fe})")
                    tibias.append(t)
                    break
    apparier()

    # 5) fibula stuck to the tibia (detected on slices)
    candidats = tibias or [e for e in grands[:1] if libre(e)]      # no tibia recognised: only the largest long bone
    for e in candidats:
        if any(noms.get(f) == "fibula" for f in voisins(paires, e)):
            continue
        fib = separer_fibula(seg, e, d[e], journal)
        if fib:
            if libre(e):
                nommer(e, "tibia", "long bone from which the fibula was separated (small parallel spot on the slices)")
                tibias.append(e)
            nommer(fib, "fibula", "small spot parallel to the tibia on the slices, extended by region growing")
            rafraichir(e, fib)
            break
    apparier()

    # 5 bis) an elongated segment that touches the leg is not a pure metatarsal (a metatarsal never touches the
    #        tibia): it is probably a talus fused to a ray of the foot -> finer splitting
    for e in [f for t in jambe_() for f, s in voisins(paires, t).items() if s >= 50]:
        if e in d and libre(e) and d[e]["allongement"] >= P.ALLONGEMENT_COMPACT and not est_objet(d[e]):
            morceaux = E2.raffiner(seg, e, journal)
            if len(morceaux) > 1:
                rafraichir(*morceaux)
                os_ += [x for x in morceaux if x not in os_]

    # 6) metatarsals: at least 3 long, thin, parallel and neighbouring bones
    mt = [e for e in os_ if libre(e) and d[e]["allongement"] >= 4.5 and d[e]["longueurs"][0] >= 40
          and d[e]["volume_mm3"] >= P.VOLUME_MIN_NOMME_MM3]
    groupe = []
    for e in mt:
        g = [f for f in mt if angle_axes(d[f]["axes"][0], d[e]["axes"][0]) < 25
             and np.linalg.norm(d[f]["centre"] - d[e]["centre"]) < 0.8 * d[e]["longueurs"][0]]
        if len(g) > len(groupe):
            groupe = g
    if len(groupe) >= 3:
        for e in groupe:
            nommer(e, "metatarses", f"thin long bone, parallel to {len(groupe) - 1} others (rays of the foot)")

    # 7) foot alone: the tibia is the large bone above the tarsus (at most 2 contacts away from the metatarsals)
    if not tibias and groupe:
        v_mt = np.mean([d[e]["volume_mm3"] for e in groupe])
        proches = {f for e in groupe for f in voisins(paires, e) if libre(f) and est_compact(d[f])}
        for e in sorted(os_, key=lambda z: -d[z]["volume_mm3"]):
            if libre(e) and d[e]["volume_mm3"] >= 2 * v_mt and not set(voisins(paires, e)) & set(groupe):
                if any(f in proches or set(voisins(paires, f)) & proches for f in voisins(paires, e)):
                    nommer(e, "tibia", "large bone above the tarsus (cut by the scan field)")
                    tibias.append(e)
                    break

    # 8) tarsus: compact bones linked to the distal end of the tibia (or of the fibula), up to the metatarsals
    jambe = [e for e in d if noms.get(e) in ("tibia", "fibula")]
    tarse, a_voir = [], [f for e in jambe for f, s in voisins(paires, e).items() if s >= 20]
    while a_voir:
        f = a_voir.pop()
        if f in tarse or f not in d or not libre(f) or not est_compact(d[f]) or d[f]["volume_mm3"] < P.VOLUME_MIN_NOMME_MM3:
            continue
        if any(noms.get(g) == "femur" for g in voisins(paires, f)):
            continue                                          # in contact with the femur: patella or fabella
        tarse.append(f)
        a_voir += [g for g, s in voisins(paires, f).items() if s >= 20]
    if tarse:
        contact_tibia = {f: sum(s for g, s in voisins(paires, f).items() if noms.get(g) == "tibia") for f in tarse}
        talus = max(tarse, key=lambda f: contact_tibia[f])
        if contact_tibia[talus] > 0:
            nommer(talus, "talus", "tarsal bone with the largest contact with the tibia (tarsocrural joint)")
        reste = [f for f in tarse if libre(f)]
        if len(reste) >= 1:
            L = {f: d[f]["longueurs"][0] for f in reste}
            calc = max(reste, key=lambda f: L[f])
            if L[calc] >= 1.4 * np.median([d[f]["longueurs"][0] for f in tarse]):
                nommer(calc, "calcaneus", f"longest tarsal bone ({L[calc]:.0f} mm: calcaneal tuberosity)")
        for f in tarse:
            if libre(f):
                nommer(f, "tarse", "compact bone of the tarsus (between tibia and metatarsals)")

    # 9) phalanges: beyond the metatarsals
    a_voir = [f for e in groupe for f in voisins(paires, e)]
    while a_voir:
        f = a_voir.pop()
        if f in d and libre(f) and d[f]["volume_mm3"] >= P.VOLUME_MIN_NOMME_MM3:
            nommer(f, "phalanges", "beyond the metatarsals (digits)")
            a_voir += list(voisins(paires, f))

    # 10) patella and fabellae: small compact bones in contact with the femur (other than tibia, fibula, pelvis)
    for fe in [e for e in d if noms.get(e) == "femur"]:
        petits = sorted([f for f, s in voisins(paires, fe).items() if f in d and libre(f) and s >= 5
                         and d[f]["allongement"] < 2.5 and 0.005 <= d[f]["volume_mm3"] / d[fe]["volume_mm3"] <= 0.1],
                        key=lambda f: -d[f]["volume_mm3"])
        if petits:
            nommer(petits[0], "patella", "small compact bone in contact with the femur (the largest)")
            for f in petits[1:]:
                nommer(f, "fabelles", "small compact bone in contact with the femur")

    # 10 bis) fabellae stuck to the femur: refinement of the femur; only the small compact pieces with little contact
    #         (c* < CSTAR_MAX_SESAMOIDE) become fabellae, any other piece is given back to the femur
    for fe in [e for e in d if base_nom(noms.get(e)) == "femur"]:
        v_fe = float((seg.etiquettes == fe).sum()) * seg.volume_voxel
        morceaux = E2.raffiner(seg, fe, lambda *a: None, finesse=3)
        if len(morceaux) < 2:
            continue
        paires_f = E2.contacts(seg.etiquettes, seg.espacement)
        dd = decrire(seg, morceaux[1:])
        for m in morceaux[1:]:
            x = dd.get(m)
            c = voisins(paires_f, m).get(fe, 0.0)
            if (x and x["volume_mm3"] < P.FRACTION_MAX_SESAMOIDE * v_fe and x["allongement"] < 2.5
                    and c / x["volume_mm3"] ** (2 / 3) < P.CSTAR_MAX_SESAMOIDE):
                nommer(m, "fabelles", f"small compact bone against the femur (contact {c:.0f} mm², c* = "
                                      f"{c / x['volume_mm3'] ** (2 / 3):.2f}): sesamoid of the gastrocnemius")
                journal(f"    fabella separated from the femur: {x['volume_mm3'] / 1000:.2f} cm³")
            else:
                seg.etiquettes[seg.etiquettes == m] = fe
        rafraichir(fe, *morceaux[1:])

    # 11) pelvis: large bones linked to the acetabulum by wide contacts
    a_voir = [e for e in d if noms.get(e) == "bassin"]
    while a_voir:
        e = a_voir.pop()
        for f, s in voisins(paires, e).items():
            if f in d and libre(f) and s >= 100 and not est_os_long(d[f]):
                nommer(f, "bassin", "connected to the pelvis by a large contact (hip bone, sacrum, vertebra)")
                a_voir.append(f)

    # 12) points of the user in a segment that contains several names: split
    for e, par_nom in points_par_etiquette(seg, points, lambda *a: None).items():
        if len(par_nom) >= 2:
            for f, n in separer_par_points(seg, e, par_nom, journal).items():
                nommer(f, n, "split and named by the user")

    # 12 bis) pieces detached from a named bone: given back to the bone they were cut from (c* ≥ 3), otherwise separate segment
    nettoyer_morceaux(seg, journal)

    # 13) two limbs: side suffix (LPS: increasing x = left of the patient)
    nommer_cotes(seg, journal)
    for k in [k for k in seg.reperes if k.startswith("tete_femorale#")]:
        n = seg.noms.get(int(k.split("#")[1]), "femur")
        seg.reperes["tete_femorale" + (n[len("femur"):] if n.startswith("femur") else "")] = seg.reperes.pop(k)
    for e in list(noms):
        if not (seg.etiquettes == e).any():
            del noms[e]
            raisons.pop(e, None)
    for e in d:
        noms.setdefault(e, "")
    resume = {}
    for e, n in noms.items():
        resume[n or "autre"] = resume.get(n or "autre", 0) + 1
    journal("  bones recognised: " + ", ".join(f"{P.NOMS_OS.get(n.split('_')[0], n)}{'' if '_' not in n else ' ' + P.COTES.get(n.split('_', 1)[1], n.split('_', 1)[1])}"
                                         f"{f' ×{c}' if c > 1 else ''}" for n, c in sorted(resume.items()) if n != "autre")
            + (f"; {resume['autre']} other unnamed segment(s)" if "autre" in resume else ""))
    return seg


def nettoyer_morceaux(seg, journal=print):
    """A named bone (apart from the groups: pelvis, metatarsals, phalanges) must be in one piece. Each detached
    piece (26-connected component other than the largest one) is given back to the neighbour it was cut from if it
    touches it over a whole section (c* ≥ RAPPORT_CONTACT_FUSION); otherwise it becomes an unnamed segment (a
    sesamoid, for example); a tiny piece goes to the neighbour with the largest contact."""
    groupes = {"bassin", "metatarses", "phalanges", "tarse", "carpe", "metacarpes", "objet", "autre", ""}
    vox = seg.volume_voxel
    for e, n in list(seg.noms.items()):
        if base_nom(n) in groupes:
            continue
        m = seg.etiquettes == e
        if not m.any():
            continue
        b = E2.boite_englobante(m)
        b = tuple(slice(max(s.start - 2, 0), s.stop + 2) for s in b)
        lab, k = ndi.label(m[b], np.ones((3, 3, 3), bool))
        if k < 2:
            continue
        taille = np.bincount(lab.ravel())
        taille[0] = 0
        principal = int(np.argmax(taille))
        bloc = seg.etiquettes[b]
        for c in range(1, k + 1):
            if c == principal:
                continue
            morceau = lab == c
            autour = ndi.binary_dilation(morceau, np.ones((3, 3, 3), bool)) & ~morceau
            voisins_ = {int(x): int(nb) for x, nb in zip(*np.unique(bloc[autour], return_counts=True)) if x and x != e}
            v = float(taille[c]) * vox
            aire = {x: nb * float(np.mean(seg.espacement[1:]) * seg.espacement[0]) for x, nb in voisins_.items()}
            cible = max(aire, key=aire.get) if aire else None
            if v < P.VOLUME_MIN_SEGMENT_MM3:
                if cible:
                    bloc[morceau] = cible
            elif cible and aire[cible] / v ** (2 / 3) >= P.RAPPORT_CONTACT_FUSION:
                bloc[morceau] = cible
                journal(f"    {v / 1000:.2f} cm³ detached from “{n}” given back to “{seg.noms.get(cible) or cible}” (c* = "
                        f"{aire[cible] / v ** (2 / 3):.1f})")
            else:
                nouvelle = seg.nouvelle_etiquette()
                bloc[morceau] = nouvelle
                seg.noms[nouvelle] = ""
                seg.raisons[nouvelle] = f"piece detached from “{n}” (sesamoid?)"
                journal(f"    {v / 1000:.2f} cm³ detached from “{n}”: separate segment ({nouvelle})")
        seg.etiquettes[b] = bloc


def nommer_cotes(seg, journal=print):
    """If there are two femurs, two tibias, two humeri or two radii (CT of both limbs), each bone of the limb receives
    _gauche (left) or _droit (right) according to its position (LPS frame of the scanner: +x = left of the patient; to be
    checked if the animal was not registered in the right position on the console)."""
    d = {e: n for e, n in seg.noms.items() if n}
    ancres = [e for e, n in d.items() if n in ("femur", "tibia", "humerus", "radius")]
    par_nom = {}
    for e in ancres:
        par_nom.setdefault(d[e], []).append(e)
    if not any(len(v) == 2 for v in par_nom.values()):
        return
    centres = {e: seg.vers_lps(np.argwhere(seg.etiquettes == e).mean(0))[0] for e in d}
    x_milieu = np.mean([centres[e][0] for e in ancres])
    membre = ("femur", "tibia", "fibula", "patella", "fabelles", "talus", "calcaneus", "tarse", "metatarses", "phalanges",
              "scapula", "humerus", "radius", "ulna", "carpe", "metacarpes")
    for e, n in d.items():
        if n in membre:
            seg.noms[e] = f"{n}_{'gauche' if centres[e][0] > x_milieu else 'droit'}"
    journal("  two limbs detected: sides assigned from the x coordinate (LPS), to be checked")
