"""Workflow de la partie 2 (génération des guides), dans le style du workflow V3 d'Imane.

Écrit schemas/workflow_partie2.drawio (modifiable dans draw.io). Les blocs peuvent être copiés sous le titre
« PARTIE 2 » du fichier Workflow_vetoV3.drawio : mêmes styles (cadres noirs, jaune = chirurgien, rouge = alerte,
bulles bleues = remarques).
Lancer : python3 script/workflow_partie2.py
"""
from pathlib import Path
from xml.sax.saxutils import quoteattr

ICI = Path(__file__).resolve().parent.parent

# styles repris du workflow V3
BASE = ("whiteSpace=wrap;html=1;align=center;verticalAlign=middle;fontSize=16;strokeWidth=1.5;"
        "labelBackgroundColor=none;labelBorderColor=none;textShadow=0;")
S_TITRE = ("rounded=0;whiteSpace=wrap;html=1;align=center;verticalAlign=middle;fontSize=20;strokeWidth=0;"
           "fontStyle=1;fillColor=#cce5ff;strokeColor=#10739e;")
S_BOITE = "rounded=0;" + BASE
S_AFAIRE = "rounded=0;dashed=1;" + BASE
S_LOSANGE = "rhombus;rounded=0;" + BASE
S_LOSANGE_CHIR = "rhombus;rounded=0;fillColor=#ffff88;strokeColor=#36393d;" + BASE
S_CHIR = "rounded=1;fillColor=#ffff88;strokeColor=#36393d;" + BASE
S_ALERTE = "rounded=0;fillColor=#FF0000;fontColor=#FFFFFF;" + BASE
S_NOTE = "rounded=1;whiteSpace=wrap;html=1;fillColor=#dae8fc;strokeColor=#6c8ebf;fontSize=14;align=center;"
S_TEXTE = "text;html=1;whiteSpace=wrap;strokeColor=none;fillColor=none;align=left;verticalAlign=middle;fontSize=13;"
S_FLECHE = "edgeStyle=orthogonalEdgeStyle;rounded=0;orthogonalLoop=1;jettySize=auto;html=1;fontSize=14;"
S_LIEN = "edgeStyle=orthogonalEdgeStyle;rounded=0;orthogonalLoop=1;jettySize=auto;html=1;shape=link;"
S_POINTS = ("edgeStyle=orthogonalEdgeStyle;rounded=0;orthogonalLoop=1;jettySize=auto;html=1;dashed=1;"
            "dashPattern=1 3;endArrow=none;strokeColor=#6c8ebf;")

cellules = []


def boite(id_, x, y, l, h, texte, style=S_BOITE):
    cellules.append(f'<mxCell id="{id_}" value={quoteattr(texte)} style="{style}" vertex="1" parent="1">'
                    f'<mxGeometry x="{x}" y="{y}" width="{l}" height="{h}" as="geometry"/></mxCell>')


def fleche(id_, src, dst, etiquette="", style=S_FLECHE, sortie=None, entree=None, points=()):
    st = style
    if sortie:
        st += f"exitX={sortie[0]};exitY={sortie[1]};exitDx=0;exitDy=0;"
    if entree:
        st += f"entryX={entree[0]};entryY={entree[1]};entryDx=0;entryDy=0;"
    pts = "".join(f'<mxPoint x="{px}" y="{py}"/>' for px, py in points)
    geo = f'<mxGeometry relative="1" as="geometry">{"<Array as=\"points\">" + pts + "</Array>" if pts else ""}</mxGeometry>'
    cellules.append(f'<mxCell id="{id_}" value={quoteattr(etiquette)} style="{st}" edge="1" parent="1" '
                    f'source="{src}" target="{dst}">{geo}</mxCell>')


# colonnes : remarques à gauche, étapes au centre, branches à droite
XN, LN = 0, 280            # remarques
XM, LM = 330, 460          # étapes (centre 560)
XL, LL = 390, 340          # losanges
XD, LD = 850, 340          # branches

boite("titre", 250, 0, 620, 60, "PARTIE 2 : Génération des guides (coupe + réduction)", S_TITRE)

boite("entrees", XM, 100, LM, 110,
      "<b>Paramètres d'entrée</b> (sortie de la partie 1, prescription.json)<br>os et côté, CORA, angle θ (= ω) et axe k,"
      "<br>type d'ostéotomie et charnière H (2 mm),<br>règle 1, 2 ou 3 (d<sub>1</sub>, T), dérotation éventuelle")
