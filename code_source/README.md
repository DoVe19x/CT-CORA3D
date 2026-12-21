# code_source: from the DICOM CT scan to the bones in STL, then to the CORA planning (CT-CORA3D, PMD2)

This folder contains the program. The application (`../application/`) calls exactly these functions; so does the command
line `lancer_tout.py`.

* **Python** (steps 1 to 7): Python 3.10 or newer; numpy, scipy, pydicom, SimpleITK, VTK, trimesh, matplotlib,
  manifold3d (list: `../application/requirements.txt`). Steps 1 to 5 come from the CT scan application of the project;
  steps 6 (landmarks) and 7 (printable guides) are new.
* **JavaScript** (`cora/`): the CORA planning (tab 2), taken from `../../CORA3D/` and extended to segmented bones.
  No dependency (Three.js is embedded); tests under Node ≥ 22.

## Glossary of the names used in the code

The texts and the comments are in English; the names of the files, functions, variables, options and JSON keys are in
French.

| French name | Meaning | French name | Meaning |
|---|---|---|---|
| `os`, `voisin` | bone, neighbouring bone | `broche`, `manchon` | pin, sleeve |
| `repere` | landmark, or frame (axes) | `coque`, `tour` | shell, slot tower |
| `coupe`, `trait` | cut (or CT slice), saw cut | `fente`, `lame` | slot, blade |
| `coin` | wedge | `pont`, `moitie` | bridge, half |
| `fermeture`, `ouverture` | closing, opening | `jeu`, `depouille`, `conge` | clearance, draft, fillet |
| `charniere` | hinge | `plaque`, `vis` | plate, screws |
| `gauche`, `droit` | left, right | `abord` | surgical approach |
| `seuil`, `graine` | threshold, seed | `alerte`, `mode_operatoire` | warning, operating procedure |
| `dossier`, `sortie` | folder, output | `resultats`, `exemples` | results, examples |
| `sain`, `normales` | healthy bone, normal values | `os_fictif` | synthetic bone |

## Commands

```bash
cd code_source
python lancer_tout.py --liste                 # inventory of the DICOM series (default: ../dicom)
python lancer_tout.py                         # all the series, steps 1 to 6 (≈ 115 s for the 3)
python lancer_tout.py --serie hip_to_knee     # one series (a unique part of the name is enough)
python lancer_tout.py --dossier "D:/CT dog 12" --sortie "D:/results" --seuil 250 --ras
python tests/test_chaine.py                   # automatic test on a synthetic phantom (≈ 3 s)
python tests/tout_tester.py [filter…]         # the six test suites at once, with the summary (≈ 1 min)

python etape6_reperes.py                      # step 6 alone, on all the folders of ../resultats
python etape6_reperes.py ../exemples/greyhound_hindlimb_knee_to_ankle --os tibia
python tests/test_reperes.py                  # detection of the landmarks: model + real bones (≈ 12 s)

python etape7_guide.py --prescription P.json --os bone.bin --sortie folder \
      [--voisin fibula=fibula.bin] [--cartilage cartilage.u8]                               # guides (≈ 15 to 40 s)
python tests/test_guide.py                    # guides: synthetic bone + real bones (≈ 25 s; --rapide = quick)

node tests/campagne_strategie.mjs <folder> [n] [seed] [--exporter]    # strategy: presets + n random cases,
                                                              # rules R1 to R9 (≈ 30 s for n = 300); --exporter:
                                                              # subset of cases in <folder>/guides/
node tests/campagne_export.mjs <folder> [coins|aleatoire|tout] [n] [seed] [bone,bone…]  # campaign: planned cases
                                                              # (synthetic bone; bones: for example radius,humerus)
python tests/campagne_guides.py <folder> --processus 4        # guides + “surgeon” checks
#   --filtre <text>, --reprendre (cases missing from the .jsonl), --rapport (report only, from resultats_campagne.jsonl)

cd cora
python3 build_app.py                                          # rebuilds ../../application/interface/cora/index.html
python3 generate_bones.py --avant                             # synthetic bone: adds humerus, radius, ulna to the pack
node tests/test_cas.mjs                                       # synthetic bone: 24 cases (4 bones) + 504 variants + torsion
node tests/test_reel.mjs                                      # segmented bones: as they are + 6 test deformities each
```

Options: `--sans-controle` (without the threshold sensitivity), `--sans-images` (without PNG previews), `--ras` (STL in
RAS). All the settings are in `parametres.py`, each with its origin (Best_Position document, literature, or measurement
on the CT scans of the folder).

## The chain, step by step

| File | Role |
|---|---|
| `parametres.py` | all the settings |
| `etape1_lecture_dicom.py` | inventory of the series, construction of the volume in HU and of its geometry |
| `etape2_segmentation.py` | thresholding, automatic seeds, region growing, merging of over-segmented parts |
| `etape3_identification.py` | names of the bones, femoral head (sphere), fibula, fabellae, tarsus, points of the user |
| `etape4_maillage.py` | filling, watertight mesh, “half-maximum” refinement, STL, `segmentation.seg.nrrd` |
| `etape5_controle.py` | sensitivity to the threshold ± 50 HU (H2), previews, `rapport.md`, `rapport.json`, Slicer landmarks |
| `etape6_reperes.py` | frame, side, completeness and anatomical landmarks of the femur, tibia and radius for CORA |
| `etape7_guide.py` | cutting guide (two halves joined by breakable bridges) and reduction guide, with checks |
| `calibration_reperes.json` | cache of step 6: definition deviations measured on the bone of the model (recomputed if needed) |
| `lancer_tout.py` | runs the six steps in a row (command line) |
| `tests/tout_tester.py` | runs the six test suites (Python and Node) and gives the summary |
| `tests/test_chaine.py` | synthetic phantom written in DICOM, known geometry: end-to-end check |
| `tests/test_reperes.py` | step 6: bones of the model in random poses (exact landmarks known) and real bones |
| `tests/test_guide.py` | step 7: bent synthetic bone (prescriptions written by hand) and real bones |
| `tests/modele_cora.py` | reads the bone model of CORA 3D (`cora/build/bones_pack.*`) from Python |
| `rendu_apercu.py` | 3D previews in PNG (steps 5 and 7) with the numpy depth buffer of the 2D plans, without VTK or pyvista: the standalone application goes from 806 to 507 MB |
| `vtk_leger.py` | the only VTK classes used (`import vtk_leger as vtk`): `import vtk` loaded the whole library (2.2 s at start-up, now 0.5 s) |
| `cora/` | CORA planning in JavaScript (see the “cora/” section below) |

