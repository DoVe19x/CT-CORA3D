"""
schemas_rapport.py : schémas draw.io du rapport PMD2 (fichiers .drawio modifiables dans draw.io).

Usage : python3 script/schemas_rapport.py      (écrit les .drawio dans schemas/)
Le script construire.sh les exporte ensuite en PDF vectoriel avec draw.io (images/).
Pour retoucher un schéma : l'ouvrir dans draw.io. Relancer ce script écrase les retouches : copier le fichier
sous un autre nom avant de le retoucher, ou modifier ce script.

Le schéma « workflow » reprend le workflow V3 de l'équipe (documents/Imane/Workflow_vetoV3.drawio, page 2),
complété par la partie 2 (génération des guides) telle qu'elle est faite dans le logiciel.
"""
from pathlib import Path
from xml.sax.saxutils import escape

DOSSIER = Path(__file__).resolve().parent.parent / "schemas"
POLICE = "Avenir Next"

# (fond, bord)
COULEURS = {
    "logiciel": ("#e6f0fa", "#1f5f8b"),
    "chirurgien": ("#fdf0e2", "#b8611a"),
    "alerte": ("#f2f2f2", "#777777"),
    "guides": ("#e8f5e4", "#3a7d2c"),
    "bloc": ("#f1eaf7", "#6f4a99"),
    "fait": ("#e8f5e4", "#3a7d2c"),
    "partiel": ("#fff6db", "#b38600"),
    "afaire": ("#fbe9e9", "#b03a3a"),
    "cadre1": ("none", "#1f5f8b"),
    "cadre2": ("none", "#3a7d2c"),
}


def _q(t):
    return escape(t, {'"': "&quot;"})


def T(titre, detail="", taille=11):
    """Texte d'une boîte : titre en gras, détail plus petit en dessous."""
    return f"<b>{titre}</b>" + (f"<br><font style='font-size:{taille}px'>{detail}</font>" if detail else "")


class Schema:
    def __init__(self):
        self.cellules, self.n = [], 1

    def _ajouter(self, valeur, style, x, y, l, h):
        self.n += 1
        self.cellules.append(f'<mxCell id="c{self.n}" value="{_q(valeur)}" style="{style}" vertex="1" parent="1">'
                             f'<mxGeometry x="{x}" y="{y}" width="{l}" height="{h}" as="geometry"/></mxCell>')
        return f"c{self.n}"

    def boite(self, x, y, l, h, texte, couleur="logiciel", taille=12, pointilles=False, forme="rounded=1;arcSize=12;"):
        fond, bord = COULEURS[couleur]
        style = (forme + f"whiteSpace=wrap;html=1;fillColor={fond};strokeColor={bord};strokeWidth=1.5;"
                 f"fontFamily={POLICE};fontSize={taille};align=center;verticalAlign=middle;spacing=4;"
                 + ("dashed=1;" if pointilles else ""))
        return self._ajouter(texte, style, x, y, l, h)

    def losange(self, x, y, l, h, texte, couleur="chirurgien", taille=12):
        return self.boite(x, y, l, h, texte, couleur, taille, forme="rhombus;")

    def cadre(self, x, y, l, h, titre, couleur):
        _, bord = COULEURS[couleur]
        style = (f"rounded=1;arcSize=3;whiteSpace=wrap;html=1;fillColor=none;strokeColor={bord};strokeWidth=1.5;"
                 f"dashed=1;fontFamily={POLICE};fontSize=13;fontStyle=1;fontColor={bord};align=left;"
                 "verticalAlign=top;spacingLeft=10;spacingTop=4;")
        return self._ajouter(titre, style, x, y, l, h)

    def texte(self, x, y, l, h, texte, taille=11, align="left", couleur="#333333"):
        style = (f"text;html=1;whiteSpace=wrap;fontFamily={POLICE};fontSize={taille};align={align};"
                 f"verticalAlign=middle;fontColor={couleur};")
        return self._ajouter(texte, style, x, y, l, h)

    def fleche(self, a, b, texte="", sortie=None, entree=None, points=(), pointilles=False):
        self.n += 1
        style = ("edgeStyle=orthogonalEdgeStyle;rounded=1;html=1;endArrow=block;endFill=1;strokeColor=#444444;"
                 f"strokeWidth=1.5;fontFamily={POLICE};fontSize=11;fontStyle=1;labelBackgroundColor=#ffffff;"
                 + ("dashed=1;" if pointilles else ""))
        if sortie:
            style += f"exitX={sortie[0]};exitY={sortie[1]};exitDx=0;exitDy=0;"
        if entree:
            style += f"entryX={entree[0]};entryY={entree[1]};entryDx=0;entryDy=0;"
        pts = "".join(f'<mxPoint x="{x}" y="{y}"/>' for x, y in points)
        tableau = '<Array as="points">' + pts + "</Array>" if pts else ""
        self.cellules.append(f'<mxCell id="c{self.n}" value="{_q(texte)}" style="{style}" edge="1" parent="1" '
                             f'source="{a}" target="{b}"><mxGeometry relative="1" as="geometry">{tableau}'
                             '</mxGeometry></mxCell>')

    def ecrire(self, nom):
        xml = ('<mxfile host="CT-CORA3D"><diagram id="d" name="' + escape(nom) + '"><mxGraphModel grid="0" page="0">'
               '<root><mxCell id="0"/><mxCell id="1" parent="0"/>' + "".join(self.cellules) +
               '</root></mxGraphModel></diagram></mxfile>')
        DOSSIER.mkdir(exist_ok=True)
        (DOSSIER / f"{nom}.drawio").write_text(xml, encoding="utf-8")


