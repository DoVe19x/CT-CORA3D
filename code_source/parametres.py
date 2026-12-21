"""
parametres.py: ALL the settings of the program, in one place.

Role    : gather the values that a user may have to change (folders, thresholds, sizes, smoothing).
Inputs  : none (configuration file read by the other scripts).
Outputs : none.

Rule: no other “magic” value should appear in the scripts. Each value states its origin:
document Best_Position (BP), literature, or measurement made on the CTs of the folder (greyhound, 3 series, 2013).
HU are Hounsfield units: air -1000, water 0, soft tissues 0 to 80, cancellous bone 250 to 700, cortex 1200 to 1500.
"""
import json
import sys
from pathlib import Path


# --------------------------------------------------------------------------- version
# Version of the program, written in each file produced (rapport.json, guide.json, header of the STL files) and tagged
# in Git (git tag v<VERSION>). To be increased at each delivery.
VERSION = "1.0"
PROGRAMME = f"CT-CORA3D {VERSION}"

# --------------------------------------------------------------------------- folders
def _racine():
    """Folder CT-CORA3D/. Standalone application (PyInstaller, “CT-CORA3D.app”): the code is in the package of the
    application, read-only; the work is done in the folder of the project it was built from if it still
    exists (same results as the development version), otherwise in ~/Documents/CT-CORA3D (created if needed)."""
    if not getattr(sys, "frozen", False):
        return Path(__file__).resolve().parent.parent
    try:
        projet = Path(json.loads((Path(sys._MEIPASS) / "construction.json").read_text(encoding="utf-8"))["projet"])
        if projet.is_dir():
            return projet
    except (OSError, ValueError, KeyError, TypeError):
        pass
    d = Path.home() / "Documents" / "CT-CORA3D"
    d.mkdir(parents=True, exist_ok=True)
    return d


RACINE = _racine()                                        # folder CT-CORA3D/
# folder searched by default: CT-CORA3D/dicom/; failing that, the folder CT-CORA3D itself. Another folder can be chosen
# in the application. dicom/ is never sent to GitHub (.gitignore): it is too heavy (≈ 17 GB).
DOSSIER_DICOM = RACINE / "dicom" if (RACINE / "dicom").is_dir() else RACINE
RESULTATS = RACINE / "resultats"                          # one subfolder per series: resultats/<series>/ (never on GitHub)
# Examples supplied with the project (on GitHub): greyhound series already segmented and demonstration guides. They
# are never modified: at start-up, the application copies into resultats/ those that are not there yet, and works
# on the copy.
EXEMPLES = RACINE / "exemples"
IGNORES = {"resultats", "exemples", "code_source", "application", "documents", "__pycache__"}   # never searched

# --------------------------------------------------------------------------- step 1: DICOM reading
EPAISSEUR_MAX_MM = 1.0           # BP §3.1: slices ≤ 1 mm (beyond: warning, the computation goes on)
TOLERANCE_ESPACEMENT = 0.05      # relative difference tolerated between two slice intervals (otherwise: missing slices?)
TOLERANCE_ORIENTATION = 1e-3     # direction cosines identical within 1e-3 for all the slices of a series

# --------------------------------------------------------------------------- step 2: segmentation
SIGMA_LISSAGE_MM = 0.35          # Gaussian blur before thresholding. Noise measured in the soft tissues: ≈ 49 HU
                                 # (“BONEPLUS” kernel); 0.35 mm divides it by ~2 without erasing the joint spaces (≥ 1 mm).
SEUIL_OS_HU = 226                # bone mask. BP: “≈ 200-300 HU for the cortical bone, to be adjusted”; 226 HU is
                                 # the default “Bone (CT)” threshold of Mimics, widely used in 3D planning.
MARGE_RECADRAGE_MM = 6.0         # margin around the dense bones when the volume is cropped (saves memory)

