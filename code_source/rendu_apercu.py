"""
rendu_apercu.py: 3D previews in PNG, without VTK or pyvista: segmented bones (step 5, apercu_3d.png) and guides (step 7,
guide.png).

Why: pyvista was only used for these two images, but it made the standalone application embed ALL of VTK
(≈ 510 MB out of 806 MB). The rendering reuses the numpy depth buffer of the 2D drawings (dessin_guide._rendu):
orthogonal projection, each pixel keeps the triangle closest to the observer. Shading: a triangle is all the
brighter as it faces the viewer (light placed at the observer, like a headlamp), with a small
highlight. The views are assembled and titled by matplotlib (“Agg” engine, no screen).

Usage:
    v_ = vue(direction_to_the_observer, up)
    img = image([(vertices, triangles, "#e8dcc4"), …], v_, 600, 700)
    assembler(png_path, [("title", img), …])
"""
import numpy as np
import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt                     # noqa: E402
from matplotlib.colors import to_rgb                # noqa: E402

from dessin_guide import _projeter, _rendu          # noqa: E402

AMBIANTE = 0.28                                     # share of the colour kept on a face seen edge-on
REFLET = 0.18                                       # intensity of the highlight (faces seen from the front)


def _unitaire(v):
    v = np.asarray(v, float)
    n = np.linalg.norm(v)
    return v / n if n > 0 else v


def vue(direction, haut):
    """Frame of the view: z towards the observer (direction), y towards the top of the image (haut, made perpendicular),
    x to the right. Same convention as the views of the 2D drawings (dessin_guide._projeter)."""
    z = _unitaire(direction)
    h = np.asarray(haut, float)
    y = _unitaire(h - (h @ z) * z)
    return {"o": np.zeros(3), "x": np.cross(y, z), "y": y, "z": z}


def cylindre(centre, direction, rayon, hauteur, segments=20):
    """Closed cylinder (pin): vertices and triangles."""
    d = _unitaire(direction)
    a = _unitaire(np.cross(d, [1.0, 0.0, 0.0] if abs(d[0]) < 0.9 else [0.0, 1.0, 0.0]))
    b = np.cross(d, a)
    t = np.linspace(0, 2 * np.pi, segments, endpoint=False)
    cercle = np.cos(t)[:, None] * a + np.sin(t)[:, None] * b
    c = np.asarray(centre, float)
    bas, haut = c - d * hauteur / 2, c + d * hauteur / 2
    v = np.vstack([bas + rayon * cercle, haut + rayon * cercle, [bas], [haut]])
    i = np.arange(segments)
    j = (i + 1) % segments
    n = segments
    f = np.vstack([np.column_stack([i, j, n + j]), np.column_stack([i, n + j, n + i]),
                   np.column_stack([np.full(n, 2 * n), j, i]), np.column_stack([np.full(n, 2 * n + 1), n + i, n + j])])
    return v, f


def lire_stl(chemin):
    """Binary STL (the one written by etape4_maillage.ecrire_stl): vertices (3 per triangle) and triangles."""
    b = open(chemin, "rb").read()
    n = int(np.frombuffer(b, np.uint32, 1, 80)[0])
    if len(b) != 84 + 50 * n:                       # text STL or other format: trimesh library
        import trimesh
        m = trimesh.load(chemin, process=False)
        return np.asarray(m.vertices, float), np.asarray(m.faces, np.int64)
    enr = np.frombuffer(b, np.dtype([("n", "<f4", 3), ("v", "<f4", (3, 3)), ("a", "<u2")]), n, 84)
    return enr["v"].reshape(-1, 3).astype(float), np.arange(3 * n, dtype=np.int64).reshape(-1, 3)


def image(objets, v_, largeur_px, hauteur_px, bornes=None, marge=0.04):
    """RGB image (row 0 = top) of the objects [(vertices, triangles, colour), …] seen along v_ (see vue()).
    bornes: 3D points that must fit in the image (default: all the vertices); marge: fraction added."""
    tris, cols, pts = [], [], []
    for s, t, c in objets:
        s, t = np.asarray(s, float), np.asarray(t, np.int64)
        if not len(t):
            continue
        q = _projeter(s, v_)
        n = np.cross(s[t[:, 1]] - s[t[:, 0]], s[t[:, 2]] - s[t[:, 0]])
        n /= np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-12)
        face = np.abs(n @ v_["z"])[:, None]          # 1: face seen from the front; 0: seen edge-on
        cols.append(np.clip(np.array(to_rgb(c)) * (AMBIANTE + (1 - AMBIANTE) * face) + REFLET * face ** 24, 0, 1))
        tris.append(q[t])
        pts.append(q)
    if not tris:
        return np.ones((hauteur_px, largeur_px, 3))
    p = _projeter(np.asarray(bornes, float), v_) if bornes is not None else np.vstack(pts)
    lo, hi = p[:, :2].min(0), p[:, :2].max(0)
    centre, etendue = (lo + hi) / 2, np.maximum(hi - lo, 1e-6) * (1 + 2 * marge)
    pas = max(etendue[0] / largeur_px, etendue[1] / hauteur_px)
    demi = np.array([largeur_px, hauteur_px]) * pas / 2
    lims = (centre[0] - demi[0], centre[0] + demi[0], centre[1] - demi[1], centre[1] + demi[1])
    _, img, _ = _rendu(np.vstack(tris), np.vstack(cols), lims, pas)
    return img[::-1]


def assembler(chemin, panneaux, largeur_px=1800, hauteur_px=760, taille_titre=11):
    """PNG: the images side by side, each one under its title."""
    fig, axes = plt.subplots(1, len(panneaux), figsize=(largeur_px / 100, hauteur_px / 100), dpi=100)
    for ax, (titre, img) in zip(np.atleast_1d(axes), panneaux):
        ax.imshow(img, interpolation="antialiased")
        ax.set_title(titre, fontsize=taille_titre)
        ax.axis("off")
    fig.subplots_adjust(left=0.005, right=0.995, bottom=0.005, top=0.93, wspace=0.02)
    fig.savefig(chemin, facecolor="white")
    plt.close(fig)