# --------------------------------------------------------------------------------------------- workflow V3
def workflow():
    s = Schema()
    xa, la = 25, 320            # colonne principale (partie 1)
    xb, lb = 415, 330           # colonne de droite (alertes, boucle d1 / T_max)
    ca = xa + la / 2
    gap = 12

    s.cadre(5, 0, 755, 944, "PARTIE 1 : PLANIFICATION DE L'OSTÉOTOMIE", "cadre1")
    s.cadre(5, 954, 755, 156, "PARTIE 2 : GÉNÉRATION DES GUIDES (COUPE ET RÉDUCTION)", "cadre2")

    y = 32
    ids = {}

    def suivant(cle, h, texte, couleur="logiciel", losange=False, l=None):
        nonlocal y
        if losange:
            ll = l or 230
            ids[cle] = s.losange(ca - ll / 2, y, ll, h, texte, couleur)
        else:
            ids[cle] = s.boite(xa, y, la, h, texte, couleur)
        haut = y
        y += h + gap
        return haut

    suivant("scan", 40, T("Scanner CT (DICOM)", "patte arrière : fémur, tibia ; patte avant : radius, ulna"))
    suivant("seg", 40, T("Segmentation : seuillage + croissance de région", "puis modèle 3D de chaque os (STL)"))
    suivant("rep", 40, T("Repères anatomiques et lignes articulaires", "centres articulaires, condyles, plateaux, malléoles"))
    suivant("axes", 40, T("Repère de l'os (e<sub>x</sub>, e<sub>y</sub>, e<sub>z</sub>) et plans anatomiques",
                          "axes anatomiques et mécaniques des segments"))
    suivant("mes", 40, T("Prise de données", "angles articulaires, torsion, longueur"))
    y_apex = suivant("apex", 54, "<b>Un seul apex ?</b>", "chirurgien", losange=True, l=200)
    y_ref = suivant("ref", 40, T("Comparaison aux valeurs de référence", "table par race ; anormal au-delà de 2 écarts-types"))
    suivant("cora", 44, T("Localisation du CORA 3D", "angle vrai, axe k (direction de l'ACA), plan de déformation, bissectrice"))
    y_type = suivant("type", 54, "<b>Type de correction ?</b>", "chirurgien", losange=True, l=220)
    suivant("osteo", 40, T("Type d'ostéotomie (choix du chirurgien)", "ouverture, fermeture ou neutre"), "chirurgien")
    suivant("r1", 44, T("Règle 1 par défaut", "coupe et ACA au CORA : rotation autour de k, sans translation"))
    y_simu = suivant("simu", 40, T("Simulation visuelle", "os corrigé, coupe, charnière, broches, angles après correction"))
    y_modif = suivant("modif", 54, "<b>Modification demandée ?</b>", "chirurgien", losange=True, l=230)

    f = s.fleche
    ordre = ["scan", "seg", "rep", "axes", "mes", "apex", "ref", "cora", "type", "osteo", "r1", "simu", "modif"]
    etiquettes = {("apex", "ref"): "OUI", ("type", "osteo"): "angulation (± torsion)"}
    for a, b in zip(ordre, ordre[1:]):
        f(ids[a], ids[b], etiquettes.get((a, b), ""), sortie=(0.5, 1), entree=(0.5, 0))

    # alertes et branches à droite
    alerte_apex = s.boite(xb, y_apex + 7, lb, 40, T("Déformation multi-apex", "hors périmètre : alerte, pas de CORA imposé"),
                          "alerte")
    f(ids["apex"], alerte_apex, "NON", sortie=(1, 0.5), entree=(0, 0.5))
    alerte_ref = s.boite(xb, y_ref, lb, 40, T("Race ou valeur absente", "alerte « pas de référence fiable »"), "alerte")
    f(ids["ref"], alerte_ref, "", sortie=(1, 0.5), entree=(0, 0.5), pointilles=True)
    tors = s.boite(xb, y_type + 5, lb, 44, T("Torsion seule", "pas de CORA : dérotation autour de l'axe long"))
    f(ids["type"], tors, "torsion seule", sortie=(1, 0.5), entree=(0, 0.5))
    f(tors, ids["simu"], "", sortie=(0.5, 1), entree=(1, 0.3), points=[(xb + lb / 2, y_simu + 12)])

    # boucle du chirurgien : d1 et T_max, règle 2 ou règle 3
    yb = y_modif + 2
    saisie = s.boite(xb, yb, lb, 50, T("Le chirurgien entre d<sub>1</sub> et T<sub>max</sub>",
                                       "d<sub>1</sub> : distance CORA-coupe ; T<sub>max</sub> : % de la largeur de l'os"),
                     "chirurgien")
    f(ids["modif"], saisie, "OUI", sortie=(1, 0.5), entree=(0, 0.5))
    yb += 50 + gap
    test = s.losange(xb, yb, lb, 64, "<b>T = 2·d<sub>1</sub>·tan(ω/2) ≤ T<sub>max</sub> ?</b>", "logiciel", taille=12)
    f(saisie, test, "", sortie=(0.5, 1), entree=(0.5, 0))
    yb += 64 + 30
    lr = (lb - 14) / 2
    r2 = s.boite(xb, yb, lr, 74, T("Règle 2", "ACA au CORA : rotation + translation T ; axes réalignés", 10))
    r3 = s.boite(xb + lr + 14, yb, lr, 74, T("Règle 3", "ACA = charnière sur la coupe : rotation seule ; axes décalés (accepté)", 10))
    f(test, r2, "", sortie=(0, 0.5), entree=(0.5, 0), points=[(xb + lr / 2, yb - 62)])
    f(test, r3, "", sortie=(1, 0.5), entree=(0.5, 0), points=[(xb + lr * 1.5 + 14, yb - 62)])
    s.texte(xb + lr / 2 + 5, yb - 26, 120, 18, "<b>NON</b> (T &gt; T<sub>max</sub>)", taille=11)
    s.texte(xb + lr * 1.5 + 19, yb - 26, 120, 18, "<b>OUI</b>", taille=11)
    xr = xa + la + 22
    f(r2, ids["simu"], "", sortie=(0, 0.5), entree=(1, 0.7), points=[(xr, yb + 37), (xr, y_simu + 28)])
    f(r3, ids["simu"], "", sortie=(0.5, 1), entree=(1, 0.7),
      points=[(xb + lr * 1.5 + 14, yb + 84), (xr, yb + 84), (xr, y_simu + 28)])

    # partie 2
    y2 = 986
    lp = 230
    xs = [20, 20 + lp + 22, 20 + 2 * (lp + 22)]
    p1 = s.boite(xs[0], y2, lp, 46, T("Prescription validée", "prescription.json : coupe, correction, broches, vis"), "guides")
    p2 = s.boite(xs[1], y2, lp, 46, T("Guide de coupe", "2 moitiés, ponts, fentes ; 4 broches, même entraxe, entre les vis"), "guides")
    p3 = s.boite(xs[2], y2, lp, 46, T("Guide de réduction", "4 manchons parallèles ; guide de l'ulna pour le radius"), "guides")
    y3 = y2 + 46 + 18
    p4 = s.boite(xs[2], y3, lp, 46, T("Contrôles indépendants", "jeu, pose et retrait, os voisins, cartilage"), "guides")
    p5 = s.boite(xs[1], y3, lp, 46, T("Fichiers", "STL, plans 2D cotés, mode opératoire"), "guides")
    p6 = s.boite(xs[0], y3, lp, 46, T("Impression et essais sur os", "à faire (validation physique)"), "afaire",
                 pointilles=True)
    f(ids["modif"], p1, "NON", sortie=(0.5, 1), entree=(0.5, 0), points=[(ca, y2 - 30), (xs[0] + lp / 2, y2 - 30)])
    f(p1, p2, sortie=(1, 0.5), entree=(0, 0.5))
    f(p2, p3, sortie=(1, 0.5), entree=(0, 0.5))
    f(p3, p4, sortie=(0.5, 1), entree=(0.5, 0))
    f(p4, p5, sortie=(0, 0.5), entree=(1, 0.5))
    f(p5, p6, sortie=(0, 0.5), entree=(1, 0.5), pointilles=True)

    # légende
    yl = 1122
    s.boite(20, yl, 16, 12, "", "logiciel")
    s.texte(40, yl - 4, 150, 20, "calcul du logiciel")
    s.boite(190, yl, 16, 12, "", "chirurgien")
    s.texte(210, yl - 4, 190, 20, "décision du chirurgien")
    s.boite(400, yl, 16, 12, "", "alerte")
    s.texte(420, yl - 4, 150, 20, "alerte, hors périmètre")
    s.boite(575, yl, 16, 12, "", "guides")
    s.texte(595, yl - 4, 160, 20, "pièces à imprimer")
    s.ecrire("workflow")


