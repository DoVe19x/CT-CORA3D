"""
etape7_guide.py: printable guides from the CORA prescription (format v2.2), on the planned bone (bone segmented on
CT or synthetic bone): a cutting guide and a reduction guide.

Role    : 1. Patient-specific CUTTING GUIDE: shell moulded on the bone, saw slot(s) in the prescribed plane(s),
             4 pin sleeves (2 per fragment). It is printed in one piece, but it is made of two halves
             (proximal, distal) linked by 2 breakable bridges, at the ends of the 1st slot: after the cut, the bridges
             are cut and each half slides along ITS two pins, parallel to each other (the distal pins
             are not parallel to the proximal ones before the correction). In closing, the 2nd slot is a closed slot
             of the distal half. Each slot is parallel to the hinge: the blade depth, from the top of the tower to the
             hinge (or to the opposite cortex for a complete cut), is the same over the whole slot; it is given
             in the operating procedure and on the dimensioned drawing.
          2. Separate REDUCTION GUIDE: bar with 4 parallel sleeves. After the correction, the 4 pins are
             parallel; the bar is slid onto the pins until it touches the bone: it holds the fragments in the
             planned position during the fixation. Two pins per fragment block the rotation of each fragment
             around its pins; only the sliding along the pins stays free (held by the sleeves resting on the
             bone, then by the provisional fixation).
          3. Finishing: rounded edges of the towers, chamfered entries (slots, sleeves).
          (Simplified version of 06/11/2026: the graduated stop, the built-in “2 in 1” reduction lock, the separate
          wedge piece and the engravings of v3 were removed.)
Inputs  : prescription.json (CORA tab, step 14) + mesh of the planned bone (frame of the bone, .bin or .stl).
Outputs : guide_coupe.stl (to be printed in one piece, + scanner frame), guide_reduction.stl, os_corrige.stl, guide.json
          (checks, operating procedure), guide.png, 2D drawings; .bin files (halves, bridges, reduction guide, corrected
          bone) for the display in the application.

Method (implicit modelling):
  - signed distance d to the bone on a grid of step 0.3 mm: exact sign (voxelisation by rays, VTK), exact value
    close to the bone (distance to the closest triangle), approximate elsewhere (Maurer transform, SimpleITK);
  - guide = smooth union (0.8 mm fillets) of primitives: shell J ≤ d ≤ J + e limited to the bearing zone, slot
    towers, pin sleeves;
  - hard constraints: d ≥ J everywhere (no interpenetration) and no undercut: no material “under”
    the bone seen from the removal direction (height map of the bone + 5° draft cone). The distal half
    respects two directions: the placement of the whole guide and its own removal along the distal pins;
  - isosurface (Flying Edges, VTK) -> exact solid (manifold3d); slots, holes and separation of the halves by exact
    booleans (exact planes and cylinders, independent of the grid);
  - neighbouring bones (fibula, patella, fabellae): hard clearance of GUIDE_JEU_VOISIN_MM and no undercut against them
    either (they enter the height maps); the space between the bone and a neighbouring bone stays empty; joint cartilage:
    the bearing shell keeps away from it;
  - reduction guide: built on the corrected bone (real correction: saw kerf compensated in closing), around
    the pins in their position after the correction;
  - checks independent of the construction: exact distance guide-bone, interpenetration volume, ray casting
    in the removal direction of each half, exact sweep against the other half, watertightness of the STL read back,
    bearing of each half, blade against pins, guides and pins against the neighbouring bones and the cartilage.
"""
import argparse
import json
import os
import time
from pathlib import Path

import manifold3d as m3d
import numpy as np
import SimpleITK as sitk
import vtk_leger as vtk                  # only the classes used (see vtk_leger.py)
from scipy import ndimage
from scipy.spatial import cKDTree
from vtkmodules.util import numpy_support as ns

import parametres as P
from etape4_maillage import ecrire_stl   # binary STL, header with the name and version of the program

# --------------------------------------------------------------------------- generic guide (parameters)
# The guide is a PARAMETRIC model: its design dimensions are parameters (default values in
# parametres.py), which the interface can change for a case (prescription.json > "parametres_guide"). The dimensions
# that depend on the bone (length of the slots, height of the towers, position of the pins, extent of the shell…)
# follow from them for each scan: they are computed again at each construction (guide.json > "dimensions").
# key of the prescription -> (attribute of parametres.py, minimum, maximum, symbol on the drawing, description)
PARAMETRES_GUIDE = {
    "jeu_mm": ("GUIDE_JEU_MM", 0.1, 1.0, "j", "clearance between the bone and the bearing surface"),
    "epaisseur_coque_mm": ("GUIDE_EPAISSEUR_MM", 1.5, 6.0, "e", "shell thickness"),
    "guidage_mm": ("GUIDE_GUIDAGE_MM", 4.0, 25.0, "g", "minimum guiding height of the slot towers and sleeves above the shell"),
    "paroi_mm": ("GUIDE_PAROI_MM", 1.2, 4.0, "p", "wall thickness of the towers and sleeves"),
    "lame_mm": ("GUIDE_LAME_MM", 0.3, 1.5, "s", "saw blade thickness"),
    "jeu_fente_mm": ("GUIDE_JEU_FENTE_MM", 0.05, 0.6, "js", "clearance added to the blade in the slot"),
    "broche_mm": ("GUIDE_BROCHE_MM", 1.0, 3.2, "Øb", "diameter of the Kirschner pins"),
    "jeu_broche_mm": ("GUIDE_JEU_BROCHE_MM", 0.05, 0.6, "jb", "clearance added to the pin diameter in the sleeve"),
    "marge_mm": ("GUIDE_MARGE_MM", 3.0, 25.0, "m", "extension of the shell beyond the outermost pins"),
    "secteur_deg": ("GUIDE_SECTEUR_DEG", 30.0, 120.0, "α", "half-opening of the shell around the bearing face"),
    "pont_mm": ("GUIDE_PONT_MM", 2.0, 10.0, "hp", "height of the breakable bridges"),
    "chanfrein_mm": ("GUIDE_CHANFREIN_MM", 0.0, 1.5, "c", "entry chamfers (slots, sleeves)"),
    "depouille_deg": ("GUIDE_DEPOUILLE_DEG", 1.0, 15.0, "δ", "draft angle (fitting and removal without undercut)"),
    "conge_mm": ("GUIDE_CONGE_MM", 0.0, 2.0, "r", "fillet radius"),
    "epaisseur_min_mm": ("GUIDE_EPAISSEUR_MIN_MM", 0.6, 3.0, "emin", "minimum printable thickness"),
    "jeu_voisin_mm": ("GUIDE_JEU_VOISIN_MM", 0.5, 4.0, "jv", "minimum distance to the neighbouring bones"),
    "marge_cartilage_mm": ("GUIDE_MARGE_CARTILAGE_MM", 0.5, 5.0, "mc", "extra distance between the shell and the cartilage"),
    "reduction_ecart_mm": ("REDUCTION_ECART_MM", 2.0, 15.0, "er", "reduction guide: distance from the bar to the bone"),
    "reduction_manchon_mm": ("REDUCTION_MANCHON_MM", 6.0, 25.0, "lr", "reduction guide: sleeve length"),
    "reduction_barre_mm": ("REDUCTION_BARRE_MM", 3.0, 12.0, "tb", "reduction guide: bar thickness"),
}


class parametres_du_cas:
    """Applies the dimensions chosen for a case (prescription > parametres_guide) to the settings of parametres.py, for
    the duration of a construction (limited by PARAMETRES_GUIDE; a missing or invalid value keeps its default value),
    then restores the default values. One construction at a time per process (server: single computation thread)."""

    def __init__(self, pr):
        self.demandes = dict((pr or {}).get("parametres_guide") or {})
        self.anciens, self.appliques = {}, {}

    def __enter__(self):
        self.defauts = valeurs_parametres()            # values of parametres.py before the settings of the case
        for cle, x in self.demandes.items():
            if cle not in PARAMETRES_GUIDE:
                continue
            attr, lo, hi = PARAMETRES_GUIDE[cle][:3]
            try:
                val = float(x)
            except (TypeError, ValueError):
                continue
            if not np.isfinite(val):
                continue
            self.anciens[attr] = getattr(P, attr)
            setattr(P, attr, float(np.clip(val, lo, hi)))
            self.appliques[cle] = getattr(P, attr)
        return self

    def __exit__(self, *exc):
        for attr, val in self.anciens.items():
            setattr(P, attr, val)
        return False


def valeurs_parametres():
    """Current values of the parameters of the generic guide (keys of the prescription)."""
    return {cle: getattr(P, attr) for cle, (attr, *_r) in PARAMETRES_GUIDE.items()}


PARAMETRES_DEFAUT = valeurs_parametres()      # values of parametres.py at loading (before any setting of a case)


VIDE = np.float32(-1e3)          # height of a column without bone (height maps)
COMPENSATION_MM = 0.04           # the isosurface interpolates the distance linearly between the nodes: on a convex bone it
                                 # goes up to ≈ 0.03 mm too close; the clearance aimed at is J + 0.04 mm to guarantee d ≥ J
FROTTEMENT_MM3 = 0.5             # two parts that slide against each other with an interpenetration below 0.5 mm³
                                 # (slot walls over their whole height: a few µm thick) rub without blocking
# searches in the k-d trees (scipy) shared over all the cores (5 times faster on 10 cores); a limit
# set by OMP_NUM_THREADS (campaigns: several guides in parallel) is respected
FILS = int(os.environ.get("OMP_NUM_THREADS") or 0) or -1
TOL_OMBRE_MM = 0.5               # the constraint “no undercut” is lowered by 0.5 mm (vertically): on
                                 # the visible face of the bone, the exact clearance d ≥ J decides (the height map,
                                 # sampled at 0.3 mm, overestimates the bone on slopes); close to the silhouette, the draft
                                 # cone is almost vertical: 0.5 mm vertical = 0.04 mm lateral for 5°


# --------------------------------------------------------------------------- geometry
def unitaire(v):
    v = np.asarray(v, float)
    n = np.linalg.norm(v)
    return v / n if n > 0 else v


def perp(a, axe):
    """Component of a perpendicular to axe (unit vector), normalised."""
    a = np.asarray(a, float)
    return unitaire(a - (a @ axe) * axe)


def base(e0, e2):
    """Right-handed orthonormal frame (rows e0, e1, e2): e0 imposed, e2 ≈ the e2 given."""
    e0 = unitaire(e0)
    e2 = perp(e2, e0)
    return np.vstack([e0, np.cross(e2, e0), e2])


def smin(a, b, k):
    """Smooth minimum (union with a fillet of radius ≈ k) of two fields."""
    h = np.clip(0.5 + 0.5 * (b - a) / k, 0.0, 1.0)
    return b + (a - b) * h - k * h * (1.0 - h)


def angle_deg(a, b):
    return float(np.degrees(np.arccos(np.clip(unitaire(a) @ unitaire(b), -1.0, 1.0))))


# --------------------------------------------------------------------------- meshes
def lire_maillage(chemin):
    """Mesh (vertices, triangles): .bin format of the application (number of vertices, number of triangles, float32, uint32) or STL."""
    chemin = Path(chemin)
    if chemin.suffix.lower() == ".bin":
        b = chemin.read_bytes()
        nv, nf = (int(x) for x in np.frombuffer(b, np.uint32, 2))
        v = np.frombuffer(b, np.float32, nv * 3, 8).reshape(-1, 3).astype(float)
        f = np.frombuffer(b, np.uint32, nf * 3, 8 + nv * 12).reshape(-1, 3).astype(np.int64)
        return v, f
    import trimesh
    m = trimesh.load(chemin, force="mesh", process=True)
    return np.asarray(m.vertices, float), np.asarray(m.faces, np.int64)


def ecrire_bin(chemin, v, f):
    Path(chemin).write_bytes(np.array([len(v), len(f)], np.uint32).tobytes() + np.asarray(v, np.float32).tobytes()
                             + np.asarray(f, np.uint32).tobytes())


def polydata(v, f):
    pts = vtk.vtkPoints()
    pts.SetData(ns.numpy_to_vtk(np.ascontiguousarray(v, float), deep=True))
    cel = vtk.vtkCellArray()
    cel.SetData(ns.numpy_to_vtkIdTypeArray(np.arange(0, 3 * len(f) + 1, 3, dtype=np.int64), deep=True),
                ns.numpy_to_vtkIdTypeArray(np.ascontiguousarray(f, np.int64).ravel(), deep=True))
    p = vtk.vtkPolyData()
    p.SetPoints(pts)
    p.SetPolys(cel)
    return p


def vers_manifold(v, f):
    mesh = m3d.Mesh(vert_properties=np.ascontiguousarray(v, np.float32), tri_verts=np.ascontiguousarray(f, np.uint32))
    man = m3d.Manifold(mesh)
    if man.status() != m3d.Error.NoError:
        mesh.merge()
        man = m3d.Manifold(mesh)
    if man.status() != m3d.Error.NoError:
        raise ValueError(f"non-manifold mesh ({man.status()})")
    return man


def depuis_manifold(man):
    mesh = man.to_mesh()
    return np.asarray(mesh.vert_properties[:, :3], float), np.asarray(mesh.tri_verts, np.int64)


def boite_m(centre, axes, demi):
    """Exact box: centre, 3 right-handed orthonormal axes, half-dimensions."""
    A = np.column_stack(axes)
    demi = np.asarray(demi, float)
    return m3d.Manifold.cube(tuple(2 * demi)).transform(np.column_stack([A, np.asarray(centre) - A @ demi]))


def cylindre_m(a, o, t0, t1, r, segments=48):
    """Exact cylinder of axis (a, o) between the abscissas t0 and t1."""
    return cone_m(a, o, t0, t1, r, r, segments)


def cone_m(a, o, t0, t1, r0, r1, segments=48):
    """Exact truncated cone of axis (a, o): radius r0 at abscissa t0, r1 at t1 (entry chamfers)."""
    o = unitaire(o)
    b1 = perp([1.0, 0, 0] if abs(o[0]) < 0.9 else [0, 1.0, 0], o)
    b2 = np.cross(o, b1)
    M = np.column_stack([b1, b2, o, np.asarray(a) + t0 * o])
    return m3d.Manifold.cylinder(float(t1 - t0), float(r0), float(r1), segments).transform(M)


def transformation_reelle(pr, plans):
    """Correction obtained in the operating room (frame of the bone, proximal fragment fixed). It is T of the
    prescription, except for a closing wedge: each saw cut removes the thickness of the blade s, centred on its plane; when
    the surgeon closes the wedge until the bone surfaces touch, the distal fragment moves further by s towards proximal,
    along the normal to the 1st plane. Without this compensation of the kerf, a fit within 0.1 mm would not assemble."""
    T = np.asarray(pr["correction"]["T_4x4"], float).copy()
    if pr["strategie"]["type_coin"] == "fermeture" and len(plans) == 2:
        T[:3, 3] -= P.GUIDE_LAME_MM * unitaire(plans[0][1])
    return T


def appliquer(T, x):
    """4 × 4 rigid transformation applied to points (…, 3)."""
    T = np.asarray(T, float)
    return np.asarray(x, float) @ T[:3, :3].T + T[:3, 3]


def profondeurs_fentes(pr):
    """Depth of each slot: “charniere” (the blade stops at the hinge) or “complete” (down to the opposite
    cortex); the one of the prescription, otherwise from the osteotomy (complete if prescribed or if a derotation is needed)."""
    st = pr["strategie"]
    derot = float(pr.get("correction", {}).get("derotation_deg", 0) or 0)
    complete = bool(st.get("osteotomie_complete", abs(derot) >= 1))
    return [x.get("profondeur") or ("complete" if complete else "charniere") for x in pr.get("plans_coupe", [])]


def echantillons(v, f, pas, graine=0):
    """Points on the surface (vertices + points drawn in each triangle, ≈ 8 per pixel of side `pas`)."""
    tri = v[f]
    aire = 0.5 * np.linalg.norm(np.cross(tri[:, 1] - tri[:, 0], tri[:, 2] - tri[:, 0]), axis=1)
    k = np.ceil(aire / (pas * pas / 8)).astype(np.int64)
    idx = np.repeat(np.arange(len(f)), k)
    r1, r2 = np.random.default_rng(graine).random((2, len(idx)))
    s = np.sqrt(r1)
    pts = (1 - s)[:, None] * tri[idx, 0] + (s * (1 - r2))[:, None] * tri[idx, 1] + (s * r2)[:, None] * tri[idx, 2]
    return np.vstack([v[np.unique(f)], pts])


def dist2_point_triangle(p, a, b, c, point=False):
    """Square of the exact distance from points p to triangles (a, b, c), broadcastable arrays (…, 3): closest
    point through the Voronoi regions of the triangle (Ericson, Real-Time Collision Detection, § 5.1.5). point=True:
    also returns the closest point."""
    ab, ac, ap = b - a, c - a, p - a
    d1, d2 = np.einsum("...i,...i", ab, ap), np.einsum("...i,...i", ac, ap)
    bp = p - b
    d3, d4 = np.einsum("...i,...i", ab, bp), np.einsum("...i,...i", ac, bp)
    cp = p - c
    d5, d6 = np.einsum("...i,...i", ab, cp), np.einsum("...i,...i", ac, cp)
    va, vb, vc = d3 * d6 - d5 * d4, d5 * d2 - d1 * d6, d1 * d4 - d3 * d2
    sur = lambda x: np.where(x == 0, 1.0, x)
    den = 1.0 / sur(va + vb + vc)
    q = a + ab * (vb * den)[..., None] + ac * (vc * den)[..., None]            # inside of the face
    # from the lowest to the highest priority (in the algorithm, the tests are made in the reverse order)
    m = (va <= 0) & (d4 - d3 >= 0) & (d5 - d6 >= 0)                              # edge BC
    q = np.where(m[..., None], b + (c - b) * ((d4 - d3) / sur((d4 - d3) + (d5 - d6)))[..., None], q)
    m = (vb <= 0) & (d2 >= 0) & (d6 <= 0)                                        # edge AC
    q = np.where(m[..., None], a + ac * (d2 / sur(d2 - d6))[..., None], q)
    q = np.where(((d6 >= 0) & (d5 <= d6))[..., None], c, q)                      # vertex C
    m = (vc <= 0) & (d1 >= 0) & (d3 <= 0)                                        # edge AB
    q = np.where(m[..., None], a + ab * (d1 / sur(d1 - d3))[..., None], q)
    q = np.where(((d3 >= 0) & (d4 <= d3))[..., None], b, q)                      # vertex B
    q = np.where(((d1 <= 0) & (d2 <= 0))[..., None], a, q)                       # vertex A
    d2_ = np.einsum("...i,...i", p - q, p - q)
    return (d2_, q) if point else d2_


