# documents: the documents of the CT-CORA3D project

Each document exists in English (folders ending in `_en`) and in French (same name without `_en`).

| Document | English | French | Content |
|---|---|---|---|
| Complete dossier | `CT-CORA3D_Complete_dossier.pdf`, sources in `dossier_complet_en/` | `CT-CORA3D_Dossier_complet.pdf`, sources in `dossier_complet/` | the project from A to Z; rebuild with `bash dossier_complet_en/build.sh [figures]` |
| PMD2 report | `rapport_pmd2_en/` | `rapport_pmd2/` | the report of the project (LaTeX) |
| Requirements specification | `cahier_des_charges_en/` | `cahier_des_charges/` | what the guides and the software have to do, with the two drawings of the generic guide |
| Software requirements specification | `cahier_des_charges_it_en/` | `cahier_des_charges_it/` | the software side of the requirements |
| Surgeon's user guide | `guide_chirurgien_en/` | `guide_chirurgien/` | plate screws, pin spacing (automatic or imposed), checks, steps in the operating room |
| Input data of the guide | `entrees_guide_en/` | `entrees_guide/` | what step 7 receives to build a guide |
| Justification of the generic guide | `justification_guide_en/` | `justification_guide/` | reference bone, dimensions, pins |
| Adaptation of the guide | `adaptation_guide_en/` | `adaptation_guide/` | how the generic guide adapts to each bone, how the pins are placed |
| True angle | `angle_vrai_en/` | `angle_vrai/` | why the angle has to be measured in 3D |
| Construction of the cutting guide | `explication_guide_en/guide_explanation.html` | `explication_guide/explication_guide.html` | interactive page: the 13 steps in 3D and the 31 settings |
| Pins and degrees of freedom | `simulation_ddl_en/degrees_of_freedom.html` | `simulation_ddl/simulation_ddl.html` | interactive page: why two pins per fragment |
| Generic drawings | `plan_guide_generique/en/` | `plan_guide_generique/` | 2D drawings of the cutting guide and of the reduction guide (DWG, DXF, PDF) and printable STL files, drawn in CADCraft by `script/plans_generiques.py` |

Other folders:

* `Vet_cutting_guide/`: the four English PDF files to hand in (report, two specifications, surgeon's user guide);
* `presentation/`: the oral presentation (in French);
* `Imane/`: the reference values by breed and a simulation of the osteotomy (in French);
* `archives/`: older documents of 23/10/2026 (in French), replaced by the documents above.

The LaTeX folders open in Overleaf: New Project, Upload Project, with a zip of `main.tex` and `images/` (and `schemas/`
for the report). These zips are not on GitHub.