boite("reglages", XD, 110, LD, 90,
      "<b>Réglages de fabrication</b><br>22 paramètres dans des bornes (jeu, épaisseur, lame, broches...)", S_CHIR)
boite("n_lien", XN, 115, LN, 80,
      "Lien entre les deux parties : la prescription est figée, la partie 2 ne change plus la planification.", S_NOTE)

boite("abord", XL, 250, LL, 110, "La lame passe-t-elle<br>entre deux os ?<br>(fibula, ulna)", S_LOSANGE)
boite("refus", XD, 265, LD, 80,
      "Coin refusé (impossible à poser) :<br>alerte, autre type de coin conseillé<br>→ retour à la partie 1", S_ALERTE)

boite("fentes", XM, 400, LM, 80,
      "<b>Fentes et profondeur de lame</b><br>une fente par trait (1 en ouverture, 2 en fermeture)<br>"
      "profondeur = du haut de la tour à la charnière")
boite("n_fentes", XN, 400, LN, 80,
      "Le chirurgien repère cette profondeur sur sa lame : la coupe s'arrête à la charnière.", S_NOTE)

boite("broches", XM, 510, LM, 100,
      "<b>Broches : deux par fragment</b><br>P1, P2 proximales ; D1, D2 forées avec l'inverse de la correction<br>"
      "<b>même entraxe</b> sur les 2 paires, <b>entre les vis</b> de la plaque<br>"
      "profondeur de forage : 3 mm au-delà de la corticale")
boite("vis", XD, 495, LD, 130,
      "<b>Vis de la plaque et entraxe</b> (option)<br>nombre de vis par côté, distance entre vis,<br>espace central, "
      "Ø des vis, marge d'os<br>entraxe : <b>automatique</b> (optimisé) ou <b>imposé</b>", S_CHIR)
boite("n_broches", XN, 520, LN, 80,
      "Après la correction, les 4 broches deviennent parallèles, et seulement si la correction est la bonne. "
      "Deux broches par fragment bloquent sa rotation.", S_NOTE)
boite("n_vis", XN, 1145, LN, 120,
      "Vis de la plaque : chaque broche garde au moins la marge d'os avec chaque vis, le long de l'os corrigé. "
      "Valable même si la plaque se pose exactement sur le guide de réduction.", S_NOTE)

boite("place", XL, 640, LL, 110, "Place pour les broches ?<br>(cartilage, coupes,<br>vis de la plaque)", S_LOSANGE)
boite("limite", XD, 650, LD, 90,
      "Cas limite signalé (broche trop près du cartilage, d'une coupe ou d'une vis) → changer l'entraxe, la plaque "
      "ou le niveau de coupe", S_ALERTE)

boite("coupe", XM, 785, LM, 115,
      "<b>Guide de coupe</b><br>coque moulée sur l'os (jeu 0,3 mm, épaisseur 3 mm)<br>tours, fentes, manchons,"
      " 2 moitiés + 2 ponts sécables<br>ni entre deux os, ni sur le cartilage")
boite("n_coupe", XN, 800, LN, 80,
      "Construit par champs de distance (grille de 0,3 mm), puis découpes booléennes exactes.", S_NOTE)

boite("reduction", XM, 930, LM, 80,
      "<b>Guide de réduction</b> (sur l'os corrigé)<br>barre + 4 manchons parallèles qui s'enfilent sur les 4 broches")
boite("plaque", XD, 930, LD, 80,
      "<b>Zone de plaque</b> (option)<br>longueur donnée → la plaque se glisse sous la barre", S_CHIR)
boite("n_reduction", XN, 930, LN, 80,
      "Il maintient la correction ; seul le glissement le long des broches reste libre (tenu par le chirurgien).", S_NOTE)

boite("pieces", XM, 1050, LM, 70,
      "<b>Pièce selon le cas</b><br>guide de l'ulna (correction du radius)")

boite("controles", XM, 1160, LM, 90,
      "<b>Contrôles indépendants</b><br>jeu, appui, retrait le long des broches, os voisins, cartilage,<br>"
      "profondeurs, guide de réduction, broches loin des vis, STL étanches")