class DistanceSurface:
    """Exact (unsigned) distance from points to a triangulated surface. Candidate triangles: those of the k closest
    surface samples (k-d tree, dense samples that know their triangle), then exact point-triangle
    distance. Replaces vtkImplicitPolyDataDistance, whose evaluation crashed intermittently (VTK 9.7)."""

    def __init__(self, v, f, pas=0.3, zone=None):
        v, f = np.asarray(v, float), np.asarray(f, np.int64)
        if zone is not None:                                   # only the triangles that touch the useful zone
            lo, hi = zone                                      # (bounding box of the triangle: a long triangle
            t = v[f]                                           # whose centre is far away can cross it)
            f = f[np.all(t.max(1) > lo, axis=1) & np.all(t.min(1) < hi, axis=1)]
        self.v, self.f = v, f
        self.vide = len(f) == 0                                # no triangle in the zone: infinite distance
        if self.vide:
            return
        tri = v[f]
        aire = 0.5 * np.linalg.norm(np.cross(tri[:, 1] - tri[:, 0], tri[:, 2] - tri[:, 0]), axis=1)
        n = np.maximum(1, np.ceil(aire / (pas * pas / 2)).astype(np.int64))        # ≥ 1 sample (centre) per triangle
        self.ti = np.repeat(np.arange(len(f)), n)
        r1, r2 = np.random.default_rng(1).random((2, len(self.ti)))
        r1[np.r_[0, np.cumsum(n)[:-1]]], r2[np.r_[0, np.cumsum(n)[:-1]]] = 4 / 9, 0.5   # first sample = centre
        s_ = np.sqrt(r1)
        t = tri[self.ti]
        pts = (1 - s_)[:, None] * t[:, 0] + (s_ * (1 - r2))[:, None] * t[:, 1] + (s_ * r2)[:, None] * t[:, 2]
        self.arbre = cKDTree(pts)

    def __call__(self, q, k=6, bloc=150_000):
        q = np.asarray(q, float)
        if self.vide:
            return np.full(len(q), np.inf)
        k = min(k, self.arbre.n)
        out = np.empty(len(q))
        for i in range(0, len(q), bloc):
            qq = q[i:i + bloc]
            _, idx = self.arbre.query(qq, k=k, workers=FILS)
            idx = idx.reshape(len(qq), -1)
            T = self.f[self.ti[idx]]
            out[i:i + bloc] = np.sqrt(dist2_point_triangle(qq[:, None, :], self.v[T[..., 0]], self.v[T[..., 1]], self.v[T[..., 2]]).min(1))
        return out

    def plus_proche(self, q, k=6):
        """Exact distance and closest point of the surface, for each point q."""
        q = np.asarray(q, float)
        _, idx = self.arbre.query(q, k=min(k, self.arbre.n), workers=FILS)
        idx = idx.reshape(len(q), -1)
        T = self.f[self.ti[idx]]
        d2, pts = dist2_point_triangle(q[:, None, :], self.v[T[..., 0]], self.v[T[..., 1]], self.v[T[..., 2]], point=True)
        j = d2.argmin(1)
        return np.sqrt(d2[np.arange(len(q)), j]), pts[np.arange(len(q)), j]


def distance_exacte(poly_ou_maillage, pts, marge=6.0):
    """Exact unsigned distance from points to a surface (mesh (v, f)), limited to the triangles close to the points."""
    v, f = poly_ou_maillage
    pts = np.asarray(pts, float)
    zone = (pts.min(0) - marge, pts.max(0) + marge)
    return DistanceSurface(v, f, zone=zone)(pts)


# --------------------------------------------------------------------------- grid and fields
class Grille:
    """Regular grid of step h in the frame (K, R): q = R (p − K). Fields: arrays (n0, n1, n2) float32."""

    def __init__(self, K, R, lo, hi, h):
        self.K, self.R, self.h = np.asarray(K, float), np.asarray(R, float), float(h)
        self.lo = np.asarray(lo, float)
        self.n = np.ceil((np.asarray(hi, float) - self.lo) / h).astype(int) + 1
        self.q = [(self.lo[i] + h * np.arange(self.n[i])).astype(np.float32) for i in range(3)]

    def vers(self, p):
        return (np.asarray(p, float) - self.K) @ self.R.T

    def vec(self, d):
        return np.asarray(d, float) @ self.R.T

    def depuis(self, q):
        return self.K + np.asarray(q, float) @ self.R

    def tranche(self, pts_q, marge):
        """Indices of the sub-grid that contains the points (frame of the grid) within `marge`."""
        lo, hi = np.min(pts_q, 0) - marge, np.max(pts_q, 0) + marge
        a = np.clip(np.floor((lo - self.lo) / self.h).astype(int), 0, self.n)
        b = np.clip(np.ceil((hi - self.lo) / self.h).astype(int) + 1, 0, self.n)
        return tuple(slice(int(x), int(y)) for x, y in zip(a, b))

    def sous_grille(self, sl):
        """Sub-grid aligned with this one (same nodes) for the index slices sl."""
        g = Grille.__new__(Grille)
        g.K, g.R, g.h = self.K, self.R, self.h
        g.q = [self.q[i][sl[i]] for i in range(3)]
        g.lo = np.array([float(x[0]) for x in g.q])
        g.n = np.array([len(x) for x in g.q])
        return g

    def plan(self, p, n, sl=None):
        """Signed distance to the plane (p, n), given in the frame of the grid (n unit vector)."""
        sl = sl or (slice(None),) * 3
        c = [(self.q[i][sl[i]] - np.float32(p[i])) * np.float32(n[i]) for i in range(3)]
        return c[0][:, None, None] + c[1][None, :, None] + c[2][None, None, :]

    def dist2(self, a, sl=None):
        sl = sl or (slice(None),) * 3
        c = [(self.q[i][sl[i]] - np.float32(a[i])) ** 2 for i in range(3)]
        return c[0][:, None, None] + c[1][None, :, None] + c[2][None, None, :]


def champ_boite(gr, c, axes, demi, sl=None):
    F = None
    for ax, dm in zip(axes, demi):
        x = np.abs(gr.plan(c, ax, sl)) - np.float32(dm)
        F = x if F is None else np.maximum(F, x)
    return F


def champ_boite_arrondie(gr, c, axes, demi, r, sl=None):
    """Box with edges rounded at radius r: exact signed distance (fewer sharp edges: gloves, tissues, printing)."""
    q = [np.abs(gr.plan(c, ax, sl)) - np.float32(dm - r) for ax, dm in zip(axes, demi)]
    dehors = np.sqrt(np.maximum(q[0], 0) ** 2 + np.maximum(q[1], 0) ** 2 + np.maximum(q[2], 0) ** 2)
    return dehors + np.minimum(np.maximum(np.maximum(q[0], q[1]), q[2]), 0) - np.float32(r)


def champ_cylindre(gr, a, o, r, t0, t1, sl=None):
    t = gr.plan(a, o, sl)
    rho = np.sqrt(np.maximum(gr.dist2(a, sl) - t * t, 0))
    return np.maximum(rho - np.float32(r), np.maximum(np.float32(t0) - t, t - np.float32(t1)))


def champ_capsule(gr, a, b, r, sl=None):
    """Capsule of radius r around the segment [a, b] (frame of the grid): distance to the segment minus r."""
    ab = np.asarray(b, float) - np.asarray(a, float)
    L = float(np.linalg.norm(ab))
    proj = gr.plan(a, ab / L, sl)                                  # (p − a)·ab / L
    t = np.clip(proj / np.float32(L), 0, 1)
    d2 = gr.dist2(a, sl) - 2 * t * proj * np.float32(L) + t * t * np.float32(L * L)
    return np.sqrt(np.maximum(d2, 0)) - np.float32(r)


def champ_secteur(gr, a, axe, c0, A):
    """Negative inside the dihedral of angle ± A around the direction c0, whose edge is the line (a, axe)."""
    s0 = np.cross(axe, c0)
    n1, n2 = np.sin(A) * c0 - np.cos(A) * s0, np.sin(A) * c0 + np.cos(A) * s0
    return np.maximum(-gr.plan(a, n1), -gr.plan(a, n2))


def distance_signee(gr, v, f, bande):
    """Signed distance to the bone at the nodes (negative inside): exact sign by voxelisation (rays), exact value
    within `bande` mm of the surface, approximate (Maurer) beyond."""
    poly = polydata(gr.vers(v), f)
    n0, n1, n2 = (int(x) for x in gr.n)
    st = vtk.vtkPolyDataToImageStencil()
    st.SetInputData(poly)
    st.SetOutputOrigin(*gr.lo)
    st.SetOutputSpacing(gr.h, gr.h, gr.h)
    st.SetOutputWholeExtent(0, n0 - 1, 0, n1 - 1, 0, n2 - 1)
    im = vtk.vtkImageStencilToImage()
    im.SetInputConnection(st.GetOutputPort())
    im.SetInsideValue(1)
    im.SetOutsideValue(0)
    im.SetOutputScalarTypeToUnsignedChar()
    im.Update()
    masque = ns.vtk_to_numpy(im.GetOutput().GetPointData().GetScalars()).reshape(n2, n1, n0)
    img = sitk.GetImageFromArray(masque.astype(np.uint8))
    img.SetSpacing((gr.h,) * 3)
    dm = sitk.SignedMaurerDistanceMap(img, insideIsPositive=False, squaredDistance=False, useImageSpacing=True)
    d = sitk.GetArrayFromImage(dm).astype(np.float32).transpose(2, 1, 0).copy()
    dedans = masque.transpose(2, 1, 0).astype(bool)
    # exact value only outside the bone, in the band where the guide may exist (inside: the sign is enough)
    sel = np.nonzero((d > -gr.h) & (d < bande + gr.h))
    pts = np.column_stack([gr.q[0][sel[0]], gr.q[1][sel[1]], gr.q[2][sel[2]]])
    if len(pts):                                   # (a neighbouring bone may touch the box without coming close to nodes)
        ex = distance_exacte((gr.vers(v), f), pts).astype(np.float32)
        d[sel] = np.where(dedans[sel], -ex, ex)
    return d, int(len(pts))


def distance_voisin(gr, v, f, bande):
    """Signed distance to a neighbouring bone, computed only on the sub-grid that surrounds it (within bande + 2 mm):
    (slices, distances), or None if it is outside the grid. Saves memory: the patella or a fabella only occupies
    a small part of the grid of the guide."""
    sl = gr.tranche(gr.vers(v), bande + 2.0)
    if any(x.stop - x.start < 3 for x in sl):
        return None
    return sl, distance_signee(gr.sous_grille(sl), v, f, bande)[0]


def carte_hauteur(ech, g, a1, a2, o, pas, forme):
    """Maximum height of the bone along g, per pixel of the plane (a1, a2) (origin o, step); VIDE without bone."""
    i = np.rint((ech @ a1 - o[0]) / pas).astype(np.int64)
    j = np.rint((ech @ a2 - o[1]) / pas).astype(np.int64)
    ok = (i >= 0) & (i < forme[0]) & (j >= 0) & (j < forme[1])
    Hm = np.full(forme, VIDE, np.float32)
    np.maximum.at(Hm, (i[ok], j[ok]), (ech[ok] @ g).astype(np.float32))
    return ndimage.grey_closing(Hm, size=(3, 3))       # plugs the isolated pixels without a sample


def depouille(Hm, pas, J, alpha, rayon=2.0):
    """Forbidden height: upper envelope of the bone dilated by J (spherical caps), extended downwards by a
    cone of half-angle `alpha` (draft), then lowered by TOL_OMBRE_MM."""
    r = int(np.ceil(rayon / pas))
    yy, xx = np.mgrid[-r:r + 1, -r:r + 1] * pas
    dd = np.hypot(yy, xx)
    S = np.where(dd <= J, np.sqrt(np.maximum(J * J - dd * dd, 0)), -(dd - J) / np.tan(alpha)).astype(np.float32)
    return ndimage.grey_dilation(Hm, footprint=dd <= rayon, structure=S) - np.float32(TOL_OMBRE_MM)


def ombre(gr, ech_q, g, J, alpha):
    """Field “under the bone” seen from the direction g (frame of the grid): > 0 where material would catch the bone
    (bone dilated by J, draft cone) during a removal along g."""
    g = unitaire(g)
    if abs(g[0]) > 1 - 1e-9:                          # direction of the grid: map over the columns (q1, q2)
        Hm = carte_hauteur(ech_q, g, np.array([0, 1.0, 0]), np.array([0, 0, 1.0]), gr.lo[1:], gr.h, tuple(gr.n[1:]))
        return depouille(Hm, gr.h, J, alpha)[None, :, :] - gr.q[0][:, None, None] * np.float32(g[0])
    a1 = perp([0, 0, 1.0], g)
    a2 = np.cross(g, a1)
    coins = np.array([[gr.q[0][i], gr.q[1][j], gr.q[2][k]] for i in (0, -1) for j in (0, -1) for k in (0, -1)])
    c1, c2 = coins @ a1, coins @ a2
    o = (c1.min() - 3, c2.min() - 3)
    forme = (int(np.ceil((np.ptp(c1) + 6) / gr.h)) + 1, int(np.ceil((np.ptp(c2) + 6) / gr.h)) + 1)
    Hm = depouille(carte_hauteur(ech_q, g, a1, a2, o, gr.h, forme), gr.h, J, alpha)
    u1 = (gr.plan(np.zeros(3), a1) - np.float32(o[0])) / np.float32(gr.h)
    u2 = (gr.plan(np.zeros(3), a2) - np.float32(o[1])) / np.float32(gr.h)
    hv = ndimage.map_coordinates(Hm, [u1.ravel(), u2.ravel()], order=1, mode="constant", cval=float(VIDE))
    return hv.reshape(u1.shape).astype(np.float32) - gr.plan(np.zeros(3), g)


def sans_parties_fines(gr, F, epaisseur_min):
    """Removes the parts of the solid {F < 0} thinner than `epaisseur_min` (bevelled lips at the edge of the shell, which
    would break when printing): morphological opening by a ball, then the material is only kept within one
    grid step of the opened solid. The exact surfaces (bearing at J, faces of the towers) do not move."""
    r = max(1, int(round(epaisseur_min / 2 / gr.h)))
    zz, yy, xx = np.mgrid[-r:r + 1, -r:r + 1, -r:r + 1]
    boule = xx * xx + yy * yy + zz * zz <= r * r
    plein = F < 0
    ouvert = ndimage.binary_opening(plein, structure=boule)
    retire = int(plein.sum() - (plein & ouvert).sum())
    img = sitk.GetImageFromArray(ouvert.transpose(2, 1, 0).astype(np.uint8))
    img.SetSpacing((gr.h,) * 3)
    d = sitk.GetArrayFromImage(sitk.SignedMaurerDistanceMap(img, insideIsPositive=False, squaredDistance=False,
                                                            useImageSpacing=True)).transpose(2, 1, 0)
    return np.maximum(F, d.astype(np.float32) - np.float32(gr.h)), retire


def isosurface(gr, F):
    """Surface F = 0 (Flying Edges) -> manifold solid in the frame of the bone."""
    F = F.copy()
    F[[0, -1], :, :] = 1.0
    F[:, [0, -1], :] = 1.0
    F[:, :, [0, -1]] = 1.0
    F[F == 0] = np.float32(1e-6)
    img = vtk.vtkImageData()
    img.SetDimensions(*(int(x) for x in gr.n))
    img.SetSpacing(gr.h, gr.h, gr.h)
    img.SetOrigin(*gr.lo)
    img.GetPointData().SetScalars(ns.numpy_to_vtk(np.ascontiguousarray(F.transpose(2, 1, 0)).ravel(), deep=True))
    fe = vtk.vtkFlyingEdges3D()
    fe.SetInputData(img)
    fe.SetValue(0, 0.0)
    fe.ComputeNormalsOff()
    fe.ComputeGradientsOff()
    fe.ComputeScalarsOff()
    fe.Update()
    out = fe.GetOutput()
    if out.GetNumberOfPoints() == 0:
        raise ValueError("empty isosurface")
    q = ns.vtk_to_numpy(out.GetPoints().GetData()).astype(float)
    t = ns.vtk_to_numpy(out.GetPolys().GetConnectivityArray()).reshape(-1, 3).astype(np.int64)
    v = gr.depuis(q)
    a, b, c = v[t[:, 0]], v[t[:, 1]], v[t[:, 2]]
    if np.einsum("ij,ij->i", a, np.cross(b, c)).sum() < 0:      # negative signed volume: triangles flipped
        t = t[:, ::-1]
    return vers_manifold(v, t)


def section_os(poly, p, n, hh, ll, K):
    """Outline of the bone in the plane (p, n) around K: extents along ll (length of the slot) and hh
    (towards the bearing face), coordinates relative to p. The outline kept is the largest of those that surround K
    (a possible medullary canal is ignored), otherwise the one closest to K."""
    pl = vtk.vtkPlane()
    pl.SetOrigin(*p)
    pl.SetNormal(*n)
    cut = vtk.vtkCutter()
    cut.SetInputData(poly)
    cut.SetCutFunction(pl)
    con = vtk.vtkPolyDataConnectivityFilter()
    con.SetInputConnection(cut.GetOutputPort())
    con.SetExtractionModeToAllRegions()
    con.ColorRegionsOn()
    con.Update()
    out = con.GetOutput()
    if out.GetNumberOfPoints() == 0:
        raise ValueError("the cut plane does not cross the bone")
    pts = ns.vtk_to_numpy(out.GetPoints().GetData()).astype(float)
    reg = ns.vtk_to_numpy(out.GetPointData().GetArray("RegionId"))
    kh, kl = (K - p) @ hh, (K - p) @ ll
    meilleur, entoure = None, []
    for r in np.unique(reg):
        q = pts[reg == r] - p
        h_, l_ = q @ hh, q @ ll
        info = dict(lmin=l_.min(), lmax=l_.max(), hmin=h_.min(), hmax=h_.max(), hc=float(np.mean(h_)), n=len(q),
                    dist=float(np.min(np.hypot(h_ - kh, l_ - kl))))
        if info["lmin"] < kl < info["lmax"] and info["hmin"] < kh < info["hmax"]:
            entoure.append(info)
        if meilleur is None or info["dist"] < meilleur["dist"]:
            meilleur = info
    if entoure:
        meilleur = max(entoure, key=lambda x: (x["lmax"] - x["lmin"]) * (x["hmax"] - x["hmin"]))
    return {k: float(x) for k, x in meilleur.items()}


def dans_secteur(pts, a, axe, c0, A):
    q = pts - a
    q = q - np.outer(q @ axe, axe)
    s0 = np.cross(axe, c0)
    return np.abs(np.arctan2(q @ s0, q @ c0)) <= A


