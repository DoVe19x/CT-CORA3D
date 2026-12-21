"""
etape6_reperes.py: automatic anatomical landmarks on the segmented femur, tibia and radius (link CT → CORA 3D).

Role    : from the STL of a femur or tibia (scanner coordinates), build the frame of the bone (X lateral,
          Y proximal, Z caudal, as in CORA 3D), recognise the side (right / left, from the anatomy), check that
          the bone is complete (an end cut by the scan field makes the CORA method impossible), then place
          the landmarks used by CORA 3D, with the same definitions:
            tibia : intercondylar eminence, centres of the medial and lateral plateaus, cranial and caudal edges of the
                    medial plateau (slope), medial and lateral grooves of the cochlea, intermediate ridge (distal
                    centre), cranial and caudal edges of the distal joint surface, caudal points of the condyles,
                    malleoli, tuberosity; head and malleolus of the fibula if its STL exists;
            femur : centre of the head (sphere), tip of the greater trochanter, centre of the neck, distal and caudal
                    points of the condyles (common tangents), centres of the condyles (spheres), epicondyles, groove of
                    the trochlea (bottom, at the proximal and distal levels);
            radius (front limb, since 09/11/2026): joint surfaces found by CONTACT with the neighbouring bone
                    (radial head facing the humerus, carpal surface facing the carpus), mean plane of each one (the tip
                    of the styloid process is discarded), medial / lateral / cranial / caudal edges, midpoints of the
                    shaft; elbow frame (axis of the condyles of the humerus); angles MPRA, LDRA, CrPRA, CdDRA of
                    Kwon et al. 2022 (after Fox et al. 2006), procurvatum, 3D bowing and torsion of the forearm;
                    norms of six breeds.
Inputs  : resultats/<series>/femur.stl, tibia.stl, radius.stl (and fibula.stl, ulna.stl, humerus.stl, carpe.stl,
          reperes_auto.mrk.json if they exist; suffixes _gauche / _droit for a scan of both limbs).
Outputs : resultats/<series>/cora_<bone>.json (frame, side, completeness, landmarks in the frame of the bone and in the
          one of the scanner, centre line, checks) and cora_<bone>.png (landmarks on the three views).

Method (details in code_source/README.md): long axis by principal component analysis, then anatomical
frame refined in three passes (tibia: mechanical axis eminence → distal centre; femur: anatomical axis, midpoints of
the shaft at 1/3 and 1/2; X: caudal axis of the condyles). The landmarks are points of the surface: extremes in one
direction, common tangents (2D convex hull, like the ruler placed on the radiograph), fitted spheres
(robust least squares), joint regions obtained by region growing on the mesh (normals).

Usage:
    python etape6_reperes.py ../resultats/greyhound_hindlimb_hip_to_knee          # complete femur and tibia of the folder
    python etape6_reperes.py ../resultats/<series> --os tibia
"""
import argparse
import json
import sys
from datetime import datetime
from pathlib import Path

import numpy as np
import trimesh
from scipy.spatial import ConvexHull, cKDTree

import parametres as P

VERSION = "cora-reel-1"
NOMS = {
    "head_center": "centre of the femoral head", "gt_tip": "tip of the greater trochanter", "neck_base": "centre of the neck",
    "cond_med_dist": "distal point of the medial condyle", "cond_lat_dist": "distal point of the lateral condyle",
    "cond_med_caud": "caudal point of the medial condyle", "cond_lat_caud": "caudal point of the lateral condyle",
    "cond_med_center": "centre of the medial condyle", "cond_lat_center": "centre of the lateral condyle",
    "epi_med": "medial epicondyle", "epi_lat": "lateral epicondyle",
    "troch_prox": "bottom of the trochlear groove (proximal)", "troch_dist": "bottom of the trochlear groove (distal)",
    "eminence": "intercondylar eminence", "plat_med": "centre of the medial plateau", "plat_lat": "centre of the lateral plateau",
    "plat_cran": "cranial edge of the medial plateau", "plat_caud": "caudal edge of the medial plateau",
    "caud_med": "caudal point of the medial tibial condyle", "caud_lat": "caudal point of the lateral tibial condyle",
    "tuberosity": "tibial tuberosity", "groove_med": "medial groove of the cochlea", "groove_lat": "lateral groove of the cochlea",
    "distal_center": "intermediate ridge (distal centre)", "dist_cran": "cranial edge of the distal surface",
    "dist_caud": "caudal edge of the distal surface", "mall_med": "medial malleolus", "mall_lat": "lateral malleolus",
    "fib_head": "head of the fibula",
    "lt_tip": "lesser trochanter", "neck_base_lt": "base of the neck (level of the lesser trochanter)",
    "fem_axe_13": "anatomical axis (middle at 1/3)", "fem_axe_12": "anatomical axis (middle at 1/2)",
    "ant_med": "medial distal cranial prominence (antecochlear axis)",
    "ant_lat": "lateral distal cranial prominence (antecochlear axis)",
    "tib_shaft_prox": "centre of the shaft (proximal)", "tib_shaft_dist": "centre of the shaft (distal)",
    # radius (front limb)
    "rad_prox_center": "centre of the proximal joint surface (radial head)",
    "rad_head_med": "medial edge of the radial head", "rad_head_lat": "lateral edge of the radial head",
    "rad_head_cran": "cranial edge of the radial head", "rad_head_caud": "caudal edge of the radial head",
    "rad_dist_center": "centre of the distal joint surface (carpal)",
    "rad_dist_med": "medial edge of the carpal surface", "rad_dist_lat": "lateral edge of the carpal surface",
    "rad_dist_cran": "cranial edge of the carpal surface", "rad_dist_caud": "caudal edge of the carpal surface",
    "rad_styloid": "styloid process of the radius (medial)",
    "rad_shaft_20": "middle of the shaft at 20 %", "rad_shaft_25": "middle of the shaft at 25 %",
    "rad_shaft_40": "middle of the shaft at 40 %", "rad_shaft_50": "middle of the shaft at 50 %",
    "rad_shaft_60": "middle of the shaft at 60 %", "rad_shaft_75": "middle of the shaft at 75 %",
    "rad_shaft_80": "middle of the shaft at 80 %",
    "uln_olecranon": "tip of the olecranon (ulna)", "uln_styloid": "styloid process of the ulna (distal)",
    "uln_prox_center": "centre of the ulna at the level of the radial neck (caudal direction of the elbow)",
    "rad_dist_ml_med": "medial end of the long axis of the carpal surface",
    "rad_dist_ml_lat": "lateral end of the long axis of the carpal surface",
    "rad_prox_ml_med": "medial side of the radial head (proximal reference of the torsion)",
    "rad_prox_ml_lat": "lateral side of the radial head (proximal reference of the torsion)",
    "hum_cond_med": "medial side of the humeral condyle (elbow axis)",
    "hum_cond_lat": "lateral side of the humeral condyle (elbow axis)",
}
OBLIGATOIRES = {
    "femur": ["head_center", "gt_tip", "neck_base", "cond_med_dist", "cond_lat_dist", "cond_med_caud", "cond_lat_caud",
              "troch_dist", "epi_med", "epi_lat"],
    "tibia": ["eminence", "plat_med", "plat_lat", "plat_cran", "plat_caud", "groove_med", "groove_lat",
              "distal_center", "dist_cran", "dist_caud", "caud_med", "caud_lat", "mall_med", "mall_lat"],
    "radius": ["rad_prox_center", "rad_head_med", "rad_head_lat", "rad_head_cran", "rad_head_caud", "rad_dist_center",
               "rad_dist_med", "rad_dist_lat", "rad_dist_cran", "rad_dist_caud", "rad_shaft_20", "rad_shaft_25",
               "rad_shaft_40", "rad_shaft_60", "rad_shaft_75", "rad_shaft_80",
               # own frames of the elbow and carpus (measurement frames, torsion): without the ulna, no planning
               "rad_prox_ml_med", "rad_prox_ml_lat", "rad_dist_ml_med", "rad_dist_ml_lat"],
}


def unitaire(v):
    v = np.asarray(v, float)
    n = np.linalg.norm(v)
    return v / n if n > 0 else v


# =============================================================================== geometric tools
def ajuster_sphere(p):
    """Least squares sphere (algebraic): centre, radius, root mean square error (mm)."""
    A = np.column_stack([2 * p, np.ones(len(p))])
    b = (p ** 2).sum(1)
    x, *_ = np.linalg.lstsq(A, b, rcond=None)
    c = x[:3]
    r = float(np.sqrt(max(x[3] + c @ c, 1e-9)))
    return c, r, float(np.sqrt(np.mean((np.linalg.norm(p - c, axis=1) - r) ** 2)))


def sphere_robuste(p, n=None, rayons=(4.0, 30.0), essais=400, tol=0.6, graine=0):
    """Sphere by RANSAC (4 points), refined on the points less than `tol` mm from the surface. If the normals are
    given, only the points whose normal points away from the centre count (convex surface seen from outside)."""
    rng = np.random.default_rng(graine)
    meilleur = (None, 0.0, np.inf, np.zeros(len(p), bool))
    if len(p) < 20:
        return meilleur
    for _ in range(essais):
        i = rng.choice(len(p), 4, replace=False)
        try:
            c, r, _ = ajuster_sphere(p[i])
        except np.linalg.LinAlgError:
            continue
        if not rayons[0] <= r <= rayons[1]:
            continue
        d = np.abs(np.linalg.norm(p - c, axis=1) - r)
        ok = d < tol
        if n is not None:
            ok &= ((p - c) * n).sum(1) > 0.5 * r
        if ok.sum() > meilleur[3].sum():
            meilleur = (c, r, 0.0, ok)
    c, r, _, ok = meilleur
    for _ in range(3):                                   # refinement on the close points
        if c is None or ok.sum() < 10:
            break
        c, r, rms = ajuster_sphere(p[ok])
        d = np.abs(np.linalg.norm(p - c, axis=1) - r)
        ok = d < tol
        if n is not None:
            ok &= ((p - c) * n).sum(1) > 0.5 * r
        meilleur = (c, r, rms, ok)
    return meilleur


def enveloppe_tangente(q, cote_med, cote_lat):
    """Common tangent (ruler placed on two bumps): edge of the 2D convex hull of q that spans the hollow
    between the two groups of points (masks cote_med / cote_lat). q is oriented so that the ruler is “at the bottom”
    (small q[:, 1]). Returns the indices (i_med, i_lat) or None."""
    if cote_med.sum() < 3 or cote_lat.sum() < 3:
        return None
    h = ConvexHull(q)
    meilleur = None
    for a, b in h.simplices:
        if cote_med[a] and cote_lat[b] or cote_med[b] and cote_lat[a]:
            e = q[b] - q[a]
            nrm = np.array([e[1], -e[0]])                # normal of the edge; the bottom edge is kept
            ctr = q.mean(0)
            if nrm @ (q[a] - ctr) < 0:
                nrm = -nrm
            if nrm[1] < 0 and (meilleur is None or nrm[1] < meilleur[2]):
                meilleur = (a, b, nrm[1] / np.linalg.norm(nrm))
    if meilleur is None:
        return None
    a, b = meilleur[:2]
    return (a, b) if cote_med[a] else (b, a)


def region_connexe(voisins, depart, admis):
    """Region growing on the mesh: accepted vertices linked to the starting vertex."""
    vu = np.zeros(len(admis), bool)
    if not admis[depart]:
        return vu
    pile = [int(depart)]
    vu[depart] = True
    while pile:
        i = pile.pop()
        for j in voisins[i]:
            if admis[j] and not vu[j]:
                vu[j] = True
                pile.append(j)
    return vu


def section(m, origine, normale):
    """Points where the mesh meets a plane (segments of the section, ends stacked)."""
    seg = trimesh.intersections.mesh_plane(m, normale, origine)
    return seg.reshape(-1, 3) if len(seg) else np.zeros((0, 3))


