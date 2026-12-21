// =============================================================================
// cora_simple.js: computation core of CORA 3D (no graphics, usable with Node)
// -----------------------------------------------------------------------------
// Case: femur or tibia, FRONTAL component (varus / valgus) possibly combined with a
// SAGITTAL component (procurvatum / recurvatum). The distal segment turns by an angle θ
// around an OBLIQUE axis (perpendicular to the bone) through the apex: it is an angular
// deformity in an oblique plane, as in most real patients.
//
// CORA method (Paley 2002), done in 3D then shown in the two radiographic views:
//   1. joint orientation lines (JOL), in the frontal plane AND in the sagittal plane;
//   2. axis of each segment built from its JOLs with the NORMAL orientation (healthy bone);
//   3. CORA = midpoint of the common perpendicular to the two axes, θ = 3D angle between them;
//      projections: frontal component F, sagittal component S, tan²θ = tan²F + tan²S;
//   4. plane of the deformity (orientation φ), transverse bisector, ACA ⊥ to this plane (oblique);
//   5. rule 1: osteotomy at the CORA, hinge on the bisector -> correction without translation;
//   6. prescription for the cutting guide: cutting planes, hinge, reduction pins.
//
// Definitions of the angles (IMAIOS vet-Anatomy; Dismukes 2007 and 2008; Tomlinson 2007; Kara 2018).
// Frame of each bone (RIGHT limb): X lateral, Y proximal, Z caudal (mm).
// Frontal plane = (X, Y), 2D vector [x, y]; sagittal plane = (Z, Y), 2D vector [z, y].
// =============================================================================

export const DEG = 180 / Math.PI;
export const RAD = Math.PI / 180;
export const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
export const smoothstep = (e0, e1, x) => { const t = clamp((x - e0) / (e1 - e0), 0, 1); return t * t * (3 - 2 * t); };

// ----------------------------------------------------------------- 3D vectors --
export const V = {
  add: (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]],
  sub: (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]],
  mul: (a, s) => [a[0] * s, a[1] * s, a[2] * s],
  neg: (a) => [-a[0], -a[1], -a[2]],
  dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
  cross: (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]],
  len: (a) => Math.hypot(a[0], a[1], a[2]),
  dist: (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]),
  norm: (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; },
  mid: (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2],
  // unsigned angle (°) between two directions
  angle: (a, b) => Math.acos(clamp(V.dot(a, b) / ((V.len(a) * V.len(b)) || 1), -1, 1)) * DEG,
  // component of a perpendicular to the unit direction n
  perp: (a, n) => V.sub(a, V.mul(n, V.dot(a, n))),
  // distance from point x to the line (p, d unit vector)
  distLine: (x, p, d) => V.len(V.perp(V.sub(x, p), d)),
};

// ----------------------------------------------------------------- 2D vectors --
export const P2 = {
  add: (a, b) => [a[0] + b[0], a[1] + b[1]],
  sub: (a, b) => [a[0] - b[0], a[1] - b[1]],
  mul: (a, s) => [a[0] * s, a[1] * s],
  neg: (a) => [-a[0], -a[1]],
  dot: (a, b) => a[0] * b[0] + a[1] * b[1],
  len: (a) => Math.hypot(a[0], a[1]),
  dist: (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]),
  norm: (a) => { const l = Math.hypot(a[0], a[1]) || 1; return [a[0] / l, a[1] / l]; },
  mid: (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2],
  perp: (a) => [-a[1], a[0]],                                       // +90° (counterclockwise)
  rot: (a, ang) => { const c = Math.cos(ang), s = Math.sin(ang); return [c * a[0] - s * a[1], s * a[0] + c * a[1]]; },
  // signed angle (rad) to go from a to b, in ]−π, π]; positive = counterclockwise
  ang: (a, b) => Math.atan2(a[0] * b[1] - a[1] * b[0], a[0] * b[0] + a[1] * b[1]),
  // unsigned angle (°) between two directions, in [0, 180]
  angU: (a, b) => Math.acos(clamp((a[0] * b[0] + a[1] * b[1]) / ((Math.hypot(a[0], a[1]) * Math.hypot(b[0], b[1])) || 1), -1, 1)) * DEG,
  // intersection of the lines (p + s·d) and (q + t·e)
  intersect: (p, d, q, e) => { const den = d[0] * e[1] - d[1] * e[0]; if (Math.abs(den) < 1e-12) return null; const w = [q[0] - p[0], q[1] - p[1]]; const s = (w[0] * e[1] - w[1] * e[0]) / den; return [p[0] + s * d[0], p[1] + s * d[1]]; },
  // distance from point x to the line (p, d unit vector)
  distLine: (x, p, d) => Math.abs((x[0] - p[0]) * d[1] - (x[1] - p[1]) * d[0]),
};

// The two radiographic views: orthogonal projection of a 3D point on the plane of the view.
// F (frontal, craniocaudal): [x, y]; S (sagittal, mediolateral): [z, y].
export const VUE = {
  F: { to2: (p) => [p[0], p[1]], nom: 'frontal', normale: [0, 0, 1] },
  S: { to2: (p) => [p[2], p[1]], nom: 'sagittal', normale: [1, 0, 0] },
};

// ------------------------------------------------- 3D rigid transformations --
// T = { R: mat3 (9 numbers, row by row), t: vec3 }:  p -> R p + t
export const M3 = {
  I: () => [1, 0, 0, 0, 1, 0, 0, 0, 1],
  mv: (A, v) => [A[0] * v[0] + A[1] * v[1] + A[2] * v[2], A[3] * v[0] + A[4] * v[1] + A[5] * v[2], A[6] * v[0] + A[7] * v[1] + A[8] * v[2]],
  mul: (A, B) => { const C = new Array(9); for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) C[3 * i + j] = A[3 * i] * B[j] + A[3 * i + 1] * B[3 + j] + A[3 * i + 2] * B[6 + j]; return C; },
  T: (A) => [A[0], A[3], A[6], A[1], A[4], A[7], A[2], A[5], A[8]],
  // rotation by an angle a (rad) around the unit axis n (Rodrigues' formula)
  axisAngle: (n, a) => {
    const [x, y, z] = V.norm(n), c = Math.cos(a), s = Math.sin(a), k = 1 - c;
    return [c + x * x * k, x * y * k - z * s, x * z * k + y * s,
      y * x * k + z * s, c + y * y * k, y * z * k - x * s,
      z * x * k - y * s, z * y * k + x * s, c + z * z * k];
  },
};
export const RT = {
  I: () => ({ R: M3.I(), t: [0, 0, 0] }),
  apply: (T, p) => V.add(M3.mv(T.R, p), T.t),
  // rotation by an angle a (rad) around the line (c, n)
  aboutAxis: (c, n, a) => { const R = M3.axisAngle(n, a); return { R, t: V.sub(c, M3.mv(R, c)) }; },
  compose: (A, B) => ({ R: M3.mul(A.R, B.R), t: V.add(M3.mv(A.R, B.t), A.t) }),   // A ∘ B
  inv: (T) => { const Rt = M3.T(T.R); return { R: Rt, t: V.neg(M3.mv(Rt, T.t)) }; },
  toMat4: (T) => { const R = T.R; return [R[0], R[3], R[6], 0, R[1], R[4], R[7], 0, R[2], R[5], R[8], 0, T.t[0], T.t[1], T.t[2], 1]; },
  toRows4: (T) => [[T.R[0], T.R[1], T.R[2], T.t[0]], [T.R[3], T.R[4], T.R[5], T.t[1]], [T.R[6], T.R[7], T.R[8], T.t[2]], [0, 0, 0, 1]],
};

// ------------------------------------------------------------------ the cases --
export const OS = ['femur', 'tibia', 'radius', 'humerus'];
export const FRONTAL = ['varus', 'valgus'];
export const SAGITTAL = ['none', 'procurvatum', 'recurvatum'];
// The RADIUS (front limb; segmented bone or synthetic bone) follows the logic of the tibia: two joints with
// mediolateral and craniocaudal joint lines, a thin parallel neighbouring bone (the ulna, like the fibula), two
// styloid processes (like the malleoli). Its landmarks also receive the names of those of the tibia (modeleReel), so
// that everything in common (joint frames, pins, guide…) is shared; its axes (axesRadius), its angles
// (mesurerRadius) and its normal values are its own.
// The HUMERUS (front limb, synthetic bone; segmented bone: landmarks of step 6 to come) also follows the logic of the
// tibia: mechanical axis from the centre of the head to the centre of the condyle, two joints with joint lines in the
// front and side views; angles mMPHA, mLDHA (front), mCaPHA, mCrDHA (side) (Wood et al. 2014). Its landmarks (hum_*) also
// receive the names of their tibial equivalents (ALIAS_HUMERUS).
export const commeTibia = (bone) => bone === 'tibia' || bone === 'radius' || bone === 'humerus';
export const NOM_OS = { femur: 'Femur', tibia: 'Tibia', radius: 'Radius', humerus: 'Humerus' };
export function casDe(id) {
  const [bone, frontal, sagittal = 'none'] = id.split('-');
  const titre = `${NOM_OS[bone]} ${frontal}${sagittal === 'none' ? '' : ' + ' + sagittal}`;
  return { id: `${bone}-${frontal}-${sagittal}`, bone, frontal, sagittal, titre, pur: sagittal === 'none' };
}
export const CAS = OS.flatMap((b) => FRONTAL.flatMap((f) => SAGITTAL.map((s) => casDe(`${b}-${f}-${s}`))));

// thetaF / thetaS: amplitudes imposed (°) in the frontal / sagittal plane (PROJECTED angles, as on
// the radiographs); niveau: position of the apex as a fraction of the length from the proximal end;
// largeur: transition zone of the bend (mm). Ranges of niveau: the apex must stay away from the
// landmarks used by the method (otherwise they would be deformed themselves).
export const REGLAGES = {
  femur: { thetaF: 15, thetaS: 10, niveau: 0.72, largeur: 14, niveaux: [0.62, 0.82], thetasF: [5, 30], thetasS: [3, 25] },
  tibia: { thetaF: 15, thetaS: 10, niveau: 0.60, largeur: 12, niveaux: [0.25, 0.85], thetasF: [5, 30], thetasS: [3, 25] },
  // radius: apex at least 9.5 mm from the levels 40, 50, 60, 75 and 80 % (midpoints of the shaft that carry its axes)
  radius: { thetaF: 15, thetaS: 10, niveau: 0.65, largeur: 12, niveaux: [0.45, 0.85], thetasF: [5, 30], thetasS: [3, 25] },
  humerus: { thetaF: 15, thetaS: 10, niveau: 0.55, largeur: 12, niveaux: [0.30, 0.75], thetasF: [5, 30], thetasS: [3, 25] },
};
// Clinical presets (synthetic bone; test deformity of a segmented bone): typical deformities of the canine limb,
// with their context and, when it exists, the published treatment. F, S: projected angles (°); niveau: apex as a fraction
// of the length from proximal; torsion of the distal segment (°, + external).
export const PRESETS_DEFORMITE = [
  { id: 'tib-valgus-prox', os: 'tibia', titre: 'Tibia: proximal valgus (high mMPTA)', frontal: 'valgus', sagittal: 'none', thetaF: 12, thetaS: 0, niveau: 0.27, torsion: 0,
    contexte: 'Proximal valgus of the tibia, often associated with cranial cruciate ligament rupture. Published treatment: TPLO + medial closing wedge (Vezzoni L 2020: mMPTA 101° → 92.8°).', ref: 'vezzoni20' },
  { id: 'tib-varus-prox', os: 'tibia', titre: 'Tibia: proximal varus', frontal: 'varus', sagittal: 'none', thetaF: 10, thetaS: 0, niveau: 0.30, torsion: 0,
    contexte: 'Varus of the proximal metaphysis; tibial plateau tilted medially.' },
  { id: 'tib-pes-varus', os: 'tibia', titre: 'Tibia: pes varus of the Dachshund (distal varus + internal torsion)', frontal: 'varus', sagittal: 'none', thetaF: 22, thetaS: 0, niveau: 0.82, torsion: -15,
    contexte: 'Premature closure of the lateral part of the distal physis: distal varus, often with internal torsion. Published treatment: medial opening wedge at the CORA, lateral cortex kept as the hinge (Petazzoni 2012); printed guides (Bright 2024).', ref: 'petazzoni' },
  { id: 'tib-valgus-dist', os: 'tibia', titre: 'Tibia: distal valgus', frontal: 'valgus', sagittal: 'none', thetaF: 14, thetaS: 0, niveau: 0.80, torsion: 0,
    contexte: 'Valgus of the distal tibia (malunion or growth disturbance).' },
  { id: 'tib-recurvatum', os: 'tibia', titre: 'Tibia: diaphyseal recurvatum (malunion)', frontal: 'varus', sagittal: 'recurvatum', thetaF: 0, thetaS: 15, niveau: 0.50, torsion: 0,
    contexte: 'Pure angulation in the sagittal plane (caudal apex): the wedge face is cranial or caudal, outside the usual approaches; the guide sits on the closest medial face (complete osteotomy).' },
  { id: 'tib-procurvatum', os: 'tibia', titre: 'Tibia: procurvatum', frontal: 'varus', sagittal: 'procurvatum', thetaF: 0, thetaS: 12, niveau: 0.55, torsion: 0,
    contexte: 'Pure angulation in the sagittal plane (cranial apex).' },
  { id: 'tib-varus-procurvatum', os: 'tibia', titre: 'Tibia: varus + procurvatum (oblique plane)', frontal: 'varus', sagittal: 'procurvatum', thetaF: 15, thetaS: 10, niveau: 0.60, torsion: 0,
    contexte: 'A single angulation in an oblique plane: a single oblique wedge corrects both components.' },
  { id: 'tib-varus-recurvatum', os: 'tibia', titre: 'Tibia: varus + recurvatum (oblique plane)', frontal: 'varus', sagittal: 'recurvatum', thetaF: 15, thetaS: 10, niveau: 0.60, torsion: 0,
    contexte: 'Caudolateral convexity: the closing wedge would have to be removed through the caudolateral face (fibula, outside the approaches); the medial opening wedge can be done.' },
  { id: 'tib-valgus-recurvatum', os: 'tibia', titre: 'Tibia: valgus + recurvatum', frontal: 'valgus', sagittal: 'recurvatum', thetaF: 12, thetaS: 12, niveau: 0.45, torsion: 0,
    contexte: 'Caudomedial convexity: closing wedge removed through the medial face.' },
  { id: 'tib-torsion-externe', os: 'tibia', titre: 'Tibia: mild valgus + external torsion', frontal: 'valgus', sagittal: 'none', thetaF: 8, thetaS: 0, niveau: 0.50, torsion: 25,
    contexte: 'External torsion of the distal segment: the correction adds a derotation, the osteotomy becomes complete.' },
  { id: 'tib-grand-varus', os: 'tibia', titre: 'Tibia: large deformity (varus 28° + recurvatum 15°)', frontal: 'varus', sagittal: 'recurvatum', thetaF: 28, thetaS: 15, niveau: 0.65, torsion: 0,
    contexte: 'Large correction: the opening becomes large (graft), the closing clearly shortens the bone.' },
  { id: 'fem-varus-distal', os: 'femur', titre: 'Femur: distal varus (medial patellar luxation)', frontal: 'varus', sagittal: 'none', thetaF: 14, thetaS: 0, niveau: 0.78, torsion: 0,
    contexte: 'Varus of the distal femur associated with medial patellar luxation. Published treatment: lateral closing wedge (Brower 2017: aLDFA 107.6° → 94.1°); printed guides (Hall 2019).', ref: 'brower' },
  { id: 'fem-valgus-distal', os: 'femur', titre: 'Femur: distal valgus (lateral patellar luxation)', frontal: 'valgus', sagittal: 'none', thetaF: 10, thetaS: 0, niveau: 0.78, torsion: 0,
    contexte: 'Valgus of the distal femur (large breeds), associated with lateral patellar luxation; medial closing wedge, or hemiepiphysiodesis in young dogs (Vezzoni L 2022).', ref: 'vezzoni22' },
  { id: 'fem-varus-torsion', os: 'femur', titre: 'Femur: distal varus + external torsion', frontal: 'varus', sagittal: 'none', thetaF: 12, thetaS: 0, niveau: 0.75, torsion: 15,
    contexte: 'Distal varus with torsion of the distal segment: angular correction + derotation (complete osteotomy).' },
  { id: 'fem-procurvatum', os: 'femur', titre: 'Femur: distal procurvatum', frontal: 'varus', sagittal: 'procurvatum', thetaF: 0, thetaS: 12, niveau: 0.72, torsion: 0,
    contexte: 'Pure angulation in the sagittal plane: the wedge face is cranial or caudal (excluded: quadriceps, sciatic nerve).' },
  { id: 'fem-recurvatum', os: 'femur', titre: 'Femur: recurvatum (malunion)', frontal: 'varus', sagittal: 'recurvatum', thetaF: 0, thetaS: 15, niveau: 0.70, torsion: 0,
    contexte: 'Malunion in recurvatum.' },
  { id: 'fem-varus-procurvatum', os: 'femur', titre: 'Femur: varus + procurvatum (oblique plane)', frontal: 'varus', sagittal: 'procurvatum', thetaF: 12, thetaS: 10, niveau: 0.75, torsion: 0,
    contexte: 'A single oblique angulation in the distal femur.' },
  // front limb (synthetic bone): growth deformities of the forearm and of the humerus. Radius: apex at least 9.5 mm
  // from the levels 40, 50, 60, 75 and 80 % (midpoints of the shaft that carry its axes, measured again after the correction)
  { id: 'rad-valgus-procurv-ext', os: 'radius', titre: 'Radius: valgus + procurvatum + external torsion (closure of the distal ulnar physis)', frontal: 'valgus', sagittal: 'procurvatum', thetaF: 15, thetaS: 15, niveau: 0.70, torsion: 15,
    contexte: 'Most common growth deformity of the forearm: the distal physis of the ulna closes too early, the ulna holds back the radius, which bows (valgus, excessive procurvatum) and turns outwards. Published treatment: osteotomy of the radius at the CORA and of the ulna, printed guides (Fox 2006; Carwardine 2021).', ref: 'fox06' },
  { id: 'rad-valgus-dist', os: 'radius', titre: 'Radius: distal valgus', frontal: 'valgus', sagittal: 'none', thetaF: 14, thetaS: 0, niveau: 0.85, torsion: 0,
    contexte: 'Valgus of the distal radius (malunion or growth disturbance); ulna cut in addition to the radius.' },
  { id: 'rad-varus-dist', os: 'radius', titre: 'Radius: distal varus (closure of the distal radial physis, medial part)', frontal: 'varus', sagittal: 'none', thetaF: 12, thetaS: 0, niveau: 0.85, torsion: 0,
    contexte: 'Asymmetric closure of the distal physis of the radius: the carpus drifts medially.' },
  { id: 'rad-procurvatum', os: 'radius', titre: 'Radius: excessive procurvatum', frontal: 'valgus', sagittal: 'procurvatum', thetaF: 0, thetaS: 15, niveau: 0.65, torsion: 0,
    contexte: 'Excessive cranial bowing of the shaft (the normal radius is already bowed cranially: only the excess is corrected).' },
  { id: 'rad-cal-vicieux', os: 'radius', titre: 'Radius: diaphyseal malunion (varus + recurvatum)', frontal: 'varus', sagittal: 'recurvatum', thetaF: 12, thetaS: 10, niveau: 0.55, torsion: 0,
    contexte: 'Forearm fracture healed in a wrong position, common in small breeds.' },
  { id: 'rad-grand', os: 'radius', titre: 'Radius: large deformity (valgus 25° + procurvatum 15° + external torsion 20°)', frontal: 'valgus', sagittal: 'procurvatum', thetaF: 25, thetaS: 15, niveau: 0.70, torsion: 20,
    contexte: 'Severe forearm deformity: angular correction + derotation (complete osteotomy).' },
  { id: 'hum-varus', os: 'humerus', titre: 'Humerus: proximal varus (small breeds)', frontal: 'varus', sagittal: 'none', thetaF: 15, thetaS: 0, niveau: 0.35, torsion: 0,
    contexte: 'Humerus varus of small breeds (disorder of the proximal physis): head and shaft tilted medially.' },
  { id: 'hum-valgus-dist', os: 'humerus', titre: 'Humerus: distal valgus', frontal: 'valgus', sagittal: 'none', thetaF: 12, thetaS: 0, niveau: 0.72, torsion: 0,
    contexte: 'Valgus of the distal humerus (supracondylar malunion).' },
  { id: 'hum-cal-vicieux', os: 'humerus', titre: 'Humerus: diaphyseal malunion (varus + procurvatum)', frontal: 'varus', sagittal: 'procurvatum', thetaF: 12, thetaS: 10, niveau: 0.55, torsion: 0,
    contexte: 'Fracture of the humeral shaft healed in a wrong position; lateral approach: beware of the radial nerve.' },
  { id: 'hum-torsion', os: 'humerus', titre: 'Humerus: varus + internal torsion', frontal: 'varus', sagittal: 'none', thetaF: 10, thetaS: 0, niveau: 0.5, torsion: -15,
    contexte: 'Angulation and torsion of the distal segment: angular correction + derotation (complete osteotomy).' },
];
export const CHARNIERE_RETRAIT = 2;     // mm: the hinge stays 2 mm inside the cortex
// Instrumentation of the guide: same values as v2 (Planificateur_CORA_3Dv2/code_source/parametres.py)
export const INSTRUMENT = {
  lame: 0.6, jeuFente: 0.2,             // mm: thickness of the blade (BP: 0.5 to 1 mm) and clearance of the slot
  broche: 1.6, jeuBroche: 0.2,          // mm: Kirschner pin and clearance of the sleeve
  facteurBroches: 1.2,                  // preferred pin-cut distance = 1.2 × local width of the bone (if there is room)
  ecartBroches: 10,                     // mm: spacing of the two pins of a fragment (preferred, or imposed in manual mode)
  ecartMode: 0,                         // spacing: 0 = automatic (optimised), 1 = imposed (ecartBroches), the same for the 2 pairs
  ecartBrochesMin: 6.5,                 // mm: minimum spacing (sleeves Ø 5.8 mm side by side) for a short fragment
  paroi: 2.0,                           // mm: walls of the sleeves and slot towers of the guide (etape7_guide.py)
  jeuGuide: 0.3, coque: 3.0, guidage: 10.0,   // mm: bone-guide clearance, thickness of the shell, guidance height (parametres.py)
  // zone left free for the plate (option): length 0 = no reserved zone
  plaqueLongueur: 0, plaqueLargeur: 8, plaqueEpaisseur: 4,
  // screws of the surgeon's plate (option; 0 screws = not taken into account): number of screws on each side of the cut,
  // distance between two neighbouring screws, distance between the two screws on either side of the cut, diameter, minimum
  // bone to keep between a pin and a screw
  visParFragment: 0, pasVis: 12, espaceCentralVis: 12, diametreVis: 2.7, margeVis: 1.5,
};
// radius of a sleeve, half-thickness of a slot tower: a pin stays at their sum + 0.5 mm from each cutting plane
export let RAYON_MANCHON = (INSTRUMENT.broche + INSTRUMENT.jeuBroche) / 2 + INSTRUMENT.paroi;
export let DEMI_TOUR = (INSTRUMENT.lame + INSTRUMENT.jeuFente) / 2 + INSTRUMENT.paroi;
// GENERIC guide: its design dimensions are parameters (keys of prescription.parametres_guide, read by
// etape7_guide.py; same default values as parametres.py). Those marked “inst” are also used by the planning
// (placement of the pins, slot towers in the path of the blade); those marked “plan” are only used by it.
// The dimensions that depend on the bone (length of the slots, height of the towers, position of the pins, extent of the
// shell…) follow from them for each scan.
export const PARAMS_GUIDE = [
  { cle: 'jeu_mm', sym: 'j', nom: 'Clearance between the bone and the shell', def: 0.3, min: 0.1, max: 1.0, pas: 0.05, unite: 'mm', groupe: 'Shell', inst: 'jeuGuide' },
  { cle: 'epaisseur_coque_mm', sym: 'e', nom: 'Shell thickness', def: 3.0, min: 1.5, max: 6, pas: 0.5, unite: 'mm', groupe: 'Shell', inst: 'coque' },
  { cle: 'secteur_deg', sym: 'α', nom: 'Half-opening of the shell around the bearing face', def: 75, min: 30, max: 120, pas: 5, unite: '°', groupe: 'Shell' },
  { cle: 'marge_mm', sym: 'm', nom: 'Shell beyond the outermost pins', def: 8, min: 3, max: 25, pas: 1, unite: 'mm', groupe: 'Shell' },
  { cle: 'depouille_deg', sym: 'δ', nom: 'Draft (fitting and removal without undercut)', def: 5, min: 1, max: 15, pas: 1, unite: '°', groupe: 'Shell' },
  { cle: 'conge_mm', sym: 'r', nom: 'Fillet radius', def: 0.8, min: 0, max: 2, pas: 0.1, unite: 'mm', groupe: 'Shell' },
  { cle: 'epaisseur_min_mm', sym: 'emin', nom: 'Minimum printable thickness', def: 1.2, min: 0.6, max: 3, pas: 0.1, unite: 'mm', groupe: 'Shell' },
  { cle: 'guidage_mm', sym: 'g', nom: 'Minimum guiding height above the shell (towers, sleeves)', def: 10, min: 4, max: 25, pas: 1, unite: 'mm', groupe: 'Slots and sleeves', inst: 'guidage' },
  { cle: 'paroi_mm', sym: 'p', nom: 'Wall of the towers and sleeves', def: 2, min: 1.2, max: 4, pas: 0.1, unite: 'mm', groupe: 'Slots and sleeves', inst: 'paroi' },
  { cle: 'lame_mm', sym: 's', nom: 'Saw blade thickness', def: 0.6, min: 0.3, max: 1.5, pas: 0.05, unite: 'mm', groupe: 'Slots and sleeves', inst: 'lame' },
  { cle: 'jeu_fente_mm', sym: 'js', nom: 'Slot clearance', def: 0.2, min: 0.05, max: 0.6, pas: 0.05, unite: 'mm', groupe: 'Slots and sleeves', inst: 'jeuFente' },
  { cle: 'broche_mm', sym: 'Øb', nom: 'Pin diameter', def: 1.6, min: 1, max: 3.2, pas: 0.1, unite: 'mm', groupe: 'Slots and sleeves', inst: 'broche' },
  { cle: 'jeu_broche_mm', sym: 'jb', nom: 'Sleeve clearance', def: 0.2, min: 0.05, max: 0.6, pas: 0.05, unite: 'mm', groupe: 'Slots and sleeves', inst: 'jeuBroche' },
  { cle: 'pont_mm', sym: 'hp', nom: 'Height of the breakable bridges', def: 5, min: 2, max: 10, pas: 0.5, unite: 'mm', groupe: 'Slots and sleeves' },
  { cle: 'chanfrein_mm', sym: 'c', nom: 'Entry chamfers (slots, sleeves)', def: 0.5, min: 0, max: 1.5, pas: 0.1, unite: 'mm', groupe: 'Slots and sleeves' },
  { cle: 'ecart_broches_mode', sym: 'me', nom: 'Pin spacing: automatic (optimised, plate screws included) or imposed (value eb below)', def: 0, min: 0, max: 1, pas: 1, unite: '', groupe: 'Pins (planning)', plan: true, inst: 'ecartMode',
    // short texts: the drop-down list must fit in the column of the values (narrow panel)
    choix: ['automatic', 'imposed'] },
  { cle: 'ecart_broches_mm', sym: 'eb', nom: 'Spacing of the two pins of a fragment (imposed, or preferred in automatic mode; the same for both pairs)', def: 10, min: 6.5, max: 20, pas: 0.5, unite: 'mm', groupe: 'Pins (planning)', plan: true, inst: 'ecartBroches' },
  { cle: 'facteur_distance_broches', sym: 'kd', nom: 'Preferred pin-to-cut distance (× bone width)', def: 1.2, min: 0.5, max: 3, pas: 0.1, unite: '×', groupe: 'Pins (planning)', plan: true, inst: 'facteurBroches' },
  { cle: 'jeu_voisin_mm', sym: 'jv', nom: 'Minimum distance to the neighbouring bones', def: 1, min: 0.5, max: 4, pas: 0.5, unite: 'mm', groupe: 'Neighbours and cartilage' },
  { cle: 'marge_cartilage_mm', sym: 'mc', nom: 'Extra distance between the shell and the cartilage', def: 1, min: 0.5, max: 5, pas: 0.5, unite: 'mm', groupe: 'Neighbours and cartilage' },
  { cle: 'reduction_ecart_mm', sym: 'er', nom: 'Reduction guide: distance from the bar to the bone', def: 4, min: 2, max: 15, pas: 0.5, unite: 'mm', groupe: 'Reduction guide' },
  { cle: 'reduction_manchon_mm', sym: 'lr', nom: 'Reduction guide: sleeve length', def: 12, min: 6, max: 25, pas: 1, unite: 'mm', groupe: 'Reduction guide' },
  { cle: 'reduction_barre_mm', sym: 'tb', nom: 'Reduction guide: bar thickness', def: 6, min: 3, max: 12, pas: 0.5, unite: 'mm', groupe: 'Reduction guide' },
  // plate placed with the reduction guide in place (option): the pins and sleeves stay outside the zone of the plate,
  // the bar of the reduction guide passes above it (step 7, from prescription.plaque); 0 = no reserved zone
  { cle: 'plaque_longueur_mm', sym: 'Lp', nom: 'Plate zone: length (0 = no zone reserved)', def: 0, min: 0, max: 160, pas: 2, unite: 'mm', groupe: 'Plate (applied with the reduction guide in place)', plan: true, inst: 'plaqueLongueur' },
  { cle: 'plaque_largeur_mm', sym: 'lp', nom: 'Plate zone: width', def: 8, min: 4, max: 16, pas: 0.5, unite: 'mm', groupe: 'Plate (applied with the reduction guide in place)', plan: true, inst: 'plaqueLargeur' },
  // screws of the surgeon's plate: the pins pass between them, in the bone, whatever the position of the plate
  // around the bone (including exactly over the reduction guide)
  { cle: 'vis_par_fragment', sym: 'nv', nom: 'Plate screws: number on each side of the cut (0 = not taken into account)', def: 0, min: 0, max: 8, pas: 1, unite: 'screws', groupe: 'Plate screws (option)', plan: true, inst: 'visParFragment' },
  { cle: 'vis_pas_mm', sym: 'pv', nom: 'Plate screws: distance between two neighbouring screws (hole spacing)', def: 12, min: 4, max: 40, pas: 0.5, unite: 'mm', groupe: 'Plate screws (option)', plan: true, inst: 'pasVis' },
  { cle: 'vis_espace_central_mm', sym: 'cv', nom: 'Plate screws: distance between the two screws on either side of the cut', def: 12, min: 4, max: 80, pas: 0.5, unite: 'mm', groupe: 'Plate screws (option)', plan: true, inst: 'espaceCentralVis' },
  { cle: 'vis_diametre_mm', sym: 'Øv', nom: 'Plate screws: diameter', def: 2.7, min: 1.5, max: 5, pas: 0.1, unite: 'mm', groupe: 'Plate screws (option)', plan: true, inst: 'diametreVis' },
  { cle: 'vis_marge_mm', sym: 'mv', nom: 'Minimum bone between a pin and a screw', def: 1.5, min: 0.5, max: 5, pas: 0.5, unite: 'mm', groupe: 'Plate screws (option)', plan: true, inst: 'margeVis' },
  { cle: 'plaque_epaisseur_mm', sym: 'ep', nom: 'Plate zone: thickness reserved above the bone', def: 4, min: 1.5, max: 8, pas: 0.5, unite: 'mm', groupe: 'Plate (applied with the reduction guide in place)', plan: true, inst: 'plaqueEpaisseur' },
];
const INSTRUMENT_DEFAUT = { ...INSTRUMENT };
// Applies (for one planning) the chosen dimensions of the generic guide that matter for the planning;
// the other values go back to their default. Values limited as in etape7_guide.py.
export function appliquerInstrument(pg = {}) {
  Object.assign(INSTRUMENT, INSTRUMENT_DEFAUT);
  for (const p of PARAMS_GUIDE) {
    const x = pg ? pg[p.cle] : undefined;
    if (p.inst && Number.isFinite(x)) INSTRUMENT[p.inst] = clamp(x, p.min, p.max);
  }
  RAYON_MANCHON = (INSTRUMENT.broche + INSTRUMENT.jeuBroche) / 2 + INSTRUMENT.paroi;
  DEMI_TOUR = (INSTRUMENT.lame + INSTRUMENT.jeuFente) / 2 + INSTRUMENT.paroi;
}