def lire_broches(pr):
    """Pins of the prescription (two per fragment since 09/12/2026), sorted and named P1, P2 (proximal, from the
    closest to the osteotomy to the furthest), D1, D2 (distal)."""
    src = pr.get("broches_reduction") or pr.get("broches") or []
    K = np.array(pr["guide"]["centre_section"], float)
    out = []
    for b in src:
        a, d = np.array(b["point_axe"], float), unitaire(b["direction"])
        out.append({"fragment": b["fragment"], "a": a, "d": d, "dist_K": float(np.linalg.norm(a - K)),
                    "hauteur_manchon": b.get("hauteur_manchon_mm")})
    res = []
    for frag, lettre in (("proximal", "P"), ("distal", "D")):
        g = sorted([x for x in out if x["fragment"] == frag], key=lambda x: x["dist_K"])
        for i, x in enumerate(g):
            x["nom"] = f"{lettre}{i + 1}"
            res.append(x)
    return res


def volume_pieces(man):
    return sorted(man.decompose(), key=lambda m: m.volume(), reverse=True)


def cote_plan(man, p, n):
    """Mean signed distance from the vertices of a part to the plane (p, n)."""
    v, _ = depuis_manifold(man)
    return float(np.mean((v - p) @ n))


def retrait_libre(poly_os, pts, r, longueur=50.0, n_max=4000):
    """Ray casting: number of points of the part whose removal path (direction r, 50 mm) meets the bone.
    Only the actual hits count (the value returned by vtkOBBTree is not reliable without a hit)."""
    loc = vtk.vtkStaticCellLocator()
    loc.SetDataSet(poly_os)
    loc.BuildLocator()
    if len(pts) > n_max:
        pts = pts[np.random.default_rng(0).choice(len(pts), n_max, replace=False)]
    P_, ids = vtk.vtkPoints(), vtk.vtkIdList()
    touches = 0
    for x in pts:
        ids.Reset()
        loc.IntersectWithLine(x + 0.01 * r, x + longueur * r, P_, ids)
        touches += ids.GetNumberOfIds() > 0
    return int(touches), int(len(pts))


def dedans(poly, pts):
    """Points inside the closed surface (test by rays, VTK)."""
    pp = vtk.vtkPolyData()
    P_ = vtk.vtkPoints()
    P_.SetData(ns.numpy_to_vtk(np.ascontiguousarray(pts, float), deep=True))
    pp.SetPoints(P_)
    sel = vtk.vtkSelectEnclosedPoints()
    sel.SetInputData(pp)
    sel.SetSurfaceData(poly)
    sel.Update()
    return ns.vtk_to_numpy(sel.GetOutput().GetPointData().GetArray("SelectedPoints")).astype(bool)


def jeu_controle(maillage, pts, interpenetration=None):
    """Clearance (distance to the bone) of each point, negative if it is inside the bone. The value comes from the exact
    distance to the closest triangle. The sign: if the exact interpenetration volume (manifold3d boolean) is zero, no point
    is inside the bone; otherwise (or if the bone is not a valid solid), inclusion test by rays close to the bone (the sign
    “by the normals” of VTK is sometimes wrong far from the bone, and the ray test of VTK gives rare false positives)."""
    a = distance_exacte(maillage, pts)
    if interpenetration is not None and interpenetration < 1e-3:
        return a
    pres = np.nonzero(a < 3.0)[0]
    if len(pres):
        a[pres[dedans(polydata(*maillage), pts[pres])]] *= -1
    return a


def mesures_piece(man, nom):
    v, f = depuis_manifold(man)
    return {"piece": nom, "volume_cm3": round(man.volume() / 1000, 3),
            "masse_g": round(man.volume() / 1000 * P.DENSITE_IMPRESSION_G_CM3, 2),
            "dimensions_mm": [round(float(x), 1) for x in np.ptp(v, axis=0)], "triangles": int(len(f))}


def assurer_jeu(man, v_os, f_os, J, depl_max=0.15):
    """Guarantees the clearance J at the vertices of the guide: the isosurface interpolates the distance linearly between
    the nodes and may pass a little too close to the bone where the distance is not smooth (concave junction, edge). Each
    vertex closer than J is pushed along the normal to the bone up to J + 0.005 mm (at most depl_max, topology unchanged)."""
    gv, gf = depuis_manifold(man)
    ds = DistanceSurface(v_os, f_os, zone=(gv.min(0) - 2, gv.max(0) + 2))
    if ds.vide:
        return man, 0
    d0 = ds(gv)
    i = np.nonzero(d0 < J)[0]
    if not len(i):
        return man, 0
    d, q = ds.plus_proche(gv[i])
    i_ok = (J + 0.005 - d <= depl_max) & (d > 1e-6)
    gv = gv.copy()
    gv[i[i_ok]] = q[i_ok] + (gv[i[i_ok]] - q[i_ok]) * ((J + 0.005) / d[i_ok])[:, None]
    try:
        return vers_manifold(gv, gf), int(i_ok.sum())
    except ValueError:
        return man, 0


def etanche_stl(chemin):
    """Reads the STL back like a printing software (merged vertices): watertight?"""
    import trimesh
    m = trimesh.load(chemin, force="mesh", process=True)
    return bool(m.is_watertight), bool(m.is_winding_consistent)


def decoller_pincements(v, f, eps=2e-3):
    """Pinches: distinct vertices of the solid (topologically) at the same position, where two sheets of the surface
    touch. An STL has no indices: read back, these vertices merge and the neighbouring edge becomes shared by 4 faces
    (not watertight). Each coincident vertex is moved by eps (2 µm) towards the centre of its own triangles."""
    q = np.round(np.asarray(v, np.float32).astype(np.float64) * 1e5).astype(np.int64)
    _, inv, cnt = np.unique(q, axis=0, return_inverse=True, return_counts=True)
    dup = cnt[inv.ravel()] > 1
    if not dup.any():
        return v, 0
    acc, n = np.zeros_like(v), np.zeros(len(v))
    cen = v[f].mean(1)
    for k in range(3):
        np.add.at(acc, f[:, k], cen)
        np.add.at(n, f[:, k], 1.0)
    vers = acc / np.maximum(n, 1.0)[:, None] - v
    v = v.copy()
    v[dup] += eps * vers[dup] / np.maximum(np.linalg.norm(vers[dup], axis=1, keepdims=True), 1e-12)
    return v, int(dup.sum())


def exporter(man, chemin, nom):
    """Writes the STL and reads it back like a printing software. The booleans sometimes leave triangles of zero
    area once the vertices are rounded to float32 (STL format): the solid is rebuilt from the rounded
    vertices (merging), then simplified with an increasing tolerance (≤ 0.001 mm) as long as the STL read back is not
    watertight; as a last resort, the pinches (distinct coincident vertices) are separated by 2 µm."""
    v, f = depuis_manifold(man)
    try:
        base_ = vers_manifold(v.astype(np.float32).astype(float), f)
    except ValueError:
        base_ = man
    n_pinc = 0
    for tol in (0.0, 1e-4, 1e-3, "pincements"):
        if tol == "pincements":
            v, n_pinc = decoller_pincements(*depuis_manifold(m_))
            if not n_pinc:
                break
            try:
                m_ = vers_manifold(v.astype(np.float32).astype(float), f)
            except ValueError:
                break
        else:
            m_ = base_.simplify(tol) if tol else base_
        v, f = depuis_manifold(m_)
        ecrire_stl(chemin, v, f, nom)
        etanche, coherent = etanche_stl(chemin)
        if etanche:
            break
    return m_, v, f, {"etanche_stl": etanche, "orientation_coherente": coherent,
                      "tolerance_simplification_mm": tol if tol != "pincements" else 1e-3, "pincements_decolles": n_pinc}


def enveloppe_2d(pts):
    """Convex hull of 2D points (Andrew's monotone chain), counterclockwise; aligned points: 2 ends."""
    p = sorted({(round(float(x), 9), round(float(y), 9)) for x, y in pts})
    if len(p) <= 2:
        return np.array(p, float)
    croix = lambda o, a, b_: (a[0] - o[0]) * (b_[1] - o[1]) - (a[1] - o[1]) * (b_[0] - o[0])
    bas, haut = [], []
    for q in p:
        while len(bas) >= 2 and croix(bas[-2], bas[-1], q) <= 1e-9:
            bas.pop()
        bas.append(q)
    for q in reversed(p):
        while len(haut) >= 2 and croix(haut[-2], haut[-1], q) <= 1e-9:
            haut.pop()
        haut.append(q)
    return np.array(bas[:-1] + haut[:-1], float)


def dist_polygone(y, poly):
    """Distance from 2D points to the convex polygon `poly` (0 inside); 1 or 2 vertices: point or segment."""
    y = np.asarray(y, float)
    if len(poly) == 1:
        return np.linalg.norm(y - poly[0], axis=1)
    plein = len(poly) > 2
    d = np.full(len(y), np.inf)
    dedans = np.full(len(y), plein)
    for i in range(len(poly) if plein else 1):
        p0, p1 = poly[i], poly[(i + 1) % len(poly)]
        w = p1 - p0
        t = np.clip(((y - p0) @ w) / (w @ w), 0, 1)
        d = np.minimum(d, np.linalg.norm(y - (p0 + np.outer(t, w)), axis=1))
        if plein:
            dedans &= (w[0] * (y[:, 1] - p0[1]) - w[1] * (y[:, 0] - p0[0])) >= 0
    d[dedans] = 0.0
    return d


def dist_boite(pts, c, axes, demi):
    """Distance from points to a solid box (0 inside)."""
    r = np.asarray(pts, float) - c
    e = np.stack([np.maximum(np.abs(r @ a) - dm, 0.0) for a, dm in zip(axes, demi)], 1)
    return np.linalg.norm(e, axis=1)


def boite_grille(gr):
    """Bounding box of the grid in the frame of the bone."""
    coins = np.array([[gr.q[0][i], gr.q[1][j], gr.q[2][k]] for i in (0, -1) for j in (0, -1) for k in (0, -1)])
    c = gr.depuis(coins)
    return c.min(0), c.max(0)


class EntreOs:
    """Space BETWEEN the bone and its neighbouring bones (fibula, patella, fabellae), forbidden to the guide: the surgeon
    can neither slide a part into it (interosseous membrane, muscles, joint), nor drill there, nor let the blade out there.
    Slice by slice along the bone (layers of the grid, whose 3rd axis follows the bone), it is what the convex hull of the
    bone AND the neighbour adds to the convex hull of the bone alone (the shell thus keeps the hollows of the bone itself).
    Field (mm, frame of the grid): > 0 in this space (inwards), ≤ 0 elsewhere.
    ech_os_q, voisins_q: surface samples of the bone and of each neighbour, in coordinates of the grid."""

    def __init__(self, gr, ech_os_q, voisins_q, epaisseur=0.75):
        from scipy.spatial import ConvexHull, QhullError
        self.gr, self.couches = gr, {}                      # k -> [(equations of the common hull, of the bone alone)]
        for vq in voisins_q:
            if len(vq) < 3:
                continue
            k0 = max(int(np.floor((vq[:, 2].min() - epaisseur - gr.lo[2]) / gr.h)), 0)
            k1 = min(int(np.ceil((vq[:, 2].max() + epaisseur - gr.lo[2]) / gr.h)), int(gr.n[2]) - 1)
            for k in range(k0, k1 + 1):
                z = float(gr.q[2][k])
                b = ech_os_q[np.abs(ech_os_q[:, 2] - z) <= epaisseur, :2]
                n = vq[np.abs(vq[:, 2] - z) <= epaisseur, :2]
                if len(b) < 3 or len(n) < 1:
                    continue
                try:
                    eq_u, eq_b = ConvexHull(np.vstack([b, n])).equations, ConvexHull(b).equations
                except QhullError:                           # degenerate section (a few aligned points)
                    continue
                self.couches.setdefault(k, []).append((eq_u, eq_b))

    @staticmethod
    def _champ(p2, eq_u, eq_b):
        # signed distance (lower bound) to the two hulls: < 0 inside; in the space between the bones: inside the common one
        # and outside the one of the bone
        return np.minimum(-(p2 @ eq_u[:, :2].T + eq_u[:, 2]).max(1), (p2 @ eq_b[:, :2].T + eq_b[:, 2]).max(1))

    def champs(self):
        """(k, 2D field of layer k on the nodes (q0, q1)) for the layers where a neighbour is present."""
        X0, X1 = np.meshgrid(self.gr.q[0], self.gr.q[1], indexing="ij")
        p2 = np.column_stack([X0.ravel(), X1.ravel()]).astype(np.float64)
        for k, liste in self.couches.items():
            yield k, np.max([self._champ(p2, eu, eb) for eu, eb in liste], axis=0).reshape(X0.shape)


def voisins_proches(voisins, lo, hi, marge=2.0):
    """Neighbouring bones with at least one triangle touching the box (lo, hi): [(name, v, f, mask of the close triangles)]."""
    out = []
    for nom, vv, ff in voisins:
        t = vv[ff]
        m = np.all(t.max(1) > lo - marge, axis=1) & np.all(t.min(1) < hi + marge, axis=1)
        if m.any():
            out.append((nom, vv, ff, m))
    return out


def masque_cartilage(articulaire, n):
    """Boolean mask of the cartilage vertices: uint8 (≥ 128), boolean or real (≥ 0.5); None if missing or inconsistent."""
    if articulaire is None:
        return None
    a = np.asarray(articulaire)
    if len(a) != n:
        return None
    m = a >= 128 if a.dtype == np.uint8 else (a.astype(bool) if a.dtype == bool else a >= 0.5)
    return m if m.any() else None


# --------------------------------------------------------------------------- finishing
def chanfrein_fente(t, ws, ch, debord=0.3):
    """Chamfered entry of the slot of tower t: prism with a square section rotated by 45° around the slot, centred on
    the top of the tower; it opens the slot to ws + 2 ch at the top (45° slope) and goes 0.3 mm into the end
    walls (no faces coincident with those of the slot)."""
    s_ = t["sec"]
    a_ = np.sqrt(2.0) * (ch + ws / 2)
    c = t["p"] + t["h_top"] * t["hh"] + 0.5 * (s_["lmin"] + s_["lmax"]) * t["ll"]
    L = s_["lmax"] - s_["lmin"] + 2.0 + 2 * debord
    return boite_m(c, (unitaire(t["n"] + t["hh"]), unitaire(t["hh"] - t["n"]), t["ll"]), (a_ / 2, a_ / 2, L / 2))