# Automatic seeds: “dense cores” obtained by raising the threshold step by step. A block that splits into
# several pieces that persist becomes several seeds (one per bone). Settings from the trials on the greyhound.
SEUIL_GRAINE_DEPART_HU = 500     # first step (above the least dense cancellous bone)
SEUIL_GRAINE_MAX_HU = 1500       # last level (cortex)
PAS_SEUIL_HU = 100
VOLUME_MIN_MORCEAU_MM3 = 300.0   # a piece must be ≥ 0.3 cm³ to become a seed (patella of the greyhound ≈ 2 cm³)
PERSISTANCE_HU = 200             # … and keep ≥ VOLUME_PERSISTANCE_MM3 200 HU higher (a true bone has a
VOLUME_PERSISTANCE_MM3 = 50.0    # dense cortex; a fragment of cancellous bone disappears before)
VOLUME_MIN_GRAINE_MM3 = 30.0     # smaller dense block: no seed (noise, calcification)
VOLUME_MIN_SEGMENT_MM3 = 50.0    # smaller final segment: attached to its neighbour, or deleted if it is isolated

# Merging of the “over-segmentations”: when one bone has been cut in two (often an epiphysis detached from the
# shaft at a high threshold), the two pieces touch over the whole section of the bone. Dimensionless criterion:
# c* = contact surface / V_min^(2/3). Measured: cuts through one bone c* ≈ 5; true joints c* ≤ 2.1.
RAPPORT_CONTACT_FUSION = 3.0

# --------------------------------------------------------------------------- step 3: identification and corrections
# Shapes
LONGUEUR_OS_LONG_MM = 50.0       # long bone: length ≥ 50 mm and elongation (L1/L2) ≥ 3
ALLONGEMENT_OS_LONG = 3.0
ALLONGEMENT_COMPACT = 3.5        # “compact” bone (tarsus, patella): elongation < 3.5
VOLUME_MIN_NOMME_MM3 = 200.0     # below 0.2 cm³, a segment is never named automatically
# Non-bone objects (calibration phantom, rod): homogeneous density, no cancellous bone or marrow.
# Measured INSIDE the segment (blurred borders excluded), then confirmed by the absence of a cavity: a bone has a
# medullary cavity or cancellous bone to fill, a phantom is solid.
CV_MAX_OBJET = 0.2               # coefficient of variation of the HU
FRACTION_SPONGIEUX_MAX_OBJET = 0.08   # fraction of the voxels < 600 HU
CAVITE_MAX_OBJET = 0.05          # filling < 5 % of the volume (femur of the greyhound: + 29 %)

# Hip: the femoral head is almost spherical. The joint space (dark line between head and acetabulum) is revealed
# by a “black top-hat” (morphological closing - image), then a sphere is fitted (RANSAC).
RAYON_VALLEE_MM = 1.0            # size of the valleys searched (joint space ≈ 1-2 mm)
PROFONDEUR_VALLEE_HU = 250       # minimum depth of a valley
HU_MIN_VALLEE = 150              # … and density > 150 HU (discards the fat layers between the muscles)
RAYON_RECHERCHE_TETE_MM = 35.0   # search around the contact femur / pelvis
RAYON_TETE_MM = (4.0, 20.0)      # plausible radius of a canine femoral head (toy → giant)
TOLERANCE_SPHERE_MM = 0.6        # a valley point belongs to the sphere if it lies within 0.6 mm of it
COUVERTURE_MIN_SPHERE = 0.4      # fraction of the directions covered by points of the sphere (greyhound: 70 %)
INLIERS_MIN_SPHERE = 150         # minimum number of points on the sphere (greyhound: 1912)
MARGE_SPHERE_MM = 1.0            # “femur” seed: sphere - 1 mm; “pelvis” seed: beyond sphere + 1 mm
# Safeguards of the femoral head (09/11/2026, dog A from Zurich: the mandible, jointed to the skull, had been taken for
# a femur and the skull for the pelvis): a bone that carries teeth is not a femur. Enamel of the teeth: hundreds
# to thousands of voxels > 2250 HU (even with the “soft tissue” filter, which smooths the densities); bones of the limbs:
# none (greyhound ≤ 1770 HU; humerus, radius and ulna of dog A ≤ 2140 HU with the bone filter, the sharpest one).
# The femoral head is small compared with the femur (radius / length: 5 % in the greyhound), checked only if the bone
# is not cut by the scan field.
HU_EMAIL_DENTS = 2250
VOXELS_MIN_DENTS = 30
RAPPORT_TETE_FEMUR_MAX = 0.09

