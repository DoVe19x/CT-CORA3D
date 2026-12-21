"""
schemas_dossier.py: draw.io diagrams of the complete dossier (.drawio files that can be edited in draw.io).

Usage: python3 schemas_dossier.py            (writes the .drawio files in this folder)
The script ../build.sh then exports them to PDF (vector) with draw.io.
To retouch a diagram: open the .drawio file in draw.io. Warning: running this script again overwrites the changes
(copy the file under another name before editing it, or change this script).

The diagrams choix_du_coin, utilisation and chaine_du_projet are not made by this script: edit their .drawio file.
"""
from pathlib import Path
from xml.sax.saxutils import escape

ICI = Path(__file__).resolve().parent

# colours (background, border): one per main part of the project
COULEURS = {
    "scanner": ("#eef2f6", "#5b6b7a"),
    "segmentation": ("#e6f0fa", "#1f5f8b"),
    "planification": ("#fdf0e2", "#b8611a"),
    "guides": ("#e8f5e4", "#3a7d2c"),
    "bloc": ("#f1eaf7", "#6f4a99"),
    "neutre": ("#ffffff", "#666666"),
    "fond": ("#f7f7f7", "#bbbbbb"),
    "fait": ("#e8f5e4", "#3a7d2c"),
    "partiel": ("#fff6db", "#b38600"),
    "afaire": ("#fbe9e9", "#b03a3a"),
    "fichier": ("#fffdf5", "#8a7a55"),
}
FORMES = {
    "boite": "rounded=1;arcSize=10;",
    "carre": "rounded=0;",
    "fichier": "shape=cylinder3;boundedLbl=1;backgroundOutline=1;size=8;",
    "note": "shape=note;size=14;",
    "document": "shape=document;boundedLbl=1;size=0.15;",
}


POLICE = "Avenir Next"          # font of the titles of the document (macOS); draw.io takes a similar font elsewhere

def _q(t):
    return escape(t, {'"': "&quot;"})


class Schema:
    def __init__(self):
        self.cellules, self.n = [], 1

    def boite(self, x, y, l, h, texte, couleur="neutre", forme="boite", taille=14, align="center", valign="middle",
              pointilles=False, epaisseur=1.5):
        fond, bord = COULEURS[couleur]
        self.n += 1
        style = (FORMES[forme] + f"whiteSpace=wrap;html=1;fillColor={fond};strokeColor={bord};strokeWidth={epaisseur};"
                 f"fontFamily={POLICE};fontSize={taille};align={align};verticalAlign={valign};spacing=8;"
                 + ("dashed=1;" if pointilles else ""))
        self.cellules.append(f'<mxCell id="c{self.n}" value="{_q(texte)}" style="{style}" vertex="1" parent="1">'
                             f'<mxGeometry x="{x}" y="{y}" width="{l}" height="{h}" as="geometry"/></mxCell>')
        return f"c{self.n}"

    def texte(self, x, y, l, h, texte, taille=13, align="center", couleur="#333333"):
        self.n += 1
        style = (f"text;html=1;whiteSpace=wrap;fontFamily={POLICE};fontSize={taille};align={align};"
                 f"verticalAlign=middle;fontColor={couleur};")
        self.cellules.append(f'<mxCell id="c{self.n}" value="{_q(texte)}" style="{style}" vertex="1" parent="1">'
                             f'<mxGeometry x="{x}" y="{y}" width="{l}" height="{h}" as="geometry"/></mxCell>')
        return f"c{self.n}"

    def fleche(self, a, b, texte="", sortie=None, entree=None, points=(), pointilles=False, double=False):
        self.n += 1
        style = ("edgeStyle=orthogonalEdgeStyle;rounded=1;html=1;endArrow=block;endFill=1;strokeColor=#444444;"
                 f"strokeWidth=1.8;fontFamily={POLICE};fontSize=12;labelBackgroundColor=#ffffff;"
                 + ("dashed=1;" if pointilles else "") + ("startArrow=block;startFill=1;" if double else ""))
        if sortie:
            style += f"exitX={sortie[0]};exitY={sortie[1]};exitDx=0;exitDy=0;"
        if entree:
            style += f"entryX={entree[0]};entryY={entree[1]};entryDx=0;entryDy=0;"
        pts = "".join(f'<mxPoint x="{x}" y="{y}"/>' for x, y in points)
        tableau = '<Array as="points">' + pts + "</Array>" if pts else ""
        geo = '<mxGeometry relative="1" as="geometry">' + tableau + "</mxGeometry>"
        self.cellules.append(f'<mxCell id="c{self.n}" value="{_q(texte)}" style="{style}" edge="1" parent="1" '
                             f'source="{a}" target="{b}">{geo}</mxCell>')

    def ecrire(self, nom):
        xml = ('<mxfile host="CT-CORA3D"><diagram id="d" name="' + escape(nom) + '"><mxGraphModel grid="0" page="0">'
               '<root><mxCell id="0"/><mxCell id="1" parent="0"/>' + "".join(self.cellules) +
               '</root></mxGraphModel></diagram></mxfile>')
        (ICI / f"{nom}.drawio").write_text(xml, encoding="utf-8")