# --------------------------------------------------------------------------- cutting guide
def guide_coupe(pr, v, f, journal=print, voisins=(), cart=None):
    """Cutting guide. voisins: [(name, vertices, triangles)] neighbouring bones to avoid (fibula, patella, fabellae), in
    the frame of the bone; cart: points of the joint cartilage of the bone (the bearing shell does not rest on it)."""
    J, E, Gd, W = P.GUIDE_JEU_MM, P.GUIDE_EPAISSEUR_MM, P.GUIDE_GUIDAGE_MM, P.GUIDE_PAROI_MM
    ws = P.GUIDE_LAME_MM + P.GUIDE_JEU_FENTE_MM          # width of the slot
    rh = (P.GUIDE_BROCHE_MM + P.GUIDE_JEU_BROCHE_MM) / 2   # radius of the pin holes
    Rs, Tt, k = rh + W, ws + 2 * W, P.GUIDE_CONGE_MM      # sleeve, thickness of the tower, fillet
    alpha, A, MARGE = np.radians(P.GUIDE_DEPOUILLE_DEG), np.radians(P.GUIDE_SECTEUR_DEG), P.GUIDE_MARGE_MM
    JV = P.GUIDE_JEU_VOISIN_MM

    g = pr["guide"]
    K = np.array(g["centre_section"], float)
    u, vd = unitaire(g["axe_os"]), unitaire(g["axe_distal"])      # proximal and distal axes (towards distal)
    b = unitaire(u + vd)
    H = np.array(pr["charniere"]["point"], float)
    plans = [(np.array(p["point"], float), unitaire(p["normale"])) for p in pr["plans_coupe"]]
    broches = lire_broches(pr)
    prox = [x for x in broches if x["fragment"] == "proximal"]
    dist = [x for x in broches if x["fragment"] == "distal"]
    if not prox or not dist:
        raise ValueError("prescription without proximal and distal pins")
    fp = unitaire(-np.mean([x["d"] for x in prox], 0))      # removal of the proximal half (along its pins)
    fd = unitaire(-np.mean([x["d"] for x in dist], 0))      # removal of the distal half
    # placement of the whole guide and direction of the slot towers: prescribed bearing face (surgical approach, entry
    # side of the blade); the pins may be rotated around the bone to avoid the cartilage or a neighbouring bone
    face = unitaire(g["face_appui"]) if g.get("face_appui") is not None else fp
    Hs, nsep = plans[0]                                      # separation plane of the halves: 1st cut
    P_haut, P_bas = prox[-1]["a"], dist[-1]["a"]

    poly = polydata(v, f)
    cen = v[f].mean(1)
    s_b = (cen - K) @ b
    garde = (s_b > (P_haut - K) @ b - MARGE - 35) & (s_b < (P_bas - K) @ b + MARGE + 35)
    ech = echantillons(v, f[garde], P.GUIDE_PAS_MM)

    # pins: height of the bone under each sleeve (face side) and exit on the other side
    for x in broches:
        o = -x["d"]
        rel = ech - x["a"]
        t = rel @ o
        rho = np.linalg.norm(rel - np.outer(t, o), axis=1)
        pres = rho < Rs
        x["t_os"] = float(t[pres].max()) if pres.any() else 0.0
        x["t_sortie"] = float(t[rho < rh].min()) if (rho < rh).any() else -10.0
        # sleeve: clearance + shell + guidance above the bone, or the prescribed height if it is shorter (shortened
        # by the planning so as not to hit a slot tower; never less than clearance + shell + 4 mm)
        hm = x.get("hauteur_manchon")
        x["t_haut"] = x["t_os"] + (J + E + Gd if hm is None else min(J + E + Gd, max(J + E + 4.0, float(hm))))

    # slot towers. Frame of each slot (n, hh, ll): ll along the slot, hh towards the bearing face (entry of the
    # blade). If the hinge is (almost) in the plane, the slot is parallel to it: the blade, pushed perpendicular
    # to the top of the tower, reaches the hinge at the same depth over the whole length of the slot (depth given
    # in the operating procedure). The top of each tower is at the guidance height g above the shell, at the highest
    # point of the bone in the slot. The 1st slot separates the two halves; in closing, the 2nd one is a closed slot.
    profs = profondeurs_fentes(pr)
    kdir = (pr.get("charniere") or {}).get("direction")

    def charniere_dans(n):
        """Hinge projected in the plane of normal n, oriented like the “bearing face” slot, and angle between the two."""
        ll0 = np.cross(n, perp(face, n))
        if kdir is None:
            return None, None
        k_ = np.asarray(kdir, float)
        k_ = k_ - (k_ @ n) * n
        if np.linalg.norm(k_) < 1e-6:
            return None, None
        k_ = unitaire(k_)
        k_ = k_ if k_ @ ll0 >= 0 else -k_
        return k_, angle_deg(k_, ll0)

    # a single decision for all the slots (the towers of a closing wedge stay parallel): if each slot
    # that stops at the hinge is almost parallel to it (≤ 30°), all the slots are aligned with the hinge
    # (it lies in both planes of a wedge); otherwise none (the depth given is then the one of the highest point
    # of the hinge: the blade does not reach it elsewhere)
    proj = [charniere_dans(n) for _p, n in plans]
    a_ch = [a_ for (k_, a_), pf in zip(proj, profs) if pf == "charniere" and a_ is not None]
    aligner = bool(a_ch) and max(a_ch) <= 30.0
    tours = []
    for i, (p, n) in enumerate(plans):
        hh = perp(face, n)
        ll = np.cross(n, hh)
        k_, angle_ch = proj[i]
        alignee = False
        if aligner and k_ is not None:                  # slot parallel to the hinge
            ll, hh, alignee = k_, np.cross(k_, n), True
        sec = section_os(poly, p, n, hh, ll, K)
        prof = profs[i] if i < len(profs) else "complete"
        if prof == "complete":                           # the blade goes through the opposite cortex
            h_stop = sec["hmin"]
        else:                                            # hinge: its highest point over the width of the bone
            h_stop = float((H - p) @ hh)
            if kdir is not None and not alignee and angle_ch is not None:
                kh, kl = float(k_ @ hh), float(k_ @ ll)
                if abs(kl) > 1e-6:
                    lH = float((H - p) @ ll)
                    h_stop = max(h_stop + (l_ - lH) * kh / kl for l_ in (sec["lmin"], sec["lmax"]))
        tours.append(dict(p=p, n=n, hh=hh, ll=ll, sec=sec, profondeur=prof, h_stop=h_stop, angle_charniere=angle_ch,
                          alignee_charniere=alignee, separation=(i == 0),
                          h_base=sec["hc"] + 0.5 * (sec["hmax"] - sec["hc"]), h_top=sec["hmax"] + J + E + Gd))

    def coins_boite(c, axes, demi):
        return np.array([c + sx * demi[0] * axes[0] + sy * demi[1] * axes[1] + sz * demi[2] * axes[2]
                         for sx in (-1, 1) for sy in (-1, 1) for sz in (-1, 1)])

    for t in tours:
        s = t["sec"]
        t["axes"] = (t["n"], t["hh"], t["ll"])
        t["c"] = t["p"] + 0.5 * (t["h_base"] + t["h_top"]) * t["hh"] + 0.5 * (s["lmin"] + s["lmax"]) * t["ll"]
        t["demi"] = (Tt / 2, 0.5 * (t["h_top"] - t["h_base"]), 0.5 * (s["lmax"] - s["lmin"]) + 1 + W)
        # slot (path of the blade): from under the bone to above the tower, over the length of the section + 1 mm
        bas = s["hmin"] - 5.0
        Lh = (t["h_top"] + 1.0) - bas
        t["fente"] = dict(largeur=ws, longueur=s["lmax"] - s["lmin"] + 2.0)
        t["boite_fente"] = (t["p"] + (bas + Lh / 2) * t["hh"] + 0.5 * (s["lmin"] + s["lmax"]) * t["ll"], t["axes"],
                            (ws / 2, Lh / 2, 0.5 * (s["lmax"] - s["lmin"]) + 1.0))
    # bridges: end walls of the separation slot, at the top of the tower. The boxes stick out of the tower (upwards
    # and outwards): none of their faces coincides with a face of the tower (almost coincident faces
    # leave degenerate facets that make the STL not watertight once rounded to float32)
    for t in tours:
        s_ = t["sec"]
        t["Hp"] = min(P.GUIDE_PONT_MM, t["h_top"] - t["h_base"])
        t["ponts"] = []
        for sg in (1.0, -1.0):
            l_c = (s_["lmax"] + 1.0 if sg > 0 else s_["lmin"] - 1.0) + sg * (W + 2.0) / 2
            t["ponts"].append((t["p"] + (t["h_top"] - t["Hp"] + (t["Hp"] + 3.0) / 2) * t["hh"] + l_c * t["ll"], t["axes"],
                               (Tt / 2 + 1.0, (t["Hp"] + 3.0) / 2, (W + 2.0) / 2)))
    t0_ = tours[0]
    s0 = t0_["sec"]
    Hp = t0_["Hp"]

    # bearing zone (for the extent of the grid): samples between the ends and inside the sector
    a_p, a_d = np.mean([x["a"] for x in prox], 0), np.mean([x["a"] for x in dist], 0)
    c_p, c_d = perp(face, u), perp(face, vd)
    cote = (ech - Hs) @ nsep
    z_p = (cote < 1) & ((ech - P_haut) @ u > -MARGE - 1) & dans_secteur(ech, a_p, u, c_p, A + np.radians(10))
    z_d = (cote > -1) & ((ech - P_bas) @ vd < MARGE + 1) & dans_secteur(ech, a_d, vd, c_d, A + np.radians(10))
    R = base(face, b)
    pts_q = [(ech[z_p | z_d] - K) @ R.T]
    lo, hi = pts_q[0].min(0) - (J + E + 1.5), pts_q[0].max(0) + (J + E + 1.5)
    autres = [coins_boite(t["c"], t["axes"], t["demi"]) for t in tours]
    for x in broches:
        o = -x["d"]
        e1 = perp([1.0, 0, 0] if abs(o[0]) < 0.9 else [0, 1.0, 0], o)
        e2 = np.cross(o, e1)
        autres.append(np.array([x["a"] + tt * o + s1 * Rs * e1 + s2 * Rs * e2 for tt in (x["t_os"] - 4, x["t_haut"])
                                for s1 in (-1, 1) for s2 in (-1, 1)]))
    q_autres = (np.vstack(autres) - K) @ R.T
    lo = np.minimum(lo, q_autres.min(0)) - 2 * k
    hi = np.maximum(hi, q_autres.max(0)) + 2 * k
    h = P.GUIDE_PAS_MM
    nn = np.prod((hi - lo) / h + 1)
    if nn > P.GRILLE_MAX_NOEUDS:
        h *= (nn / P.GRILLE_MAX_NOEUDS) ** (1 / 3)
    gr = Grille(K, R, lo - 2 * h, hi + 2 * h, h)
    journal(f"[step 7] cutting guide: grid {gr.n[0]} × {gr.n[1]} × {gr.n[2]} ({np.prod(gr.n) / 1e6:.1f} M nodes, "
            f"step {h:.2f} mm), distance to the bone…")

    d, n_exact = distance_signee(gr, v, f, J + E + 1.0)
    # neighbouring bones that touch the grid: signed distance (hard clearance JV) and samples added to the height maps
    # (the guide does not go under a neighbouring bone, neither during the placement nor during the removal of the halves)
    lo_os, hi_os = boite_grille(gr)
    ech_ombre, d_voisins, vus = [ech], [], []
    for nom, vv, ff, m_ in voisins_proches(voisins, lo_os, hi_os):
        r_ = distance_voisin(gr, vv, ff, JV + 1.0)
        if r_ is None:
            continue
        d_voisins.append(r_)
        ech_ombre.append(echantillons(vv, ff[m_], P.GUIDE_PAS_MM))
        vus.append(nom)
    # space between the bone and each neighbour: forbidden to the guide (see EntreOs)
    entre = EntreOs(gr, gr.vers(ech), [gr.vers(e_) for e_ in ech_ombre[1:]])
    ech_q = gr.vers(np.vstack(ech_ombre))

    # shell: proximal half around the proximal axis, distal half around the distal axis (1 mm overlap)
    s_sep = gr.plan(gr.vers(Hs), gr.vec(nsep))
    # ends of the shell: MARGE beyond the outermost pins, but never less than DISTANCE_MIN_ARTICULATION_MM
    # from the (joint) ends of the bone, measured along the proximal / distal axis
    s_haut = max(float((P_haut - K) @ u) - MARGE, float(((v - K) @ u).min()) + P.DISTANCE_MIN_ARTICULATION_MM)
    s_bas = max(float((P_bas - K) @ vd) + MARGE, 0.0)
    s_bas = min(s_bas, float(((v - K) @ vd).max()) - P.DISTANCE_MIN_ARTICULATION_MM)
    s_haut = min(s_haut, float((P_haut - K) @ u) - Rs - 1.0)          # the shell always covers the sleeves
    s_bas = max(s_bas, float((P_bas - K) @ vd) + Rs + 1.0)
    garde_art = {"proximal_mm": round(float((P_haut - K) @ u) - s_haut, 1), "distal_mm": round(s_bas - float((P_bas - K) @ vd), 1)}
    lim_p = np.maximum(np.float32(s_haut) - gr.plan(gr.vers(K), gr.vec(u)), s_sep - 0.5)
    lim_d = np.maximum(gr.plan(gr.vers(K), gr.vec(vd)) - np.float32(s_bas), -s_sep - 0.5)
    coque = d - np.float32(J + E)
    # joint cartilage: the shell stops at J + E + GUIDE_MARGE_CARTILAGE_MM from the cartilage vertices
    n_art = 0
    cq = None
    if cart is not None and len(cart):
        cq = gr.vers(cart)
        cq = cq[np.all((cq > gr.lo - 8) & (cq < gr.lo + gr.h * (gr.n - 1) + 8), axis=1)]
        if len(cq):
            m_art = J + E + P.GUIDE_MARGE_CARTILAGE_MM
            sel = np.nonzero(coque < 0.5)
            dc, _ = cKDTree(cq).query(np.column_stack([gr.q[0][sel[0]], gr.q[1][sel[1]], gr.q[2][sel[2]]]),
                                      distance_upper_bound=m_art + 0.5, workers=FILS)
            dc = np.minimum(dc, 1e3).astype(np.float32)
            n_art = int(np.sum((dc < m_art) & (coque[sel] < 0)))
            coque[sel] = np.maximum(coque[sel], np.float32(m_art) - dc)
    F = np.minimum(np.maximum(np.maximum(coque, lim_p), champ_secteur(gr, gr.vers(a_p), gr.vec(u), gr.vec(c_p), A)),
                   np.maximum(np.maximum(coque, lim_d), champ_secteur(gr, gr.vers(a_d), gr.vec(vd), gr.vec(c_d), A)))
    del lim_p, lim_d, coque
    # towers (rounded edges) and sleeves, joined with fillets
    marge_sl = 2 * k + 2 * h
    r_tour = min(k, 0.6)
    for t in tours:
        sl = gr.tranche(gr.vers(coins_boite(t["c"], t["axes"], t["demi"])), marge_sl * 1.8)
        Ft = champ_boite_arrondie(gr, gr.vers(t["c"]), [gr.vec(a) for a in t["axes"]], t["demi"], r_tour, sl)
        F[sl] = smin(F[sl], Ft, k)
    for x, coins in zip(broches, autres[len(tours):]):
        sl = gr.tranche(gr.vers(coins), marge_sl * 1.8)
        Fm = champ_cylindre(gr, gr.vers(x["a"]), gr.vec(-x["d"]), Rs, x["t_os"] - 4, x["t_haut"], sl)
        F[sl] = smin(F[sl], Fm, k)
    # hard constraints (field G): clearance J to the bone and JV to the neighbouring bones everywhere; no undercut for the
    # placement of the whole guide (bearing face) nor for the removal of each half along its pins
    G = np.float32(J + COMPENSATION_MM) - d
    del d
    for sl_v, d_v in d_voisins:
        G[sl_v] = np.maximum(G[sl_v], np.float32(JV + COMPENSATION_MM) - d_v)
    del d_voisins
    G = np.maximum(G, ombre(gr, ech_q, np.array([1.0, 0, 0]), J, alpha))
    distal = s_sep > 0
    if angle_deg(fp, face) > 0.5:
        G[~distal] = np.maximum(G[~distal], ombre(gr, ech_q, gr.vec(fp), J, alpha)[~distal])
    G[distal] = np.maximum(G[distal], ombre(gr, ech_q, gr.vec(fd), J, alpha)[distal])
    del distal
    # cartilage: no part of the guide (towers, feet of the sleeves, arms included) less than 1.5 mm from its vertices (≈ 1
    # mm from the joint surface, as the vertices are 1 to 2 mm apart)
    if cq is not None and len(cq):
        sel = np.nonzero((F < 1.0) & (G < 1.6))
        dc, _ = cKDTree(cq).query(np.column_stack([gr.q[0][sel[0]], gr.q[1][sel[1]], gr.q[2][sel[2]]]), distance_upper_bound=2.0, workers=FILS)
        G[sel] = np.maximum(G[sel], np.float32(1.5 + COMPENSATION_MM) - np.minimum(dc, 1e3).astype(np.float32))
    # space between the bone and a neighbouring bone (fibula among others): no material (shell, towers, sleeves, arms); the
    # guide stays on the accessible face of the bone, the space in the middle stays free to place it, fix it and cut
    for k_, ch_ in entre.champs():
        G[:, :, k_] = np.maximum(G[:, :, k_], ch_.astype(np.float32))
    # sleeves isolated from the rest of the guide (shell removed above the cartilage or a neighbouring bone, for example on
    # a distal fragment of the femur covered by the trochlea): an arm (capsule with the radius of the sleeves) links the top
    # of each isolated sleeve to the top of the slot tower of its half, above the bone, then the hard constraints are
    # applied again. Without this, the isolated part would be discarded and the guide would lose these sleeves.
    def isoles(Fx):
        plein = Fx < -0.5 * gr.h                           # neck of less than one voxel: counted as cut
        for t in tours:                                    # slots and separation slab (minus the bridges) hollowed out
            c_, ax_, dm_ = t["boite_fente"]
            if t["separation"]:
                dm_ = (dm_[0], 400.0, 400.0)
            sl = gr.tranche(gr.vers(np.array([c_ + sx * dm_[0] * ax_[0] + sy * min(dm_[1], 200) * ax_[1] + sz * min(dm_[2], 200) * ax_[2]
                                              for sx in (-1, 1) for sy in (-1, 1) for sz in (-1, 1)])), gr.h)
            vide = champ_boite(gr, gr.vers(c_), [gr.vec(a_) for a_ in ax_], dm_, sl) < gr.h / 2
            if t["separation"]:
                for cb, axb, dmb in t["ponts"]:
                    vide &= champ_boite(gr, gr.vers(cb), [gr.vec(a_) for a_ in axb], dmb, sl) > 0
            plein[sl] &= ~vide
        lab, _ = ndimage.label(plein)
        idx = lambda p_: tuple(int(np.clip(np.rint((q_ - lo_) / gr.h), 0, n_ - 1)) for q_, lo_, n_ in zip(gr.vers(p_), gr.lo, gr.n))
        # main component: the one of the bridges (middle of the end wall of the separation tower, in the slab)
        pont = lambda l_: t0_["p"] + (t0_["h_top"] - Hp / 2) * t0_["hh"] + l_ * t0_["ll"]
        principal = lab[idx(pont(s0["lmax"] + 1.0 + W / 2))] or lab[idx(pont(s0["lmin"] - 1.0 - W / 2))]
        relie = lambda p_: principal != 0 and lab[idx(p_)] == principal
        # 2nd tower (closing wedge): points of its distal wall at several heights, outside the separation slab of the
        # 1st plane; wedge so thin that the two towers are merged (no valid point): linked in fact
        t2 = tours[-1]
        tour2 = True
        if len(tours) >= 2:
            p1_, n1_ = tours[0]["p"], tours[0]["n"]
            sondes = [t2["p"] + h_ * t2["hh"] + 0.5 * (t2["sec"]["lmin"] + t2["sec"]["lmax"]) * t2["ll"] + (ws / 2 + W / 2) * t2["n"]
                      for h_ in np.linspace(t2["sec"]["hmax"] + J + 1.0, t2["h_top"] - 1.0, 5)]
            sondes = [q_ for q_ in sondes if abs((q_ - p1_) @ n1_) > ws / 2 + 2 * gr.h]
            tour2 = not sondes or any(relie(q_) for q_ in sondes)
        return [x for x in broches if not relie(x["a"] - x["d"] * 0.5 * (x["t_os"] + J + E + x["t_haut"]))], tour2

    def ajouter_bras(p0, p1):
        sl = gr.tranche(gr.vers(np.array([p0, p1])), Rs + marge_sl * 1.8)
        F[sl] = smin(F[sl], champ_capsule(gr, gr.vers(p0), gr.vers(p1), Rs, sl), k)

    def bout_tour(t, l_, cote_n):
        """Point at the top of tower t, at abscissa l_ (limited to the tower), on its face on the side cote_n (± n)."""
        l_ = float(np.clip(l_, t["sec"]["lmin"] - 1.0 - W / 2, t["sec"]["lmax"] + 1.0 + W / 2))
        return t["p"] + (t["h_top"] - Rs) * t["hh"] + l_ * t["ll"] + cote_n * (Tt / 2) * t["n"]

    bras = []
    F_dur, n_fins = sans_parties_fines(gr, np.maximum(F, G), P.GUIDE_EPAISSEUR_MIN_MM)
    isol, tour2_ok = isoles(F_dur)
    if not tour2_ok:
        # closing wedge whose shell between the two cuts has disappeared (isolated 2nd tower): 2 arms over the wedge, from
        # the distal face of the separation tower to the proximal face of the 2nd tower, close to both ends (outside the
        # path of the blade), 0.5 mm short of the end of the towers.
        t1, t2 = tours[0], tours[-1]
        for fin in ("lmax", "lmin"):
            sg = 1.0 if fin == "lmax" else -1.0
            ajouter_bras(bout_tour(t1, t1["sec"][fin] + sg * (0.5 + W - Rs), 1.0), bout_tour(t2, t2["sec"][fin] + sg * (0.5 + W - Rs), -1.0))
        bras.append("tour 2")
    for x in isol:
        i_b = 0 if x["fragment"] == "proximal" else len(tours) - 1
        t_b = tours[i_b]
        p0 = x["a"] - x["d"] * (x["t_haut"] - Rs)
        q_ = p0 - t_b["p"]
        cote_n = float(np.sign(q_ @ t_b["n"]) or 1.0)
        ajouter_bras(p0, bout_tour(t_b, q_ @ t_b["ll"], cote_n))
        bras.append(x["nom"])
    if bras:
        F_dur, n_fins = sans_parties_fines(gr, np.maximum(F, G), P.GUIDE_EPAISSEUR_MIN_MM)
    del G
    F = F_dur
    encore_isoles = []
    if bras:
        isol, tour2_ok = isoles(F)
        encore_isoles = [x["nom"] for x in isol] + ([] if tour2_ok else ["tour 2"])
    journal("[step 7] isosurface and exact Boolean operations (slots, holes, bridges, finishing)…")
    corps = isosurface(gr, F)
    del F

    # tools: pin holes and entry chamfers (sleeves, slots)
    ch = float(P.GUIDE_CHANFREIN_MM)
    trous = [cylindre_m(x["a"], -x["d"], -60.0, x["t_haut"] + 2.0, rh) for x in broches]
    if ch > 0:
        trous += [cone_m(x["a"], -x["d"], x["t_haut"] - ch, x["t_haut"] + 1.0, rh, rh + ch + 1.0) for x in broches]
        trous += [chanfrein_fente(t, ws, ch) for t in tours]
    # detached parts: “functional” if they carry a GUIDING part of a slot tower or sleeve, that is
    # above the shell (warning); otherwise islands of shell isolated by the cartilage or a neighbouring bone, including at
    # the foot of a tower (bearing pads without a function: simply discarded)
    def tour_guidante(t):
        h0 = t["sec"]["hmax"] + J + E                     # top of the shell above the highest point of the bone
        if h0 >= t["h_top"] - 0.5:
            return boite_m(t["c"], t["axes"], t["demi"])
        return boite_m(t["p"] + 0.5 * (h0 + t["h_top"]) * t["hh"] + 0.5 * (t["sec"]["lmin"] + t["sec"]["lmax"]) * t["ll"],
                       t["axes"], (t["demi"][0], 0.5 * (t["h_top"] - h0), t["demi"][2]))
    tours_m = m3d.Manifold.batch_boolean([tour_guidante(t) for t in tours], m3d.OpType.Add)
    manchons_m = m3d.Manifold.batch_boolean([cylindre_m(x["a"], -x["d"], x["t_os"] + J + E, x["t_haut"], Rs) for x in broches],
                                            m3d.OpType.Add)

    # assembly: the 1st slot cuts the guide into two halves over its whole height (slab of the thickness of the slot),
    # except at the 2 bridges; the 2nd slot of a closing wedge is a closed slot of the distal half
    t0_ = tours[0]
    coupes = [boite_m(*t["boite_fente"]) for t in tours if not t["separation"]]
    dalle = boite_m(t0_["p"] + (t0_["h_stop"] + 190.0) * t0_["hh"], t0_["axes"], (ws / 2, 200.0, 400.0))
    ponts_m = m3d.Manifold.batch_boolean([boite_m(*b_) for b_ in t0_["ponts"]], m3d.OpType.Add)
    outils = m3d.Manifold.batch_boolean(coupes + [dalle - ponts_m] + trous, m3d.OpType.Add)
    pieces = volume_pieces(corps - outils)
    guide = pieces[0]
    ecartees, ilots = [], []
    for p_ in pieces[1:]:
        vol = p_.volume()
        if vol < 1.0:
            continue
        utile = (p_ ^ tours_m).volume() > 5.0 or (p_ ^ manchons_m).volume() > 5.0
        (ecartees if utile else ilots).append(round(vol, 1))
    # the two halves: what remains of the guide once the bridges are cut (without facets of zero volume)
    morceaux = [m_ for m_ in volume_pieces(guide - dalle) if m_.volume() > 1.0]
    m_p = min(morceaux, key=lambda m_: cote_plan(m_, Hs, nsep)) if morceaux else None
    m_d = max(morceaux, key=lambda m_: cote_plan(m_, Hs, nsep)) if morceaux else None
    # removal order: first the half that moves away fastest from the other one when sliding on its pins
    premiere = "distal" if float(fd @ nsep) >= -float(fp @ nsep) else "proximal"
    # real correction (saw kerf compensated in closing): pins and neighbouring bones after the correction, for the
    # reduction guide and the corrected bone
    T_reel = transformation_reelle(pr, plans)
    broches_c = broches_apres(pr, broches, T_reel)
    voisins_c = [(n_, *voisin_corrige(n_, vv, ff, plans, T_reel, pr)) for n_, vv, ff in voisins]
    geo = dict(K=K, u=u, vd=vd, b=b, H=H, fp=fp, fd=fd, face=face, nsep=nsep, Hs=Hs, plans=plans, broches=broches,
               tours=tours, ws=ws, rh=rh, Rs=Rs, Hp=Hp, J=J, E=E, gr=gr, n_exact=n_exact, ecartees=ecartees,
               poly=poly, etendue_coque=(float(s_haut), float(s_bas)), Tt=Tt,
               voxels_fins_retires=n_fins, garde_articulaire=garde_art, voisins_evites=vus, noeuds_coque_cartilage=n_art,
               bras=bras, manchons_isoles=encore_isoles, ilots=ilots,
               pieces=dict(proximal=m_p, distal=m_d if m_d is not m_p else None), n_morceaux=len(morceaux),
               premiere=premiere, r_tour=r_tour, chanfrein=ch, T=T_reel, broches_c=broches_c, voisins_c=voisins_c,
               T_prescrit=np.asarray(pr["correction"]["T_4x4"], float))
    return guide, [m_p, geo["pieces"]["distal"]], guide ^ dalle, geo