# --------------------------------------------------------------------------------------------- mode opératoire
def mode_operatoire():
    s = Schema()
    etapes = [
        ("1 · Abord", "exposer la face d'appui de l'os sur toute la longueur du guide", "bloc"),
        ("2 · Pose et broches", "le guide ne s'emboîte que d'une façon ; forer les 2 broches proximales puis les 2 distales, marquées à la profondeur de forage", "bloc"),
        ("3 · Coupe", "par chaque fente, jusqu'à la profondeur de lame indiquée (charnière ou corticale opposée)", "bloc"),
        ("4 · Séparer", "couper les 2 ponts ; retirer les moitiés, puis le coin d'os en fermeture", "bloc"),
        ("5 · Os voisin", "couper la fibula si elle croise le plan ; pour le radius, couper l'ulna avec son propre guide", "bloc"),
        ("6 · Corriger", "fermer ou ouvrir (écart en mm donné) et tourner jusqu'à ce que les 4 broches soient parallèles", "chirurgien"),
        ("7 · Guide de réduction", "l'enfiler sur les 4 broches jusqu'au contact de l'os et le garder pressé", "guides"),
        ("8 · Fixation provisoire", "broches croisées ou pince, puis retrait du guide de réduction (ou plaque glissée sous la barre si sa zone est réservée)", "bloc"),
        ("9 · Plaque", "centrée sur le trait (vis entre les broches si leurs distances sont données), vissée, puis retrait des broches", "bloc"),
    ]
    L, H, dx, dy, cols = 236, 92, 266, 122, 3
    ids = []
    for i, (t, d, c) in enumerate(etapes):
        r, k = divmod(i, cols)
        col = k if r % 2 == 0 else cols - 1 - k
        ids.append(s.boite(10 + col * dx, 10 + r * dy, L, H, T(t, d, 11), c, taille=13))
    for i in range(len(ids) - 1):
        if i // cols == (i + 1) // cols:
            droite = (i // cols) % 2 == 0
            s.fleche(ids[i], ids[i + 1], sortie=(1 if droite else 0, 0.5), entree=(0 if droite else 1, 0.5))
        else:
            s.fleche(ids[i], ids[i + 1], sortie=(0.5, 1), entree=(0.5, 0))
    s.ecrire("mode_operatoire")


# --------------------------------------------------------------------------------------------- validation
def niveaux_validation():
    s = Schema()
    niveaux = [
        ("Niveau 1 : cas simulés (fait)",
         "On impose à un os sain une déformation connue, puis on vérifie que le logiciel la retrouve et la corrige. "
         "Erreur d'angle inférieure à 0,01° ; plus de 2 300 cas (stratégies et guides) sans erreur.", "fait"),
        ("Niveau 2 : robustesse (en partie)",
         "Os posé au hasard et en miroir, seuil ± 50 HU, faux scanner de forme connue, os du lévrier, radius et ulna "
         "du cas A de Zurich. Reste à faire : d'autres races, des os vraiment déformés, l'humérus sur scanner.", "partiel"),
        ("Niveau 3 : essais physiques et cliniques (à faire)",
         "Imprimer des coupons puis les guides, les essayer sur des os imprimés, mesurer l'erreur finale et comparer "
         "avec la planification d'un chirurgien.", "afaire"),
    ]
    for i, (t, d, c) in enumerate(niveaux):
        s.boite(10, 10 + i * 96, 700, 82, T(t, d, 12), c, taille=14)
    s.ecrire("niveaux_validation")


if __name__ == "__main__":
    workflow()
    mode_operatoire()
    niveaux_validation()
    print("schémas écrits dans", DOSSIER)