// Published values (shown for comparison; the method uses the values of the healthy bone of the model,
// which plays the role of the healthy contralateral limb). sd: standard deviation.
export const LITTERATURE = {
  tibia: {
    mMPTA: { m: 93.3, sd: 1.8, src: 'Dismukes et al. 2007, radiography' },
    mMDTA: { m: 96.0, sd: 2.7, src: 'Dismukes et al. 2007, radiography' },
    valgusTib: { m: 11.8, sd: 3.1, src: 'Newman & Voss 2017, CT, Staffordshire Bull Terrier (cited by IMAIOS)' },
    mCaPTA: { m: 63.6, sd: 3.9, src: 'Dismukes et al. 2008, sagittal radiography' },
    mCrDTA: { m: 81.6, sd: 3.2, src: 'Dismukes et al. 2008, sagittal radiography' },
  },
  femur: {
    aLPFA: { m: 103, sd: 6.4, src: 'Tomlinson et al. 2007, Labrador' },
    aLDFA: { m: 97, sd: 3.2, src: 'Tomlinson et al. 2007, Labrador' },
    varusFem: { m: 9.4, sd: 2.3, src: 'IMAIOS, medium to large breeds, radiography' },
    // Kara 2018: 95 % CI of the mean 89.1 to 91.9° on 75 femurs (3D-CT); deduced standard deviation: 1.43·√75/1.96 ≈ 6.3°
    aCdDFA: { m: 90.5, sd: 6.3, src: 'Kara et al. 2018, 3D-CT (“CDFA”, definition not identical)' },
  },
  // radius: normal bowing (Duncan 2022); joint angles: Beagle of Kwon 2022 (the breed comes from step 6,
  // cora_<radius>.json, and can be changed in the CORA tab: RACES_RADIUS)
  radius: {
    procurvatum: { m: 16.79, sd: 4.13, src: 'Duncan et al. 2022, small non-chondrodystrophic dogs (Knapp 2016: 8 to 35°)' },
    angulation_frontale: { m: 4.75, sd: 2.46, src: 'Duncan et al. 2022 (Knapp 2016: 0 to 8°); sign taken as valgus' },
    MPRA: { m: 74.82, sd: 1.87, src: 'Kwon et al. 2022, Beagle' },
    LDRA: { m: 86.98, sd: 1.58, src: 'Kwon et al. 2022, Beagle' },
    CrPRA: { m: 84.39, sd: 4.30, src: 'Kwon et al. 2022, Beagle' },
    CdDRA: { m: 75.62, sd: 3.87, src: 'Kwon et al. 2022, Beagle' },
  },
  // humerus: mechanical axis (centre of the head -> centre of the condyle)
  humerus: {
    mMPHA: { m: 83.74, sd: 3.95, src: 'CT study of the Shih Tzu (J. Vet. Clin.); no large-breed value retained' },
    mLDHA: { m: 86.92, sd: 1.24, src: 'Wood et al. 2014, large breeds (from the abstract)' },
    mCaPHA: { m: 43.28, sd: 5.44, src: 'Wood et al. 2014, large breeds (from the abstract)' },
    mCrDHA: { m: 71.86, sd: 3.97, src: 'Wood et al. 2014 (Smith et al. 2017: 72.9 ± 7.8)' },
  },
};
// Normal joint angles of the radius by breed (Kwon et al. 2022, radiographs of healthy dogs): [mean, standard deviation],
// same values as etape6_reperes.NORMALES_RADIUS. Their proximal line in the front view goes from the lateral edge of the
// radial head to the medial coronoid process of the ulna (here: from one edge of the radial head to the other): close definitions.
export const RACES_RADIUS = {
  'Welsh Corgi': { CrPRA: [77.62, 5.09], CdDRA: [59.90, 4.44], MPRA: [70.53, 5.19], LDRA: [77.63, 4.12] },
  'Dachshund': { CrPRA: [75.69, 4.56], CdDRA: [64.79, 4.43], MPRA: [70.96, 4.49], LDRA: [76.69, 5.37] },
  'Pekingese': { CrPRA: [86.52, 4.13], CdDRA: [66.53, 3.59], MPRA: [61.97, 5.30], LDRA: [82.95, 3.59] },
  'Maltese': { CrPRA: [86.12, 4.65], CdDRA: [77.59, 4.72], MPRA: [73.51, 4.83], LDRA: [87.24, 5.81] },
  'Poodle': { CrPRA: [88.13, 3.91], CdDRA: [71.11, 3.80], MPRA: [77.91, 3.44], LDRA: [89.60, 2.03] },
  'Beagle': { CrPRA: [84.39, 4.30], CdDRA: [75.62, 3.87], MPRA: [74.82, 1.87], LDRA: [86.98, 1.58] },
};
export const CLES = {
  tibia: { F: ['mMPTA', 'mMDTA', 'valgusTib'], S: ['mCaPTA', 'mCrDTA'] },
  femur: { F: ['aLPFA', 'aLDFA', 'varusFem'], S: ['aCdDFA'] },
  radius: { F: ['MPRA', 'LDRA', 'angulation_frontale'], S: ['CrPRA', 'CdDRA', 'procurvatum'] },
  humerus: { F: ['mMPHA', 'mLDHA'], S: ['mCaPHA', 'mCrDHA'] },
};

// ------------------------------------------------------- bone model (access) --
// model = { meta (bones_pack.json), bones: { femur|tibia|fibula: { pos: Float32Array, idx: Uint32Array } } }
export function axisInfo(meta, bone) {
  const cl = meta.centerline[bone].filter((r, i, a) => i === 0 || r[0] > a[i - 1][0]);
  const centerAt = (y) => {
    if (y <= cl[0][0]) return [cl[0][1], y, cl[0][2]];
    for (let i = 1; i < cl.length; i++) if (y <= cl[i][0]) {
      const t = (y - cl[i - 1][0]) / (cl[i][0] - cl[i - 1][0]);
      return [cl[i - 1][1] + t * (cl[i][1] - cl[i - 1][1]), y, cl[i - 1][2] + t * (cl[i][2] - cl[i - 1][2])];
    }
    const l = cl[cl.length - 1]; return [l[1], y, l[2]];
  };
  return { ...meta.axis[bone], centerAt };
}
export function landmarks(meta, bone) {
  const L = {};
  for (const [k, v] of Object.entries(meta.landmarks[bone])) L[k] = [...v];
  if (bone === 'tibia') for (const [k, v] of Object.entries(meta.landmarks.fibula)) L[k] = [...v];
  // front limb (synthetic bone): landmarks of the ulna with those of the radius, then names of the tibial equivalents
  if (bone === 'radius' && meta.landmarks.ulna) for (const [k, v] of Object.entries(meta.landmarks.ulna)) L[k] = [...v];
  const alias = bone === 'radius' ? ALIAS_RADIUS : bone === 'humerus' ? ALIAS_HUMERUS : null;
  if (alias) for (const [a, k] of Object.entries(alias)) if (L[k] && !L[a]) L[a] = [...L[k]];
  // femur: middle of the caudal points of the condyles (caudal end of the distal sagittal JOL)
  if (bone === 'femur') L.caud_mid = V.mid(L.cond_med_caud, L.cond_lat_caud);
  return L;
}
export const BONE_MESHES = { femur: ['femur'], tibia: ['tibia', 'fibula'], radius: ['radius', 'ulna'], humerus: ['humerus'] };
// meshes really present (a segmented bone may have no fibula)
export const meshesOf = (model, bone) => BONE_MESHES[bone].filter((n) => model.bones[n]);

// ------------------------------------------- segmented bone (CT) -> same form as the model --
// json: cora_<bone>.json written by etape6_reperes.py (frame X lateral, Y proximal, Z caudal; left limb
// mirrored); maillages: { tibia|femur|fibula: { pos: Float32Array, idx: Uint32Array } } in this same frame.
// The result has the form of the synthetic model (meta + bones): the whole planning works as it is.
// Radius: landmarks of etape6_reperes.py, copied under the name of their tibial equivalent (same role in the method).
export const ALIAS_RADIUS = {
  eminence: 'rad_prox_center', distal_center: 'rad_dist_center',               // joint centres (mechanical axis)
  plat_med: 'rad_head_med', plat_lat: 'rad_head_lat', plat_cran: 'rad_head_cran', plat_caud: 'rad_head_caud',   // radial head
  groove_med: 'rad_dist_med', groove_lat: 'rad_dist_lat', dist_cran: 'rad_dist_cran', dist_caud: 'rad_dist_caud', // carpal surface
  mall_med: 'rad_styloid', mall_lat: 'uln_styloid',                             // styloid processes (like the malleoli)
  caud_med: 'rad_prox_ml_med', caud_lat: 'rad_prox_ml_lat',                     // proximal transverse axis (torsion)
  ant_med: 'rad_dist_ml_med', ant_lat: 'rad_dist_ml_lat',                       // distal transverse axis (torsion)
  tib_shaft_prox: 'rad_shaft_25', tib_shaft_dist: 'rad_shaft_75',
};
// Humerus: landmarks hum_* (synthetic bone, generate_bones.py), under the name of their tibial equivalent
export const ALIAS_HUMERUS = {
  eminence: 'hum_head_center', distal_center: 'hum_dist_center',                // centre of the head, centre of the condyle
  plat_med: 'hum_head_med', plat_lat: 'hum_head_lat', plat_cran: 'hum_head_cran', plat_caud: 'hum_head_caud',
  groove_med: 'hum_dist_med', groove_lat: 'hum_dist_lat', dist_cran: 'hum_dist_cran', dist_caud: 'hum_dist_caud',
  mall_med: 'hum_epi_med', mall_lat: 'hum_epi_lat',                             // epicondyles (distal transverse axis)
  caud_med: 'hum_prox_ml_med', caud_lat: 'hum_prox_ml_lat',                     // lesser -> greater tubercle
  ant_med: 'hum_cond_med', ant_lat: 'hum_cond_lat',                             // axis of the condyle
  tib_shaft_prox: 'hum_shaft_25', tib_shaft_dist: 'hum_shaft_75',
};
// Landmarks without which a radius cannot be planned (own frames of the elbow and carpus, axes of the shaft):
// a cora_radius_*.json older than these landmarks must be made again by step 6.
export const REPERES_RADIUS = ['rad_prox_center', 'rad_dist_center', 'rad_head_med', 'rad_head_lat', 'rad_head_cran', 'rad_head_caud',
  'rad_dist_med', 'rad_dist_lat', 'rad_dist_cran', 'rad_dist_caud', 'rad_prox_ml_med', 'rad_prox_ml_lat', 'rad_dist_ml_med',
  'rad_dist_ml_lat', 'rad_shaft_20', 'rad_shaft_25', 'rad_shaft_40', 'rad_shaft_60', 'rad_shaft_75', 'rad_shaft_80'];
export function modeleReel(json, maillages) {
  const bone = json.os;
  if (bone === 'radius') {
    const manquants = REPERES_RADIUS.filter((k) => !json.reperes[k]);
    if (manquants.length) throw new Error(`landmarks of the radius missing (${manquants.join(', ')}): file from an old version, run the landmark computation again (program, step 6) on this series`);
  }
  const L = Object.fromEntries(Object.entries(json.reperes).map(([k, p]) => [k, [...p]]));
  if (bone === 'radius') for (const [a, k] of Object.entries(ALIAS_RADIUS)) if (L[k] && !L[a]) L[a] = [...L[k]];
  const meta = {
    axis: { [bone]: { y_top: json.repere.y_haut, y_bot: json.repere.y_bas } },
    centerline: { [bone]: json.ligne_centrale },
    landmarks: { [bone]: L, fibula: {} },
  };
  return { meta, bones: maillages, reel: json };
}

// ------------------------------------------------ synthetic deformity (3D) --
// The distal segment turns by θ around the axis n (⊥ to the bone) through the apex A.
// Imposed distal direction: v = norm(−sF·tan F, −1, sS·tan S), with sF = +1 in varus (distal towards medial,
// −X) and sS = +1 in procurvatum (distal towards caudal, +Z). The angles PROJECTED on the frontal and
// sagittal views are thus exactly F and S, and the true angle satisfies tan²θ = tan²F + tan²S.
// In the transition zone (width w), the angle goes progressively from 0 to θ.
// torsion (°, optional): rotation of the distal segment around the long axis at the same apex; + = external (its cranial
// face turns towards lateral), that is a negative rotation around +Y for a right limb.
// axeTorsion (optional): axis { p, d } of the healthy segment (d towards distal) around which the torsion turns; by default
// the vertical through the apex. Turning around the axis of the segment adds no translation to the deformity.
export function makeDeformity({ frontal, sagittal, thetaF, thetaS, niveau, largeur, torsion = 0, axeTorsion = null }, ax) {
  const yA = ax.y_top - niveau * (ax.y_top - ax.y_bot);
  const A = ax.centerAt(yA);
  const sF = frontal === 'varus' ? 1 : -1;
  const sS = sagittal === 'procurvatum' ? 1 : sagittal === 'recurvatum' ? -1 : 0;
  const S = sS ? thetaS : 0;
  const u0 = [0, -1, 0];
  const v0 = V.norm([-sF * Math.tan(thetaF * RAD), -1, sS * Math.tan(S * RAD)]);
  const theta = Math.acos(clamp(V.dot(u0, v0), -1, 1));
  const n = V.norm(V.cross(u0, v0));
  // torsion first (around the long axis), then angulation (around n): the distal segment keeps its direction
  const tor = axeTorsion
    ? { p: V.add(axeTorsion.p, V.mul(axeTorsion.d, (yA - axeTorsion.p[1]) / axeTorsion.d[1])), d: V.neg(V.norm(axeTorsion.d)) }
    : { p: A, d: [0, 1, 0] };
  return {
    A, yA, w: Math.max(1, largeur), theta, n, F: thetaF, S, sF, sS, tau: torsion, tor,
    phi: Math.atan2(Math.abs(Math.tan(S * RAD)), Math.abs(Math.tan(thetaF * RAD))) * DEG,
    T: RT.compose(RT.aboutAxis(A, n, theta), RT.aboutAxis(tor.p, tor.d, -torsion * RAD)),
  };
}
export function deformWeight(D, y) { return smoothstep(D.yA + D.w / 2, D.yA - D.w / 2, y); }
export function deformPoint(D, p) {
  const b = deformWeight(D, p[1]);
  if (b <= 0) return [...p];
  if (b >= 1) return RT.apply(D.T, p);
  const Tb = D.tau ? RT.compose(RT.aboutAxis(D.A, D.n, D.theta * b), RT.aboutAxis(D.tor.p, D.tor.d, -D.tau * b * RAD)) : RT.aboutAxis(D.A, D.n, D.theta * b);
  return RT.apply(Tb, p);
}
export function deformArray(D, src, dst) {
  for (let i = 0; i < src.length; i += 3) {
    const q = deformPoint(D, [src[i], src[i + 1], src[i + 2]]);
    dst[i] = q[0]; dst[i + 1] = q[1]; dst[i + 2] = q[2];
  }
}

// -------------------------------------------------------- mesh sections --
// Points where the mesh meets the plane (p0, n)
export function sectionPoints(pos, idx, p0, n) {
  n = V.norm(n);
  const nv = pos.length / 3, d = new Float64Array(nv);
  for (let i = 0; i < nv; i++) d[i] = (pos[3 * i] - p0[0]) * n[0] + (pos[3 * i + 1] - p0[1]) * n[1] + (pos[3 * i + 2] - p0[2]) * n[2];
  const out = [];
  const pt = (i, j) => { const t = d[i] / (d[i] - d[j]); return [0, 1, 2].map((c) => pos[3 * i + c] + (pos[3 * j + c] - pos[3 * i + c]) * t); };
  for (let f = 0; f < idx.length; f += 3) {
    const a = idx[f], b = idx[f + 1], c = idx[f + 2];
    if ((d[a] >= 0) !== (d[b] >= 0)) out.push(pt(a, b));
    if ((d[b] >= 0) !== (d[c] >= 0)) out.push(pt(b, c));
    if ((d[c] >= 0) !== (d[a] >= 0)) out.push(pt(c, a));
  }
  return out;
}
// Midpoints of the shaft of the CORRECTED radius (same levels as step 6: 20, 25, 40, 50, 60, 75 and 80 % of the
// length from proximal, horizontal sections y = const): section of the proximal fragment (before the 1st cut) and of the
// distal fragment moved by T (after the last cut); the wedge removed is not part of it.
export function diaphyseCorrigee(main, plans, T, ax) {
  const { pos, idx } = main, p1 = plans[0], pl = plans[plans.length - 1];
  const n1 = V.norm(p1.n), nl = V.norm(pl.n), Ti = RT.inv(T), Rt = M3.T(T.R);
  let yb = Infinity;                                        // new distal end (distal fragment moved)
  for (let i = 0; i < pos.length; i += 3) {
    const q = [pos[i], pos[i + 1], pos[i + 2]];
    if (V.dot(V.sub(q, pl.p), nl) > 0) yb = Math.min(yb, RT.apply(T, q)[1]);
    else if (V.dot(V.sub(q, p1.p), n1) < 0) yb = Math.min(yb, q[1]);
  }
  const yt = ax.y_top, L = yt - yb, out = {};
  for (const f of [20, 25, 40, 50, 60, 75, 80]) {
    const y = yt - f / 100 * L, pts = [];
    for (const q of sectionPoints(pos, idx, [0, y, 0], [0, 1, 0])) if (V.dot(V.sub(q, p1.p), n1) < 0) pts.push(q);
    for (const q of sectionPoints(pos, idx, RT.apply(Ti, [0, y, 0]), M3.mv(Rt, [0, 1, 0]))) if (V.dot(V.sub(q, pl.p), nl) > 0) pts.push(RT.apply(T, q));
    if (pts.length < 3) continue;
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (const q of pts) { x0 = Math.min(x0, q[0]); x1 = Math.max(x1, q[0]); z0 = Math.min(z0, q[2]); z1 = Math.max(z1, q[2]); }
    out[`rad_shaft_${f}`] = [(x0 + x1) / 2, y, (z0 + z1) / 2];
  }
  return out;
}
// Middle of the section of the bone by the plane (p0, n), within `rayon` mm of p0: middle of the edges along two
// directions of the plane (dir projected in the plane, and its perpendicular). null if the plane does not cut the bone there.
export function milieuSection(pos, idx, p0, n, dir, rayon) {
  n = V.norm(n);
  const e1 = V.norm(V.perp(dir, n)), e2 = V.cross(n, e1);
  let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity;
  for (const q of sectionPoints(pos, idx, p0, n)) {
    const r = V.sub(q, p0);
    if (V.len(r) > rayon) continue;
    const x = V.dot(r, e1), y = V.dot(r, e2);
    a0 = Math.min(a0, x); a1 = Math.max(a1, x); b0 = Math.min(b0, y); b1 = Math.max(b1, y);
  }
  if (!Number.isFinite(a0) || !Number.isFinite(b0)) return null;
  return V.add(p0, V.add(V.mul(e1, (a0 + a1) / 2), V.mul(e2, (b0 + b1) / 2)));
}
// Midpoint of the shaft at height y, as on the radiographs: medial / lateral edges of the
// craniocaudal silhouette (min x / max x) and cranial / caudal edges of the side silhouette (min z / max z).
export function diaphysisMidpoint(pos, idx, y) {
  const pts = sectionPoints(pos, idx, [0, y, 0], [0, 1, 0]);
  let xmin = Infinity, xmax = -Infinity, zmin = Infinity, zmax = -Infinity;
  for (const p of pts) { xmin = Math.min(xmin, p[0]); xmax = Math.max(xmax, p[0]); zmin = Math.min(zmin, p[2]); zmax = Math.max(zmax, p[2]); }
  const xm = (xmin + xmax) / 2, zm = (zmin + zmax) / 2;
  return { y, xmin, xmax, zmin, zmax, mid3: [xm, y, zm], F: { a: [xmin, y], b: [xmax, y], mid: [xm, y] }, S: { a: [zmin, y], b: [zmax, y], mid: [zm, y] } };
}

// ------------------------------------------------------- joint landmarks --
// Orthonormal frame linked to a joint, built with its two JOLs: the frontal JOL gives e1
// (medial -> lateral), the sagittal JOL made orthogonal gives e3 (cranial -> caudal), e2 = e3 × e1 (≈ proximal).
export function cadre(jf, js, origine) {
  const e1 = V.norm(V.sub(jf[1], jf[0]));
  const e3 = V.norm(V.perp(V.sub(js[1], js[0]), e1));
  return { o: origine, e1, e2: V.cross(e3, e1), e3 };
}
const versLocalDir = (F, d) => [V.dot(d, F.e1), V.dot(d, F.e2), V.dot(d, F.e3)];
const versLocal = (F, p) => versLocalDir(F, V.sub(p, F.o));
const depuisLocalDir = (F, l) => V.add(V.add(V.mul(F.e1, l[0]), V.mul(F.e2, l[1])), V.mul(F.e3, l[2]));
const depuisLocal = (F, l) => V.add(F.o, depuisLocalDir(F, l));

// JOL of each bone in the two planes (pairs of anatomical landmarks, from medial to lateral and from cranial to caudal)
export const JOL = {
  tibia: { F: { prox: ['plat_med', 'plat_lat'], dist: ['groove_med', 'groove_lat'] }, S: { prox: ['plat_cran', 'plat_caud'], dist: ['dist_cran', 'dist_caud'] } },
  femur: { F: { prox: ['head_center', 'gt_tip'], dist: ['cond_med_dist', 'cond_lat_dist'] }, S: { prox: null, dist: ['troch_dist', 'caud_mid'] } },
};
JOL.radius = JOL.tibia;                    // same names (alias): edges of the radial head and of the carpal surface
JOL.humerus = JOL.tibia;                   // same names (alias): humeral head and condyle
const paire = (L, k) => (k ? [L[k[0]], L[k[1]]] : null);
function cadresArticulaires(bone, L) {
  const J = JOL[bone];
  if (commeTibia(bone)) return { prox: cadre(paire(L, J.F.prox), paire(L, J.S.prox), L.eminence), dist: cadre(paire(L, J.F.dist), paire(L, J.S.dist), L.distal_center) };
  return { dist: cadre(paire(L, J.F.dist), paire(L, J.S.dist), V.mid(L.cond_med_dist, L.cond_lat_dist)) };
}

// --------------------------------------------------------------- measurements ------
// Joint angles measured in PROJECTION in each view, as on a radiograph.
// axe: anatomical axis of the femur { p, d } (3D, d towards distal); ignored for the tibia (mechanical axis).
function mesurer(bone, L, axe) {
  const F = (k) => VUE.F.to2(L[k]), S = (k) => VUE.S.to2(L[k]);
  if (bone === 'radius') return mesurerRadius(L);
  if (bone === 'humerus') {
    // humerus (Wood et al. 2014): joint angles relative to the mechanical axis; the distal line in the front view is read
    // on the LATERAL side (mLDHA), the others as for the tibia
    const down3 = V.sub(L.distal_center, L.eminence);
    const dF = VUE.F.to2(down3), dS = VUE.S.to2(down3);
    return {
      mMPHA: P2.angU(P2.sub(F('plat_med'), F('plat_lat')), dF),
      mLDHA: P2.angU(P2.sub(F('groove_lat'), F('groove_med')), P2.neg(dF)),
      mCaPHA: P2.angU(P2.sub(S('plat_caud'), S('plat_cran')), dS),
      mCrDHA: P2.angU(P2.sub(S('dist_cran'), S('dist_caud')), P2.neg(dS)),
      longueur: V.len(down3),
    };
  }
  if (bone === 'tibia') {
    const down3 = V.sub(L.distal_center, L.eminence);
    const dF = VUE.F.to2(down3), dS = VUE.S.to2(down3);
    return {
      mMPTA: P2.angU(P2.sub(F('plat_med'), F('plat_lat')), dF),
      mMDTA: P2.angU(P2.sub(F('groove_med'), F('groove_lat')), P2.neg(dF)),
      valgusTib: P2.ang(P2.sub(F('plat_lat'), F('plat_med')), P2.sub(F('groove_lat'), F('groove_med'))) * DEG,
      mCaPTA: P2.angU(P2.sub(S('plat_caud'), S('plat_cran')), dS),
      mCrDTA: P2.angU(P2.sub(S('dist_cran'), S('dist_caud')), P2.neg(dS)),
      longueur: V.len(down3),
    };
  }
  const dF = VUE.F.to2(axe.d), dS = VUE.S.to2(axe.d);
  const aLDFA = P2.angU(P2.sub(F('cond_lat_dist'), F('cond_med_dist')), P2.neg(dF));
  return {
    aLPFA: P2.angU(P2.sub(F('gt_tip'), F('head_center')), dF),
    aLDFA,
    varusFem: aLDFA - 90,
    aCdDFA: P2.angU(P2.sub(S('caud_mid'), S('troch_dist')), P2.neg(dS)),
    longueur: V.dist(L.head_center, V.mid(L.cond_med_dist, L.cond_lat_dist)),
  };
}