# =============================================================================== completeness
def extremites_coupees(v, faces, normales_faces, aires, axe, longueur, bords=None):
    """Ends cut by the scan field. 1) If step 4 noted the borders of the volume touched by the bone
    (rapport.json, “bords_volume”): an end is cut if vertices of its extreme tenth are less than
    1.5 mm from one of these planes. 2) Otherwise (STL alone): a cut end carries a “lid”, a flat face
    perpendicular to an axis of the scanner (normals within 2°, coplanar within 0.3 mm) of more than
    P.CORA_COUVERCLE_MIN_MM2; no natural bone surface measured has that much (≤ 47 mm² on the greyhound)."""
    tv = (v - v.mean(0)) @ axe
    tf = (v[faces].mean(1) - v.mean(0)) @ axe
    out = {}
    for nom, mv, mf in (("haut", tv > tv.max() - 0.1 * longueur, tf > tf.max() - 0.1 * longueur),
                        ("bas", tv < tv.min() + 0.1 * longueur, tf < tf.min() + 0.1 * longueur)):
        if bords is not None:
            touche = [b for b in bords if (np.abs((v[mv] - np.array(b["point"])) @ np.array(b["normale"])) < 1.5).any()]
            out[nom] = {"coupe": bool(touche), "methode": "edges of the volume (step 4)",
                        "bords": [f"{b['axe']} {b['cote']}" for b in touche]}
            continue
        aire_max, direction = 0.0, None
        for k in range(3):
            for sgn in (1, -1):
                e = np.zeros(3)
                e[k] = sgn
                ok = mf & (normales_faces @ e > np.cos(np.radians(2)))
                if not ok.any():
                    continue
                pos = v[faces[ok]].mean(1) @ e
                a_ok = aires[ok]
                for p0 in np.unique(np.round(pos, 1)):
                    aire = float(a_ok[np.abs(pos - p0) < 0.3].sum())
                    if aire > aire_max:
                        aire_max, direction = aire, ("LR", "PA", "IS")[k]
        out[nom] = {"coupe": aire_max > P.CORA_COUVERCLE_MIN_MM2, "methode": "flat cap (STL alone)",
                    "aire_plane_mm2": round(aire_max, 1), "axe_scanner": direction}
    return out


# =============================================================================== frame of the bone
class Os:
    """Mesh of a bone expressed in a current frame (R rows = X, Y, Z; origin o): p_bone = R (p − o)."""

    def __init__(self, m):
        self.m = m
        self.v0 = np.asarray(m.vertices, float)
        self.n0 = np.asarray(m.vertex_normals, float)
        self.voisins = [np.asarray(x) for x in m.vertex_neighbors]
        self.R, self.o = np.eye(3), self.v0.mean(0)
        self.maj()

    def maj(self):
        self.v = (self.v0 - self.o) @ self.R.T
        self.n = self.n0 @ self.R.T
        self.L = float(np.ptp(self.v[:, 1]))
        self.ytop, self.ybot = float(self.v[:, 1].max()), float(self.v[:, 1].min())

    def poser(self, x, y, o=None):
        """New frame: Y given, X made orthogonal, Z = X × Y (right-handed frame)."""
        y = unitaire(y)
        x = unitaire(x - (x @ y) * y)
        z = np.cross(x, y)
        self.R = np.vstack([x, y, z])
        if o is not None:
            self.o = np.asarray(o, float)
        self.maj()

    def vers_scanner(self, p):
        return np.asarray(p) @ self.R + self.o

    def depuis_scanner(self, p):
        return (np.asarray(p) - self.o) @ self.R.T

    def tranche(self, y0, y1):
        return (self.v[:, 1] >= y0) & (self.v[:, 1] <= y1)

    def milieu_diaphyse(self, y):
        """Midpoint of the shaft at height y, like diaphysisMidpoint() of CORA 3D: midpoints of the medial /
        lateral (x) and cranial / caudal (z) edges of the section."""
        s = section(self.m, self.vers_scanner([0, y, 0]), self.R[1])
        if len(s) < 6:
            return None
        q = self.depuis_scanner(s)
        return np.array([(q[:, 0].min() + q[:, 0].max()) / 2, y, (q[:, 2].min() + q[:, 2].max()) / 2])

    def section_remplie(self, y, pas=0.25):
        """FILLED transverse section at height y, in the plane (x, z) of the current frame: (2D mask [z, x],
        corner (x0, z0), step). Even-odd rule row by row on the segments of the section: a section of the mesh
        only has its outline; it must be filled to see the hollows (notch) and the projections (crest)."""
        seg = trimesh.intersections.mesh_plane(self.m, self.R[1], self.vers_scanner([0, y, 0]))
        if not len(seg):
            return None
        q = self.depuis_scanner(seg.reshape(-1, 3)).reshape(-1, 2, 3)[:, :, [0, 2]]
        lo = q.reshape(-1, 2).min(0) - 1
        n = np.ceil((q.reshape(-1, 2).max(0) + 1 - lo) / pas).astype(int)
        M = np.zeros((n[1], n[0]), bool)
        a, b = q[:, 0], q[:, 1]
        for j in range(n[1]):
            zz = lo[1] + (j + 0.5) * pas
            c = (a[:, 1] > zz) != (b[:, 1] > zz)
            if not c.any():
                continue
            t = (zz - a[c, 1]) / (b[c, 1] - a[c, 1])
            x = np.sort(a[c, 0] + t * (b[c, 0] - a[c, 0]))
            for x0, x1 in zip(x[::2], x[1::2]):
                M[j, max(int((x0 - lo[0]) / pas), 0):max(int((x1 - lo[0]) / pas), 0)] = True
        return M, lo, pas

    def ligne_centrale(self, pas=2.0):
        out = []
        for y in np.arange(self.ybot + 1.0, self.ytop - 1.0, pas):
            c = self.milieu_diaphyse(y)
            if c is not None:
                out.append([round(float(y), 3), round(float(c[0]), 3), round(float(c[2]), 3)])
        return out


def axe_long(v):
    c = v.mean(0)
    _, s, vt = np.linalg.svd(v - c, full_matrices=False)
    return c, vt


# =============================================================================== femur
def tete_femorale(O, tete_scanner=None):
    """Centre of the head: robust sphere on the proximal end; if the segmentation found it (landmark
    tete_femorale), its centre is the starting point."""
    sel = O.tranche(O.ytop - 0.2 * O.L, O.ytop)
    p, n = O.v[sel], O.n[sel]
    if tete_scanner is not None:
        c0 = O.depuis_scanner(tete_scanner)
        proche = np.linalg.norm(p - c0, axis=1) < 0.12 * O.L
        p, n = p[proche], n[proche]
    c, r, rms, ok = sphere_robuste(p, n, rayons=(0.025 * O.L, 0.09 * O.L))
    return c, r, rms, int(ok.sum())


def condyles_femur(O, xc):
    """Spheres of the medial and lateral condyles: distal and caudal surfaces on each side of the notch."""
    out = {}
    for cote, s in (("med", -1), ("lat", 1)):
        sel = O.tranche(O.ybot, O.ybot + 0.12 * O.L) & (s * (O.v[:, 0] - xc) > 1.0)
        sel &= (O.n[:, 1] < 0.3) & (O.n[:, 2] > -0.3)    # distal and caudal surfaces (not the cranial trochlea)
        c, r, rms, ok = sphere_robuste(O.v[sel], O.n[sel], rayons=(0.02 * O.L, 0.08 * O.L), tol=0.5)
        out[cote] = (c, r, rms)
    return out


def reperes_femur(O, tete, col=True, r_tete=None):
    v = O.v
    L, yb = O.L, O.ybot
    R = {"head_center": tete}
    # greater trochanter: most proximal point of the lateral side (x > axis)
    haut = O.tranche(O.ytop - 0.15 * L, O.ytop)
    xa = O.milieu_diaphyse(O.ytop - L / 3)[0]
    lat = haut & (v[:, 0] > xa + 0.02 * L)
    R["gt_tip"] = v[lat][np.argmax(v[lat, 1])]
    # intercondylar notch: middle in x of the distal part
    dist = O.tranche(yb, yb + 0.12 * L)
    xc = (np.percentile(v[dist, 0], 2) + np.percentile(v[dist, 0], 98)) / 2
    Wc = np.percentile(v[dist, 0], 98) - np.percentile(v[dist, 0], 2)          # width of the condyles
    cond = condyles_femur(O, xc)
    for cote in ("med", "lat"):
        if cond[cote][0] is not None:
            R[f"cond_{cote}_center"] = cond[cote][0]
    # distal points: common tangent under the condyles (front view), on all the distal points of each side of
    # the notch (a fabella, always more proximal, cannot touch this ruler)
    med, lat = dist & (v[:, 0] < xc), dist & (v[:, 0] > xc)
    idx = np.flatnonzero(med | lat)
    t = enveloppe_tangente(v[idx][:, [0, 1]], med[idx], lat[idx])
    R["cond_med_dist"], R["cond_lat_dist"] = v[idx[t[0]]], v[idx[t[1]]]
    # caudal points: common tangent behind the condyles (axial view), below the level of the centres of the condyles
    # + half a radius: a fabella that is still attached (caudoproximal) or an osteophyte is thus excluded
    centres = [cond[c] for c in ("med", "lat") if cond[c][0] is not None]
    y_lim = (np.mean([c[0][1] for c in centres]) + 0.5 * np.mean([c[1] for c in centres])) if centres else yb + 0.1 * L
    bas = v[:, 1] < y_lim
    idx = np.flatnonzero((med | lat) & bas)
    t = enveloppe_tangente(np.column_stack([v[idx, 0], -v[idx, 2]]), med[idx], lat[idx])
    R["cond_med_caud"], R["cond_lat_caud"] = v[idx[t[0]]], v[idx[t[1]]]
    # epicondyles: extreme points in x at the level of the centres of the condyles
    yc = np.mean([cond[c][0][1] for c in ("med", "lat") if cond[c][0] is not None]) if any(cond[c][0] is not None for c in cond) else yb + 0.06 * L
    bande = O.tranche(yc - 0.04 * L, yc + 0.04 * L)
    R["epi_med"] = v[bande][np.argmin(v[bande, 0])]
    R["epi_lat"] = v[bande][np.argmax(v[bande, 0])]
    # trochlea: bottom of the groove. At each level, cranial profile z_min(x): two ridges (small z) and, between them,
    # the groove. The point kept is the one with the largest “depth” (descent to the lowest ridge on each side,
    # within a radius of 12 mm).
    fonds = []
    for y in np.arange(yc - 2.0, yc + 0.2 * L, 1.0):
        sl = O.tranche(y - 0.6, y + 0.6)
        s_ = sl & (v[:, 2] < np.median(v[sl, 2])) if sl.sum() > 30 else sl
        if s_.sum() < 30:
            continue
        x, z = v[s_, 0], v[s_, 2]
        bins = np.arange(x.min(), x.max() + 0.75, 0.75)
        k = np.digitize(x, bins)
        prof = np.array([z[k == i].min() if (k == i).any() else np.nan for i in range(1, len(bins))])
        xm = (bins[:-1] + bins[1:]) / 2
        ok = ~np.isnan(prof)
        if ok.sum() < 10:
            continue
        xm, prof = xm[ok], np.convolve(prof[ok], np.ones(3) / 3, mode="same")
        # only the cranial face of the trochlea (less than 8 mm from its most cranial point) and close to the middle
        # of the condyles: otherwise a medial or lateral edge of the bone, more caudal, would pass for a “groove”
        face = prof < prof.min() + 8.0
        meilleur = (0.0, None)
        for i in range(2, len(xm) - 2):
            if not face[i] or abs(xm[i] - xc) > 0.3 * Wc:
                continue
            g = (xm < xm[i]) & (xm > xm[i] - 12) & face
            d_ = (xm > xm[i]) & (xm < xm[i] + 12) & face
            if not g.any() or not d_.any():
                continue
            prof_ = min(prof[i] - prof[g].min(), prof[i] - prof[d_].min())
            if prof_ > meilleur[0]:
                meilleur = (prof_, i)
        if meilleur[1] is not None:
            i = meilleur[1]
            fonds.append((y, xm[i], prof[i], meilleur[0]))
    fonds = np.array(fonds)
    nets = fonds[fonds[:, 3] > 1.0] if len(fonds) else fonds
    if len(nets):
        # tracking: starts at the level of the condyles and goes up as long as the groove stays clear and continuous (≤ 3 mm per mm)
        j0 = int(np.argmin(np.abs(nets[:, 0] - yc)))
        garde = [j0]
        for j in range(j0 + 1, len(nets)):
            if nets[j, 0] - nets[garde[-1], 0] > 2.5 or abs(nets[j, 1] - nets[garde[-1], 1]) > 3.0:
                break
            garde.append(j)
        nets = nets[min(garde):max(garde) + 1] if len(garde) > 1 else nets[[j0]]
        # distal bottom: at the level of the centres of the condyles; proximal bottom: last level where the groove is clear
        j = 0
        R["troch_dist"] = point_surface(O, nets[j, 1], nets[j, 0], nets[j, 2])
        R["troch_prox"] = point_surface(O, nets[-1, 1], nets[-1, 0], nets[-1, 2])
        R["_sillon"] = nets
    # neck: centre of the narrowest section between the head and the shaft
    if col:
        rt = r_tete or 0.05 * L
        R["neck_base"] = centre_col(O, tete, rt)
        lt = petit_trochanter(O, tete, rt)
        if lt is not None:
            R["lt_tip"], R["neck_base_lt"] = lt
    m13, m12 = O.milieu_diaphyse(O.ytop - L / 3), O.milieu_diaphyse(O.ytop - L / 2)
    if m13 is not None and m12 is not None:
        R["fem_axe_13"], R["fem_axe_12"] = m13, m12
    return R, cond