# --------------------------------------------------------------------------- corrected bone and reduction guide
def os_corrige(man_os, plans, T):
    """Bone after the correction: proximal fragment + distal fragment moved by T (wedge removed in closing, open in
    opening). Each saw cut removes the thickness of the blade, centred on its plane (T = transformation_reelle:
    in closing, the cut surfaces touch). The distal fragment is below BOTH cuts: beyond the
    hinge, where the planes cross, a single cut passes (the bone opens there during the closing). Without this, the slice
    between the two planes on that side would be in both fragments: an ulna or a fibula located beyond
    the hinge gained up to 90 mm³ of non-existent bone, around which the reduction guide was built. Same
    cutting as the application (buildFragments)."""
    s2 = 0.5 * P.GUIDE_LAME_MM
    (p1, n1), (pl, nl) = plans[0], plans[-1]
    prox = man_os.trim_by_plane(tuple(-n1), float(-n1 @ p1) + s2)
    dist = man_os.trim_by_plane(tuple(nl), float(nl @ pl) + s2)
    if len(plans) > 1:
        dist = dist.trim_by_plane(tuple(n1), float(n1 @ p1) + s2)
    return prox + dist.transform(np.asarray(T, float)[:3, :])


# Neighbouring bones parallel to the planned bone, to be osteotomised at the level of the cut (otherwise they block the
# correction): fibula of the tibia, ulna of the radius. Value: (name in the texts, adjective of the cut, approach to osteotomise it).
OS_A_OSTEOTOMISER = {"fibula": ("the fibula", "tibial", "a short lateral approach"),
                     "ulna": ("the ulna", "radial", "a short caudolateral approach")}


def voisin_corrige(nom, vv, ff, plans, T, pr=None):
    """Neighbouring bone after the planned correction: the fibula (or the ulna) is osteotomised at the level of the cut and
    follows the two fragments; the patella and the fabellae follow the distal fragment (or stay in place on the proximal side).
    Guide of a 2nd bone (ulna, which follows the radius): the 1st bone and its pins (pr["premier_os"]) are corrected with
    THEIR cutting planes and their correction."""
    po = (pr or {}).get("premier_os")
    if po and nom in (po.get("os"), f"broches_{po.get('os')}"):
        plans_po = [(np.array(x["point"], float), unitaire(x["normale"])) for x in po["plans_coupe"]]
        try:
            return depuis_manifold(os_corrige(vers_manifold(vv, ff), plans_po, np.asarray(po["T_4x4"], float)))
        except ValueError:
            pass
    T = np.asarray(T, float)
    # neighbouring bone cut at ITS own level (ulna planned as the 2nd bone): one cut, its distal end follows the distal fragment
    cv_ = ((pr or {}).get("coupes_voisins") or {}).get(nom)
    if cv_:
        plans_v = [(np.array(x["point"], float), unitaire(x["normale"])) for x in cv_["plans_coupe"]]
        try:
            return depuis_manifold(os_corrige(vers_manifold(vv, ff), plans_v, T))
        except ValueError:
            pass
    p, n = plans[-1]
    if nom in OS_A_OSTEOTOMISER:
        try:
            return depuis_manifold(os_corrige(vers_manifold(vv, ff), plans, T))
        except ValueError:
            pass
    if float(np.mean((vv - p) @ n)) > 0:
        return vv @ T[:3, :3].T + T[:3, 3], ff
    return vv, ff


def broches_apres(pr, broches, T=None):
    """Pins after the real correction T (transformation_reelle by default: saw kerf compensated in closing):
    the distal ones follow the distal fragment, the proximal ones do not move."""
    if T is None:
        T = transformation_reelle(pr, [(np.array(p_["point"], float), unitaire(p_["normale"])) for p_ in pr["plans_coupe"]])
    T = np.asarray(T, float)
    return [dict(x, a=appliquer(T, x["a"]), d=unitaire(T[:3, :3] @ x["d"])) if x["fragment"] == "distal" else dict(x)
            for x in broches]


def boite_plaque(pl):
    """Plate zone (prescription > plaque): box (manifold) in the corrected configuration, and its 8 corners."""
    c = np.array(pl["centre"], float)
    ax = np.array([unitaire(np.asarray(x, float)) for x in pl["axes"]])
    if np.linalg.det(ax) < 0:
        ax[2] = -ax[2]                                                     # right-handed axes (the box is symmetric)
    de = np.array(pl["demi_mm"], float)
    coins = c + (np.array([[i, j, k] for i in (-1, 1) for j in (-1, 1) for k in (-1, 1)]) * de) @ ax
    return boite_m(c, tuple(ax), de), coins, (c, ax, de)


def distance_boite(q, boite):
    """Distance from points (N × 3) to a box (centre, axes in rows, half-dimensions); 0 inside."""
    c, ax, de = boite
    x = np.abs((np.atleast_2d(q) - c) @ ax.T) - de
    return np.linalg.norm(np.maximum(x, 0), axis=1)


def guide_reduction(pr, vc, fc, broches_c, journal=print, voisins_c=()):
    """Reduction guide: bar (convex hull of the 4 pins, seen along the pins, thickened by the radius of the
    sleeves) above the corrected bone and the corrected neighbouring bones, and 4 parallel sleeves with stops on the bone."""
    J, W, JV = P.GUIDE_JEU_MM, P.GUIDE_PAROI_MM, P.GUIDE_JEU_VOISIN_MM
    rh = (P.GUIDE_BROCHE_MM + P.GUIDE_JEU_BROCHE_MM) / 2
    Rs, k, alpha = rh + W, P.GUIDE_CONGE_MM, np.radians(P.GUIDE_DEPOUILLE_DEG)
    o = unitaire(-np.mean([x["d"] for x in broches_c], 0))
    u = unitaire(pr["guide"]["axe_os"])
    K = np.mean([x["a"] for x in broches_c], 0)
    R = base(o, u)
    aq = np.array([(x["a"] - K) @ R.T for x in broches_c])                 # pins in the frame (o, e1, e2)
    poly2 = enveloppe_2d(aq[:, 1:])                                        # bar: convex hull of the pins
    portee = float(np.max(np.linalg.norm(aq[:, 1:], axis=1))) + Rs + 20
    ech_os = echantillons(vc, fc[np.linalg.norm((vc[fc].mean(1) - K) @ R[1:].T, axis=1) < portee], P.GUIDE_PAS_MM)
    ech_l = [ech_os]
    for nom, vv, ff in voisins_c:
        m_ = np.linalg.norm((vv[ff].mean(1) - K) @ R[1:].T, axis=1) < portee
        if m_.any():
            ech_l.append(echantillons(vv, ff[m_], P.GUIDE_PAS_MM))
    ech = np.vstack(ech_l)
    q = (ech - K) @ R.T
    sous_barre = dist_polygone(q[:, 1:], poly2) < Rs + P.REDUCTION_ECART_MM   # bone and neighbours within reach of the bar
    t_barre = float(q[sous_barre, 0].max())
    for x in broches_c:
        rel = ech_os - x["a"]
        t = rel @ o
        rho = np.linalg.norm(rel - np.outer(t, o), axis=1)
        if not (rho < Rs).any():
            raise ValueError(f"pin {x.get('nom', '?')} outside the bone after the correction: reduction guide impossible")
        x["t_os"] = float(((x["a"] - K) @ o) + t[rho < Rs].max())       # height (frame K, o) of the bone under the sleeve
    t_b = t_barre + P.REDUCTION_ECART_MM
    # plate zone (option): the bar passes above it, at the minimum distance from the neighbouring bones (the plate slides
    # in from the side under the bar, with the guide in place)
    t_plaque = None
    if pr.get("plaque"):
        t_plaque = float(((boite_plaque(pr["plaque"])[1] - K) @ o).max())
        t_b = max(t_b, t_plaque + P.GUIDE_JEU_VOISIN_MM)
    t_hb = t_b + P.REDUCTION_BARRE_MM
    t_top = max(t_hb, max(x["t_os"] for x in broches_c) + P.REDUCTION_MANCHON_MM)
    lo = np.array([min(x["t_os"] for x in broches_c) - 6, aq[:, 1].min() - Rs - 2, aq[:, 2].min() - Rs - 2])
    hi = np.array([t_top + 1, aq[:, 1].max() + Rs + 2, aq[:, 2].max() + Rs + 2])
    h = P.GUIDE_PAS_MM
    gr = Grille(K, R, lo - 2 * h - k, hi + 2 * h + k, h)
    journal(f"[step 7] reduction guide: grid {gr.n[0]} × {gr.n[1]} × {gr.n[2]} ({np.prod(gr.n) / 1e6:.1f} M nodes)…")
    d, _ = distance_signee(gr, vc, fc, J + 1.5)
    yq = np.stack(np.meshgrid(gr.q[1], gr.q[2], indexing="ij"), -1).reshape(-1, 2)
    ds = dist_polygone(yq, poly2).reshape(gr.n[1], gr.n[2]).astype(np.float32)
    t = gr.q[0][:, None, None]
    F = np.maximum(ds[None, :, :] - np.float32(Rs), np.maximum(np.float32(t_b) - t, t - np.float32(t_hb)))
    for x in broches_c:
        aq_ = gr.vers(x["a"])
        F = smin(F, champ_cylindre(gr, aq_, np.array([1.0, 0, 0]), Rs, x["t_os"] - 5 - aq_[0], t_top - aq_[0]), k)
    F = np.maximum(F, np.float32(J + COMPENSATION_MM) - d)
    del d
    lo_os, hi_os = boite_grille(gr)
    vus = []
    for nom, vv, ff, _m in voisins_proches(voisins_c, lo_os, hi_os):
        r_ = distance_voisin(gr, vv, ff, JV + 1.0)
        if r_ is not None:
            F[r_[0]] = np.maximum(F[r_[0]], np.float32(JV + COMPENSATION_MM) - r_[1])
            vus.append(nom)
    F = np.maximum(F, ombre(gr, gr.vers(ech), np.array([1.0, 0, 0]), J, alpha))
    corps = isosurface(gr, F)
    trous = m3d.Manifold.batch_boolean([cylindre_m(x["a"], o, -80.0, t_top - ((x["a"] - K) @ o) + 5, rh)
                                        for x in broches_c], m3d.OpType.Add)
    pieces = volume_pieces(corps - trous)
    geo = dict(o=o, K=K, t_b=t_b, t_hb=t_hb, t_top=t_top, t_barre=t_barre, t_plaque=t_plaque, Rs=Rs, rh=rh, gr=gr, voisins_evites=vus,
               barre_sommets=len(poly2), ecartees=[round(p_.volume(), 3) for p_ in pieces[1:]])
    return pieces[0], geo


