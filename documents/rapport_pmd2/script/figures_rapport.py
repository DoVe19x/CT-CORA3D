"""
figures_rapport.py : figures calculées du rapport PMD2 (matplotlib), écrites en PDF vectoriel dans images/.

Usage : python script/figures_rapport.py   (Python du projet : numpy et matplotlib)
  regles_paley.pdf  les règles 1, 2 et 3 de Paley sur un os schématique (coupe au CORA, coupe à d1 du CORA
                    avec translation, coupe à d1 avec rotation à la charnière et axes décalés) ;
  broches.pdf       deux broches par fragment : les broches distales sont forées avec l'inverse de la correction et
                    deviennent parallèles aux broches proximales quand la correction est la bonne.
"""
from pathlib import Path

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
from matplotlib.patches import Polygon

SORTIE = Path(__file__).resolve().parent.parent / "images"
plt.rcParams.update({"font.family": "Avenir Next", "font.size": 9, "pdf.fonttype": 42})

OS_FOND, OS_BORD = "#efe3cc", "#9c8a6c"
BLEU, ORANGE, ROUGE, VIOLET, GRIS = "#1f5f8b", "#b8611a", "#c0392b", "#6f4a99", "#444444"
OMEGA = np.radians(20)       # angle de la déformation
H = 6.0                      # demi-largeur de l'os (mm)
L1, L2 = 50.0, 62.0          # longueurs des segments proximal et distal
D1 = 22.0                    # distance CORA-coupe (règles 2 et 3)


def rot(a):
    c, s = np.cos(a), np.sin(a)
    return np.array([[c, -s], [s, c]])


def contour(axe, h=H):
    """Contour d'un os dont l'axe est une ligne brisée (raccord en onglet aux coudes)."""
    axe = np.asarray(axe, float)
    gauche, droite = [], []
    for i, p in enumerate(axe):
        dirs = []
        if i > 0:
            d = p - axe[i - 1]; dirs.append(d / np.linalg.norm(d))
        if i < len(axe) - 1:
            d = axe[i + 1] - p; dirs.append(d / np.linalg.norm(d))
        t = sum(dirs); t /= np.linalg.norm(t)
        n = np.array([-t[1], t[0]])
        # onglet : la normale moyenne est allongée pour garder l'épaisseur des deux segments
        k = h / max(np.dot(n, np.array([-dirs[0][1], dirs[0][0]])), 0.2)
        gauche.append(p + k * n); droite.append(p - k * n)
    return np.array(gauche + droite[::-1])


def dessiner_os(ax, pts, alpha=1.0, pointilles=False):
    ax.add_patch(Polygon(pts, closed=True, facecolor=OS_FOND if not pointilles else "none", edgecolor=OS_BORD,
                         lw=1.1, ls="--" if pointilles else "-", alpha=alpha, zorder=1))


def axe(ax, a, b, couleur, ls="-", lw=1.6):
    ax.plot([a[0], b[0]], [a[1], b[1]], color=couleur, lw=lw, ls=ls, zorder=3)


def cadre(ax, titre):
    ax.set_aspect("equal"); ax.axis("off")
    ax.set_title(titre, fontsize=10, fontweight="bold", loc="left")
    ax.set_xlim(-24, 40); ax.set_ylim(-86, L1 + 6)