Computation time of the chain (steps 1 to 6) on the “knee to ankle” series of the greyhound (748 slices): ≈ 60 s. The
bounding box of a bone is computed with `np.any` projections (`etape2_segmentation.boite_englobante`, without copying the
volume) instead of `find_objects(m.astype(np.uint8))`: 2 ms instead of 120 ms, for each bone and each step. All the text
files (JSON, reports, ASCII STL) are read and written in explicit UTF-8: under Windows, the default encoding (cp1252)
knows neither “≥” nor “→” and made the writing of `guide.json` fail.

### Step 1: DICOM reading (like the DICOM module of 3D Slicer)

The name of the animal and that of the owner (`PatientName`, `PatientID`) are used only for the list of series of the
application: they are written neither in `rapport.json`, nor in `rapport.md`, nor in the log
(`etape1_lecture_dicom.PRIVES`).

1. **Inventory**: all the files of the folder (subfolders included, any extension) whose header is DICOM are grouped by
   series (`SeriesInstanceUID`). Only the slice images are kept.
2. **Sorting of the slices along the normal** `n = row × column` (cross product of the direction cosines
   `ImageOrientationPatient`), by the position `ImagePositionPatient · n`. The image number is not reliable and is not
   used; the test checks this by shuffling the file names.
3. **Checks**: a single orientation (scout images are discarded), duplicate slices discarded, regular spacing (otherwise
   linear resampling and warning), thickness ≤ 1 mm (BP §3.1, otherwise warning), gantry tilt detected.
4. **Hounsfield units**: `HU = value × RescaleSlope + RescaleIntercept`, stored as 16-bit integers.
5. **Geometry**: 4 × 4 matrix that sends the voxel index `(i, j, k)` (column, row, slice) to the LPS scanner coordinates
   in mm. Its columns: direction of the rows × spacing between columns, direction of the columns × spacing between rows,
   real step from one slice to the next (so exact even with a tilted gantry), position of the first voxel. Everything
   produced (STL, landmarks) is expressed in this frame.

### Step 2: thresholding and region growing

The principle of the diagram of the project: “thresholding + region growing”.

1. **Cropping** to the dense bones (computed on a volume 2 times smaller: saves memory) and Gaussian **smoothing** of
   0.35 mm (noise measured in the soft tissues ≈ 49 HU with the BONEPLUS kernel).
2. **Bone mask**: voxels ≥ 226 HU (BP: 200 to 300 HU; 226 HU is the “Bone (CT)” threshold of Mimics).
3. **One seed per bone.** At 226 HU the whole limb forms a single block: at the joints, a few partial-volume voxels make
   bridges. So the threshold is raised level by level (500 → 1500 HU, step of 100 HU): the joint spaces, less dense than
   the bone, give way before it. When a block splits into parts of at least 0.3 cm³ that still exist 200 HU higher (a
   real bone has a dense cortex, a fragment of cancellous bone disappears), each part becomes a seed and is examined at
   the next levels. Measured on the greyhound: the knee separates from 600 HU, the hip around 900 HU, the tarsus around
   1200 to 1400 HU.
4. **Competitive region growing**: all the seeds grow at the same time in the bone mask, each one through its densest
   voxels first (SimpleITK watershed on the inverted intensity). Two bones meet in the least dense area between them: the
   joint space.
5. **Merging of over-segmented parts.** At a high threshold, an epiphysis sometimes separates from the shaft (cortex of
   the metaphysis too thin). The two parts then touch over the whole section of the bone. Dimensionless criterion
   `c* = contact surface / V_min^(2/3)`. Measured: cut through a single bone, c* ≈ 5; real joints, c* ≤ 2.1 (hip 0.6;
   tarsus ≤ 2.1). The parts are merged if c* ≥ 3.

### Step 3: identification and anatomical corrections

Descriptors of each segment: volume, length and elongation (principal component analysis), density inside, contacts with
the neighbours, contact with the edge of the field (cut bone). Then, from the safest rule to the least safe:

| Order | Bone | Rule |
|---|---|---|
| 1 | object that is not bone | homogeneous and dense inside (calibration phantom: 1300 HU, 2 % of voxels < 600 HU) **and** no cavity to fill (a bone always has one) |
| 1 bis | forelimb: humerus, radius, ulna | two **parallel long bones of similar volumes**, which touch each other and both touch, at the elbow, a bigger bone (the humerus); the **ulna** is the one that extends the furthest beyond the elbow (olecranon). Then the elbow is cleaned by a majority filter (`E2.lisser_frontiere`): islands and “fingers” of one bone in the other, when the joint space is too thin, are given back to the right bone |
| 1 ter | scapula, carpus, metacarpals, phalanges | scapula = big flat bone in contact with the other end of the humerus; carpus = compact bones touching the radius or the ulna, or less than a quarter of the radius beyond their end; metacarpals = elongated bones further away (stocky in a small dog); phalanges next. Safeguards on size and distance (a stretched leg can touch the head) |
| 2 | tibia, fibula | a thin long bone, parallel and overlapping at least half of the length, touches a big long bone |
| 3 | femur, pelvis | a **sphere** (femoral head) is found in contact with a big neighbour (see below) |
| 4 | knee | the big bone in contact with the tibial plateau (widest end) is the femur, and conversely |
| 5 | fused fibula | on slices perpendicular to the tibia, a small spot (area < 20 % of that of the tibia) is seen separately over at least 15 % of the length, moving by less than 3 mm from one slice to the next; it is used as the “fibula” seed |
| 5 bis | refinement | an elongated segment that touches the leg is not a pure metatarsal: it is cut again with finer seeds (e.g. talus fused to a ray of the foot) |
| 6 | metatarsals | at least 3 thin long bones, parallel and close to each other |
| 7 | tibia (foot alone) | big bone above the tarsus when no other rule has found it |
| 8 | talus, calcaneus, tarsus | compact bones connected to the distal end of the tibia: talus = largest contact with the tibia; calcaneus = the longest |
| 9 | phalanges | beyond the metatarsals |
| 10 | patella, fabellae | small compact bones in contact with the femur; fabellae fused to the femur are separated from it by a refinement if they are small, compact and have little contact (c* < 1.5) |
| 11 | pelvis | big bones connected to the acetabulum by wide contacts |
| 12 | points of the user | rename a segment, or separate it when it contains points with several names |
| 13 | sides | if there are two femurs, two tibias, two humeri or two radii: `_gauche` / `_droit` (left / right) from x (LPS), to be checked |

The forelimb (rules 1 bis and 1 ter, `membre_thoracique()`) comes first: the rules of the hindlimb then apply only to the
bones that still have no name. A fibula cannot be mistaken for an ulna: it is 5 to 10 times thinner than the tibia and
does not touch the femur. Checked on 09/11/2026: the three CT scans of the greyhound (hindlimb) give exactly the same
names as before; dog A of Zurich (two forelimbs) gives, on each side, scapula, humerus, radius, ulna, carpus,
4 metacarpals and 2 phalanges.