def petit_trochanter(O, tete, r_tete):
    """Lesser trochanter = largest caudomedial projection under the head (between 1.4 head radius and 18 % of the length
    lower); base of the neck (Al Aiyan 2021) = middle of the transverse section at this level (medial / lateral and
    cranial / caudal edges, as on a CT slice). Returns (tip of the lesser trochanter, base of the neck) or None."""
    v, best = O.v, None
    for y in np.arange(tete[1] - 1.4 * r_tete - 0.18 * O.L, tete[1] - 1.4 * r_tete, 1.0):
        c = O.milieu_diaphyse(y)
        b = O.tranche(y - 0.5, y + 0.5)
        if c is None or not b.any():
            continue
        p = (v[b][:, [0, 2]] - c[[0, 2]]) @ np.array([-1.0, 1.0]) / np.sqrt(2)      # caudomedial direction
        if best is None or p.max() > best[0]:
            best = (p.max(), y, v[b][int(np.argmax(p))])
    if best is None:
        return None
    base = O.milieu_diaphyse(best[1])
    return (best[2], base) if base is not None else None


def point_surface(O, x, y, z):
    """Vertex of the mesh closest to the point (x, y, z)."""
    return O.v[cKDTree(O.v).query([x, y, z])[1]]


def centre_col(O, tete, r_tete):
    """Axis of the neck (Dudley 2006: centre of the head → centre of the neck). The neck starts from the head like a
    cylinder: in a shell of 1.1 to 1.6 head radius around the centre, the surface outside the sphere of the head is the
    one of the neck, and its centroid lies on the axis of the neck. “neck_base” is placed on this axis 1.5 radius away
    from the centre. Validation on the femur of the model: axis within 2° of the true axis, anteversion 27.1° for 29.7°."""
    d = np.linalg.norm(O.v - tete, axis=1)
    coque = (d > 1.1 * r_tete) & (d < 1.6 * r_tete) & (np.abs(d - r_tete) > 1.0)
    if coque.sum() < 20:
        return None
    axe = unitaire(O.v[coque].mean(0) - tete)
    return tete + 1.5 * r_tete * axe


def cotes_femur(O, tete):
    """Medial = side of the head; caudal = side of the intercondylar notch: on the filled sections just
    above the distal end, it is the largest hollow between the section and its convex hull (between the
    two condyles)."""
    from scipy import ndimage as ndi
    dirs = []
    for f in (0.04, 0.06, 0.08):
        r = O.section_remplie(O.ybot + f * O.L)
        if r is None:
            continue
        M, lo, pas = r
        jj, ii = np.nonzero(M)
        pts = np.column_stack([ii, jj]).astype(float)
        h = ConvexHull(pts)
        J, I = np.mgrid[0:M.shape[0], 0:M.shape[1]]
        g = np.column_stack([I.ravel(), J.ravel()]).astype(float)
        dans = np.all(h.equations[:, :2] @ g.T + h.equations[:, 2:3] <= 1e-9, axis=0).reshape(M.shape)
        creux, nb = ndi.label(dans & ~M)
        if not nb:
            continue
        tailles = ndi.sum(np.ones_like(creux), creux, range(1, nb + 1))
        k = int(np.argmax(tailles)) + 1
        cj, ci = ndi.center_of_mass(creux == k)
        dirs.append(unitaire(np.array([ci - pts[:, 0].mean(), cj - pts[:, 1].mean()])))
    caudal2 = unitaire(np.sum(dirs, axis=0)) if dirs else np.array([0.0, 1.0])
    axe_c = O.milieu_diaphyse(tete[1] - 0.15 * O.L)
    medial2 = unitaire(np.array([tete[0], tete[2]]) - np.array([axe_c[0], axe_c[2]]))
    return medial2, caudal2


# =============================================================================== tibia
def plan_plateau(O):
    s = O.tranche(O.ytop - 0.08 * O.L, O.ytop) & (O.n[:, 1] > 0.6)
    c = O.v[s].mean(0)
    _, _, vt = np.linalg.svd(O.v[s] - c)
    nrm = vt[2] * np.sign(vt[2][1])
    return c, nrm


def reperes_tibia(O, fib=None):
    v, n, L, yt, yb = O.v, O.n, O.L, O.ytop, O.ybot
    R = {}
    prox = O.tranche(yt - 0.12 * L, yt)
    # centre of the plateau (middle in x of the proximal end)
    hautes = O.tranche(yt - 0.06 * L, yt)
    xc = (np.percentile(v[hautes, 0], 2) + np.percentile(v[hautes, 0], 98)) / 2
    W = np.percentile(v[hautes, 0], 98) - np.percentile(v[hautes, 0], 2)
    zc = (np.percentile(v[hautes, 2], 5) + np.percentile(v[hautes, 2], 95)) / 2
    # eminence: middle of the tips of the medial and lateral intercondylar tubercles
    bande = hautes & (np.abs(v[:, 0] - xc) < 0.2 * W) & (np.abs(v[:, 2] - zc) < 0.25 * W)
    pts = v[bande]
    med = pts[pts[:, 0] <= xc]
    lat = pts[pts[:, 0] > xc]
    tm = med[np.argmax(med[:, 1])] if len(med) else pts[np.argmax(pts[:, 1])]
    tl = lat[np.argmax(lat[:, 1])] if len(lat) else tm
    R["eminence"] = (tm + tl) / 2
    R["eminence"][1] = max(tm[1], tl[1])
    # plateaus: joint regions (normals close to the one of the plateau) linked to the centre of each condyle
    _, npl = plan_plateau(O)
    admis = prox & (n @ npl > np.cos(np.radians(40))) & (np.abs(v[:, 0] - xc) > 0.1 * W)
    for cote, s in (("med", -1), ("lat", 1)):
        cible = np.array([xc + s * 0.27 * W, yt, zc])
        cand = np.flatnonzero(admis & (s * (v[:, 0] - xc) > 0))
        if not len(cand):
            continue
        dep = cand[np.argmin(np.linalg.norm(v[cand][:, [0, 2]] - cible[[0, 2]], axis=1) - 0.2 * v[cand, 1])]
        reg = region_connexe(O.voisins, dep, admis & (s * (v[:, 0] - xc) > 0))
        p = v[reg]
        ctr = p.mean(0)
        R[f"plat_{cote}"] = v[np.flatnonzero(reg)[np.argmin(np.linalg.norm(p[:, [0, 2]] - ctr[[0, 2]], axis=1))]]
        if cote == "med":
            # cranial and caudal edges of the medial plateau, in a central band in x (side view)
            xm = R["plat_med"][0]
            b = reg & (np.abs(v[:, 0] - xm) < 0.06 * W)
            if b.sum() < 4:
                b = reg
            q = v[b]
            R["plat_cran"], R["plat_caud"] = q[np.argmin(q[:, 2])], q[np.argmax(q[:, 2])]
    # caudal points of the tibial condyles: common tangent behind the proximal end (popliteal notch);
    # if the caudal edge is convex (no notch), most caudal point around each condyle
    sel = prox & (v[:, 2] > zc)
    idx = np.flatnonzero(sel)
    q = np.column_stack([v[idx, 0], -v[idx, 2]])
    t = enveloppe_tangente(q, v[idx, 0] < xc - 0.1 * W, v[idx, 0] > xc + 0.1 * W)
    if t:
        R["caud_med"], R["caud_lat"] = v[idx[t[0]]], v[idx[t[1]]]
    else:
        for cote in ("med", "lat"):
            xx = R.get(f"plat_{cote}", [xc + (0.27 if cote == "lat" else -0.27) * W])[0]
            b = prox & (np.abs(v[:, 0] - xx) < 0.08 * W)
            if b.any():
                R[f"caud_{cote}"] = v[b][np.argmax(v[b, 2])]
    # tuberosity: most cranial point of the proximal end
    R["tuberosity"] = v[prox][np.argmin(v[prox, 2])]
    # distal joint surface (cochlea). It is concave from front to back: on a frontal radiograph, the
    # beam is tangent to its deepest part. The visible line is therefore the UPPER envelope (max y per x) of
    # the surface facing distally: two grooves (peaks towards proximal) separated by the intermediate ridge (dip).
    dist = O.tranche(yb, yb + 0.1 * L)
    basses = O.tranche(yb, yb + 0.05 * L)
    Wd = np.percentile(v[basses, 0], 98) - np.percentile(v[basses, 0], 2)
    art0 = dist & (n[:, 1] < -0.5)
    # start: deepest (most proximal) point of the surface facing distally, in the central half
    xd0 = (np.percentile(v[basses, 0], 2) + np.percentile(v[basses, 0], 98)) / 2
    cen = art0 & (np.abs(v[:, 0] - xd0) < 0.3 * Wd)
    dep = np.flatnonzero(cen)[np.argmax(v[cen, 1])]
    reg_art = region_connexe(O.voisins, dep, art0)
    x_dep = v[dep, 0]

    def profil(sel):
        x, y = v[sel, 0], v[sel, 1]
        bins = np.arange(x.min(), x.max() + 0.75, 0.75)
        k = np.digitize(x, bins)
        xm = (bins[:-1] + bins[1:]) / 2
        p = np.array([y[k == i].max() if (k == i).any() else np.nan for i in range(1, len(bins))])
        ok = ~np.isnan(p)
        return xm[ok], np.convolve(p[ok], np.ones(3) / 3, mode="same")

    def sillons(xm, p):
        """Two peaks (grooves) separated by a dip (ridge) of at least 0.5 mm, 25 to 85 % of the width apart;
        the highest pair is kept. Otherwise: maximum on each side of the starting point, without a clear ridge."""
        pics = [i for i in range(1, len(p) - 1) if p[i] >= p[i - 1] and p[i] >= p[i + 1] and abs(xm[i] - x_dep) < 0.55 * Wd]
        best = None
        for ia in pics:
            for ib in pics:
                if xm[ib] - xm[ia] < 0.25 * Wd or xm[ib] - xm[ia] > 0.85 * Wd:
                    continue
                ic = ia + 1 + int(np.argmin(p[ia + 1:ib]))
                if p[ic] > min(p[ia], p[ib]) - 0.5:
                    continue
                score = p[ia] + p[ib]
                if best is None or score > best[0]:
                    best = (score, ia, ib, ic)
        if best:
            return best[1], best[2], best[3], True
        g, d_ = xm < x_dep, xm >= x_dep
        if g.sum() < 1 or d_.sum() < 1:
            return None
        ia, ib = np.flatnonzero(g)[np.argmax(p[g])], np.flatnonzero(d_)[np.argmax(p[d_])]
        return ia, ib, None, False

    zmid, prof_cc, trouve = None, None, None
    for passe in range(2):
        sel = reg_art if zmid is None else reg_art & (np.abs(v[:, 2] - zmid) < max(2.0, 0.2 * prof_cc))
        if sel.sum() < 10:
            break
        xm, p = profil(sel)
        r_ = sillons(xm, p)
        if r_ is None:
            break
        ia, ib, ic, creux = r_
        x_cen = xm[ic] if creux else (xm[ia] + xm[ib]) / 2       # clear ridge (IMAIOS) or middle of the grooves
        bande = reg_art & (np.abs(v[:, 0] - x_cen) < 0.08 * Wd)
        q = v[bande] if bande.sum() > 3 else v[reg_art]
        cran, caud = q[np.argmin(q[:, 2])], q[np.argmax(q[:, 2])]
        zmid, prof_cc = (cran[2] + caud[2]) / 2, caud[2] - cran[2]
        trouve = (xm[ia], xm[ib], x_cen, creux, cran, caud)
    if trouve:
        xa, xb, x_cen, creux, cran, caud = trouve

        def pt_haut(xx):
            b_ = reg_art & (np.abs(v[:, 0] - xx) < 0.6) & (np.abs(v[:, 2] - zmid) < max(2.0, 0.2 * prof_cc))
            if not b_.any():
                b_ = reg_art & (np.abs(v[:, 0] - xx) < 0.6)
            q_ = v[b_]
            return q_[np.argmax(q_[:, 1])] if len(q_) else None
        R["groove_med"], R["groove_lat"] = pt_haut(xa), pt_haut(xb)
        R["dist_cran"], R["dist_caud"] = cran, caud
        R["distal_center"] = pt_haut(x_cen)
        R["_cochlee"] = {"crete_nette": bool(creux)}
    # antecochlear axis (Brühschwein 2023, tibial torsion in 3D): common tangent to the two cranial bone
    # projections, medial and lateral, located just above the cochlea (proximal to the joint space)
    if "dist_cran" in R:
        y0 = R["dist_cran"][1]
        zone = O.tranche(y0, y0 + 0.07 * L)
        xc_d = R.get("distal_center", R["dist_cran"])[0]
        idx = np.flatnonzero(zone)
        if len(idx) > 20:
            g_ = (v[idx, 0] < xc_d - 0.15 * Wd) & (v[idx, 0] > xc_d - 0.45 * Wd)
            d_ = (v[idx, 0] > xc_d + 0.15 * Wd) & (v[idx, 0] < xc_d + 0.45 * Wd)
            t_ = enveloppe_tangente(v[idx][:, [0, 2]], g_, d_)
            if t_:
                R["ant_med"], R["ant_lat"] = v[idx[t_[0]]], v[idx[t_[1]]]
            elif g_.any() and d_.any():                  # convex cranial edge (no dip): most cranial point
                R["ant_med"] = v[idx[g_]][int(np.argmin(v[idx[g_], 2]))]      # of each third, medial and lateral
                R["ant_lat"] = v[idx[d_]][int(np.argmin(v[idx[d_], 2]))]
    # centres of the shaft at 25 % and 75 % of the length: long axis of the tibial torsion (Brühschwein 2023)
    for nom_, f_ in (("tib_shaft_prox", 0.25), ("tib_shaft_dist", 0.75)):
        c_ = O.milieu_diaphyse(yt - f_ * L)
        if c_ is not None:
            R[nom_] = c_
    # malleoli: extreme points in x of the distal end (the lateral one belongs to the fibula)
    R["mall_med"] = v[basses][np.argmin(v[basses, 0])]
    R["mall_lat"] = v[basses][np.argmax(v[basses, 0])]
    if fib is not None:
        fb = fib[fib[:, 1] < yb + 0.05 * L]
        if len(fb):
            R["mall_lat"] = fb[np.argmax(fb[:, 0])]
        R["fib_head"] = fib[np.argmax(fib[:, 1])]
    return R


