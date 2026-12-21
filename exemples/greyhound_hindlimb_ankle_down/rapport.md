# Bone segmentation: greyhound_hindlimb_ankle_down

*Computed on 2026-12-21 10:59:39 (duration 27.1 s).*

## DICOM series

| Item | Value |
|---|---|
| Study | 20130220 · PELVIS |
| Scanner | GE MEDICAL SYSTEMS LightSpeed Ultra, kernel BONEPLUS, 120 kV |
| Volume | 442 × 512 × 512 voxels (slices × rows × columns) |
| Voxel | 0.625 × 0.268 × 0.268 mm |
| STL system | LPS (mm, scanner coordinates) |

## Exported bones

| File | Bone | Volume (cm³) | Triangles | Watertight | Euler | Refinement (mean, mm) | Deviation ±50 HU (mean / P95, mm) |
|---|---|---|---|---|---|---|---|
| `calcaneus.stl` | calcaneus | 13.934 | 115632 | yes | 2 | -0.27 | 0.12 / 0.50; 0.06 / 0.17 |
| `metatarses.stl` | metatarsals | 23.046 | 150000 | yes | 0 | -0.29 | n/a |
| `phalanges.stl` | phalanges | 10.884 | 150000 | yes | -4 | -0.23 | n/a |
| `talus.stl` | talus | 5.596 | 58964 | yes | 2 | -0.32 | 0.18 / 1.02; 0.04 / 0.15 |
| `tarse.stl` | tarsus (other bones) | 24.033 | 150000 | yes | 0 | -0.28 | 0.14 / 0.60; 0.06 / 0.20 |
| `tibia.stl` | tibia | 21.944 | 143760 | yes | 2 | -0.24 | 0.08 / 0.22; 0.05 / 0.15 |

Euler = 2 for a one-piece bone without hole (topology of a sphere); a group of n bones without hole gives 2n. Refinement: mean displacement of the vertices towards the “half-height” edge (negative = inwards; corrects the bias of a low threshold, see code_source/README.md). Deviation ± 50 HU: mean distance and 95th percentile between the surface at the reference threshold (226 HU) and the surface at 176 HU then 276 HU (BP, hypothesis H2: target < 0.5 mm).

## Identification

| Segment | Name | Volume (cm³) | Reason |
|---|---|---|---|
| 1 | non-bone object | 40.5 | homogeneous inside (1290 HU, 0% of voxels < 600 HU) and without cavity (+0%): phantom or object, not a bone |
| 2 | tibia | 19.39 | large bone above the tarsus (cut by the scan field) |
| 3 | calcaneus | 14.39 | longest tarsal bone (78 mm: calcaneal tuberosity) |
| 4 | metatarsals | 7.23 | thin long bone, parallel to 3 others (rays of the foot) |
| 5 | metatarsals | 6.49 | thin long bone, parallel to 3 others (rays of the foot) |
| 6 | talus | 6.24 | tarsal bone with the largest contact with the tibia (tarsocrural joint) |
| 7 | metatarsals | 4.29 | thin long bone, parallel to 3 others (rays of the foot) |
| 8 | metatarsals | 4.24 | thin long bone, parallel to 3 others (rays of the foot) |
| 9 | tarsus (other bones) | 4.24 | compact bone of the tarsus (between tibia and metatarsals) |
| 10 | phalanges | 3.07 | beyond the metatarsals (digits) |
| 11 | phalanges | 3.0 | beyond the metatarsals (digits) |
| 12 | phalanges | 2.89 | beyond the metatarsals (digits) |
| 13 | phalanges | 2.48 | beyond the metatarsals (digits) |

## Files

* `*.stl`: one watertight mesh per bone (scanner coordinates, mm); `tarse.stl` = all the tarsal bones;
* `segmentation.seg.nrrd`: all the labels with their names, to open in 3D Slicer with the DICOM series;
* `apercu_3d.png`, `apercu_coupes.png`: visual check;
* `graines.json` (if present): points named by the user, applied again at each computation;
* `rapport.json`: all the values of this report.

## Landmarks for CORA 3D

* **tibia**: no CORA analysis (distal end cut by the scan field: both joints are needed for the CORA method)