**Femoral head.** The hip is the tightest joint: on this cadaver, the head touches the acetabulum up to 1100 HU, while it
separates from the neck from 900 HU. No threshold gives it back to the femur. But the joint space remains visible as a
dark line of 1 to 2 voxels. A “black top-hat” (greyscale morphological closing − image, radius 1 mm) reveals these
valleys. A sphere is fitted to them by RANSAC (radius 4 to 20 mm, tolerance 0.6 mm), and accepted if at least 150 points
support it and if it covers at least 40 % of the directions. The femur + pelvis area is then shared out again: “femur”
seed inside the sphere (radius − 1 mm), “pelvis” seed beyond (radius + 1 mm), and region growing places the boundary on
the joint space. Safeguards (added for dog A of Zurich, where the mandible, which articulates with the skull, had been
taken for a femur and the skull for the pelvis): a bone that bears **teeth** is not a femur (at least 30 voxels of enamel
> 2250 HU; the bone of the limbs has none, even with the sharpest bone filter); the sphere must stay small compared with
the bone (radius ≤ 9 % of its length, 5 % in the greyhound), if the bone is not cut by the field of the scanner. The
centre and the radius are written in `reperes_auto.mrk.json` (Markups format of 3D Slicer, name `tete_femorale`), which
`Planificateur_CORA_3Dv2` can read directly.

### Step 4: watertight meshes

1. **Filling**: morphological closing of 1 mm (pores of the cortex), then filling of the cavities in 3D (medullary canal,
   cancellous bone). If the bone leaves the field of the scanner, its section at the edge is first closed by a “lid”:
   otherwise the canal would be open and would not fill.
2. **Surface**: 0.3 mm blur of the mask, then marching cubes (`vtkFlyingEdges3D`, isovalue 0.5).
3. **“Windowed sinc” smoothing** (20 iterations), which does not shrink the mesh (as in 3D Slicer), then decimation above
   150,000 triangles (only if the mesh stays watertight).
4. **“Half-maximum” refinement**: each vertex is moved along its normal to the point where the intensity is half-way
   between the peak of the cortex and the background. Reason: a low threshold places the surface about one standard
   deviation of the scanner blur too far outside. On the phantom of the test, the bias is measured at +0.60 mm (the theory
   predicts +0.64 mm); the refinement brings it down to +0.16 mm. The rest comes from the thin cortex of the phantom
   (1.5 mm), whose peak is attenuated. Displacement limited to ± 1.5 mm, ignored if the contrast is < 300 HU, smoothed on
   the mesh.
5. **Checks**: watertightness (each edge shared by exactly two triangles), consistent orientation, Euler number (2 for a
   bone in one piece without a hole), volume; normals pointing outwards. Binary STL in LPS (mm), like the default export
   of 3D Slicer.
6. `segmentation.seg.nrrd`: all the labels with their names and colours, in the “Segmentation” format of 3D Slicer (opens
   on top of the DICOM series to check or retouch).
7. **Edges of the volume** (added by CT-CORA3D): for each bone, the planes of the edge of the volume that it touches
   (where it is cut by the field of the scanner) are noted in `rapport.json` (`os.<name>.bords_volume`: point and outward
   normal, in the system of the STL files). Step 6 uses them to know whether a joint end is missing.

### Step 5: check and report

* **Hypothesis H2 of the Best_Position document** (“check: variation of the threshold ± 50 HU”): each main bone is
  segmented again at 176 and 276 HU in the same area. The distance from each vertex of the new surface to the reference
  surface is measured, with a precision finer than the voxel: `d ≈ (0.5 − g) / |∇g|`, where `g` is the blurred reference
  mask, the same as for the STL.
* `rapport.md` (readable), `rapport.json` (everything), `apercu_3d.png`, `apercu_coupes.png`, `reperes_auto.mrk.json`.

### Step 6: anatomical landmarks for CORA (`etape6_reperes.py`)

For each `femur*.stl`, `tibia*.stl` and `radius*.stl` of the folder (and `fibula*.stl` for the tibia, `ulna*.stl`,
`humerus*.stl` and `carpe*.stl` for the radius, `reperes_auto.mrk.json` for the femoral head), in ≈ 1.3 s per bone. The
radius is described at the end of this section; it is planned in the CORA tab like the femur and the tibia
(`P.CORA_PLANIFIABLES`, 10/11/2026).

1. **Orientation**: long axis by principal component analysis; proximal end = side of the femoral head (or of the best
   sphere) / widest end of the tibia (plateau). Anatomical directions: femur, medial = side of the head and caudal = side
   of the intercondylar notch (largest hollow of the *filled* section between the condyles); tibia, cranial = tibial crest
   (projection furthest from the centre of the sections of the proximal quarter) and lateral = side of the fibula. The
   **side** (right / left) follows from the trihedron (lateral, proximal, caudal); it is compared with the side read in the
   frame of the scanner (warning if different: the declared position of the patient can be wrong, here an isolated limb).
2. **Completeness**: an end that touches the edge of the volume (step 4) is cut → bone refused (both joints are needed).
   STL alone, without a report: a flat “lid” ⊥ to an axis of the scanner is looked for (> 80 mm²; lids measured 122 and
   146 mm², natural surfaces ≤ 47 mm²).
3. **Left limb** → mirror image (x → −x, order of the vertices reversed): everything is then processed as a right limb, as
   in CORA 3D and v2. The scanner → bone matrix (4 × 4, determinant −1 in this case) is saved.
4. **Frame of the bone in three passes** (landmarks ⇄ frame): X lateral, Y proximal, Z caudal. Tibia: Y = mechanical axis
   (eminence → distal centre); femur: Y = anatomical axis (midpoints of the shaft at 1/3 and 1/2, Tomlinson 2007);
   X = caudal axis of the condyles (common tangent). Origin: distal joint centre, at the level of the distal end.
5. **Landmarks** (same names and definitions as CORA 3D):
   * femur: centre of the head (RANSAC sphere then least squares); tip of the greater trochanter; centre of the neck
     (centroid of the surface of the neck in a shell of 1.1 to 1.6 head radius: axis of the neck); distal and caudal points
     of the condyles (common tangents = ruler placed on the radiograph; caudal points taken below the centre of the
     condyles + ½ radius to exclude a fabella that is still attached); epicondyles; bottom of the trochlea (groove followed
     level by level on the cranial side; distal point at the level of the centres of the condyles);
   * tibia: eminence (midpoint of the tips of the intercondylar tubercles); centres of the medial and lateral plateaus and
     cranial / caudal edges of the medial plateau (joint regions by region growing on the mesh, normals within 40° of that
     of the plateau); caudal points of the condyles (common tangent behind the popliteal notch); tuberosity; cochlea: medial
     and lateral grooves and intermediate ridge on the **upper envelope** of the distal joint surface (it is concave from
     front to back: the beam of a front radiograph is tangent to its deepest part), distal centre = ridge (or midpoint of
     the grooves) in x and midpoint of the cranial and caudal edges in z; malleoli (most prominent points; the lateral one
     on the fibula).
