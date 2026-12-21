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

boite("titre", 250, 0, 620, 60, "PART 2: Guide generation (cutting + reduction)", S_TITRE)

boite("entrees", XM, 100, LM, 110,
      "<b>Input parameters</b> (output of part 1, prescription.json)<br>bone and side, CORA, angle θ (= ω) and axis k,"
      "<br>osteotomy type and hinge H (2 mm),<br>rule 1, 2 or 3 (d<sub>1</sub>, T), derotation if any")
boite("reglages", XD, 110, LD, 90,
      "<b>Manufacturing settings</b><br>22 parameters within bounds (clearance, thickness, blade, pins...)", S_CHIR)
boite("n_lien", XN, 115, LN, 80,
      "Link between the two parts: the prescription is frozen, part 2 no longer changes the planning.", S_NOTE)

boite("abord", XL, 250, LL, 110, "Does the blade pass<br>between two bones?<br>(tibia and fibula)", S_LOSANGE)
boite("refus", XD, 265, LD, 80,
      "Wedge refused (cannot be seated):<br>alert, other wedge type advised<br>→ back to part 1", S_ALERTE)

boite("fentes", XM, 400, LM, 80,
      "<b>Slots and blade depth</b><br>one slot per cut (1 for opening, 2 for closing)<br>"
      "depth = from the top of the tower to the hinge")
boite("n_fentes", XN, 400, LN, 80,
      "The surgeon marks this depth on the blade: the cut stops at the hinge.", S_NOTE)

boite("broches", XM, 510, LM, 100,
      "<b>Pins: two per fragment</b><br>P1, P2 proximal; D1, D2 drilled with the inverse of the correction<br>"
      "<b>same spacing</b> for both pairs, <b>between the screws</b> of the plate<br>"
      "drilling depth: 3 mm beyond the cortex")
boite("vis", XD, 495, LD, 130,
      "<b>Plate screws and pin spacing</b> (option)<br>screws per side, distance between screws,<br>central gap, "
      "screw Ø, bone margin<br>spacing: <b>automatic</b> (optimised) or <b>imposed</b>", S_CHIR)
boite("n_broches", XN, 520, LN, 80,
      "After correction, the 4 pins become parallel, and only if the correction is right. "
      "Two pins per fragment block its rotation.", S_NOTE)
boite("n_vis", XN, 1025, LN, 120,
      "Plate screws: each pin keeps at least the bone margin from every screw, along the corrected bone. "
      "Valid even if the plate sits exactly on the reduction guide.", S_NOTE)

boite("place", XL, 640, LL, 110, "Room for the pins?<br>(cartilage, cuts,<br>plate screws)", S_LOSANGE)
boite("limite", XD, 650, LD, 90,
      "Borderline case flagged (pin too close to cartilage, a cut or a screw) → change the spacing, the plate "
      "or the cut level", S_ALERTE)

boite("coupe", XM, 785, LM, 115,
      "<b>Cutting guide</b><br>shell moulded on the bone (clearance 0.3 mm, thickness 3 mm)<br>towers, slots, sleeves,"
      " 2 halves + 2 breakable bridges<br>neither between two bones, nor on cartilage")
boite("n_coupe", XN, 800, LN, 80,
      "Built with distance fields (0.3 mm grid), then exact Boolean cuts.", S_NOTE)

boite("reduction", XM, 930, LM, 80,
      "<b>Reduction guide</b> (on the corrected bone)<br>bar + 4 parallel sleeves that slide onto the 4 pins")
boite("plaque", XD, 930, LD, 80,
      "<b>Plate zone</b> (option)<br>length given → the plate slides under the bar", S_CHIR)
boite("n_reduction", XN, 930, LN, 80,
      "It holds the correction; only sliding along the pins stays free (held by the surgeon until the plate is screwed).", S_NOTE)

boite("controles", XM, 1040, LM, 90,
      "<b>Independent checks</b><br>clearance, bearing, removal along the pins, neighbouring bones, cartilage,<br>"
      "depths, reduction guide, pins clear of the screws, watertight STL")