# --------------------------------------------------------------------------- checks
def controles_coupe(pr, v, f, man_os, guide, moities, geo):
    J = geo["J"]
    gv, gf = depuis_manifold(guide)
    poly = geo["poly"]
    inter = float((guide ^ man_os).volume()) if man_os is not None else None
    dg = jeu_controle((v, f), gv, inter)
    tri = gv[gf]
    aires = 0.5 * np.linalg.norm(np.cross(tri[:, 1] - tri[:, 0], tri[:, 2] - tri[:, 0]), axis=1)
    appui = distance_exacte((v, f), tri.mean(1)) < J + 0.15
    # parts after cutting the bridges (proximal and distal halves); order and freedom of removal: each half
    # along its pins without hitting the bone (ray casting) or the other half (exact sweep)
    m_prox, m_dist = geo["pieces"]["proximal"], geo["pieces"]["distal"]
    vit_p, vit_d = -float(geo["fp"] @ geo["nsep"]), float(geo["fd"] @ geo["nsep"])
    premiere = geo["premiere"]
    retrait, appui_m = {}, {}
    dist_os = DistanceSurface(v, f, zone=(gv.min(0) - 6, gv.max(0) + 6))
    for nom, m, r, axe in (("proximal", m_prox, geo["fp"], geo["u"]), ("distal", m_dist, geo["fd"], geo["vd"])):
        if m is None:
            continue
        mv, mf = depuis_manifold(m)
        touches, n = retrait_libre(poly, mv, r)
        autre = m_dist if nom == "proximal" else m_prox
        heurt = balayage(m, autre, r) if nom == premiere and autre is not None else 0.0
        retrait[nom] = {"direction": [round(float(x), 4) for x in r], "points_testes": n, "points_bloques": touches,
                        "heurte_autre_moitie_mm3": round(heurt, 3), "libre": touches == 0 and heurt < FROTTEMENT_MM3}
        # bearing of the half alone (after cutting the bridges, each half is held by its 2 pins): surface in
        # contact with the bone and angular coverage around the bone (a half resting on a crest tilts)
        t_ = mv[mf]
        a_ = 0.5 * np.linalg.norm(np.cross(t_[:, 1] - t_[:, 0], t_[:, 2] - t_[:, 0]), axis=1)
        c_ = t_.mean(1)
        contact = dist_os(c_) < J + 0.15
        c0 = perp(geo["face"], axe)
        q_ = c_[contact] - geo["K"]
        ang = np.degrees(np.arctan2(q_ @ np.cross(axe, c0), q_ @ c0))
        appui_m[nom] = {"surface_mm2": round(float(a_[contact].sum()), 1),
                        "couverture_deg": round(float(np.percentile(ang, 98) - np.percentile(ang, 2)), 1) if len(q_) > 10 else 0.0}
    # slots: blade depth (from the top of the tower to the hinge, or to the opposite cortex for a complete cut),
    # guidance, thickness of material between two slots
    fentes = []
    for i, t in enumerate(geo["tours"]):
        kh = abs(unitaire(pr["charniere"]["direction"]) @ t["hh"])
        fentes.append({
            "plan": i + 1, "role": "separation" if t["separation"] else "cut",
            "largeur_mm": round(t["fente"]["largeur"], 3), "longueur_mm": round(t["fente"]["longueur"], 2),
            "guidage_mm": round(t["h_top"] - t["sec"]["hmax"] - J, 2),
            "inclinaison_max_lame_deg": round(float(np.degrees(np.arctan(P.GUIDE_JEU_FENTE_MM / (t["h_top"] - t["sec"]["hmax"] - J)))), 2),
            "profondeur": t["profondeur"],
            "arret_lame": "opposite cortex (cut through)" if t["profondeur"] == "complete" else "hinge",
            "profondeur_lame_mm": round(t["h_top"] - t["h_stop"], 1),       # from the top of the tower to the stop of the blade
            "fente_parallele_charniere": bool(t["alignee_charniere"]),
            "charniere_parallele_a_la_fente_deg": round(float(np.degrees(np.arcsin(min(1.0, kh)))), 2),
            "chanfrein_entree_mm": round(geo["chanfrein"], 2),
        })
    epaisseur_coin = None
    if len(geo["plans"]) == 2:
        t1, t2 = geo["tours"]
        hmax = max(t1["sec"]["hmax"], t2["sec"]["hmax"])
        ang = np.radians(angle_deg(t1["n"], t2["n"]))
        epaisseur_coin = round(float(2 * hmax * np.tan(ang / 2) - geo["ws"]), 2)
    # pins: distance to the cutting planes, to the ends of the bone, angle between the proximal and distal ones
    br = []
    s_u = (v - geo["K"]) @ geo["u"]
    s_v = (v - geo["K"]) @ geo["vd"]
    for x in geo["broches"]:
        o = -x["d"]
        seg = [x["a"] + x["t_sortie"] * o, x["a"] + x["t_os"] * o]
        dmin = min(abs(float((q - p) @ n)) for p, n in geo["plans"] for q in seg)
        croise = any(np.sign((seg[0] - p) @ n) != np.sign((seg[1] - p) @ n) for p, n in geo["plans"])
        bout = float((x["a"] - geo["K"]) @ geo["u"] - s_u.min()) if x["fragment"] == "proximal" \
            else float(s_v.max() - (x["a"] - geo["K"]) @ geo["vd"])
        # sleeve present in the final guide: material in the ring of the sleeve, above the shell
        t0_m, t1_m = x["t_os"] + geo["J"] + geo["E"], x["t_haut"] - 0.5
        couronne = cylindre_m(x["a"], o, t0_m, t1_m, geo["Rs"] - 0.3, 48) - cylindre_m(x["a"], o, t0_m - 1, t1_m + 1, geo["rh"] + 0.3, 48)
        plein_m = float((guide ^ couronne).volume()) / max(couronne.volume(), 1e-9) if t1_m > t0_m + 0.5 else 1.0
        # blade against pin: the pin (from its tip to the top of its sleeve) must stay outside the path of the blade
        trajet = x["a"] + np.linspace(x["t_sortie"] - 5.0, x["t_haut"], 120)[:, None] * o
        d_fente = min(float(dist_boite(trajet, *t["boite_fente"]).min()) for t in geo["tours"]) - geo["rh"]
        br.append({"nom": x["nom"], "fragment": x["fragment"], "point_axe": [round(float(c), 3) for c in x["a"]],
                   "direction": [round(float(c), 5) for c in x["d"]],
                   "entree_os": [round(float(c), 3) for c in seg[1]], "sortie_os": [round(float(c), 3) for c in seg[0]],
                   "haut_manchon": [round(float(c), 3) for c in x["a"] + x["t_haut"] * o],
                   "distance_plan_coupe_mm": round(dmin - geo["rh"], 2), "traverse_un_plan": bool(croise),
                   "distance_extremite_os_mm": round(bout, 1),
                   "trop_pres_articulation": bout < P.DISTANCE_MIN_ARTICULATION_MM,
                   "distance_trajet_lame_mm": round(d_fente, 2), "manchon_plein": round(plein_m, 3),
                   "hauteur_manchon_mm": round(float(x["t_haut"] - x["t_os"]), 1),
                   # drilling: the pin enters through the top of the sleeve; its tip must go beyond the opposite cortex by
                   # POINTE_BROCHE_MM (bicortical hold), at most POINTE_BROCHE_MAX_MM (neighbouring bones checked up to there)
                   "os_traverse_mm": round(float(x["t_os"] - x["t_sortie"]), 1),
                   "profondeur_forage_mm": round(float(x["t_haut"] - x["t_sortie"] + POINTE_BROCHE_MM), 1),
                   "profondeur_forage_max_mm": round(float(x["t_haut"] - x["t_sortie"] + POINTE_BROCHE_MAX_MM), 1),
                   # the sleeve guides the pin over its length, from the top to the bone (diametral clearance jb): maximum
                   # tilt, and resulting deviation of the tip at the opposite cortex
                   "guidage_angulaire_deg": round(float(np.degrees(np.arctan(P.GUIDE_JEU_BROCHE_MM / max(x["t_haut"] - x["t_os"] - geo["J"], 1.0)))), 2),
                   "ecart_pointe_max_mm": round(float(P.GUIDE_JEU_BROCHE_MM / max(x["t_haut"] - x["t_os"] - geo["J"], 1.0)
                                                      * (x["t_haut"] - x["t_sortie"] + POINTE_BROCHE_MM) / 2), 2)})
    dp = [x["d"] for x in geo["broches"] if x["fragment"] == "proximal"]
    dd = [x["d"] for x in geo["broches"] if x["fragment"] == "distal"]
    return {
        "jeu_demande_mm": J, "jeu_minimal_mesure_mm": round(float(dg.min()), 3),
        "sommets_trop_proches": int(np.sum(dg < J - 0.05)),
        "volume_interpenetration_mm3": round(inter, 4) if inter is not None else None,
        "surface_appui_mm2": round(float(aires[appui].sum()), 1),
        "pieces_ecartees_mm3": geo["ecartees"],
        "moities_apres_coupe_des_ponts": geo["n_morceaux"], "pieces_attendues": 2,
        "ordre_retrait": [premiere, "proximal" if premiere == "distal" else "distal"],
        "vitesse_separation": {"proximal": round(vit_p, 4), "distal": round(vit_d, 4)},
        "retrait": retrait, "appui_moities": appui_m, "fentes": fentes, "epaisseur_entre_fentes_mm": epaisseur_coin,
        "bras_ajoutes": geo["bras"], "manchons_isoles": geo["manchons_isoles"], "ilots_coque_ecartes_mm3": geo["ilots"],
        "broches": br,
        "angle_broches_deg": round(angle_deg(np.mean(dp, 0), np.mean(dd, 0)), 3),
        "parallelisme_paire_proximale_deg": round(max(angle_deg(dp[0], x) for x in dp), 4) if dp else None,
        "parallelisme_paire_distale_deg": round(max(angle_deg(dd[0], x) for x in dd), 4) if dd else None,
        "inclinaison_max_broche_deg": round(float(np.degrees(np.arctan(P.GUIDE_JEU_BROCHE_MM / (P.GUIDE_EPAISSEUR_MM + P.GUIDE_GUIDAGE_MM)))), 2),
        "_moities": (m_prox, m_dist),
    }


def balayage(mobile, fixe, direction, longueur=30.0):
    """Volume (mm³) of the largest intersection of the part `mobile`, slid along `direction` (0.25 to 30 mm),
    with the part `fixe`: 0 if it comes out (or goes in) without hitting it."""
    d_ = unitaire(direction)
    return max(float((mobile.translate(tuple(s * d_)) ^ fixe).volume()) for s in (0.25, 0.5, 1, 2, 4, 8, 16, longueur))


def controles_voisins(guide, geo, voisins, cart):
    """Cutting guide and pins against the neighbouring bones and the cartilage, fibula (or ulna) to osteotomise."""
    gv, gf = depuis_manifold(guide)
    lo, hi = gv.min(0) - 10, gv.max(0) + 10
    rp, Rs = P.GUIDE_BROCHE_MM / 2, geo["Rs"]
    out = {"voisins": {}, "cartilage": None, "broches": {}, "fibula_a_osteotomiser": False, "a_osteotomiser": []}
    dist_v = {}
    for nom, vv, ff in voisins:
        ds = DistanceSurface(vv, ff, zone=(lo, hi))
        dist_v[nom] = ds
        dmin = float(ds(gv).min())
        vol = None
        if np.isfinite(dmin) and dmin < 3:
            try:
                vol = round(float((guide ^ vers_manifold(vv, ff)).volume()), 3)
            except ValueError:
                vol = None
        out["voisins"][nom] = {"distance_guide_mm": round(dmin, 2) if np.isfinite(dmin) else None, "interpenetration_mm3": vol}
    arbre_c = None
    if cart is not None and len(cart):
        cz = cart[np.all((cart > lo) & (cart < hi), axis=1)]
        dc = float(DistanceSurface(gv, gf, zone=(cz.min(0) - 6, cz.max(0) + 6))(cz).min()) if len(cz) else np.inf
        out["cartilage"] = {"distance_guide_mm": round(dc, 2) if np.isfinite(dc) else None}
        arbre_c = cKDTree(cart)
    for x in geo["broches"]:
        o = -x["d"]
        pointe, entree, haut = (x["a"] + t_ * o for t_ in (x["t_sortie"] - 5.0, x["t_os"], x["t_haut"]))
        seg_b = pointe + np.linspace(0, 1, 80)[:, None] * (entree - pointe)        # pin in the bone (and its tip)
        seg_m = entree + np.linspace(0, 1, 40)[:, None] * (haut - entree)          # sleeve of the guide
        r = {}
        for nom, ds in dist_v.items():
            r[nom] = {"axe_broche_mm": round(float(ds(seg_b).min()), 2), "axe_manchon_mm": round(float(ds(seg_m).min()), 2)}
        if arbre_c is not None:
            r["cartilage"] = {"axe_broche_mm": round(float(arbre_c.query(seg_b)[0].min()), 2),
                              "axe_manchon_mm": round(float(arbre_c.query(seg_m)[0].min()), 2)}
        out["broches"][x["nom"]] = r
    # fibula (or ulna) crossed by a cutting plane close to the osteotomy: to be osteotomised (otherwise it blocks the correction)
    for nom, vv, ff in voisins:
        if nom not in OS_A_OSTEOTOMISER:
            continue
        pres = vv[np.linalg.norm(vv - geo["K"], axis=1) < 60]
        for p_, n_ in geo["plans"]:
            c_ = (pres - p_) @ n_
            if len(c_) and c_.min() < 0 < c_.max() and nom not in out["a_osteotomiser"]:
                out["a_osteotomiser"].append(nom)
    out["fibula_a_osteotomiser"] = "fibula" in out["a_osteotomiser"]
    out["limites"] = {"guide_voisin_mm": P.GUIDE_JEU_VOISIN_MM, "broche_voisin_axe_mm": round(rp + 0.7, 2),
                      "manchon_voisin_axe_mm": round(Rs + 0.5, 2), "broche_cartilage_axe_mm": 3.0,
                      "manchon_cartilage_axe_mm": round(Rs + 0.5, 2), "guide_cartilage_mm": 1.0}
    return out


def controles_reduction(red, vc, fc, broches_c, geo, man_c=None, voisins_c=()):
    rv, _ = depuis_manifold(red)
    inter = float((red ^ man_c).volume()) if man_c is not None else None
    dr = jeu_controle((vc, fc), rv, inter)
    loin = np.ones(len(rv), bool)
    for x in broches_c:
        rel = rv - x["a"]
        t = rel @ geo["o"]
        loin &= np.linalg.norm(rel - np.outer(t, geo["o"]), axis=1) > geo["Rs"] + 0.2
    dirs = [unitaire(x["d"]) for x in broches_c]
    lo, hi = rv.min(0) - 8, rv.max(0) + 8
    vois = {}
    for nom, vv, ff in voisins_c:
        dmin = float(DistanceSurface(vv, ff, zone=(lo, hi))(rv).min())
        vois[nom] = {"distance_guide_mm": round(dmin, 2) if np.isfinite(dmin) else None}
    return {
        "voisins": vois,
        "jeu_minimal_mesure_mm": round(float(dr.min()), 3),
        "volume_interpenetration_mm3": round(inter, 4) if inter is not None else None,
        "distance_barre_os_mm": round(float(dr[loin].min()), 2) if loin.any() else None,
        "ecart_demande_mm": P.REDUCTION_ECART_MM,
        "parallelisme_manchons_deg": round(max(angle_deg(dirs[0], x) for x in dirs), 5),
        "longueur_broche_hors_os_min_mm": round(float(geo["t_top"] - min(x["t_os"] for x in broches_c) + 5), 1),
        "pieces_ecartees_mm3": geo["ecartees"],
    }


# --------------------------------------------------------------------------- operating procedure
POINTE_BROCHE_MM = 3.0       # target protrusion of the tip beyond the opposite cortex (bicortical hold)
POINTE_BROCHE_MAX_MM = 5.0   # at most: the planning checks the neighbouring bones up to 5 mm (+ 3 mm of safety)


def lignes_broches(cc, ordre=("proximal", "distal"), garder_hors_os=None):
    """Actions to place the pins through the cutting guide: depth to insert, measured from the top of the sleeve
    (the pin is marked before drilling), bone crossed, guidance of the sleeve; length to leave outside the bone for the
    reduction guide."""
    lignes = []
    j = 0
    for fr_ in ordre:
        for b in [x for x in cc["broches"] if x["fragment"] == fr_]:
            lignes.append(
                f"{'Then drill' if j else 'First drill'} the {fr_} pin {b['nom']} (Ø {_fr(P.GUIDE_BROCHE_MM, 1)} mm, power drill, "
                f"low speed) through its sleeve: mark it at {_fr(b['profondeur_forage_mm'])} mm from the tip and "
                f"push it in until the mark reaches the top of the sleeve. It crosses {_fr(b['os_traverse_mm'])} mm "
                f"of bone and its tip goes {_fr(POINTE_BROCHE_MM, 0)} mm beyond the opposite cortex (at most "
                f"{_fr(b['profondeur_forage_max_mm'])} mm from the top of the sleeve). The sleeve guides it to "
                f"within ± {_fr(b['guidage_angulaire_deg'], 1)}°.")
            if j == 0:
                lignes.append("Before drilling the next pin, check that the guide is still well seated: with a "
                              "single pin, it can still rotate around it.")
            j += 1
    if garder_hors_os:
        lignes.append(f"Leave at least {_fr(garder_hors_os, 0)} mm of each pin outside the bone (the reduction guide "
                      "will slide onto it); cut the excess with a pin cutter.")
    return lignes


def _fr(x, d=1):
    """Number with a decimal point, for the texts meant for the surgeon."""
    return f"{float(x):.{d}f}"


def controle_vis_plaque(pr, broches, T):
    """Screws of the surgeon's plate (option of the prescription, vis_plaque) against the reduction pins of the guide
    built. The screws are perpendicular to the plate, hence to the bone, at known distances from the cut, along the
    corrected bone. A pin occupies, along the bone, the interval between its entry and its exit from the bone (distal
    pins brought back to the corrected configuration by T). Keeping this interval at least marge_mm away from each screw
    protects the pin (and its hole, once removed) wherever the plate is placed around the bone, including exactly
    over the reduction guide. Returns None without screws in the prescription."""
    vp = pr.get("vis_plaque")
    if not vp or not vp.get("distances_coupe_mm"):
        return None
    c0 = np.asarray(vp["centre_trait"], float)
    ax = unitaire(vp["axe_proximal"])
    rb, rv = P.GUIDE_BROCHE_MM / 2, float(vp["diametre_mm"]) / 2
    res = []
    for b in broches:
        pts = np.array([b["entree_os"], b["sortie_os"]], float)
        if b["fragment"] == "distal":
            pts = appliquer(T, pts)
        t = (pts - c0) @ ax * (1.0 if b["fragment"] == "proximal" else -1.0)
        lo, hi = float(t.min()), float(t.max())
        d = min(max(lo - s1, s1 - hi, 0.0) - rb - rv for s1 in vp["distances_coupe_mm"])
        res.append({"nom": b["nom"], "position_le_long_de_l_os_mm": [round(lo, 2), round(hi, 2)], "degagement_mm": round(d, 2)})
    dmin = min(x["degagement_mm"] for x in res) if res else None
    return {"par_fragment": vp.get("par_fragment"), "distances_coupe_mm": vp["distances_coupe_mm"],
            "diametre_mm": vp["diametre_mm"], "marge_mm": vp["marge_mm"], "broches": res,
            "degagement_min_mm": dmin, "libre": bool(dmin is not None and dmin >= float(vp["marge_mm"]) - 0.05)}