// Radius (Kwon et al. 2022, after Fox et al. 2006): front view, a single anatomical axis (midpoints of the shaft at 25
// and 75 %); side view, two axes, because the normal radius is bowed forwards: proximal (20 and 40 %) and distal (60 and
// 80 %). MPRA, LDRA (front), CrPRA, CdDRA (side); procurvatum = angle between the proximal and distal axes in the side
// view (+ = apex towards cranial); angulation_frontale = angle between the SAME axes in the front view (+ = valgus): these
// are the axes of the planning (axesRadius), so that the excess measured is exactly what the correction removes.
// Each joint is read in its OWN frame, computed again from the landmarks like vues_radius() of etape6_reperes.py:
// Y = mechanical axis (towards proximal); X = long axis of the carpal surface (distal frame: LDRA, CdDRA, procurvatum,
// frontal angle) or mediolateral axis of the radial head (proximal frame: MPRA, CrPRA); Z = X × Y. It is a
// radiograph centred on each joint: the torsion of the forearm (30 to 50° in dog A) does not distort
// the angles. After the correction, the distal frame follows the distal fragment (derotation included), like a new
// scan of the corrected bone: otherwise, the derotation would mix the front and side views.
function vuesRadius(L) {
  if (!L.ant_med || !L.ant_lat || !L.eminence || !L.distal_center) return { dist: { ...VUE, e: [[1, 0, 0], [0, 1, 0], [0, 0, 1]] }, prox: VUE };
  const e2 = V.norm(V.sub(L.eminence, L.distal_center));
  const mld = V.sub(L.ant_lat, L.ant_med);
  const s = mld[0] >= 0 ? 1 : -1;                                       // same direction as the X axis of the bone
  const vues = (ml) => {
    const e1 = V.mul(V.norm(V.perp(ml, e2)), s), e3 = V.cross(e1, e2);
    return { F: { to2: (p) => [V.dot(p, e1), V.dot(p, e2)] }, S: { to2: (p) => [V.dot(p, e3), V.dot(p, e2)] }, e: [e1, e2, e3] };
  };
  const dist = vues(mld);
  return { dist, prox: L.caud_med && L.caud_lat ? vues(V.sub(L.caud_lat, L.caud_med)) : dist };
}
function mesurerRadius(L) {
  const { dist: Wd, prox: Wp } = vuesRadius(L);
  const mech = V.sub(L.distal_center, L.eminence);
  const ok = (...k) => k.every((x) => L[x]);
  const d = (a, b) => V.sub(L[b], L[a]);
  const d25 = ok('rad_shaft_25', 'rad_shaft_75') ? d('rad_shaft_25', 'rad_shaft_75') : mech;
  const prox = ok('rad_shaft_20', 'rad_shaft_40'), dist = ok('rad_shaft_60', 'rad_shaft_80');
  const dp = prox ? d('rad_shaft_20', 'rad_shaft_40') : mech, dd = dist ? d('rad_shaft_60', 'rad_shaft_80') : mech;
  return {
    MPRA: P2.angU(Wp.F.to2(d('plat_lat', 'plat_med')), Wp.F.to2(d25)),
    LDRA: P2.angU(Wd.F.to2(d('groove_med', 'groove_lat')), P2.neg(Wd.F.to2(d25))),
    CrPRA: P2.angU(Wp.S.to2(d('plat_caud', 'plat_cran')), Wp.S.to2(dp)),
    CdDRA: P2.angU(Wd.S.to2(d('dist_cran', 'dist_caud')), P2.neg(Wd.S.to2(dd))),
    procurvatum: P2.ang(Wd.S.to2(dp), Wd.S.to2(dd)) * DEG,
    angulation_frontale: prox && dist ? P2.ang(Wd.F.to2(dp), Wd.F.to2(dd)) * DEG : 0,
    longueur: V.len(mech),
  };
}

// Anatomical axis of the femur (Tomlinson 2007): midpoints of the shaft at 1/3 and 1/2 of the length, in the
// two views (this gives a 3D line).
function axeAnatomique(pos, idx, ax) {
  const Lg = ax.y_top - ax.y_bot;
  const m1 = diaphysisMidpoint(pos, idx, ax.y_top - Lg / 3), m2 = diaphysisMidpoint(pos, idx, ax.y_top - Lg / 2);
  return { milieux: [m1, m2], p: m1.mid3, d: V.norm(V.sub(m2.mid3, m1.mid3)) };
}

// ------------------------------------------- reference: the healthy bone of the model --
// The angles that will be used as “normal values” are measured on the healthy bone, and the axis of each
// segment is stored in the frame of its joints: it is the 3D equivalent of “JOL + normal joint angle”.
export function reference(model, bone) {
  model._ref = model._ref || {};
  if (model._ref[bone]) return model._ref[bone];
  const { meta } = model;
  const L0 = landmarks(meta, bone);
  const ax = axisInfo(meta, bone);
  const ref = { L0, ax };
  // synthetic radius: midpoints of the shaft measured on the healthy mesh, exactly as on the corrected bone
  // (diaphyseCorrigee): one bone gives the same angles before and after a correction that makes it healthy
  if (bone === 'radius' && !model.reel && model.bones.radius) {
    Object.assign(L0, diaphyseCorrigee(model.bones.radius, [{ p: [0, 1e6, 0], n: [0, 1, 0] }], RT.I(), ax));
    L0.tib_shaft_prox = [...L0.rad_shaft_25]; L0.tib_shaft_dist = [...L0.rad_shaft_75];
  }
  const C = cadresArticulaires(bone, L0);
  if (commeTibia(bone)) {
    const d0 = V.norm(V.sub(L0.distal_center, L0.eminence));      // healthy mechanical axis (towards distal)
    ref.axeSain = { p: L0.eminence, d: d0 };
    ref.prox = { pt: versLocal(C.prox, L0.eminence), dir: versLocalDir(C.prox, d0) };
    ref.dist = { pt: versLocal(C.dist, L0.distal_center), dir: versLocalDir(C.dist, d0) };
    ref.normal = mesurer(bone, L0);
  } else {
    const b = model.bones.femur;
    const a = axeAnatomique(b.pos, b.idx, ax);
    ref.axeSain = { p: a.p, d: a.d };
    // point of the healthy axis closest to the origin of the distal frame (middle of the condyles)
    const pt = V.add(a.p, V.mul(a.d, V.dot(V.sub(C.dist.o, a.p), a.d)));
    ref.dist = { pt: versLocal(C.dist, pt), dir: versLocalDir(C.dist, a.d) };
    ref.normal = mesurer(bone, L0, a);
  }
  return ref;
}

// ------------------------------------- reference “normal values” (Paley method) --
// Without a healthy reference bone (contralateral limb), the axis of a segment is built from its JOLs and the
// NORMAL joint angles, in each view: 2D direction that makes the normal angle with the JOL and points towards distal
// (sens = +1) or towards proximal (sens = −1); the two 2D directions (front, side) give the 3D direction.
// ref (optional, 2D, towards distal): measured direction of the bone in this view; of the two directions that make the
// normal angle with the JOL (symmetric about its perpendicular), the closest to ref is taken. Without ref: the most
// vertical one; this choice is ambiguous when the normal angle is close to 90° (LDRA 87° of the radius): it jumped from
// one solution to the other at the slightest change.
function dir2DNormale(jol, angle, sens, ref = null) {
  const a = P2.norm(jol);
  const c1 = P2.rot(a, angle * RAD), c2 = P2.rot(a, -angle * RAD);
  const ok = (c) => (sens > 0 ? c[1] < 0 : c[1] > 0);
  const versDistal = (c) => (sens > 0 ? c : P2.neg(c));
  let c;
  if (ref && ok(c1) && ok(c2)) c = P2.dot(versDistal(c1), ref) >= P2.dot(versDistal(c2), ref) ? c1 : c2;
  else c = ok(c1) && ok(c2) ? (Math.abs(c1[0]) < Math.abs(c2[0]) ? c1 : c2) : ok(c1) ? c1 : c2;
  return versDistal(c);                                    // always towards distal
}
// 3D direction (towards distal) whose front (x, y) and side (z, y) projections are dF and dS
const dir3D = (dF, dS) => V.norm([dF[0] / Math.abs(dF[1]), -1, dS[0] / Math.abs(dS[1])]);
// Definitions identical to mesurer(): JOL and direction of the axis for each angle.
const SPEC_NORMALES = {
  tibia: {
    prox: { F: ['mMPTA', 'plat_lat', 'plat_med', 1], S: ['mCaPTA', 'plat_cran', 'plat_caud', 1] },
    dist: { F: ['mMDTA', 'groove_lat', 'groove_med', -1], S: ['mCrDTA', 'dist_caud', 'dist_cran', -1] },
  },
  femur: { dist: { F: ['aLDFA', 'cond_med_dist', 'cond_lat_dist', -1], S: ['aCdDFA', 'troch_dist', 'caud_mid', -1] } },
  humerus: {
    prox: { F: ['mMPHA', 'plat_lat', 'plat_med', 1], S: ['mCaPHA', 'plat_cran', 'plat_caud', 1] },
    dist: { F: ['mLDHA', 'groove_med', 'groove_lat', -1], S: ['mCrDHA', 'dist_caud', 'dist_cran', -1] },
  },
};
function dirNormale(bone, seg, L, normales) {
  const sp = SPEC_NORMALES[bone][seg];
  const d = {};
  for (const k of ['F', 'S']) {
    const [cle, a, b, sens] = sp[k];
    d[k] = dir2DNormale(P2.sub(VUE[k].to2(L[b]), VUE[k].to2(L[a])), normales[cle], sens);
  }
  return dir3D(d.F, d.S);
}
// Template of the femur (healthy bone of the synthetic model): where the healthy anatomical axis crosses the distal JOL,
// as a fraction of the JOL from its first landmark, front view (fF) and side view (fS). Used to place the distal axis.
export function gabaritFemur(model) {
  const ref = reference(model, 'femur'), L = ref.L0, a = ref.axeSain;
  const frac = (k, A, B) => {
    const to2 = VUE[k].to2, p = to2(a.p), d = P2.norm(to2(a.d)), q = to2(L[A]), e = P2.sub(to2(L[B]), q);
    const X = P2.intersect(p, d, q, e);
    return X ? P2.dot(P2.sub(X, q), e) / P2.dot(e, e) : 0.5;
  };
  return { fF: frac('F', 'cond_med_dist', 'cond_lat_dist'), fS: frac('S', 'troch_dist', 'caud_mid') };
}
// Axes of the segments from the normal values.
//   tibia : mechanical axes, through the eminence (proximal) and through the distal centre (distal);
//   femur : proximal axis = measured anatomical axis; distal axis: direction from the distal JOLs; position: front view,
//   it crosses the distal JOL like the healthy axis of the template; side view, it crosses the proximal axis at the level of
//   the frontal CORA (a single angulation: same CORA levels in both views, Paley). The canine femur is bowed cranially:
//   a side template would be wrong from one bone to another (greyhound: 33 mm), hence this rule.
// Radius: measured ANATOMICAL axes (midpoints of the shaft in 3D: 20 → 40 % for the proximal segment, 60 → 80 % for
// the distal one; these are the axes of Kwon and Fox, which go through the bowing). The normal radius is bowed forwards
// (procurvatum ≈ 17°) and slightly in valgus (≈ 5°): this NORMAL bowing is removed from the distal axis (inverse rotation,
// around its middle), so that a normal radius gives parallel axes (no correction) and a deformed radius
// is only corrected for its EXCESS of bowing. normales.procurvatum, normales.angulation_frontale (°).
function axesRadius(L, normales) {
  const mil = (a, b) => V.mid(L[a], L[b]);
  const virg = (x) => x.toFixed(1);
  const dProx = V.norm(V.sub(L.rad_shaft_40, L.rad_shaft_20));
  const P0 = Number.isFinite(normales.procurvatum) ? normales.procurvatum : LITTERATURE.radius.procurvatum.m;
  const F0 = Number.isFinite(normales.angulation_frontale) ? normales.angulation_frontale : LITTERATURE.radius.angulation_frontale.m;
  const Wd = vuesRadius(L).dist, [ex, , ez] = Wd.e;
  // rotation around X by an angle +P: the side view (z, y) turns by −P; around Z by an angle −F: the front
  // view (x, y) turns by −F (see mesurerRadius for the signs). X and Z: own distal frame (the one of the measurements),
  // attached to the distal fragment: the normal bowing stays there after the derotation.
  const sansCourbure = (d, P, F) => V.norm(M3.mv(M3.axisAngle(ez, -F * RAD), M3.mv(M3.axisAngle(ex, P * RAD), d)));
  const prox = { p: mil('rad_shaft_20', 'rad_shaft_40'), d: dProx, depuis: 'proximal anatomical axis (middle of the shaft at 20 and 40 %)' };
  const articulaire = Number.isFinite(normales.LDRA) && Number.isFinite(normales.CdDRA) && ['groove_med', 'groove_lat', 'dist_cran', 'dist_caud'].every((k) => L[k]);
  if (articulaire) {
    // CORA method (Paley; Fox et al. 2006 for the radius): the axis of the distal segment, short and deformed, is built
    // from its joint line and the NORMAL angles: LDRA in the front view, CdDRA in the side view, in the own distal frame.
    // The axis goes through the centre of the carpal surface. CdDRA refers to the distal axis (60 → 80 %): the normal
    // procurvatum is removed (the proximal axis is the axis 20 → 40 %); LDRA refers to the single axis 25 → 75 %, halfway
    // between the two: half of the normal frontal angle is removed. A normal radius then gives parallel axes.
    // choice between the two solutions: the closest to the measured distal anatomical axis (60 → 80 %), towards distal
    const dMes = L.rad_shaft_60 && L.rad_shaft_80 ? V.sub(L.rad_shaft_80, L.rad_shaft_60) : V.sub(L.distal_center, L.eminence);
    const dF = dir2DNormale(Wd.F.to2(V.sub(L.groove_lat, L.groove_med)), normales.LDRA, -1, P2.norm(Wd.F.to2(dMes)));
    const dS = dir2DNormale(Wd.S.to2(V.sub(L.dist_caud, L.dist_cran)), normales.CdDRA, -1, P2.norm(Wd.S.to2(dMes)));
    const loc = dir3D(dF, dS), [, ey] = Wd.e;
    const dDist = sansCourbure(V.norm(V.add(V.add(V.mul(ex, loc[0]), V.mul(ey, loc[1])), V.mul(ez, loc[2]))), P0, F0 / 2);
    // position (like the femur): front view, the axis goes through the centre of the carpal surface; side view, it crosses
    // the proximal axis at the level of the frontal CORA (a single angulation, same levels in both views: Paley). The two
    // axes then meet in 3D: the angular correction realigns them without residual translation.
    const qF = VUE.F.to2(L.distal_center), vF = P2.norm(VUE.F.to2(dDist));
    const pF = VUE.F.to2(prox.p), uF = P2.norm(VUE.F.to2(dProx));
    const croise = Math.abs(P2.ang(uF, vF)) * DEG >= 1 ? P2.intersect(pF, uF, qF, vF) : null;
    let pDist = L.distal_center;
    if (croise) {
      const y0 = croise[1];
      pDist = [qF[0] + (vF[0] / vF[1]) * (y0 - qF[1]), y0, prox.p[2] + dProx[2] * (y0 - prox.p[1]) / dProx[1]];
    }
    return {
      prox, methode: 'articulaire',
      dist: { p: pDist, d: dDist, depuis: `distal joint line + normal angles (LDRA ${virg(normales.LDRA)}°, CdDRA ${virg(normales.CdDRA)}°), normal curvature removed (procurvatum ${virg(P0)}°, half of the valgus ${virg(F0 / 2)}°); level: frontal CORA` },
    };
  }
  // without joint norms: measured distal anatomical axis, minus the normal bowing (corrects the excess of bowing)
  const dDist = sansCourbure(V.norm(V.sub(L.rad_shaft_80, L.rad_shaft_60)), P0, F0);
  return {
    prox, methode: 'anatomique',
    dist: { p: mil('rad_shaft_60', 'rad_shaft_80'), d: dDist, depuis: `distal anatomical axis (middle at 60 and 80 %), normal curvature removed (procurvatum ${virg(P0)}°, valgus ${virg(F0)}°)` },
  };
}
function axesNormales(bone, L, axeProxFemur, normales, gabarit) {
  if (bone === 'radius') return axesRadius(L, normales);
  if (bone === 'tibia' || bone === 'humerus') {
    const sp = SPEC_NORMALES[bone];
    return {
      prox: { p: L.eminence, d: dirNormale(bone, 'prox', L, normales), depuis: `proximal JOL + normal angles (${sp.prox.F[0]}, ${sp.prox.S[0]})` },
      dist: { p: L.distal_center, d: dirNormale(bone, 'dist', L, normales), depuis: `distal JOL + normal angles (${sp.dist.F[0]}, ${sp.dist.S[0]})` },
    };
  }
  const d = dirNormale('femur', 'dist', L, normales);
  const ap = axeProxFemur;
  const g = gabarit || { fF: 0.5, fS: 0.5 };
  // front point: on the distal frontal JOL, at the fraction fF
  const qF = P2.add(VUE.F.to2(L.cond_med_dist), P2.mul(P2.sub(VUE.F.to2(L.cond_lat_dist), VUE.F.to2(L.cond_med_dist)), g.fF));
  const dF = P2.norm(VUE.F.to2(d)), pF = VUE.F.to2(ap.p), uF = P2.norm(VUE.F.to2(ap.d));
  const croise = Math.abs(P2.ang(uF, dF)) * DEG >= 1 ? P2.intersect(pF, uF, qF, dF) : null;
  let z0, y0;
  if (croise) {                                          // level of the frontal CORA -> same level in the side view
    y0 = croise[1];
    z0 = ap.p[2] + ap.d[2] * (y0 - ap.p[1]) / ap.d[1];
  } else {                                               // no frontal component: side template
    const qS = P2.add(VUE.S.to2(L.troch_dist), P2.mul(P2.sub(VUE.S.to2(L.caud_mid), VUE.S.to2(L.troch_dist)), g.fS));
    y0 = qF[1]; z0 = qS[0] + (d[2] / d[1]) * (y0 - qS[1]);
  }
  const x0 = qF[0] + (dF[0] / dF[1]) * (y0 - qF[1]);
  return {
    prox: { ...ap },
    dist: { p: [x0, y0, z0], d, depuis: 'distal JOL + normal angles (aLDFA, aCdDFA); level: frontal CORA' },
  };
}

// 3D CORA (Best_Position, eq. 4-5): common perpendicular to the lines (p, u) and (q, v)
export function coraPerpCommune(p, u, q, v) {
  const w0 = V.sub(p, q);
  const a = V.dot(u, u), b = V.dot(u, v), c = V.dot(v, v), d = V.dot(u, w0), e = V.dot(v, w0);
  const den = a * c - b * b;
  if (Math.abs(den) < 1e-12) return null;
  const s = (b * e - c * d) / den, t = (a * e - b * d) / den;
  const Pp = V.add(p, V.mul(u, s)), Pd = V.add(q, V.mul(v, t));
  return { C: V.mid(Pp, Pd), Pp, Pd, delta: V.dist(Pp, Pd) };
}

// Projected signed angle from direction a to b in a view ('F' or 'S'), in degrees.
// Frontal: < 0 = varus (distal towards medial). Sagittal: > 0 = procurvatum (distal towards caudal).
export function angleProjete(vue, a, b) { return P2.ang(VUE[vue].to2(a), VUE[vue].to2(b)) * DEG; }

// ------------------------------------------------------------- planning --
// cas: element of CAS (or casDe(id)); opts: { thetaF, thetaS, niveau } (optional) and, for a segmented bone:
//   sansDeformite: true -> the bone is analysed as is (no imposed deformity, no ground truth);
//   reference: 'sain' (default: healthy bone of the model = ideal contralateral limb) or
//              { type: 'normales', valeurs: { mMPTA: …, … }, sd: { … }, gabarit } (Paley method, normal values).
// Returns everything needed to show the planning step by step.
export const THETA_MIN = 0.5;                      // below this: axes considered parallel (no CORA)
// below this: no derotation. A pure angulation changes by a few tenths of a degree the torsion measured
// with the mechanical axis (the closing shortens the bone by 2 mm and tilts this axis): it is not a torsion.
export const DEROTATION_MIN = 1.0;

// --------------------------------------------- joints, neighbouring bones, pins --
// Joint zones (cartilage): cartilage map of the synthetic model if it exists; otherwise (bone segmented on CT)
// geometric approximation calibrated on this model, as a fraction of the length: femur, trochlea up to 22.9 % from the
// distal end on the cranial side, condyles 14.1 % on the caudal side, head 10.4 % from the proximal end on the medial side;
// tibia, plateau 6.1 %, cochlea 5.8 %.
export const ZONE_ARTICULAIRE = { femur: { distCran: 0.229, distCaud: 0.141, prox: 0.104 }, tibia: { prox: 0.061, dist: 0.058 },
  radius: { prox: 0.06, dist: 0.07 },       // radius: approximation (radial head, carpal surface), to be refined
  humerus: { prox: 0.10, dist: 0.12 } };    // humerus: approximation (head, condyle) for a segmented bone without a map
export const MARGE_COUPE_CARTILAGE = 5;     // mm between a cut and the cartilage (otherwise: rule 2)
export const MARGE_BROCHE_CARTILAGE = 3;    // mm between the axis of a pin and the cartilage
export const MARGE_BROCHE_VOISIN = 2.0;     // mm between the axis of a pin and the vertices of a neighbouring bone (radius 0.8 +
                                            // 0.7 of clearance + 0.5: the surface may pass closer than its vertices)
export const RETRAIT_DERIVE_MAX = 0.03;    // drift (sine) tolerated towards the other half when a half of the guide comes out
export const ANGLE_ENTREE_MAX = 50;         // ° between a pin and the normal to the entry cortex (beyond this, the
                                            // drill bit slips on the bone and the pin holds badly)