6. **Angles** (same formulas as `mesurer()` of CORA 3D) and **3D torsion**, saved in `cora_<bone>.json`.
7. **Normal values in the definition of the program**: published value (work of the Vezzoni team if it exists, otherwise
   literature) + definition deviation, this deviation being measured once and for all on the healthy bone of the CORA 3D
   model (angle with the detected landmarks − angle with the landmarks of the model; same bone, so only the choice of the
   landmarks differs). aCdDFA has no published equivalent with the same definition: its reference is the healthy bone of
   the model measured by the detector.

Outputs: `cora_<bone>.json` (frame, side, completeness, landmarks in the frame of the bone and in that of the scanner,
angles, torsion, normal values, centre line), `cora_<bone>.bin` (mesh in the frame of the bone: number of vertices, number
of triangles, vertices float32, triangles uint32; `cora_<bone>_fibula.bin` for the fibula of the tibia),
`cora_<bone>.png` (landmarks on the three views); summary in `rapport.md` / `rapport.json` (key `cora`).

**Validation (`tests/test_reperes.py`, 13/10/2026).**

| Check | Result |
|---|---|
| Bones of the model placed at random (4 poses, 2 of them mirrored): side | 8/8 correct |
| Robust landmarks, deviation from the exact landmark of the model | femur ≤ 0.84 mm (head, trochanter, condyles, epicondyles); tibia ≤ 0.98 mm |
| Same bone in 4 poses: landmarks in the frame of the bone | identical (0.000 mm) |
| Frontal angles (detector − model) | aLPFA +0.15°, aLDFA +0.01°, mMPTA +1.30°, mMDTA +0.14° |
| Sagittal definition deviations (included in the normal values) | aCdDFA −8.2°, mCaPTA +9.5°, mCrDTA +5.1° |
| Torsion (detector / model) | femur 27.1° / 29.7°; tibia 1.0° / 0.7° |
| Greyhound: bones cut by the field | 3/3 refused (femur knee → ankle, tibia hip → knee, tibia foot) |
| Greyhound: femur (hip → knee), left limb | aLPFA 114.2°, aLDFA 96.3°, aCdDFA 88.7°: within the normal values; anteversion 24.6° (normal, published definition; 15.6° with the old definition of CORA 3D) |
| Greyhound: tibia (knee → ankle), left limb | mMPTA 91.2°, mMDTA 96.5°, valgus 7.7°, mCaPTA 77.7°, mCrDTA 84.5°: within the normal values; tibial torsion −7.9° (normal; +6.0° with the bimalleolar axis) |
| Greyhound: bone moved, then mirrored | same landmarks (0.00 mm), side reversed when mirrored |

The sagittal angles rely on short joint lines (20 to 30 mm): 1 mm on a rounded edge of the plateau or of the cochlea
changes the angle by 2 to 3°. This is the reason for the definition deviations above, and a limit of any landmark-based
method (see also the validation of v2).

**Torsion (published definitions).** Femur: anteversion = angle, around the axis of the shaft, between the axis of the
neck (centre of the head → base of the neck at the level of the lesser trochanter) and the caudal condylar line (Al Aiyan
2021: 31 ± 5°; Longo 2022: < 20° external torsion, > 35° internal). Tibia: long axis through the centres of the shaft,
caudal condylar line and antecochlear axis (Brühschwein 2023); − = internal, + = external (Methods of Longo 2022; the
abstract of this article swaps the two words); normal ≈ −4°, abnormal < −10° or > +2°. The old definitions of CORA 3D
(axis of the neck right next to the head, bimalleolar axis) wrongly classified the healthy greyhound as external torsion.

**Radius (forelimb, `reperes_radius()`).** Proximal = side where the ulna extends beyond (olecranon). The joint surfaces
are found by **contact**: the radial head is the part of the radius that faces the humerus (closer than the joint space +
1.5 mm, turned towards the elbow), the carpal surface the part that faces the carpus. A **mean plane** is fitted to each
(principal component analysis); the points further than 3 robust deviations, such as the tip of the styloid process, are
discarded. Frame of the bone: Y = mechanical axis (centre of the radial head → centre of the carpal surface);
X = **major axis of the carpal surface** (own landmark of the radius: the axis of the elbow depends on the position of the
antebrachium on the table). **Each joint is measured in its own frame** (`vues_radius()`, like a radiograph centred on it;
Kwon 2022: beyond 15° of torsion, a single view distorts the frontal angles by more than 5°): elbow = mediolateral axis of
the radial head (perpendicular to the radius → ulna direction at the neck, `rad_prox_ml_*`, so the ulna is needed); carpus
= major axis of the carpal surface. The edges of each joint surface are taken along these axes. Angles (Kwon et al. 2022,
after Fox et al. 2006): MPRA, CrPRA (frame of the elbow), LDRA, CdDRA (frame of the carpus; from the front, axis through
the midpoints of the shaft at 25 and 75 %; from the side, proximal 20 to 40 % and distal 60 to 80 % axes, because the
radius is curved), procurvatum and frontal angulation (angle between these same two axes, from the side and from the front:
they are the axes of the planning), **3D curvature** and own **torsion** (axis of the radial head → major axis of the
carpal surface; + = external; normal 3.6 ± 6.4°, Kroner 2017). The torsion with respect to the elbow
(`torsion_coude_deg`) is only indicative. Normal values: six breeds of Kwon et al. 2022 (`NORMALES_RADIUS`); unknown breed:
the one closest to the measured angles (to be confirmed), which can be changed in the CORA tab or with
`P.RACE_REFERENCE_RADIUS`; normal curvature of Duncan 2022. A radius without these landmarks (no ulna, old file) is not
complete.

### Step 7: printable guides (`etape7_guide.py`)

**Simplified version (06/11/2026, choice of the team).** Two parts: a cutting guide in two halves joined by breakable
bridges, and a reduction guide. The graduated stop, the built-in “2 in 1” reduction lock (ears and locking pins), the
separate wedge part and the engravings of v3 (20/10/2026) were removed: `etape7_guide.py` went from 2,827 to 2,032 lines,
the settings panel from 27 to 22 dimensions, the operating procedure from 12 to 15 steps down to 9 or 10, and the tests
from 90 to 24 s.