def T(titre, detail="", taille_detail=12):
    """Text of a box: title in bold, smaller detail below."""
    return f"<b>{titre}</b>" + (f"<br><font style='font-size:{taille_detail}px'>{detail}</font>" if detail else "")


def F(texte):
    """File name in a fixed-width font."""
    return f"<font face='Menlo' style='font-size:11px'>{texte}</font>"


# --------------------------------------------------------------------------------------------- the diagrams
def serpent(s, etapes, L=250, H=104, dx=290, dy=146, x0=20, y0=20, cols=3, taille=16):
    """Boxes in a snake (row 1 from left to right, row 2 from right to left…), linked by arrows."""
    ids = []
    for i, (t, d, c) in enumerate(etapes):
        r, k = divmod(i, cols)
        col = k if r % 2 == 0 else cols - 1 - k
        ids.append(s.boite(x0 + col * dx, y0 + r * dy, L, H, T(t, d, 13), c, taille=taille))
    for i in range(len(ids) - 1):
        r1, r2 = i // cols, (i + 1) // cols
        if r1 == r2:
            gauche_droite = r1 % 2 == 0
            s.fleche(ids[i], ids[i + 1], sortie=(1, 0.5) if gauche_droite else (0, 0.5),
                     entree=(0, 0.5) if gauche_droite else (1, 0.5))
        else:
            s.fleche(ids[i], ids[i + 1], sortie=(0.5, 1), entree=(0.5, 0))
    return ids


def chaine_complete():
    """The whole chain: steps, program that does them, files produced."""
    s = Schema()
    s.boite(8, 8, 874, 292, "", "fond", forme="carre", epaisseur=1)
    s.texte(16, 10, 860, 24, "<b>Tab 1 · CT segmentation</b>: Python (code_source/etape1 to etape6)", 14, "left",
            "#1f5f8b")
    s.boite(8, 300, 874, 296, "", "fond", forme="carre", epaisseur=1)
    s.texte(150, 302, 726, 24, "<b>Tab 2 · CORA planning</b>: JavaScript, then step 7 in Python", 14, "left",
            "#b8611a")
    etapes = [
        ("DICOM series", "the slices of the CT scan<br>" + F("dicom/&lt;series&gt;/"), "scanner"),
        ("1 · Reading", "volume in HU and<br>voxel → mm matrix", "segmentation"),
        ("2 · Segmentation", "one label per bone", "segmentation"),
        ("3 · Identification", "one name per bone<br>(femur, tibia…)", "segmentation"),
        ("4 · Meshing", F("femur.stl, tibia.stl…") + "<br>" + F("segmentation.seg.nrrd"), "segmentation"),
        ("5 · Check", F("rapport.md / .json") + "<br>PNG previews", "segmentation"),
        ("6 · Landmarks", F("cora_&lt;bone&gt;.json") + "<br>frame, side, angles", "segmentation"),
        ("CORA planning", "14 steps on the screen:<br>CORA, wedge, pins", "planification"),
        ("Prescription", F("prescription.json") + "<br>planes, hinge, T", "planification"),
        ("7 · Guides", F("guide_coupe.stl") + "<br>" + F("guide.json") + ", 2D drawings", "guides"),
        ("Human check", "the surgeon checks<br>and decides", "bloc"),
        ("Printing, surgery", "outside the software", "bloc"),
    ]
    serpent(s, etapes, y0=44)
    s.ecrire("chaine_complete")