export const VOISINS = { femur: ['patella', 'fabellae'], tibia: [], radius: [], humerus: [] };   // (the ulna is a mesh of the radius)
// Usual surgical approaches (frame of the bone: X lateral, Y proximal, Z caudal; left limb mirrored) and
// half-opening of the sector where the guide can be placed. Femur: lateral approach (shaft and distal femur), medial
// approach for the distal osteotomy; cranial (quadriceps, patella, trochlea) and caudal (sciatic nerve, vessels) are
// excluded. Tibia: subcutaneous medial face; narrower lateral approach (cranial muscles, fibula).
export const ABORDS = {
  femur: [{ nom: 'lateral', dir: [1, 0, 0], demi: 60 }, { nom: 'medial', dir: [-1, 0, 0], demi: 45 }],
  tibia: [{ nom: 'medial', dir: [-1, 0, 0], demi: 60 }, { nom: 'lateral', dir: [1, 0, 0], demi: 30 }],
  // radius: medial approach (medial face almost subcutaneous) and cranial approach (between the extensor tendons); the
  // caudolateral side is occupied by the ulna
  radius: [{ nom: 'medial', dir: [-1, 0, 0], demi: 50 }, { nom: 'cranial', dir: [0, 0, -1], demi: 40 }],
  // humerus: lateral approach (shaft and distal humerus; radial nerve in the distal third) and medial approach (medial plate)
  humerus: [{ nom: 'lateral', dir: [1, 0, 0], demi: 55 }, { nom: 'medial', dir: [-1, 0, 0], demi: 45 }],
};
// name of a transverse direction (frame of the bone)
export function nomDirection(f) {
  const a = Math.atan2(f[2], f[0]) * DEG;                 // 0 lateral, 90 caudal, ±180 medial, −90 cranial
  const noms = ['lateral', 'caudolateral', 'caudal', 'caudomedial', 'medial', 'craniomedial', 'cranial', 'craniolateral'];
  return noms[((Math.round(a / 45) % 8) + 8) % 8];
}
// The blade always enters from the side OPPOSITE to the hinge: through the wedge face (convex cortex for a closing
// wedge, concave for an opening wedge). The cutting guide is placed on this entry face. If it is not
// within a usual approach (or if a neighbouring bone is in the path of the blade), the guide is placed on the closest
// accessible face, provided that it stays less than ANGLE_ENTREE_COIN_MAX from the wedge face: beyond, the blade would
// enter from the hinge side (the two cuts of a closing wedge would cross under the guide, the wedge could not come
// out). This wedge type is then not feasible through a usual approach: it is reported and the other one is recommended.
export const ANGLE_ENTREE_COIN_MAX = 60;   // ° between the entry face of the blade and the wedge face (choice of the project)
export const PONT_MAX = 3;                 // mm: cortical hinge beyond which the bone bridge no longer bends
export const CHARNIERE_OUVERTURE_MAX = 3;  // mm: opening wedge, beyond this the convex side would have to overlap
// Face of the guide for a wedge whose ideal entry face is `faceCoin` (transverse); `libre(d)`: no neighbouring bone
// in the slot towers placed on face d (path of the blade). Search, in each approach sector, for the
// free direction closest to the wedge face (step of 5°, from the closest edge to the other edge).
function choisirAbord(bone, faceCoin, axe, libre) {
  const liste = ABORDS[bone] || [];
  const f0 = V.norm(V.perp(faceCoin, axe));
  if (!liste.length) {
    const ok = libre(faceCoin);
    return { face: faceCoin, abord: null, ecart: 0, faisable: ok, charniere: ok, nonUsuel: false };
  }
  let best = null;
  for (const a of liste) {
    const d0 = V.norm(V.perp(a.dir, axe));
    const ang = V.angle(f0, d0);
    const s = Math.sign(V.dot(V.cross(d0, f0), axe)) || 1;     // direction of rotation around the bone: from d0 to f0
    for (let t = Math.min(ang, a.demi); t >= -a.demi - 1e-9; t -= 5) {
      const d = V.norm(M3.mv(M3.axisAngle(axe, s * t * RAD), d0));
      const ecart = V.angle(d, f0);
      if (best && ecart >= best.ecart - 1e-9) break;          // already further than the best direction found
      if (libre(d)) { best = { face: ecart < 0.01 ? faceCoin : d, abord: a.nom, ecart: ecart < 0.01 ? 0 : ecart }; break; }
    }
  }
  if (best && best.ecart === 0) return { ...best, faisable: true, charniere: true, nonUsuel: false };
  if (best && best.ecart <= ANGLE_ENTREE_COIN_MAX) return { ...best, faisable: true, charniere: false, nonUsuel: false };
  // no usual approach allows entry from the right side: the guide stays on the wedge face (unusual approach)
  const ok = libre(faceCoin);
  return { face: faceCoin, abord: null, ecart: 0, faisable: false, charniere: ok, nonUsuel: true, voisinSurLame: !ok, abordProche: best };
}   // neighbouring bones (the fibula is a mesh of the tibia)
export function masqueArticulaire(model, bone) {
  const b = model.bones[bone];
  if (!b) return null;
  const nv = b.pos.length / 3, m = new Uint8Array(nv);
  if (b.cart) {
    const seuil = b.cart instanceof Uint8Array ? 128 : 0.5;
    for (let i = 0; i < nv; i++) m[i] = b.cart[i] >= seuil ? 1 : 0;
    return m;
  }
  const ax = axisInfo(model.meta, bone), Lg = ax.y_top - ax.y_bot, Z = ZONE_ARTICULAIRE[bone];
  for (let i = 0; i < nv; i++) {
    const x = b.pos[3 * i], y = b.pos[3 * i + 1], z = b.pos[3 * i + 2], ctr = ax.centerAt(y);
    const dd = y - ax.y_bot, dp = ax.y_top - y;
    m[i] = bone === 'femur'
      ? ((dd < (z < ctr[2] ? Z.distCran : Z.distCaud) * Lg) || (dp < Z.prox * Lg && x < ctr[0]) ? 1 : 0)
      : (dp < Z.prox * Lg || dd < Z.dist * Lg ? 1 : 0);
  }
  return m;
}
// points (Float32Array xyz) of a mesh selected by a mask
function pointsMasques(pos, m) {
  let n = 0;
  for (let i = 0; i < m.length; i++) n += m[i];
  const out = new Float32Array(3 * n);
  for (let i = 0, j = 0; i < m.length; i++) if (m[i]) { out[j++] = pos[3 * i]; out[j++] = pos[3 * i + 1]; out[j++] = pos[3 * i + 2]; }
  return out;
}
// Spatial index of the point clouds. The search for the pins (placerBroches) evaluates thousands of positions;
// each one went through all the vertices of the bone, the cartilage and the neighbouring bones (≈ 40 s on a segmented
// femur). The points are stored once in a grid of cells of CELLULE mm; a query only examines the cells that may
// contain a selected point, with the same point-by-point formula as the complete scan: identical results.
const CELLULE = 1.5;                         // mm
const PETIT_NUAGE = 256;                     // below this: complete scan (the grid would gain nothing)
const GRILLES = new WeakMap();               // cloud (Float32Array) -> grid, built at the first query
function grille(pts) {
  let g = GRILLES.get(pts);
  if (g) return g;
  const n = pts.length / 3, lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < pts.length; i += 3) for (let c = 0; c < 3; c++) { lo[c] = Math.min(lo[c], pts[i + c]); hi[c] = Math.max(hi[c], pts[i + c]); }
  let h = CELLULE, nd;
  for (;;) { nd = lo.map((l, c) => Math.floor((hi[c] - l) / h) + 1); if (nd[0] * nd[1] * nd[2] <= 4e6) break; h *= 2; }
  const [nx, ny, nz] = nd, nc = nx * ny * nz, cellule = new Uint32Array(n), debut = new Uint32Array(nc + 1);
  for (let p = 0; p < n; p++) {
    const k = (Math.floor((pts[3 * p + 2] - lo[2]) / h) * ny + Math.floor((pts[3 * p + 1] - lo[1]) / h)) * nx + Math.floor((pts[3 * p] - lo[0]) / h);
    cellule[p] = k; debut[k + 1]++;
  }
  for (let k = 0; k < nc; k++) debut[k + 1] += debut[k];
  const ordre = new Uint32Array(n), suivant = debut.slice(0, nc);
  for (let p = 0; p < n; p++) ordre[suivant[cellule[p]]++] = p;
  g = { lo, hi, h, nx, ny, nz, debut, ordre, vu: new Uint32Array(nc), passage: 0 };
  GRILLES.set(pts, g);
  return g;
}
// Cells that touch one of the boxes of half-side r + h / 2 centred on the points a + s·d, s from s0 to s1 by steps
// ≤ h (ends included): they contain all the points less than r from this portion of the line. Calls
// f(index of the point) for each of their points, each cell only once; f returns true to stop.
function parcourirLeLong(g, a, d, s0, s1, r, f) {
  const { lo, h, nx, ny, nz, debut, ordre, vu } = g;
  if (++g.passage === 0xffffffff) { vu.fill(0); g.passage = 1; }
  const marque = g.passage, demi = r + h / 2 + 0.05;          // 0.05 mm: margin (direction not exactly a unit vector)
  const longueur = Math.abs(s1 - s0) * Math.hypot(d[0], d[1], d[2]);
  const m = Math.max(1, Math.ceil(longueur / h));
  for (let k = 0; k <= m; k++) {
    const s = s0 + (s1 - s0) * k / m, c = [a[0] + s * d[0], a[1] + s * d[1], a[2] + s * d[2]];
    const i0 = Math.max(0, Math.floor((c[0] - demi - lo[0]) / h)), i1 = Math.min(nx - 1, Math.floor((c[0] + demi - lo[0]) / h));
    const j0 = Math.max(0, Math.floor((c[1] - demi - lo[1]) / h)), j1 = Math.min(ny - 1, Math.floor((c[1] + demi - lo[1]) / h));
    const l0 = Math.max(0, Math.floor((c[2] - demi - lo[2]) / h)), l1 = Math.min(nz - 1, Math.floor((c[2] + demi - lo[2]) / h));
    for (let l = l0; l <= l1; l++) for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const cel = (l * ny + j) * nx + i;
      if (vu[cel] === marque) continue;
      vu[cel] = marque;
      for (let q = debut[cel]; q < debut[cel + 1]; q++) if (f(ordre[q])) return true;
    }
  }
  return false;
}
// distance between the point cloud (Float32Array xyz) and the segment [a, b] below seuil?
// (same result as “minimum distance < seuil” computed over all the points)
function nuageProche(pts, a, b, seuil) {
  const ab = V.sub(b, a), L2 = V.dot(ab, ab) || 1;
  const pres = (i) => {
    const px = pts[i] - a[0], py = pts[i + 1] - a[1], pz = pts[i + 2] - a[2];
    const t = Math.min(1, Math.max(0, (px * ab[0] + py * ab[1] + pz * ab[2]) / L2));
    const dx = px - t * ab[0], dy = py - t * ab[1], dz = pz - t * ab[2];
    return Math.sqrt(dx * dx + dy * dy + dz * dz) < seuil;
  };
  if (pts.length / 3 <= PETIT_NUAGE) {
    for (let i = 0; i < pts.length; i += 3) if (pres(i)) return true;
    return false;
  }
  return parcourirLeLong(grille(pts), a, ab, 0, 1, seuil, (p) => pres(3 * p));
}
// extent of the bone along a line (point a, unit direction d): vertices less than r from the line
function etendueLeLong(pos, a, d, r = 1.2) {
  let tmin = Infinity, tmax = -Infinity, iMax = -1;
  const examiner = (i) => {
    const px = pos[i] - a[0], py = pos[i + 1] - a[1], pz = pos[i + 2] - a[2];
    const t = px * d[0] + py * d[1] + pz * d[2];
    const qx = px - t * d[0], qy = py - t * d[1], qz = pz - t * d[2];
    // at equal t, the first vertex in the order of the mesh (like the complete scan)
    if (qx * qx + qy * qy + qz * qz < r * r) { if (t < tmin) tmin = t; if (t > tmax || (t === tmax && i < iMax)) { tmax = t; iMax = i; } }
  };
  if (pos.length / 3 <= PETIT_NUAGE) {
    for (let i = 0; i < pos.length; i += 3) examiner(i);
  } else {
    // portion of the line inside the box of the vertices enlarged by r (slab method)
    const g = grille(pos), e = r + 0.05;
    let s0 = -Infinity, s1 = Infinity;
    for (let c = 0; c < 3; c++) {
      if (Math.abs(d[c]) < 1e-12) { if (a[c] < g.lo[c] - e || a[c] > g.hi[c] + e) return null; continue; }
      const u = (g.lo[c] - e - a[c]) / d[c], w = (g.hi[c] + e - a[c]) / d[c];
      s0 = Math.max(s0, Math.min(u, w)); s1 = Math.min(s1, Math.max(u, w));
    }
    if (s0 > s1) return null;
    parcourirLeLong(g, a, d, s0, s1, r, (p) => { examiner(3 * p); return false; });
  }
  return Number.isFinite(tmin) ? { tmin, tmax, iMax } : null;
}
// normals at the vertices of a mesh (mean of the normals of the triangles, weighted by their area)
function normalesSommets(pos, idx) {
  const n = new Float32Array(pos.length);
  for (let f = 0; f < idx.length; f += 3) {
    const a = 3 * idx[f], b = 3 * idx[f + 1], c = 3 * idx[f + 2];
    const ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2];
    const vx = pos[c] - pos[a], vy = pos[c + 1] - pos[a + 1], vz = pos[c + 2] - pos[a + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    for (const k of [a, b, c]) { n[k] += nx; n[k + 1] += ny; n[k + 2] += nz; }
  }
  for (let i = 0; i < n.length; i += 3) { const l = Math.hypot(n[i], n[i + 1], n[i + 2]) || 1; n[i] /= l; n[i + 1] /= l; n[i + 2] /= l; }
  return n;
}
// Slot towers of the guide (same construction as etape7_guide.py): box centred on each cutting plane, as wide
// as the bone (+ 1 mm + wall on each side) in the direction of the slot, from the middle of the section up to
// clearance + shell + guidance above the bone, on the side of the bearing face.
function toursFente(plans, face, osPos, osIdx, largeur, sections = null) {
  return plans.map((pl, ip) => {
    const n = V.norm(pl.n), hh = V.norm(V.perp(face, n)), ll = V.cross(n, hh);
    let lmin = Infinity, lmax = -Infinity, hmax = -Infinity, hs = 0, nb = 0;
    for (const q of sections ? sections[ip] : sectionPoints(osPos, osIdx, pl.p, n)) {
      const r = V.sub(q, pl.p);
      if (V.len(r) > 1.5 * largeur + 10) continue;
      const l = V.dot(r, ll), h = V.dot(r, hh);
      lmin = Math.min(lmin, l); lmax = Math.max(lmax, l); hmax = Math.max(hmax, h); hs += h; nb++;
    }
    if (!nb) return null;
    const hc = hs / nb;
    return { p: pl.p, n, hh, ll, l0: lmin - 1 - INSTRUMENT.paroi, l1: lmax + 1 + INSTRUMENT.paroi,
      h0: hc + 0.5 * (hmax - hc), h1: hmax + INSTRUMENT.jeuGuide + INSTRUMENT.coque + INSTRUMENT.guidage };
  }).filter(Boolean);
}
// distance from a point to a slot tower (box in the frame n, hh, ll of the plane)
function distTour(q, t) {
  const r = V.sub(q, t.p);
  const x = Math.max(Math.abs(V.dot(r, t.n)) - DEMI_TOUR, 0);
  const l = V.dot(r, t.ll), h = V.dot(r, t.hh);
  const y = Math.max(t.l0 - l, l - t.l1, 0), z = Math.max(t.h0 - h, h - t.h1, 0);
  return Math.hypot(x, y, z);
}
// Distance from a point to a box { centre, axes (3 orthogonal unit vectors), demi (half-dimensions) }; 0 inside.
function distBoite(q, b) {
  const d = V.sub(q, b.centre);
  return Math.hypot(...b.axes.map((ax, i) => Math.max(Math.abs(V.dot(d, ax)) - b.demi[i], 0)));
}
const boiteTransformee = (T, b) => ({ ...b, centre: RT.apply(T, b.centre), axes: b.axes.map((ax) => M3.mv(T.R, ax)) });
// Plate zone (option, length > 0): box placed on the bearing face, centred on the cut, in the CORRECTED
// configuration (proximal fragment fixed, distal fragment moved by T, wedge removed): from the centre line of the bone to
// the highest point of the bone under the plate, plus the reserved thickness. The pins and sleeves of the reduction guide
// stay outside this box; step 7 makes the bar of the reduction guide pass above it: the plate slides in from the side
// under the bar and is screwed, with the reduction guide in place (like a TPLO jig). Right-handed axes (along the bone,
// across, outwards from the bearing face).
export function zonePlaque(pos, plans, T, c0, u, face, L = INSTRUMENT.plaqueLongueur, W = INSTRUMENT.plaqueLargeur, ep = INSTRUMENT.plaqueEpaisseur) {
  const a = V.norm(u), f = V.norm(V.perp(face, a)), w = V.cross(f, a);
  const p0 = plans[0], pN = plans[plans.length - 1], n0 = V.norm(p0.n), nN = V.norm(pN.n);
  let hMax = 0;
  for (let i = 0; i < pos.length; i += 3) {
    let p = [pos[i], pos[i + 1], pos[i + 2]];
    if (V.dot(V.sub(p, pN.p), nN) > 0) p = RT.apply(T, p);                 // distal fragment, after the correction
    else if (V.dot(V.sub(p, p0.p), n0) >= 0) continue;                       // wedge removed (closing)
    const q = V.sub(p, c0);
    if (Math.abs(V.dot(q, a)) <= L / 2 && Math.abs(V.dot(q, w)) <= W / 2) hMax = Math.max(hMax, V.dot(q, f));
  }
  const h = hMax + ep;
  return { centre: V.add(c0, V.mul(f, h / 2)), axes: [a, w, f], demi: [L / 2, W / 2, h / 2], longueur: L, largeur: W, epaisseur: ep, hauteurOs: hMax };
}
// Screws of the surgeon's plate (option, visParFragment > 0): distances from the screws to the cut, along the bone, in the
// corrected configuration (the plate is placed on the corrected bone, centred on the cut). On each side: the 1st screw at
// half of the central space, then one screw every “pas”. The screws are perpendicular to the plate, hence to the bone.
export function visPlaque() {
  const n = Math.round(INSTRUMENT.visParFragment);
  if (!(n > 0)) return null;
  const distances = Array.from({ length: n }, (_, k) => INSTRUMENT.espaceCentralVis / 2 + k * INSTRUMENT.pasVis);
  return { distances, pas: INSTRUMENT.pasVis, espaceCentral: INSTRUMENT.espaceCentralVis, diametre: INSTRUMENT.diametreVis, marge: INSTRUMENT.margeVis };
}
// Bone kept between a pin and the closest screw (mm), in the corrected configuration. The pin occupies, along the
// bone, the interval between its entry into and its exit from the bone; a screw, perpendicular to the bone, is at a fixed
// distance from the cut. Keeping this interval far from each screw protects the pin wherever the plate is placed around
// the bone, including exactly over the reduction guide (worst case: screws and pins in the same plane).
function degagementVis(vis, frag, entree, sortie) {
  const pts = frag === 'distal' ? [RT.apply(vis.T, entree), RT.apply(vis.T, sortie)] : [entree, sortie];
  const t = pts.map((q) => V.dot(V.sub(q, vis.c0), vis.axeProx) * (frag === 'proximal' ? 1 : -1));
  const lo = Math.min(...t), hi = Math.max(...t);
  let m = Infinity;
  for (const s1 of vis.distances) m = Math.min(m, Math.max(lo - s1, s1 - hi, 0) - vis.rb - vis.rv);
  return m;
}
// Is a pin (point a of its axis inside the bone, direction d towards the bone) acceptable? Checks:
//   - bone to cross (bicortical), measured along the pin;
//   - distance from the cutting planes: 2 mm of bone bridge inside the bone, on the right side;
//   - distance from the cartilage and the neighbouring bones, from the tip (5 mm beyond the opposite cortex) up to 15 mm
//     above the entry cortex.
// The sleeve against the slot tower (which depends on the height of the sleeve) is checked separately (manchonLibre).
function evaluerBroche(a, d, ctx) {
  const o = V.neg(d), cote = ctx.distal ? 1 : -1;
  // 1. quick rejection on the point a itself (always inside the bone, on the centre line of the fragment)
  for (const pl of ctx.plans) if (V.dot(V.sub(a, pl.p), V.norm(pl.n)) * cote < 2) return { ok: false, raison: 'too close to the cut' };
  if (ctx.art && ctx.art.length && nuageProche(ctx.art, a, a, MARGE_BROCHE_CARTILAGE)) return { ok: false, raison: 'in the cartilage' };
  // plate zone, quick rejection: points of the pin certainly outside the bone (more than 1.3 × the half-width + 2 mm
  // from the centre line) inside the zone or too close (sleeve of the reduction guide around the pin, + 1 mm)
  if (ctx.plaque) {
    const s0 = 1.3 * (ctx.demiLargeur || 5) + 2;
    for (let s1 = s0; s1 <= s0 + 15; s1 += 1.5) if (distBoite(V.add(a, V.mul(o, s1)), ctx.plaque) < RAYON_MANCHON + 1) return { ok: false, raison: 'on the plate zone' };
  }
  // 2. exact checks along the pin
  const et = etendueLeLong(ctx.osPos, a, o);
  if (!et || et.tmax - et.tmin < 5) return { ok: false, raison: 'outside the bone' };
  if (ctx.osNrm) {                                         // entry on the cortex: not too oblique
    const i = et.iMax, c = Math.abs(ctx.osNrm[i] * o[0] + ctx.osNrm[i + 1] * o[1] + ctx.osNrm[i + 2] * o[2]);
    if (Math.acos(Math.min(1, c)) * DEG > ANGLE_ENTREE_MAX) return { ok: false, raison: 'entry too oblique to the cortex' };
  }
  const pointe = V.add(a, V.mul(o, et.tmin - 5)), entree = V.add(a, V.mul(o, et.tmax)), haut = V.add(a, V.mul(o, et.tmax + 15));
  for (const pl of ctx.plans) {
    const n = V.norm(pl.n), sa = V.dot(V.sub(pointe, pl.p), n), se = V.dot(V.sub(entree, pl.p), n);
    if (Math.min(sa * cote, se * cote) < 2) return { ok: false, raison: 'too close to the cut' };
  }
  // the other cuts (closing wedge): behind the hinge, the two planes cross; the tip of a pin
  // that goes beyond the opposite cortex must not enter the path of the blade of the other cut (complete cut)
  for (const pl of ctx.autresPlans || []) {
    const n = V.norm(pl.n), sa = V.dot(V.sub(pointe, pl.p), n), sh = V.dot(V.sub(haut, pl.p), n);
    if (sa * sh <= 0 || Math.min(Math.abs(sa), Math.abs(sh)) < 1.6) return { ok: false, raison: 'tip in the path of the blade of the other cut' };
  }
  // pin (tip -> entry) then sleeve of the guide (entry -> 15 mm above, radius RAYON_MANCHON): the sleeve must
  // neither rest on the cartilage nor touch a neighbouring bone (1 mm of soft tissues)
  if (ctx.art && ctx.art.length && (nuageProche(ctx.art, pointe, entree, MARGE_BROCHE_CARTILAGE)
    || nuageProche(ctx.art, entree, haut, RAYON_MANCHON + 0.5))) return { ok: false, raison: 'in the cartilage' };
  // neighbouring bones: the pin is checked up to 8 mm beyond the opposite cortex (5 mm planned + 3 mm of error of
  // drilling depth): a pin aimed at the fibula must not be able to skewer it if drilled a little too far
  const pointeSecu = V.add(a, V.mul(o, et.tmin - 8));
  for (const vp of ctx.voisins) {
    if (nuageProche(vp, pointeSecu, entree, MARGE_BROCHE_VOISIN) || nuageProche(vp, entree, haut, RAYON_MANCHON + 1)) return { ok: false, raison: 'in a neighbouring bone' };
  }
  // plate zone: the pin outside the bone and the sleeve of the reduction guide around it (up to 25 mm above
  // the entry) stay 1 mm away from the zone
  if (ctx.plaque) {
    for (let s1 = 0; s1 <= 25; s1 += 1) if (distBoite(V.add(entree, V.mul(o, s1)), ctx.plaque) < RAYON_MANCHON + 1) return { ok: false, raison: 'on the plate zone' };
  }
  return { ok: true, entree, sortie: V.add(a, V.mul(o, et.tmin)), longueurOs: et.tmax - et.tmin };
}
// sleeve (from the entry into the bone to its height) far enough from the slot towers of the guide
function manchonLibre(ev, d, tours, hauteur) {
  const o = V.neg(d);
  for (const t of tours || []) {
    for (let s1 = 0; s1 <= hauteur; s1 += 1.5) if (distTour(V.add(ev.entree, V.mul(o, s1)), t) < RAYON_MANCHON + 0.5) return false;
  }
  return true;
}
// Reduction pins: TWO per fragment (P1, P2 proximal; D1, D2 distal), the only choice of the project since
// 09/12/2026. A single pin lets the fragment turn around it; two parallel pins block this rotation.
// The reduction guide slid onto the four pins then holds the two fragments relative to each other.
export const NOM_BROCHES = '2 per fragment (4 pins)';
// minimum distance from a pin to the end of the bone (joint end), along the axis of its fragment: same
// value as DISTANCE_MIN_ARTICULATION_MM of step 7 (parametres.py), which checks it on the guide built
export const DISTANCE_MIN_EXTREMITE_MM = 10;
// Places the four reduction pins at the most ERGONOMIC position, that is the simplest to place and to
// check for the surgeon, among those that respect all the safety rules (evaluerBroche,
// manchonLibre, end of the bone, removal of the guide).
// Mandatory rule: the SAME spacing between the two proximal pins and between the two distal ones. The reduction
// guide is then symmetric and the action is the same on both fragments. No asymmetric placement is
// offered: without a valid common spacing, the placement is reported as incomplete.
// Spacing (parameter “Pin spacing”):
//   • imposed: the value eb, exactly, for both pairs; if it is impossible (safety rules, screws of the
//     plate), the automatic spacing is used and a warning says so;
//   • automatic: eb is the preferred value; the software also tries 10, 8 and 6.5 mm and, if the screws of the plate
//     are given, 1 and 2 times the distance between two screws (each pin then falls between two screws), then keeps the
//     placement with the lowest cost.
// Screws of the plate (option): each pin keeps, inside the bone, at least “mv” mm of bone with each screw (degagementVis),
// wherever the plate is placed around the bone, including exactly over the reduction guide.
// Among the valid placements, the one with the lowest ERGONOMIC COST is kept, a sum of inconvenience points:
//   • distance from the 1st pin to the cut, compared with the preferred distance (1.2 × width of the bone): 2 points per
//     mm closer (the bone bridge between the hole and the cut gets thinner: risk of crack), 1 point per mm further (the
//     guide and the incision get longer);
//   • 3 points per mm of offset of the pair from the centre line of the bone (the pin crosses less bone);
//   • 10 points for a side-by-side pair (short fragment): each pin then passes at half the spacing from the
//     centre line, instead of being on this line as in a pair one behind the other;
//   • 2 points per mm of spacing below the preferred value eb (8 mm: 4 points; 6.5 mm: 7 points): closer pins
//     hold the rotation of the fragment less well; 1 point per mm above (longer guide);
//   • 1 point per degree of rotation β of the pins around the bone up to 20°, then 3 points per degree beyond: at
//     β = 0, the surgeon drills straight ahead, perpendicular to the bearing face of the guide; beyond 20°, the
//     pin enters far from the face exposed by the approach and the guide must extend to carry its sleeve.
// Each fragment counts for itself: the total cost is the sum of the two pairs, plus the spacing and the rotation.
// The 2nd pin of a fragment is behind the 1st one along the bone (“axiale”) or, on a short fragment, side by side
// at the same level (“transversale”, at most 60 % of the width of the bone). In both cases, the distance between the two
// axes is exactly the spacing chosen (on a curved bone like the radius, the 2nd pin follows the centre line).
// Direction: towards the bearing face, rotated around the bone by β (0, ±5°… ±45°) to avoid the cartilage and the
// neighbouring bones. The distal pins are drilled with the inverse of the correction: all of them are parallel after the
// correction. If no β allows the removal of the guide, the pins are tilted by γ along the bone and the distal
// sleeves shortened: these are fallback solutions, tried in this order, not comfort choices.
// Search: the positions are tried by increasing cost and the search stops as soon as it can no longer do
// better than the best placement found (branch and bound); each position is evaluated only once (cache).
const MALUS_PLUS_PRES = 2, MALUS_PLUS_LOIN = 1, MALUS_DECALAGE = 3, MALUS_COTE_A_COTE = 10, MALUS_ECART = 2, MALUS_ECART_PLUS = 1;
const coutRotation = (beta) => { const b = Math.abs(beta); return b <= 20 ? b : 20 + 3 * (b - 20); };
function placerBroches(g) {
  const { u, face, Tinv, largeur } = g;
  // direction of the proximal pins: towards the bone from the bearing face, rotated by β around the bone, then tilted by γ
  // along the bone (γ > 0: tip towards distal), only if the removal of the guide requires it
  const dirProx = (beta, gamma = 0) => {
    const d0 = M3.mv(RT.aboutAxis([0, 0, 0], u, beta * RAD).R, V.neg(face));
    return gamma ? V.norm(V.add(V.mul(d0, Math.cos(gamma * RAD)), V.mul(u, Math.sin(gamma * RAD)))) : d0;
  };
  const ePref = Math.min(Math.max(INSTRUMENT.facteurBroches * largeur, RAYON_MANCHON + DEMI_TOUR + 3), 40);
  const es = [];
  for (let e = ePref; e >= 3; e -= 1) es.push(e);
  for (let e = ePref + 2; e <= ePref + 20; e += 2) es.push(e);
  // plate zone: pins beyond its ends (or on the side, through the rotation β)
  if (g.plaqueProx) {
    const e0 = Math.ceil(g.plaqueProx.demi[0] + RAYON_MANCHON + 1.5);
    for (let e = e0; e <= e0 + 16; e += 2) if (!es.includes(e)) es.push(e);
  }
  // screws of the plate: positions in the middle of each interval between the cut and the 1st screw, between two
  // neighbouring screws, and just after the last screw (a pin there is as far as possible from the screws)
  const vis = g.vis;
  if (vis) {
    const libre = vis.rb + vis.rv + vis.marge, bornes = [0, ...vis.distances];
    bornes.forEach((a, k) => {
      const b = k + 1 < bornes.length ? bornes[k + 1] : a + 2 * libre + 2;
      const m = Math.round(5 * (a + b)) / 10;
      if (m >= 3 && !es.includes(m)) es.push(m);
    });
  }
  // spacings tried, the same for both pairs; the minimum spacing leaves the two sleeves (Ø 5.8 mm) side by side
  const ecMin = Math.max(INSTRUMENT.ecartBrochesMin, 2 * RAYON_MANCHON + 0.7);
  const ecPref = Math.max(INSTRUMENT.ecartBroches, ecMin);
  const coutEcart = (ec) => (ec <= ecPref ? MALUS_ECART * (ecPref - ec) : MALUS_ECART_PLUS * (ec - ecPref));
  const auto = [ecPref, 10, 8, ecMin, ...(vis ? [vis.pas, 2 * vis.pas] : [])].filter((x) => x >= ecMin - 1e-9 && x <= 20 + 1e-9);
  const ecartsAuto = [...new Set(auto.map((x) => Math.round(10 * x) / 10))].sort((a, b) => coutEcart(a) - coutEcart(b) || b - a);
  const decalages = [0, 2, -2, 4, -4].filter((x) => Math.abs(x) <= 0.2 * largeur);
  // positions (e, x) of the 1st pin, by increasing cost (at equal cost: the least offset, then the closest to the
  // cut)
  const cout = (e, x) => (e < ePref ? MALUS_PLUS_PRES * (ePref - e) : MALUS_PLUS_LOIN * (e - ePref)) + MALUS_DECALAGE * Math.abs(x);
  const positions = es.flatMap((e) => decalages.map((x) => ({ e, x, c: cout(e, x) })))
    .sort((a, b) => a.c - b.c || Math.abs(a.x) - Math.abs(b.x) || a.e - b.e);
  const cache = new Map(), centres = new Map();
  // centre of the section at e mm from the cut: independent of the orientation of the pins, computed only once
  const centreDe = (frag, e) => { const k = `${frag}|${e}`; let c = centres.get(k); if (!c) { c = g.centre(frag, e); centres.set(k, c); } return c; };
  // check of a pin (point of its axis pt, direction dd), cached
  const evaluer = (frag, orient, dd, pt) => {
    const cle = `${frag}|${orient}|${pt.map((c) => c.toFixed(2)).join(',')}`;
    let ev = cache.get(cle);
    if (!ev) {
      const propres = frag === 'proximal' ? g.plansProx : g.plansDist;
      // end of the bone: the pin stays at least DISTANCE_MIN_EXTREMITE_MM from the end of its fragment, measured
      // along the axis of the fragment as in step 7 (0.5 mm margin for the roundings)
      const bout = g.bouts ? (frag === 'proximal' ? V.dot(pt, u) - g.bouts.proximal : g.bouts.distal - V.dot(pt, g.v)) : Infinity;
      ev = bout < DISTANCE_MIN_EXTREMITE_MM + 0.5
        ? { ok: false, raison: `${bout.toFixed(1)} mm from the end of the bone (minimum ${DISTANCE_MIN_EXTREMITE_MM} mm)` }
        : evaluerBroche(pt, dd, { ...g.ctx, plans: propres, autresPlans: (g.tousPlans || []).filter((x) => !propres.includes(x)), distal: frag === 'distal',
          plaque: frag === 'proximal' ? g.plaqueProx : g.plaqueDist });
      // screws of the plate: enough bone between the pin and each screw, in the corrected configuration
      if (ev.ok && vis) {
        const dg = degagementVis(vis, frag, ev.entree, ev.sortie);
        ev = dg < vis.marge - 1e-9 ? { ok: false, raison: `${Math.max(dg, 0).toFixed(1)} mm from a plate screw (minimum ${String(vis.marge)} mm)` } : { ...ev, degagementVis: dg };
      }
      cache.set(cle, ev);
    }
    return ev;
  };
  // points of the two pins of a pair: the 1st at e from the cut, offset by x; the 2nd at exactly “ecart” from the 1st
  const pointsPaire = (frag, dd, t, type, ecart, e, x) => {
    const c1 = centreDe(frag, e);
    if (type === 'transversale') return [V.add(c1, V.mul(t, x + ecart / 2)), V.add(c1, V.mul(t, x - ecart / 2))];
    const p1 = V.add(c1, V.mul(t, x));
    // direction along the bone (from the section at e to the one at e + ecart), without its component along the pins: the
    // distance between the two parallel axes is then exactly the spacing
    const a = V.sub(centreDe(frag, e + ecart), c1);
    const aPerp = V.norm(V.sub(a, V.mul(dd, V.dot(a, dd))));
    return [p1, V.add(p1, V.mul(aPerp, ecart))];
  };
  // cheapest valid pair of a fragment for a given spacing (one behind the other or side by side), only
  // looking at the positions that cost less than “plafond”; failing that, the pair with the most valid pins
  const paire = (frag, orient, d, hauteurManchon, ecart, plafond) => {
    let meilleur = null, valable = null;
    const dd = frag === 'proximal' ? d : M3.mv(Tinv.R, d);
    const t = V.norm(V.cross(dd, frag === 'proximal' ? u : g.v));         // ⊥ to the pin and to the bone
    for (const type of ['axiale', 'transversale']) {
      // side by side wider than 60 % of the bone: the two pins would leave the shaft
      if (type === 'transversale' && ecart > 0.6 * largeur) continue;
      const malus = type === 'transversale' ? MALUS_COTE_A_COTE : 0;
      for (const { e, x, c } of positions) {
        if (c + malus >= Math.min(plafond, valable ? valable.cout : Infinity)) break;    // can no longer do better
        const pts = pointsPaire(frag, dd, t, type, ecart, e, x);
        const ev = pts.map((pt) => {
          const r = evaluer(frag, orient, dd, pt);
          return r.ok && !manchonLibre(r, dd, g.tours, hauteurManchon) ? { ok: false, raison: 'sleeve against the slot tower' } : r;
        });
        const nOk = ev.filter((y) => y.ok).length;
        const r = { ok: nOk === 2, pts, dir: dd, ev, e, ecart, disposition: type, decalage: x, nOk, hauteurManchon, cout: c + malus };
        if (r.ok) { valable = r; break; }
        if (!meilleur || nOk > meilleur.nOk) meilleur = r;
      }
    }
    return valable || meilleur || { ok: false, pts: [], dir: dd, ev: [], e: 0, ecart, disposition: 'axiale', decalage: 0, nOk: 0, hauteurManchon, cout: Infinity };
  };
  // memory of the pairs: a valid pair is the best possible one and is used for any ceiling; a failure is only reused
  // for a ceiling lower than the one it was searched with
  const memo = new Map();
  const paireMemo = (frag, orient, d, h, ecart, plafond = Infinity) => {
    const k = `${frag}|${orient}|${h}|${ecart}`;
    const m = memo.get(k);
    if (m && (m.r.ok || m.plafond >= plafond)) return m.r;
    const r = paire(frag, orient, d, h, ecart, plafond);
    memo.set(k, { r, plafond });
    return r;
  };
  // sleeves of 15 mm (guidance ≈ 0.9°); if a sleeve hits the slot tower (very tilted pins of a large wedge),
  // they are shortened to 10 then 8 mm (≈ 1.4°). The proximal pair keeps 15 mm.
  // Removal of the cutting guide: after cutting the bridges, each half comes out along its pins. At least
  // one half must move away from the other when coming out (otherwise they collide in the separation slot, 0.8 mm of
  // clearance over 15 to 20 mm of travel): drift towards the other half ≤ RETRAIT_DERIVE_MAX (≈ 2°) for one of the two.
  const nSep = V.norm(g.plansProx[0].n);
  const retirable = (d) => Math.max(V.dot(d, nSep), -V.dot(M3.mv(Tinv.R, d), nSep)) >= -RETRAIT_DERIVE_MAX;
  // If no rotation β allows the removal (large opening wedge placed through another approach, for example), the pins
  // are tilted by γ = ± 10 then ± 20° along the bone: the corresponding half then moves back when coming out.
  const BETAS = [0, 5, -5, 10, -10, 15, -15, 20, -20, 25, -25, 30, -30, 35, -35, 40, -40, 45, -45];
  const GAMMAS = [0, 10, -10, 20, -20];
  // Search for a list of spacings: placement with the lowest cost, with the same spacing for both pairs, for
  // each fallback solution (removal, γ, height of the sleeves) taken in order. β is sorted by increasing |β|:
  // as soon as the rotation alone costs as much as the best placement found, no following β can do better; the
  // spacings are sorted by increasing cost.
  const chercher = (ecarts) => {
    for (const exigerRetrait of [true, false]) {
      for (const gamma of exigerRetrait ? GAMMAS : [0]) {
        for (const hauteur of [15, 10, 8]) {
          let meilleur = null;
          for (const beta of BETAS) {
            const cRot = coutRotation(beta);
            if (meilleur && cRot >= meilleur.cout) break;
            const d = dirProx(beta, gamma), orient = `${beta}|${gamma}`;
            if (exigerRetrait && !retirable(d)) continue;
            for (const ec of ecarts) {
              const base = cRot + coutEcart(ec);
              const plafond = meilleur ? meilleur.cout - base : Infinity;
              if (plafond <= 0) break;                     // following spacings: even more expensive
              const pp = paireMemo('proximal', orient, d, 15, ec, plafond);
              if (!pp.ok) continue;
              const pd = paireMemo('distal', orient, d, hauteur, ec, plafond - pp.cout);
              if (!pd.ok) continue;
              const c = base + pp.cout + pd.cout;
              if (!meilleur || c < meilleur.cout) meilleur = { beta, gamma, pp, pd, score: 20, retrait: retirable(d), cout: c };
            }
          }
          if (meilleur) return meilleur;
        }
      }
    }
    // no complete placement: the one with the most valid pins, still with the same spacing for both
    // pairs (reported as incomplete)
    let partiel = null;
    for (const hauteur of [15, 10, 8]) {
      for (const beta of BETAS) {
        const d = dirProx(beta, 0), orient = `${beta}|0`;
        for (const ec of ecarts) {
          const pp = paireMemo('proximal', orient, d, 15, ec), pd = paireMemo('distal', orient, d, hauteur, ec);
          const score = (pp.ok ? 10 : pp.nOk || 0) + (pd.ok ? 10 : pd.nOk || 0);
          if (!partiel || score > partiel.score) partiel = { beta, gamma: 0, pp, pd, score, retrait: retirable(d) };
        }
      }
    }
    return partiel;
  };
  // imposed spacing: the value eb exactly; impossible -> automatic spacing, reported
  if (Math.round(INSTRUMENT.ecartMode) === 1) {
    const impose = Math.round(10 * clamp(INSTRUMENT.ecartBroches, ecMin, 20)) / 10;
    const r = chercher([impose]);
    if (r && r.pp.ok && r.pd.ok) return { ...r, mode: 'imposed', impose };
    const r2 = chercher(ecartsAuto);
    return { ...r2, mode: 'imposed', impose, imposeImpossible: true };
  }
  return { ...chercher(ecartsAuto), mode: 'automatic' };
}

