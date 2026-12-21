# Bone segmentation: greyhound_hindlimb_hip_to_knee

*Computed on 2026-12-21 11:00:02 (duration 50.4 s).*

## DICOM series

| Item | Value |
|---|---|
| Study | 20130207 · PELVIS |
| Scanner | GE MEDICAL SYSTEMS LightSpeed Ultra, kernel BONEPLUS, 120 kV |
| Volume | 728 × 512 × 512 voxels (slices × rows × columns) |
| Voxel | 0.625 × 0.543 × 0.543 mm |
| STL system | LPS (mm, scanner coordinates) |

## Exported bones

| File | Bone | Volume (cm³) | Triangles | Watertight | Euler | Refinement (mean, mm) | Deviation ±50 HU (mean / P95, mm) |
|---|---|---|---|---|---|---|---|
| `bassin.stl` | pelvis | 200.059 | 176802 | yes | -58 | -0.13 | n/a |
| `fabelles.stl` | fabellae | 0.427 | 3148 | yes | 2 | -0.27 | n/a |
| `femur.stl` | femur | 100.286 | 150000 | yes | 2 | -0.23 | 0.10 / 0.42; 0.07 / 0.38 |
| `fibula.stl` | fibula | 1.113 | 14940 | yes | 2 | -0.26 | 0.21 / 1.21; 0.07 / 0.38 |
| `patella.stl` | patella | 2.242 | 8844 | yes | 2 | -0.22 | 0.20 / 0.84; 0.11 / 0.43 |
| `tibia.stl` | tibia | 46.527 | 103296 | yes | 2 | -0.25 | 0.11 / 0.42; 0.08 / 0.38 |

Euler = 2 for a one-piece bone without hole (topology of a sphere); a group of n bones without hole gives 2n. Refinement: mean displacement of the vertices towards the “half-height” edge (negative = inwards; corrects the bias of a low threshold, see code_source/README.md). Deviation ± 50 HU: mean distance and 95th percentile between the surface at the reference threshold (226 HU) and the surface at 176 HU then 276 HU (BP, hypothesis H2: target < 0.5 mm).

## Identification

| Segment | Name | Volume (cm³) | Reason |
|---|---|---|---|
| 1 | femur | 82.9 | long bone with a spherical head (radius 12.62 mm) in contact with the pelvis |
| 2 | pelvis | 60.36 | large bone in contact with the femoral head (acetabulum) |
| 3 | pelvis | 57.1 | connected to the pelvis by a large contact (hip bone, sacrum, vertebra) |
| 4 | tibia | 42.57 | long bone with a thin parallel long bone alongside (fibula, segment 18) |
| 5 | pelvis | 23.01 | connected to the pelvis by a large contact (hip bone, sacrum, vertebra) |
| 6 | pelvis | 22.86 | connected to the pelvis by a large contact (hip bone, sacrum, vertebra) |
| 7 | pelvis | 19.48 | connected to the pelvis by a large contact (hip bone, sacrum, vertebra) |
| 8 | pelvis | 6.47 | connected to the pelvis by a large contact (hip bone, sacrum, vertebra) |
| 9 | pelvis | 6.18 | connected to the pelvis by a large contact (hip bone, sacrum, vertebra) |
| 10 | patella | 2.44 | small compact bone in contact with the femur (the largest) |
| 16 | pelvis | 1.78 | connected to the pelvis by a large contact (hip bone, sacrum, vertebra) |
| 18 | fibula | 1.5 | thin long bone parallel to the tibia (elongation 8.7) |
| 26 | fabellae | 0.52 | small compact bone against the femur (contact 33 mm², c* = 0.51): sesamoid of the gastrocnemius |
| … | 13 unidentified segment(s) | 17.5 | vertebrae, small bones, debris: visible in segmentation.seg.nrrd |

## Landmarks found

* **tete_femorale**: centre (18.0, -41.0, -186.6) mm LPS, radius 12.62 mm (2055 points of the joint space, coverage 68%) → `reperes_auto.mrk.json`

## Files

* `*.stl`: one watertight mesh per bone (scanner coordinates, mm); `tarse.stl` = all the tarsal bones;
* `segmentation.seg.nrrd`: all the labels with their names, to open in 3D Slicer with the DICOM series;
* `apercu_3d.png`, `apercu_coupes.png`: visual check;
* `graines.json` (if present): points named by the user, applied again at each computation;
* `rapport.json`: all the values of this report.

## Landmarks for CORA 3D

* **femur**: complete, left limb (analysed as a right limb, by symmetry), 17 landmarks → `cora_femur.json`, `cora_femur.png`. Angles: aLPFA 114.2° (normal 103.2 ± 6.4), aLDFA 96.3° (normal 94.0 ± 3.3), varusFem 6.3° (normal 9.4 ± 2.3), aCdDFA 88.7° (normal 88.1 ± 6.3).
* **tibia**: no CORA analysis (distal end cut by the scan field: both joints are needed for the CORA method)