def cotes_tibia(O, fib=None):
    """Cranial = side of the tibial crest: on the filled sections of the proximal quarter (below the condyles), point
    furthest from the centre. Lateral = perpendicular, on the side of the fibula (caudolateral in dogs); without a
    fibula, opposite the medial malleolus (medial distal projection)."""
    yt, L = O.ytop, O.L
    dirs = []
    for f in (0.14, 0.18, 0.22):
        r = O.section_remplie(yt - f * L)
        if r is None:
            continue
        M, lo, pas = r
        jj, ii = np.nonzero(M)
        p = np.column_stack([ii, jj]).astype(float)
        d = p - p.mean(0)
        loin = d[np.linalg.norm(d, axis=1) > np.percentile(np.linalg.norm(d, axis=1), 97)]
        dirs.append(unitaire(loin.mean(0)))
    cranial2 = unitaire(np.sum(dirs, axis=0))
    perp = np.array([-cranial2[1], cranial2[0]])
    axe = O.milieu_diaphyse(yt - 0.5 * L)
    if fib is not None and len(fib):
        f = fib.mean(0)
        sgn = np.sign(perp @ np.array([f[0] - axe[0], f[2] - axe[2]]))
        raison_lat = "fibula side"
    else:
        basses = O.tranche(O.ybot, O.ybot + 0.03 * L)
        p = O.v[basses][np.argmin(O.v[basses, 1])]
        c = O.milieu_diaphyse(O.ybot + 0.08 * L)
        sgn = -np.sign(perp @ np.array([p[0] - c[0], p[2] - c[2]]))
        raison_lat = "opposite to the medial malleolus (no fibula: to be checked)"
    return sgn * perp, -cranial2, raison_lat


# =============================================================================== radius (front limb)
def cotes_radius(O, vo=None):
    """Anatomical directions of the radius in the plane (x, z) of the current frame (vo: neighbouring bones, points in
    this frame). Caudal = towards the ulna in the proximal third (at the elbow, the ulna is behind the radius: the
    olecranon); lateral = towards the ulna in the distal fifth (at the carpus, the ulna is on the lateral side), made
    perpendicular to caudal. Without an ulna: cranial = convex side (the canine radius is bowed forwards); medial = side
    of the styloid process (the distal tip of the radius is medial). Returns (lateral, caudal, lateral reason, caudal
    reason)."""
    yt, yb, L = O.ytop, O.ybot, O.L
    uln = (vo or {}).get("ulna")
    if uln is not None and len(uln):
        def vers_ulna(y0, y1):
            sel = (uln[:, 1] >= y0) & (uln[:, 1] <= y1)
            c = O.milieu_diaphyse((y0 + y1) / 2)
            if not sel.any() or c is None:
                return None
            u = uln[sel].mean(0)
            return unitaire(np.array([u[0] - c[0], u[2] - c[2]]))
        cau2 = vers_ulna(yt - 0.35 * L, yt - 0.15 * L)
        lat_brut = vers_ulna(yb + 0.08 * L, yb + 0.25 * L)
        if cau2 is not None and lat_brut is not None:
            return (unitaire(lat_brut - (lat_brut @ cau2) * cau2), cau2,
                    "ulna side at the carpus (the ulna is lateral at the wrist)",
                    "ulna side at the elbow (the olecranon is caudal)")
    c1, c2, c3 = (O.milieu_diaphyse(yt - f * L) for f in (0.2, 0.5, 0.8))
    corde = unitaire(c3 - c1)
    fleche = (c2 - c1) - ((c2 - c1) @ corde) * corde
    cau2 = -unitaire(np.array([fleche[0], fleche[2]]))
    basses = O.tranche(yb, yb + 0.03 * L)
    p = O.v[basses][np.argmin(O.v[basses, 1])]
    c = O.milieu_diaphyse(yb + 0.10 * L)
    perp = np.array([-cau2[1], cau2[0]])
    sgn = -np.sign(perp @ np.array([p[0] - c[0], p[2] - c[2]]))
    return (sgn * perp, cau2, "opposite to the styloid process (no ulna: to be checked)",
            "opposite to the convexity (the radius is bowed cranially; no ulna: to be checked)")


def surface_articulaire(O, haut, voisin=None, ecart=1.5):
    """Joint surface of an end of the radius (mask of the vertices). With the neighbouring bone of the joint (humerus
    at the elbow, carpus at the wrist), it is the part of the radius that faces it: the vertices of the end less than
    (joint space + `ecart`) mm from this bone, turned towards it. The styloid process, which sticks out without touching
    the carpus, is thus left aside (as on the radiographs). Without a neighbour: region of normals turned towards
    the joint, by region growing (as for the tibia). Returns (mask, method)."""
    v, n, L = O.v, O.n, O.L
    tranche = O.tranche(O.ytop - 0.15 * L, O.ytop) if haut else O.tranche(O.ybot, O.ybot + 0.15 * L)
    s = 1.0 if haut else -1.0
    if voisin is not None and len(voisin) and tranche.any():
        idx = np.flatnonzero(tranche)
        dist, _ = cKDTree(voisin).query(v[idx])
        dmin = float(dist.min())
        seuil = min(dmin + ecart, 3.5)
        # facing the neighbouring bone AND turned towards the joint, along the bone (less than 50° from the axis): the
        # axial face of the styloid process, which touches the carpus but looks sideways, is not the carpal surface
        ok = (dist < seuil) & (s * n[idx, 1] > np.cos(np.radians(50)))
        if dmin < 3.0 and ok.sum() >= 20:
            m = np.zeros(len(v), bool)
            m[idx[ok]] = True
            return m, f"facing the neighbouring bone (joint space {dmin:.1f} mm, vertices closer than {seuil:.1f} mm)"
    bout = O.tranche(O.ytop - 0.05 * L, O.ytop) if haut else O.tranche(O.ybot, O.ybot + 0.05 * L)
    admis = tranche & (s * n[:, 1] > np.cos(np.radians(50)))
    cand = np.flatnonzero(admis & bout) if (admis & bout).any() else np.flatnonzero(admis)
    if not len(cand):
        return np.zeros(len(v), bool), "not found"
    c = v[bout].mean(0)
    dep = cand[np.argmin(np.linalg.norm(v[cand][:, [0, 2]] - c[[0, 2]], axis=1))]
    return region_connexe(O.voisins, dep, admis), "normals turned towards the joint (without neighbouring bone)"


def plan_articulaire(p, sens_y):
    """Mean plane of a joint surface (points p) by principal component analysis: the normal is the
    direction of smallest dispersion. The points too far from the plane (more than 3 robust deviations, at least 0.8 mm),
    such as the tip of the styloid process, are discarded and the plane is computed again. Returns (centre, normal turned
    towards the joint, long axis and short axis of the plane, half-widths along these axes, mask of the points kept)."""
    garde = np.ones(len(p), bool)
    for _ in range(5):
        c = p[garde].mean(0)
        nrm = np.linalg.svd(p[garde] - c, full_matrices=False)[2][2]
        r = (p - c) @ nrm
        med = np.median(r[garde])
        mad = 1.4826 * np.median(np.abs(r[garde] - med))
        nouveau = np.abs(r - med) < max(3.0 * mad, 0.8)
        if nouveau.sum() < 10 or (nouveau == garde).all():
            break
        garde = nouveau
    c = p[garde].mean(0)
    vt = np.linalg.svd(p[garde] - c, full_matrices=False)[2]
    nrm = vt[2] if vt[2][1] * sens_y > 0 else -vt[2]
    q = p[garde] - c
    w1, w2 = (float(np.percentile(np.abs(q @ a), 98)) for a in (vt[0], vt[1]))
    return c, nrm, vt[0], vt[1], w1, w2, garde


def reperes_radius(O, vo=None):
    """Landmarks of the radius in the current frame (X lateral, Y proximal, Z caudal), for the angles of Fox et al. 2006
    and Kwon et al. 2022: centre and medial, lateral, cranial and caudal edges of the proximal joint surface
    (radial head, facing the humerus) and of the distal surface (facing the carpus); midpoints of the shaft at 20, 25, 40,
    50, 60, 75 and 80 % of the length from proximal (anatomical axes); styloid process; olecranon and styloid
    process of the ulna. vo: neighbouring bones (points in the current frame), keys “humerus”, “carpe”, “ulna”."""
    vo = vo or {}
    v, L, yt, yb = O.v, O.L, O.ytop, O.ybot
    R, infos, surfaces = {}, {}, {}
    for haut, nom, pre, voisin in ((True, "prox", "rad_head", vo.get("humerus")), (False, "dist", "rad_dist", vo.get("carpe"))):
        m, methode = surface_articulaire(O, haut, voisin)
        infos[nom] = {"methode": methode, "sommets": int(m.sum())}
        if m.sum() < 10:
            continue
        p = v[m]
        c, nrm, m1, m2, w1, w2, garde = plan_articulaire(p, 1.0 if haut else -1.0)
        infos[nom].update(sommets_plan=int(garde.sum()), largeur_mm=round(2 * w1, 1), profondeur_mm=round(2 * w2, 1))
        surfaces[nom] = (pre, c, nrm, p[garde] - c)
        R[f"rad_{nom}_center"] = c
        if not haut:
            # long axis of the carpal surface (much wider than deep): mediolateral direction of the radius,
            # which orients the frame and is used for the torsion
            m1 = m1 if m1[0] > 0 else -m1
            R["rad_dist_ml_med"], R["rad_dist_ml_lat"] = c - w1 * m1, c + w1 * m1
    for f in (20, 25, 40, 50, 60, 75, 80):
        c = O.milieu_diaphyse(yt - f / 100 * L)
        if c is not None:
            R[f"rad_shaft_{f}"] = c
    basses = O.tranche(yb, yb + 0.05 * L)
    if basses.any():
        q = v[basses]
        med = q[q[:, 0] < np.median(q[:, 0])]
        R["rad_styloid"] = (med if len(med) else q)[np.argmin((med if len(med) else q)[:, 1])]
    uln = vo.get("ulna")
    if uln is not None and len(uln):
        R["uln_olecranon"] = uln[np.argmax(uln[:, 1])]
        R["uln_styloid"] = uln[np.argmin(uln[:, 1])]
        # at the elbow, the ulna is behind the radius: the centre of the ulna at the level of the neck of the radius (15 to
        # 35 % from proximal) gives the proximal caudal direction (proximal reference of the torsion)
        sel = (uln[:, 1] >= yt - 0.35 * L) & (uln[:, 1] <= yt - 0.15 * L)
        if sel.any():
            R["uln_prox_center"] = uln[sel].mean(0)
            # mediolateral direction of the radial head: perpendicular to the direction radius → ulna (caudal) at the neck,
            # in the transverse plane; it is the proximal reference of the torsion of the radius (like the tangent to the
            # cranial cortex of the radial head in the publications)
            c25 = O.milieu_diaphyse(yt - 0.25 * L)
            if c25 is not None and "rad_prox_center" in R:
                cau = R["uln_prox_center"] - c25
                ml = np.cross(np.array([0.0, 1.0, 0.0]), cau)          # X = Y × Z (right-handed frame)
                ml = unitaire(np.array([ml[0], 0.0, ml[2]]))
                w = infos.get("prox", {}).get("largeur_mm", 10.0) / 2
                R["rad_prox_ml_med"], R["rad_prox_ml_lat"] = R["rad_prox_center"] - w * ml, R["rad_prox_center"] + w * ml
    # edges of each joint surface, along the lateral (X) and caudal (Z) directions of the joint's OWN frame,
    # brought back into its plane: carpus = current frame (X = long axis of the carpal surface); radial head
    # = X along the mediolateral axis of the head (rad_prox_ml), like a radiograph centred on the elbow.
    # With a torsion of 30 to 50°, edges taken along the axis of the carpus would distort MPRA and CrPRA (Kwon 2022:
    # beyond 15° of torsion, errors of more than 5°). The joint lines are the traces of these planes.
    for nom, (pre, c, nrm, q) in surfaces.items():
        ex = np.array([1.0, 0, 0])
        if nom == "prox" and "rad_prox_ml_lat" in R:
            ex = unitaire(R["rad_prox_ml_lat"] - R["rad_prox_ml_med"])
        ez = np.cross(ex, np.array([0.0, 1.0, 0.0]))                  # Z = X × Y (right-handed frame, like poser())
        for (a, b), axe in ((("med", "lat"), ex), (("cran", "caud"), ez)):
            d = unitaire(axe - (axe @ nrm) * nrm)
            w = float(np.percentile(np.abs(q @ d), 98))
            R[f"{pre}_{a}"], R[f"{pre}_{b}"] = c - w * d, c + w * d
    hum = vo.get("humerus")
    if hum is not None and len(hum) and "rad_prox_center" in R:
        # axis of the elbow = long axis of the condyle of the humerus (distal fifth of the humerus, much wider than
        # deep, epicondyles included), without the direction of the humerus (the elbow is bent) and seen along the
        # radius: it is the reference of the front view of a radiograph centred on the elbow, and the proximal
        # reference of the torsion of the forearm
        ch, vh = axe_long(hum)
        th = (hum - ch) @ vh[0]
        bout = th.max() if (R["rad_prox_center"] - ch) @ vh[0] > 0 else th.min()
        sel = np.abs(th - bout) < 0.2 * np.ptp(th)
        if sel.sum() >= 20:
            cc = hum[sel].mean(0)
            q = hum[sel] - cc
            q = q - np.outer(q @ vh[0], vh[0])           # without the axis of the humerus (bent elbow: it crosses the radius)
            _, s, vt = np.linalg.svd(q[:, [0, 2]], full_matrices=False)
            ml = np.array([vt[0][0], 0.0, vt[0][1]])
            ml = ml if ml[0] > 0 else -ml
            w = float(np.percentile(np.abs(q @ ml), 98))
            R["hum_cond_med"], R["hum_cond_lat"] = cc - w * ml, cc + w * ml
            infos["coude"] = {"largeur_condyle_mm": round(2 * w, 1), "rapport_axes": round(float(s[0] / max(s[1], 1e-9)), 2)}
    R["_articulations"] = infos
    return R


