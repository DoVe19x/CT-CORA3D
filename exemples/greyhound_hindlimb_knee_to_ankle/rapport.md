# Bone segmentation: greyhound_hindlimb_knee_to_ankle

*Computed on 2026-12-21 10:59:43 (duration 31.0 s).*

## DICOM series

| Item | Value |
|---|---|
| Study | 20130208 · PELVIS |
| Scanner | GE MEDICAL SYSTEMS LightSpeed Ultra, kernel BONEPLUS, 120 kV |
| Volume | 748 × 512 × 512 voxels (slices × rows × columns) |
| Voxel | 0.625 × 0.561 × 0.561 mm |
| STL system | LPS (mm, scanner coordinates) |

## Exported bones

| File | Bone | Volume (cm³) | Triangles | Watertight | Euler | Refinement (mean, mm) | Deviation ±50 HU (mean / P95, mm) |
|---|---|---|---|---|---|---|---|
| `calcaneus.stl` | calcaneus | 13.957 | 44124 | yes | 2 | -0.28 | 0.16 / 0.79; 0.07 / 0.41 |
| `fabelles.stl` | fabellae | 0.427 | 3028 | yes | 2 | -0.28 | n/a |
| `femur.stl` | femur | 53.389 | 87796 | yes | 2 | -0.21 | 0.12 / 0.51; 0.09 / 0.41 |
| `fibula.stl` | fibula | 3.79 | 38700 | yes | 2 | -0.26 | 0.17 / 0.84; 0.07 / 0.40 |
| `metatarses.stl` | metatarsals | 26.094 | 85472 | yes | 0 | -0.26 | n/a |
| `patella.stl` | patella | 2.23 | 8556 | yes | 2 | -0.24 | 0.20 / 0.80; 0.10 / 0.46 |
| `phalanges.stl` | phalanges | 4.388 | 27592 | yes | 4 | -0.25 | n/a |
| `talus.stl` | talus | 5.618 | 21308 | yes | 2 | -0.31 | 0.21 / 1.12; 0.05 / 0.39 |
| `tarse.stl` | tarsus (other bones) | 24.221 | 68892 | yes | 0 | -0.27 | 0.14 / 0.65; 0.11 / 0.44 |
| `tibia.stl` | tibia | 82.215 | 150000 | yes | 2 | -0.24 | 0.11 / 0.48; 0.07 / 0.40 |

Euler = 2 for a one-piece bone without hole (topology of a sphere); a group of n bones without hole gives 2n. Refinement: mean displacement of the vertices towards the “half-height” edge (negative = inwards; corrects the bias of a low threshold, see code_source/README.md). Deviation ± 50 HU: mean distance and 95th percentile between the surface at the reference threshold (226 HU) and the surface at 176 HU then 276 HU (BP, hypothesis H2: target < 0.5 mm).

## Identification

| Segment | Name | Volume (cm³) | Reason |
|---|---|---|---|
| 1 | tibia | 71.92 | long bone from which the fibula was separated (small parallel spot on the slices) |
| 2 | non-bone object | 44.54 | homogeneous inside (1286 HU, 0% of voxels < 600 HU) and without cavity (+0%): phantom or object, not a bone |
| 3 | femur | 43.63 | large bone in contact with the tibial plateau (stifle, segment 1) |
| 4 | metatarsals | 7.65 | thin long bone, parallel to 2 others (rays of the foot) |
| 5 | calcaneus | 14.49 | longest tarsal bone (78 mm: calcaneal tuberosity) |
| 6 | metatarsals | 11.96 | thin long bone, parallel to 2 others (rays of the foot) |
| 7 | metatarsals | 4.43 | thin long bone, parallel to 2 others (rays of the foot) |
| 8 | patella | 2.46 | small compact bone in contact with the femur (the largest) |
| 9 | phalanges | 2.37 | beyond the metatarsals (digits) |
| 12 | phalanges | 1.44 | beyond the metatarsals (digits) |
| 14 | phalanges | 0.92 | beyond the metatarsals (digits) |
| 24 | fibula | 4.88 | small spot parallel to the tibia on the slices, extended by region growing |
| 25 | talus | 6.28 | tarsal bone with the largest contact with the tibia (tarsocrural joint) |
| 26 | tarsus (other bones) | 4.12 | compact bone of the tarsus (between tibia and metatarsals) |
| 27 | fabellae | 0.52 | small compact bone against the femur (contact 30 mm², c* = 0.47): sesamoid of the gastrocnemius |
| … | 12 unidentified segment(s) | 9.2 | vertebrae, small bones, debris: visible in segmentation.seg.nrrd |

## Files

* `*.stl`: one watertight mesh per bone (scanner coordinates, mm); `tarse.stl` = all the tarsal bones;
* `segmentation.seg.nrrd`: all the labels with their names, to open in 3D Slicer with the DICOM series;
* `apercu_3d.png`, `apercu_coupes.png`: visual check;
* `graines.json` (if present): points named by the user, applied again at each computation;
* `rapport.json`: all the values of this report.

## Landmarks for CORA 3D

* **femur**: no CORA analysis (proximal end cut by the scan field: both joints are needed for the CORA method)
* **tibia**: complete, left limb (analysed as a right limb, by symmetry), 20 landmarks → `cora_tibia.json`, `cora_tibia.png`. Angles: mMPTA 91.2° (normal 94.6 ± 1.8), mMDTA 96.5° (normal 96.1 ± 2.7), valgusTib 7.7° (normal 13.2 ± 3.1), mCaPTA 77.7° (normal 73.2 ± 2.6), mCrDTA 84.5° (normal 86.7 ± 3.2).