def architecture_application():
    s = Schema()
    W = 820
    s.boite(10, 10, W, 196, "", "fond", forme="carre", epaisseur=1)
    s.texte(20, 14, W - 20, 26, "<b>Native window</b>: " + F("application/fenetre.py") + " (pywebview)", 15, "left")
    o1 = s.boite(30, 50, 370, 136, T("Tab 1 · CT segmentation", F("interface/ct/") + "<br>list of series, slices,<br>"
                                     "3D bones, rename, separate", 13), "segmentation", taille=16)
    o2 = s.boite(440, 50, 370, 136, T("Tab 2 · CORA planning", F("interface/cora/index.html") + "<br>"
                                      "core " + F("cora_simple.js") + ", 3D Three.js<br>14 steps", 13), "planification",
                 taille=16)
    srv = s.boite(10, 262, W, 112, T("Local server: " + F("application/serveur.py"),
                                     "address 127.0.0.1 only · one calculation at a time<br>" + F("/api/action") +
                                     " starts a calculation · " + F("/api/etat") + " gives the progress", 13), "neutre",
                  taille=16)
    s.boite(10, 432, W, 160, "", "fond", forme="carre", epaisseur=1)
    s.texte(20, 436, W - 20, 26, "<b>The program</b>: " + F("code_source/") + " (Python)", 15, "left")
    noms = ["etape1<br>reading", "etape2<br>segmen-<br>tation", "etape3<br>identifi-<br>cation", "etape4<br>meshing",
            "etape5<br>check", "etape6<br>landmarks", "etape7<br>guides"]
    cs = [s.boite(22 + i * 114, 474, 104, 100, n, "guides" if i == 6 else "segmentation", taille=13)
          for i, n in enumerate(noms)]
    s.fleche(o1, srv, "requests", sortie=(0.5, 1), entree=(0.25, 0), double=True)
    s.fleche(o2, srv, "requests", sortie=(0.5, 1), entree=(0.75, 0), double=True)
    s.fleche(srv, cs[3], "function calls", sortie=(0.5, 1), entree=(0.5, 0))
    fic = s.boite(10, 640, 380, 104, T("Files", "DICOM series (read)<br>" + F("resultats/") + " (written)", 13),
                  "fichier", forme="fichier", taille=16)
    s.fleche(cs[0], fic, sortie=(0.5, 1), entree=(0.3, 0))
    s.boite(430, 640, 400, 104, T("Starting", "development: the Python of the computer<br>standalone: PyInstaller "
                                  "copies Python, the<br>libraries and the code (≈ 500 MB)", 13), "bloc", forme="note",
            taille=16)
    s.ecrire("architecture_application")