# Normal values of the radius (radiographs of healthy dogs, definitions close to ours: the proximal joint line
# in the front view goes there from the lateral edge of the radial head to the medial coronoid process of the ulna; here,
# from one edge of the radial head to the other). Kwon et al. 2022, Front. Vet. Sci. 8:774993, mean ± standard deviation.
NORMALES_RADIUS = {
    "Welsh Corgi": {"CrPRA": (77.62, 5.09), "CdDRA": (59.90, 4.44), "MPRA": (70.53, 5.19), "LDRA": (77.63, 4.12)},
    "Dachshund": {"CrPRA": (75.69, 4.56), "CdDRA": (64.79, 4.43), "MPRA": (70.96, 4.49), "LDRA": (76.69, 5.37)},
    "Pekingese": {"CrPRA": (86.52, 4.13), "CdDRA": (66.53, 3.59), "MPRA": (61.97, 5.30), "LDRA": (82.95, 3.59)},
    "Maltese": {"CrPRA": (86.12, 4.65), "CdDRA": (77.59, 4.72), "MPRA": (73.51, 4.83), "LDRA": (87.24, 5.81)},
    "Poodle": {"CrPRA": (88.13, 3.91), "CdDRA": (71.11, 3.80), "MPRA": (77.91, 3.44), "LDRA": (89.60, 2.03)},
    "Beagle": {"CrPRA": (84.39, 4.30), "CdDRA": (75.62, 3.87), "MPRA": (74.82, 1.87), "LDRA": (86.98, 1.58)},
}
SOURCE_RADIUS = "Kwon et al. 2022, Front. Vet. Sci. 8:774993 (radiographs of healthy dogs, similar definitions)"
# Normal bowing of the radius (orthogonal radiographs, small non-chondrodystrophic dogs: Duncan et al. 2022,
# PubMed abstract 36054008): procurvatum 16.8 ± 4.1° (angle between the proximal and distal axes, side view) and frontal
# angle 4.8 ± 2.5°; normal ranges of Knapp et al. 2016: 0 to 8° (front), 8 to 35° (side). The planning corrects
# the EXCESS of bowing (the canine radius is naturally bowed forwards), not the whole bowing.
NORMALES_COURBURE_RADIUS = {
    "procurvatum": {"publiee": 16.79, "sd": 4.13, "valeur": 16.79, "ecart_definition": 0.0,
                    "source": "Duncan et al. 2022 (small non-chondrodystrophic dogs; Knapp 2016: 8 to 35°)"},
    "angulation_frontale": {"publiee": 4.75, "sd": 2.46, "valeur": 4.75, "ecart_definition": 0.0,
                            "source": "Duncan et al. 2022 (Knapp 2016: 0 to 8°); sign taken as valgus (to be confirmed)"},
}


def normales_radius(angles=None, race=None):
    """Normal values of the radius for a breed (NORMALES_RADIUS); without a breed: the breed whose norms are closest
    to the measured angles (sum of the differences in standard deviations), only indicated. Returns {angle: {...}}."""
    race = race or P.RACE_REFERENCE_RADIUS
    proche = None
    if angles:
        ecarts = {r: sum(abs(angles[k] - m) / sd for k, (m, sd) in N.items() if k in angles) for r, N in NORMALES_RADIUS.items()}
        proche = min(ecarts, key=ecarts.get)
    choisie = race if race in NORMALES_RADIUS else proche
    out = {k: dict(v) for k, v in NORMALES_COURBURE_RADIUS.items()}
    if choisie:
        for k, (m, sd) in NORMALES_RADIUS[choisie].items():
            out[k] = {"publiee": m, "sd": sd, "source": f"{SOURCE_RADIUS}, {choisie}", "ecart_definition": 0.0,
                      "valeur": m, "race": choisie,
                      "note": "breed chosen" if choisie == race else "unknown breed: breed whose norms are "
                                                                      "closest to the measured angles (to be confirmed)"}
    return out


# =============================================================================== complete analysis
MIROIR = np.diag([-1.0, 1.0, 1.0])


def miroir_maillage(m):
    """Symmetry x -> -x (scanner); the order of the vertices is reversed to keep outward normals."""
    return trimesh.Trimesh(np.asarray(m.vertices) @ MIROIR, np.asarray(m.faces)[:, ::-1], process=False)


def orienter(m, type_os, fibula=None, tete_scanner=None, voisins_os=None):
    """First frame (long axis, proximal direction) and anatomical lateral / caudal directions in the scanner frame.
    voisins_os: neighbouring bones (trimesh, scanner frame); for the radius: “ulna”, “humerus”, “carpe”.
    Returns (O, lateral, caudal, droit, reasons)."""
    O = Os(m)
    c, vt = axe_long(O.v0)
    y = vt[0]
    t = (O.v0 - c) @ y
    if type_os == "radius":
        uln = (voisins_os or {}).get("ulna")
        if uln is not None:
            tu = (np.asarray(uln.vertices, float) - c) @ y
            raison_prox = "side where the ulna extends beyond the radius (olecranon, at the elbow)"
            if tu.max() - t.max() < t.min() - tu.min():
                y = -y
        else:
            raison_prox = "narrowest end (radial head; the distal end is wider; no ulna)"
            largeur = lambda sel: np.ptp((O.v0[sel] - c) @ vt[1:].T, axis=0).max() if sel.any() else 0
            if largeur(t > t.max() - 0.08 * np.ptp(t)) > largeur(t < t.min() + 0.08 * np.ptp(t)):
                y = -y
        O.poser(vt[1], y, c)
        vo = {k: O.depuis_scanner(np.asarray(x.vertices, float)) for k, x in (voisins_os or {}).items() if x is not None}
        lat2, cau2, raison_lat, raison_cau = cotes_radius(O, vo)
        lateral = O.R[0] * lat2[0] + O.R[2] * lat2[1]
        caudal = O.R[0] * cau2[0] + O.R[2] * cau2[1]
        droit = bool(np.cross(lateral, O.R[1]) @ caudal > 0)
        return O, lateral, caudal, droit, {"proximal": raison_prox, "lateral": raison_lat, "caudal": raison_cau}
    if type_os == "femur":
        if tete_scanner is not None:
            raison_prox = "side of the femoral head found by the segmentation"
            if (np.asarray(tete_scanner) - c) @ y < 0:
                y = -y
        else:
            raison_prox = "end that carries the best sphere (femoral head)"
            O.poser(vt[1], y, c)
            nb = []
            for sel in (O.tranche(O.ytop - 0.2 * O.L, O.ytop), O.tranche(O.ybot, O.ybot + 0.2 * O.L)):
                nb.append(sphere_robuste(O.v[sel], O.n[sel], rayons=(0.025 * O.L, 0.09 * O.L))[3].sum())
            if nb[1] > nb[0]:
                y = -y
    else:
        raison_prox = "widest end (tibial plateau)"
        largeur = lambda sel: np.ptp((O.v0[sel] - c) @ vt[1:].T, axis=0).max() if sel.any() else 0
        if largeur(t < t.min() + 0.08 * np.ptp(t)) > largeur(t > t.max() - 0.08 * np.ptp(t)):
            y = -y
    O.poser(vt[1], y, c)
    if type_os == "femur":
        tete = tete_femorale(O, tete_scanner)[0]
        med2, cau2 = cotes_femur(O, tete)
        lat2 = -med2
        raisons = {"proximal": raison_prox, "lateral": "opposite to the femoral head (the head is medial)",
                   "caudal": "side of the intercondylar notch"}
    else:
        fib = O.depuis_scanner(np.asarray(fibula.vertices, float)) if fibula is not None else None
        lat2, cau2, raison_lat = cotes_tibia(O, fib)
        raisons = {"proximal": raison_prox, "lateral": raison_lat,
                   "caudal": "opposite to the tibial crest (cranial)"}
    lateral = O.R[0] * lat2[0] + O.R[2] * lat2[1]
    caudal = O.R[0] * cau2[0] + O.R[2] * cau2[1]
    droit = bool(np.cross(lateral, O.R[1]) @ caudal > 0)
    return O, lateral, caudal, droit, raisons