# Fabellae (sesamoids of the gastrocnemius, behind the femoral condyles): too small to have a seed,
# they are stuck to the femur; they are detached by a refinement of the femur. Measured (greyhound): 0.52 cm³, c* ≈ 0.5.
FRACTION_MAX_SESAMOIDE = 0.05    # < 5 % of the volume of the femur
CSTAR_MAX_SESAMOIDE = 1.5        # weak contact (a cut through the bone gives c* ≈ 5)

# Fibula: in the middle of the leg, the fibula appears as a small spot separate from the tibia on the slices
# perpendicular to the bone. Areas measured (greyhound): tibia ≈ 300 mm², fibula ≈ 17 mm².
PAS_TRANCHES_MM = 2.0
AIRE_MIN_FIBULA_MM2 = 3.0
RAPPORT_AIRE_FIBULA_MAX = 0.2    # fibula area / tibia area
SERIE_MIN_FIBULA = 0.15          # the fibula must be seen separate over ≥ 15 % of the length (measured: 45 %)
SAUT_MAX_FIBULA_MM = 3.0         # from one slice to the next (2 mm), the small spot moves by less than 3 mm

# Seeds of the user (named points, saved in resultats/<series>/graines.json)
RAYON_GRAINE_MM = 2.5

# Names of the bones (those of the synthetic limb of v2 + “tarse” of the diagram of the project) and display colours.
NOMS_OS = {
    "femur": "femur", "tibia": "tibia", "fibula": "fibula", "patella": "patella", "fabelles": "fabellae",
    "talus": "talus", "calcaneus": "calcaneus", "tarse": "tarsus (other bones)", "metatarses": "metatarsals",
    "phalanges": "phalanges", "bassin": "pelvis",
    # thoracic limb (front limb), since 09/11/2026 (cases from Zurich)
    "scapula": "scapula", "humerus": "humerus", "radius": "radius", "ulna": "ulna", "carpe": "carpus",
    "metacarpes": "metacarpals",
    "objet": "non-bone object", "autre": "other bone",
}
# The keys below stay in French (they are written in the files of every existing result); the labels are what is shown.
COTES = {"gauche": "left", "droit": "right"}
TYPES_COIN = {"fermeture": "closing wedge", "ouverture": "opening wedge", "section": "complete cut"}


def nom_os(nom):
    """Readable name of a bone key: "femur_gauche" -> "left femur", "fabellae" -> "fabellae", "broches_radius" -> "radius pins"."""
    if nom.startswith("broches_"):
        return f"{nom_os(nom[8:])} pins"
    cle, _, cote = nom.partition("_")
    return (f"{COTES.get(cote, cote)} " if cote else "") + NOMS_OS.get(cle, cle)