def protocole(pr, cc, cv=None, cr=None, plaque=None, vis=None):
    """Operating procedure of the surgeon. cc: checks of the cutting guide; cv: neighbouring bones; cr: checks of the
    reduction guide (None if it could not be built)."""
    st = pr["strategie"]
    kind = st["type_coin"]
    if kind == "section":
        return protocole_section(pr, cc)
    derot = float(pr.get("correction", {}).get("derotation_deg", 0) or 0)
    fentes = cc["fentes"]
    p1, p2 = cc["ordre_retrait"]
    abord = st.get("abord")
    tous = [x["nom"] for x in cc["broches"]]
    n_tot = len(tous)
    liste_broches = ", ".join(tous[:-1]) + " and " + tous[-1] if n_tot > 1 else (tous[0] if tous else "")

    lignes = []
    if abord:
        lignes.append(f"{abord[:1].upper() + abord[1:]} approach: expose the bearing face of the bone over the whole length of the cutting guide.")
    elif st.get("abord_non_usuel"):
        lignes.append("UNUSUAL approach (wedge face outside the usual approaches): expose the bearing face shown; "
                      "retract or osteotomise the neighbouring bone if any, protect the structures on this side.")
    else:
        lignes.append("Approach: expose the bearing face of the bone over the whole length of the cutting guide.")
    lignes.append("Clear the soft tissues (periosteum included) over the bearing area: the guide is moulded on the bare bone of the "
                  f"CT scan, with a {_fr(P.GUIDE_JEU_MM, 1)} mm clearance; tissue under the shell would prevent it from seating.")
    lignes.append("Fit the cutting guide: it fits in one position only. Press on each half: it "
                  "must neither rock nor rotate around the bone.")
    lignes += lignes_broches(cc, garder_hors_os=(cr or {}).get("longueur_broche_hors_os_min_mm"))
    for i, x in enumerate(fentes):
        nom_f = f"slot {i + 1}" if len(fentes) > 1 else "the slot"
        D = _fr(x["profondeur_lame_mm"], 1)
        if x["profondeur"] == "complete":
            lignes.append(f"Cut through {nom_f} over the whole thickness of the bone (the blade crosses the opposite cortex at {D} mm "
                          "from the top of the tower); protect the soft tissues on the other side of the bone (Hohmann retractor).")
        elif st.get("osteotomie_complete") and len(fentes) > 1:
            # complete osteotomy (derotation): slot 1 has already gone through the bone; this one stops at the apex of the wedge
            lignes.append(f"Cut through {nom_f} down to the apex of the wedge, at {D} mm from the top of the tower (mark this "
                          "depth on the blade): the blade meets the cut of slot 1 there and the bone wedge comes loose.")
        else:
            lignes.append(f"Cut through {nom_f} down to the hinge, at {D} mm from the top of the tower (mark this depth "
                          "on the blade): the opposite cortex is kept.")
    lignes.append(f"Cut the 2 bridges (at both ends of {'slot 1' if len(fentes) > 1 else 'the slot'}) flush with the "
                  "halves, with a pin cutter.")
    lignes.append(f"Remove the {p1} half by sliding it along its pins, then the {p2} half"
                  + ("; remove the bone wedge." if kind == "fermeture" else "."))
    for nom in (cv or {}).get("a_osteotomiser") or (["fibula"] if (cv or {}).get("fibula_a_osteotomiser") else []):
        quoi, coupe, abord_v = OS_A_OSTEOTOMISER[nom]
        if nom == "ulna":                 # the ulna has its own guide (2nd bone), choice of the team on 25/11/2026
            lignes.append(f"Cut {quoi} with its own guide (2nd bone: CORA tab, step 14), through {abord_v}, with the pins "
                          f"of the radius left in place; without this guide, osteotomise it at the level of the {coupe} cut. "
                          "Left intact, it would prevent the correction.")
            continue
        lignes.append(f"Osteotomise {quoi} at the level of the {coupe} cut (osteotome or saw, through {abord_v}): "
                      "left intact, it would prevent the correction.")
    geste = "Close the wedge until the cut surfaces touch" if kind == "fermeture" else "Open the wedge"
    if abs(derot) >= 1:
        geste += f" and rotate the distal fragment by {_fr(derot)}° around its axis (derotation)"
    if st.get("regle_paley") == 2:
        geste += (f", letting the distal fragment slide by {_fr(st.get('translation_osteotomie_mm') or 0)} mm along "
                  "the cut (Paley rule 2: cut away from the CORA, this translation realigns the axes)")
    elif st.get("regle_paley") == 3:
        dec = (pr.get("prevision") or {}).get("translation_residuelle_mm") or 0
        geste += (f", without translation (Paley rule 3: cut away from the CORA, rotation around the hinge; the axes "
                  f"stay parallel, offset by {_fr(dec)} mm, an offset accepted by the surgeon)")
    ouv = (pr.get("coin") or {}).get("largeur_base_mm")
    if kind == "ouverture" and ouv:
        cote_ouv = f"the {abord} cortex" if abord in ("medial", "lateral", "cranial", "caudal") else "the cortex where the blade enters"
        geste += (f", up to a gap of {_fr(ouv)} mm between the two cut faces on {cote_ouv} (side where the blade "
                  "enters; gauge or calliper)")
    lignes.append(geste + f", until the {n_tot} pins are parallel.")
    if cr is not None:
        lignes.append(f"Slide the reduction guide onto the {n_tot} pins until its sleeves touch the bone: it "
                      "holds the fragments in the planned position (angle, torsion and translation). Two pins per "
                      "fragment prevent each fragment from rotating around its pins; only the sliding along the "
                      "pins remains free: keep the guide pressed against both fragments until the fixation.")
    if kind == "ouverture":
        lignes.append("Fill the opening (graft) according to the surgeon's practice.")
    l_vis = []                                   # screws of the plate: said just before the plate is placed
    if vis and vis.get("libre"):
        dv = ", ".join(_fr(x) for x in vis["distances_coupe_mm"])
        l_vis.append(f"Plate screws ({vis['par_fragment']} on each side of the cut, at {dv} mm): the pins and their "
                      f"holes pass between the screws, with at least {_fr(vis['degagement_min_mm'])} mm of bone. Centre the plate "
                      f"on the cut as planned: if it is shifted by more than {_fr(vis['degagement_min_mm'])} mm along the bone, a screw "
                      "would touch a pin (increase the margin mv for more tolerance). "
                      "If the plate covers pins (placed on the same face as the reduction guide), remove them after "
                      "the provisional fixation: no screw will fall into their hole.")
    elif vis:
        l_vis.append("Plate screws: at least one pin is in the path of a planned screw. Remove this pin before "
                      "drilling the hole of this screw (provisional fixation in place), or shift the plate.")
    if cr is not None and plaque and plaque.get("libre"):
        lignes += l_vis
        lignes.append(f"Plate zone kept free ({_fr(plaque['longueur_mm'], 0)} × {_fr(plaque['largeur_mm'], 0)} mm on the "
                      f"bearing face, centred on the cut): slide the plate sideways under the bar of the reduction guide "
                      f"(bar {_fr(plaque['barre_au_dessus_de_la_zone_mm'])} mm above the zone), press it against "
                      "the bone and screw it, with the reduction guide in place.")
        lignes.append(f"Then remove the reduction guide, then pins {liste_broches}.")
        return lignes
    if cr is not None:
        lignes.append("Hold the reduction to apply the plate: one or two provisional pins (Ø 1.2 to 1.6 mm) crossed "
                      "through the cut, away from the future plate, or pointed reduction forceps. Then remove "
                      "the reduction guide, which would be in the way of the plate.")
    else:
        lignes.append("Hold the reduction (pins parallel) with one or two provisional pins crossed through the "
                      "cut, or pointed reduction forceps.")
    lignes += l_vis
    lignes.append(f"Apply and screw the plate; then remove the provisional pins and pins {liste_broches}.")
    return lignes


# --------------------------------------------------------------------------- preview
def protocole_section(pr, cc):
    """Operating procedure of the guide of a 2nd bone (ulna): simple osteotomy, one complete cut; its distal end follows
    the distal fragment of the 1st bone (radius), held by the reduction guide of the radius."""
    st = pr["strategie"]
    premier = (pr.get("premier_os") or {}).get("os", "radius")
    x = cc["fentes"][0]
    p1, p2 = cc["ordre_retrait"]
    return [
        f"Order: after the cut of the {premier} and the removal of its cutting guide; the pins of the {premier} stay in "
        "place (they will be used for the reduction guide of the radius). The guide of the ulna avoids them.",
        f"{(st.get('abord') or 'caudolateral').capitalize()} approach to the ulna: expose its bearing face over the whole length of the guide.",
        "Clear the soft tissues (periosteum included) over the bearing area of the ulna, then fit its guide: it fits "
        "in one position only; press on each half, it must neither rock nor rotate.",
        *lignes_broches(cc),
        f"Cut through the slot over the whole thickness of the ulna (the blade crosses the opposite cortex at "
        f"{_fr(x['profondeur_lame_mm'], 1)} mm from the top of the tower); the blade comes out on the side of the {premier}: protect "
        "the space between the two bones (retractor).",
        "Cut the 2 bridges flush with the halves, with a pin cutter.",
        f"Remove the {p1} half by sliding it along its pins, then the {p2} half; remove the pins of the ulna.",
        f"Correct the {premier} (its reduction guide): the distal end of the ulna follows the distal fragment of the {premier}. "
        f"The two ends of the ulna no longer face each other (planned gap ≈ {_fr((pr.get('prevision') or {}).get('ecart_bouts_ulna_mm', 0), 0)} mm): "
        "this is expected, the ulna is not fixed.",
    ]


def apercu(chemin, v, f, moities, ponts, vc, fc, red, broches, broches_c, geo, voisins=(), voisins_c=()):
    """guide.png: three views (cutting guide from the front and the side, then corrected bone with the reduction guide),
    rendered by the numpy engine of rendu_apercu.py (neither VTK nor pyvista: lighter standalone application)."""
    import rendu_apercu as R
    u, fp = geo["u"], geo["face"]
    side = np.cross(u, fp)

    def boite(vv):                              # corners of the bounding box (+ 6 mm): framing of each view
        lo, hi = vv.min(0) - 6, vv.max(0) + 6
        return np.array([[x, y, z] for x in (lo[0], hi[0]) for y in (lo[1], hi[1]) for z in (lo[2], hi[2])])

    def cadre(*mans):
        return boite(np.vstack([depuis_manifold(m_)[0] for m_ in mans if m_ is not None]))

    def broche(x, centre, hauteur):
        return (*R.cylindre(centre, -x["d"], 0.8, hauteur), "#9aa0a6")

    # 2nd bone without a reduction guide (ulna): after the correction, the bone and the 1st bone corrected (the distal end follows the 1st bone)
    sans_red = red is None and vc is not None and geo.get("sans_reduction")
    avant = [(v, f, "#e8dcc4")] + [(vv, ff, "#cfcac2") for _n, vv, ff in voisins]
    avant += [(*depuis_manifold(m_), c_) for m_, c_ in zip(moities, ("#2f6db5", "#2aa198")) if m_ is not None]
    if ponts is not None and not ponts.is_empty():
        avant.append((*depuis_manifold(ponts), "#e8822b"))
    avant += [broche(x, x["a"] - x["d"] * (x["t_haut"] + x["t_sortie"] - 10) / 2, x["t_haut"] - x["t_sortie"] + 10)
              for x in broches]
    apres = []
    if red is not None or sans_red:
        apres = [(vc, fc, "#e8dcc4")] + [(vv, ff, "#cfcac2") for _n, vv, ff in voisins_c]
        if red is not None:
            apres.append((*depuis_manifold(red), "#8e44ad"))
            apres += [broche(x, x["a"] - x["d"] * 15, 60) for x in broches_c]
    b_coupe = cadre(*moities)
    b_apres = cadre(red) if red is not None else (boite(np.asarray(vc, float)) if sans_red else None)
    panneaux = [("Cutting guide: view of the bearing face", R.image(avant, R.vue(fp, -u), 580, 680, b_coupe)),
                ("Cutting guide: side view", R.image(avant, R.vue(side + 0.25 * fp, -u), 580, 680, b_coupe)),
                ("After correction: the bone follows the 1st bone" if sans_red else "After correction: reduction guide",
                 R.image(apres, R.vue(fp + 0.6 * side, -u), 580, 680, b_apres))]
    R.assembler(chemin, panneaux, largeur_px=1800, hauteur_px=760)


# --------------------------------------------------------------------------- dimensions of the generic guide
def dimensions_guide(pr, geo, cc, guide, red=None, gred=None, broches_c=()):
    """Dimensions of the generic guide for THIS case: the parameters (the same for all the cases, unless chosen otherwise)
    and the dimensions that follow from the bone of the scan (slots, towers, sleeves, pins, shell, overall size). Frame of
    the guide: axis of the bone (towards distal), side (axis × bearing face), bearing face (outwards)."""
    u, face = geo["u"], unitaire(geo["face"])
    cote = unitaire(np.cross(u, face))

    def encombrement(man):
        vv, _ = depuis_manifold(man)
        q = (vv - geo["K"]) @ np.vstack([u, cote, face]).T
        return {"longueur_axe_os_mm": round(float(np.ptp(q[:, 0])), 1), "largeur_mm": round(float(np.ptp(q[:, 1])), 1),
                "hauteur_mm": round(float(np.ptp(q[:, 2])), 1)}

    fentes = []
    for i, t in enumerate(geo["tours"]):
        s_ = t["sec"]
        fentes.append({"fente": i + 1, "role": "separation" if t["separation"] else "cut",
                       "largeur_mm": round(geo["ws"], 2), "longueur_mm": round(t["fente"]["longueur"], 1),
                       "largeur_os_mm": round(s_["lmax"] - s_["lmin"], 1),
                       "hauteur_tour_mm": round(t["h_top"] - t["h_base"], 1),
                       "guidage_mm": round(t["h_top"] - s_["hmax"] - geo["J"], 1), "epaisseur_tour_mm": round(geo["Tt"], 2),
                       "arret_lame": "opposite cortex" if t["profondeur"] == "complete" else "hinge",
                       "profondeur_lame_mm": round(t["h_top"] - t["h_stop"], 1)})
    plans = geo["plans"]
    broches = []
    for x in geo["broches"]:
        broches.append({"nom": x["nom"], "fragment": x["fragment"],
                        "distance_coupe_mm": round(min(abs(float((x["a"] - p) @ n)) for p, n in plans), 1),
                        "hauteur_manchon_mm": round(float(x["t_haut"] - x["t_os"]), 1)})
    ecarts = {}
    for fr_ in ("proximal", "distal"):
        g_ = [x for x in geo["broches"] if x["fragment"] == fr_]
        if len(g_) >= 2:
            ecarts[fr_] = round(float(np.linalg.norm(g_[0]["a"] - g_[1]["a"])), 1)
    s_haut, s_bas = geo["etendue_coque"]
    d = {
        "parametres": valeurs_parametres(),
        "fentes": fentes,
        "angle_entre_fentes_deg": round(angle_deg(plans[0][1], plans[-1][1]), 2) if len(plans) == 2 else 0.0,
        "manchon_diametre_exterieur_mm": round(2 * geo["Rs"], 2), "trou_broche_mm": round(2 * geo["rh"], 2),
        "broches": broches, "ecart_broches_mm": ecarts,
        "coque": {"longueur_mm": round(s_bas - s_haut, 1), "epaisseur_mm": round(geo["E"], 2), "jeu_mm": round(geo["J"], 2),
                  "secteur_deg": round(float(P.GUIDE_SECTEUR_DEG), 1)},
        "ponts": {"nombre": 2, "section_mm": [round(float(P.GUIDE_PAROI_MM), 2), round(float(geo["Hp"]), 2)]},
        "guide_coupe": encombrement(guide),
        "formules": {
            "slot length": "bone width in the cut plane + 2 mm",
            "top of the tower": "bone + j + e + g (at the highest point of the bone in the slot)",
            "blade depth": "from the top of the tower to the hinge, or to the opposite cortex (complete cut)",
            "tower thickness": "s + js + 2 p",
            "sleeve diameter": "Øb + jb + 2 p",
            "shell length": "from the most proximal pin − m to the most distal pin + m (≥ 10 mm from the joint ends)",
            "bridges": "p × hp, at the top of the end walls of the 1st slot",
        },
    }
    if red is not None and gred is not None:
        d["guide_reduction"] = {**encombrement(red), "barre_epaisseur_mm": round(float(P.REDUCTION_BARRE_MM), 2),
                                "manchon_longueur_mm": round(float(P.REDUCTION_MANCHON_MM), 2),
                                "ecart_os_mm": round(float(P.REDUCTION_ECART_MM), 2), "nombre_manchons": len(broches_c)}
    return d


# --------------------------------------------------------------------------- main program
def generer(prescription, maillage_os, dossier, journal=print, image=True, voisins=None, articulaire=None):
    """Builds and checks the two guides (cutting, reduction); writes the files in `dossier`. Returns the dictionary guide.json.
    voisins: [(name, vertices, triangles)] neighbouring bones in the frame of the planned bone (fibula; patella and fabellae
    for the femur), to be avoided by the guides; articulaire: joint cartilage, one value per vertex of the bone (uint8 ≥ 128,
    boolean or real ≥ 0.5). The dimensions of the generic guide chosen for this case (prescription > parametres_guide)
    apply for the duration of the construction."""
    pr = json.loads(Path(prescription).read_text(encoding="utf-8")) if not isinstance(prescription, dict) else prescription
    with parametres_du_cas(pr) as pc:
        return _generer(pr, maillage_os, dossier, journal, image, voisins, articulaire, pc)


class GuideImpossible(ValueError):
    """The cutting guide cannot be placed through the prescribed face (message for the surgeon)."""


def verifier_abord(pr):
    """A wedge whose blade entry face is behind a neighbouring bone (the fibula, usually: closing wedge of a
    varus of the tibia) is not feasible through a usual approach: a guide placed on this face would occupy the space between
    the bone and the neighbour, where it can neither be slid in, nor fixed, nor used for cutting. No guide: GuideImpossible,
    with the wedge type that the planning advises."""
    st = pr.get("strategie") or {}
    voisin = st.get("voisin_sur_lame")
    if not (st.get("abord_non_usuel") and voisin):
        return
    reco = (st.get("recommandation") or {}).get("type_coin")
    conseil = ((f"choose the {P.TYPES_COIN[reco]}" if reco == "ouverture" else f"choose the {P.TYPES_COIN.get(reco, reco)}")
               + " (advised by the planning)") if reco and reco != st.get("type_coin") \
        else "change the wedge type or the cut level"
    coin = "closing wedge" if st.get("type_coin") == "fermeture" else "opening wedge"
    raise GuideImpossible(
        f"cutting guide not built: for this {coin}, the blade must enter through a face where {voisin} is in its "
        f"path, and the guide would fill the space between the bone and {voisin}: it could be neither slid in, nor fixed, nor "
        f"used to cut. This wedge cannot be done through a usual approach: {conseil}.")