def analyser(m, type_os, fibula=None, tete_scanner=None, nom_serie="", systeme="LPS", fichier="", bords=None,
             calibrer=True, voisins_os=None):
    """Frame, side, completeness and landmarks of a femur, tibia or radius. m: trimesh (scanner
    coordinates); voisins_os (radius): {“ulna”, “humerus”, “carpe”: trimesh}. Returns (JSON result, Os object in
    the final frame or None)."""
    voisins_os = {k: x for k, x in (voisins_os or {}).items() if x is not None}
    O, lateral, caudal, droit, raisons = orienter(m, type_os, fibula, tete_scanner, voisins_os)
    longueur = O.L
    coupes = extremites_coupees(O.v0, np.asarray(m.faces), np.asarray(m.face_normals, float),
                                np.asarray(m.area_faces), O.R[1], longueur, bords)
    tronque = {"proximal": coupes["haut"]["coupe"], "distal": coupes["bas"]["coupe"]}
    res = {"schema": VERSION, "os": type_os, "serie": nom_serie, "fichier_stl": fichier, "systeme": systeme,
           "programme": P.PROGRAMME, "date": datetime.now().isoformat(timespec="seconds"), "longueur_mm": round(longueur, 1),
           "cote": "droit" if droit else "gauche", "raisons": raisons, "tronque": tronque, "couvercles": coupes,
           "avertissements": []}
    # side seen by the scanner (LPS: +x = left of the patient; a right limb has its lateral side towards −x)
    lat_x = lateral[0] if systeme == "LPS" else -lateral[0]
    res["cote_scanner"] = "droit" if lat_x < 0 else "gauche"
    if res["cote_scanner"] != res["cote"]:
        res["avertissements"].append(f"anatomical side ({P.COTES.get(res['cote'], res['cote'])}) different from the side read in the scanner frame "
                                     f"({P.COTES.get(res['cote_scanner'], res['cote_scanner'])}): check the declared position of the patient")
    if tronque["proximal"] or tronque["distal"]:
        bouts = [k for k, x in tronque.items() if x]
        res.update(complet=False, raison=f"{' and '.join(bouts)} end cut by the scan field: "
                   "both joints are needed for the CORA method")
        return res, None
    # left limb: the work is done on its mirror image (a right limb), like v2 and CORA 3D
    S = np.eye(3) if droit else MIROIR
    if not droit:
        m = miroir_maillage(m)
        fibula = miroir_maillage(fibula) if fibula is not None else None
        voisins_os = {k: miroir_maillage(x) for k, x in voisins_os.items()}
        tete_scanner = np.asarray(tete_scanner) @ MIROIR if tete_scanner is not None else None
        lateral, caudal = lateral @ MIROIR, caudal @ MIROIR
    O = Os(m)
    c, vt = axe_long(O.v0)
    # starting frame: X lateral, Z caudal (found by orienter()), hence Y = Z × X (proximal, right-handed frame)
    O.poser(lateral, np.cross(caudal, lateral), c)
    fib = None
    for passe in range(3):
        if type_os == "femur":
            tete, r_tete, rms_tete, n_tete = tete_femorale(O, tete_scanner)
            if tete is None:
                res.update(complet=False, raison="femoral head not found (no sphere at the proximal end)")
                return res, None
            Rp, cond = reperes_femur(O, tete, col=False)
            if "cond_lat_caud" not in Rp:
                break
            m1, m2 = O.milieu_diaphyse(O.ytop - O.L / 3), O.milieu_diaphyse(O.ytop - O.L / 2)
            y_new = O.vers_scanner(m1) - O.vers_scanner(m2)
            x_new = O.vers_scanner(Rp["cond_lat_caud"]) - O.vers_scanner(Rp["cond_med_caud"])
        elif type_os == "radius":
            # mechanical axis (centre of the radial head → centre of the carpal surface); X: edges of the radial head
            Rp = reperes_radius(O, {k: O.depuis_scanner(np.asarray(x.vertices, float)) for k, x in voisins_os.items()})
            if not all(k in Rp for k in ("rad_prox_center", "rad_dist_center", "rad_dist_ml_lat", "rad_dist_ml_med")):
                break
            # Y: mechanical axis (centre of the radial head → centre of the carpal surface); X: long axis of the carpal
            # surface, the radius's OWN frame (the radial head, almost round in some dogs, does not give a
            # reliable direction; the axis of the elbow depends on the position of the forearm on the table: pronation,
            # supination). The torsion (radial head → carpal surface) is measured separately, as in the publications.
            y_new = O.vers_scanner(Rp["rad_prox_center"]) - O.vers_scanner(Rp["rad_dist_center"])
            x_new = O.vers_scanner(Rp["rad_dist_ml_lat"]) - O.vers_scanner(Rp["rad_dist_ml_med"])
        else:
            fib = O.depuis_scanner(np.asarray(fibula.vertices, float)) if fibula is not None else None
            Rp = reperes_tibia(O, fib)
            if Rp.get("distal_center") is None or Rp.get("eminence") is None:
                break
            y_new = O.vers_scanner(Rp["eminence"]) - O.vers_scanner(Rp["distal_center"])
            x_new = O.vers_scanner(Rp["caud_lat"]) - O.vers_scanner(Rp["caud_med"]) if "caud_lat" in Rp else O.R[0]
        x_new = x_new if x_new @ O.R[0] > 0 else -x_new
        O.poser(x_new, y_new, O.o)
    # last detection in the final frame; origin: distal joint centre, at the level of the distal end
    if type_os == "femur":
        tete, r_tete, rms_tete, n_tete = tete_femorale(O, tete_scanner)
        Rp, cond = reperes_femur(O, tete, r_tete=r_tete)
        dc = (Rp["cond_med_dist"] + Rp["cond_lat_dist"]) / 2
        res["qualite"] = {"tete_rayon_mm": round(r_tete, 2), "tete_rms_mm": round(rms_tete, 3), "tete_points": n_tete}
        for cote in ("med", "lat"):
            cc, rr, rms = cond[cote]
            if cc is not None:
                res["qualite"][f"condyle_{cote}_rayon_mm"] = round(rr, 2)
                res["qualite"][f"condyle_{cote}_rms_mm"] = round(rms, 3)
    elif type_os == "radius":
        Rp = reperes_radius(O, {k: O.depuis_scanner(np.asarray(x.vertices, float)) for k, x in voisins_os.items()})
        res["qualite"] = {"voisins": sorted(voisins_os), "articulations": Rp.pop("_articulations")}
        if "rad_dist_center" not in Rp:
            res.update(complet=False, raison="distal joint surface of the radius not found")
            return res, O
        dc = Rp["rad_dist_center"]
    else:
        fib = O.depuis_scanner(np.asarray(fibula.vertices, float)) if fibula is not None else None
        Rp = reperes_tibia(O, fib)
        res["qualite"] = {"fibula": fibula is not None}
        if Rp.get("distal_center") is None:
            res.update(complet=False, raison="distal joint surface of the tibia not found (check the segmentation: bone threshold, tibia merged with the talus)")
            return res, O
        dc = Rp["distal_center"]
    # new origin = simple translation: the landmarks are shifted, not computed again
    decalage = np.array([dc[0], O.ybot, dc[2]])
    O.o = O.vers_scanner(decalage)
    O.maj()
    Rp = {k: (p - decalage if isinstance(p, np.ndarray) and p.shape == (3,) else p) for k, p in Rp.items()}
    if "_cochlee" in Rp:
        res["qualite"]["cochlee"] = Rp.pop("_cochlee")
    sillon = Rp.pop("_sillon", None)
    if sillon is not None:
        res["qualite"]["sillon_trochleen"] = {"niveaux": len(sillon), "profondeur_max_mm": round(float(sillon[:, 3].max()), 2)}
    manquants = [k for k in OBLIGATOIRES[type_os] if k not in Rp or Rp[k] is None]
    if manquants:
        res.update(complet=False, raison="landmarks not found: " + ", ".join(NOMS.get(k, k) for k in manquants))
        return res, O
    # matrix scanner -> bone (4 × 4): p_bone = R (S p − o); det = −1 if the limb was mirrored
    M = np.eye(4)
    M[:3, :3] = O.R @ S
    M[:3, 3] = -O.R @ O.o
    res.update(complet=True, raison="", miroir=not droit,
               repere={"description": "X lateral, Y proximal, Z caudal (mm); left limb turned into a right one by "
                                      "symmetry" if not droit else "X lateral, Y proximal, Z caudal (mm)",
                       "scanner_vers_os": np.round(M, 6).tolist(),
                       "y_haut": round(O.ytop, 3), "y_bas": round(O.ybot, 3)},
               reperes={k: [round(float(x), 3) for x in p] for k, p in Rp.items() if p is not None},
               noms={k: NOMS.get(k, k) for k in Rp},
               ligne_centrale=O.ligne_centrale())
    axe_d = axe_anatomique(O)[1] if type_os == "femur" else None
    res["angles"] = {k: round(x, 2) for k, x in angles_articulaires(type_os, Rp, axe_d).items()}
    t_ = torsion(type_os, Rp)
    res["torsion_deg"] = round(t_, 2) if t_ is not None else None
    tn = TORSION_NORMALE[type_os]
    statut = None
    if t_ is not None and tn["seuils"]:
        statut = "interne" if (t_ > tn["seuils"][1] if type_os == "femur" else t_ < tn["seuils"][0]) else \
            "externe" if (t_ < tn["seuils"][0] if type_os == "femur" else t_ > tn["seuils"][1]) else "normale"
    t_c = torsion(type_os, Rp, "cora3d")
    res["torsion"] = {"valeur_deg": res["torsion_deg"], "statut": statut, "nom": tn["nom"], "definition": tn["definition"],
                      "normale": {"m": tn["m"], "sd": tn["sd"], "seuils": tn["seuils"], "source": tn["source"]},
                      "definition_cora3d_deg": round(t_c, 2) if t_c is not None else None}
    if type_os == "radius":
        t_coude = torsion("radius", Rp, "coude")
        res["torsion_coude_deg"] = round(t_coude, 2) if t_coude is not None else None
        if t_ is not None and abs(t_ - TORSION_NORMALE["radius"]["m"]) > 15:
            res["avertissements"].append(
                f"torsion of the radius {t_:+.0f}° (normal 3.6 ± 6.4°, Kroner 2017): on standard radiographs, the "
                "frontal angles would be wrong by more than 5° (Kwon et al. 2022); here, each joint is measured "
                "in its own frame (elbow: axis of the radial head; carpus: long axis of the carpal surface)")
    if calibrer:
        res["normales"] = normales(type_os) if type_os in LITTERATURE else normales_radius(res["angles"])
    Minv = np.linalg.inv(M)
    res["reperes_scanner"] = {k: [round(float(x), 3) for x in (Minv[:3, :3] @ np.asarray(p) + Minv[:3, 3])]
                              for k, p in Rp.items() if p is not None}
    return res, O


def _sauver_png(O, R, chemin, titre):
    import matplotlib
    matplotlib.use("Agg")
    import matplotlib.pyplot as plt
    v = O.v
    fig, ax = plt.subplots(1, 3, figsize=(14, 8))
    for a, (i, j, t) in zip(ax, [(0, 1, "front view (X lateral →, Y proximal ↑)"), (2, 1, "side view (Z caudal →)"),
                                 (0, 2, "axial view (X lateral →, Z caudal ↑)")]):
        a.scatter(v[::5, i], v[::5, j], s=0.2, c="0.6")
        for k, p in R.items():
            a.plot(p[i], p[j], "o", ms=4, color="crimson")
            a.annotate(k, (p[i], p[j]), fontsize=6, color="crimson", xytext=(3, 2), textcoords="offset points")
        a.set_aspect("equal")
        a.set_title(t, fontsize=9)
        a.grid(alpha=0.25)
    fig.suptitle(titre)
    fig.tight_layout()
    fig.savefig(chemin, dpi=110)
    plt.close(fig)


# =============================================================================== angles and normal values
# Published values: the same as LITTERATURE in cora/app/cora_simple.js (mean m, standard deviation sd).
LITTERATURE = {
    "tibia": {"mMPTA": (93.3, 1.8, "Dismukes et al. 2007"), "mMDTA": (96.0, 2.7, "Dismukes et al. 2007"),
              "valgusTib": (11.8, 3.1, "Newman & Voss 2017"), "mCaPTA": (63.6, 3.9, "Dismukes et al. 2008"),
              "mCrDTA": (81.6, 3.2, "Dismukes et al. 2008")},
    "femur": {"aLPFA": (103.0, 6.4, "Tomlinson et al. 2007"), "aLDFA": (97.0, 3.2, "Tomlinson et al. 2007"),
              "varusFem": (9.4, 2.3, "IMAIOS"), "aCdDFA": (90.5, 6.3, "Kara et al. 2018 (similar definition)")},
}
# Limits of normality from the work of the Vezzoni team: used first (like the default preset of
# the CORA tab); the angles they do not give keep LITTERATURE. mCaPTA = 90° − TPA of the healthy Labradors of
# Guénégo, Vezzoni and Vezzoni 2021 (26.3°, range 20.4 to 30.8°; estimated standard deviation = range / 4).
VEZZONI = {
    "femur": {"aLDFA": (94.0, 3.3, "Vezzoni L et al. 2022 (= Tomlinson 2007, German Shepherd)")},
    "tibia": {"mMPTA": (93.3, 1.78, "Olsen, Vezzoni L, Vezzoni A et al. 2016 (= Dismukes 2007)"),
              "mCaPTA": (63.7, 2.6, "Guénégo, Vezzoni and Vezzoni 2021 (healthy Labradors: TPA 26.3°, 20.4 to 30.8°)")},
}


def _p2(p, vue):
    return np.array([p[0], p[1]]) if vue == "F" else np.array([p[2], p[1]])


def _angU(a, b):
    return float(np.degrees(np.arccos(np.clip(a @ b / (np.linalg.norm(a) * np.linalg.norm(b)), -1, 1))))


def _ang(a, b):
    return float(np.degrees(np.arctan2(a[0] * b[1] - a[1] * b[0], a @ b)))


def axe_anatomique(O):
    """Anatomical axis of the femur (Tomlinson 2007), like axeAnatomique() of CORA 3D: midpoints of the shaft at 1/3 and
    1/2 of the length from the proximal end. Returns (point, direction towards distal)."""
    m1, m2 = O.milieu_diaphyse(O.ytop - O.L / 3), O.milieu_diaphyse(O.ytop - O.L / 2)
    return m1, unitaire(m2 - m1)