Inputs: `prescription.json` (format v2.2, step 12 of the CORA tab) and mesh of the planned bone (frame of the bone).
Outputs in `resultats/<series>/guide_<bone>_<wedge>/` (synthetic bone: `resultats/_os_fictif/…`; demonstrations in
`../exemples/`, rebuilt by `refaire_exemples.py`): `guide_coupe.stl` (cutting guide, printed in one piece),
`guide_coupe_scanner.stl` (same guide in the frame of the scanner), `guide_reduction.stl` (reduction guide),
`os_corrige.stl` (corrected bone), `guide.json` (checks and operating procedure), `guide.png`, the 2D plans, and `.bin`
files for the display in the application (halves, bridges, reduction guide, corrected bone). Opening wedge: the operating
procedure gives the opening to reach in mm on the cortex where the blade enters. Plate area (option,
`plaque_longueur_mm` > 0): the pins and the reduction guide stay out of a block placed on the bearing face, the bar passes
above, and the plate is placed with the reduction guide in position. Plate screws (option, `vis_par_fragment` > 0, with
`vis_pas_mm`, `vis_espace_central_mm`, `vis_diametre_mm`, `vis_marge_mm`): the planning places the pins between the screws,
and `controle_vis_plaque` checks on the built guide that each pin keeps at least the margin of bone with each screw, along
the corrected bone (valid even if the plate is placed exactly on the reduction guide); result in `guide.json`
(`vis_plaque`) and in the operating procedure. User guide for the surgeon: `documents/guide_chirurgien_en/`.

Printable demonstration kit (presentation): `python kit_impression.py` writes in
`../Impression 3D/greyhound_fémur_déformé/` the femur of the greyhound with a synthetic deformity, valgus 15° +
procurvatum 10° (apex at 62 %, closing wedge): a single bone in 3 pieces (proximal fragment, removable wedge, distal
fragment, drilled with the 4 pin holes), cutting and reduction guides, 4 pins to print separately, preview and README. Wedge
in place: deformed bone under the cutting guide; wedge removed and bone closed: parallel pins under the reduction guide (the
wedge includes the thickness of the two saw cuts).
Settings for a filament printer: 3 mm pins, holes and sleeves at 3.4 mm, shell clearance 0.5 mm.

| Part | Design |
|---|---|
| Shell | moulded on the bone, clearance 0.3 mm, thickness 3 mm, ± 75° around the bearing face, 8 mm beyond the outermost pins, never less than 10 mm from the joint ends nor less than clearance + thickness + 1 mm from the joint cartilage; **without undercut**: the guide is placed through the bearing face and each half is removed along its pins (5° draft) |
| Neighbouring bones | fibula, patella, fabellae (frame of the planned bone): hard clearance ≥ 1 mm (signed distance computed on a sub-grid around each neighbouring bone), no material under them in the placing and removal directions (they are included in the height maps), nor in the space between the bone and the neighbour (`EntreOs`) |
| Arms | if the cartilage or a neighbouring bone cuts the shell, the isolated sleeves (and the 2nd tower of a closing wedge) are joined to the rest of the guide by capsules with the radius of the sleeves, above the bone and out of the path of the blade; connectivity checked on the grid with the slots cut out |
| Slots | 1 (opening) or 2 (closing) slots of 0.8 mm (blade 0.6 + 0.2), exactly in the prescribed planes, parallel to the hinge when possible; length = width of the bone + 2 mm; top of the towers at g = 10 mm above the shell (bone + j + e + g at the highest point of the bone in the slot: tilt of the blade ≤ 0.9°), rounded edges, chamfered entry (0.5 mm at 45°). The blade depth, from the top of the tower to the hinge (or to the opposite cortex for a complete cut), is computed and given to the surgeon |
| Sleeves | pins Ø 1.6 mm (holes 1.8 mm), **two per fragment** (P1, P2; D1, D2), **pin spacing always the same** for both pairs, automatic (eb preferred = 10 mm, then 10, 8, 6.5 mm and 1 or 2 times the spacing of the plate screws) or imposed (eb exactly, otherwise automatic with a warning), along the bone or side by side on a short fragment, guiding length 13 mm (or the height prescribed by the planning if it is shorter, never less than 7.3 mm); the distal ones are drilled with the inverse of the correction |
| Halves and bridges | separated by the 1st slot (slab as thick as the slot over the whole height), except for 2 breakable bridges of 2 × 5 mm at the top of the end walls of this slot; for a closing wedge, the 2nd slot is a closed slot of the distal half. After the cut, the bridges are cut and each half slides along **its** pins, parallel to each other; the half that moves away from the other comes out first (closing: distal; opening: proximal) |
| Reduction guide | bar (convex hull of the pins seen along the pins) at ≥ 4 mm from the corrected bone and from the corrected neighbouring bones, and 4 parallel sleeves that rest on the corrected bone (blocks everything except sliding along the pins, stopped towards the guide by the sleeves resting on the bone); built in the real corrected position (saw cut compensated for a closing wedge: T − s·n₁) |

**Generic guide** (`PARAMETRES_GUIDE`, `parametres_du_cas`, `dimensions_guide`): 20 design dimensions (clearance, shell,
guiding length, wall, blade, slot clearance, pin, sleeve clearance, margin, sector, bridges, chamfers, draft, fillets,
minimum thickness, clearances to the neighbours and to the cartilage, reduction guide), plus those of the planning (mode and
value of the pin spacing, distance to the cut, plate area, plate screws); default value in `parametres.py`, value of the
case in `prescription.parametres_guide` (bounds checked; an unknown key, for example from a v3 prescription, is ignored);
the other dimensions follow from the bone (width in the cutting plane, position of the pins, extent of the shell…) and are
returned in `guide.json` (`dimensions_guide`).

**2D plans** (`dessin_guide.py`), presented like the plans of an industrial part (ISO standards, as in AutoCAD): A3 sheet
with frame and zone marks, title block with the ECAM logo (`logo_ecam.png`), plan number, scale and symbol of the European
projection, parts list (parts 1 to 5) and part marks; thick and thin lines, axes in chain lines, ISO dimensions, hatched
section. `plan_generique`: principle drawing dimensioned with symbols, table of the parameters and formulas. `plan_guide`:
front view A, left view B (to the right of A), top view C (below A), section E-E through the sleeves (with the blade depth
of each slot), reduction guide D along the pins, isometric view, table of the dimensions, operating procedure, 50 mm check
dimension; scale 2:1, 1:1 or 1:2 on A3, chosen so that everything fits. In SVG, PDF and PNG; hidden parts by a depth buffer
(z-buffer) written in numpy: each pixel keeps the nearest triangle (test at the centre of the pixel, triangles grouped by
size of bounding box, a single pass, maximum of a key “depth coded on 31 bits | triangle number”); back faces of closed
solids ignored; ≈ 180 dots per inch on the sheet.

**Computation time**: complete guide with plans, 10 to 16 s per case (synthetic bone and greyhound, 06/11/2026).
Accelerations of 22/10/2026, still in place: 2D plans by z-buffer (0.3 to 0.4 s per view instead of 6.3 s), searches in the
k-d trees on all the cores (`workers=FILS`; `FILS` respects the OMP_NUM_THREADS of the campaigns), `vtk_leger.py` which
imports only the VTK classes used (0.5 s instead of 2.2 s at start-up).