// ------------------------------------- surgical (biological) constraints at the level of the cut --
// What may prevent cutting at a given level: cartilage and joint capsule, insertions (patellar ligament
// on the tibial tuberosity, collateral ligaments at the epicondyles), physes of a growing dog, room for the
// fixation of each fragment, quality of the healing (metaphysis / shaft), structures to protect depending on the approach.
// niveau: 'bloquant' (do not cut here), 'attention', 'info', 'ok'.
export const FRAGMENT_MIN_MM = 25;          // minimum length of a fragment: plate with ≥ 3 bicortical screws and its
                                            // pins (reasoned choice of the project, to be adapted to the implant)
export const MARGE_TUBEROSITE_MM = 8;       // tibial tuberosity (insertion of the patellar ligament)
export const MARGE_EPICONDYLE_MM = 6;       // femoral epicondyles (origin of the collateral ligaments)
// physes of a growing dog: approximate zones as a fraction of the length from each end (not segmented:
// to be checked on the scan, where open physes are visible)
export const ZONE_PHYSE = { femur: { prox: 0.10, dist: 0.17 }, tibia: { prox: 0.10, dist: 0.07 }, radius: { prox: 0.08, dist: 0.12 }, humerus: { prox: 0.12, dist: 0.10 } };
export const STRUCTURES_ABORD = {
  tibia: {
    'medial': 'medial saphenous vein and artery and saphenous nerve, which cross the medial face; behind the bone, popliteal then cranial tibial arteries (protect the opposite cortex with a Hohmann retractor)',
    'lateral': 'cranial tibial and extensor muscles; cranial tibial artery and fibular (peroneal) nerve between the tibia and the fibula',
  },
  radius: {
    'medial': 'cephalic vein and superficial radial nerve (craniomedial); median artery, vein and nerve behind the bone, under the flexor carpi radialis (protect the opposite cortex with a Hohmann retractor)',
    'cranial': 'extensor tendons (extensor carpi radialis, common digital extensor) to retract; cephalic vein and superficial radial nerve',
  },
  humerus: {
    'lateral': 'radial nerve, which crosses the lateral face of the distal third under the brachialis muscle (locate and protect it); cephalic vein',
    'medial': 'brachial artery and vein, median, ulnar and musculocutaneous nerves on the medial face (retract them together)',
  },
  femur: {
    'lateral': 'sciatic nerve behind the femur (protect the caudal cortex); vastus lateralis and biceps femoris to retract',
    'medial': 'femoral artery and vein and saphenous nerve; in the distal femur, descending genicular artery',
  },
};
export function contraintesCoupe(x) {
  const { bone, L, ax, cp } = x;
  const out = [];
  const Lg = ax.y_top - ax.y_bot, y = cp.Pc[1];
  const f1 = (v_) => v_.toFixed(1);
  // 1. joint cartilage (and capsule): the cut must stay MARGE_COUPE_CARTILAGE away from it
  if (Number.isFinite(cp.dCart)) {
    out.push(cp.dCart < MARGE_COUPE_CARTILAGE || cp.dansCoin
      ? { niveau: 'bloquant', id: 'cartilage', texte: `joint cartilage ${f1(cp.dCart)} mm from the cut (minimum ${MARGE_COUPE_CARTILAGE} mm)${cp.dansCoin ? ', and inside the wedge to remove' : ''}: joint fracture, osteoarthritis; move the cut towards the shaft` }
      : { niveau: 'ok', id: 'cartilage', texte: `joint cartilage ${f1(cp.dCart)} mm from the cut (≥ ${MARGE_COUPE_CARTILAGE} mm)` });
  }
  // 2. room for the fixation: each fragment must receive the plate (≥ 3 screws) and its pins
  for (const [nom, l] of [['proximal', ax.y_top - y], ['distal', y - ax.y_bot]]) {
    if (l < FRAGMENT_MIN_MM) out.push({ niveau: 'attention', id: `fragment_${nom}`, texte: `${nom} fragment of only ${f1(l)} mm: little room for the plate (≥ 3 screws) and the pins` });
  }
  // 3. insertions of tendons and ligaments
  if (bone === 'tibia' && L.tuberosity) {
    const d = Math.min(...cp.plans.map((pl) => Math.abs(V.dot(V.sub(L.tuberosity, pl.p), V.norm(pl.n)))));
    if (d < MARGE_TUBEROSITE_MM) out.push({ niveau: 'bloquant', id: 'tuberosite', texte: `cut ${f1(d)} mm from the tibial tuberosity: insertion of the patellar ligament (extensor mechanism) weakened or detached` });
  }
  if (bone === 'femur' && L.epi_med && L.epi_lat) {
    const d = Math.min(...[L.epi_med, L.epi_lat].flatMap((p) => cp.plans.map((pl) => Math.abs(V.dot(V.sub(p, pl.p), V.norm(pl.n))))));
    if (d < MARGE_EPICONDYLE_MM) out.push({ niveau: 'attention', id: 'epicondyles', texte: `cut ${f1(d)} mm from an epicondyle: origin of the collateral ligaments of the stifle` });
  }
  // 4. physes (growing dog): a cut through the physis stops the growth (secondary deformity)
  const zp = ZONE_PHYSE[bone];
  if (x.croissance && zp) {
    if (ax.y_top - y < zp.prox * Lg + 3) out.push({ niveau: 'bloquant', id: 'physe_proximale', texte: `zone of the proximal physis (growing dog, zone estimated at ${Math.round(zp.prox * 100)} % of the length): growth arrest` });
    if (y - ax.y_bot < zp.dist * Lg + 3) out.push({ niveau: 'bloquant', id: 'physe_distale', texte: `zone of the distal physis (growing dog, zone estimated at ${Math.round(zp.dist * 100)} % of the length): growth arrest` });
  }
  // 5. healing: metaphysis (well vascularised cancellous bone) or shaft (cortical bone, slower)
  const fr = (ax.y_top - y) / Lg;
  const meta = fr < 0.2 || fr > 0.8;
  out.push({ niveau: 'info', id: 'consolidation', texte: meta ? 'metaphysis: well-vascularised cancellous bone, large contact area: fast healing' : 'diaphysis: cortical bone, slower healing (bone contact and stability of the fixation are important)' });
  if (bone === 'tibia' && fr > 0.66 && fr <= 0.8) out.push({ niveau: 'attention', id: 'tiers_distal', texte: 'distal third of the tibia: few muscles around the bone, poor periosteal blood supply: slower healing' });
  // 6. translation of rule 2: bone contact
  if (x.regle === 2) {
    const r = x.translation / x.largeur;
    out.push({ niveau: r > 0.5 ? 'bloquant' : r > 0.25 ? 'attention' : 'info', id: 'translation', texte: `translation of ${f1(x.translation)} mm at the osteotomy (${Math.round(100 * r)} % of the bone width)${r > 0.5 ? ': not enough bone contact' : ''}` });
  }
  // 7. structures to protect during the approach and the cut
  const s_ = x.abord && STRUCTURES_ABORD[bone]?.[x.abord];
  if (s_) out.push({ niveau: 'info', id: 'abord', texte: `${x.abord} approach: ${s_}` });
  if (x.nonUsuel) out.push({ niveau: 'attention', id: 'abord', texte: 'unusual approach for this wedge type: wider dissection, structures on the opposite side to protect' });
  return out;
}

// ------------------------------------------------------------- opening or closing? --
// Choice of the wedge type, criterion by criterion; the first one that separates them decides (the others are still shown):
//   1. access: the blade must enter through a usual approach, from the side opposite to the hinge (feasible);
//   2. cortical hinge kept (stability, no translation);
//   3. rule 1 (cut at the CORA) rather than rule 2 (translation at the osteotomy);
//   4. closing wedge thick enough for two saw slots (≥ 1.5 mm of material between them);
//   5. reasonable opening (≤ OUVERTURE_MAX_FRAC of the width): beyond, graft and longer healing;
//   6. by default: closing (bone surfaces in contact, primary stability, no graft).
export const OUVERTURE_MAX_FRAC = 0.40;    // reasoned choice of the project (to be validated with a surgeon): 40 % of the width,
                                           // that is ≈ 6 mm for a 15 mm tibia (the opening wedges of the pes varus come close to 30 %)
export function recommanderCoin(osteo, opts = {}) {
  const F = osteo.fermeture, O = osteo.ouverture;
  if (!F && !O) return null;
  if (!F || !O) return { kind: F ? 'fermeture' : 'ouverture', decisif: 'seul', criteres: [] };
  const pref = (bF, bO) => (bF === bO ? null : bF ? 'fermeture' : 'ouverture');
  const fente = INSTRUMENT.lame + INSTRUMENT.jeuFente;
  const criteres = [
    { id: 'abord', nom: 'Access: the blade enters through a usual approach, on the side opposite to the hinge', fermeture: F.faisable, ouverture: O.faisable, prefere: pref(F.faisable, O.faisable) },
    { id: 'charniere', nom: 'Cortical hinge kept (stability, no translation)', fermeture: F.charniereConservee, ouverture: O.charniereConservee, prefere: pref(F.charniereConservee, O.charniereConservee) },
    { id: 'regle', nom: 'Rule 1: cut at the CORA, without translation', fermeture: F.regle === 1, ouverture: O.regle === 1, prefere: pref(F.regle === 1, O.regle === 1) },
    { id: 'coinFin', nom: 'Closing wedge thick enough for two slots (≥ 1.5 mm of material)', fermeture: F.base - fente >= 1.5, ouverture: true, prefere: F.base - fente < 1.5 ? 'ouverture' : null },
    { id: 'ouverture', nom: `Opening ≤ ${Math.round(OUVERTURE_MAX_FRAC * 100)} % of the bone width (otherwise graft, long healing)`, fermeture: true, ouverture: O.base <= OUVERTURE_MAX_FRAC * O.sectionCoupe.largeur, prefere: O.base > OUVERTURE_MAX_FRAC * O.sectionCoupe.largeur ? 'fermeture' : null },
    { id: 'stabilite', nom: 'Failing that: surfaces in contact, primary stability, no graft', fermeture: true, ouverture: false, prefere: 'fermeture' },
  ];
  const d = criteres.find((x) => x.prefere);
  return { kind: d.prefere, decisif: d.id, criteres };
}