boite("ok", XL, 1290, LL, 110, "Tous les contrôles<br>passent ?", S_LOSANGE)
boite("pasimprimer", XD, 1305, LD, 80, "<b>NE PAS IMPRIMER</b><br>alerte avec la cause", S_ALERTE)

boite("fichiers", XM, 1440, LM, 90,
      "<b>Fichiers</b><br>guide_coupe.stl, guide_reduction.stl, os corrigé,<br>"
      "guide.json, plan 2D coté (A3), mode opératoire")

boite("valide", XL, 1570, LL, 110, "Validation du<br>chirurgien ?", S_LOSANGE_CHIR)
boite("modifier", XD, 1585, LD, 80,
      "<b>Le chirurgien modifie</b><br>un réglage, ou revient à la partie 1 (type ou niveau de coupe)", S_CHIR)

boite("impression", XM, 1720, LM, 80,
      "<b>Impression 3D</b> (à faire)<br>coupons pour régler les jeux, puis PA12 ou résine stérilisable", S_AFAIRE)
boite("essais", XD, 1720, LD, 80, "<b>Essais</b> (à faire)<br>sur os imprimé, puis au bloc après validation",
      S_AFAIRE)

boite("legende", XN, 1830, 1190, 40,
      "Blanc : calcul du logiciel.   Jaune : choix du chirurgien.   Rouge : alerte ou refus.   "
      "Bleu : remarque.   Pointillés : à faire.", S_TEXTE)

# colonne principale
B, H = (0.5, 1), (0.5, 0)
fleche("f1", "entrees", "abord", sortie=B, entree=H)
fleche("f2", "abord", "fentes", "NON", sortie=B, entree=H)
fleche("f3", "fentes", "broches", sortie=B, entree=H)
fleche("f4", "broches", "place", sortie=B, entree=H)
fleche("f5", "place", "coupe", "OUI", sortie=B, entree=H)
fleche("f6", "coupe", "reduction", sortie=B, entree=H)
fleche("f7", "reduction", "pieces", sortie=B, entree=H)
fleche("f8", "pieces", "controles", sortie=B, entree=H)
fleche("f9", "controles", "ok", sortie=B, entree=H)
fleche("f10", "ok", "fichiers", "OUI", sortie=B, entree=H)
fleche("f11", "fichiers", "valide", sortie=B, entree=H)
fleche("f12", "valide", "impression", "OUI", sortie=B, entree=H)
fleche("f13", "impression", "essais", sortie=(1, 0.5), entree=(0, 0.5))

# branches
D, G = (1, 0.5), (0, 0.5)
fleche("b1", "abord", "refus", "OUI", sortie=D, entree=G)
fleche("b2", "place", "limite", "NON", sortie=D, entree=G)
fleche("b3", "ok", "pasimprimer", "NON", sortie=D, entree=G)
fleche("b4", "pasimprimer", "modifier", sortie=B, entree=H)
fleche("b5", "valide", "modifier", "NON", sortie=D, entree=G)
fleche("b6", "modifier", "reglages", sortie=D, entree=D, points=[(1250, 1625), (1250, 155)])
fleche("l1", "entrees", "reglages", style=S_LIEN, sortie=D, entree=G)
fleche("l2", "reduction", "plaque", style=S_LIEN, sortie=D, entree=G)
fleche("l3", "broches", "vis", style=S_LIEN, sortie=D, entree=G)

# remarques (pointillés bleus)
for note, cible in [("n_lien", "entrees"), ("n_fentes", "fentes"), ("n_broches", "broches"),
                    ("n_coupe", "coupe"), ("n_reduction", "reduction"), ("n_vis", "controles")]:
    fleche("p_" + note, note, cible, style=S_POINTS, sortie=D, entree=G)

xml = ('<mxfile host="drawio"><diagram id="partie2" name="Partie 2"><mxGraphModel dx="1400" dy="900" grid="1" '
       'gridSize="10" guides="1" tooltips="1" connect="1" arrows="1" fold="1" page="0" pageScale="1" math="0" '
       'shadow="0"><root><mxCell id="0"/><mxCell id="1" parent="0"/>' + "".join(cellules)
       + "</root></mxGraphModel></diagram></mxfile>\n")
sortie = ICI / "schemas" / "workflow_partie2.drawio"
sortie.write_text(xml, encoding="utf-8")
print("écrit :", sortie)