def parcours_requete():
    """From a click on the screen to the code and back (example: “Segment the series”)."""
    s = Schema()
    lignes = [
        ("1 · Click on “Segment the series”", F("app.js") + " sends /api/action, action “segmenter”", "segmentation"),
        ("2 · The server receives the request", F("serveur.py") + " puts the task in a queue and answers at once", "neutre"),
        ("3 · The main thread runs", F("segmenter()") + " → " + F("lancer_tout.traiter()") + " → steps 1 to 6",
         "guides"),
        ("4 · The interface follows the progress", "it queries " + F("/api/etat") + " several times per second",
         "segmentation"),
        ("5 · The result is displayed", "coloured slices, 3D bones, card “Bone to plan”", "segmentation"),
    ]
    ids = [s.boite(20, 20 + i * 92, 600, 68, T(t, d, 13), c, taille=16) for i, (t, d, c) in enumerate(lignes)]
    for a, b in zip(ids, ids[1:]):
        s.fleche(a, b)
    s.ecrire("parcours_requete")


def construction_guide():
    s = Schema()
    etapes = [
        ("Inputs", F("prescription.json") + "<br>planned bone, neighbouring<br>bones, cartilage", "planification"),
        ("0.3 mm grid", "signed distance d to the bone<br>(negative in the bone)", "guides"),
        ("Primitives", "shell j ≤ d ≤ j + e, towers,<br>sleeves (smooth union)", "guides"),
        ("Hard constraints", "clearance to bone and neighbours,<br>no undercut, nothing between the<br>bones or on the cartilage",
         "guides"),
        ("Surface and solid", "too thin material removed,<br>isosurface F = 0<br>→ exact solid", "guides"),
        ("Exact Booleans", "slots, holes, chamfers,<br>separation of the halves,<br>bridges (manifold3d)", "guides"),
        ("Reduction guide", "bar and 4 parallel sleeves<br>on the corrected bone<br>(saw cut compensated)", "guides"),
        ("Independent checks", "measured clearance, removal,<br>bearing, watertight, neighbours…", "afaire"),
        ("Files", F("guide_coupe.stl") + ", " + F("guide_reduction.stl") + "<br>" + F("guide.json") + ", 2D drawings", "planification"),
    ]
    serpent(s, etapes, H=112, dy=150)
    s.ecrire("construction_guide")


def deroule_operation():
    s = Schema()
    etapes = [
        ("1 · Approach and fitting", "the cutting guide fits<br>in one position only", "bloc"),
        ("2 · Drilling of the pins", "2 proximal, then 2 distal,<br>through the sleeves", "bloc"),
        ("3 · Cut", "through each slot, down to<br>the blade depth given", "bloc"),
        ("4 · Separate", "cut the 2 bridges; remove<br>the halves, then the bone wedge", "bloc"),
        ("5 · Correct", "close (or open) and rotate<br>until the pins are parallel", "planification"),
        ("6 · Reduction guide", "slide it onto the pins<br>until it touches the bone", "guides"),
        ("7 · Fix", "plate; then remove the<br>reduction guide and the pins", "bloc"),
    ]
    serpent(s, etapes, H=108, dy=150)
    s.ecrire("deroule_operation")


def niveaux_validation():
    s = Schema()
    L, H = 840, 112
    niveaux = [
        ("Level 1: simulated cases (done)",
         "A healthy bone is deformed by a known angle, then we check that the program finds it and can correct it. "
         "Angle error below 0.01°; 606 strategies and almost 1,800 guides without error.", "fait"),
        ("Level 2: robustness (partly done)",
         "Bone placed at random, threshold ± 50 HU, fake CT scan of known shape, bones of the greyhound, Windows launcher tried. "
         "Still to do: other scanners, other breeds, diseased bones.", "partiel"),
        ("Level 3: real cases and printed trials (to do)",
         "A first clinical case arrived, but only its topogram: the complete CT scan has been requested. "
         "The guides have to be printed, tried on a printed bone and compared with the surgeon.", "afaire"),
    ]
    for i, (t, d, c) in enumerate(niveaux):
        s.boite(20, 20 + i * (H + 20), L, H, T(t, d, 14), c, align="left", taille=16)
    s.ecrire("niveaux_validation")


if __name__ == "__main__":
    for f in (chaine_complete, architecture_application, parcours_requete, construction_guide, deroule_operation,
              niveaux_validation):
        f()
    print("diagrams written in", ICI)