// Radius: balanced compromise (choice of the team, 26/11/2026). A radius deformed at two levels (bowed shaft AND
// carpal joint tilted relative to the distal shaft) cannot have, with a single wedge, both the joint
// angle (LDRA front, CdDRA side) and the angle between the axes of the shaft (valgus front, procurvatum
// side) within the norm: correcting more brings one closer and moves the other away. In each view, the joint target that
// builds the distal axis is shifted by δ to make the worst of the two differences from the norm (in standard
// deviations), measured on the corrected bone, as small as possible. δ only depends on the bone and on the normal values:
// computed once (4 more plannings, ≈ 3 s), cached on the model.
export function planifier(model, cas, opts = {}) {
  const refN = opts.reference && opts.reference.type === 'normales' ? opts.reference : null;
  if (cas.bone !== 'radius' || !refN || opts._interne || opts.equilibre === false) return planifierBase(model, cas, opts);
  const eq = equilibreRadius(model, cas, opts);
  const P = planifierBase(model, cas, { ...opts, ajustLDRA: eq.dF, ajustCdDRA: eq.dS, ajustCoraLibre: eq.coraLibre });
  P.equilibre = eq;
  return P;
}
function equilibreRadius(model, cas, opts) {
  const refN = opts.reference;
  const cle = JSON.stringify([cas.id, opts.sansDeformite ? 0 : [opts.thetaF, opts.thetaS, opts.niveau, opts.torsion], refN.valeurs, refN.sd]);
  model._equilibre = model._equilibre || {};
  if (model._equilibre[cle]) return model._equilibre[cle];
  const base = { ...opts, decalageCoupe: null, tMaxPct: 0, charniere: null, _interne: true };
  const res = { dF: 0, dS: 0, avant: null, apres: null };
  const ks = [...CLES.radius.F, ...CLES.radius.S];
  const P0 = planifierBase(model, cas, base);
  const O0 = P0.osteo.fermeture || P0.osteo.ouverture;
  const N = P0.mesures.normal, sd = P0.sdRef;
  if (!O0 || !ks.every((k) => Number.isFinite(N[k]) && sd[k] > 0)) { model._equilibre[cle] = res; return res; }
  const zs = (post) => ks.map((k) => (post[k] - N[k]) / sd[k]);
  // first the number of angles outside the norm (± 2 standard deviations), then the worst difference, then the sum of the differences
  const cout = (z) => 10 * z.filter((x) => Math.abs(x) > 2).length + Math.max(...z.map(Math.abs)) + 0.02 * z.reduce((s, x) => s + Math.abs(x), 0);
  // quick evaluation: same cut as the base planning, only the rotation of the distal fragment changes (distal axis
  // built with the targets shifted by δ, same derotation); angles measured again on the corrected bone
  const ax = reference(model, 'radius').ax, L = P0.L, u = P0.axeProx.d, pl = O0.plans[O0.plans.length - 1];
  const nl = V.norm(pl.n);
  const evalue = (dF, dS) => {
    // base correction O0.T, then small rotation around the hinge that brings the new distal axis onto the proximal axis
    const A = axesRadius(L, { ...refN.valeurs, LDRA: refN.valeurs.LDRA + dF, CdDRA: refN.valeurs.CdDRA + dS });
    const w = M3.mv(O0.T.R, A.dist.d), k = V.cross(w, u);
    const T = V.len(k) < 1e-9 ? O0.T : RT.compose(RT.aboutAxis(O0.charniere, V.norm(k), V.angle(w, u) * RAD), O0.T);
    const Lx = {};
    for (const [key, q] of Object.entries(L)) Lx[key] = V.dot(V.sub(q, pl.p), nl) > 0 ? RT.apply(T, q) : [...q];
    return cout(zs(mesurer('radius', { ...Lx, ...diaphyseCorrigee(P0.main, O0.plans, T, ax) }, P0.axeProx)));
  };
  // pattern search (step of 8° reduced down to 0.25°) over (δF, δS) ∈ [−20, 15]²
  let x = [0, 0], fx = evalue(0, 0), pas = 8;
  while (pas >= 0.25) {
    let mieux = false;
    for (const [a, b] of [[pas, 0], [-pas, 0], [0, pas], [0, -pas]]) {
      const y = [x[0] + a, x[1] + b];
      if (y.some((c) => c < -20 || c > 15)) continue;
      const fy = evalue(...y);
      if (fy < fx - 1e-6) { x = y; fx = fy; mieux = true; break; }
    }
    if (!mieux) pas /= 2;
  }
  // check with a complete planning (the CORA, hence the cut, follows the new axes): kept if it reduces
  // the worst difference from the norm, measured like the display
  // two variants: base CORA kept (same cutting level) or free CORA (it follows the new axes); the best
  // of the three (base included), measured like the display, is kept
  const pire = (post) => Math.max(...zs(post).map(Math.abs));
  let meilleur = { f: cout(zs(O0.post)), post: O0.post, libre: false, d: [0, 0] };
  if (x[0] || x[1]) {
    for (const libre of [false, true]) {
      let P1 = null;
      try { P1 = planifierBase(model, cas, { ...base, ajustLDRA: x[0], ajustCdDRA: x[1], ajustCoraLibre: libre }); } catch (e) { P1 = null; }
      const O1 = P1 && (P1.osteo.fermeture || P1.osteo.ouverture);
      if (O1) { const f1 = cout(zs(O1.post)); if (f1 < meilleur.f) meilleur = { f: f1, post: O1.post, libre, d: x }; }
    }
  }
  // refinement with the complete planning (the cut and the derotation follow): step of 1° then 0.5° around the best one
  let budget = 4;                                           // complete plannings at most (≈ 0.8 s each)
  if (meilleur.d[0] || meilleur.d[1]) {
    for (const pas of [1, 0.5]) {
      let ameliore = true;
      while (ameliore && budget > 0) {
        ameliore = false;
        for (const [a, b] of [[pas, 0], [-pas, 0], [0, pas], [0, -pas]]) {
          if (budget-- <= 0) break;
          const y = [meilleur.d[0] + a, meilleur.d[1] + b];
          let P1 = null;
          try { P1 = planifierBase(model, cas, { ...base, ajustLDRA: y[0], ajustCdDRA: y[1], ajustCoraLibre: meilleur.libre }); } catch (e) { P1 = null; }
          const O1 = P1 && (P1.osteo.fermeture || P1.osteo.ouverture);
          if (O1) { const f1 = cout(zs(O1.post)); if (f1 < meilleur.f - 1e-6) { meilleur = { ...meilleur, f: f1, post: O1.post, d: y }; ameliore = true; break; } }
        }
      }
    }
  }
  Object.assign(res, { dF: +meilleur.d[0].toFixed(2), dS: +meilleur.d[1].toFixed(2), coraLibre: meilleur.libre,
    avant: +pire(O0.post).toFixed(2), apres: +pire(meilleur.post).toFixed(2) });
  model._equilibre[cle] = res;
  return res;
}
// Radius and humerus, reference “healthy bone” (synthetic bone, or segmented bone with a test deformity): the mechanical
// axis of a bowed bone (radius: 10 mm in front of the shaft in the middle) or of a bone with an offset head (humerus)
// passes outside the shaft; two axes attached to it would cross far from the bone (CORA outside the bone as soon as the
// deformity has a side component). The healthy bone is therefore fitted on each segment through its joint landmarks: the
// movement of the distal segment relative to the proximal one is a rotation (angulation) combined with a torsion around the
// healthy mechanical axis (treated separately: derotation); the axis of the angulation is the 3D CORA. The two axes go
// through the point of this axis closest to the centre line of the healthy shaft, in the directions of the healthy
// mechanical axis (same directions, hence same θ, same F and S, as the construction of the other bones). null: no angulation.
const rtCadre = (F) => ({ R: [F.e1[0], F.e2[0], F.e3[0], F.e1[1], F.e2[1], F.e3[1], F.e1[2], F.e2[2], F.e3[2]], t: F.o });   // frame -> world
function axesParRecalage(ref, C3, Cref) {
  const Tp = RT.compose(rtCadre(C3.prox), RT.inv(rtCadre(Cref.prox)));   // healthy bone -> proximal segment
  const Td = RT.compose(rtCadre(C3.dist), RT.inv(rtCadre(Cref.dist)));   // healthy bone -> distal segment
  const M = RT.compose(RT.inv(Tp), Td);                                   // relative movement, frame of the healthy bone
  const d0 = V.norm(ref.axeSain.d), v = V.norm(M3.mv(M.R, d0));
  const th = V.angle(d0, v) * RAD;
  if (th < THETA_MIN * RAD) return null;
  // torsion (around the healthy mechanical axis): first estimate = what remains when the minimum angulation
  // (d0 -> v) is removed; then exact value: the one that leaves a PURE rotation (without sliding along its axis), by the
  // secant method. Without torsion, it is exactly the rotation of the deformity.
  const nMin = V.norm(V.cross(d0, v)), Rtor0 = M3.mul(M3.T(M3.axisAngle(nMin, th)), M.R), w0 = V.norm(V.perp([1, 0, 0], d0));
  const alpha = Math.atan2(V.dot(V.cross(w0, M3.mv(Rtor0, w0)), d0), V.dot(w0, M3.mv(Rtor0, w0)));
  const sansTorsion = (b) => RT.compose(M, RT.inv(RT.aboutAxis(ref.axeSain.p, d0, b)));
  const axeRot = (R) => [R[7] - R[5], R[2] - R[6], R[3] - R[1]];
  const glissement = (b) => { const Q = sansTorsion(b), a = axeRot(Q.R), l = V.len(a); return l < 1e-12 ? 0 : V.dot(Q.t, a) / l; };
  let b0 = 0, b1 = alpha, f0 = glissement(b0), f1 = glissement(b1);
  if (Math.abs(f0) <= Math.abs(f1)) { [b0, b1, f0, f1] = [b1, b0, f1, f0]; }
  for (let i = 0; i < 40 && Math.abs(f1) > 1e-9 && Math.abs(f1 - f0) > 1e-14; i++) {
    const b2 = b1 - f1 * (b1 - b0) / (f1 - f0);
    b0 = b1; f0 = f1; b1 = b2; f1 = glissement(b1);
  }
  const A = sansTorsion(b1);                                               // angulation alone: rotation of axis (x0, n)
  const n = V.norm(axeRot(A.R)), thA = Math.acos(clamp((A.R[0] + A.R[4] + A.R[8] - 1) / 2, -1, 1));
  if (!(thA > 1e-6)) return null;
  const tp = V.sub(A.t, V.mul(n, V.dot(A.t, n)));
  const e1 = V.norm(V.perp(Math.abs(n[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0], n)), e2 = V.cross(n, e1);
  const c = Math.cos(thA), s = Math.sin(thA), t1 = V.dot(tp, e1), t2 = V.dot(tp, e2), den = (1 - c) ** 2 + s * s;
  const x0 = V.add(V.mul(e1, ((1 - c) * t1 - s * t2) / den), V.mul(e2, (s * t1 + (1 - c) * t2) / den));
  // point of the axis closest to the centre line of the healthy shaft
  const ecart = (k) => { const q = V.add(x0, V.mul(n, k)); return V.dist(q, ref.ax.centerAt(q[1])); };
  let kb = 0, eb = Infinity;
  for (let k = -150; k <= 150; k += 1) { const e = ecart(k); if (e < eb) { eb = e; kb = k; } }
  for (let h = 0.5; h > 1e-3; h /= 2) for (const k of [kb - h, kb + h]) { const e = ecart(k); if (e < eb) { eb = e; kb = k; } }
  const X = RT.apply(Tp, V.add(x0, V.mul(n, kb)));
  return {
    prox: { p: X, d: V.norm(M3.mv(Tp.R, d0)), depuis: 'healthy bone registered on the proximal segment (joint landmarks); passes through the CORA (axis of the angulation, in the middle of the shaft)' },
    dist: { p: X, d: V.norm(M3.mv(Tp.R, v)), depuis: 'healthy bone registered on the distal segment (joint landmarks); passes through the CORA (axis of the angulation, in the middle of the shaft)' },
  };
}
function planifierBase(model, cas, opts = {}) {
  appliquerInstrument(opts.parametresGuide);       // dimensions of the generic guide chosen for this case
  const { bone, frontal, sagittal } = cas;
  const R0 = REGLAGES[bone];
  const sansDef = !!opts.sansDeformite;
  const thetaF = sansDef ? 0 : (opts.thetaF ?? R0.thetaF), niveau = opts.niveau ?? R0.niveau;
  const thetaS = sansDef || sagittal === 'none' ? 0 : (opts.thetaS ?? R0.thetaS);
  const refN = opts.reference && opts.reference.type === 'normales' ? opts.reference : null;
  const ref = reference(model, bone);
  const ax = ref.ax;
  const noms = meshesOf(model, bone);

  // 1) bone to plan: deformed bone (known ground truth) or segmented bone as is
  const tauTest = sansDef ? 0 : (opts.torsion ?? 0);
  // test torsion: around the healthy mechanical axis; radius and humerus: around a line with the same direction through
  // the apex, in the middle of the shaft (a twisted bone turns around its shaft; their mechanical axis passes outside the bone)
  const yApex = ax.y_top - niveau * (ax.y_top - ax.y_bot);
  const axeTor = bone === 'radius' || bone === 'humerus' ? { p: ax.centerAt(yApex), d: ref.axeSain.d } : ref.axeSain;
  const p1 = { frontal, sagittal, thetaF, thetaS, niveau, largeur: R0.largeur, torsion: tauTest, axeTorsion: axeTor };
  const D = sansDef ? null : makeDeformity(p1, ax);
  const pos = {};
  for (const n of noms) {
    if (!D) { pos[n] = model.bones[n].pos; continue; }
    pos[n] = new Float32Array(model.bones[n].pos.length);
    deformArray(D, model.bones[n].pos, pos[n]);
  }
  const L = {};
  for (const [k, v] of Object.entries(ref.L0)) L[k] = D ? deformPoint(D, v) : [...v];
  const main = { pos: pos[bone], idx: model.bones[bone].idx };

  // 2) joint lines (3D) in the two planes, joint centres
  const J = JOL[bone];
  const jol = { F: { prox: paire(L, J.F.prox), dist: paire(L, J.F.dist) }, S: { prox: paire(L, J.S.prox), dist: paire(L, J.S.dist) } };
  const centres = commeTibia(bone)
    ? { prox: L.eminence, dist: L.distal_center }
    : { prox: L.head_center, dist: V.mid(L.cond_med_dist, L.cond_lat_dist) };

  // 3) axes of the segments (3D)
  let axeProx, axeDist, milieux = null;
  const anat = bone === 'femur' ? axeAnatomique(main.pos, main.idx, ax) : null;
  if (anat) milieux = anat.milieux;
  if (refN) {
    const ap = anat ? { p: anat.p, d: anat.d, depuis: 'middle of the shaft at 1/3 and 1/2 (two views)' } : null;
    // radius, balanced compromise: shifted joint targets (planifier); the normal values shown do not change
    const cibles = bone === 'radius' && (opts.ajustLDRA || opts.ajustCdDRA)
      ? { ...refN.valeurs, LDRA: refN.valeurs.LDRA + (opts.ajustLDRA || 0), CdDRA: refN.valeurs.CdDRA + (opts.ajustCdDRA || 0) } : refN.valeurs;
    const A = axesNormales(bone, L, ap, cibles, refN.gabarit);
    if (cibles !== refN.valeurs && !opts.ajustCoraLibre) {
      // compromise: only the DIRECTION of the distal axis changes; it goes through the CORA of the base axes (same cutting level)
      const A0 = axesNormales(bone, L, ap, refN.valeurs, refN.gabarit), cc0 = coraPerpCommune(A0.prox.p, A0.prox.d, A0.dist.p, A0.dist.d);
      if (cc0) A.dist = { ...A.dist, p: cc0.C, depuis: `${A.dist.depuis}; balanced compromise (targets LDRA ${opts.ajustLDRA >= 0 ? '+' : ''}${(opts.ajustLDRA || 0).toFixed(1)}°, CdDRA ${opts.ajustCdDRA >= 0 ? '+' : ''}${(opts.ajustCdDRA || 0).toFixed(1)}°)` };
    }
    axeProx = A.prox; axeDist = A.dist;
  } else {
    // from the joint landmarks and the normal orientation of the healthy bone (contralateral limb)
    const C3 = cadresArticulaires(bone, L);
    const rec = bone === 'radius' || bone === 'humerus' ? axesParRecalage(ref, C3, cadresArticulaires(bone, ref.L0)) : null;
    if (rec) {
      axeProx = rec.prox; axeDist = rec.dist;
    } else if (commeTibia(bone)) {
      const sp = SPEC_NORMALES[bone] || SPEC_NORMALES.tibia;
      axeProx = { p: depuisLocal(C3.prox, ref.prox.pt), d: V.norm(depuisLocalDir(C3.prox, ref.prox.dir)), depuis: `proximal JOL + normal orientation (${bone === 'radius' ? 'MPRA, CrPRA' : `${sp.prox.F[0]}, ${sp.prox.S[0]}`})` };
      axeDist = { p: depuisLocal(C3.dist, ref.dist.pt), d: V.norm(depuisLocalDir(C3.dist, ref.dist.dir)), depuis: `distal JOL + normal orientation (${bone === 'radius' ? 'LDRA, CdDRA' : `${sp.dist.F[0]}, ${sp.dist.S[0]}`})` };
    } else {
      axeProx = { p: anat.p, d: anat.d, depuis: 'middle of the shaft at 1/3 and 1/2 (two views)' };
      axeDist = { p: depuisLocal(C3.dist, ref.dist.pt), d: V.norm(depuisLocalDir(C3.dist, ref.dist.dir)), depuis: 'distal JOL + normal orientation (aLDFA, aCdDFA)' };
    }
  }
  const pre = mesurer(bone, L, axeProx);
  // “normal” values shown: healthy bone (measured) or reference values chosen
  const normal = refN ? { ...ref.normal, ...refN.valeurs, longueur: pre.longueur } : ref.normal;
  const sdRef = refN && refN.sd ? refN.sd : Object.fromEntries(Object.entries(LITTERATURE[bone]).map(([k, x]) => [k, x.sd]));
  const anomalies = [...CLES[bone].F, ...CLES[bone].S].filter((k) => Math.abs(pre[k] - normal[k]) > 2 * sdRef[k]);

  // 4) 3D CORA, true angle, projections in the two views
  const u = axeProx.d, v = axeDist.d;
  const theta = V.angle(u, v);
  let cc = theta >= THETA_MIN ? coraPerpCommune(axeProx.p, u, axeDist.p, v) : null;
  const yMilieu = (ax.y_top + ax.y_bot) / 2;
  const coraDansOs = !!cc && cc.C[1] < ax.y_top - 0.04 * (ax.y_top - ax.y_bot) && cc.C[1] > ax.y_bot + 0.04 * (ax.y_top - ax.y_bot);
  const coraVrai = cc ? cc.C : null;                     // real intersection of the axes (may be far from the bone)
  if (!coraDansOs) {                                     // parallel axes or CORA outside the bone: drawing point in the middle of the bone
    const P0 = V.add(axeProx.p, V.mul(u, (yMilieu - axeProx.p[1]) / u[1]));
    cc = { C: P0, Pp: P0, Pd: V.add(axeDist.p, V.mul(v, (yMilieu - axeDist.p[1]) / v[1])), delta: cc ? cc.delta : V.distLine(axeDist.p, axeProx.p, u) };
  }
  const C = cc.C;
  const proj = {};
  for (const k of ['F', 'S']) {
    const W = VUE[k];
    const up = P2.norm(W.to2(u)), vp = P2.norm(W.to2(v));
    const angle = P2.ang(up, vp) * DEG;
    const cora = P2.intersect(W.to2(axeProx.p), up, W.to2(axeDist.p), vp);
    proj[k] = { up, vp, angle, cora, niveau: cora ? ax.y_top - cora[1] : null };
  }
  const Fm = proj.F.angle, Sm = proj.S.angle;
  const typeF = Math.abs(Fm) < 0.5 ? 'none' : Fm < 0 ? 'varus' : 'valgus';
  const typeS = Math.abs(Sm) < 0.5 ? 'none' : Sm > 0 ? 'procurvatum' : 'recurvatum';
  const theta2D = Math.atan(Math.hypot(Math.tan(Fm * RAD), Math.tan(Sm * RAD))) * DEG;
  const phi = Math.atan2(Math.abs(Math.tan(Sm * RAD)), Math.abs(Math.tan(Fm * RAD))) * DEG;

  // 5) plane of the deformity, bisector, ACA; c = convex side (towards the apex)
  const nx = V.cross(u, v);
  const nACA = V.len(nx) > 1e-9 ? V.norm(nx) : V.norm(V.cross(u, [0, 0, 1]));   // parallel axes: craniocaudal ACA
  const b = V.norm(V.add(u, v));                      // normal of the transverse bisector plane
  const c = V.len(V.sub(u, v)) > 1e-9 ? V.norm(V.sub(u, v)) : V.norm(V.cross(nACA, b));   // transverse bisector
  // section of the bone by the bisector plane: width along c, depth along the ACA
  let sec = sectionPoints(main.pos, main.idx, C, b);
  const secOK = sec.length >= 6;
  if (!secOK) sec = sectionPoints(main.pos, main.idx, V.add(axeProx.p, V.mul(u, (yMilieu - axeProx.p[1]) / u[1])), b);
  let sMax = -Infinity, sMin = Infinity, wMin = Infinity, wMax = -Infinity;
  for (const p of sec) {
    const r = V.sub(p, C), s = V.dot(r, c), w = V.dot(r, nACA);
    sMax = Math.max(sMax, s); sMin = Math.min(sMin, s); wMin = Math.min(wMin, w); wMax = Math.max(wMax, w);
  }
  const section = { cvx: sMax, ccv: -sMin, largeur: sMax - sMin, profondeur: wMax - wMin, wMid: (wMin + wMax) / 2 };
  const Cc = V.add(C, V.mul(nACA, section.wMid));     // CORA brought back to the middle of the bone along the ACA (same line)
  // orientation of the hinge in the transverse plane: 0° = craniocaudal (pure frontal), 90° = mediolateral
  const psi = Math.atan2(Math.abs(nACA[0]), Math.abs(nACA[2])) * DEG;
  // osteotomy at the CORA possible? (axes not parallel, CORA inside the bone, valid section)
  const osteoPossible = theta >= THETA_MIN && coraDansOs && secOK && section.cvx > CHARNIERE_RETRAIT && section.ccv > CHARNIERE_RETRAIT;

  // 6) torsion: measurement before the correction, target and derotation to add to the angular correction.
  //    Reference “healthy bone”: the torsion of the healthy bone (or of the bone before the test deformity). Reference “normal
  //    values”: derotation only if the torsion is outside the published thresholds, up to the mean normal value.
  //    The decision is made on the torsion AFTER the angular correction alone: a pure angulation tilts the transverse
  //    axes (a few tenths of a degree of “false torsion” before the correction), which the correction cancels.
  const TN = TORSION_NORMALE[bone];
  const torPre = mesuresTorsion(bone, L), torSain = mesuresTorsion(bone, ref.L0);
  const statutTorsion = (t) => (t < TN.seuils[0] ? (bone === 'femur' ? 'externe' : 'interne') : t > TN.seuils[1] ? (bone === 'femur' ? 'interne' : 'externe') : 'normale');
  const cibleTorsion = (tApresAngle) => (opts.derotation === false ? tApresAngle
    : refN ? (statutTorsion(tApresAngle) === 'normale' ? tApresAngle : TN.m) : torSain.torsion3D);
  const torsion = { avant: torPre.torsion3D, sain: torSain.torsion3D, publiee: torPre.publiee, axes: torPre.axes, normale: TN, statut: statutTorsion(torPre.torsion3D) };

  // 7) osteotomies: closing and opening, possible derotation, reduction pins of the guide.
  //    By default, Paley rule 1: cut at the CORA, hinge on the transverse bisector (concave cortex in
  //    closing, convex in opening), opts.charniere mm from this cortex (depth; default 2 mm). The level of
  //    the cut can be moved along the bone (opts.decalageCoupe, mm, + towards distal): rule 2, the ACA stays on the
  //    bisector of the CORA (axes realigned) and the fragment slides along the cut (translation at the osteotomy).
  //    Without an imposed shift, if a cut passes less than MARGE_COUPE_CARTILAGE from the cartilage (CORA inside or against
  //    the joint, for example the trochlea of the femur), the cut moves up towards the shaft (step of 1 mm, at most 35 % of
  //    the length): automatic rule 2.
  const k = V.norm(V.cross(v, u));                    // correction axis: turns v towards u
  const masque = masqueArticulaire(model, bone);
  const nrmOs = normalesSommets(main.pos, main.idx);
  const art = masque ? pointsMasques(pos[bone], masque) : new Float32Array(0);
  const voisinsPos = {};
  for (const n of VOISINS[bone] || []) {
    const b0 = model.bones[n];
    if (!b0) continue;
    if (D) { voisinsPos[n] = new Float32Array(b0.pos.length); deformArray(D, b0.pos, voisinsPos[n]); } else voisinsPos[n] = b0.pos;
  }
  const obstacles = [...noms.filter((n) => n !== bone).map((n) => ({ nom: n, pos: pos[n] })), ...Object.entries(voisinsPos).map(([n, p_]) => ({ nom: n, pos: p_ }))];
  const Lgr = ax.y_top - ax.y_bot;
  const versProx = C[1] < yMilieu;                    // CORA in the distal half: the cut moves up (rule 2)
  const zImpose = Number.isFinite(opts.decalageCoupe) ? opts.decalageCoupe : null;
  const hDemande = (kind) => { const x = typeof opts.charniere === 'number' ? opts.charniere : opts.charniere?.[kind]; return Number.isFinite(x) ? x : CHARNIERE_RETRAIT; };
  // cut at z mm from the CORA along the bone: + towards distal (on the distal axis), − towards proximal (on the proximal axis)
  const pointCoupe = (z) => (z === 0 ? C : z > 0 ? V.add(C, V.mul(v, z)) : V.add(C, V.mul(u, z)));
  const coupeAu = (z, kind) => {
    const P0 = pointCoupe(z);
    const sp = sectionPoints(main.pos, main.idx, P0, b);
    if (sp.length < 6) return null;
    let sMx = -Infinity, sMn = Infinity, wMn = Infinity, wMx = -Infinity;
    for (const q of sp) { const r = V.sub(q, P0), s1 = V.dot(r, c), w = V.dot(r, nACA); sMx = Math.max(sMx, s1); sMn = Math.min(sMn, s1); wMn = Math.min(wMn, w); wMx = Math.max(wMx, w); }
    const sec2 = { cvx: sMx, ccv: -sMn, largeur: sMx - sMn, profondeur: wMx - wMn, wMid: (wMn + wMx) / 2 };
    if (sec2.cvx <= CHARNIERE_RETRAIT || sec2.ccv <= CHARNIERE_RETRAIT) return null;
    const Pc = V.add(P0, V.mul(nACA, sec2.wMid));
    const cote = kind === 'fermeture' ? V.neg(c) : c;              // from the centre of the section towards the cortex of the hinge
    const loin = kind === 'fermeture' ? sec2.ccv : sec2.cvx;
    // depth of the hinge = distance to the cortex of the hinge, along the bisector. Closing: from
    // 0.3 mm to the centre of the section (neutral wedge); opening: at most CHARNIERE_OUVERTURE_MAX (beyond, the convex
    // part behind the hinge would have to overlap: a wedge would have to be removed there, out of reach of this approach).
    const hMax = kind === 'fermeture' ? loin : Math.max(0.3, Math.min(CHARNIERE_OUVERTURE_MAX, loin - 0.5));
    const h = clamp(hDemande(kind), 0.3, hMax);
    const H = V.add(Pc, V.mul(cote, loin - h));
    const plans = kind === 'fermeture' ? [{ p: H, n: u }, { p: H, n: v }] : [{ p: H, n: b }];
    // distance from the cartilage to the cuts (in the disc of the cut); safe if it reaches the margin and if the closing
    // wedge contains no cartilage (between the two cuts: the wedge removed would take some away)
    let dCart = Infinity, dansCoin = false;
    for (let i = 0; i < art.length; i += 3) {
      const q = [art[i], art[i + 1], art[i + 2]];
      for (const pl of plans) {
        const dq = V.sub(q, pl.p), hq = V.dot(dq, pl.n);
        if (V.len(V.sub(dq, V.mul(pl.n, hq))) < 1.3 * sec2.largeur) dCart = Math.min(dCart, Math.abs(hq));
      }
      if (!dansCoin && plans.length === 2) {
        const dq = V.sub(q, H);
        if (V.dot(dq, plans[0].n) > -MARGE_COUPE_CARTILAGE && V.dot(dq, plans[1].n) < MARGE_COUPE_CARTILAGE && V.len(dq) < 1.5 * sec2.largeur) dansCoin = true;
      }
    }
    return { z, P0, Pc, H, h, hMax, plans, sec2, sur: dCart >= MARGE_COUPE_CARTILAGE && !dansCoin, dCart, dansCoin };
  };
  const osteo = {};
  const alertes = [];
  for (const kind of ['fermeture', 'ouverture']) {
    if (!osteoPossible) { osteo[kind] = null; continue; }
    let cp;
    if (zImpose !== null) {
      cp = coupeAu(zImpose, kind);
      if (!cp) alertes.push(`${NOM_COIN[kind]}: at ${zImpose.toFixed(0)} mm from the CORA, the cut leaves the bone or the bisector no longer crosses the section`);
    } else {
      cp = coupeAu(0, kind);
      if (cp && !cp.sur) {
        let trouve = null;
        for (let s = 1; s <= 0.35 * Lgr && !trouve; s += 1) { const c2 = coupeAu(versProx ? -s : s, kind); if (c2 && c2.sur) trouve = c2; }
        if (trouve) cp = trouve;
        else alertes.push(`${NOM_COIN[kind]}: the cut stays less than ${MARGE_COUPE_CARTILAGE} mm from the cartilage`);
      }
    }
    if (!cp) { osteo[kind] = null; continue; }
    const { H, plans } = cp, secK = cp.sec2;
    // Cut away from the CORA (d1 = |z| > 0): translation of Barksfield and Monsell 2015, T = 2·d1·tan(θ/2). If the surgeon
    // set a tolerance T_max (opts.tMaxPct, % of the width of the bone at the cut) and T ≤ T_max: rule 3 (ACA on the
    // hinge, rotation only; the axes stay parallel but shifted). Otherwise rule 2 (ACA at the CORA, translation).
    const tBarks = 2 * Math.abs(cp.z) * Math.tan(theta * RAD / 2);
    const tMax = Number.isFinite(opts.tMaxPct) && opts.tMaxPct > 0 ? opts.tMaxPct / 100 * secK.largeur : 0;
    const regle = cp.z === 0 ? 1 : tBarks <= tMax ? 3 : 2;
    const nDist = plans[plans.length - 1].n;
    const estDistal = (p) => V.dot(V.sub(p, H), nDist) > 0;
    // rule 1: rotation around the hinge, on the transverse bisector of the CORA. Rule 2: the ACA stays on this
    // bisector (line Cc + λ·c: the axes are realigned without translation whatever λ), at the only position that
    // keeps the faces of the osteotomy in contact: coincident faces (closing), hinge edge resting on the proximal
    // face (opening). The distal fragment then slides along the cut: this is the translation of rule 2.
    let Q = H;
    if (regle === 2) {
      const Rk = RT.aboutAxis([0, 0, 0], k, theta * RAD).R;
      const moinsI = (x) => V.sub(M3.mv(Rk, x), x);                       // (R − I)·x
      const nF = kind === 'fermeture' ? u : b;
      const den = V.dot(moinsI(c), nF);
      Q = V.add(Cc, V.mul(c, Math.abs(den) > 1e-12 ? V.dot(moinsI(V.sub(H, Cc)), nF) / den : 0));
    }
    const Tang = RT.aboutAxis(Q, k, theta * RAD);
    // derotation, around an axis that the correction keeps aligned (no residual angle or translation):
    //   closing: around the distal axis, BEFORE the closing (the distal face, ⊥ to this axis, turns in its plane);
    //   opening: around the realigned axis (proximal axis), AFTER the opening (the opening gap is filled).
    // The angle is adjusted (secant method) so that the torsion measured after the correction equals the target.
    const surAxe = (A_, p) => V.add(A_.p, V.mul(A_.d, V.dot(V.sub(p, A_.p), A_.d)));
    let axeDer = kind === 'fermeture' ? { p: surAxe(axeDist, Cc), d: V.neg(v) } : { p: surAxe(axeProx, Cc), d: V.neg(u) };
    // radius: the distal axis built (from the carpal surface) does not pass through the bone at the cut (5 to 6 mm from the
    // middle of the section on dog A). Turning around it would make the distal fragment slide sideways at the osteotomy
    // (≈ 4.7 mm for a derotation of 43°): the fragments would no longer face each other. The fragment therefore turns around
    // the REAL centre line of the bone at the cut (middle of the section in the plane that turns), as the surgeon
    // does, fragments in contact; the axis built then shifts a little (translation between the axes, reported).
    // Rule 2: the axis built is kept, because the translation of rule 2 is computed to realign the axes.
    if (bone === 'radius' && regle !== 2) {
      const plD = kind === 'fermeture' ? plans[plans.length - 1] : plans[0];
      const m = milieuSection(main.pos, main.idx, plD.p, plD.n, c, 2 * secK.largeur);
      if (m) axeDer = { p: m, d: axeDer.d };
    }
    const corrigeAvec = (alpha) => {
      const Rd = RT.aboutAxis(axeDer.p, axeDer.d, alpha * RAD);
      const Ttot = kind === 'fermeture' ? RT.compose(Tang, Rd) : RT.compose(Rd, Tang);
      const Lx = {};
      for (const [key, p] of Object.entries(L)) Lx[key] = estDistal(p) ? RT.apply(Ttot, p) : [...p];
      return { Ttot, Lx, tor: mesuresTorsion(bone, Lx).torsion3D };
    };
    let alpha = 0, sol = corrigeAvec(0);
    const torApresAngle = sol.tor, torCible = cibleTorsion(torApresAngle);
    if (Math.abs(torCible - torApresAngle) > DEROTATION_MIN) {
      let a0 = 0, f0 = sol.tor - torCible, a1 = -f0, s1 = corrigeAvec(a1), f1 = s1.tor - torCible;
      for (let it = 0; it < 6 && Math.abs(f1) > 1e-3 && Math.abs(f1 - f0) > 1e-9; it++) {
        const a2 = a1 - f1 * (a1 - a0) / (f1 - f0);
        a0 = a1; f0 = f1; a1 = a2; s1 = corrigeAvec(a1); f1 = s1.tor - torCible;
      }
      alpha = a1; sol = s1;
    }
    const T = sol.Ttot;
    // radius: the midpoints of the shaft (20 to 80 %) are MEASURED AGAIN on the corrected bone, as on a radiograph after
    // the operation; moving the previous landmarks is not enough: a landmark inside the wedge removed (the 60 % of the left
    // radius of dog A) would stay on bone that no longer exists and would distort the frontal angle after the correction
    const Lc = bone === 'radius' ? { ...sol.Lx, ...diaphyseCorrigee(main, plans, T, ax) } : sol.Lx;
    const post = mesurer(bone, Lc, axeProx);
    const vC = M3.mv(T.R, v);
    const Dl = secK.largeur - cp.h;                                          // hinge -> entry cortex of the blade
    // bone, cartilage and neighbours limited to the region of the cut (fast computation)
    const rayon = 3 * secK.largeur + 60;
    const dansRegion = (pts, i) => Math.abs(pts[i] - H[0]) < rayon && Math.abs(pts[i + 1] - H[1]) < rayon && Math.abs(pts[i + 2] - H[2]) < rayon;
    const proche = (pts, ref = pts) => {                     // (ref: array whose position decides, same indexing)
      const out = [];
      for (let i = 0; i < pts.length; i += 3) if (dansRegion(ref, i)) out.push(pts[i], pts[i + 1], pts[i + 2]);
      return Float32Array.from(out);
    };
    const voisinsProches = obstacles.map((o_) => ({ nom: o_.nom, pts: proche(o_.pos) })).filter((x) => x.pts.length);
    // face of the guide = entry side of the blade, always opposite to the hinge: the wedge face (convex in closing,
    // concave in opening) if a usual approach gives access to it and if no neighbouring bone is in the path of the blade;
    // otherwise the closest accessible face, less than ANGLE_ENTREE_COIN_MAX away (complete osteotomy); otherwise the wedge is
    // not feasible through a usual approach and the guide stays on the wedge face (reported, the other wedge type is recommended)
    const faceCoin = kind === 'fermeture' ? c : V.neg(c);
    const f0Coin = V.norm(V.perp(faceCoin, u));
    const NOMS_OS = { fibula: 'the fibula', ulna: 'the ulna', patella: 'the patella', fabellae: 'a fabella' };
    const sections = plans.map((pl_) => sectionPoints(main.pos, main.idx, pl_.p, V.norm(pl_.n)));
    let bloqueePar = null;
    const lameLibre = (f) => {
      const ts = toursFente(plans, f, main.pos, main.idx, secK.largeur, sections);
      for (const vp of voisinsProches) for (let i = 0; i < vp.pts.length; i += 3) {
        const q = [vp.pts[i], vp.pts[i + 1], vp.pts[i + 2]];
        for (const t of ts) if (distTour(q, t) < 0.5) { if (V.angle(V.norm(V.perp(f, u)), f0Coin) < 1) bloqueePar = NOMS_OS[vp.nom] || vp.nom; return false; }
      }
      return true;
    };
    const ab = choisirAbord(bone, faceCoin, u, lameLibre);
    const face = ab.face;
    const Tinv = RT.inv(T);
    // centre line of each fragment (planned configuration), at the distance e from the cut measured along the bone:
    // on the axis of the segment where the point falls (rule 2: the fragment that contains the CORA changes axis at the CORA)
    const pieds = { prox: surAxe(axeProx, H), dist: surAxe(axeDist, H) };           // foot of the cut on each axis
    const coraProx = surAxe(axeProx, Cc), coraDist = surAxe(axeDist, Cc);
    const zc = cp.z, sD = Math.abs(zc);
    const centreAxe = (frag, e) => {
      if (frag === 'proximal') {
        if (zc <= 0) return V.sub(pieds.prox, V.mul(u, e));                      // cut at the CORA or in the proximal segment
        return e <= sD ? V.sub(pieds.dist, V.mul(v, e)) : V.sub(coraProx, V.mul(u, e - sD));
      }
      if (zc >= 0) return V.add(pieds.dist, V.mul(v, e));                        // cut at the CORA or in the distal segment
      return e <= sD ? V.add(pieds.prox, V.mul(u, e)) : V.add(coraDist, V.mul(v, e - sD));
    };
    // radius: the distal planning axis does not follow the bone (normal bowing removed, axis built from the joint
    // line: 25 mm from the cut, it may pass 10 mm from the middle of the bone). The pins are therefore placed on the REAL
    // centre line of the bone: middle of its section, at the level of the point of the axis.
    const centre = bone === 'radius'
      ? (frag, e) => { const q = centreAxe(frag, e), m = diaphysisMidpoint(main.pos, main.idx, q[1]); return Number.isFinite(m.mid3[0]) ? m.mid3 : q; }
      : centreAxe;
    // plate zone (option): in the corrected configuration; for the distal fragment, brought back before the correction
    const plaque = INSTRUMENT.plaqueLongueur > 0 ? zonePlaque(main.pos, plans, T, centre('proximal', 0), u, face) : null;
    // ends of the bone along the axis of each fragment (proximal: towards −u; distal: towards +v)
    const bouts = { proximal: Infinity, distal: -Infinity };
    for (let i = 0; i < main.pos.length; i += 3) {
      const q = [main.pos[i], main.pos[i + 1], main.pos[i + 2]];
      bouts.proximal = Math.min(bouts.proximal, V.dot(q, u)); bouts.distal = Math.max(bouts.distal, V.dot(q, v));
    }
    // screws of the plate (option): distances measured from the centre of the cut, along the corrected bone (proximal axis,
    // oriented towards the proximal fragment); the distal pins are brought back to the corrected configuration by T
    const vp = visPlaque();
    const c0Trait = centre('proximal', 0);
    const axeVersProx = V.mul(u, Math.sign(V.dot(V.sub(centre('proximal', 10), c0Trait), u)) || -1);
    const visG = vp ? { ...vp, c0: c0Trait, axeProx: axeVersProx, T, rb: INSTRUMENT.broche / 2, rv: vp.diametre / 2 } : null;
    const pl = placerBroches({
      u, v, face, Tinv, largeur: secK.largeur, centre, bouts, tours: toursFente(plans, face, main.pos, main.idx, secK.largeur, sections),
      plansProx: [plans[0]], plansDist: [plans[plans.length - 1]], tousPlans: plans,
      plaqueProx: plaque, plaqueDist: plaque ? boiteTransformee(Tinv, plaque) : null, vis: visG,
      ctx: { osPos: proche(main.pos), osNrm: proche(nrmOs, main.pos), art: proche(art), voisins: voisinsProches.map((x) => x.pts), demiLargeur: secK.largeur / 2 },
    });
    // bone kept between the pins and the screws of the plate (the smallest of the four), in the corrected configuration
    const degVis = visG ? Math.min(...[...pl.pp.ev, ...pl.pd.ev].map((ev) => (ev.ok && Number.isFinite(ev.degagementVis) ? ev.degagementVis : Infinity))) : null;
    const mk = (frag, pt, dir, h) => ({ fragment: frag, point: pt, dir, hauteurManchon: h });
    const brochesReduction = [
      ...pl.pp.pts.map((pt) => mk('proximal', pt, pl.pp.dir, 15)),
      ...pl.pd.pts.map((pt) => mk('distal', pt, pl.pd.dir, pl.pd.hauteurManchon)),
    ];
    // one representative pin per fragment (format v2.1 of the prescription); the four are in brochesReduction
    const broches = ['proximal', 'distal'].map((fr_) => brochesReduction.find((x) => x.fragment === fr_)).filter(Boolean);
    const brochesApres = brochesReduction.map((bb) => (bb.fragment === 'distal' ? { ...bb, point: RT.apply(T, bb.point), dir: M3.mv(T.R, bb.dir) } : { ...bb }));
    const alertesK = [];
    for (const [frag, pr_] of [['proximal', pl.pp], ['distal', pl.pd]]) {
      pr_.ev.forEach((ev, i) => { if (!ev.ok) alertesK.push(`pin ${frag === 'proximal' ? 'P' : 'D'}${i + 1}: ${ev.raison}`); });
      if (!pr_.pts.length) alertesK.push(`${frag} fragment: no possible pin position`);
    }
    if (Math.abs(pl.beta) > 0) alertesK.push(`pins rotated by ${pl.beta}° around the bone (cartilage, neighbouring bone${plaque ? ' or plate zone' : ''} avoided)`);
    if (plaque) {
      alertesK.push(pl.pp.ok && pl.pd.ok
        ? `plate zone kept free (${plaque.longueur} × ${plaque.largeur} mm on the bearing face, centred on the cut): pins ${Math.round(pl.pp.e)} and ${Math.round(pl.pd.e)} mm from the cut; the plate is applied with the reduction guide in place`
        : `plate zone (${plaque.longueur} × ${plaque.largeur} mm): no room for the pins outside the zone; reduce the length of the zone or apply the plate after removing the reduction guide`);
    }
    if (pl.gamma) alertesK.push(`pins tilted by ${Math.abs(pl.gamma)}° along the bone (towards ${pl.gamma > 0 ? 'distal' : 'proximal'}) so that the cutting guide can be removed in two halves`);
    if (pl.retrait === false) alertesK.push('pin orientation imposed by the cartilage or the neighbouring bones: the two halves of the cutting guide cannot come out without hitting each other');
    if (pl.pd.ok && pl.pd.hauteurManchon < 15) alertesK.push(`distal sleeves shortened to ${pl.pd.hauteurManchon} mm (strongly tilted pins: less accurate guiding)`);
    if (pl.imposeImpossible) {
      const vf = (x) => String(x);
      alertesK.push(`imposed spacing of ${vf(pl.impose)} mm impossible (safety rules${visG ? ' or plate screws' : ''}): ${pl.pp.ok && pl.pd.ok
        ? `automatic spacing of ${vf(pl.pp.ecart)} mm used for both pairs` : 'no automatic spacing fits either (incomplete placement)'}`);
    }
    if (visG) {
      const dv = visG.distances.map((x) => x.toFixed(1)).join(', ');
      alertesK.push(pl.pp.ok && pl.pd.ok
        ? `plate screws (${visG.distances.length} per fragment, ${dv} mm from the cut): pins between the screws, at least ${Number.isFinite(degVis) ? degVis.toFixed(1) : '?'} mm of bone to the closest screw, even if the plate sits exactly on the reduction guide`
        : `plate screws (${dv} mm from the cut): no room for the pins between the screws; change the spacing or the plate, or remove the pins before screwing`);
    }
    for (const [nomF, pr_] of [['proximal', pl.pp], ['distal', pl.pd]]) {
      if (pr_.ok && pr_.disposition === 'transversale') alertesK.push(`short ${nomF} fragment: its 2 pins are side by side (spacing ${pr_.ecart} mm)`);
      if (pr_.ok && pr_.decalage) alertesK.push(`pins of the ${nomF} fragment shifted by ${Math.abs(pr_.decalage)} mm from the central line of the bone (cartilage or neighbouring bone avoided)`);
    }
    const charniereConservee = ab.charniere && regle !== 2 && Math.abs(alpha) < DEROTATION_MIN && cp.h <= PONT_MAX + 1e-9;
    const coinMixte = kind === 'fermeture' && cp.h > PONT_MAX + 1e-9;
    const pourquoi = ab.charniere && !ab.nonUsuel ? null : bloqueePar ? `${bloqueePar} is in the path of the blade` : 'outside the usual surgical approaches';
    if (ab.nonUsuel) {
      // neighbouring bone in the path of the blade: a guide on this face would occupy the space between the bone and this
      // neighbour (it could neither be slid in, nor fixed, nor used for cutting): no cutting guide (step 7: GuideImpossible)
      alertesK.push(`this wedge cannot be done through a usual approach: the blade must enter through the ${nomDirection(faceCoin)} face (${pourquoi}); ${ab.voisinSurLame && bloqueePar ? `no cutting guide: it would fill the space between the bone and ${bloqueePar}` : 'guide placed on this face (unusual approach)'}${ab.abordProche ? `; the ${ab.abordProche.abord} approach only enters it at ${Math.round(ab.abordProche.ecart)}° from the wedge face, on the hinge side` : ''}`);
    } else if (!ab.charniere) {
      alertesK.push(`${nomDirection(faceCoin)} wedge face (${pourquoi}): guide placed through the ${ab.abord} approach, ${nomDirection(face)} face at ${Math.round(ab.ecart)}° from the wedge face, complete osteotomy (hinge not kept)`);
    }
    if (coinMixte) alertesK.push(`hinge ${cp.h.toFixed(1)} mm from the concave cortex (> ${PONT_MAX} mm): mixed wedge, complete osteotomy; the concave side opens by ${(2 * cp.h * Math.sin(theta * RAD / 2)).toFixed(1)} mm`);
    else if (cp.h > PONT_MAX + 1e-9) alertesK.push(`hinge ${cp.h.toFixed(1)} mm from the cortex: thick bone bridge, it may break`);
    // cutting depth per slot: down to the hinge, or complete (opposite cortex). Closing with a complete
    // osteotomy and blade through the wedge face: the 1st slot goes through the bone, the 2nd one stops at the hinge
    // (otherwise a chip of bone would come off between the two cuts, on the concave side)
    plans.forEach((pl_, i) => { pl_.profondeur = charniereConservee ? 'charniere' : (kind === 'fermeture' && i === 1 && ab.ecart === 0 && !ab.nonUsuel) ? 'charniere' : 'complete'; });
    const largeurFente = INSTRUMENT.lame + INSTRUMENT.jeuFente;
    if (kind === 'fermeture' && 2 * Dl * Math.tan(theta * RAD / 2) - largeurFente < 1.5) {
      alertesK.push(`closing wedge too thin (base ≈ ${(2 * Dl * Math.tan(theta * RAD / 2)).toFixed(1)} mm): the two slots of the guide almost touch; prefer the opening wedge`);
    }
    const trans = V.dist(RT.apply(Tang, H), H);
    if (regle === 3) alertesK.push(`Paley rule 3: cut ${Math.abs(cp.z).toFixed(0)} mm from the CORA, T = 2·d1·tan(θ/2) = ${tBarks.toFixed(1)} mm ≤ T_max = ${tMax.toFixed(1)} mm: rotation at the hinge, without translation; the axes stay parallel but offset`);
    if (regle === 2) alertesK.push(`Paley rule 2: cut ${Math.abs(cp.z).toFixed(0)} mm ${cp.z < 0 ? 'above' : 'below'} the CORA${zImpose === null ? ' (outside the cartilage)' : ' (level chosen)'}, translation of ${trans.toFixed(1)} mm at the osteotomy`);
    // radius: the ulna is not cut by this plane (simple obstacle); it has its own guide (2nd bone, step 14)
    if (bone === 'radius' && pos.ulna) alertesK.push('ulna intact in this plan (obstacle for the blade, the guide and the pins): cut it with its own guide (2nd bone, step 14) before the correction, otherwise it prevents it');
    if (trans > 0.5 * secK.largeur) alertesK.push(`translation of ${trans.toFixed(1)} mm at the osteotomy (${Math.round(100 * trans / secK.largeur)} % of the bone width): not enough bone contact`);
    if (zImpose !== null && !cp.sur) alertesK.push(`cut ${Number.isFinite(cp.dCart) ? cp.dCart.toFixed(1) : '?'} mm from the cartilage (minimum ${MARGE_COUPE_CARTILAGE} mm)${cp.dansCoin ? '; the removed wedge would take cartilage away' : ''}`);
    const contraintes = contraintesCoupe({ bone, L, ax, kind, cp, regle, translation: trans, largeur: secK.largeur, croissance: !!opts.croissance, abord: ab.abord, nonUsuel: ab.nonUsuel });
    osteo[kind] = {
      kind, regle, decalageCoupe: Math.abs(cp.z), z: cp.z, translationOsteo: trans, tBarksfield: tBarks, tMax, aca: Q, centreCoupe: cp.Pc,
      abord: ab.abord, charniereConservee, faceCoin, raisonAbord: pourquoi,
      faisable: ab.faisable, abordNonUsuel: !!ab.nonUsuel, ecartFace: ab.ecart, voisinSurLame: bloqueePar,
      angleFaceCharniere: V.angle(V.norm(V.perp(face, u)), V.norm(V.perp(V.neg(faceCoin), u))),
      h: cp.h, hMax: cp.hMax, coinMixte, ouvertureCharniere: !charniereConservee && kind === 'fermeture' ? 2 * cp.h * Math.sin(theta * RAD / 2) : 0,
      dCart: cp.dCart, contraintes,
      charniere: H, plans, T, Tang, k, corr: theta, face, broches, brochesReduction, brochesApres,
      // saw kerf (mm): in closing, each cut removes the thickness of the blade, centred on its plane; once
      // the wedge is closed, the distal fragment moves further by this thickness along the normal to the 1st plane (same
      // compensation as transformation_reelle of step 7: bone, pins and reduction guide coincide)
      traitScie: kind === 'fermeture' && plans.length === 2 ? INSTRUMENT.lame : 0,
      plaque,
      placementBroches: { beta: pl.beta, eProx: pl.pp.e, eDist: pl.pd.e, ecartProx: pl.pp.ecart, ecartDist: pl.pd.ecart,
        dispositionProx: pl.pp.disposition, dispositionDist: pl.pd.disposition, decalageProx: pl.pp.decalage, decalageDist: pl.pd.decalage,
        retraitLibre: pl.retrait !== false, gamma: pl.gamma || 0,
        entraxeMode: pl.mode || 'automatic', entraxe: pl.pp.ecart, entraxeImpose: pl.impose ?? null, imposeImpossible: !!pl.imposeImpossible,
        degagementVis: degVis !== null && Number.isFinite(degVis) ? degVis : null,
        ok: !!(pl.pp.ok && pl.pd.ok) },
      visPlaque: visG ? { ...vp, centreTrait: c0Trait, axeProximal: axeVersProx } : null,
      alertes: alertesK, sectionCoupe: secK,
      derotation: alpha, axeDerotation: axeDer, torsionApres: mesuresTorsion(bone, Lc).torsion3D, torsionApresAngle: torApresAngle, torsionCible: torCible,
      angleBroches: V.angle(broches[0].dir, broches[broches.length - 1].dir),
      d: V.dot(V.sub(H, C), c),                                          // hinge -> CORA, + towards the convex side
      D: Dl,
      base: kind === 'fermeture' ? 2 * Dl * Math.tan(theta * RAD / 2) : 2 * Dl * Math.sin(theta * RAD / 2),
      angleCoupes: plans.length === 2 ? V.angle(plans[0].n, plans[1].n) : 0,
      inclinaisonCoupes: plans.map((pl_) => V.angle(pl_.n, u)),            // relative to the perpendicular to the proximal axis
      post, Lc,
      residuel: V.angle(u, vC),                                           // angle remaining between the axes
      decalage: V.distLine(RT.apply(T, axeDist.p), axeProx.p, u),         // remaining translation (mm)
      dLongueur: post.longueur - normal.longueur,                         // + lengthening, − shortening (/ reference)
      deltaOperation: post.longueur - pre.longueur,                       // change of length due to the osteotomy
      distanceApex: D && D.A ? V.dot(V.sub(H, D.A), c) : null,
    };
  }
  const recommandation = recommanderCoin(osteo, opts);

  // 7) validation: comparison with the ground truth (only if a known deformity was imposed). “True” F and S
  // = projected angles between the healthy axis and this same axis turned by the deformity (if the axis is not exactly
  // vertical, they differ a little from the nominal values imposed: it is a projection effect, not an error of the method).
  let validation = {
    thetaMesure: theta, FMesure: Math.abs(Fm), SMesure: Math.abs(Sm), typeF, typeS, theta2D, phi,
    delta: cc.delta, niveauCORA: ax.y_top - (coraVrai || C)[1], longueurOs: ax.y_top - ax.y_bot, niveauF: proj.F.niveau, niveauS: proj.S.niveau,
  };
  if (D) {
    const dSain = ref.axeSain.d, dTourne = M3.mv(D.T.R, dSain);
    validation = {
      ...validation, FProjVrai: angleProjete('F', dSain, dTourne), SProjVrai: angleProjete('S', dSain, dTourne),
      thetaAxesVrai: V.angle(dSain, dTourne), thetaVrai: D.theta * DEG, FVrai: thetaF, SVrai: D.S, typeVraiF: frontal,
      typeVraiS: sagittal, phiVrai: D.phi, ecartTheta: theta - D.theta * DEG, tauVrai: D.tau,
      apexBissectrice: Math.abs(V.dot(V.sub(D.A, C), b)),                 // distance from the apex to the bisector plane
      apexCORA: V.dist(D.A, C), niveauApex: ax.y_top - D.yA,
    };
  }

  return {
    bone, cas, frontal, sagittal, thetaF, thetaS, niveau, ref, D, pos, L, main, section, meshes: noms,
    reel: model.reel || null, reference: refN ? 'normales' : 'sain', sdRef, anomalies, torsion, tauTest,
    jol, centres, axeProx, axeDist, milieux, proj,
    mesures: { pre, normal, litt: bone === 'radius' && refN ? Object.fromEntries(Object.keys(normal).filter((k) => Number.isFinite(sdRef[k])).map((k) => [k, { m: normal[k], sd: sdRef[k] }])) : LITTERATURE[bone] },
    cora: C, coraC: Cc, cc, coraDansOs, theta, Fm, Sm, typeF, typeS, theta2D, phi, psi,
    bis: { b, c, ccv: V.neg(c), n: nACA },
    osteo, osteoPossible, validation, recommandation,
    optionsStrategie: { decalageCoupe: zImpose, tMaxPct: opts.tMaxPct ?? null, charniere: opts.charniere ?? null, croissance: !!opts.croissance },
    voisins: voisinsPos, articulaire: masque, alertesPlanif: alertes,
  };
}

// --------------------------------------------- prescription for the cutting guide --
// Same format as v2 (Planificateur_CORA_3Dv2, schema v2.1): the script etape4_guide.py of v2 can
// build the printable guide from this file and the STL of the bone (deformed or segmented).
// Coordinates: frame of the exported mesh (X lateral, Y proximal, Z caudal; a left limb is mirrored there
// to be treated like a right one), in mm. Segmented bone: “repere_scanner” gives the matrix to go back to the
// scanner coordinates. Signs of v2: frontal + = varus, sagittal + = procurvatum.
export const nomFichierOs = (P) => (P.reel ? `${P.bone}_${P.D ? 'deforme_test' : 'segmente'}.stl` : `${P.bone}_deforme.stl`);
// Segmented bone: series, side, mirror and matrix bone -> scanner (inverse of scanner_vers_os): p_scanner = M · [p_bone, 1]
function blocOsSegmente(R) {
  const r = (x, d = 4) => +x.toFixed(d);
  const M = R.repere.scanner_vers_os, A = [M[0].slice(0, 3), M[1].slice(0, 3), M[2].slice(0, 3)], t = [M[0][3], M[1][3], M[2][3]];
  const det = A[0][0] * (A[1][1] * A[2][2] - A[1][2] * A[2][1]) - A[0][1] * (A[1][0] * A[2][2] - A[1][2] * A[2][0]) + A[0][2] * (A[1][0] * A[2][1] - A[1][1] * A[2][0]);
  const At = [[A[0][0], A[1][0], A[2][0]], [A[0][1], A[1][1], A[2][1]], [A[0][2], A[1][2], A[2][2]]];   // orthogonal: inverse = transpose
  const ti = At.map((row) => -(row[0] * t[0] + row[1] * t[1] + row[2] * t[2]));
  return {
    serie: R.serie, fichier_stl_scanner: R.fichier_stl, systeme_scanner: R.systeme, cote_anatomique: R.cote,
    miroir: !!R.miroir, reperes_detectes: 'etape6_reperes.py (automatic landmarks)',
    repere_scanner: { os_vers_scanner: [...At.map((row, i) => [...row.map((x) => r(x, 6)), r(ti[i], 4)]), [0, 0, 0, 1]], determinant: r(det, 3) },
  };
}
// extra.parametresGuide: dimensions of the generic guide chosen in the interface (etape7_guide.py reads them in
// “parametres_guide”; a missing dimension keeps its default value from parametres.py).
export function prescription(P, kind, extra = {}) {
  const O = P.osteo[kind];
  if (!O) throw new Error('no osteotomy at the CORA possible for this case');
  const r = (x, d = 4) => +x.toFixed(d);
  const p3 = (p) => p.map((x) => r(x));
  const R = P.reel;
  const out = {
    schema_version: 'v2.2',
    generateur: R ? 'CT-CORA3D (PMD2, ECAM), bone segmented on CT' + (P.D ? ', simulated test deformity' : '') : 'CORA 3D (PMD2, ECAM), synthetic model',
    os: P.bone, cote: 'droit', unites: 'mm',
    fichier_maillage: nomFichierOs(P),
    repere: R && R.miroir ? 'X lateral, Y proximal, Z caudal (mesh frame; left limb mirrored)' : 'X lateral, Y proximal, Z caudal (mesh frame)',
    deformite: {
      theta_deg: r(P.theta), frontal_deg: r(-P.Fm), sagittal_deg: r(P.Sm), phi_deg: r(P.phi),
      torsion_mesuree_deg: R && R.torsion_deg != null ? r(R.torsion_deg, 2) : 0, ecart_axes_mm: r(P.cc.delta), cora: p3(P.cora),
    },
    reference: P.reference === 'normales' ? { type: 'normal values (Paley method)', valeurs: Object.fromEntries(Object.entries(P.mesures.normal).filter(([k]) => k !== 'longueur').map(([k, x]) => [k, r(x, 2)])) }
      : { type: R ? 'bone before the test deformity (ideal opposite limb)' : 'healthy bone of the model (opposite limb)' },
    strategie: { type_coin: kind, regle_paley: O.regle, torsion: Math.abs(O.derotation) >= DEROTATION_MIN ? `corrected: derotation of ${r(O.derotation, 1)}°` : 'not corrected',
      decalage_coupe_mm: O.decalageCoupe, decalage_coupe_signe_mm: r(O.z ?? 0, 2), translation_osteotomie_mm: r(O.translationOsteo, 2), translation_barksfield_mm: r(O.tBarksfield || 0, 2), t_max_mm: r(O.tMax || 0, 2),
      abord: O.abord, face_du_coin: p3(O.faceCoin || O.face),
      abord_non_usuel: !!O.abordNonUsuel, faisable_abord_usuel: O.faisable !== false, ecart_face_coin_deg: r(O.ecartFace || 0, 1),
      // neighbouring bone in the path of the blade through the wedge face (“the fibula”…): step 7 then builds no guide
      voisin_sur_lame: O.abordNonUsuel ? (O.voisinSurLame || null) : null,
      charniere_profondeur_mm: r(O.h ?? CHARNIERE_RETRAIT, 2), coin_mixte: !!O.coinMixte,
      configuration_broches: '2+2',
      // radius: balanced compromise between joint angle and angle between the axes (shifted targets, in degrees)
      compromis_radius: P.equilibre && (P.equilibre.dF || P.equilibre.dS) ? { decalage_cible_LDRA_deg: P.equilibre.dF, decalage_cible_CdDRA_deg: P.equilibre.dS, pire_ecart_avant_sd: P.equilibre.avant, pire_ecart_apres_sd: P.equilibre.apres } : null,
      recommandation: P.recommandation ? { type_coin: P.recommandation.kind, critere_decisif: P.recommandation.decisif } : null,
      osteotomie_complete: O.charniereConservee === undefined ? O.regle === 2 || Math.abs(O.derotation) >= DEROTATION_MIN : !O.charniereConservee },
    charniere: { point: p3(O.charniere), direction: p3(P.bis.n), d_mm: r(O.d), marge_mm: r(O.h ?? CHARNIERE_RETRAIT, 2),
      axe_correction_point: p3(O.aca || O.charniere) },                  // rule 2: ACA on the bisector of the CORA
    // depth of each slot: 'charniere' (the blade stops at the hinge) or 'complete' (down to the opposite cortex)
    plans_coupe: O.plans.map((pl) => ({ point: p3(pl.p), normale: p3(V.norm(pl.n)), profondeur: pl.profondeur || (O.charniereConservee ? 'charniere' : 'complete') })),
    coin: {
      angle_deg: r(P.theta), largeur_base_mm: r(O.base), profondeur_coupe_mm: r(O.D), delta_L_mm: r(O.dLongueur),
      r_convexe_mm: r(P.section.cvx), r_concave_mm: r(P.section.ccv), angle_entre_coupes_deg: r(O.angleCoupes),
      orientation_charniere_deg: r(P.psi),
    },
    correction: { axe: p3(O.k), angle_deg: r(P.theta), point: p3(O.charniere), derotation_deg: r(O.derotation, 2),
      axe_derotation: { point: p3(O.axeDerotation.p), direction: p3(O.axeDerotation.d) },
      T_4x4: RT.toRows4(O.T).map((l) => l.map((x) => r(x, 6))), T_angulaire_4x4: RT.toRows4(O.Tang).map((l) => l.map((x) => r(x, 6))) },
    broches: O.broches.map((bb) => ({ fragment: bb.fragment, point_axe: p3(bb.point), direction: p3(V.norm(bb.dir)), diametre_mm: INSTRUMENT.broche })),
    angle_entre_broches_deg: r(O.angleBroches),
    // reduction system (CT-CORA3D): 4 pins (2 per fragment) drilled through the cutting guide; after the
    // planned correction, they are all parallel and the reduction guide slides onto them. It blocks 5 degrees
    // of freedom of each fragment; the 6th one (sliding along the pins) is held by the contact of the sleeves on
    // the bone and by the provisional fixation.
    broches_reduction: O.brochesReduction.map((bb) => ({ fragment: bb.fragment, point_axe: p3(bb.point), direction: p3(V.norm(bb.dir)), diametre_mm: INSTRUMENT.broche,
      hauteur_manchon_mm: bb.hauteurManchon || 15 })),
    placement_broches: { rotation_deg: O.placementBroches.beta, inclinaison_deg: O.placementBroches.gamma || 0, distance_coupe_mm: [r(O.placementBroches.eProx, 1), r(O.placementBroches.eDist, 1)],
      disposition: [O.placementBroches.dispositionProx, O.placementBroches.dispositionDist], ecart_mm: [O.placementBroches.ecartProx, O.placementBroches.ecartDist],
      // spacing: 'automatic' (optimised) or 'imposed' (value of the surgeon); always the same for both pairs
      entraxe_mode: O.placementBroches.entraxeMode || 'automatic', entraxe_impose_mm: O.placementBroches.entraxeImpose ?? null,
      entraxe_impose_impossible: !!O.placementBroches.imposeImpossible,
      degagement_vis_mm: O.placementBroches.degagementVis === null || O.placementBroches.degagementVis === undefined ? null : r(O.placementBroches.degagementVis, 2),
      contraintes_respectees: O.placementBroches.ok },
    // screws of the surgeon's plate (option): distances to the cut along the corrected bone, on each side; step 7
    // checks on the guide built that each pin keeps at least marge_mm of bone with each screw
    vis_plaque: O.visPlaque ? { par_fragment: O.visPlaque.distances.length, pas_mm: O.visPlaque.pas, espace_central_mm: O.visPlaque.espaceCentral,
      diametre_mm: O.visPlaque.diametre, marge_mm: O.visPlaque.marge, distances_coupe_mm: O.visPlaque.distances.map((x) => r(x, 2)),
      centre_trait: p3(O.visPlaque.centreTrait), axe_proximal: p3(V.norm(O.visPlaque.axeProximal)) } : null,
    guide_reduction: { broches_apres_correction: O.brochesApres.map((bb) => ({ fragment: bb.fragment, point_axe: p3(bb.point), direction: p3(V.norm(bb.dir)) })) },
    // zone left free for the plate (option): box in the corrected configuration; step 7 makes the bar of the
    // reduction guide pass above it (the plate slides in from the side underneath and is screwed, guide in place)
    plaque: O.plaque ? { longueur_mm: r(O.plaque.longueur, 1), largeur_mm: r(O.plaque.largeur, 1), epaisseur_mm: r(O.plaque.epaisseur, 1),
      hauteur_os_mm: r(O.plaque.hauteurOs, 2), centre: p3(O.plaque.centre), axes: O.plaque.axes.map((x) => p3(V.norm(x))), demi_mm: O.plaque.demi.map((x) => r(x, 3)),
      broches_hors_zone: !!O.placementBroches.ok } : null,
    torsion: {
      definition: P.bone === 'radius' ? 'radial head → carpal surface (CT; normal: Kroner 2017)' : P.torsion.publiee ? 'published (Al Aiyan 2021 / Brühschwein 2023)' : 'CORA 3D (synthetic model)',
      avant_deg: r(P.torsion.avant, 2), apres_correction_angulaire_deg: r(O.torsionApresAngle, 2), cible_deg: r(O.torsionCible, 2),
      apres_deg: r(O.torsionApres, 2), derotation_deg: r(O.derotation, 2), normale: { moyenne_deg: P.torsion.normale.m, seuils_deg: P.torsion.normale.seuils, source: P.torsion.normale.src },
      convention: P.bone === 'femur' ? 'anteversion: + = neck pointing cranially' : '− = internal, + = external (Longo 2022)',
    },
    guide: { face_appui: p3(O.face), axe_os: p3(P.axeProx.d), axe_distal: p3(P.axeDist.d), centre_section: p3(O.centreCoupe || P.coraC) },
    contraintes_coupe: (O.contraintes || []).map((x) => ({ niveau: x.niveau, id: x.id, texte: x.texte })),
    prevision: { angle_residuel_deg: r(O.residuel, 6), translation_residuelle_mm: r(O.decalage, 6) },
    alertes: [...(P.anomalies.length ? [] : (R && !P.D ? ['joint angles within the norms: correction not indicated (demonstration of the method)'] : [])), ...(O.alertes || []), ...(P.alertesPlanif || [])],
  };
  if (R) out.os_segmente = blocOsSegmente(R);
  if (P.D) {
    out.verite_terrain = {
      synthetique: !R, apex: p3(P.D.A), theta_deg: r(P.D.theta * DEG), torsion_deg: P.D.tau || 0,
      frontal_deg: (P.frontal === 'varus' ? 1 : -1) * P.thetaF, sagittal_deg: P.D.sS * P.D.S,
    };
  }
  if (extra.parametresGuide && Object.keys(extra.parametresGuide).length) out.parametres_guide = { ...extra.parametresGuide };
  return out;
}

// ------------------------------------------------------------ 2nd bone: the ulna --
// Choice of the team (25/11/2026): the plane of the radius does not cut the ulna (it stays intact, a simple obstacle for
// the blade, the guide and the pins); the ulna then has its OWN cutting guide. Its cutting level is chosen (z, mm along
// the ulna from the level of the 1st cut of the radius); it is a simple osteotomy (one complete cut, perpendicular to
// the ulna) and its distal end FOLLOWS the distal fragment of the radius (same movement: real correction of the radius,
// saw kerf included), since both bones are linked to the carpus. The ulna has no CORA of its own (no joint lines):
// the 1st bone is always the radius.
export const ULNA_NIVEAU_MAX = 25;          // mm on either side of the cutting level of the radius
// opts.niveau: level chosen (mm); null or missing: AUTOMATIC, the level closest to the one of the radius (0, ∓ 2,
// ± 2… mm) where the two pins find room outside the joint ends and the radius
export function planifierUlna(model, P, kind, opts = {}) {
  if (opts.niveau !== null && opts.niveau !== undefined) return { ...planifierUlnaA(model, P, kind, opts.niveau), auto: false };
  let premier = null, erreur = null;
  for (let k = 0; k <= ULNA_NIVEAU_MAX; k += 2) {
    for (const z of k ? [-k, k] : [0]) {
      try {
        const U = planifierUlnaA(model, P, kind, z);
        if (U.ok) return { ...U, auto: true };
        premier = premier || U;
      } catch (e) { erreur = erreur || e; }
    }
  }
  if (premier) return { ...premier, auto: true };
  throw erreur || new Error('no possible cut level for the ulna');
}
function planifierUlnaA(model, P, kind, niveauDemande) {
  if (P.bone !== 'radius' || !P.pos.ulna || !model.bones.ulna) throw new Error('no ulna segmented with this radius');
  const O = P.osteo[kind];
  if (!O) throw new Error('no correction of the radius for this wedge type');
  const L = P.L, A0 = L.uln_prox_center, A1 = L.uln_styloid;
  if (!A0 || !A1) throw new Error('landmarks of the ulna missing (proximal centre, styloid)');
  const pos = P.pos.ulna, idx = model.bones.ulna.idx, longueur = V.dist(A0, A1);
  const niveau = clamp(Number(niveauDemande) || 0, -ULNA_NIVEAU_MAX, ULNA_NIVEAU_MAX);
  // real correction of the radius (saw kerf included, like the display and step 7): the distal ulna follows it
  const n1 = V.norm(O.plans[0].n);
  const Treel = { R: O.T.R, t: V.sub(O.T.t, V.mul(n1, O.traitScie || 0)) };
  // axis of the ulna at the level of the cut: midpoints of the sections at ± 8 mm (the ulna is curved)
  let d = V.norm(V.sub(A1, A0));
  const tR = V.dot(V.sub(O.plans[0].p, A0), n1) / V.dot(d, n1);           // the 1st cut of the radius crosses the axis of the ulna
  let P0 = V.add(A0, V.mul(d, tR + niveau));
  const ref = V.norm(V.perp(P.bis.c, d));
  for (let it = 0; it < 2; it++) {
    const a = milieuSection(pos, idx, V.sub(P0, V.mul(d, 8)), d, ref, 15), b = milieuSection(pos, idx, V.add(P0, V.mul(d, 8)), d, ref, 15);
    if (a && b) d = V.norm(V.sub(b, a));
  }
  const fraction = (tR + niveau) / longueur;
  if (fraction < 0.15 || fraction > 0.88) throw new Error(`cut of the ulna at ${Math.round(100 * fraction)} % of its length: too close to an end (joint)`);
  const sec = sectionUlna(pos, idx, P0, d, ref, 15);
  if (!sec) throw new Error('at this level, the cut plane does not cross the ulna');
  const C = sec.centre, largeur = Math.max(sec.l1, sec.l2);
  // bearing face (entry of the blade and pins): opposite to the radius (caudolateral approach of the ulna), to leave
  // the space between the two bones free
  const Cr = milieuSection(P.main.pos, P.main.idx, C, d, ref, 30) || C;
  const face = V.norm(V.perp(V.sub(C, Cr), d));
  const plans = [{ p: C, n: d, profondeur: 'complete' }];
  // obstacles: the planned radius and its pins (drilled before the cut of the ulna and left in place for the reduction
  // guide of the radius), as point clouds
  const rayon = largeur + 45;
  const proche = (pts) => {
    const out = [];
    for (let i = 0; i < pts.length; i += 3) if (Math.abs(pts[i] - C[0]) < rayon && Math.abs(pts[i + 1] - C[1]) < rayon && Math.abs(pts[i + 2] - C[2]) < rayon) out.push(pts[i], pts[i + 1], pts[i + 2]);
    return Float32Array.from(out);
  };
  const brochesRadius = (O.brochesReduction || O.broches).map((bb) => ({ a: V.sub(bb.point, V.mul(V.norm(bb.dir), 25)), b: V.add(bb.point, V.mul(V.norm(bb.dir), 15)) }));
  // surface of the pins of the radius (radius of the pin + 0.2 mm, like the cylinders sent to step 7), every 0.5 mm
  const ptsBroches = [], rB = INSTRUMENT.broche / 2 + 0.2;
  for (const s of brochesRadius) {
    const dd = V.norm(V.sub(s.b, s.a)), e1 = V.norm(V.perp(Math.abs(dd[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0], dd)), e2 = V.cross(dd, e1);
    for (let t = 0; t <= 1.0001; t += 0.5 / V.dist(s.a, s.b)) {
      const c = V.add(s.a, V.mul(V.sub(s.b, s.a), t));
      ptsBroches.push(...c);
      for (let k = 0; k < 8; k++) ptsBroches.push(...V.add(c, V.add(V.mul(e1, rB * Math.cos(k * Math.PI / 4)), V.mul(e2, rB * Math.sin(k * Math.PI / 4)))));
    }
  }
  const nrm = normalesSommets(pos, idx);
  // joint ends of the ulna (no cartilage map for it): the 10 mm of each end along the axis
  // (DISTANCE_MIN_ARTICULATION_MM of step 7) are treated as cartilage by the placement of the pins
  let sMin = Infinity, sMax = -Infinity;
  for (let i = 0; i < pos.length; i += 3) { const s = (pos[i] - C[0]) * d[0] + (pos[i + 1] - C[1]) * d[1] + (pos[i + 2] - C[2]) * d[2]; sMin = Math.min(sMin, s); sMax = Math.max(sMax, s); }
  const bouts = [];
  for (let i = 0; i < pos.length; i += 3) {
    const s = (pos[i] - C[0]) * d[0] + (pos[i + 1] - C[1]) * d[1] + (pos[i + 2] - C[2]) * d[2];
    if (s < sMin + 10 || s > sMax - 10) bouts.push(pos[i], pos[i + 1], pos[i + 2]);
  }
  if (sMax < 10 + 8 || -sMin < 10 + 8) throw new Error(`cut of the ulna ${Math.round(Math.min(sMax, -sMin))} mm from an end: no room for a pin outside the joint`);
  const sections = plans.map((pl_) => sectionPoints(pos, idx, pl_.p, pl_.n));
  const tours = toursFente(plans, face, pos, idx, largeur, sections);
  const centre = (frag, e) => {
    const q = V.add(C, V.mul(d, frag === 'proximal' ? -e : e));
    return milieuSection(pos, idx, q, d, ref, 15) || q;
  };
  // pins of the ulna: 2 per fragment, parallel (no reduction guide for the ulna: it follows the radius, which its
  // reduction guide holds); they are only used to fix the cutting guide of the ulna
  const pl = placerBroches({ u: d, v: d, face, Tinv: RT.I(), largeur, centre, tours, plansProx: plans, plansDist: plans, tousPlans: plans,
    ctx: { osPos: proche(pos), osNrm: proche(nrm), art: Float32Array.from(bouts), voisins: [proche(P.main.pos), Float32Array.from(ptsBroches)], demiLargeur: largeur / 2 } });
  const broches = [];
  for (const pt of pl?.pp?.pts || []) broches.push({ fragment: 'proximal', point: pt, dir: pl.pp.dir, hauteurManchon: 15 });
  for (const pt of pl?.pd?.pts || []) broches.push({ fragment: 'distal', point: pt, dir: pl.pd.dir, hauteurManchon: pl.pd.hauteurManchon });
  const alertes = [];
  for (const [frag, pr_] of [['proximal', pl?.pp], ['distal', pl?.pd]]) {
    if (!pr_?.ok) alertes.push(`pins of the ${frag} fragment of the ulna: ${pr_?.ev?.find((x) => !x.ok)?.raison || 'no possible position'}`);
  }
  if (pl && Math.abs(pl.beta) > 0) alertes.push(`pins of the ulna rotated by ${pl.beta}° around the bone (radius or its pins avoided)`);
  // gap between the two ends of the ulna after the correction (the distal ulna follows the radius): expected, to be reported
  const CdApres = RT.apply(Treel, V.add(C, V.mul(d, 0)));
  return { niveau, fraction, d, centre: C, largeur, sec, face, plans, broches, bouts: Float32Array.from(bouts), distanceBouts: [-sMin, sMax], ok: !!(pl?.pp?.ok && pl?.pd?.ok), beta: pl?.beta || 0,
    eProx: pl?.pp?.e, eDist: pl?.pd?.e, Treel, brochesRadius, ecartApres: V.dist(CdApres, C), alertes };
}
// pins of the radius (segments { a, b }) as closed cylinders (radius of the pin + 0.2 mm), for step 7: the guide of
// the ulna must avoid them (they stay in place until the reduction guide of the radius)
export function cylindresBroches(segments, r = INSTRUMENT.broche / 2 + 0.2, n = 12) {
  const pos = [], idx = [];
  for (const { a, b } of segments) {
    const d = V.norm(V.sub(b, a)), e1 = V.norm(V.perp(Math.abs(d[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0], d)), e2 = V.cross(d, e1);
    const o = pos.length / 3;
    for (const c of [a, b]) for (let k = 0; k < n; k++) {
      const t = 2 * Math.PI * k / n;
      pos.push(...V.add(c, V.add(V.mul(e1, r * Math.cos(t)), V.mul(e2, r * Math.sin(t)))));
    }
    pos.push(...a, ...b);
    const ca = o + 2 * n, cb = ca + 1;
    for (let k = 0; k < n; k++) {
      const k2 = (k + 1) % n;
      idx.push(o + k, o + n + k2, o + n + k, o + k, o + k2, o + n + k2);     // side wall (outward normals)
      idx.push(ca, o + k2, o + k, cb, o + n + k, o + n + k2);                 // lids
    }
  }
  return { pos: Float32Array.from(pos), idx: Uint32Array.from(idx) };
}
// section of the ulna by the plane (p0, d): middle and extents (along the axis ref and its perpendicular), within rayon mm
function sectionUlna(pos, idx, p0, d, ref, rayon) {
  const e1 = V.norm(V.perp(ref, d)), e2 = V.cross(d, e1);
  let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity;
  for (const q of sectionPoints(pos, idx, p0, d)) {
    const r = V.sub(q, p0);
    if (V.len(r) > rayon) continue;
    const x = V.dot(r, e1), y = V.dot(r, e2);
    a0 = Math.min(a0, x); a1 = Math.max(a1, x); b0 = Math.min(b0, y); b1 = Math.max(b1, y);
  }
  if (!Number.isFinite(a0)) return null;
  return { centre: V.add(p0, V.add(V.mul(e1, (a0 + a1) / 2), V.mul(e2, (b0 + b1) / 2))), l1: a1 - a0, l2: b1 - b0 };
}
// Prescription of the guide of the ulna for step 7 (type “section”: one complete cut, no wedge)
export function prescriptionUlna(P, kind, U, extra = {}) {
  const O = P.osteo[kind], R = P.reel;
  const r = (x, dd = 4) => +x.toFixed(dd), p3 = (p) => p.map((x) => r(x));
  const hh = V.norm(V.cross(U.d, U.face));                                  // direction of the slot (⊥ face, ⊥ ulna)
  const out = {
    schema_version: 'v2.2',
    generateur: 'CT-CORA3D (PMD2, ECAM), bone segmented on CT: 2nd bone (ulna), follows the correction of the radius',
    os: 'ulna', cote: 'droit', unites: 'mm',
    fichier_maillage: nomFichierOs(P).replace(/radius/, 'ulna'),
    repere: R && R.miroir ? 'X lateral, Y proximal, Z caudal (mesh frame; left limb mirrored)' : 'X lateral, Y proximal, Z caudal (mesh frame)',
    deformite: { theta_deg: r(P.theta), suit: 'radius' },
    strategie: { type_coin: 'section', regle_paley: null, abord: 'caudolateral', abord_non_usuel: false, faisable_abord_usuel: true,
      voisin_sur_lame: null, charniere_profondeur_mm: 0, coin_mixte: false, configuration_broches: '2+2', osteotomie_complete: true,
      suit_os: 'radius', type_coin_premier_os: kind, niveau_coupe_mm: r(U.niveau, 1), niveau_coupe_fraction: r(U.fraction, 3) },
    charniere: { point: p3(U.centre), direction: p3(hh), d_mm: 0, marge_mm: 0, axe_correction_point: p3(U.centre) },
    plans_coupe: U.plans.map((pl) => ({ point: p3(pl.p), normale: p3(V.norm(pl.n)), profondeur: 'complete' })),
    // movement of the distal end of the ulna: the one of the distal fragment of the radius (real correction, saw kerf included)
    correction: { angle_deg: 0, derotation_deg: 0, T_4x4: RT.toRows4(U.Treel).map((l) => l.map((x) => r(x, 6))), suit: 'distal fragment of the radius' },
    broches: U.broches.map((bb) => ({ fragment: bb.fragment, point_axe: p3(bb.point), direction: p3(V.norm(bb.dir)), diametre_mm: INSTRUMENT.broche })),
    broches_reduction: U.broches.map((bb) => ({ fragment: bb.fragment, point_axe: p3(bb.point), direction: p3(V.norm(bb.dir)), diametre_mm: INSTRUMENT.broche, hauteur_manchon_mm: bb.hauteurManchon || 15 })),
    placement_broches: { rotation_deg: U.beta, inclinaison_deg: 0, distance_coupe_mm: [r(U.eProx || 0, 1), r(U.eDist || 0, 1)], contraintes_respectees: U.ok },
    guide: { face_appui: p3(U.face), axe_os: p3(U.d), axe_distal: p3(U.d), centre_section: p3(U.centre) },
    // no reduction guide for the ulna: it follows the radius, which the reduction guide of the radius holds
    guide_reduction: false,
    // 1st bone: step 7 corrects it with ITS planes and correction (checks and preview after the correction)
    premier_os: { os: 'radius', type_coin: kind, plans_coupe: O.plans.map((pl) => ({ point: p3(pl.p), normale: p3(V.norm(pl.n)) })),
      T_4x4: RT.toRows4(U.Treel).map((l) => l.map((x) => r(x, 6))) },
    prevision: { ecart_bouts_ulna_mm: r(U.ecartApres, 1) },
    alertes: [...U.alertes],
  };
  if (R) out.os_segmente = blocOsSegmente(R);
  if (extra.parametresGuide && Object.keys(extra.parametresGuide).length) out.parametres_guide = { ...extra.parametresGuide };
  return out;
}

// ------------------------------------------------------------ the torsion --
// “Laboratory”: the HEALTHY bone is twisted by τ around its long axis (distal segment turned, progressive
// transition in the middle of the shaft), then the whole bone is laid askew by ρ on the table (positioning
// rotation). What a craniocaudal radiograph sees (projection on X, Y) is compared with what
// the scanner measures (angle between two transverse axes, in 3D).
// Convention (right limb): τ > 0 = EXTERNAL torsion of the distal segment (its cranial face turns towards lateral),
// that is a negative rotation around +Y.
export const TORSION = { niveau: 0.5, largeur: 40, plage: [-45, 45] };
export function makeTorsion(ax, tau, rho = 0) {
  const yA = ax.y_top - TORSION.niveau * (ax.y_top - ax.y_bot);
  const A = ax.centerAt(yA);
  return { A, yA, w: TORSION.largeur, tau, rho, Tr: RT.aboutAxis(A, [0, 1, 0], -rho * RAD) };
}
export function torsionPoint(Tz, p) {
  const b = smoothstep(Tz.yA + Tz.w / 2, Tz.yA - Tz.w / 2, p[1]);
  const q = b > 0 ? RT.apply(RT.aboutAxis(Tz.A, [0, 1, 0], -Tz.tau * b * RAD), p) : [...p];
  return RT.apply(Tz.Tr, q);
}
export function torsionArray(Tz, src, dst) {
  for (let i = 0; i < src.length; i += 3) {
    const q = torsionPoint(Tz, [src[i], src[i + 1], src[i + 2]]);
    dst[i] = q[0]; dst[i + 1] = q[1]; dst[i + 2] = q[2];
  }
}
// Transverse axes used to measure the torsion (pairs of landmarks, from medial to lateral).
// CORA 3D (synthetic model): axis of the neck close to the head, bimalleolar axis.
export const AXES_TORSION = {
  femur: { prox: ['head_center', 'neck_base'], dist: ['cond_med_caud', 'cond_lat_caud'], nomProx: 'femoral neck axis', nomDist: 'caudal condylar axis' },
  tibia: { prox: ['caud_med', 'caud_lat'], dist: ['mall_med', 'mall_lat'], nomProx: 'caudal condylar axis of the tibia', nomDist: 'bimalleolar axis' },
  radius: { prox: ['caud_med', 'caud_lat'], dist: ['mall_med', 'mall_lat'], nomProx: 'mediolateral axis of the radial head', nomDist: 'axis of the styloid processes' },
  humerus: { prox: ['caud_med', 'caud_lat'], dist: ['mall_med', 'mall_lat'], nomProx: 'axis of the tubercles (lesser -> greater)', nomDist: 'axis of the epicondyles' },
};
// Published definitions (CT), used as soon as the landmarks exist (segmented bone):
//   femur: Al Aiyan 2021, axis of the shaft, axis of the neck = centre of the head → base of the neck at the level of the
//          lesser trochanter, caudal condylar line; + = anteversion (neck directed cranially);
//   tibia: Brühschwein 2023, long axis through the centres of the shaft, caudal condylar line and antecochlear axis;
//          − = internal, + = external (Methods of Longo 2022; the abstract of this article swaps the two words).
export const AXES_TORSION_PUBLIES = {
  femur: { prox: ['head_center', 'neck_base_lt'], dist: ['cond_med_caud', 'cond_lat_caud'], long: ['fem_axe_13', 'fem_axe_12'], nomProx: 'neck axis (base at the lesser trochanter)', nomDist: 'caudal condylar line' },
  tibia: { prox: ['caud_med', 'caud_lat'], dist: ['ant_med', 'ant_lat'], long: ['tib_shaft_prox', 'tib_shaft_dist'], nomProx: 'caudal condylar line', nomDist: 'antecochlear axis' },
  // radius (etape6_reperes.py, same definition): mediolateral axis of the radial head (perpendicular to the direction
  // radius → ulna at the neck) → long axis of the carpal surface, around the mechanical axis
  radius: { prox: ['rad_prox_ml_med', 'rad_prox_ml_lat'], dist: ['rad_dist_ml_med', 'rad_dist_ml_lat'], long: ['eminence', 'distal_center'], nomProx: 'mediolateral axis of the radial head', nomDist: 'long axis of the carpal surface' },
  humerus: { prox: ['hum_prox_ml_med', 'hum_prox_ml_lat'], dist: ['hum_epi_med', 'hum_epi_lat'], long: ['eminence', 'distal_center'], nomProx: 'axis of the tubercles (lesser -> greater)', nomDist: 'axis of the epicondyles' },
};
// humerus: torsion (axis of the tubercles -> axis of the epicondyles) of the healthy humerus of the synthetic model (measured, in °)
export const TORSION_HUMERUS_SAIN = 22.2;
export const TORSION_NORMALE = {
  femur: { m: 31, sd: 5, seuils: [20, 35], nom: 'femoral anteversion', src: 'Al Aiyan et al. 2021 (CT); thresholds of Longo et al. 2022' },
  tibia: { m: -4, sd: null, seuils: [-10, 2], nom: 'tibial torsion', src: 'Brühschwein et al. 2023 (3D-CT); thresholds of Longo et al. 2022 (Methods)' },
  humerus: { m: TORSION_HUMERUS_SAIN, sd: 6, seuils: [TORSION_HUMERUS_SAIN - 12, TORSION_HUMERUS_SAIN + 12], nom: 'humeral torsion', src: 'no published value retained: healthy humerus of the synthetic model, ± 12°' },
  radius: { m: 3.6, sd: 6.4, seuils: [3.6 - 2 * 6.4, 3.6 + 2 * 6.4], nom: 'radial torsion', src: 'Kroner et al. 2017 (CT, healthy medium to large dogs: 3.6 ± 6.4°); Shih Tzu 20.9 ± 3.0° (Jeong et al. 2020)' },
};
export const axesTorsion = (bone, L) => (AXES_TORSION_PUBLIES[bone][bone === 'femur' ? 'prox' : 'dist'].every((k) => L[k]) && AXES_TORSION_PUBLIES[bone].long.every((k) => L[k])
  ? { ...AXES_TORSION_PUBLIES[bone], publiee: true } : { ...AXES_TORSION[bone], publiee: false });
// signed angle (°) from a to b around the axis (right-hand rule), after projection on the plane ⊥ axe
const angleAutour = (a, b, axe) => { const pa = V.perp(a, axe), pb = V.perp(b, axe); return Math.atan2(V.dot(V.cross(pa, pb), axe), V.dot(pa, pb)) * DEG; };
// Measurements on a bone (landmarks L): 3D torsion (CT) and quantities read on the craniocaudal radiograph.
export function mesuresTorsion(bone, L) {
  const A = axesTorsion(bone, L);
  const long = A.long
    ? V.norm(V.sub(L[A.long[0]], L[A.long[1]]))
    : bone === 'femur' ? V.norm(V.sub(L.head_center, V.mid(L.cond_med_dist, L.cond_lat_dist))) : V.norm(V.sub(L.eminence, L.distal_center));
  const tp = V.perp(V.sub(L[A.prox[1]], L[A.prox[0]]), long), td = V.perp(V.sub(L[A.dist[1]], L[A.dist[0]]), long);
  // femur: anteversion angle (≈ +31° healthy; < 20° = external torsion); tibia: − internal, + external (Longo 2022)
  const torsion3D = bone === 'femur' ? angleAutour(tp, td, long) : -angleAutour(tp, td, long);
  const lx = (a, b) => Math.abs(L[b][0] - L[a][0]);
  const radio = bone === 'femur'
    ? { condyles: lx('cond_med_dist', 'cond_lat_dist'), epicondyles: lx('epi_med', 'epi_lat'), col: P2.dist(VUE.F.to2(L.head_center), VUE.F.to2(L.neck_base)) }
    : { condyles: lx('caud_med', 'caud_lat'), epicondyles: lx('mall_med', 'mall_lat'), col: lx('plat_med', 'plat_lat') };
  // orientation of each transverse axis relative to the detector (0° = parallel to the film), around Y
  const orient = (t) => Math.atan2(-t[2], t[0]) * DEG;
  return { torsion3D, radio, orientProx: orient(tp), orientDist: orient(td), publiee: A.publiee, axes: A };
}
export function planTorsion(model, bone, tau, rho = 0) {
  const ref = reference(model, bone);
  const Tz = makeTorsion(ref.ax, tau, rho);
  const L = {};
  for (const [k, v] of Object.entries(ref.L0)) L[k] = torsionPoint(Tz, v);
  const m = mesuresTorsion(bone, L), m0 = mesuresTorsion(bone, ref.L0);
  // epicondylar (or bimalleolar) width projected as a function of the rotation of the distal end
  const courbe = [];
  for (let a = TORSION.plage[0]; a <= TORSION.plage[1]; a += 1) {
    const Ta = makeTorsion(ref.ax, 0, a);
    const La = {};
    for (const key of ['epi_med', 'epi_lat', 'cond_med_dist', 'cond_lat_dist', 'mall_med', 'mall_lat', 'caud_med', 'caud_lat']) if (ref.L0[key]) La[key] = torsionPoint(Ta, ref.L0[key]);
    const lx = (p, q) => Math.abs(La[q][0] - La[p][0]);
    courbe.push({ a, largeur: bone === 'femur' ? lx('epi_med', 'epi_lat') : lx('mall_med', 'mall_lat') });
  }
  return { bone, tau, rho, Tz, L, m, m0, courbe, dTorsion: m.torsion3D - m0.torsion3D };
}

// ---------------------------------------------------- mesh cutting ----
// (taken from v1) Mesh: { pos, nrm, attr: {…}, tri, tag }; tag 0 = surface, k > 0 = cut face.
export function meshFromArrays(pos, idx, nrm, attrs) {
  return {
    pos: Array.from(pos), nrm: nrm ? Array.from(nrm) : null,
    attr: Object.fromEntries(Object.entries(attrs || {}).map(([k, a]) => [k, Array.from(a)])),
    tri: Array.from(idx), tag: new Array(idx.length / 3).fill(0),
  };
}

// Cuts by the plane (p0, n), keeps the side sign·(x−p0)·n ≥ 0 and caps the cut (tag = capTag).
// One intersection vertex per edge, shared by the neighbouring triangles => watertight fragment.
// triangulate(outline2D, holes2D) -> [[i, j, k], …] (e.g. THREE.ShapeUtils.triangulateShape)
export function clipMesh(M, p0, n, sign, capTag, triangulate) {
  n = V.norm(n);
  const nv = M.pos.length / 3;
  const d = new Float64Array(nv);
  for (let i = 0; i < nv; i++) d[i] = sign * ((M.pos[3 * i] - p0[0]) * n[0] + (M.pos[3 * i + 1] - p0[1]) * n[1] + (M.pos[3 * i + 2] - p0[2]) * n[2]);
  const out = {
    pos: M.pos.slice(), nrm: M.nrm ? M.nrm.slice() : null,
    attr: Object.fromEntries(Object.entries(M.attr).map(([k, a]) => [k, a.slice()])), tri: [], tag: [],
  };
  const edgeMap = new Map();
  const segs = [];
  const inside = (i) => d[i] >= 0;
  const cut = (i, j) => {
    const key = i < j ? i * 4194304 + j : j * 4194304 + i;
    let k = edgeMap.get(key);
    if (k !== undefined) return k;
    const t = d[i] / (d[i] - d[j]);
    k = out.pos.length / 3;
    for (let c = 0; c < 3; c++) out.pos.push(M.pos[3 * i + c] + (M.pos[3 * j + c] - M.pos[3 * i + c]) * t);
    if (out.nrm) for (let c = 0; c < 3; c++) out.nrm.push(M.nrm[3 * i + c] + (M.nrm[3 * j + c] - M.nrm[3 * i + c]) * t);
    for (const a in out.attr) out.attr[a].push(M.attr[a][i] + (M.attr[a][j] - M.attr[a][i]) * t);
    edgeMap.set(key, k);
    return k;
  };
  const T = M.tri;
  for (let f = 0; f < T.length; f += 3) {
    const a = T[f], b = T[f + 1], c = T[f + 2], tg = M.tag[f / 3];
    const ia = inside(a), ib = inside(b), ic = inside(c);
    const cnt = ia + ib + ic;
    if (cnt === 3) { out.tri.push(a, b, c); out.tag.push(tg); continue; }
    if (cnt === 0) continue;
    let A = a, B = b, C = c;
    const lone = cnt === 1 ? (ia ? 0 : ib ? 1 : 2) : (!ia ? 0 : !ib ? 1 : 2);
    if (lone === 1) [A, B, C] = [b, c, a];
    else if (lone === 2) [A, B, C] = [c, a, b];
    const pAB = cut(A, B), pCA = cut(C, A);
    if (cnt === 1) { out.tri.push(A, pAB, pCA); out.tag.push(tg); segs.push([pAB, pCA]); }
    else { out.tri.push(pAB, B, C, pAB, C, pCA); out.tag.push(tg, tg); segs.push([pCA, pAB]); }
  }
  // capping: chain the segments into closed outlines, then triangulate each outline (with its holes)
  const next = new Map();
  for (const [s, e] of segs) next.set(s, e);
  const visited = new Set();
  const loops = [];
  for (const [s] of segs) {
    if (visited.has(s)) continue;
    const loop = [];
    let cur = s, guard = 0;
    while (cur !== undefined && !visited.has(cur) && guard++ < 1e6) { visited.add(cur); loop.push(cur); cur = next.get(cur); }
    if (cur === s && loop.length >= 3) loops.push(loop);
  }
  const b1 = V.norm(Math.abs(n[0]) < 0.9 ? V.cross(n, [1, 0, 0]) : V.cross(n, [0, 1, 0]));
  const b2 = V.cross(n, b1);
  const P = (k) => [out.pos[3 * k], out.pos[3 * k + 1], out.pos[3 * k + 2]];
  const to2 = (k) => { const r = V.sub(P(k), p0); return [V.dot(r, b1), V.dot(r, b2)]; };
  const L2 = loops.map((lp) => lp.map(to2));
  const inPoly = (pt, pl) => {
    let ins = false;
    for (let i = 0, j = pl.length - 1; i < pl.length; j = i++) {
      const [xi, yi] = pl[i], [xj, yj] = pl[j];
      if ((yi > pt[1]) !== (yj > pt[1]) && pt[0] < (xj - xi) * (pt[1] - yi) / (yj - yi) + xi) ins = !ins;
    }
    return ins;
  };
  const depth = L2.map((pl, i) => L2.reduce((acc, ql, j) => acc + (j !== i && inPoly(pl[0], ql) ? 1 : 0), 0));
  const capNormal = V.mul(n, -sign);
  for (let i = 0; i < loops.length; i++) {
    if (depth[i] % 2 === 1) continue;
    const holes = [];
    for (let j = 0; j < loops.length; j++) if (depth[j] % 2 === 1 && depth[j] === depth[i] + 1 && inPoly(L2[j][0], L2[i])) holes.push(j);
    let faces;
    try { faces = triangulate(L2[i], holes.map((j) => L2[j])); } catch (e) { faces = []; }
    const map = [...loops[i], ...holes.flatMap((j) => loops[j])];
    for (const [x, y, z] of faces) {
      const ia = map[x], ib = map[y], ic = map[z];
      const nf = V.cross(V.sub(P(ib), P(ia)), V.sub(P(ic), P(ia)));
      if (V.dot(nf, capNormal) >= 0) out.tri.push(ia, ib, ic); else out.tri.push(ia, ic, ib);
      out.tag.push(capTag + (holes.length ? 100 : 0));     // ≥ 100: section with a medullary canal (compact bone)
    }
  }
  out.loops = loops.filter((_, i) => depth[i] % 2 === 0).map((lp) => lp.map(P));   // outer outlines (3D)
  return out;
}

// ------------------------------------------------------------- binary STL --
// parts: [{ pos: Float32Array|number[], idx: Uint32Array|number[] }] -> Uint8Array (binary STL, mm)
export function stlBinary(parts, name = 'cora3d') {
  let nTri = 0;
  for (const p of parts) nTri += p.idx.length / 3;
  const buf = new ArrayBuffer(84 + 50 * nTri);
  const dv = new DataView(buf);
  for (let i = 0; i < Math.min(79, name.length); i++) dv.setUint8(i, name.charCodeAt(i) & 0x7f);
  dv.setUint32(80, nTri, true);
  let o = 84;
  for (const p of parts) {
    const P = (i) => [p.pos[3 * i], p.pos[3 * i + 1], p.pos[3 * i + 2]];
    for (let f = 0; f < p.idx.length; f += 3) {
      const a = P(p.idx[f]), b = P(p.idx[f + 1]), c = P(p.idx[f + 2]);
      const n = V.norm(V.cross(V.sub(b, a), V.sub(c, a)));
      for (const x of [n, a, b, c]) { dv.setFloat32(o, x[0], true); dv.setFloat32(o + 4, x[1], true); dv.setFloat32(o + 8, x[2], true); o += 12; }
      dv.setUint16(o, 0, true); o += 2;
    }
  }
  return new Uint8Array(buf);
}

// diagnostic access (tests)
export const _interne = { evaluerBroche, manchonLibre, toursFente, distTour, placerBroches, normalesSommets, etendueLeLong };