def vues_radius(L):
    """Front and side views of the radius in its OWN frames, computed again from the anatomical landmarks (same
    formulas as vuesRadius() of CORA 3D): Y = mechanical axis (towards proximal); X = long axis of the carpal surface
    (distal frame) or mediolateral axis of the radial head (proximal frame); Z = X × Y. Each joint is read
    in its own frame, as on a radiograph centred on it (the torsion of the forearm does not distort the angles).
    Returns (distal front, distal side, proximal front, proximal side): functions 3D vector → 2D vector."""
    e2 = unitaire(L["rad_prox_center"] - L["rad_dist_center"])
    mld = L["rad_dist_ml_lat"] - L["rad_dist_ml_med"]
    s = 1.0 if mld[0] >= 0 else -1.0                                       # same direction as the X axis of the bone

    def vues(ml):
        e1 = s * unitaire(ml - (ml @ e2) * e2)
        e3 = np.cross(e1, e2)
        return (lambda x: np.array([x @ e1, x @ e2])), (lambda x: np.array([x @ e3, x @ e2]))

    Fd, Sd = vues(mld)
    Fp, Sp = vues(L["rad_prox_ml_lat"] - L["rad_prox_ml_med"]) if "rad_prox_ml_lat" in L else (Fd, Sd)
    return Fd, Sd, Fp, Sp


def angles_articulaires(type_os, R, axe_d=None):
    """Angles projected on the front (x, y) and side (z, y) views: same formulas as mesurer() of CORA 3D.
    Radius (Kwon et al. 2022, after Fox et al. 2006): front view, a single anatomical axis (midpoints of the shaft at
    25 and 75 %); side view, two axes, because the radius is naturally bowed forwards: proximal (midpoints at 20 and
    40 %) and distal (60 and 80 %). MPRA = medial proximal angle, LDRA = lateral distal angle (front); CrPRA = cranial
    proximal angle, CdDRA = caudal distal angle (side). procurvatum = angle between the proximal and distal axes in the
    side view (+ = apex of the bowing towards cranial); angulation_frontale = angle between the SAME axes in the front
    view (+ = valgus: the distal part goes laterally), these are the axes of the planning; courbure_3d = true angle between
    these two axes in 3D (independent of the frame). Each joint is read in its own frame (vues_radius):
    MPRA and CrPRA in the one of the radial head, LDRA, CdDRA, procurvatum and frontal angle in the one of the carpus."""
    L = {k: np.asarray(p, float) for k, p in R.items()}
    F = lambda k: _p2(L[k], "F")
    S = lambda k: _p2(L[k], "S")
    if type_os == "radius":
        Fd, Sd, Fp, Sp = vues_radius(L)
        d25_75 = L["rad_shaft_75"] - L["rad_shaft_25"]                   # towards distal
        dp, dd = L["rad_shaft_40"] - L["rad_shaft_20"], L["rad_shaft_80"] - L["rad_shaft_60"]
        return {"MPRA": _angU(Fp(L["rad_head_med"] - L["rad_head_lat"]), Fp(d25_75)),
                "LDRA": _angU(Fd(L["rad_dist_lat"] - L["rad_dist_med"]), -Fd(d25_75)),
                "CrPRA": _angU(Sp(L["rad_head_cran"] - L["rad_head_caud"]), Sp(dp)),
                "CdDRA": _angU(Sd(L["rad_dist_caud"] - L["rad_dist_cran"]), -Sd(dd)),
                "procurvatum": _ang(Sd(dp), Sd(dd)),
                # 3D angle between the axes of the proximal and distal segments: total bowing, without choosing a frame
                "courbure_3d": _angU(dp, dd),
                "longueur": float(np.linalg.norm(L["rad_prox_center"] - L["rad_dist_center"])),
                "angulation_frontale": _ang(Fd(dp), Fd(dd))}
    if type_os == "tibia":
        d = L["distal_center"] - L["eminence"]
        dF, dS = _p2(d, "F"), _p2(d, "S")
        return {"mMPTA": _angU(F("plat_med") - F("plat_lat"), dF), "mMDTA": _angU(F("groove_med") - F("groove_lat"), -dF),
                "valgusTib": _ang(F("plat_lat") - F("plat_med"), F("groove_lat") - F("groove_med")),
                "mCaPTA": _angU(S("plat_caud") - S("plat_cran"), dS), "mCrDTA": _angU(S("dist_cran") - S("dist_caud"), -dS),
                "longueur": float(np.linalg.norm(d))}
    dF, dS = _p2(axe_d, "F"), _p2(axe_d, "S")
    cm = (L["cond_med_caud"] + L["cond_lat_caud"]) / 2
    aLDFA = _angU(F("cond_lat_dist") - F("cond_med_dist"), -dF)
    return {"aLPFA": _angU(F("gt_tip") - F("head_center"), dF), "aLDFA": aLDFA, "varusFem": aLDFA - 90,
            "aCdDFA": _angU(_p2(cm, "S") - S("troch_dist"), -dS),
            "longueur": float(np.linalg.norm(L["head_center"] - (L["cond_med_dist"] + L["cond_lat_dist"]) / 2))}


def _angle_autour(a, b, axe):
    """Signed angle (°) from a to b around axe (right-hand rule), after projection on the plane ⊥ axe."""
    axe = unitaire(axe)
    pa, pb = a - (a @ axe) * axe, b - (b @ axe) * axe
    return float(np.degrees(np.arctan2(np.cross(pa, pb) @ axe, pa @ pb)))


# Published definitions of the torsion and normal values (CT)
TORSION_NORMALE = {
    "femur": {"nom": "femoral anteversion", "m": 31.0, "sd": 5.0, "seuils": (20.0, 35.0),
              "source": "Al Aiyan et al. 2021 (CT, 58 dogs); thresholds < 20° (retroversion = external torsion) and > 35° "
                        "(excessive anteversion = internal torsion): Longo et al. 2022",
              "definition": "shaft axis; neck axis = centre of the head → base of the neck at the level of the lesser "
                            "trochanter; caudal condylar line; + = neck pointing cranially"},
    "radius": {"nom": "radial torsion", "m": 3.6, "sd": 6.4, "seuils": (3.6 - 2 * 6.4, 3.6 + 2 * 6.4),
               "source": "Kroner et al. 2017 (CT, healthy medium to large dogs: 3.6 ± 6.4°); Shih Tzu: 20.9 ± 3.0° "
                         "(Jeong et al. 2020); thresholds = mean ± 2 standard deviations",
               "definition": "mechanical axis of the radius; proximal: mediolateral direction of the radial head "
                             "(perpendicular to the radius → ulna direction at the neck); distal: long axis of the carpal "
                             "surface; + = external (the distal part turns laterally)"},
    "tibia": {"nom": "tibial torsion", "m": -4.0, "sd": None, "seuils": (-10.0, 2.0),
              "source": "Brühschwein et al. 2023 (3D-CT, normal tibiae ≈ 176°, i.e. 4° of internal torsion); "
                        "physiological −3 to −6°, abnormal < −10° (internal) or > +2° (external): Longo et al. 2022",
              "definition": "long axis = centres of the shaft; caudal condylar line (proximal); antecochlear "
                            "axis (distal); − = internal, + = external"},
}


def torsion(type_os, R, definition="publiee"):
    """3D torsion angle.
    publiee (default): femur: anteversion of Al Aiyan 2021 (axis of the shaft, centre of the head → base of the neck at
    the level of the lesser trochanter, caudal condylar line; + = anteversion); tibia: Brühschwein 2023 (long axis through
    the centres of the shaft, caudal condylar line / antecochlear axis; − = internal, + = external, like the
    Methods of Longo 2022).
    cora3d: definitions of CORA 3D (mechanical axis; axis of the neck close to the head; tibia: bimalleolar axis)."""
    L = {k: np.asarray(p, float) for k, p in R.items()}
    if type_os == "radius":
        # torsion of the radius itself (definition of the publications, CT): mediolateral direction of the radial head
        # (perpendicular to the direction radius → ulna at the neck) → long axis of the carpal surface; definition
        # “coude”: from the axis of the elbow (condyle of the humerus), which also depends on the position of the forearm
        if not all(k in L for k in ("rad_dist_ml_med", "rad_dist_ml_lat")):
            return None
        axe = L["rad_prox_center"] - L["rad_dist_center"]               # towards proximal
        a, b = ("hum_cond_lat", "hum_cond_med") if definition == "coude" else ("rad_prox_ml_lat", "rad_prox_ml_med")
        if a not in L:
            return None
        return -_angle_autour(L[a] - L[b], L["rad_dist_ml_lat"] - L["rad_dist_ml_med"], axe)
    if type_os == "femur":
        if definition == "publiee" and all(k in L for k in ("neck_base_lt", "fem_axe_13", "fem_axe_12")):
            axe = L["fem_axe_13"] - L["fem_axe_12"]                     # towards proximal
            col = L["head_center"] - L["neck_base_lt"]
            return -_angle_autour(L["cond_med_caud"] - L["cond_lat_caud"], col, axe)
        if "neck_base" not in L:
            return None
        lon = L["head_center"] - (L["cond_med_dist"] + L["cond_lat_dist"]) / 2
        return -_angle_autour(L["cond_med_caud"] - L["cond_lat_caud"], L["head_center"] - L["neck_base"], lon)
    if definition == "publiee" and all(k in L for k in ("ant_med", "ant_lat", "tib_shaft_prox", "tib_shaft_dist")):
        axe = L["tib_shaft_prox"] - L["tib_shaft_dist"]                 # towards proximal
        return -_angle_autour(L["caud_lat"] - L["caud_med"], L["ant_lat"] - L["ant_med"], axe)
    lon = L["eminence"] - L["distal_center"]
    return -_angle_autour(L["caud_lat"] - L["caud_med"], L["mall_lat"] - L["mall_med"], lon)


FICHIER_CALIBRATION = Path(__file__).resolve().parent / "calibration_reperes.json"


def calibration():
    """Difference of definition between this detector and the landmarks of the CORA 3D model (healthy bone calibrated on
    the published values): for each angle, (angle with the detected landmarks) − (angle with the landmarks of the model).
    Both are measured on the same healthy bone; the difference therefore only comes from the definitions of the landmarks.
    Result cached (calibration_reperes.json), computed again if this source file changes."""
    import hashlib
    try:
        cle = hashlib.sha1(Path(__file__).read_bytes()).hexdigest()[:12]
    except OSError:                    # standalone application: source inside the archive, calibration supplied with it
        cle = None
    if FICHIER_CALIBRATION.exists():
        try:
            d = json.loads(FICHIER_CALIBRATION.read_text(encoding="utf-8"))
            if cle is None or d.get("cle") == cle:
                return d
        except ValueError:
            pass
    sys.path.insert(0, str(Path(__file__).resolve().parent / "tests"))
    import modele_cora
    os_, rep, _ = modele_cora.charger()
    out = {"cle": cle, "explication": "deviation = angle (detected landmarks) − angle (landmarks of the model), healthy bone of the CORA 3D "
                                      "model; normal value of the program = published value + deviation", "os": {}}
    for type_os in ("femur", "tibia"):
        m = trimesh.Trimesh(*os_[type_os], process=True)
        fib = trimesh.Trimesh(*os_["fibula"], process=True) if type_os == "tibia" else None
        res, O = analyser(m, type_os, fib, None, calibrer=False)
        vrai = dict(rep[type_os], **(rep["fibula"] if type_os == "tibia" else {}))
        if type_os == "femur":
            O0 = Os(m)
            O0.R, O0.o = np.eye(3), np.zeros(3)
            O0.maj()
            a_vrai = angles_articulaires("femur", vrai, axe_anatomique(O0)[1])
            a_det = angles_articulaires("femur", res["reperes"], axe_anatomique(O)[1])
        else:
            a_vrai, a_det = angles_articulaires("tibia", vrai), angles_articulaires("tibia", res["reperes"])
        out["os"][type_os] = {k: {"modele": round(a_vrai[k], 2), "detecte": round(a_det[k], 2),
                                  "ecart": round(a_det[k] - a_vrai[k], 2)} for k in LITTERATURE[type_os]}
        # torsion: same definition on both sides (the one of CORA 3D: the model does not have the landmarks of the published
        # definitions), plus the published value measured by the detector on the healthy bone of the model
        out["os"][type_os]["torsion"] = {"modele": round(torsion(type_os, vrai, "cora3d"), 2),
                                         "detecte": round(torsion(type_os, res["reperes"], "cora3d"), 2),
                                         "publiee_detecte": round(torsion(type_os, res["reperes"]), 2)}
    try:
        FICHIER_CALIBRATION.write_text(json.dumps(out, ensure_ascii=False, indent=1), encoding="utf-8")
    except OSError:
        pass
    return out