def regles():
    C = np.zeros(2)
    haut = np.array([0.0, L1])
    v = np.array([np.sin(OMEGA), -np.cos(OMEGA)])          # direction distale de l'os déformé
    R = rot(-OMEGA)                                         # correction : amène v sur (0, -1)
    bout = C + L2 * v
    fig, axs = plt.subplots(1, 3, figsize=(7.2, 3.7))

    # (a) règle 1 : coupe et ACA au CORA
    ax = axs[0]; cadre(ax, "a) Règle 1")
    dessiner_os(ax, contour([haut, C, bout]), pointilles=True)
    dessiner_os(ax, contour([haut, C, R @ bout]))
    ax.plot([-H - 1, H + 1], [0, 0], color=ROUGE, lw=1.2, zorder=4)
    axe(ax, haut, R @ bout, BLEU)
    ax.plot(*C, "o", color=ROUGE, ms=5, zorder=5)
    ax.annotate("coupe et ACA\nau CORA", C, (9, 12), fontsize=8, color=ROUGE,
                arrowprops=dict(arrowstyle="-", color=ROUGE, lw=0.8))
    ax.text(-22, -84, "axes réalignés,\nsans translation", fontsize=8)

    # (b) règle 2 : coupe à d1, ACA au CORA : rotation autour du CORA, puis le fragment glisse le long de la coupe
    ax = axs[1]; cadre(ax, "b) Règle 2 (T > T$_{max}$)")
    H1 = C + D1 * v
    dessiner_os(ax, contour([haut, C, bout]), pointilles=True)
    dessiner_os(ax, contour([haut, C, H1]))
    frag = [R @ H1, R @ bout]
    dessiner_os(ax, contour(frag))
    n_coupe = np.array([v[1], -v[0]]) * -1
    ax.plot(*np.array([H1 - (H + 2) * np.array([-v[1], v[0]]), H1 + (H + 2) * np.array([-v[1], v[0]])]).T,
            color=ROUGE, lw=1.2, zorder=4)
    axe(ax, haut, frag[1], BLEU)
    ax.plot(*C, "x", color=VIOLET, ms=7, mew=2, zorder=5)
    ax.annotate("ACA au CORA", C, (10, 14), fontsize=8, color=VIOLET,
                arrowprops=dict(arrowstyle="-", color=VIOLET, lw=0.8))
    ax.annotate("", R @ H1, H1, arrowprops=dict(arrowstyle="->", color=GRIS, lw=1.2), zorder=6)
    ax.text(H1[0] + 9, H1[1] - 8, "translation T\nle long de la coupe", fontsize=8)
    ax.text(-22, -84, "axes réalignés,\nmais glissement", fontsize=8)

    # (c) règle 3 : coupe à d1, rotation à la charnière posée sur la coupe : pas de translation, axes décalés
    ax = axs[2]; cadre(ax, "c) Règle 3 (T ≤ T$_{max}$)")
    dessiner_os(ax, contour([haut, C, bout]), pointilles=True)
    dessiner_os(ax, contour([haut, C, H1]))
    frag = [H1, H1 + R @ (bout - H1)]
    dessiner_os(ax, contour(frag))
    ax.plot(*np.array([H1 - (H + 2) * np.array([-v[1], v[0]]), H1 + (H + 2) * np.array([-v[1], v[0]])]).T,
            color=ROUGE, lw=1.2, zorder=4)
    axe(ax, haut, C, BLEU)
    axe(ax, C, np.array([0, frag[1][1]]), BLEU, ls="--", lw=1.0)
    axe(ax, frag[0], frag[1], ORANGE)
    ax.plot(*H1, "x", color=VIOLET, ms=7, mew=2, zorder=5)
    ax.annotate("ACA = charnière\nsur la coupe", H1, (13, -8), fontsize=8, color=VIOLET,
                arrowprops=dict(arrowstyle="-", color=VIOLET, lw=0.8))
    ym = frag[1][1] + 8
    ax.annotate("", (0, ym), (H1[0], ym), arrowprops=dict(arrowstyle="<->", color=GRIS, lw=1.0))
    ax.text(-23, ym, "décalage", fontsize=8, va="center")
    ax.text(-22, -84, "axes parallèles\nmais décalés", fontsize=8)

    for ax in axs:
        ax.text(8, L1 - 4, "axe proximal", fontsize=7.5, color=BLEU)
    fig.tight_layout()
    fig.savefig(SORTIE / "regles_paley.pdf")
    plt.close(fig)


def broches():
    C = np.zeros(2)
    haut = np.array([0.0, L1])
    v = np.array([np.sin(OMEGA), -np.cos(OMEGA)])
    R = rot(-OMEGA)
    bout = C + L2 * v
    fig, axs = plt.subplots(1, 2, figsize=(6.2, 3.6))
    long = 30

    def broche(ax, centre, d, couleur, nom):
        a, b = centre - long / 2 * d, centre + long / 2 * d
        ax.plot([a[0], b[0]], [a[1], b[1]], color=couleur, lw=2.4, solid_capstyle="round", zorder=4)
        ax.text(b[0] + 1.5, b[1], nom, fontsize=8.5, color=couleur, va="center", fontweight="bold")

    # deux broches par fragment, l'une derrière l'autre le long de l'os (écart 10 mm)
    prox = [("P1", np.array([0.0, 22.0])), ("P2", np.array([0.0, 32.0]))]
    dist = [("D1", C + 26 * v), ("D2", C + 36 * v)]
    # avant : les broches distales sont forées avec l'inverse de la correction
    ax = axs[0]; cadre(ax, "avant la correction")
    dessiner_os(ax, contour([haut, C, bout]))
    ax.plot([-H - 1, H + 1], [0, 0], color=ROUGE, lw=1.2, zorder=4)
    for nom, c in prox:
        broche(ax, c, np.array([1.0, 0.0]), GRIS, nom)
    for nom, c in dist:
        broche(ax, c, R.T @ np.array([1.0, 0.0]), ORANGE, nom)
    ax.text(-22, -84, "D1 et D2 sont forées avec\nl'inverse de la correction :\npas parallèles à P1 et P2", fontsize=8)
    # après : les quatre broches sont parallèles
    ax = axs[1]; cadre(ax, "après la correction")
    dessiner_os(ax, contour([haut, C, R @ bout]))
    ax.plot([-H - 1, H + 1], [0, 0], color=ROUGE, lw=1.2, zorder=4)
    for nom, c in prox:
        broche(ax, c, np.array([1.0, 0.0]), GRIS, nom)
    for nom, c in dist:
        broche(ax, R @ c, np.array([1.0, 0.0]), ORANGE, nom)
    ax.text(-22, -84, "les 4 broches sont parallèles\nexactement quand la\ncorrection est la bonne", fontsize=8)
    for ax in axs:
        ax.set_xlim(-24, 44)
    fig.tight_layout()
    fig.savefig(SORTIE / "broches.pdf")
    plt.close(fig)


if __name__ == "__main__":
    SORTIE.mkdir(exist_ok=True)
    regles()
    broches()
    print("figures écrites dans", SORTIE)