COULEURS = {
    "femur": (0.89, 0.85, 0.74), "tibia": (0.80, 0.86, 0.95), "fibula": (0.95, 0.70, 0.45), "patella": (0.98, 0.55, 0.60),
    "fabelles": (0.85, 0.55, 0.85), "talus": (0.55, 0.85, 0.55), "calcaneus": (0.40, 0.70, 0.45), "tarse": (0.65, 0.90, 0.75),
    "metatarses": (0.95, 0.85, 0.40), "phalanges": (0.90, 0.75, 0.30), "bassin": (0.70, 0.70, 0.78),
    "scapula": (0.82, 0.78, 0.66), "humerus": (0.89, 0.85, 0.74), "radius": (0.80, 0.86, 0.95), "ulna": (0.95, 0.70, 0.45),
    "carpe": (0.65, 0.90, 0.75), "metacarpes": (0.95, 0.85, 0.40),
    "objet": (0.50, 0.50, 0.50), "autre": (0.62, 0.60, 0.56),
}
# Exported STL files: one per named bone, plus groups. “tarse” = all the tarsal bones (diagram of the project).
GROUPES_EXPORT = {"tarse": ("talus", "calcaneus", "tarse")}
EXPORTER_AUTRES = False          # True: also exports the unnamed bones (autre_1.stl, …)

# --------------------------------------------------------------------------- step 4: mesh
RAYON_FERMETURE_MM = 1.0         # morphological closing before filling (plugs the pores of the cortex)
SIGMA_MAILLAGE_MM = 0.3          # blur of the binary mask before “marching cubes” (removes the staircase effect)
ITERATIONS_LISSAGE = 20          # “windowed sinc” smoothing of VTK: does not shrink the mesh (like 3D Slicer)
BANDE_PASSANTE_LISSAGE = 0.05
TRIANGLES_MAX = 150_000          # decimation beyond this (≈ 7 MB of STL per bone)
REDUCTION_MAX = 0.75             # never more than 75 % of the triangles removed
# “Half-height” refinement: a low threshold (226 HU, cortex ≈ 1300 HU) places the surface ~1 standard deviation of the
# blur of the scanner TOO FAR OUTSIDE (phantom of tests/test_chaine.py: +0.60 mm measured, +0.64 mm predicted). Each
# vertex is brought back to the point where the intensity is halfway between the cortex and the background (true edge of
# a blurred edge).
AFFINAGE_DEMI_HAUTEUR = True
PROFIL_INTERIEUR_MM = 2.5        # intensity profile along the normal: from -2.5 mm (inside the bone)…
PROFIL_EXTERIEUR_MM = 2.0        # … to +2 mm (outside)
CONTRASTE_MIN_HU = 300           # minimum peak - background to trust the profile
DEPLACEMENT_MAX_MM = 1.5         # beyond: doubtful profile (tight joint…), vertex left in place
LISSAGE_DEPLACEMENT = 5          # averaging passes of the displacements between neighbouring vertices
SYSTEME_COORDONNEES = "LPS"      # STL in scanner coordinates (BP §3.2): LPS = DICOM, like the default export
                                 # of 3D Slicer (≥ 4.11). "RAS": x and y reversed.

# --------------------------------------------------------------------------- step 5: check
VARIATION_SEUIL_HU = 50          # BP, hypothesis H2: “variation of the threshold ± 50 HU and measurement of the impact”
ECART_SURFACE_CIBLE_MM = 0.5     # BP, H2: the mesh matches the bone surface within 0.5 mm
IMAGES_CONTROLE = True           # PNG previews (3D rendering + slices) in resultats/<series>/

# --------------------------------------------------------------------------- step 6: landmarks for CORA 3D
CORA_OS = ("femur", "tibia", "radius")   # bones analysed automatically after the segmentation (if they are complete)
CORA_PLANIFIABLES = ("femur", "tibia", "radius")  # bones that the CORA tab can plan (and for which it builds the guides)
CORA_PLANIFIABLES_FICTIF = CORA_PLANIFIABLES + ("humerus",)   # synthetic bone: the humerus too (segmented bone: landmarks to come)
# Normal values of the radius: reference breed (key of etape6_reperes.NORMALES_RADIUS); None = the closest breed
# is only indicated (the breed of the dog is not in the DICOM)
RACE_REFERENCE_RADIUS = None
CORA_COUVERCLE_MIN_MM2 = 80.0    # STL without a report: end “cut by the scan field” if it carries a zone that is
                                 # flat ⊥ to an axis of the scanner and larger than this. Greyhound: lids 122 and 146 mm²,
                                 # natural surfaces ≤ 47 mm² (measured on 13/10/2026)