def normales(type_os):
    """Normal values in the definition of the program: published value (work of the Vezzoni team, otherwise
    literature) + difference of definition (model). aCdDFA has no exact published equivalent: its reference is the healthy
    bone of the model measured by the detector."""
    cal = calibration()["os"][type_os]
    out = {}
    for k in LITTERATURE[type_os]:
        m, sd, src = VEZZONI[type_os].get(k, LITTERATURE[type_os][k])
        e = cal[k]["ecart"]
        if k == "aCdDFA":
            out[k] = {"publiee": m, "sd": sd, "source": src, "ecart_definition": e, "valeur": round(cal[k]["detecte"], 2),
                      "note": "no published value with the same definition: healthy bone of the model measured by the program"}
        else:
            out[k] = {"publiee": m, "sd": sd, "source": src, "ecart_definition": e, "valeur": round(m + e, 2)}
    return out


# =============================================================================== complete series
def charger_tete(dossier):
    f = Path(dossier) / "reperes_auto.mrk.json"
    if not f.exists():
        return None
    try:
        for pt in json.loads(f.read_text(encoding="utf-8"))["markups"][0]["controlPoints"]:
            if pt["label"] == "tete_femorale":
                return np.array(pt["position"], float)
    except (KeyError, IndexError, ValueError):
        return None
    return None


def lire_rapport(dossier):
    f = Path(dossier) / "rapport.json"
    if f.exists():
        try:
            return json.loads(f.read_text(encoding="utf-8"))
        except ValueError:
            pass
    return {}


def maillage_dans_repere(m, M):
    """Mesh expressed in the frame of the bone (matrix scanner -> bone M, 4 × 4); if M contains the mirror (det < 0),
    the order of the vertices of the triangles is reversed to keep outward normals."""
    v = np.asarray(m.vertices, float) @ M[:3, :3].T + M[:3, 3]
    f = np.asarray(m.faces)
    return v, (f[:, ::-1] if np.linalg.det(M[:3, :3]) < 0 else f)


def ecrire_binaire(chemin, v, f):
    """Compact format read by the application: number of vertices, number of triangles (uint32), vertices (float32), triangles (uint32)."""
    Path(chemin).write_bytes(np.array([len(v), len(f)], np.uint32).tobytes() + np.asarray(v, np.float32).tobytes()
                             + np.asarray(f, np.uint32).tobytes())


def fichiers_cora(dossier):
    """Bones of a results folder that can be planned (P.CORA_OS: femur, tibia, radius): file names without extension
    (“femur”, “tibia_gauche”, “radius_droit”…)."""
    out = []
    for type_os in P.CORA_OS:
        for suffixe in ("", "_gauche", "_droit"):
            if (Path(dossier) / f"{type_os}{suffixe}.stl").exists():
                out.append(type_os + suffixe)
    return out


def traiter_os(dossier, nom, journal=print, images=True):
    """Analysis of a bone of a results folder (nom = “femur”, “tibia_droit”…); writes cora_<name>.json, .bin and
    .png. Returns the result."""
    dossier = Path(dossier)
    type_os, suffixe = nom.split("_")[0], nom[len(nom.split("_")[0]):]
    f = dossier / f"{nom}.stl"
    if not f.exists():
        raise FileNotFoundError(f"{f.name} missing from {dossier.name}")
    m = trimesh.load(f, process=True)
    ffib = dossier / f"fibula{suffixe}.stl"
    fib = trimesh.load(ffib, process=True) if type_os == "tibia" and ffib.exists() else None
    voisins_os = {}
    if type_os == "radius":                              # ulna (sides), humerus (elbow) and carpus (wrist)
        for v_ in ("ulna", "humerus", "carpe"):
            fv = dossier / f"{v_}{suffixe}.stl"
            if fv.exists():
                voisins_os[v_] = trimesh.load(fv, process=True)
    tete = charger_tete(dossier) if type_os == "femur" else None
    if tete is not None and np.min(np.linalg.norm(np.asarray(m.vertices) - tete, axis=1)) > 30:
        tete = None                                        # head of another bone (other side): ignored
    rapport = lire_rapport(dossier)
    bords = rapport.get("os", {}).get(nom, {}).get("bords_volume")         # missing in the old reports
    systeme = rapport.get("parametres", {}).get("SYSTEME_COORDONNEES", "LPS")
    res, O = analyser(m, type_os, fib, tete, dossier.name, systeme, f.name, bords, voisins_os=voisins_os)
    res["nom"] = nom
    res["stl_modifie"] = f.stat().st_mtime
    if res.get("complet"):
        # meshes in the frame of the bone (those that the CORA application shows and cuts)
        M = np.array(res["repere"]["scanner_vers_os"])
        ecrire_binaire(dossier / f"cora_{nom}.bin", *maillage_dans_repere(m, M))
        res["maillages"] = {type_os: f"cora_{nom}.bin"}
        if fib is not None:
            ecrire_binaire(dossier / f"cora_{nom}_fibula.bin", *maillage_dans_repere(fib, M))
            res["maillages"]["fibula"] = f"cora_{nom}_fibula.bin"
        if "ulna" in voisins_os:
            ecrire_binaire(dossier / f"cora_{nom}_ulna.bin", *maillage_dans_repere(voisins_os["ulna"], M))
            res["maillages"]["ulna"] = f"cora_{nom}_ulna.bin"
    (dossier / f"cora_{nom}.json").write_text(json.dumps(res, ensure_ascii=False, indent=1), encoding="utf-8")
    if res.get("complet"):
        journal(f"  {nom}: complete, {P.COTES.get(res['cote'], res['cote'])} limb, length {res['longueur_mm']:.0f} mm, "
                f"{len(res['reperes'])} landmarks → cora_{nom}.json")
        if images:
            _sauver_png(O, {k: np.array(p) for k, p in res["reperes"].items()}, dossier / f"cora_{nom}.png",
                        f"{dossier.name} · {nom} ({P.COTES.get(res['cote'], res['cote'])} limb): landmarks for CORA 3D")
    else:
        journal(f"  {nom}: no CORA analysis ({res['raison']})")
    return res


def traiter_serie(dossier, journal=print, images=True):
    """All the femurs, tibias and radii of a results folder."""
    out = {}
    for nom in fichiers_cora(dossier):
        try:
            out[nom] = traiter_os(dossier, nom, journal, images)
        except Exception as exc:                           # a bone that cannot be used does not block the others
            journal(f"  {nom}: the analysis failed ({exc})")
            out[nom] = {"complet": False, "raison": f"the analysis failed: {exc}"}
    return out


def ecart_aux_normes(r):
    """Sum of the differences from the normal values, in standard deviations (0 = bone exactly average)."""
    N, A = r.get("normales") or {}, r.get("angles") or {}
    return float(sum(abs(A[k] - N[k]["valeur"]) / N[k]["sd"] for k in N if k in A and N[k].get("sd")))


def choisir_cible(dossier, resultats=None):
    """The bone to plan for this case: the complete bone of the scan (femur, tibia or radius). If there are several: the
    bone furthest from the norms; if it is the same bone on both sides (scan of both limbs), the other side is reported
    as contralateral (possible reference if it is healthy; in dog A, both radii are deformed: each one is
    planned with the normal values). Writes cora_cas.json and returns it."""
    dossier = Path(dossier)
    res = {}
    for nom in fichiers_cora(dossier):
        r = (resultats or {}).get(nom)
        if r is None and (dossier / f"cora_{nom}.json").exists():
            r = json.loads((dossier / f"cora_{nom}.json").read_text(encoding="utf-8"))
        if r is not None:
            res[nom] = r
    candidats = [{"nom": n, "os": n.split("_")[0], "complet": bool(r.get("complet")), "raison": r.get("raison", ""),
                  "cote": r.get("cote"), "longueur_mm": r.get("longueur_mm"),
                  "ecart_normes": round(ecart_aux_normes(r), 2) if r.get("complet") else None} for n, r in res.items()]
    for c in candidats:                                   # radius: summarised measurements for the card of the CT tab
        c["planifiable"] = c["os"] in P.CORA_PLANIFIABLES
        r = res.get(c["nom"]) or {}
        if c["os"] == "radius" and c["complet"]:
            a_ = r.get("angles") or {}
            c["mesures"] = {"courbure_3d_deg": round(a_["courbure_3d"], 1) if "courbure_3d" in a_ else None,
                            "procurvatum_deg": round(a_["procurvatum"], 1) if "procurvatum" in a_ else None,
                            "angulation_frontale_deg": round(a_["angulation_frontale"], 1)
                            if "angulation_frontale" in a_ else None,
                            "torsion_deg": r.get("torsion_deg")}
    complets = sorted((c for c in candidats if c["complet"] and c["planifiable"]), key=lambda c: -c["ecart_normes"])
    cas = {"serie": dossier.name, "cible": None, "controlateral": None, "candidats": candidats, "raison": ""}
    if not complets:
        cas["raison"] = ("no complete femur, tibia or radius in this scan: "
                         + "; ".join(f"{c['nom']}: {c['raison']}" for c in candidats if c["planifiable"])) \
            if any(c["planifiable"] for c in candidats) else "no femur, tibia or radius segmented in this scan"
    else:
        cas["cible"] = complets[0]["nom"]
        autres = [c for c in complets[1:] if c["os"] == complets[0]["os"]]
        if autres:
            cas["controlateral"] = autres[0]["nom"]
        if len(complets) == 1:
            cas["raison"] = f"only complete bone of the scan ({complets[0]['nom']})"
        elif autres:
            pluriel = {"femur": "femurs", "tibia": "tibiae", "radius": "radius"}.get(complets[0]["os"], complets[0]["os"])
            cas["raison"] = (f"both {pluriel} are complete: {complets[0]['nom']} is the furthest from the norms; "
                             f"{autres[0]['nom']} is the opposite limb (it can also be planned, with the normal "
                             "values, if it is deformed)")
        else:
            cas["raison"] = (f"several complete bones ({', '.join(c['nom'] for c in complets)}): {complets[0]['nom']} is "
                             "the furthest from the norms (the choice can be changed)")
    (dossier / "cora_cas.json").write_text(json.dumps(cas, ensure_ascii=False, indent=1), encoding="utf-8")
    return cas


def ajouter_au_rapport(dossier, resultats):
    """Summary of step 6 in rapport.json (key “cora”) and rapport.md (section “Landmarks for CORA 3D”)."""
    dossier = Path(dossier)
    resume = {}
    for type_os, r in resultats.items():
        resume[type_os] = {k: r.get(k) for k in ("complet", "raison", "cote", "longueur_mm", "angles", "torsion_deg")}
    fj = dossier / "rapport.json"
    if fj.exists():
        d = json.loads(fj.read_text(encoding="utf-8"))
        d["cora"] = resume
        fj.write_text(json.dumps(d, ensure_ascii=False, indent=1), encoding="utf-8")
    fm = dossier / "rapport.md"
    if fm.exists():
        texte = fm.read_text(encoding="utf-8").split("\n## Landmarks for CORA 3D")[0].rstrip() + "\n\n## Landmarks for CORA 3D\n\n"
        for type_os, r in resultats.items():
            if r.get("complet"):
                N = r.get("normales", {})
                ang = ", ".join(f"{k} {v:.1f}°" + (f" (normal {N[k]['valeur']:.1f} ± {N[k]['sd']:.1f})" if k in N else "")
                                for k, v in r["angles"].items() if k != "longueur")
                texte += (f"* **{type_os}**: complete, {P.COTES.get(r['cote'], r['cote'])} limb (analysed as a right limb"
                          f"{', by symmetry' if r.get('miroir') else ''}), {len(r['reperes'])} landmarks → "
                          f"`cora_{type_os}.json`, `cora_{type_os}.png`. Angles: {ang}.\n")
            else:
                texte += f"* **{type_os}**: no CORA analysis ({r.get('raison', '')})\n"
        fm.write_text(texte, encoding="utf-8")


def main():
    a = argparse.ArgumentParser(description="Automatic anatomical landmarks (femur, tibia) for CORA 3D")
    a.add_argument("dossiers", nargs="*", type=Path, help="<results>/<series> folders (default: all)")
    a.add_argument("--os", help="one bone only (femur, tibia, tibia_gauche…)")
    a.add_argument("--sans-images", action="store_true")
    x = a.parse_args()
    dossiers = x.dossiers or sorted(d for d in P.RESULTATS.iterdir() if d.is_dir())
    for d in dossiers:
        print(f"── {d.name} ──")
        if x.os:
            traiter_os(d, x.os, images=not x.sans_images)
        else:
            r_ = traiter_serie(d, images=not x.sans_images)
            ajouter_au_rapport(d, r_)
            c_ = choisir_cible(d, r_)
            print(f"  bone to plan: {c_['cible'] or 'none'} ({c_['raison']})")


if __name__ == "__main__":
    sys.exit(main())