Method (implicit modelling): 0.3 mm grid aligned with the placing direction; signed distance to the bone (sign by VTK
voxelisation, exact point-triangle value in numpy with a k-d tree); smooth union of the primitives (0.8 mm fillets); hard
constraints: clearance ≥ J + 0.04 mm everywhere, and for each half no material “under” the bone seen from its removal
direction (height map of the bone and draft cone); parts thinner than 1.2 mm removed (morphological opening); isosurface
(Flying Edges) then exact solid (manifold3d); slots, holes and separation of the halves by exact booleans; vertices closer
than the clearance pushed back along the normal to the bone (≤ 0.15 mm: interpolation error of the isosurface where the
distance is not smooth); STL read again as printing software would (watertightness checked, reconstruction and
simplification ≤ 0.001 mm, then pinched vertices separated by 2 µm if needed). The bridges protrude from the tower so that no
face almost coincides with a face of the tower (source of pinches).

Checks independent of the construction (`guide.json`): minimum clearance measured (exact distance to the triangles of the
bone), interpenetration volume (exact boolean), bearing surface of the guide and of each half (and angular coverage), two
halves after the cut of the bridges, detached parts, presence of each sleeve (material in its ring), removal of each half
without hitting the bone (ray casting along the pins, 4000 points per half) nor the other half (exact sweep from 0.25 to
30 mm; less than 0.5 mm³ of interpenetration = friction of walls, not a blockage), pins out of the path of the blade,
distance from the pins to the cutting planes and to the ends, guide and pins (sleeves included) against the neighbouring
bones and the cartilage, fibula to osteotomise, blade depth of each slot; reduction guide (bar, parallelism of the sleeves,
clearance with the corrected bone, corrected neighbouring bones); watertightness of the STL files read again.

Rules added on 21 and 22/10/2026 (still in place):
* **insufficient bearing with an unusual approach**: the warning says that a neighbouring bone covers the bearing face and
  recalls the type of wedge recommended by the planning;
* **space between the bone and a neighbouring bone forbidden** (`EntreOs`, after a remark about a tibia: “how does the
  surgeon slip the guide on?”): layer by layer of the grid (its 3rd axis follows the bone), convex hull (scipy, Qhull) of the
  surface samples of the bone and of the neighbour within ± 0.75 mm, minus the hull of the bone alone; field ≈ signed
  distance, added to the hard field G: no shell, tower, sleeve or arm in this space. The hollows of the bone keep their
  shell; with a usual approach (medial side of the tibia), nothing changes;
* **refusal with a reason** (`verifier_abord`, exception `GuideImpossible`): unusual approach AND neighbouring bone in the
  path of the blade through the face of the wedge (`strategie.voisin_sur_lame`, exported by the JavaScript core) → no cutting
  guide, message for the surgeon with the recommended wedge; the CORA tab explains it in step 12 instead of the “Build”
  button;
* **“functional” detached part**: only if it carries a GUIDING part of a tower (above the shell, h > hmax + j + e) or of a
  sleeve (beyond t_bone + j + e). An island of shell at the foot of a tower, cut by the forbidden space near the fibula, has no
  function: it is discarded with a simple warning.

**Validation (`tests/test_guide.py`, simplified version, 06/11/2026: 24 s).**

| Case | Result |
|---|---|
| Bent synthetic bone (15° of varus), closing wedge | no warning; clearance 0.31 mm, interpenetration 0; 2 removable halves (distal, then proximal); slots empty in the prescribed planes (0.000 mm³), solid walls, chamfered entries; holes coaxial with the pins; top of the towers at 10 mm above the shell (ray casting: deviation 0.000 mm); announced blade depth (27.2 mm to the hinge) = distance measured within 0.05 mm; reduction guide: watertight STL, parallel sleeves, each pin passes through its sleeve and an offset of 0.3 mm blocks it |
| Same bone, opening wedge + 12° derotation | same (proximal first); complete cut, blade depth 29.4 mm; angle between the pairs of pins 19.19° = prescription |
| Same bone, closing + neighbouring bone and cartilage | clearance 1.03 mm to the neighbour, shell off the cartilage (3.1 mm), bearing ≥ 100 mm² per half, reduction guide checked |
| Real femur of the greyhound, closing wedge, test torsion 15° | no warning; clearance 0.33 mm; 2 halves; blade depth 34.1 and 31.2 mm; reduction guide checked; 6 s |

Additional trials (8 cases: real femur and tibia, synthetic bone, closing and opening, with and without torsion): no
warning, whereas the construction of v2 left the slot tower in the bone on real oblique opening wedges. Three functions of
VTK 9.7 are no longer used: `vtkImplicitPolyDataDistance` (intermittent crashes), `vtkOBBTree.IntersectWithLine` (sometimes
returns “hit” without an intersection) and `vtkSelectEnclosedPoints` (false positive); they are replaced by the exact
distance in numpy, by counting only the real intersections and by the exact interpenetration volume.

**Simulation campaign (14/10/2026, `tests/campagne_export.mjs` + `tests/campagne_guides.py`).** 640 cases on the synthetic
bone (femur and tibia, varus / valgus × none / procurvatum / recurvatum, F 5 to 30°, S 3 to 25°, apex 25 to 85 %, torsion
−30 to +30°, closing and opening; 320 cases drawn at random with a seed never used during the development): **640 without an
error** (before the corrections: 46 out of 480, 10 %). Pins placed and removal guaranteed 640/640, rule 2 in 178 cases,
angles after correction within 0.016°, guide to bone clearance 0.29 to 0.32 mm, guide at ≥ 1 mm from the neighbouring bones
and at ≥ 1.5 mm from the cartilage.

## cora/: the CORA planning (JavaScript)

Taken from `../../CORA3D/code_source/` (originals untouched); same structure (`app/cora_simple.js` = computation core,
`app/modules/*.js` = interface, `build_app.py` = assembly into a single file). Additions:

* **Segmented bone**: `modeleReel(json, meshes)` puts the segmented bone in the form of the synthetic model (metadata +
  meshes): the whole planning (deformity, cutting, correction, pins, export, torsion) works as it is.
  `planifier(…, { sansDeformite: true })` analyses the bone as it is (no ground truth).
