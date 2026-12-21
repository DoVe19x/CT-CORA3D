# CT-CORA3D

From the CT scan of a dog's leg to the surgical guide, printable in 3D.
PMD2 project, Master in Health Engineering, ECAM Brussels Engineering School (2026-2027).
Group: Dorian Verstappen, Imane Bikass, Mohamed-Amine Ahmidouch.

CT-CORA3D is a desktop application (macOS, Windows) that:

1. reads a CT scan (DICOM) and separates the bones of the hindlimb (femur, tibia, fibula, patella…) and of the
   forelimb (humerus, radius, ulna…);
2. places the anatomical landmarks automatically and measures the deformity;
3. plans the corrective osteotomy in 3D with the CORA method (Paley), in 14 steps;
4. builds the printable parts: a **cutting guide** (two halves joined by breakable bridges) and a
   **reduction guide**, with **two Kirschner pins per fragment** (4 in total).

| Bone | Segmented CT scan | Synthetic bone (demonstration) |
|---|---|---|
| femur, tibia | can be planned | can be planned |
| radius (+ guide of the ulna) | can be planned | can be planned |
| humerus | landmarks not reliable yet | can be planned |

> Research prototype: this is not a medical device. Any planning must be validated by a veterinary surgeon.

## Start

| System | Double-click on |
|---|---|
| macOS | `CT-CORA3D.app` |
| Windows | `Run on Windows.bat` |

Python 3.10 or newer is needed. At the first start, the libraries (`application/requirements.txt`) are installed in a
folder of the computer (a few minutes, internet needed).

The CT scans go into `dicom/` (never sent to GitHub: about 17 GB). Without a CT scan, the application opens on the
**examples** supplied: three greyhound series, already segmented, and the synthetic bone.

## Contents

```
CT-CORA3D/
├── README.md              this file
├── LICENSE                licence of the code (MIT)
├── CT-CORA3D.app          macOS launcher
├── Run on Windows.bat     Windows launcher
├── application/           local server, window and interface (CT segmentation and CORA planning tabs)
├── code_source/           Python program (steps 1 to 7), JavaScript planning core (cora/), tests
├── exemples/              greyhound series and demonstration guides (copied into resultats/ at start-up)
├── documents/             specifications, report, complete dossier, 2D plans of the generic guide (English: *_en/)
├── dicom/                 your CT scans (ignored by Git)
└── resultats/             everything the application produces (ignored by Git)
```

The interface, the messages, the reports and the comments of the code are in English. The names of the folders, of the
files, of the functions and of the JSON keys are still in French: the glossary is in `code_source/README.md`.

## Documentation

* `documents/Vet_cutting_guide/`: the documents to hand in, in English.
* `documents/README.md`: list of all the documents.
* `documents/justification_guide_en/`: why the generic guide is made this way.
* `documents/plan_guide_generique/en/`: 2D plans of the cutting guide and of the reduction guide (DWG, DXF, PDF).
* `code_source/README.md` and `application/README.md`: organisation of the code.

## Tests

From `code_source/`, all at once (≈ 1 min): `python tests/tout_tester.py`. Or suite by suite:

```
node cora/tests/test_cas.mjs        # planning on the synthetic bone (known deformities)
node cora/tests/test_reel.mjs       # planning on the segmented bones (examples)
python tests/test_chaine.py         # complete chain on a synthetic CT scan
python tests/test_reperes.py        # automatic landmarks
python tests/test_guide.py          # construction and checks of the guides
python tests/test_parametres.py     # same guide parameters in Python and in JavaScript
```

After a change of step 7 or of the planning, `python refaire_exemples.py` rebuilds the demonstration guides, and
`bash ../application/lanceurs/creer_app_autonome.sh` the standalone macOS application.