boite("ok", XL, 1170, LL, 110, "Do all checks<br>pass?", S_LOSANGE)
boite("pasimprimer", XD, 1185, LD, 80, "<b>DO NOT PRINT</b><br>alert with the cause", S_ALERTE)

boite("fichiers", XM, 1320, LM, 90,
      "<b>Files</b><br>guide_coupe.stl, guide_reduction.stl, corrected bone,<br>"
      "guide.json, dimensioned 2D drawing (A3), surgical procedure")

boite("valide", XL, 1450, LL, 110, "Surgeon<br>validation?", S_LOSANGE_CHIR)
boite("modifier", XD, 1465, LD, 80,
      "<b>The surgeon changes</b><br>a setting, or goes back to part 1 (type or level of the cut)", S_CHIR)

boite("impression", XM, 1600, LM, 80,
      "<b>3D printing</b> (to do)<br>coupons to tune the clearances, then PA12 or sterilisable resin", S_AFAIRE)
boite("essais", XD, 1600, LD, 80, "<b>Tests</b> (to do)<br>on printed bone, then in surgery after validation",
      S_AFAIRE)

boite("legende", XN, 1710, 1190, 40,
      "White: software computation.   Yellow: surgeon's choice.   Red: alert or refusal.   "
      "Blue: remark.   Dashed: to do.", S_TEXTE)

# colonne principale
B, H = (0.5, 1), (0.5, 0)
fleche("f1", "entrees", "abord", sortie=B, entree=H)
fleche("f2", "abord", "fentes", "NO", sortie=B, entree=H)
fleche("f3", "fentes", "broches", sortie=B, entree=H)
fleche("f4", "broches", "place", sortie=B, entree=H)
fleche("f5", "place", "coupe", "YES", sortie=B, entree=H)
fleche("f6", "coupe", "reduction", sortie=B, entree=H)
fleche("f7", "reduction", "controles", sortie=B, entree=H)
fleche("f9", "controles", "ok", sortie=B, entree=H)
fleche("f10", "ok", "fichiers", "YES", sortie=B, entree=H)
fleche("f11", "fichiers", "valide", sortie=B, entree=H)
fleche("f12", "valide", "impression", "YES", sortie=B, entree=H)
fleche("f13", "impression", "essais", sortie=(1, 0.5), entree=(0, 0.5))

# branches
D, G = (1, 0.5), (0, 0.5)
fleche("b1", "abord", "refus", "YES", sortie=D, entree=G)
fleche("b2", "place", "limite", "NO", sortie=D, entree=G)
fleche("b3", "ok", "pasimprimer", "NO", sortie=D, entree=G)
fleche("b4", "pasimprimer", "modifier", sortie=B, entree=H)
fleche("b5", "valide", "modifier", "NO", sortie=D, entree=G)
fleche("b6", "modifier", "reglages", sortie=D, entree=D, points=[(1250, 1505), (1250, 155)])
fleche("l1", "entrees", "reglages", style=S_LIEN, sortie=D, entree=G)
fleche("l2", "reduction", "plaque", style=S_LIEN, sortie=D, entree=G)
fleche("l3", "broches", "vis", style=S_LIEN, sortie=D, entree=G)

# remarques (pointillés bleus)
for note, cible in [("n_lien", "entrees"), ("n_fentes", "fentes"), ("n_broches", "broches"),
                    ("n_coupe", "coupe"), ("n_reduction", "reduction"), ("n_vis", "controles")]:
    fleche("p_" + note, note, cible, style=S_POINTS, sortie=D, entree=G)

xml = ('<mxfile host="drawio"><diagram id="partie2" name="Part 2"><mxGraphModel dx="1400" dy="900" grid="1" '
       'gridSize="10" guides="1" tooltips="1" connect="1" arrows="1" fold="1" page="0" pageScale="1" math="0" '
       'shadow="0"><root><mxCell id="0"/><mxCell id="1" parent="0"/>' + "".join(cellules)
       + "</root></mxGraphModel></diagram></mxfile>\n")
sortie = ICI / "schemas" / "workflow_partie2.drawio"
sortie.write_text(xml, encoding="utf-8")
print("écrit :", sortie)