# --------------------------------------------------------------------------- step 7: printable guides
# Values taken from Planificateur_CORA_3Dv2/code_source/parametres.py (document Best_Position, BP) unless stated.
GUIDE_JEU_MM = 0.3               # clearance between the bone and the bearing surface (BP: 0.2 to 0.5 mm)
GUIDE_EPAISSEUR_MM = 3.0         # thickness of the shell (BP: 3 to 4 mm)
GUIDE_GUIDAGE_MM = 10.0          # height of the slot towers and sleeves above the shell: maximum tilt
                                 # of the blade ≈ atan(slot clearance / guidance) = atan(0.2 / 10) ≈ 1.1°
GUIDE_PAROI_MM = 2.0             # walls of the towers and sleeves (printable)
GUIDE_LAME_MM = 0.6              # blade of the oscillating saw (BP: 0.5 to 1 mm)
GUIDE_JEU_FENTE_MM = 0.2         # added to the blade (to be calibrated with the printed test pieces)
GUIDE_BROCHE_MM = 1.6            # Kirschner pin (example of the BP contract)
GUIDE_JEU_BROCHE_MM = 0.2        # added to the diameter of the pin
GUIDE_MARGE_MM = 8.0             # the shell goes 8 mm beyond the outermost pins
GUIDE_SECTEUR_DEG = 75.0         # the shell covers ± 75° around the bearing face (v2, SECTEUR_APPUI_DEG)
GUIDE_PONT_MM = 5.0              # height of the 2 breakable bridges (end walls of the separation slot, at the top
                                 # of the tower; section 2 × 5 mm, cut with pin cutters): choice of CT-CORA3D
GUIDE_DEPOUILLE_DEG = 5.0        # bearing zone = bone surface seen from the approach, with 5° of draft: the guide
                                 # is placed by translation, without undercut (choice of CT-CORA3D)
GUIDE_PAS_MM = 0.3               # step of the grid of the implicit field (v2: 0.4 mm)
GUIDE_EPAISSEUR_MIN_MM = 1.2     # thinner parts removed (lips at the edge of the shell: fragments when printing)
GUIDE_CONGE_MM = 0.8             # radius of the fillets between shell, towers and sleeves (smooth union; fewer cracks)
GUIDE_JEU_VOISIN_MM = 1.0        # minimum distance between the guides and a neighbouring bone (fibula, patella, fabellae): soft
                                 # tissues (the guide must neither rest on nor catch another bone): choice of CT-CORA3D
GUIDE_MARGE_CARTILAGE_MM = 1.0   # the bearing shell stops at more than clearance + thickness + 1 mm from the joint cartilage
                                 # (the guide never rests on a joint surface): choice of CT-CORA3D
# Simplified guide (06/11/2026, choice of the team): cutting guide in two halves linked by breakable bridges + separate
# reduction guide. The graduated stop, the built-in reduction lock (“2 in 1”), the wedge piece and the engravings
# of v3 were removed.
GUIDE_CHANFREIN_MM = 0.5         # 45° chamfers at the entry of the slots and sleeves
REDUCTION_ECART_MM = 4.0         # reduction guide: minimum distance to the bone (soft tissues, plate)
REDUCTION_MANCHON_MM = 12.0      # length of the sleeves of the reduction guide (≥ 6 pin diameters)
REDUCTION_BARRE_MM = 6.0         # thickness of the bar that links the 4 sleeves
DENSITE_IMPRESSION_G_CM3 = 1.01  # PA12 (laser sintering), to estimate the mass of the parts
GRILLE_MAX_NOEUDS = 12e6         # beyond this, the step of the grid is increased (memory)
DISTANCE_MIN_ARTICULATION_MM = 10.0   # warning if a pin is closer to a joint end (v2)