def _generer(pr, maillage_os, dossier, journal, image, voisins, articulaire, pc):
    appliques = pc.appliques
    t_debut = time.time()
    verifier_abord(pr)
    dossier = Path(dossier)
    dossier.mkdir(parents=True, exist_ok=True)
    # results of a previous construction in this folder (including the parts of the old versions: wedge
    # piece, locked halves…): deleted, so that the application only shows those of this construction. The
    # prescription, the bone and the neighbours written by the server are not touched.
    for motif in ("guide_coupe*.stl", "guide_coupe*.bin", "guide_reduction.stl", "guide_reduction.bin", "verrou_*.bin",
                  "os_corrige.stl", "os_corrige.bin", "guide.json", "guide.png", "plan_guide.*", "plan_generique.*"):
        for ancien in dossier.glob(motif):
            ancien.unlink(missing_ok=True)
    v, f = lire_maillage(maillage_os) if not isinstance(maillage_os, tuple) else maillage_os
    try:
        man_os = vers_manifold(v, f)
    except ValueError as e:
        journal(f"[step 7] bone: {e} (limited Boolean checks)")
        man_os = None

    voisins = [(str(n_), np.asarray(vv, float), np.asarray(ff, np.int64)) for n_, vv, ff in (voisins or []) if len(ff)]
    m_cart = masque_cartilage(articulaire, len(v))
    cart = v[m_cart] if m_cart is not None else None
    guide, moities, ponts, geo = guide_coupe(pr, v, f, journal, voisins, cart)
    guide, n_jeu = assurer_jeu(guide, v, f, geo["J"])
    guide, gv, gf, etat = exporter(guide, dossier / "guide_coupe.stl", "cutting guide")
    etat["sommets_repousses_au_jeu"] = n_jeu
    journal("[step 7] checks of the cutting guide…")
    cc = controles_coupe(pr, v, f, man_os, guide, moities, geo)
    cc.update(etat)
    m_prox, m_dist = cc.pop("_moities")
    cv = controles_voisins(guide, geo, voisins, cart)
    ecrire_bin(dossier / "guide_coupe.bin", gv, gf)
    for nom, m_ in (("guide_coupe_proximal", m_prox), ("guide_coupe_distal", m_dist), ("guide_coupe_ponts", ponts)):
        if m_ is not None and not m_.is_empty():
            ecrire_bin(dossier / f"{nom}.bin", *depuis_manifold(m_))
    fichiers = ["guide_coupe.stl"]
    rs = (pr.get("os_segmente") or {}).get("repere_scanner")
    if rs:                                     # same guide in the scanner frame (can be superimposed on the STL of the bone)
        M = np.asarray(rs["os_vers_scanner"], float)
        sv = gv @ M[:3, :3].T + M[:3, 3]
        ecrire_stl(dossier / "guide_coupe_scanner.stl", sv, gf[:, ::-1] if np.linalg.det(M[:3, :3]) < 0 else gf,
                   "cutting guide (scanner frame)")
        fichiers.append("guide_coupe_scanner.stl")

    # corrected bone (real correction: saw kerf compensated in closing), then separate reduction guide
    T = geo["T"]
    red = vc = fc = man_c = gred = None
    cr = None
    broches_c, voisins_c = geo["broches_c"], geo["voisins_c"]
    raison_reduction = "2 pins per fragment and a manifold bone are needed"
    nb_fr = {fr: sum(x["fragment"] == fr for x in geo["broches"]) for fr in ("proximal", "distal")}
    if man_os is not None:
        man_c = os_corrige(man_os, geo["plans"], T)
        vc, fc = depuis_manifold(man_c)
        ecrire_stl(dossier / "os_corrige.stl", vc, fc, "corrected bone (prediction)")
        ecrire_bin(dossier / "os_corrige.bin", vc, fc)
        fichiers.append("os_corrige.stl")
    sans_reduction = pr.get("guide_reduction") is False      # 2nd bone (ulna): it follows the 1st one, held by its reduction guide
    geo["sans_reduction"] = sans_reduction
    if man_c is not None and min(nb_fr.values()) >= 2 and not sans_reduction:
        try:
            red, gred = guide_reduction(pr, vc, fc, broches_c, journal, voisins_c)
        except ValueError as exc:
            red = None
            journal(f"[step 7] {exc}")
            raison_reduction = str(exc)
        if red is not None:
            red, n_jeu_r = assurer_jeu(red, vc, fc, P.GUIDE_JEU_MM)
            red, rv, rf, etat = exporter(red, dossier / "guide_reduction.stl", "reduction guide")
            etat["sommets_repousses_au_jeu"] = n_jeu_r
            cr = controles_reduction(red, vc, fc, broches_c, gred, man_c, voisins_c)
            cr.update(etat)
            ecrire_bin(dossier / "guide_reduction.bin", rv, rf)
            cr["broches_apres_correction"] = [{"nom": x["nom"], "point_axe": [round(float(c), 3) for c in x["a"]],
                                               "direction": [round(float(c), 5) for c in x["d"]]} for x in broches_c]
            fichiers.append("guide_reduction.stl")
    # plate zone (option): reduction guide and pins (outside the bone, up to the top of the sleeves) outside it
    plaque_info = None
    if pr.get("plaque") and pr["plaque"].get("demi_mm"):
        man_pl, _, bt = boite_plaque(pr["plaque"])
        plaque_info = {k: pr["plaque"].get(k) for k in ("longueur_mm", "largeur_mm", "epaisseur_mm", "hauteur_os_mm", "centre", "axes", "demi_mm")}
        if red is not None:
            d_min = []
            for x in broches_c:
                s = np.arange(-60.0, 60.0, 0.5)
                pts = x["a"][None, :] - np.outer(s, unitaire(x["d"]))
                h_ = (pts - gred["K"]) @ gred["o"]
                garde = (h_ > x["t_os"]) & (h_ < gred["t_top"])               # outside the bone, up to the top of the sleeves
                if garde.any():
                    d_min.append(float(distance_boite(pts[garde], bt).min()))
            plaque_info.update(
                volume_guide_reduction_dans_la_zone_mm3=round(float((red ^ man_pl).volume()), 3),
                barre_au_dessus_de_la_zone_mm=round(float(gred["t_b"] - gred["t_plaque"]), 2),
                distance_broches_zone_mm=round(min(d_min), 2) if d_min else None)
            plaque_info["libre"] = bool(plaque_info["volume_guide_reduction_dans_la_zone_mm3"] < 0.01
                                        and (not d_min or min(d_min) >= gred["Rs"]))
    # screws of the plate (option) against the pins, on the guide built (real corrected configuration)
    vis_info = controle_vis_plaque(pr, cc["broches"], T)
    tours = geo["tours"]
    alertes = []
    if cc["jeu_minimal_mesure_mm"] < geo["J"] - 0.05 or (cc["volume_interpenetration_mm3"] or 0) > 0.01:
        alertes.append("the cutting guide touches the bone (clearance smaller than required): DO NOT PRINT")
    if not cc["etanche_stl"]:
        alertes.append("STL of the cutting guide not watertight")
    if cc["moities_apres_coupe_des_ponts"] != cc["pieces_attendues"]:
        alertes.append(f"after cutting the bridges: {cc['moities_apres_coupe_des_ponts']} piece(s) instead of {cc['pieces_attendues']}")
    for nom, r in cc["retrait"].items():
        if r["points_bloques"]:
            alertes.append(f"{nom} half: removal blocked by the bone at {r['points_bloques']} point(s) out of {r['points_testes']}")
        if r.get("heurte_autre_moitie_mm3", 0) >= FROTTEMENT_MM3:
            alertes.append(f"{nom} half: on its way out, it hits the other half ({r['heurte_autre_moitie_mm3']} mm³)")
    for i, t in enumerate(tours):
        if t["profondeur"] != "complete" and not t["alignee_charniere"] and t["angle_charniere"] is not None:
            alertes.append(f"slot {i + 1} oblique to the hinge ({_fr(t['angle_charniere'], 0)}°): the blade depth given "
                           "protects the hinge at its highest point; finish the cut with an osteotome elsewhere")
    if cc["epaisseur_entre_fentes_mm"] is not None and cc["epaisseur_entre_fentes_mm"] < 1.5:
        alertes.append(f"slots very close to each other ({cc['epaisseur_entre_fentes_mm']} mm of material between them): closing "
                       "wedge too thin for two slots; consider an opening wedge")
    if cc["pieces_ecartees_mm3"]:                                   # (slot tower or sleeve: the islands of shell are treated separately)
        alertes.append(f"part(s) of a slot tower or sleeve detached from the guide: {', '.join(f'{x:.0f} mm³' for x in cc['pieces_ecartees_mm3'])}")
    if "tour 2" in cc["manchons_isoles"]:
        alertes.append("the 2nd slot tower is not connected to the rest of the guide: DO NOT PRINT")
    # insufficient bearing: with an unusual approach, it is usually the neighbouring bone that covers the bearing face (the
    # shell passes neither through it nor under it); say so, with the wedge that the planning advises
    st_ = pr.get("strategie") or {}
    reco = (st_.get("recommandation") or {}).get("type_coin")
    pourquoi = ((" (unusual approach: a neighbouring bone covers the bearing face; the planning advises the other type: "
                 + ("opening wedge)" if reco == "ouverture" else f"{P.TYPES_COIN.get(reco, reco)})")) if reco else
                " (unusual approach: a neighbouring bone covers the bearing face)") if st_.get("abord_non_usuel") else ""
    # minimum bearing proportional to the width of the bone in the slot (30 mm² per mm, at most 300 mm²): 300 mm² for a
    # femur or a tibia, ≈ 300 for the radius of dog A (10 mm), ≈ 215 for a 7 mm ulna
    largeur_os = max(1.0, min(x["longueur_mm"] for x in cc["fentes"]) - 2.0) if cc["fentes"] else 10.0
    appui_min = min(300.0, 30.0 * largeur_os)
    if cc["surface_appui_mm2"] < appui_min:
        alertes.append(f"guide seated on only {cc['surface_appui_mm2']:.0f} mm² (minimum {appui_min:.0f} mm² for a bone "
                       f"of {_fr(largeur_os)} mm): position poorly defined{pourquoi}")
    for nom, a_ in cc["appui_moities"].items():
        if a_["surface_mm2"] < 30:
            alertes.append(f"{nom} half without bearing on the bone ({a_['surface_mm2']:.0f} mm²){pourquoi}")
    for x in cc["broches"]:
        if x["traverse_un_plan"] or x["distance_plan_coupe_mm"] < 1.0:
            alertes.append(f"pin {x['nom']} too close to a cut plane ({x['distance_plan_coupe_mm']} mm)")
        if x["distance_trajet_lame_mm"] < 0.3:
            alertes.append(f"pin {x['nom']} in the path of the blade (the saw would touch it)")
        if x["manchon_plein"] < 0.6:
            alertes.append(f"sleeve of pin {x['nom']} missing or incomplete ({100 * x['manchon_plein']:.0f} % of material): DO NOT PRINT")
        if x["trop_pres_articulation"]:
            alertes.append(f"pin {x['nom']} at {x['distance_extremite_os_mm']} mm from the end of the bone")
    lim = cv["limites"]
    for nom, r_ in cv["voisins"].items():
        dg, vol = r_["distance_guide_mm"], r_["interpenetration_mm3"] or 0
        if vol > 0.01 or (dg is not None and dg < lim["guide_voisin_mm"] - 0.1):
            alertes.append(f"the cutting guide {'goes through' if vol > 0.01 else 'touches'} the {P.nom_os(nom)} (clearance {dg} mm)")
    if cv["cartilage"] and cv["cartilage"]["distance_guide_mm"] is not None and cv["cartilage"]["distance_guide_mm"] < lim["guide_cartilage_mm"]:
        alertes.append(f"the cutting guide rests on the joint cartilage ({cv['cartilage']['distance_guide_mm']} mm)")
    for nb, r_ in cv["broches"].items():
        for nom, dd_ in r_.items():
            if nom == "cartilage":
                if dd_["axe_broche_mm"] < lim["broche_cartilage_axe_mm"] - 0.1 or dd_["axe_manchon_mm"] < lim["manchon_cartilage_axe_mm"] - 0.1:
                    alertes.append(f"pin {nb} or its sleeve too close to the cartilage ({min(dd_.values())} mm from the axis)")
            elif dd_["axe_broche_mm"] < lim["broche_voisin_axe_mm"] - 0.1 or dd_["axe_manchon_mm"] < lim["manchon_voisin_axe_mm"] - 0.1:
                alertes.append(f"pin {nb} or its sleeve against the {P.nom_os(nom)} ({min(dd_.values())} mm from the axis)")
    if vis_info and not vis_info["libre"]:
        pres = [x["nom"] for x in vis_info["broches"] if x["degagement_mm"] < vis_info["marge_mm"] - 0.05]
        alertes.append(f"pin(s) {', '.join(pres)} less than {_fr(vis_info['marge_mm'])} mm from a plate screw "
                       f"({_fr(vis_info['degagement_min_mm'])} mm): remove it before drilling this screw")
    if cr is None:
        if not sans_reduction:
            alertes.append(f"reduction guide not built ({raison_reduction})")
    else:
        if not cr["etanche_stl"]:
            alertes.append("STL of the reduction guide not watertight")
        if plaque_info and plaque_info.get("libre") is False:
            alertes.append("plate zone occupied by the reduction guide or a pin: apply the plate after "
                           "removing the reduction guide (provisional fixation)")
        if cr["distance_barre_os_mm"] is not None and cr["distance_barre_os_mm"] < P.REDUCTION_ECART_MM - 0.5:
            alertes.append(f"bar of the reduction guide at {cr['distance_barre_os_mm']} mm from the bone")
        for nom, r_ in cr["voisins"].items():
            if r_["distance_guide_mm"] is not None and r_["distance_guide_mm"] < P.GUIDE_JEU_VOISIN_MM - 0.1:
                alertes.append(f"the reduction guide touches the {P.nom_os(nom)} after the correction (clearance {r_['distance_guide_mm']} mm)")

    info = {
        "generateur": "CT-CORA3D step 7 (etape7_guide.py)",
        "programme": P.PROGRAMME, "date": time.strftime("%Y-%m-%d %H:%M"),
        "os": pr.get("os"), "type_coin": pr["strategie"]["type_coin"],
        "prescription": {"schema_version": pr.get("schema_version"), "theta_deg": pr["deformite"]["theta_deg"],
                         "derotation_deg": pr.get("correction", {}).get("derotation_deg", 0)},
        "repere": pr.get("repere"),
        "parametres": {"jeu_mm": P.GUIDE_JEU_MM, "epaisseur_coque_mm": P.GUIDE_EPAISSEUR_MM,
                       "guidage_mm": P.GUIDE_GUIDAGE_MM, "paroi_mm": P.GUIDE_PAROI_MM,
                       "lame_mm": P.GUIDE_LAME_MM, "jeu_fente_mm": P.GUIDE_JEU_FENTE_MM,
                       "broche_mm": P.GUIDE_BROCHE_MM, "jeu_broche_mm": P.GUIDE_JEU_BROCHE_MM,
                       "marge_mm": P.GUIDE_MARGE_MM, "secteur_deg": P.GUIDE_SECTEUR_DEG,
                       "depouille_deg": P.GUIDE_DEPOUILLE_DEG, "conge_mm": P.GUIDE_CONGE_MM,
                       "pont_mm": [P.GUIDE_PAROI_MM, round(geo["Hp"], 2)], "pas_grille_mm": round(geo["gr"].h, 3),
                       "reduction_ecart_mm": P.REDUCTION_ECART_MM, "reduction_manchon_mm": P.REDUCTION_MANCHON_MM,
                       "jeu_voisin_mm": P.GUIDE_JEU_VOISIN_MM, "marge_cartilage_mm": P.GUIDE_MARGE_CARTILAGE_MM,
                       "chanfrein_mm": P.GUIDE_CHANFREIN_MM},
        "parametres_modifies": appliques,
        "parametres_defaut": pc.defauts,
        "strategie": {k_: pr["strategie"].get(k_) for k_ in ("type_coin", "regle_paley", "abord", "osteotomie_complete",
                                                              "translation_osteotomie_mm", "charniere_profondeur_mm",
                                                              "decalage_coupe_signe_mm", "configuration_broches",
                                                              "abord_non_usuel", "coin_mixte")},
        "correction_reelle": {"T_4x4": [[round(float(x), 6) for x in l_] for l_ in np.asarray(T, float)],
                              "compensation_trait_scie_mm": round(float(np.linalg.norm(np.asarray(T, float)[:3, 3]
                                                                                       - geo["T_prescrit"][:3, 3])), 3)},
        "voisins_et_cartilage": dict(cv, voisins_evites_guide_coupe=geo["voisins_evites"],
                                     cartilage_connu=cart is not None,
                                     noeuds_coque_retires_cartilage=geo["noeuds_coque_cartilage"]),
        "guide_coupe": dict(cc, pieces=[mesures_piece(guide, "cutting guide")]),
        "guide_reduction": dict(cr, pieces=[mesures_piece(red, "reduction guide")]) if cr else None,
        "plaque": plaque_info,
        "vis_plaque": vis_info,
        "protocole": protocole(pr, cc, cv, cr, plaque_info, vis_info),
        "alertes": alertes,
        "fichiers": fichiers,
        "duree_s": None,
    }
    info["dimensions"] = dimensions_guide(pr, geo, cc, guide, red, gred if red is not None else None, broches_c)
    if image:
        try:
            apercu(dossier / "guide.png", v, f, (m_prox, m_dist), ponts, vc, fc, red, geo["broches"], broches_c, geo,
                   voisins, voisins_c)
            info["fichiers"].append("guide.png")
        except Exception as e:                       # the preview is optional (off-screen display not available)
            journal(f"[step 7] preview not created: {e}")
        try:                                         # 2D drawings: generic (symbols) and dimensioned (this case)
            import dessin_guide
            journal("[step 7] 2D drawings of the guide (generic and dimensioned)…")
            info["fichiers"] += dessin_guide.dessiner(dossier, pr, info, v, f, guide, (m_prox, m_dist), ponts, red, geo,
                                                      broches_c, vc, fc)
        except Exception as e:                       # the drawing is optional: the guide stays valid
            journal(f"[step 7] 2D drawing not created: {type(e).__name__}: {e}")
    info["duree_s"] = round(time.time() - t_debut, 1)
    (dossier / "guide.json").write_text(json.dumps(info, ensure_ascii=False, indent=2), encoding="utf-8")
    g = info["guide_coupe"]
    journal(f"[step 7] cutting guide: min. clearance {g['jeu_minimal_mesure_mm']} mm, bearing {g['surface_appui_mm2']} mm², "
            f"{g['moities_apres_coupe_des_ponts']} halves after the bridges, watertight {g['etanche_stl']}, blade depth "
            + " and ".join(f"{_fr(x['profondeur_lame_mm'], 1)} mm" for x in g["fentes"]) + "; "
            + (f"reduction guide: bar at {cr['distance_barre_os_mm']} mm from the bone; " if cr else "")
            + f"{len(alertes)} warning(s), {info['duree_s']} s")
    return info


def main():
    a = argparse.ArgumentParser(description=__doc__.splitlines()[1])
    a.add_argument("--prescription", required=True, help="prescription.json (CORA tab, step 12)")
    a.add_argument("--os", required=True, help="mesh of the planned bone (.bin of the application or .stl)")
    a.add_argument("--sortie", required=True, help="output folder")
    a.add_argument("--voisin", action="append", default=[], metavar="NAME=FILE",
                   help="neighbouring bone to avoid (.bin or .stl, bone frame), for example fibula=fibula.bin; can be repeated")
    a.add_argument("--cartilage", help="joint cartilage of the bone: binary file, 1 byte per vertex (≥ 128)")
    a.add_argument("--sans-image", action="store_true")
    x = a.parse_args()
    voisins = []
    for item in x.voisin:
        nom, _, chemin = item.partition("=")
        voisins.append((nom, *lire_maillage(chemin)))
    art = np.frombuffer(Path(x.cartilage).read_bytes(), np.uint8) if x.cartilage else None
    info = generer(x.prescription, x.os, x.sortie, image=not x.sans_image, voisins=voisins, articulaire=art)
    for al in info["alertes"]:
        print("  ALERT:", al)


if __name__ == "__main__":
    main()