* **“Normal values” reference** (`axesNormales`): without a healthy reference bone, the axis of each segment is built from
  its joint lines (JOL) and the normal angles, in each view (Paley's method), then combined in 3D. Tibia: mechanical axes
  through the eminence and the distal centre. Femur: proximal axis = anatomical axis; distal axis: direction from the distal
  JOL, frontal position like the healthy axis of the template (`gabaritFemur`, healthy bone of the model), sagittal position
  by the “single angulation” rule (same CORA level as from the front). The femur of the dog is curved cranially (greyhound:
  condyles 33 mm behind the proximal axis): a sagittal template would be wrong from one dog to another.
* **“Bone before deformity” reference** (test deformity): the real undeformed bone plays the role of the contralateral limb,
  like the healthy bone in CORA 3D.
* **Robustness**: parallel axes (θ < 0.5°), CORA outside the bone or outside the section → no osteotomy (`osteoPossible`),
  explanation in steps 9 to 12; angles outside the normal values (± 2 standard deviations) listed (`anomalies`).
* **Forelimb (synthetic bone)**: humerus, radius and ulna generated like the pelvic limb (`generate_bones.py --avant`),
  landmarks with the names of step 6 (rad_*, uln_*, hum_*), healthy bones set on Kwon 2022 and Duncan 2022 (radius) and Wood
  2014 (humerus). The humerus follows the logic of the tibia (mechanical axis, mMPHA, mLDHA, mCaPHA, mCrDHA). With the healthy
  bone as reference, the axes of the radius and of the humerus go through the axis of the rotation that separates the two
  segments (registration of the healthy bone on each segment, `axesParRecalage`): their mechanical axis passes outside the
  shaft.
* **Torsion and derotation**: torsion measured with the published definitions; if it is outside the normal range (or differs
  from the bone before the test deformity), the correction adds a derotation around an axis that the correction keeps aligned
  (closing: distal axis, before closing; opening: realigned axis, after), adjusted by the secant method. Threshold: 1°. Test
  deformity: adjustable torsion τ.
* **Reduction system**: two pins per fragment, 4 in total, with no other choice (`NOM_BROCHES`, since 09/12/2026); the distal
  ones drilled with the inverse of the correction; all parallel after correction; reduction guide built in step 7. A single pin
  in a sleeve is a sliding pivot joint (the fragment rotates around it); two parallel pins form a sliding joint.
* **Surgical strategy** (`planifier`, section 7):
  - joint areas: cartilage map of the model (`cart`, ≥ 128) or, on a segmented bone, geometric areas (`ZONE_ARTICULAIRE`);
    neighbouring bones: fibula (mesh of the tibia), patella and fabellae (`VOISINS`, deformed with the bone);
  - Paley rule 2: if a cut passes less than `MARGE_COUPE_CARTILAGE` (5 mm) from the cartilage or if the closing wedge contains
    cartilage, the cut moves towards the shaft (step of 1 mm, ≤ 35 % of the length); the ACA stays on the bisector of the CORA
    (axes realigned exactly) at the position λ that keeps the faces in contact: ((R − I)(H − Cc − λ c))·n = 0 with n = u
    (closing: coincident faces) or b (opening: hinge edge on the proximal face); the fragment slides by |(R − I)(H − Q)| along
    the cut;
  - approach (`ABORDS`, `choisirAbord`): the blade enters from the side opposite to the hinge, through the face of the wedge
    (convex for closing, concave for opening). Face of the wedge in an approach sector and blade free of any neighbouring bone
    (slot towers of `toursFente`) → guide on this face, hinge kept; otherwise nearest accessible face at
    ≤ `ANGLE_ENTREE_COIN_MAX` (60°) → complete osteotomy; beyond → wedge “not feasible with a usual approach” (`abordNonUsuel`),
    guide left on the face of the wedge and the other wedge recommended;
  - type of wedge (`recommanderCoin`): ordered criteria: access, hinge kept, rule 1, wedge thick enough for two slots,
    opening ≤ `OUVERTURE_MAX_FRAC` (40 %) of the width, length, stability; the first one that separates the two decides;
  - level of the cut z (mm from the CORA, rule 2 if z ≠ 0) and depth of the hinge y (`CHARNIERE_RETRAIT` = 2 mm by default;
    bridge ≤ `PONT_MAX` = 3 mm, otherwise complete osteotomy and neutral wedge), chosen in the interface;
  - biological constraints at the level of the cut (`contraintesCoupe`): cartilage, tibial tuberosity, epicondyles, growth
    plates (`ZONE_PHYSE`), length of the fragments (`FRAGMENT_MIN_MM`), healing, translation of rule 2, structures of the
    approach (`STRUCTURES_ABORD`);
  - pins (`placerBroches`, `evaluerBroche`, `manchonLibre`): bicortical, ≥ 2 mm from the planes of their fragment and tip out of
    the path of the blade of the other cut (≥ 1.6 mm, without crossing it), ≥ 3 mm from the cartilage (sleeve: radius + 0.5 mm),
    ≥ 2 mm from the vertices of the neighbouring bones up to 8 mm beyond the opposite cortex (5 mm planned + 3 mm of drilling
    error; sleeve: radius + 1 mm), sleeve out of the slot towers, entry ≤ 50° from the normal, ≥ 10 mm from the end of the bone
    (`DISTANCE_MIN_EXTREMITE_MM`); **ergonomic placement**: same spacing for both pairs (eb = 10, 8 then 6.5 mm; spacing ≥ 2
    sleeve radii + 0.7 mm), measured exactly between the axes; among the valid placements, the one with the lowest cost
    (`MALUS_*`, `coutRotation`): 2 points per mm closer to the cut than 1.2 × width, 1 per mm further, 3 per mm of offset of the
    pair (0, ± 2, ± 4 mm), 10 for a side-by-side pair (≤ 60 % of the width of the bone), 2 per mm of spacing below 10 mm, 1 per
    degree of rotation β up to 20° then 3 (β from 0 to ± 45°); search by increasing cost with pruning. Fallbacks, in order:
    removal of the guide (one half must come out without hitting the other, drift ≤ 0.03), if needed pins tilted by γ = ± 10 or
    ± 20° along the bone, distal sleeve 15 / 10 / 8 mm, then different spacings (warning); evaluations cached.
  - prescription: `strategie.regle_paley`, `abord`, `osteotomie_complete`, `translation_osteotomie_mm`,
    `charniere.axe_correction_point`, `broches_reduction[].hauteur_manchon_mm`, `placement_broches`, `alertes`.
* **Radius (forelimb, 10/11/2026)**, with `commeTibia()` and landmark aliases (`ALIAS_RADIUS`):
  - axes (`axesRadius`): **proximal** = measured anatomical axis (midpoints of the shaft at 20 and 40 %); **distal** = built from
    the carpal surface with the NORMAL LDRA and CdDRA angles of the breed (Kwon 2022; Fox 2006: the distal segment is short and
    deformed), in the own frame of the carpus, minus the normal curvature (procurvatum of Duncan 2022, half of the normal valgus
    because LDRA refers to the 25 → 75 % axis); position as for the femur (from the front through the centre of the carpal
    surface, from the side at the level of the frontal CORA): the two axes intersect, the correction leaves no translation.
    Without joint normal values: measured distal axis (60 → 80 %) minus the normal curvature;
  - measurements (`mesurerRadius`, `vuesRadius`): each joint in its own frame recomputed from the landmarks; after correction,
    the frame of the carpus follows the distal fragment (derotation included), like a new CT scan;
  - pins on the real centre line of the bone (middle of its section), because the built distal axis does not follow the bone;
  - ulna = neighbouring bone cut at the same level, like the fibula (`BONE_MESHES`, step 7: `OS_A_OSTEOTOMISER`); the guide is
    never placed between the radius and the ulna (lateral opening wedge refused);
  - breed chosen in the CORA tab (`RACES_RADIUS`); a `cora_radius_*.json` file without the own landmarks (`REPERES_RADIUS`) is
    refused with a message (run step 6 again).
  Dog A (case of Zurich, `resultats/1_os_filtre_osseux`, unknown breed, normal values of the Maltese): right radius θ = 32.8°,
  CORA at 41 mm from the top, medial closing wedge, derotation 31.5° (torsion 36.4 → 3.6°); left θ = 33.4°, CORA at 45 mm,
  derotation 43.4° (48.2 → 3.6°); after correction LDRA 84°, CdDRA 75 to 78°, procurvatum 17 to 19° (normal values), MPRA of the
  right radius 57.5° (radial head tilted with respect to the shaft, or breed norm / definition of Kwon different: to be
  discussed). Guides built without a warning on the right; on the left, pins P2 and D2 at 9.5 mm from the ends (reference:
  10 mm). `tests/test_reel.mjs` checks these radii when their results are present.
* **Clinical presets** (`PRESETS_DEFORMITE`): 17 deformities with context and reference.
* **Generic guide** (`PARAMS_GUIDE`, `appliquerInstrument`): 21 dimensions that can be changed in the interface (the 19 of step
  7 + spacing and distance of the pins, which are used for the planning).
* **Prescription** (format v2.2 = v2.1 + `broches_reduction`, `guide_reduction`, `torsion` block, derotation and total `T_4x4`):
  for a segmented bone, `os_segmente` block (series, side, mirror, `os_vers_scanner` matrix). v2 still reads this file (it
  ignores the additions).
* **Detected bone**: the CORA tab takes the complete bone detected in the series open in tab 1 (`cora_cas.json`): femur, tibia or
  radius; with both limbs, the other side is chosen in the left panel.
* **Normal references** (publications only): “Vezzoni” by default (aLDFA 94 ± 3.3° of Vezzoni L 2022, mMPTA 93.3 ± 1.78° of
  Olsen, Vezzoni 2016, mCaPTA = 90° − TPA of the healthy Labradors of Guénégo, Vezzoni 2021: 26.3°, range 20.4 to 30.8°,
  estimated standard deviation = range / 4; the other angles take the literature), “Literature” (Tomlinson 2007 Labrador, Dismukes
  2007-2008…), “Breed” (Tomlinson 2007 for the femur; Wilke 2002 for the tibial slope of the greyhound and of the Labrador);
  always + definition deviation of the automatic landmarks. The table of step 1 compares these references and adds the TPA
  (= 90° − mCaPTA). `etape6_reperes.py` applies the same rule (dictionary `VEZZONI`, otherwise `LITTERATURE`).

**Validation (`tests/test_reel.mjs`)** on the femur and the tibia of the greyhound: with the “bone before deformity” reference, the
6 test deformities (varus / valgus × none / procurvatum / recurvatum, 15° + 10°) are found within 0.001°; angles after correction
= angles before deformity (≤ 0.002°); residual translation ≤ 0.006 mm; pins parallel after correction; bone → scanner matrix exact.
With the “normal values” reference (Vezzoni preset), θ is found within 4.4° (femur) and 5.2° (tibia): this is the natural deviation
of these bones from the normal values (the Vezzoni value of the aLDFA is that of the German Shepherd; within 1.1° with the value of
the Labrador). `tests/test_cas.mjs` (synthetic bone) still passes without a change.

**Campaign of the strategy (`../tests/campagne_strategie.mjs`, 19/10/2026)**: 606 cases (17 presets with their variants, 300 cases
drawn at random), both wedges of each case: 606 without an error on rules R1 to R9 (guide never on the side of the hinge,
approaches, recommended wedge feasible, pins, parallelism, zero residuals, level and hinge as requested, angles after correction).
Guides of 102 of these cases: 102 without an error. Report: `tests/rapports/campagne_strategie/`.

## Named points (`resultats/<series>/graines.json`)

```json
{"points": [{"nom": "femur", "position": [18.0, -41.0, -186.6], "systeme": "LPS"}]}
```

Each point gives its name to the segment that contains it, or failing that to the nearest segment within 3 mm. If a segment contains
points with several names, it is separated: a region growing starts from balls of 2.5 mm around the points, and the boundary settles
in the least dense valley between them. The name `autre` (other) means “neither exported nor renamed automatically”. The application
writes this file when a result is corrected; the command line reads it again at each computation.

## Known limits

* **One series = one examination.** The three series of the folder have different frames (`FrameOfReferenceUID`): they are not
  stitched into a single limb.
* **Very tight joints** (hip, tarsocrural): handled by the sphere (hip) and by the threshold tree; on another CT scan, check visually
  and correct with points if needed.
* **Bones of the tarsus**: separated individually with a pixel of 0.27 mm, partially with 0.56 mm; `tarse.stl` gathers them all in any
  case.
* **Left / right side**: deduced from x (LPS) when there are two limbs. This is correct only if the animal was registered in the right
  position on the console of the scanner.
* **Memory**: ≈ 2 GB for a series of 750 slices of 512 × 512.
* **Step 6**: automatic landmarks without human control; check them on `cora_<bone>.png` or in step 1 of the CORA tab. Tested on a single
  dog (greyhound) and on the synthetic model; a very deformed bone, an implant, a callus or a small dog can mislead a heuristic (tibial
  crest, notch, trochlear groove). The axis of the femoral neck (hence the anteversion) is indicative.
* **Standalone application** (PyInstaller): there, `parametres.py` takes the project folder noted when it was built
  (`construction.json`), otherwise `~/Documents/CT-CORA3D`; the calibration of the landmarks (`calibration_reperes.json`) is supplied in
  the package (its key, the fingerprint of `etape6_reperes.py`, cannot be recomputed there).
* **Step 7**: research prototypes, not clinically validated. First print test samples of a slot and of a sleeve to set the clearances
  (0.2 mm) for the printer and the material; the bone plate is not modelled (the pins can be in its way); soft tissues not modelled
  (extent of the approach to be checked); with a derotation, the translation of rule 2 or an approach that is not the face of the wedge,
  the cortical hinge cannot be kept (complete osteotomy). Approach sectors and margins: reasoned choices, to be validated with a surgeon.
