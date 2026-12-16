// =============================================================================
// cora_simple.js — cœur de calcul de CORA 3D (sans graphisme, utilisable sous Node)
// -----------------------------------------------------------------------------
// Cas : fémur ou tibia, composante FRONTALE (varus / valgus) éventuellement associée à une
// composante SAGITTALE (procurvatum / recurvatum). Le segment distal tourne d'un angle θ
// autour d'un axe OBLIQUE (perpendiculaire à l'os) passant par l'apex : c'est une déformité
// angulaire dans un plan oblique, comme sur la plupart des vrais patients.
//
// Méthode CORA (Paley 2002), faite en 3D puis montrée dans les deux vues radiographiques :
//   1. lignes d'orientation articulaire (JOL), dans le plan frontal ET dans le plan sagittal ;
//   2. axe de chaque segment construit depuis ses JOL avec l'orientation NORMALE (os sain) ;
//   3. CORA = milieu de la perpendiculaire commune aux deux axes, θ = angle 3D entre eux ;
//      projections : composante frontale F, composante sagittale S, tan²θ = tan²F + tan²S ;
//   4. plan de la déformité (orientation φ), bissectrice transverse, ACA ⊥ à ce plan (oblique) ;
//   5. règle 1 : ostéotomie au CORA, charnière sur la bissectrice -> correction sans translation ;
//   6. prescription pour le guide de coupe : plans de coupe, charnière, broches de réduction.
//
// Définitions des angles (IMAIOS vet-Anatomy ; Dismukes 2007 et 2008 ; Tomlinson 2007 ; Kara 2018).
// Repère de chaque os (membre DROIT) : X latéral, Y proximal, Z caudal (mm).
// Plan frontal = (X, Y), vecteur 2D [x, y] ; plan sagittal = (Z, Y), vecteur 2D [z, y].
// =============================================================================

export const DEG = 180 / Math.PI;
export const RAD = Math.PI / 180;
export const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
export const smoothstep = (e0, e1, x) => { const t = clamp((x - e0) / (e1 - e0), 0, 1); return t * t * (3 - 2 * t); };

// ----------------------------------------------------------------- vecteurs 3D --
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
  // angle non signé (°) entre deux directions
  angle: (a, b) => Math.acos(clamp(V.dot(a, b) / ((V.len(a) * V.len(b)) || 1), -1, 1)) * DEG,
  // composante de a perpendiculaire à la direction unitaire n
  perp: (a, n) => V.sub(a, V.mul(n, V.dot(a, n))),
  // distance du point x à la droite (p, d unitaire)
  distLine: (x, p, d) => V.len(V.perp(V.sub(x, p), d)),
};

// ----------------------------------------------------------------- vecteurs 2D --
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
  perp: (a) => [-a[1], a[0]],                                       // +90° (sens trigonométrique)
  rot: (a, ang) => { const c = Math.cos(ang), s = Math.sin(ang); return [c * a[0] - s * a[1], s * a[0] + c * a[1]]; },
  // angle signé (rad) pour aller de a à b, dans ]−π, π] ; positif = sens trigonométrique
  ang: (a, b) => Math.atan2(a[0] * b[1] - a[1] * b[0], a[0] * b[0] + a[1] * b[1]),
  // angle non signé (°) entre deux directions, dans [0, 180]
  angU: (a, b) => Math.acos(clamp((a[0] * b[0] + a[1] * b[1]) / ((Math.hypot(a[0], a[1]) * Math.hypot(b[0], b[1])) || 1), -1, 1)) * DEG,
  // intersection des droites (p + s·d) et (q + t·e)
  intersect: (p, d, q, e) => { const den = d[0] * e[1] - d[1] * e[0]; if (Math.abs(den) < 1e-12) return null; const w = [q[0] - p[0], q[1] - p[1]]; const s = (w[0] * e[1] - w[1] * e[0]) / den; return [p[0] + s * d[0], p[1] + s * d[1]]; },
  // distance du point x à la droite (p, d unitaire)
  distLine: (x, p, d) => Math.abs((x[0] - p[0]) * d[1] - (x[1] - p[1]) * d[0]),
};

// Les deux vues radiographiques : projection orthogonale d'un point 3D sur le plan de la vue.
// F (frontale, crânio-caudale) : [x, y] ; S (sagittale, médio-latérale) : [z, y].
export const VUE = {
  F: { to2: (p) => [p[0], p[1]], nom: 'frontal', normale: [0, 0, 1] },
  S: { to2: (p) => [p[2], p[1]], nom: 'sagittal', normale: [1, 0, 0] },
};

// ------------------------------------------------- transformations rigides 3D --
// T = { R: mat3 (9 nombres, ligne par ligne), t: vec3 } :  p -> R p + t
export const M3 = {
  I: () => [1, 0, 0, 0, 1, 0, 0, 0, 1],
  mv: (A, v) => [A[0] * v[0] + A[1] * v[1] + A[2] * v[2], A[3] * v[0] + A[4] * v[1] + A[5] * v[2], A[6] * v[0] + A[7] * v[1] + A[8] * v[2]],
  mul: (A, B) => { const C = new Array(9); for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) C[3 * i + j] = A[3 * i] * B[j] + A[3 * i + 1] * B[3 + j] + A[3 * i + 2] * B[6 + j]; return C; },
  T: (A) => [A[0], A[3], A[6], A[1], A[4], A[7], A[2], A[5], A[8]],
  // rotation d'angle a (rad) autour de l'axe unitaire n (formule de Rodrigues)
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
  // rotation d'angle a (rad) autour de la droite (c, n)
  aboutAxis: (c, n, a) => { const R = M3.axisAngle(n, a); return { R, t: V.sub(c, M3.mv(R, c)) }; },
  compose: (A, B) => ({ R: M3.mul(A.R, B.R), t: V.add(M3.mv(A.R, B.t), A.t) }),   // A ∘ B
  inv: (T) => { const Rt = M3.T(T.R); return { R: Rt, t: V.neg(M3.mv(Rt, T.t)) }; },
  toMat4: (T) => { const R = T.R; return [R[0], R[3], R[6], 0, R[1], R[4], R[7], 0, R[2], R[5], R[8], 0, T.t[0], T.t[1], T.t[2], 1]; },
  toRows4: (T) => [[T.R[0], T.R[1], T.R[2], T.t[0]], [T.R[3], T.R[4], T.R[5], T.t[1]], [T.R[6], T.R[7], T.R[8], T.t[2]], [0, 0, 0, 1]],
};

// ------------------------------------------------------------------ les cas --
export const OS = ['femur', 'tibia', 'radius', 'humerus'];
export const FRONTAL = ['varus', 'valgus'];
export const SAGITTAL = ['aucun', 'procurvatum', 'recurvatum'];
// Le RADIUS (patte avant ; os segmenté ou os fictif) suit la logique du tibia : deux articulations à lignes
// articulaires médio-latérales et crânio-caudales, un os voisin fin et parallèle (l'ulna, comme la fibula), deux
// processus styloïdes (comme les malléoles). Ses repères reçoivent aussi les noms de ceux du tibia (modeleReel), si bien
// que tout ce qui est commun (cadres articulaires, broches, guide…) est partagé ; ses axes (axesRadius), ses angles
// (mesurerRadius) et ses valeurs normales lui sont propres.
// L'HUMÉRUS (patte avant, os fictif ; os segmenté : repères de l'étape 6 à venir) suit aussi la logique du tibia : axe
// mécanique du centre de la tête au centre du condyle, deux articulations à lignes articulaires de face et de profil ;
// angles mMPHA, mLDHA (face), mCaPHA, mCrDHA (profil) (Wood et al. 2014). Ses repères (hum_*) reçoivent aussi les noms
// de leurs équivalents tibiaux (ALIAS_HUMERUS).
export const commeTibia = (bone) => bone === 'tibia' || bone === 'radius' || bone === 'humerus';
export const NOM_OS = { femur: 'Fémur', tibia: 'Tibia', radius: 'Radius', humerus: 'Humérus' };
export function casDe(id) {
  const [bone, frontal, sagittal = 'aucun'] = id.split('-');
  const titre = `${NOM_OS[bone]} ${frontal}${sagittal === 'aucun' ? '' : ' + ' + sagittal}`;
  return { id: `${bone}-${frontal}-${sagittal}`, bone, frontal, sagittal, titre, pur: sagittal === 'aucun' };
}
export const CAS = OS.flatMap((b) => FRONTAL.flatMap((f) => SAGITTAL.map((s) => casDe(`${b}-${f}-${s}`))));

// thetaF / thetaS : amplitudes imposées (°) dans le plan frontal / sagittal (angles PROJETÉS, comme sur
// les radiographies) ; niveau : position de l'apex en fraction de la longueur depuis l'extrémité proximale ;
// largeur : zone de transition de la courbure (mm). Plages de niveau : l'apex doit rester à distance des
// repères utilisés par la méthode (sinon ils seraient eux-mêmes déformés).
export const REGLAGES = {
  femur: { thetaF: 15, thetaS: 10, niveau: 0.72, largeur: 14, niveaux: [0.62, 0.82], thetasF: [5, 30], thetasS: [3, 25] },
  tibia: { thetaF: 15, thetaS: 10, niveau: 0.60, largeur: 12, niveaux: [0.25, 0.85], thetasF: [5, 30], thetasS: [3, 25] },
  // radius : apex à 9,5 mm au moins des niveaux 40, 50, 60, 75 et 80 % (milieux de la diaphyse qui portent ses axes)
  radius: { thetaF: 15, thetaS: 10, niveau: 0.65, largeur: 12, niveaux: [0.45, 0.85], thetasF: [5, 30], thetasS: [3, 25] },
  humerus: { thetaF: 15, thetaS: 10, niveau: 0.55, largeur: 12, niveaux: [0.30, 0.75], thetasF: [5, 30], thetasS: [3, 25] },
};
// Préréglages cliniques (os fictif ; déformité de test d'un os segmenté) : déformités typiques du membre pelvien du chien,
// avec leur contexte et, quand il existe, le traitement publié. F, S : angles projetés (°) ; niveau : apex en fraction de la
// longueur depuis proximal ; torsion du segment distal (°, + externe).
export const PRESETS_DEFORMITE = [
  { id: 'tib-valgus-prox', os: 'tibia', titre: 'Tibia : valgus proximal (mMPTA élevé)', frontal: 'valgus', sagittal: 'aucun', thetaF: 12, thetaS: 0, niveau: 0.27, torsion: 0,
    contexte: 'Valgus proximal du tibia, souvent associé à la rupture du ligament croisé crânial. Traitement publié : TPLO + coin de fermeture médial (Vezzoni L 2020 : mMPTA 101° → 92,8°).', ref: 'vezzoni20' },
  { id: 'tib-varus-prox', os: 'tibia', titre: 'Tibia : varus proximal', frontal: 'varus', sagittal: 'aucun', thetaF: 10, thetaS: 0, niveau: 0.30, torsion: 0,
    contexte: 'Varus de la métaphyse proximale ; plateau tibial incliné vers médial.' },
  { id: 'tib-pes-varus', os: 'tibia', titre: 'Tibia : pes varus du teckel (varus distal + torsion interne)', frontal: 'varus', sagittal: 'aucun', thetaF: 22, thetaS: 0, niveau: 0.82, torsion: -15,
    contexte: 'Fermeture prématurée de la partie latérale de la physe distale : varus distal, souvent avec torsion interne. Traitement publié : coin d\'ouverture médial au CORA, corticale latérale conservée comme charnière (Petazzoni 2012) ; guides imprimés (Bright 2024).', ref: 'petazzoni' },
  { id: 'tib-valgus-dist', os: 'tibia', titre: 'Tibia : valgus distal', frontal: 'valgus', sagittal: 'aucun', thetaF: 14, thetaS: 0, niveau: 0.80, torsion: 0,
    contexte: 'Valgus du tibia distal (cal vicieux ou trouble de croissance).' },
  { id: 'tib-recurvatum', os: 'tibia', titre: 'Tibia : recurvatum diaphysaire (cal vicieux)', frontal: 'varus', sagittal: 'recurvatum', thetaF: 0, thetaS: 15, niveau: 0.50, torsion: 0,
    contexte: 'Angulation pure dans le plan sagittal (apex caudal) : la face du coin est crâniale ou caudale, hors des abords usuels ; le guide se pose sur la face médiale la plus proche (ostéotomie complète).' },
  { id: 'tib-procurvatum', os: 'tibia', titre: 'Tibia : procurvatum', frontal: 'varus', sagittal: 'procurvatum', thetaF: 0, thetaS: 12, niveau: 0.55, torsion: 0,
    contexte: 'Angulation pure dans le plan sagittal (apex crânial).' },
  { id: 'tib-varus-procurvatum', os: 'tibia', titre: 'Tibia : varus + procurvatum (plan oblique)', frontal: 'varus', sagittal: 'procurvatum', thetaF: 15, thetaS: 10, niveau: 0.60, torsion: 0,
    contexte: 'Une seule angulation dans un plan oblique : un seul coin oblique corrige les deux composantes.' },
  { id: 'tib-varus-recurvatum', os: 'tibia', titre: 'Tibia : varus + recurvatum (plan oblique)', frontal: 'varus', sagittal: 'recurvatum', thetaF: 15, thetaS: 10, niveau: 0.60, torsion: 0,
    contexte: 'Convexité caudo-latérale : le coin de fermeture devrait être retiré par la face caudo-latérale (fibula, hors abord) ; le coin d\'ouverture médial est réalisable.' },
  { id: 'tib-valgus-recurvatum', os: 'tibia', titre: 'Tibia : valgus + recurvatum', frontal: 'valgus', sagittal: 'recurvatum', thetaF: 12, thetaS: 12, niveau: 0.45, torsion: 0,
    contexte: 'Convexité caudo-médiale : coin de fermeture retiré par la face médiale.' },
  { id: 'tib-torsion-externe', os: 'tibia', titre: 'Tibia : valgus léger + torsion externe', frontal: 'valgus', sagittal: 'aucun', thetaF: 8, thetaS: 0, niveau: 0.50, torsion: 25,
    contexte: 'Torsion externe du segment distal : la correction ajoute une dérotation, l\'ostéotomie devient complète.' },
  { id: 'tib-grand-varus', os: 'tibia', titre: 'Tibia : grande déformité (varus 28° + recurvatum 15°)', frontal: 'varus', sagittal: 'recurvatum', thetaF: 28, thetaS: 15, niveau: 0.65, torsion: 0,
    contexte: 'Grande correction : l\'ouverture devient importante (greffe), la fermeture raccourcit nettement.' },
  { id: 'fem-varus-distal', os: 'femur', titre: 'Fémur : varus distal (luxation médiale de rotule)', frontal: 'varus', sagittal: 'aucun', thetaF: 14, thetaS: 0, niveau: 0.78, torsion: 0,
    contexte: 'Varus du fémur distal associé à la luxation médiale de la rotule. Traitement publié : coin de fermeture latéral (Brower 2017 : aLDFA 107,6° → 94,1°) ; guides imprimés (Hall 2019).', ref: 'brower' },
  { id: 'fem-valgus-distal', os: 'femur', titre: 'Fémur : valgus distal (luxation latérale de rotule)', frontal: 'valgus', sagittal: 'aucun', thetaF: 10, thetaS: 0, niveau: 0.78, torsion: 0,
    contexte: 'Valgus du fémur distal (grandes races), associé à la luxation latérale de la rotule ; coin de fermeture médial ou hémiépiphysiodèse chez le jeune (Vezzoni L 2022).', ref: 'vezzoni22' },
  { id: 'fem-varus-torsion', os: 'femur', titre: 'Fémur : varus distal + torsion externe', frontal: 'varus', sagittal: 'aucun', thetaF: 12, thetaS: 0, niveau: 0.75, torsion: 15,
    contexte: 'Varus distal avec torsion du segment distal : correction angulaire + dérotation (ostéotomie complète).' },
  { id: 'fem-procurvatum', os: 'femur', titre: 'Fémur : procurvatum distal', frontal: 'varus', sagittal: 'procurvatum', thetaF: 0, thetaS: 12, niveau: 0.72, torsion: 0,
    contexte: 'Angulation pure dans le plan sagittal : la face du coin est crâniale ou caudale (exclues : quadriceps, nerf sciatique).' },
  { id: 'fem-recurvatum', os: 'femur', titre: 'Fémur : recurvatum (cal vicieux)', frontal: 'varus', sagittal: 'recurvatum', thetaF: 0, thetaS: 15, niveau: 0.70, torsion: 0,
    contexte: 'Cal vicieux en recurvatum.' },
  { id: 'fem-varus-procurvatum', os: 'femur', titre: 'Fémur : varus + procurvatum (plan oblique)', frontal: 'varus', sagittal: 'procurvatum', thetaF: 12, thetaS: 10, niveau: 0.75, torsion: 0,
    contexte: 'Une seule angulation oblique au fémur distal.' },
  // patte avant (os fictif) : déformités de croissance de l'avant-bras et de l'humérus. Radius : apex à 9,5 mm au moins
  // des niveaux 40, 50, 60, 75 et 80 % (milieux de la diaphyse qui portent ses axes, remesurés après la correction)
  { id: 'rad-valgus-procurv-ext', os: 'radius', titre: 'Radius : valgus + procurvatum + torsion externe (fermeture de la physe ulnaire distale)', frontal: 'valgus', sagittal: 'procurvatum', thetaF: 15, thetaS: 15, niveau: 0.70, torsion: 15,
    contexte: 'Déformité de croissance la plus fréquente de l\'avant-bras : la physe distale de l\'ulna se ferme trop tôt, l\'ulna retient le radius qui s\'arque (valgus, procurvatum excessif) et tourne vers l\'extérieur. Traitement publié : ostéotomie du radius au CORA et de l\'ulna, guides imprimés (Fox 2006 ; Carwardine 2021).', ref: 'fox06' },
  { id: 'rad-valgus-dist', os: 'radius', titre: 'Radius : valgus distal', frontal: 'valgus', sagittal: 'aucun', thetaF: 14, thetaS: 0, niveau: 0.85, torsion: 0,
    contexte: 'Valgus du radius distal (cal vicieux ou trouble de croissance) ; ulna coupée en plus du radius.' },
  { id: 'rad-varus-dist', os: 'radius', titre: 'Radius : varus distal (fermeture de la physe radiale distale, partie médiale)', frontal: 'varus', sagittal: 'aucun', thetaF: 12, thetaS: 0, niveau: 0.85, torsion: 0,
    contexte: 'Fermeture asymétrique de la physe distale du radius : le carpe part vers médial.' },
  { id: 'rad-procurvatum', os: 'radius', titre: 'Radius : procurvatum excessif', frontal: 'valgus', sagittal: 'procurvatum', thetaF: 0, thetaS: 15, niveau: 0.65, torsion: 0,
    contexte: 'Courbure crâniale excessive de la diaphyse (le radius normal est déjà arqué vers l\'avant : seul l\'excès est corrigé).' },
  { id: 'rad-cal-vicieux', os: 'radius', titre: 'Radius : cal vicieux diaphysaire (varus + recurvatum)', frontal: 'varus', sagittal: 'recurvatum', thetaF: 12, thetaS: 10, niveau: 0.55, torsion: 0,
    contexte: 'Fracture de l\'avant-bras consolidée en mauvaise position, fréquente chez les petites races.' },
  { id: 'rad-grand', os: 'radius', titre: 'Radius : grande déformité (valgus 25° + procurvatum 15° + torsion externe 20°)', frontal: 'valgus', sagittal: 'procurvatum', thetaF: 25, thetaS: 15, niveau: 0.70, torsion: 20,
    contexte: 'Déformité sévère de l\'avant-bras : correction angulaire + dérotation (ostéotomie complète).' },
  { id: 'hum-varus', os: 'humerus', titre: 'Humérus : varus proximal (petites races)', frontal: 'varus', sagittal: 'aucun', thetaF: 15, thetaS: 0, niveau: 0.35, torsion: 0,
    contexte: 'Humerus varus des petites races (trouble de la physe proximale) : tête et diaphyse inclinées vers médial.' },
  { id: 'hum-valgus-dist', os: 'humerus', titre: 'Humérus : valgus distal', frontal: 'valgus', sagittal: 'aucun', thetaF: 12, thetaS: 0, niveau: 0.72, torsion: 0,
    contexte: 'Valgus de l\'humérus distal (cal vicieux supracondylaire).' },
  { id: 'hum-cal-vicieux', os: 'humerus', titre: 'Humérus : cal vicieux diaphysaire (varus + procurvatum)', frontal: 'varus', sagittal: 'procurvatum', thetaF: 12, thetaS: 10, niveau: 0.55, torsion: 0,
    contexte: 'Fracture de la diaphyse humérale consolidée en mauvaise position ; abord latéral : attention au nerf radial.' },
  { id: 'hum-torsion', os: 'humerus', titre: 'Humérus : varus + torsion interne', frontal: 'varus', sagittal: 'aucun', thetaF: 10, thetaS: 0, niveau: 0.5, torsion: -15,
    contexte: 'Angulation et torsion du segment distal : correction angulaire + dérotation (ostéotomie complète).' },
];
export const CHARNIERE_RETRAIT = 2;     // mm : la charnière reste à 2 mm à l'intérieur de la corticale
// Instrumentation du guide : mêmes valeurs que la v2 (Planificateur_CORA_3Dv2/code_source/parametres.py)
export const INSTRUMENT = {
  lame: 0.6, jeuFente: 0.2,             // mm : épaisseur de lame (BP : 0,5–1 mm) et jeu de la fente
  broche: 1.6, jeuBroche: 0.2,          // mm : broche de Kirschner et jeu du manchon
  facteurBroches: 1.2,                  // distance broche–coupe préférée = 1,2 × largeur locale de l'os (si la place le permet)
  ecartBroches: 10,                     // mm : entraxe des deux broches d'un fragment (préféré, ou imposé en mode manuel)
  ecartMode: 0,                         // entraxe : 0 = automatique (optimisé), 1 = imposé (ecartBroches), le même pour les 2 paires
  ecartBrochesMin: 6.5,                 // mm : écart minimal (manchons Ø 5,8 mm accolés) pour un fragment court
  paroi: 2.0,                           // mm : parois des manchons et des tours de fente du guide (etape7_guide.py)
  jeuGuide: 0.3, coque: 3.0, guidage: 10.0,   // mm : jeu os-guide, épaisseur de coque, hauteur de guidage (parametres.py)
  // zone laissée libre pour la plaque (option) : longueur 0 = pas de zone réservée
  plaqueLongueur: 0, plaqueLargeur: 8, plaqueEpaisseur: 4,
  // vis de la plaque du chirurgien (option ; 0 vis = non prises en compte) : nombre de vis de chaque côté du trait,
  // distance entre deux vis voisines, distance entre les deux vis qui encadrent le trait, diamètre, os minimal à garder
  // entre une broche et une vis
  visParFragment: 0, pasVis: 12, espaceCentralVis: 12, diametreVis: 2.7, margeVis: 1.5,
};
// rayon d'un manchon, demi-épaisseur d'une tour de fente : une broche reste à leur somme + 0,5 mm de chaque plan de coupe
export let RAYON_MANCHON = (INSTRUMENT.broche + INSTRUMENT.jeuBroche) / 2 + INSTRUMENT.paroi;
export let DEMI_TOUR = (INSTRUMENT.lame + INSTRUMENT.jeuFente) / 2 + INSTRUMENT.paroi;
// Guide GÉNÉRIQUE : ses dimensions de conception sont des paramètres (clés de prescription.parametres_guide, lues par
// etape7_guide.py ; mêmes valeurs par défaut que parametres.py). Ceux marqués « inst » servent aussi à la planification
// (placement des broches, tours de fente sur le trajet de la lame) ; ceux marqués « plan » ne servent qu'à elle.
// Les dimensions qui dépendent de l'os (longueur des fentes, hauteur des tours, position des broches, étendue de la
// coque…) en découlent pour chaque scanner.
export const PARAMS_GUIDE = [
  { cle: 'jeu_mm', sym: 'j', nom: 'Jeu entre l\'os et la coque', def: 0.3, min: 0.1, max: 1.0, pas: 0.05, unite: 'mm', groupe: 'Coque', inst: 'jeuGuide' },
  { cle: 'epaisseur_coque_mm', sym: 'e', nom: 'Épaisseur de la coque', def: 3.0, min: 1.5, max: 6, pas: 0.5, unite: 'mm', groupe: 'Coque', inst: 'coque' },
  { cle: 'secteur_deg', sym: 'α', nom: 'Demi-ouverture de la coque autour de la face d\'appui', def: 75, min: 30, max: 120, pas: 5, unite: '°', groupe: 'Coque' },
  { cle: 'marge_mm', sym: 'm', nom: 'Coque au-delà des broches extrêmes', def: 8, min: 3, max: 25, pas: 1, unite: 'mm', groupe: 'Coque' },
  { cle: 'depouille_deg', sym: 'δ', nom: 'Dépouille (pose et retrait sans contre-dépouille)', def: 5, min: 1, max: 15, pas: 1, unite: '°', groupe: 'Coque' },
  { cle: 'conge_mm', sym: 'r', nom: 'Rayon des congés', def: 0.8, min: 0, max: 2, pas: 0.1, unite: 'mm', groupe: 'Coque' },
  { cle: 'epaisseur_min_mm', sym: 'emin', nom: 'Épaisseur minimale imprimable', def: 1.2, min: 0.6, max: 3, pas: 0.1, unite: 'mm', groupe: 'Coque' },
  { cle: 'guidage_mm', sym: 'g', nom: 'Hauteur de guidage minimale au-dessus de la coque (tours, manchons)', def: 10, min: 4, max: 25, pas: 1, unite: 'mm', groupe: 'Fentes et manchons', inst: 'guidage' },
  { cle: 'paroi_mm', sym: 'p', nom: 'Paroi des tours et des manchons', def: 2, min: 1.2, max: 4, pas: 0.1, unite: 'mm', groupe: 'Fentes et manchons', inst: 'paroi' },
  { cle: 'lame_mm', sym: 's', nom: 'Épaisseur de la lame de scie', def: 0.6, min: 0.3, max: 1.5, pas: 0.05, unite: 'mm', groupe: 'Fentes et manchons', inst: 'lame' },
  { cle: 'jeu_fente_mm', sym: 'js', nom: 'Jeu de la fente', def: 0.2, min: 0.05, max: 0.6, pas: 0.05, unite: 'mm', groupe: 'Fentes et manchons', inst: 'jeuFente' },
  { cle: 'broche_mm', sym: 'Øb', nom: 'Diamètre des broches', def: 1.6, min: 1, max: 3.2, pas: 0.1, unite: 'mm', groupe: 'Fentes et manchons', inst: 'broche' },
  { cle: 'jeu_broche_mm', sym: 'jb', nom: 'Jeu du manchon', def: 0.2, min: 0.05, max: 0.6, pas: 0.05, unite: 'mm', groupe: 'Fentes et manchons', inst: 'jeuBroche' },
  { cle: 'pont_mm', sym: 'hp', nom: 'Hauteur des ponts sécables', def: 5, min: 2, max: 10, pas: 0.5, unite: 'mm', groupe: 'Fentes et manchons' },
  { cle: 'chanfrein_mm', sym: 'c', nom: 'Chanfreins d\'entrée (fentes, manchons)', def: 0.5, min: 0, max: 1.5, pas: 0.1, unite: 'mm', groupe: 'Fentes et manchons' },
  { cle: 'ecart_broches_mode', sym: 'me', nom: 'Entraxe des broches : automatique (optimisé, vis de la plaque comprises) ou imposé (valeur eb ci-dessous)', def: 0, min: 0, max: 1, pas: 1, unite: '', groupe: 'Broches (planification)', plan: true, inst: 'ecartMode',
    // textes courts : la liste déroulante doit tenir dans la colonne des valeurs (panneau étroit)
    choix: ['automatique', 'imposé'] },
  { cle: 'ecart_broches_mm', sym: 'eb', nom: 'Entraxe des deux broches d\'un fragment (imposé, ou préféré en automatique ; le même pour les deux paires)', def: 10, min: 6.5, max: 20, pas: 0.5, unite: 'mm', groupe: 'Broches (planification)', plan: true, inst: 'ecartBroches' },
  { cle: 'facteur_distance_broches', sym: 'kd', nom: 'Distance broche–coupe préférée (× largeur de l\'os)', def: 1.2, min: 0.5, max: 3, pas: 0.1, unite: '×', groupe: 'Broches (planification)', plan: true, inst: 'facteurBroches' },
  { cle: 'jeu_voisin_mm', sym: 'jv', nom: 'Distance minimale aux os voisins', def: 1, min: 0.5, max: 4, pas: 0.5, unite: 'mm', groupe: 'Voisins et cartilage' },
  { cle: 'marge_cartilage_mm', sym: 'mc', nom: 'Écart supplémentaire de la coque au cartilage', def: 1, min: 0.5, max: 5, pas: 0.5, unite: 'mm', groupe: 'Voisins et cartilage' },
  { cle: 'reduction_ecart_mm', sym: 'er', nom: 'Guide de réduction : distance de la barre à l\'os', def: 4, min: 2, max: 15, pas: 0.5, unite: 'mm', groupe: 'Guide de réduction' },
  { cle: 'reduction_manchon_mm', sym: 'lr', nom: 'Guide de réduction : longueur des manchons', def: 12, min: 6, max: 25, pas: 1, unite: 'mm', groupe: 'Guide de réduction' },
  { cle: 'reduction_barre_mm', sym: 'tb', nom: 'Guide de réduction : épaisseur de la barre', def: 6, min: 3, max: 12, pas: 0.5, unite: 'mm', groupe: 'Guide de réduction' },
  // plaque posée guide de réduction en place (option) : les broches et les manchons restent hors de la zone de la plaque,
  // la barre du guide de réduction passe au-dessus (étape 7, d'après prescription.plaque) ; 0 = pas de zone réservée
  { cle: 'plaque_longueur_mm', sym: 'Lp', nom: 'Zone de la plaque : longueur (0 = aucune zone réservée)', def: 0, min: 0, max: 160, pas: 2, unite: 'mm', groupe: 'Plaque (posée guide de réduction en place)', plan: true, inst: 'plaqueLongueur' },
  { cle: 'plaque_largeur_mm', sym: 'lp', nom: 'Zone de la plaque : largeur', def: 8, min: 4, max: 16, pas: 0.5, unite: 'mm', groupe: 'Plaque (posée guide de réduction en place)', plan: true, inst: 'plaqueLargeur' },
  // vis de la plaque du chirurgien : les broches passent entre elles, dans l'os, quelle que soit la position de la plaque
  // autour de l'os (y compris exactement sur le guide de réduction)
  { cle: 'vis_par_fragment', sym: 'nv', nom: 'Vis de la plaque : nombre de chaque côté du trait (0 = non prises en compte)', def: 0, min: 0, max: 8, pas: 1, unite: 'vis', groupe: 'Vis de la plaque (option)', plan: true, inst: 'visParFragment' },
  { cle: 'vis_pas_mm', sym: 'pv', nom: 'Vis de la plaque : distance entre deux vis voisines (entraxe des trous)', def: 12, min: 4, max: 40, pas: 0.5, unite: 'mm', groupe: 'Vis de la plaque (option)', plan: true, inst: 'pasVis' },
  { cle: 'vis_espace_central_mm', sym: 'cv', nom: 'Vis de la plaque : distance entre les deux vis qui encadrent le trait', def: 12, min: 4, max: 80, pas: 0.5, unite: 'mm', groupe: 'Vis de la plaque (option)', plan: true, inst: 'espaceCentralVis' },
  { cle: 'vis_diametre_mm', sym: 'Øv', nom: 'Vis de la plaque : diamètre', def: 2.7, min: 1.5, max: 5, pas: 0.1, unite: 'mm', groupe: 'Vis de la plaque (option)', plan: true, inst: 'diametreVis' },
  { cle: 'vis_marge_mm', sym: 'mv', nom: 'Os minimal entre une broche et une vis', def: 1.5, min: 0.5, max: 5, pas: 0.5, unite: 'mm', groupe: 'Vis de la plaque (option)', plan: true, inst: 'margeVis' },
  { cle: 'plaque_epaisseur_mm', sym: 'ep', nom: 'Zone de la plaque : épaisseur réservée au-dessus de l\'os', def: 4, min: 1.5, max: 8, pas: 0.5, unite: 'mm', groupe: 'Plaque (posée guide de réduction en place)', plan: true, inst: 'plaqueEpaisseur' },
];
const INSTRUMENT_DEFAUT = { ...INSTRUMENT };
// Applique (pour une planification) les dimensions choisies du guide générique qui comptent pour la planification ;
// les autres valeurs reviennent à leur défaut. Valeurs bornées comme dans etape7_guide.py.
export function appliquerInstrument(pg = {}) {
  Object.assign(INSTRUMENT, INSTRUMENT_DEFAUT);
  for (const p of PARAMS_GUIDE) {
    const x = pg ? pg[p.cle] : undefined;
    if (p.inst && Number.isFinite(x)) INSTRUMENT[p.inst] = clamp(x, p.min, p.max);
  }
  RAYON_MANCHON = (INSTRUMENT.broche + INSTRUMENT.jeuBroche) / 2 + INSTRUMENT.paroi;
  DEMI_TOUR = (INSTRUMENT.lame + INSTRUMENT.jeuFente) / 2 + INSTRUMENT.paroi;
}

// Valeurs publiées (affichées pour comparaison ; la méthode utilise les valeurs de l'os sain du modèle,
// qui joue le rôle du membre controlatéral sain). sd : écart-type.
export const LITTERATURE = {
  tibia: {
    mMPTA: { m: 93.3, sd: 1.8, src: 'Dismukes et al. 2007, radiographie' },
    mMDTA: { m: 96.0, sd: 2.7, src: 'Dismukes et al. 2007, radiographie' },
    valgusTib: { m: 11.8, sd: 3.1, src: 'Newman & Voss 2017, CT, Staffordshire bull terrier (cité par IMAIOS)' },
    mCaPTA: { m: 63.6, sd: 3.9, src: 'Dismukes et al. 2008, radiographie sagittale' },
    mCrDTA: { m: 81.6, sd: 3.2, src: 'Dismukes et al. 2008, radiographie sagittale' },
  },
  femur: {
    aLPFA: { m: 103, sd: 6.4, src: 'Tomlinson et al. 2007, Labrador' },
    aLDFA: { m: 97, sd: 3.2, src: 'Tomlinson et al. 2007, Labrador' },
    varusFem: { m: 9.4, sd: 2.3, src: 'IMAIOS, races moyennes à grandes, radiographie' },
    // Kara 2018 : IC 95 % de la moyenne 89,1–91,9° sur 75 fémurs (3D-CT) ; écart-type déduit : 1,43·√75/1,96 ≈ 6,3°
    aCdDFA: { m: 90.5, sd: 6.3, src: 'Kara et al. 2018, 3D-CT (« CDFA », définition non identique)' },
  },
  // radius : courbure normale (Duncan 2022) ; angles articulaires : Beagle de Kwon 2022 (la race vient de l'étape 6,
  // cora_<radius>.json, et peut se changer dans l'onglet CORA : RACES_RADIUS)
  radius: {
    procurvatum: { m: 16.79, sd: 4.13, src: 'Duncan et al. 2022, petits chiens non chondrodystrophiques (Knapp 2016 : 8 à 35°)' },
    angulation_frontale: { m: 4.75, sd: 2.46, src: 'Duncan et al. 2022 (Knapp 2016 : 0 à 8°) ; signe pris en valgus' },
    MPRA: { m: 74.82, sd: 1.87, src: 'Kwon et al. 2022, Beagle' },
    LDRA: { m: 86.98, sd: 1.58, src: 'Kwon et al. 2022, Beagle' },
    CrPRA: { m: 84.39, sd: 4.30, src: 'Kwon et al. 2022, Beagle' },
    CdDRA: { m: 75.62, sd: 3.87, src: 'Kwon et al. 2022, Beagle' },
  },
  // humérus : axe mécanique (centre de la tête -> centre du condyle)
  humerus: {
    mMPHA: { m: 83.74, sd: 3.95, src: 'étude au scanner du Shih-Tzu (J. Vet. Clin.) ; pas de valeur de grande race retenue' },
    mLDHA: { m: 86.92, sd: 1.24, src: 'Wood et al. 2014, grandes races (d\'après le résumé)' },
    mCaPHA: { m: 43.28, sd: 5.44, src: 'Wood et al. 2014, grandes races (d\'après le résumé)' },
    mCrDHA: { m: 71.86, sd: 3.97, src: 'Wood et al. 2014 (Smith et al. 2017 : 72,9 ± 7,8)' },
  },
};
// Angles articulaires normaux du radius par race (Kwon et al. 2022, radiographies de chiens sains) : [moyenne, écart-type],
// mêmes valeurs que etape6_reperes.NORMALES_RADIUS. Leur ligne proximale de face va du bord latéral de la tête radiale au
// processus coronoïde médial de l'ulna (ici : d'un bord à l'autre de la tête radiale) : définitions voisines.
export const RACES_RADIUS = {
  'Welsh Corgi': { CrPRA: [77.62, 5.09], CdDRA: [59.90, 4.44], MPRA: [70.53, 5.19], LDRA: [77.63, 4.12] },
  'Teckel': { CrPRA: [75.69, 4.56], CdDRA: [64.79, 4.43], MPRA: [70.96, 4.49], LDRA: [76.69, 5.37] },
  'Pékinois': { CrPRA: [86.52, 4.13], CdDRA: [66.53, 3.59], MPRA: [61.97, 5.30], LDRA: [82.95, 3.59] },
  'Bichon maltais': { CrPRA: [86.12, 4.65], CdDRA: [77.59, 4.72], MPRA: [73.51, 4.83], LDRA: [87.24, 5.81] },
  'Caniche': { CrPRA: [88.13, 3.91], CdDRA: [71.11, 3.80], MPRA: [77.91, 3.44], LDRA: [89.60, 2.03] },
  'Beagle': { CrPRA: [84.39, 4.30], CdDRA: [75.62, 3.87], MPRA: [74.82, 1.87], LDRA: [86.98, 1.58] },
};
export const CLES = {
  tibia: { F: ['mMPTA', 'mMDTA', 'valgusTib'], S: ['mCaPTA', 'mCrDTA'] },
  femur: { F: ['aLPFA', 'aLDFA', 'varusFem'], S: ['aCdDFA'] },
  radius: { F: ['MPRA', 'LDRA', 'angulation_frontale'], S: ['CrPRA', 'CdDRA', 'procurvatum'] },
  humerus: { F: ['mMPHA', 'mLDHA'], S: ['mCaPHA', 'mCrDHA'] },
};

// ------------------------------------------------------- modèle osseux (accès) --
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
  // patte avant (os fictif) : repères de l'ulna avec ceux du radius, puis noms des équivalents tibiaux
  if (bone === 'radius' && meta.landmarks.ulna) for (const [k, v] of Object.entries(meta.landmarks.ulna)) L[k] = [...v];
  const alias = bone === 'radius' ? ALIAS_RADIUS : bone === 'humerus' ? ALIAS_HUMERUS : null;
  if (alias) for (const [a, k] of Object.entries(alias)) if (L[k] && !L[a]) L[a] = [...L[k]];
  // fémur : milieu des points caudaux des condyles (extrémité caudale de la JOL sagittale distale)
  if (bone === 'femur') L.caud_mid = V.mid(L.cond_med_caud, L.cond_lat_caud);
  return L;
}
export const BONE_MESHES = { femur: ['femur'], tibia: ['tibia', 'fibula'], radius: ['radius', 'ulna'], humerus: ['humerus'] };
// maillages réellement présents (un os segmenté peut ne pas avoir de fibula)
export const meshesOf = (model, bone) => BONE_MESHES[bone].filter((n) => model.bones[n]);

// ------------------------------------------- os segmenté (CT) -> même forme que le modèle --
// json : cora_<os>.json écrit par etape6_reperes.py (repère X latéral, Y proximal, Z caudal ; membre gauche mis en
// miroir) ; maillages : { tibia|femur|fibula: { pos: Float32Array, idx: Uint32Array } } dans ce même repère.
// Le résultat a la forme du modèle synthétique (meta + bones) : toute la planification fonctionne telle quelle.
// Radius : repères de etape6_reperes.py, recopiés sous le nom de leur équivalent tibial (même rôle dans la méthode).
export const ALIAS_RADIUS = {
  eminence: 'rad_prox_center', distal_center: 'rad_dist_center',               // centres articulaires (axe mécanique)
  plat_med: 'rad_head_med', plat_lat: 'rad_head_lat', plat_cran: 'rad_head_cran', plat_caud: 'rad_head_caud',   // tête radiale
  groove_med: 'rad_dist_med', groove_lat: 'rad_dist_lat', dist_cran: 'rad_dist_cran', dist_caud: 'rad_dist_caud', // surface carpienne
  mall_med: 'rad_styloid', mall_lat: 'uln_styloid',                             // processus styloïdes (comme les malléoles)
  caud_med: 'rad_prox_ml_med', caud_lat: 'rad_prox_ml_lat',                     // axe transverse proximal (torsion)
  ant_med: 'rad_dist_ml_med', ant_lat: 'rad_dist_ml_lat',                       // axe transverse distal (torsion)
  tib_shaft_prox: 'rad_shaft_25', tib_shaft_dist: 'rad_shaft_75',
};
// Humérus : repères hum_* (os fictif, generate_bones.py), sous le nom de leur équivalent tibial
export const ALIAS_HUMERUS = {
  eminence: 'hum_head_center', distal_center: 'hum_dist_center',                // centre de la tête, centre du condyle
  plat_med: 'hum_head_med', plat_lat: 'hum_head_lat', plat_cran: 'hum_head_cran', plat_caud: 'hum_head_caud',
  groove_med: 'hum_dist_med', groove_lat: 'hum_dist_lat', dist_cran: 'hum_dist_cran', dist_caud: 'hum_dist_caud',
  mall_med: 'hum_epi_med', mall_lat: 'hum_epi_lat',                             // épicondyles (axe transverse distal)
  caud_med: 'hum_prox_ml_med', caud_lat: 'hum_prox_ml_lat',                     // tubercules mineur -> majeur
  ant_med: 'hum_cond_med', ant_lat: 'hum_cond_lat',                             // axe du condyle
  tib_shaft_prox: 'hum_shaft_25', tib_shaft_dist: 'hum_shaft_75',
};
// Repères sans lesquels un radius ne se planifie pas (repères propres du coude et du carpe, axes de la diaphyse) :
// un cora_radius_*.json plus ancien que ces repères doit être refait par l'étape 6.
export const REPERES_RADIUS = ['rad_prox_center', 'rad_dist_center', 'rad_head_med', 'rad_head_lat', 'rad_head_cran', 'rad_head_caud',
  'rad_dist_med', 'rad_dist_lat', 'rad_dist_cran', 'rad_dist_caud', 'rad_prox_ml_med', 'rad_prox_ml_lat', 'rad_dist_ml_med',
  'rad_dist_ml_lat', 'rad_shaft_20', 'rad_shaft_25', 'rad_shaft_40', 'rad_shaft_60', 'rad_shaft_75', 'rad_shaft_80'];
export function modeleReel(json, maillages) {
  const bone = json.os;
  if (bone === 'radius') {
    const manquants = REPERES_RADIUS.filter((k) => !json.reperes[k]);
    if (manquants.length) throw new Error(`repères du radius manquants (${manquants.join(', ')}) : fichier d'une ancienne version, relancer le calcul des repères (programme, étape 6) sur cette série`);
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

// ------------------------------------------------ déformité synthétique (3D) --
// Le segment distal tourne de θ autour de l'axe n (⊥ à l'os) passant par l'apex A.
// Direction distale imposée : v = norm(−sF·tan F, −1, sS·tan S), avec sF = +1 en varus (distal vers médial,
// −X) et sS = +1 en procurvatum (distal vers caudal, +Z). Ainsi les angles PROJETÉS sur les vues frontale et
// sagittale valent exactement F et S, et l'angle vrai vérifie tan²θ = tan²F + tan²S.
// Dans la zone de transition (largeur w), l'angle passe progressivement de 0 à θ.
// torsion (°, facultatif) : rotation du segment distal autour de l'axe long au même apex ; + = externe (sa face crâniale
// tourne vers latéral), c'est-à-dire une rotation négative autour de +Y pour un membre droit.
// axeTorsion (facultatif) : axe { p, d } du segment sain (d vers distal) autour duquel tourne la torsion ; par défaut la
// verticale passant par l'apex. Tourner autour de l'axe du segment n'ajoute pas de translation à la déformité.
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
  // torsion d'abord (autour de l'axe long), puis angulation (autour de n) : le segment distal garde sa direction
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

// -------------------------------------------------------- sections de maillage --
// Points d'intersection du maillage avec le plan (p0, n)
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
// Milieux de la diaphyse du radius CORRIGÉ (mêmes niveaux que l'étape 6 : 20, 25, 40, 50, 60, 75 et 80 % de la
// longueur depuis proximal, sections horizontales y = cte) : section du fragment proximal (avant le 1er trait) et du
// fragment distal déplacé par T (après le dernier trait), le coin retiré n'en fait pas partie.
export function diaphyseCorrigee(main, plans, T, ax) {
  const { pos, idx } = main, p1 = plans[0], pl = plans[plans.length - 1];
  const n1 = V.norm(p1.n), nl = V.norm(pl.n), Ti = RT.inv(T), Rt = M3.T(T.R);
  let yb = Infinity;                                        // nouvelle extrémité distale (fragment distal déplacé)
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
// Milieu de la section de l'os par le plan (p0, n), à moins de `rayon` mm de p0 : milieu des bords le long de deux
// directions du plan (dir projetée dans le plan, et sa perpendiculaire). null si le plan ne coupe pas l'os à cet endroit.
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
// Milieu de la diaphyse à la hauteur y, comme sur les radiographies : bords médial / latéral de la
// silhouette crânio-caudale (x min / x max) et bords crânial / caudal de la silhouette de profil (z min / z max).
export function diaphysisMidpoint(pos, idx, y) {
  const pts = sectionPoints(pos, idx, [0, y, 0], [0, 1, 0]);
  let xmin = Infinity, xmax = -Infinity, zmin = Infinity, zmax = -Infinity;
  for (const p of pts) { xmin = Math.min(xmin, p[0]); xmax = Math.max(xmax, p[0]); zmin = Math.min(zmin, p[2]); zmax = Math.max(zmax, p[2]); }
  const xm = (xmin + xmax) / 2, zm = (zmin + zmax) / 2;
  return { y, xmin, xmax, zmin, zmax, mid3: [xm, y, zm], F: { a: [xmin, y], b: [xmax, y], mid: [xm, y] }, S: { a: [zmin, y], b: [zmax, y], mid: [zm, y] } };
}

// ------------------------------------------------------- repères articulaires --
// Repère orthonormé lié à une articulation, construit avec ses deux JOL : la JOL frontale donne e1
// (médial -> latéral), la JOL sagittale orthogonalisée donne e3 (crânial -> caudal), e2 = e3 × e1 (≈ proximal).
export function cadre(jf, js, origine) {
  const e1 = V.norm(V.sub(jf[1], jf[0]));
  const e3 = V.norm(V.perp(V.sub(js[1], js[0]), e1));
  return { o: origine, e1, e2: V.cross(e3, e1), e3 };
}
const versLocalDir = (F, d) => [V.dot(d, F.e1), V.dot(d, F.e2), V.dot(d, F.e3)];
const versLocal = (F, p) => versLocalDir(F, V.sub(p, F.o));
const depuisLocalDir = (F, l) => V.add(V.add(V.mul(F.e1, l[0]), V.mul(F.e2, l[1])), V.mul(F.e3, l[2]));
const depuisLocal = (F, l) => V.add(F.o, depuisLocalDir(F, l));

// JOL de chaque os dans les deux plans (paires de repères anatomiques, de médial à latéral et de crânial à caudal)
export const JOL = {
  tibia: { F: { prox: ['plat_med', 'plat_lat'], dist: ['groove_med', 'groove_lat'] }, S: { prox: ['plat_cran', 'plat_caud'], dist: ['dist_cran', 'dist_caud'] } },
  femur: { F: { prox: ['head_center', 'gt_tip'], dist: ['cond_med_dist', 'cond_lat_dist'] }, S: { prox: null, dist: ['troch_dist', 'caud_mid'] } },
};
JOL.radius = JOL.tibia;                    // mêmes noms (alias) : bords de la tête radiale et de la surface carpienne
JOL.humerus = JOL.tibia;                   // mêmes noms (alias) : tête humérale et condyle
const paire = (L, k) => (k ? [L[k[0]], L[k[1]]] : null);
function cadresArticulaires(bone, L) {
  const J = JOL[bone];
  if (commeTibia(bone)) return { prox: cadre(paire(L, J.F.prox), paire(L, J.S.prox), L.eminence), dist: cadre(paire(L, J.F.dist), paire(L, J.S.dist), L.distal_center) };
  return { dist: cadre(paire(L, J.F.dist), paire(L, J.S.dist), V.mid(L.cond_med_dist, L.cond_lat_dist)) };
}

// --------------------------------------------------------------- mesures ------
// Angles articulaires mesurés en PROJECTION dans chaque vue, comme sur une radiographie.
// axe : axe anatomique du fémur { p, d } (3D, d vers distal) ; ignoré pour le tibia (axe mécanique).
function mesurer(bone, L, axe) {
  const F = (k) => VUE.F.to2(L[k]), S = (k) => VUE.S.to2(L[k]);
  if (bone === 'radius') return mesurerRadius(L);
  if (bone === 'humerus') {
    // humérus (Wood et al. 2014) : angles articulaires par rapport à l'axe mécanique ; la ligne distale de face se lit
    // du côté LATÉRAL (mLDHA), les autres comme au tibia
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

// Radius (Kwon et al. 2022, d'après Fox et al. 2006) : de face, un seul axe anatomique (milieux de la diaphyse à 25 et
// 75 %) ; de profil, deux axes, car le radius normal est arqué vers l'avant : proximal (20 et 40 %) et distal (60 et
// 80 %). MPRA, LDRA (de face), CrPRA, CdDRA (de profil) ; procurvatum = angle entre les axes proximal et distal de profil
// (+ = sommet vers crânial) ; angulation_frontale = angle entre les MÊMES axes de face (+ = valgus) : ce sont les axes
// de la planification (axesRadius), si bien que l'excès mesuré est exactement ce que la correction retire.
// Chaque articulation se lit dans son repère PROPRE, recalculé depuis les repères comme vues_radius() d'etape6_reperes.py :
// Y = axe mécanique (vers proximal) ; X = grand axe de la surface carpienne (repère distal : LDRA, CdDRA, procurvatum,
// angulation frontale) ou axe médio-latéral de la tête radiale (repère proximal : MPRA, CrPRA) ; Z = X × Y. C'est une
// radiographie centrée sur chaque articulation : la torsion de l'avant-bras (30 à 50° chez le chien A) ne fausse pas
// les angles. Après correction, le repère distal suit le fragment distal (dérotation comprise), comme un nouveau
// scanner de l'os corrigé : sans cela, la dérotation mélangerait les vues de face et de profil.
function vuesRadius(L) {
  if (!L.ant_med || !L.ant_lat || !L.eminence || !L.distal_center) return { dist: { ...VUE, e: [[1, 0, 0], [0, 1, 0], [0, 0, 1]] }, prox: VUE };
  const e2 = V.norm(V.sub(L.eminence, L.distal_center));
  const mld = V.sub(L.ant_lat, L.ant_med);
  const s = mld[0] >= 0 ? 1 : -1;                                       // même sens que l'axe X de l'os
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

// Axe anatomique du fémur (Tomlinson 2007) : milieux de la diaphyse à 1/3 et 1/2 de la longueur, dans les
// deux vues (on obtient ainsi une droite 3D).
function axeAnatomique(pos, idx, ax) {
  const Lg = ax.y_top - ax.y_bot;
  const m1 = diaphysisMidpoint(pos, idx, ax.y_top - Lg / 3), m2 = diaphysisMidpoint(pos, idx, ax.y_top - Lg / 2);
  return { milieux: [m1, m2], p: m1.mid3, d: V.norm(V.sub(m2.mid3, m1.mid3)) };
}

// ------------------------------------------- référence : l'os sain du modèle --
// On mesure sur l'os sain les angles qui serviront de « valeurs normales », et on mémorise l'axe de chaque
// segment dans le repère de ses articulations : c'est l'équivalent 3D de « JOL + angle articulaire normal ».
export function reference(model, bone) {
  model._ref = model._ref || {};
  if (model._ref[bone]) return model._ref[bone];
  const { meta } = model;
  const L0 = landmarks(meta, bone);
  const ax = axisInfo(meta, bone);
  const ref = { L0, ax };
  // radius fictif : milieux de la diaphyse mesurés sur le maillage sain, exactement comme sur l'os corrigé
  // (diaphyseCorrigee) : un même os donne les mêmes angles avant et après une correction qui le rend sain
  if (bone === 'radius' && !model.reel && model.bones.radius) {
    Object.assign(L0, diaphyseCorrigee(model.bones.radius, [{ p: [0, 1e6, 0], n: [0, 1, 0] }], RT.I(), ax));
    L0.tib_shaft_prox = [...L0.rad_shaft_25]; L0.tib_shaft_dist = [...L0.rad_shaft_75];
  }
  const C = cadresArticulaires(bone, L0);
  if (commeTibia(bone)) {
    const d0 = V.norm(V.sub(L0.distal_center, L0.eminence));      // axe mécanique sain (vers distal)
    ref.axeSain = { p: L0.eminence, d: d0 };
    ref.prox = { pt: versLocal(C.prox, L0.eminence), dir: versLocalDir(C.prox, d0) };
    ref.dist = { pt: versLocal(C.dist, L0.distal_center), dir: versLocalDir(C.dist, d0) };
    ref.normal = mesurer(bone, L0);
  } else {
    const b = model.bones.femur;
    const a = axeAnatomique(b.pos, b.idx, ax);
    ref.axeSain = { p: a.p, d: a.d };
    // point de l'axe sain le plus proche de l'origine du repère distal (milieu des condyles)
    const pt = V.add(a.p, V.mul(a.d, V.dot(V.sub(C.dist.o, a.p), a.d)));
    ref.dist = { pt: versLocal(C.dist, pt), dir: versLocalDir(C.dist, a.d) };
    ref.normal = mesurer(bone, L0, a);
  }
  return ref;
}

// ------------------------------------- référence « valeurs normales » (méthode de Paley) --
// Sans os sain de référence (membre controlatéral), l'axe d'un segment se construit depuis ses JOL et les angles
// articulaires NORMAUX, dans chaque vue : direction 2D qui fait l'angle normal avec la JOL et qui pointe vers distal
// (sens = +1) ou vers proximal (sens = −1) ; les deux directions 2D (face, profil) donnent la direction 3D.
// ref (facultatif, 2D, vers distal) : direction mesurée de l'os dans cette vue ; parmi les deux directions qui font l'angle
// normal avec la JOL (symétriques par rapport à sa perpendiculaire), on prend la plus proche de ref. Sans ref : la plus
// verticale ; ce choix est ambigu quand l'angle normal est proche de 90° (LDRA 87° du radius) : il basculait d'une
// solution à l'autre au moindre changement.
function dir2DNormale(jol, angle, sens, ref = null) {
  const a = P2.norm(jol);
  const c1 = P2.rot(a, angle * RAD), c2 = P2.rot(a, -angle * RAD);
  const ok = (c) => (sens > 0 ? c[1] < 0 : c[1] > 0);
  const versDistal = (c) => (sens > 0 ? c : P2.neg(c));
  let c;
  if (ref && ok(c1) && ok(c2)) c = P2.dot(versDistal(c1), ref) >= P2.dot(versDistal(c2), ref) ? c1 : c2;
  else c = ok(c1) && ok(c2) ? (Math.abs(c1[0]) < Math.abs(c2[0]) ? c1 : c2) : ok(c1) ? c1 : c2;
  return versDistal(c);                                    // toujours vers distal
}
// direction 3D (vers distal) dont les projections de face (x, y) et de profil (z, y) sont dF et dS
const dir3D = (dF, dS) => V.norm([dF[0] / Math.abs(dF[1]), -1, dS[0] / Math.abs(dS[1])]);
// Définitions identiques à mesurer() : JOL et sens de l'axe pour chaque angle.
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
// Gabarit du fémur (os sain du modèle synthétique) : où l'axe anatomique sain coupe la JOL distale, en fraction de
// la JOL depuis son premier repère, de face (fF) et de profil (fS). Sert à placer l'axe distal du fémur.
export function gabaritFemur(model) {
  const ref = reference(model, 'femur'), L = ref.L0, a = ref.axeSain;
  const frac = (k, A, B) => {
    const to2 = VUE[k].to2, p = to2(a.p), d = P2.norm(to2(a.d)), q = to2(L[A]), e = P2.sub(to2(L[B]), q);
    const X = P2.intersect(p, d, q, e);
    return X ? P2.dot(P2.sub(X, q), e) / P2.dot(e, e) : 0.5;
  };
  return { fF: frac('F', 'cond_med_dist', 'cond_lat_dist'), fS: frac('S', 'troch_dist', 'caud_mid') };
}
// Axes des segments depuis les valeurs normales.
//   tibia : axes mécaniques, par l'éminence (proximal) et par le centre distal (distal) ;
//   fémur : axe proximal = axe anatomique mesuré ; axe distal : direction depuis les JOL distales ; position : de face,
//   il coupe la JOL distale comme l'axe sain du gabarit ; de profil, il croise l'axe proximal au niveau du CORA de face
//   (une seule angulation : mêmes niveaux de CORA dans les deux vues, Paley). Le fémur du chien est arqué vers crânial :
//   un gabarit de profil serait faux d'un os à l'autre (lévrier : 33 mm), d'où cette règle.
// Radius : axes ANATOMIQUES mesurés (milieux de la diaphyse en 3D : 20 → 40 % pour le segment proximal, 60 → 80 % pour
// le distal ; ce sont les axes de Kwon et Fox, qui passent par la courbure). Le radius normal est arqué vers l'avant
// (procurvatum ≈ 17°) et un peu en valgus (≈ 5°) : on retire cette courbure NORMALE de l'axe distal (rotation inverse,
// autour de son milieu), si bien qu'un radius normal donne des axes parallèles (pas de correction) et qu'un radius
// déformé n'est corrigé que de son EXCÈS de courbure. normales.procurvatum, normales.angulation_frontale (°).
function axesRadius(L, normales) {
  const mil = (a, b) => V.mid(L[a], L[b]);
  const virg = (x) => x.toFixed(1).replace('.', ',');
  const dProx = V.norm(V.sub(L.rad_shaft_40, L.rad_shaft_20));
  const P0 = Number.isFinite(normales.procurvatum) ? normales.procurvatum : LITTERATURE.radius.procurvatum.m;
  const F0 = Number.isFinite(normales.angulation_frontale) ? normales.angulation_frontale : LITTERATURE.radius.angulation_frontale.m;
  const Wd = vuesRadius(L).dist, [ex, , ez] = Wd.e;
  // rotation autour de X d'un angle +P : la vue de profil (z, y) tourne de −P ; autour de Z d'un angle −F : la vue de
  // face (x, y) tourne de −F (voir mesurerRadius pour les signes). X et Z : repère propre distal (celui des mesures),
  // attaché au fragment distal : la courbure normale y reste après la dérotation.
  const sansCourbure = (d, P, F) => V.norm(M3.mv(M3.axisAngle(ez, -F * RAD), M3.mv(M3.axisAngle(ex, P * RAD), d)));
  const prox = { p: mil('rad_shaft_20', 'rad_shaft_40'), d: dProx, depuis: 'axe anatomique proximal (milieux de la diaphyse à 20 et 40 %)' };
  const articulaire = Number.isFinite(normales.LDRA) && Number.isFinite(normales.CdDRA) && ['groove_med', 'groove_lat', 'dist_cran', 'dist_caud'].every((k) => L[k]);
  if (articulaire) {
    // Méthode du CORA (Paley ; Fox et al. 2006 pour le radius) : l'axe du segment distal, court et déformé, se construit
    // depuis sa ligne articulaire et les angles NORMAUX : LDRA de face, CdDRA de profil, dans le repère propre distal.
    // L'axe passe par le centre de la surface carpienne. CdDRA se rapporte à l'axe distal (60 → 80 %) : on retire le
    // procurvatum normal (l'axe proximal est l'axe 20 → 40 %) ; LDRA se rapporte à l'axe unique 25 → 75 %, à mi-chemin des
    // deux : on retire la moitié de l'angulation frontale normale. Un radius normal donne alors des axes parallèles.
    // choix entre les deux solutions : la plus proche de l'axe anatomique distal mesuré (60 → 80 %), vers distal
    const dMes = L.rad_shaft_60 && L.rad_shaft_80 ? V.sub(L.rad_shaft_80, L.rad_shaft_60) : V.sub(L.distal_center, L.eminence);
    const dF = dir2DNormale(Wd.F.to2(V.sub(L.groove_lat, L.groove_med)), normales.LDRA, -1, P2.norm(Wd.F.to2(dMes)));
    const dS = dir2DNormale(Wd.S.to2(V.sub(L.dist_caud, L.dist_cran)), normales.CdDRA, -1, P2.norm(Wd.S.to2(dMes)));
    const loc = dir3D(dF, dS), [, ey] = Wd.e;
    const dDist = sansCourbure(V.norm(V.add(V.add(V.mul(ex, loc[0]), V.mul(ey, loc[1])), V.mul(ez, loc[2]))), P0, F0 / 2);
    // position (comme le fémur) : de face, l'axe passe par le centre de la surface carpienne ; de profil, il croise
    // l'axe proximal au niveau du CORA de face (une seule angulation, mêmes niveaux dans les deux vues : Paley). Les deux
    // axes se coupent alors en 3D : la correction angulaire les réaligne sans translation résiduelle.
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
      dist: { p: pDist, d: dDist, depuis: `ligne articulaire distale + angles normaux (LDRA ${virg(normales.LDRA)}°, CdDRA ${virg(normales.CdDRA)}°), courbure normale retirée (procurvatum ${virg(P0)}°, moitié du valgus ${virg(F0 / 2)}°) ; niveau : CORA de face` },
    };
  }
  // sans normes articulaires : axe anatomique distal mesuré, moins la courbure normale (corrige l'excès de courbure)
  const dDist = sansCourbure(V.norm(V.sub(L.rad_shaft_80, L.rad_shaft_60)), P0, F0);
  return {
    prox, methode: 'anatomique',
    dist: { p: mil('rad_shaft_60', 'rad_shaft_80'), d: dDist, depuis: `axe anatomique distal (milieux à 60 et 80 %), courbure normale retirée (procurvatum ${virg(P0)}°, valgus ${virg(F0)}°)` },
  };
}
function axesNormales(bone, L, axeProxFemur, normales, gabarit) {
  if (bone === 'radius') return axesRadius(L, normales);
  if (bone === 'tibia' || bone === 'humerus') {
    const sp = SPEC_NORMALES[bone];
    return {
      prox: { p: L.eminence, d: dirNormale(bone, 'prox', L, normales), depuis: `JOL proximales + angles normaux (${sp.prox.F[0]}, ${sp.prox.S[0]})` },
      dist: { p: L.distal_center, d: dirNormale(bone, 'dist', L, normales), depuis: `JOL distales + angles normaux (${sp.dist.F[0]}, ${sp.dist.S[0]})` },
    };
  }
  const d = dirNormale('femur', 'dist', L, normales);
  const ap = axeProxFemur;
  const g = gabarit || { fF: 0.5, fS: 0.5 };
  // point de face : sur la JOL distale de face, à la fraction fF
  const qF = P2.add(VUE.F.to2(L.cond_med_dist), P2.mul(P2.sub(VUE.F.to2(L.cond_lat_dist), VUE.F.to2(L.cond_med_dist)), g.fF));
  const dF = P2.norm(VUE.F.to2(d)), pF = VUE.F.to2(ap.p), uF = P2.norm(VUE.F.to2(ap.d));
  const croise = Math.abs(P2.ang(uF, dF)) * DEG >= 1 ? P2.intersect(pF, uF, qF, dF) : null;
  let z0, y0;
  if (croise) {                                          // niveau du CORA de face -> même niveau de profil
    y0 = croise[1];
    z0 = ap.p[2] + ap.d[2] * (y0 - ap.p[1]) / ap.d[1];
  } else {                                               // pas de composante frontale : gabarit de profil
    const qS = P2.add(VUE.S.to2(L.troch_dist), P2.mul(P2.sub(VUE.S.to2(L.caud_mid), VUE.S.to2(L.troch_dist)), g.fS));
    y0 = qF[1]; z0 = qS[0] + (d[2] / d[1]) * (y0 - qS[1]);
  }
  const x0 = qF[0] + (dF[0] / dF[1]) * (y0 - qF[1]);
  return {
    prox: { ...ap },
    dist: { p: [x0, y0, z0], d, depuis: 'JOL distales + angles normaux (aLDFA, aCdDFA) ; niveau : CORA de face' },
  };
}

// CORA 3D (Best_Position, éq. 4–5) : perpendiculaire commune aux droites (p, u) et (q, v)
export function coraPerpCommune(p, u, q, v) {
  const w0 = V.sub(p, q);
  const a = V.dot(u, u), b = V.dot(u, v), c = V.dot(v, v), d = V.dot(u, w0), e = V.dot(v, w0);
  const den = a * c - b * b;
  if (Math.abs(den) < 1e-12) return null;
  const s = (b * e - c * d) / den, t = (a * e - b * d) / den;
  const Pp = V.add(p, V.mul(u, s)), Pd = V.add(q, V.mul(v, t));
  return { C: V.mid(Pp, Pd), Pp, Pd, delta: V.dist(Pp, Pd) };
}

// Angle signé projeté de la direction a vers b dans une vue ('F' ou 'S'), en degrés.
// Frontal : < 0 = varus (distal vers médial). Sagittal : > 0 = procurvatum (distal vers caudal).
export function angleProjete(vue, a, b) { return P2.ang(VUE[vue].to2(a), VUE[vue].to2(b)) * DEG; }

// ------------------------------------------------------------- planification --
// cas : élément de CAS (ou casDe(id)) ; opts : { thetaF, thetaS, niveau } (facultatif) et, pour un os segmenté :
//   sansDeformite : true -> l'os est analysé tel quel (pas de déformité imposée, pas de vérité terrain) ;
//   reference : 'sain' (défaut : os sain du modèle = membre controlatéral idéal) ou
//               { type: 'normales', valeurs: { mMPTA: …, … }, sd: { … }, gabarit } (méthode de Paley, valeurs normales).
// Retourne tout ce qu'il faut pour afficher la planification étape par étape.
export const THETA_MIN = 0.5;                      // en dessous : axes considérés parallèles (pas de CORA)
// en dessous : pas de dérotation. Une angulation pure fait varier de quelques dixièmes de degré la torsion mesurée
// avec l'axe mécanique (la fermeture raccourcit l'os de 2 mm et incline cet axe) : ce n'est pas une torsion.
export const DEROTATION_MIN = 1.0;

// --------------------------------------------- articulations, os voisins, broches --
// Zones articulaires (cartilage) : carte du cartilage du modèle fictif si elle existe ; sinon (os segmenté sur CT)
// approximation géométrique calibrée sur ce modèle, en fraction de la longueur : fémur, trochlée jusqu'à 22,9 % du bout
// distal côté crânial, condyles 14,1 % côté caudal, tête 10,4 % du bout proximal côté médial ; tibia, plateau 6,1 %,
// cochlée 5,8 %.
export const ZONE_ARTICULAIRE = { femur: { distCran: 0.229, distCaud: 0.141, prox: 0.104 }, tibia: { prox: 0.061, dist: 0.058 },
  radius: { prox: 0.06, dist: 0.07 },       // radius : approximation (tête radiale, surface carpienne), à affiner
  humerus: { prox: 0.10, dist: 0.12 } };    // humérus : approximation (tête, condyle) pour un os segmenté sans carte
export const MARGE_COUPE_CARTILAGE = 5;     // mm entre un trait de coupe et le cartilage (sinon : règle 2)
export const MARGE_BROCHE_CARTILAGE = 3;    // mm entre l'axe d'une broche et le cartilage
export const MARGE_BROCHE_VOISIN = 2.0;     // mm entre l'axe d'une broche et les sommets d'un os voisin (rayon 0,8 +
                                            // 0,7 de jeu + 0,5 : la surface peut passer plus près que ses sommets)
export const RETRAIT_DERIVE_MAX = 0.03;    // dérive (sinus) tolérée vers l'autre moitié quand une moitié du guide sort
export const ANGLE_ENTREE_MAX = 50;         // ° entre une broche et la normale à la corticale d'entrée (au-delà, la
                                            // mèche glisse sur l'os et la broche tient mal)
export const VOISINS = { femur: ['patella', 'fabellae'], tibia: [], radius: [], humerus: [] };   // (l'ulna est un maillage du radius)
// Abords chirurgicaux usuels (repère de l'os : X latéral, Y proximal, Z caudal ; membre gauche mis en miroir) et
// demi-ouverture du secteur où le guide peut être posé. Fémur : abord latéral (diaphyse et fémur distal), abord médial
// pour l'ostéotomie distale ; le crânial (quadriceps, rotule, trochlée) et le caudal (nerf sciatique, vaisseaux) sont
// exclus. Tibia : face médiale sous-cutanée ; abord latéral plus étroit (muscles crâniaux, fibula).
export const ABORDS = {
  femur: [{ nom: 'latéral', dir: [1, 0, 0], demi: 60 }, { nom: 'médial', dir: [-1, 0, 0], demi: 45 }],
  tibia: [{ nom: 'médial', dir: [-1, 0, 0], demi: 60 }, { nom: 'latéral', dir: [1, 0, 0], demi: 30 }],
  // radius : abord médial (face médiale presque sous-cutanée) et abord crânial (entre les tendons extenseurs) ; le côté
  // caudo-latéral est occupé par l'ulna
  radius: [{ nom: 'médial', dir: [-1, 0, 0], demi: 50 }, { nom: 'crânial', dir: [0, 0, -1], demi: 40 }],
  // humérus : abord latéral (diaphyse et humérus distal ; nerf radial au tiers distal) et abord médial (plaque médiale)
  humerus: [{ nom: 'latéral', dir: [1, 0, 0], demi: 55 }, { nom: 'médial', dir: [-1, 0, 0], demi: 45 }],
};
// nom d'une direction transverse (repère de l'os)
export function nomDirection(f) {
  const a = Math.atan2(f[2], f[0]) * DEG;                 // 0 latéral, 90 caudal, ±180 médial, −90 crânial
  const noms = ['latérale', 'caudo-latérale', 'caudale', 'caudo-médiale', 'médiale', 'crânio-médiale', 'crâniale', 'crânio-latérale'];
  return noms[((Math.round(a / 45) % 8) + 8) % 8];
}
// La lame entre toujours du côté OPPOSÉ à la charnière : par la face du coin (corticale convexe pour un coin de
// fermeture, concave pour un coin d'ouverture). Le guide de coupe se pose sur cette face d'entrée. Si elle n'est pas
// dans un abord usuel (ou si un os voisin est sur le trajet de la lame), le guide se pose sur la face accessible la plus
// proche, à condition qu'elle reste à moins de ANGLE_ENTREE_COIN_MAX de la face du coin : au-delà, la lame entrerait
// du côté de la charnière (les deux traits d'un coin de fermeture se croiseraient sous le guide, le coin ne pourrait pas
// sortir). Ce type de coin n'est alors pas réalisable par un abord usuel : on le signale et on recommande l'autre.
export const ANGLE_ENTREE_COIN_MAX = 60;   // ° entre la face d'entrée de la lame et la face du coin (choix du projet)
export const PONT_MAX = 3;                 // mm : charnière corticale au-delà de laquelle le pont d'os ne plie plus
export const CHARNIERE_OUVERTURE_MAX = 3;  // mm : coin d'ouverture, au-delà le côté convexe devrait se chevaucher
// Face du guide pour un coin dont la face d'entrée idéale est `faceCoin` (transverse) ; `libre(d)` : aucun os voisin
// dans les tours de fente posées sur la face d (trajet de la lame). Recherche, dans chaque secteur d'abord, de la
// direction libre la plus proche de la face du coin (pas de 5°, du bord le plus proche vers l'autre bord).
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
    const s = Math.sign(V.dot(V.cross(d0, f0), axe)) || 1;     // sens de rotation autour de l'os : de d0 vers f0
    for (let t = Math.min(ang, a.demi); t >= -a.demi - 1e-9; t -= 5) {
      const d = V.norm(M3.mv(M3.axisAngle(axe, s * t * RAD), d0));
      const ecart = V.angle(d, f0);
      if (best && ecart >= best.ecart - 1e-9) break;          // déjà plus loin que la meilleure direction trouvée
      if (libre(d)) { best = { face: ecart < 0.01 ? faceCoin : d, abord: a.nom, ecart: ecart < 0.01 ? 0 : ecart }; break; }
    }
  }
  if (best && best.ecart === 0) return { ...best, faisable: true, charniere: true, nonUsuel: false };
  if (best && best.ecart <= ANGLE_ENTREE_COIN_MAX) return { ...best, faisable: true, charniere: false, nonUsuel: false };
  // aucun abord usuel ne permet d'entrer du bon côté : le guide reste sur la face du coin (abord non usuel)
  const ok = libre(faceCoin);
  return { face: faceCoin, abord: null, ecart: 0, faisable: false, charniere: ok, nonUsuel: true, voisinSurLame: !ok, abordProche: best };
}   // os voisins (la fibula est un maillage du tibia)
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
// points (Float32Array xyz) d'un maillage retenus par un masque
function pointsMasques(pos, m) {
  let n = 0;
  for (let i = 0; i < m.length; i++) n += m[i];
  const out = new Float32Array(3 * n);
  for (let i = 0, j = 0; i < m.length; i++) if (m[i]) { out[j++] = pos[3 * i]; out[j++] = pos[3 * i + 1]; out[j++] = pos[3 * i + 2]; }
  return out;
}
// Index spatial des nuages de points. La recherche des broches (placerBroches) évalue des milliers de positions ;
// chacune parcourait tous les sommets de l'os, du cartilage et des os voisins (≈ 40 s sur un fémur segmenté). Les points
// sont rangés une fois dans une grille de cellules de CELLULE mm ; une requête n'examine que les cellules qui peuvent
// contenir un point retenu, avec la même formule point par point que le parcours complet : résultats identiques.
const CELLULE = 1.5;                         // mm
const PETIT_NUAGE = 256;                     // en dessous : parcours complet (la grille ne ferait rien gagner)
const GRILLES = new WeakMap();               // nuage (Float32Array) -> grille, construite à la première requête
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
// Cellules qui touchent l'une des boîtes de demi-côté r + h / 2 centrées sur les points a + s·d, s de s0 à s1 par pas
// ≤ h (extrémités comprises) : elles contiennent tous les points à moins de r de cette portion de droite. Appelle
// f(indice du point) pour chacun de leurs points, chaque cellule une seule fois ; f renvoie true pour arrêter.
function parcourirLeLong(g, a, d, s0, s1, r, f) {
  const { lo, h, nx, ny, nz, debut, ordre, vu } = g;
  if (++g.passage === 0xffffffff) { vu.fill(0); g.passage = 1; }
  const marque = g.passage, demi = r + h / 2 + 0.05;          // 0,05 mm : marge (direction pas tout à fait unitaire)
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
// distance entre le nuage de points (Float32Array xyz) et le segment [a, b] inférieure à seuil ?
// (même résultat que « distance minimale < seuil » calculée sur tous les points)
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
// étendue de l'os le long d'une droite (point a, direction unitaire d) : sommets à moins de r de la droite
function etendueLeLong(pos, a, d, r = 1.2) {
  let tmin = Infinity, tmax = -Infinity, iMax = -1;
  const examiner = (i) => {
    const px = pos[i] - a[0], py = pos[i + 1] - a[1], pz = pos[i + 2] - a[2];
    const t = px * d[0] + py * d[1] + pz * d[2];
    const qx = px - t * d[0], qy = py - t * d[1], qz = pz - t * d[2];
    // à t égal, le premier sommet dans l'ordre du maillage (comme le parcours complet)
    if (qx * qx + qy * qy + qz * qz < r * r) { if (t < tmin) tmin = t; if (t > tmax || (t === tmax && i < iMax)) { tmax = t; iMax = i; } }
  };
  if (pos.length / 3 <= PETIT_NUAGE) {
    for (let i = 0; i < pos.length; i += 3) examiner(i);
  } else {
    // portion de la droite dans la boîte des sommets élargie de r (méthode des tranches)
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
// normales aux sommets d'un maillage (moyenne des normales des triangles, pondérée par leur aire)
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
// Tours de fente du guide (même construction que etape7_guide.py) : pavé centré sur chaque plan de coupe, de la
// largeur de l'os (+ 1 mm + paroi de chaque côté) dans la direction de la fente, du milieu de la section jusqu'à
// jeu + coque + guidage au-dessus de l'os, côté face d'appui.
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
// distance d'un point à une tour de fente (pavé dans le repère n, hh, ll du plan)
function distTour(q, t) {
  const r = V.sub(q, t.p);
  const x = Math.max(Math.abs(V.dot(r, t.n)) - DEMI_TOUR, 0);
  const l = V.dot(r, t.ll), h = V.dot(r, t.hh);
  const y = Math.max(t.l0 - l, l - t.l1, 0), z = Math.max(t.h0 - h, h - t.h1, 0);
  return Math.hypot(x, y, z);
}
// Distance d'un point à un pavé { centre, axes (3 unitaires orthogonaux), demi (demi-dimensions) } ; 0 dedans.
function distBoite(q, b) {
  const d = V.sub(q, b.centre);
  return Math.hypot(...b.axes.map((ax, i) => Math.max(Math.abs(V.dot(d, ax)) - b.demi[i], 0)));
}
const boiteTransformee = (T, b) => ({ ...b, centre: RT.apply(T, b.centre), axes: b.axes.map((ax) => M3.mv(T.R, ax)) });
// Zone de la plaque (option, longueur > 0) : pavé posé sur la face d'appui, centré sur le trait, dans la configuration
// CORRIGÉE (fragment proximal fixe, fragment distal déplacé par T, coin retiré) : de la ligne centrale de l'os jusqu'au
// point le plus haut de l'os sous la plaque, plus l'épaisseur réservée. Les broches et les manchons du guide de réduction
// restent hors de ce pavé ; l'étape 7 fait passer la barre du guide de réduction au-dessus : la plaque se glisse de côté
// sous la barre et se visse, guide de réduction en place (comme le gabarit d'une TPLO). Axes directs (le long de l'os,
// en travers, vers l'extérieur de la face d'appui).
export function zonePlaque(pos, plans, T, c0, u, face, L = INSTRUMENT.plaqueLongueur, W = INSTRUMENT.plaqueLargeur, ep = INSTRUMENT.plaqueEpaisseur) {
  const a = V.norm(u), f = V.norm(V.perp(face, a)), w = V.cross(f, a);
  const p0 = plans[0], pN = plans[plans.length - 1], n0 = V.norm(p0.n), nN = V.norm(pN.n);
  let hMax = 0;
  for (let i = 0; i < pos.length; i += 3) {
    let p = [pos[i], pos[i + 1], pos[i + 2]];
    if (V.dot(V.sub(p, pN.p), nN) > 0) p = RT.apply(T, p);                 // fragment distal, après la correction
    else if (V.dot(V.sub(p, p0.p), n0) >= 0) continue;                       // coin retiré (fermeture)
    const q = V.sub(p, c0);
    if (Math.abs(V.dot(q, a)) <= L / 2 && Math.abs(V.dot(q, w)) <= W / 2) hMax = Math.max(hMax, V.dot(q, f));
  }
  const h = hMax + ep;
  return { centre: V.add(c0, V.mul(f, h / 2)), axes: [a, w, f], demi: [L / 2, W / 2, h / 2], longueur: L, largeur: W, epaisseur: ep, hauteurOs: hMax };
}
// Vis de la plaque du chirurgien (option, visParFragment > 0) : distances des vis au trait, le long de l'os, dans la
// configuration corrigée (la plaque se pose sur l'os corrigé, centrée sur le trait). De chaque côté : la 1re vis à la
// moitié de l'espace central, puis une vis tous les « pas ». Les vis sont perpendiculaires à la plaque, donc à l'os.
export function visPlaque() {
  const n = Math.round(INSTRUMENT.visParFragment);
  if (!(n > 0)) return null;
  const distances = Array.from({ length: n }, (_, k) => INSTRUMENT.espaceCentralVis / 2 + k * INSTRUMENT.pasVis);
  return { distances, pas: INSTRUMENT.pasVis, espaceCentral: INSTRUMENT.espaceCentralVis, diametre: INSTRUMENT.diametreVis, marge: INSTRUMENT.margeVis };
}
// Os gardé entre une broche et la vis la plus proche (mm), dans la configuration corrigée. La broche occupe, le long de
// l'os, l'intervalle compris entre son entrée et sa sortie de l'os ; une vis, perpendiculaire à l'os, est à une distance
// fixe du trait. Garder cet intervalle loin de chaque vis protège la broche où que soit posée la plaque autour de l'os,
// y compris exactement sur le guide de réduction (cas le plus défavorable : vis et broches dans le même plan).
function degagementVis(vis, frag, entree, sortie) {
  const pts = frag === 'distal' ? [RT.apply(vis.T, entree), RT.apply(vis.T, sortie)] : [entree, sortie];
  const t = pts.map((q) => V.dot(V.sub(q, vis.c0), vis.axeProx) * (frag === 'proximal' ? 1 : -1));
  const lo = Math.min(...t), hi = Math.max(...t);
  let m = Infinity;
  for (const s1 of vis.distances) m = Math.min(m, Math.max(lo - s1, s1 - hi, 0) - vis.rb - vis.rv);
  return m;
}
// Une broche (point a de son axe dans l'os, direction d vers l'os) est-elle acceptable ? Contrôles :
//   - de l'os à traverser (bicorticale), mesuré le long de la broche ;
//   - à distance des plans de coupe : 2 mm de pont osseux dans l'os, du bon côté ;
//   - à distance du cartilage et des os voisins, de la pointe (5 mm au-delà de la corticale opposée) jusqu'à 15 mm
//     au-dessus de la corticale d'entrée.
// Le manchon contre la tour de fente (qui dépend de la hauteur du manchon) est contrôlé à part (manchonLibre).
function evaluerBroche(a, d, ctx) {
  const o = V.neg(d), cote = ctx.distal ? 1 : -1;
  // 1. rejet rapide sur le point a lui-même (toujours dans l'os, sur la ligne centrale du fragment)
  for (const pl of ctx.plans) if (V.dot(V.sub(a, pl.p), V.norm(pl.n)) * cote < 2) return { ok: false, raison: 'trop près du trait de coupe' };
  if (ctx.art && ctx.art.length && nuageProche(ctx.art, a, a, MARGE_BROCHE_CARTILAGE)) return { ok: false, raison: 'dans le cartilage' };
  // zone de la plaque, rejet rapide : points de la broche sûrement hors de l'os (au-delà de 1,3 × la demi-largeur + 2 mm
  // de la ligne centrale) dans la zone ou trop près (manchon du guide de réduction autour de la broche, + 1 mm)
  if (ctx.plaque) {
    const s0 = 1.3 * (ctx.demiLargeur || 5) + 2;
    for (let s1 = s0; s1 <= s0 + 15; s1 += 1.5) if (distBoite(V.add(a, V.mul(o, s1)), ctx.plaque) < RAYON_MANCHON + 1) return { ok: false, raison: 'sur la zone de la plaque' };
  }
  // 2. contrôles exacts le long de la broche
  const et = etendueLeLong(ctx.osPos, a, o);
  if (!et || et.tmax - et.tmin < 5) return { ok: false, raison: 'hors de l\'os' };
  if (ctx.osNrm) {                                         // entrée sur la corticale : pas trop oblique
    const i = et.iMax, c = Math.abs(ctx.osNrm[i] * o[0] + ctx.osNrm[i + 1] * o[1] + ctx.osNrm[i + 2] * o[2]);
    if (Math.acos(Math.min(1, c)) * DEG > ANGLE_ENTREE_MAX) return { ok: false, raison: 'entrée trop oblique sur la corticale' };
  }
  const pointe = V.add(a, V.mul(o, et.tmin - 5)), entree = V.add(a, V.mul(o, et.tmax)), haut = V.add(a, V.mul(o, et.tmax + 15));
  for (const pl of ctx.plans) {
    const n = V.norm(pl.n), sa = V.dot(V.sub(pointe, pl.p), n), se = V.dot(V.sub(entree, pl.p), n);
    if (Math.min(sa * cote, se * cote) < 2) return { ok: false, raison: 'trop près du trait de coupe' };
  }
  // les autres traits (coin de fermeture) : derrière la charnière, les deux plans se croisent ; la pointe d'une broche
  // qui dépasse la corticale opposée ne doit pas entrer dans le trajet de la lame de l'autre trait (coupe complète)
  for (const pl of ctx.autresPlans || []) {
    const n = V.norm(pl.n), sa = V.dot(V.sub(pointe, pl.p), n), sh = V.dot(V.sub(haut, pl.p), n);
    if (sa * sh <= 0 || Math.min(Math.abs(sa), Math.abs(sh)) < 1.6) return { ok: false, raison: 'pointe sur le trajet de la lame de l\'autre trait' };
  }
  // broche (pointe -> entrée) puis manchon du guide (entrée -> 15 mm au-dessus, rayon RAYON_MANCHON) : le manchon ne doit
  // ni reposer sur le cartilage ni toucher un os voisin (1 mm de tissus mous)
  if (ctx.art && ctx.art.length && (nuageProche(ctx.art, pointe, entree, MARGE_BROCHE_CARTILAGE)
    || nuageProche(ctx.art, entree, haut, RAYON_MANCHON + 0.5))) return { ok: false, raison: 'dans le cartilage' };
  // os voisins : la broche est contrôlée jusqu'à 8 mm au-delà de la corticale opposée (5 mm prévus + 3 mm d'erreur de
  // profondeur de forage) : une broche qui vise la fibula ne doit pas pouvoir l'embrocher si on fore un peu trop loin
  const pointeSecu = V.add(a, V.mul(o, et.tmin - 8));
  for (const vp of ctx.voisins) {
    if (nuageProche(vp, pointeSecu, entree, MARGE_BROCHE_VOISIN) || nuageProche(vp, entree, haut, RAYON_MANCHON + 1)) return { ok: false, raison: 'dans un os voisin' };
  }
  // zone de la plaque : la broche hors de l'os et le manchon du guide de réduction qui l'entoure (jusqu'à 25 mm au-dessus
  // de l'entrée) restent à 1 mm de la zone
  if (ctx.plaque) {
    for (let s1 = 0; s1 <= 25; s1 += 1) if (distBoite(V.add(entree, V.mul(o, s1)), ctx.plaque) < RAYON_MANCHON + 1) return { ok: false, raison: 'sur la zone de la plaque' };
  }
  return { ok: true, entree, sortie: V.add(a, V.mul(o, et.tmin)), longueurOs: et.tmax - et.tmin };
}
// manchon (de l'entrée dans l'os jusqu'à sa hauteur) assez loin des tours de fente du guide
function manchonLibre(ev, d, tours, hauteur) {
  const o = V.neg(d);
  for (const t of tours || []) {
    for (let s1 = 0; s1 <= hauteur; s1 += 1.5) if (distTour(V.add(ev.entree, V.mul(o, s1)), t) < RAYON_MANCHON + 0.5) return false;
  }
  return true;
}
// Broches de réduction : DEUX par fragment (P1, P2 proximales ; D1, D2 distales), seul choix du projet depuis le
// 09/12/2026. Une seule broche laisse le fragment tourner autour d'elle ; deux broches parallèles bloquent cette rotation.
// Le guide de réduction enfilé sur les quatre broches tient alors les deux fragments l'un par rapport à l'autre.
export const NOM_BROCHES = '2 par fragment (4 broches)';
// distance minimale d'une broche au bout de l'os (extrémité articulaire), le long de l'axe de son fragment : même
// valeur que DISTANCE_MIN_ARTICULATION_MM de l'étape 7 (parametres.py), qui le contrôle sur le guide construit
export const DISTANCE_MIN_EXTREMITE_MM = 10;
// Place les quatre broches de réduction à la position la plus ERGONOMIQUE, c'est-à-dire la plus simple à poser et à
// contrôler pour le chirurgien, parmi celles qui respectent toutes les règles de sécurité (evaluerBroche,
// manchonLibre, bout de l'os, retrait du guide).
// Règle obligatoire : le MÊME entraxe entre les deux broches proximales et entre les deux distales. Le guide de
// réduction est alors symétrique et le geste est le même sur les deux fragments. Aucun placement asymétrique n'est
// proposé : sans entraxe commun valable, le placement est signalé incomplet.
// Entraxe (paramètre « Entraxe des broches ») :
//   • imposé : la valeur eb, exactement, pour les deux paires ; si elle est impossible (règles de sécurité, vis de la
//     plaque), l'entraxe automatique est retenu et une alerte le dit ;
//   • automatique : eb est la valeur préférée ; le logiciel essaie aussi 10, 8 et 6,5 mm et, si les vis de la plaque
//     sont données, 1 et 2 fois la distance entre deux vis (chaque broche tombe alors entre deux vis), puis garde le
//     placement de plus petit coût.
// Vis de la plaque (option) : chaque broche garde, dans l'os, au moins « mv » mm d'os avec chaque vis (degagementVis),
// où que soit posée la plaque autour de l'os, y compris exactement sur le guide de réduction.
// Parmi les placements valables, on garde celui qui a le plus petit COÛT ERGONOMIQUE, somme de points de gêne :
//   • distance de la 1re broche à la coupe, comparée à la distance préférée (1,2 × largeur de l'os) : 2 points par mm
//     plus près (le pont d'os entre le trou et le trait s'amincit : risque de fissure), 1 point par mm plus loin (le
//     guide et l'incision s'allongent) ;
//   • 3 points par mm de décalage de la paire par rapport à la ligne centrale de l'os (la broche traverse moins d'os) ;
//   • 10 points pour une paire côte à côte (fragment court) : chaque broche passe alors à la moitié de l'écart de la
//     ligne centrale, au lieu d'être sur cette ligne comme dans une paire l'une derrière l'autre ;
//   • 2 points par mm d'entraxe sous la valeur préférée eb (8 mm : 4 points ; 6,5 mm : 7 points) : des broches plus
//     proches tiennent moins bien la rotation du fragment ; 1 point par mm au-dessus (guide plus long) ;
//   • 1 point par degré de rotation β des broches autour de l'os jusqu'à 20°, puis 3 points par degré au-delà : à
//     β = 0, le chirurgien fore droit devant lui, perpendiculairement à la face d'appui du guide ; au-delà de 20°, la
//     broche entre loin de la face exposée par l'abord et le guide doit s'étendre pour porter son manchon.
// Chaque fragment compte pour lui-même : le coût total est la somme des deux paires, plus l'écart et la rotation.
// La 2e broche d'un fragment est derrière la 1re le long de l'os (« axiale ») ou, sur un fragment court, côte à côte
// au même niveau (« transversale », au plus 60 % de la largeur de l'os). Dans les deux cas, la distance entre les deux
// axes vaut exactement l'écart choisi (sur un os courbe comme le radius, la 2e broche suit la ligne centrale).
// Direction : vers la face d'appui, tournée autour de l'os de β (0, ±5°… ±45°) pour éviter le cartilage et les os
// voisins. Les broches distales sont forées avec l'inverse de la correction : toutes sont parallèles après la
// correction. Si aucun β ne permet le retrait du guide, les broches sont inclinées de γ le long de l'os et les manchons
// distaux raccourcis : ce sont des solutions de secours, essayées dans cet ordre, pas des choix de confort.
// Recherche : les positions sont essayées par coût croissant et la recherche s'arrête dès qu'elle ne peut plus faire
// mieux que le meilleur placement trouvé (séparation et évaluation) ; chaque position est évaluée une seule fois (cache).
const MALUS_PLUS_PRES = 2, MALUS_PLUS_LOIN = 1, MALUS_DECALAGE = 3, MALUS_COTE_A_COTE = 10, MALUS_ECART = 2, MALUS_ECART_PLUS = 1;
const coutRotation = (beta) => { const b = Math.abs(beta); return b <= 20 ? b : 20 + 3 * (b - 20); };
function placerBroches(g) {
  const { u, face, Tinv, largeur } = g;
  // direction des broches proximales : vers l'os depuis la face d'appui, tournée de β autour de l'os, puis inclinée de γ
  // le long de l'os (γ > 0 : pointe vers distal), seulement si le retrait du guide l'exige
  const dirProx = (beta, gamma = 0) => {
    const d0 = M3.mv(RT.aboutAxis([0, 0, 0], u, beta * RAD).R, V.neg(face));
    return gamma ? V.norm(V.add(V.mul(d0, Math.cos(gamma * RAD)), V.mul(u, Math.sin(gamma * RAD)))) : d0;
  };
  const ePref = Math.min(Math.max(INSTRUMENT.facteurBroches * largeur, RAYON_MANCHON + DEMI_TOUR + 3), 40);
  const es = [];
  for (let e = ePref; e >= 3; e -= 1) es.push(e);
  for (let e = ePref + 2; e <= ePref + 20; e += 2) es.push(e);
  // zone de la plaque : broches au-delà de ses bouts (ou de côté, par la rotation β)
  if (g.plaqueProx) {
    const e0 = Math.ceil(g.plaqueProx.demi[0] + RAYON_MANCHON + 1.5);
    for (let e = e0; e <= e0 + 16; e += 2) if (!es.includes(e)) es.push(e);
  }
  // vis de la plaque : positions au milieu de chaque intervalle entre le trait et la 1re vis, entre deux vis voisines,
  // et juste après la dernière vis (une broche y est la plus loin possible des vis)
  const vis = g.vis;
  if (vis) {
    const libre = vis.rb + vis.rv + vis.marge, bornes = [0, ...vis.distances];
    bornes.forEach((a, k) => {
      const b = k + 1 < bornes.length ? bornes[k + 1] : a + 2 * libre + 2;
      const m = Math.round(5 * (a + b)) / 10;
      if (m >= 3 && !es.includes(m)) es.push(m);
    });
  }
  // entraxes essayés, les mêmes pour les deux paires ; l'entraxe minimal laisse les deux manchons (Ø 5,8 mm) côte à côte
  const ecMin = Math.max(INSTRUMENT.ecartBrochesMin, 2 * RAYON_MANCHON + 0.7);
  const ecPref = Math.max(INSTRUMENT.ecartBroches, ecMin);
  const coutEcart = (ec) => (ec <= ecPref ? MALUS_ECART * (ecPref - ec) : MALUS_ECART_PLUS * (ec - ecPref));
  const auto = [ecPref, 10, 8, ecMin, ...(vis ? [vis.pas, 2 * vis.pas] : [])].filter((x) => x >= ecMin - 1e-9 && x <= 20 + 1e-9);
  const ecartsAuto = [...new Set(auto.map((x) => Math.round(10 * x) / 10))].sort((a, b) => coutEcart(a) - coutEcart(b) || b - a);
  const decalages = [0, 2, -2, 4, -4].filter((x) => Math.abs(x) <= 0.2 * largeur);
  // positions (e, x) de la 1re broche, par coût croissant (à coût égal : la moins décalée, puis la plus proche de la
  // coupe)
  const cout = (e, x) => (e < ePref ? MALUS_PLUS_PRES * (ePref - e) : MALUS_PLUS_LOIN * (e - ePref)) + MALUS_DECALAGE * Math.abs(x);
  const positions = es.flatMap((e) => decalages.map((x) => ({ e, x, c: cout(e, x) })))
    .sort((a, b) => a.c - b.c || Math.abs(a.x) - Math.abs(b.x) || a.e - b.e);
  const cache = new Map(), centres = new Map();
  // centre de la section à e mm de la coupe : indépendant de l'orientation des broches, calculé une seule fois
  const centreDe = (frag, e) => { const k = `${frag}|${e}`; let c = centres.get(k); if (!c) { c = g.centre(frag, e); centres.set(k, c); } return c; };
  // contrôle d'une broche (point de son axe pt, direction dd), mis en cache
  const evaluer = (frag, orient, dd, pt) => {
    const cle = `${frag}|${orient}|${pt.map((c) => c.toFixed(2)).join(',')}`;
    let ev = cache.get(cle);
    if (!ev) {
      const propres = frag === 'proximal' ? g.plansProx : g.plansDist;
      // extrémité de l'os : la broche reste à DISTANCE_MIN_EXTREMITE_MM au moins du bout de son fragment, mesuré le
      // long de l'axe du fragment comme à l'étape 7 (marge de 0,5 mm pour les arrondis)
      const bout = g.bouts ? (frag === 'proximal' ? V.dot(pt, u) - g.bouts.proximal : g.bouts.distal - V.dot(pt, g.v)) : Infinity;
      ev = bout < DISTANCE_MIN_EXTREMITE_MM + 0.5
        ? { ok: false, raison: `à ${bout.toFixed(1)} mm de l'extrémité de l'os (minimum ${DISTANCE_MIN_EXTREMITE_MM} mm)` }
        : evaluerBroche(pt, dd, { ...g.ctx, plans: propres, autresPlans: (g.tousPlans || []).filter((x) => !propres.includes(x)), distal: frag === 'distal',
          plaque: frag === 'proximal' ? g.plaqueProx : g.plaqueDist });
      // vis de la plaque : assez d'os entre la broche et chaque vis, dans la configuration corrigée
      if (ev.ok && vis) {
        const dg = degagementVis(vis, frag, ev.entree, ev.sortie);
        ev = dg < vis.marge - 1e-9 ? { ok: false, raison: `à ${Math.max(dg, 0).toFixed(1).replace('.', ',')} mm d'une vis de la plaque (minimum ${String(vis.marge).replace('.', ',')} mm)` } : { ...ev, degagementVis: dg };
      }
      cache.set(cle, ev);
    }
    return ev;
  };
  // points des deux broches d'une paire : la 1re à e de la coupe, décalée de x ; la 2e à exactement « ecart » de la 1re
  const pointsPaire = (frag, dd, t, type, ecart, e, x) => {
    const c1 = centreDe(frag, e);
    if (type === 'transversale') return [V.add(c1, V.mul(t, x + ecart / 2)), V.add(c1, V.mul(t, x - ecart / 2))];
    const p1 = V.add(c1, V.mul(t, x));
    // direction le long de l'os (de la section à e à celle à e + ecart), sans sa composante le long des broches : la
    // distance entre les deux axes parallèles vaut alors exactement l'écart
    const a = V.sub(centreDe(frag, e + ecart), c1);
    const aPerp = V.norm(V.sub(a, V.mul(dd, V.dot(a, dd))));
    return [p1, V.add(p1, V.mul(aPerp, ecart))];
  };
  // paire valable la moins coûteuse d'un fragment pour un écart donné (l'une derrière l'autre ou côte à côte), en ne
  // regardant que les positions qui coûtent moins que « plafond » ; à défaut, la paire qui a le plus de broches valables
  const paire = (frag, orient, d, hauteurManchon, ecart, plafond) => {
    let meilleur = null, valable = null;
    const dd = frag === 'proximal' ? d : M3.mv(Tinv.R, d);
    const t = V.norm(V.cross(dd, frag === 'proximal' ? u : g.v));         // ⊥ à la broche et à l'os
    for (const type of ['axiale', 'transversale']) {
      // côte à côte plus large que 60 % de l'os : les deux broches sortiraient de la diaphyse
      if (type === 'transversale' && ecart > 0.6 * largeur) continue;
      const malus = type === 'transversale' ? MALUS_COTE_A_COTE : 0;
      for (const { e, x, c } of positions) {
        if (c + malus >= Math.min(plafond, valable ? valable.cout : Infinity)) break;    // ne peut plus faire mieux
        const pts = pointsPaire(frag, dd, t, type, ecart, e, x);
        const ev = pts.map((pt) => {
          const r = evaluer(frag, orient, dd, pt);
          return r.ok && !manchonLibre(r, dd, g.tours, hauteurManchon) ? { ok: false, raison: 'manchon contre la tour de fente' } : r;
        });
        const nOk = ev.filter((y) => y.ok).length;
        const r = { ok: nOk === 2, pts, dir: dd, ev, e, ecart, disposition: type, decalage: x, nOk, hauteurManchon, cout: c + malus };
        if (r.ok) { valable = r; break; }
        if (!meilleur || nOk > meilleur.nOk) meilleur = r;
      }
    }
    return valable || meilleur || { ok: false, pts: [], dir: dd, ev: [], e: 0, ecart, disposition: 'axiale', decalage: 0, nOk: 0, hauteurManchon, cout: Infinity };
  };
  // mémoire des paires : une paire valable est la meilleure possible et sert pour tout plafond ; un échec n'est réutilisé
  // que pour un plafond plus bas que celui avec lequel il a été cherché
  const memo = new Map();
  const paireMemo = (frag, orient, d, h, ecart, plafond = Infinity) => {
    const k = `${frag}|${orient}|${h}|${ecart}`;
    const m = memo.get(k);
    if (m && (m.r.ok || m.plafond >= plafond)) return m.r;
    const r = paire(frag, orient, d, h, ecart, plafond);
    memo.set(k, { r, plafond });
    return r;
  };
  // manchons de 15 mm (guidage ≈ 0,9°) ; si un manchon heurte la tour de fente (broches très inclinées d'un grand coin),
  // ils sont raccourcis à 10 puis 8 mm (≈ 1,4°). La paire proximale garde 15 mm.
  // Retrait du guide de coupe : après la coupe des ponts, chaque moitié sort le long de ses broches. Il faut qu'au moins
  // une moitié s'éloigne de l'autre en sortant (sinon elles se heurtent dans la fente de séparation, 0,8 mm de jeu sur
  // 15 à 20 mm de course) : dérive vers l'autre moitié ≤ RETRAIT_DERIVE_MAX (≈ 2°) pour l'une des deux.
  const nSep = V.norm(g.plansProx[0].n);
  const retirable = (d) => Math.max(V.dot(d, nSep), -V.dot(M3.mv(Tinv.R, d), nSep)) >= -RETRAIT_DERIVE_MAX;
  // Si aucune rotation β ne permet le retrait (grand coin d'ouverture posé par un autre abord, par exemple), les broches
  // sont inclinées de γ = ± 10 puis ± 20° le long de l'os : la moitié correspondante recule alors en sortant.
  const BETAS = [0, 5, -5, 10, -10, 15, -15, 20, -20, 25, -25, 30, -30, 35, -35, 40, -40, 45, -45];
  const GAMMAS = [0, 10, -10, 20, -20];
  // Recherche pour une liste d'entraxes : placement de plus petit coût, avec le même entraxe pour les deux paires, pour
  // chaque solution de secours (retrait, γ, hauteur des manchons) prise dans l'ordre. β est rangé par |β| croissant :
  // dès que la rotation seule coûte autant que le meilleur placement trouvé, aucun β suivant ne peut faire mieux ; les
  // entraxes sont rangés par coût croissant.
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
              if (plafond <= 0) break;                     // entraxes suivants : encore plus chers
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
    // aucun placement complet : celui qui a le plus de broches valables, toujours avec le même entraxe pour les deux
    // paires (signalé incomplet)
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
  // entraxe imposé : la valeur eb exactement ; impossible -> entraxe automatique, signalé
  if (Math.round(INSTRUMENT.ecartMode) === 1) {
    const impose = Math.round(10 * clamp(INSTRUMENT.ecartBroches, ecMin, 20)) / 10;
    const r = chercher([impose]);
    if (r && r.pp.ok && r.pd.ok) return { ...r, mode: 'imposé', impose };
    const r2 = chercher(ecartsAuto);
    return { ...r2, mode: 'imposé', impose, imposeImpossible: true };
  }
  return { ...chercher(ecartsAuto), mode: 'automatique' };
}

// ------------------------------------- contraintes chirurgicales (biologiques) au niveau de la coupe --
// Ce qui peut empêcher de couper à un niveau donné : cartilage et capsule articulaire, insertions (ligament patellaire
// sur la tubérosité tibiale, ligaments collatéraux aux épicondyles), physes d'un chien en croissance, place pour la
// fixation de chaque fragment, qualité de consolidation (métaphyse / diaphyse), structures à protéger selon l'abord.
// niveau : 'bloquant' (ne pas couper ici), 'attention', 'info', 'ok'.
export const FRAGMENT_MIN_MM = 25;          // longueur minimale d'un fragment : plaque avec ≥ 3 vis bicorticales et ses
                                            // broches (choix raisonné du projet, à adapter à l'implant)
export const MARGE_TUBEROSITE_MM = 8;       // tubérosité tibiale (insertion du ligament patellaire)
export const MARGE_EPICONDYLE_MM = 6;       // épicondyles fémoraux (origine des ligaments collatéraux)
// physes d'un chien en croissance : zones approchées en fraction de la longueur depuis chaque extrémité (non segmentées :
// à vérifier sur le scanner, les physes ouvertes y sont visibles)
export const ZONE_PHYSE = { femur: { prox: 0.10, dist: 0.17 }, tibia: { prox: 0.10, dist: 0.07 }, radius: { prox: 0.08, dist: 0.12 }, humerus: { prox: 0.12, dist: 0.10 } };
export const STRUCTURES_ABORD = {
  tibia: {
    'médial': 'veine et artère saphènes médiales et nerf saphène, qui croisent la face médiale ; derrière l\'os, artères poplitée puis tibiale crâniale (protéger la corticale opposée avec un écarteur de Hohmann)',
    'latéral': 'muscles tibial crânial et extenseurs ; artère tibiale crâniale et nerf fibulaire (péronier) entre le tibia et la fibula',
  },
  radius: {
    'médial': 'veine céphalique et nerf radial superficiel (crânio-médiaux) ; artère, veine et nerf médians derrière l\'os, sous le fléchisseur radial du carpe (protéger la corticale opposée avec un écarteur de Hohmann)',
    'crânial': 'tendons extenseurs (extenseur radial du carpe, extenseur commun des doigts) à écarter ; veine céphalique et nerf radial superficiel',
  },
  humerus: {
    'latéral': 'nerf radial, qui croise la face latérale du tiers distal sous le muscle brachial (le repérer et le protéger) ; veine céphalique',
    'médial': 'artère et veine brachiales, nerfs médian, ulnaire et musculo-cutané sur la face médiale (les écarter ensemble)',
  },
  femur: {
    'latéral': 'nerf sciatique en arrière du fémur (protéger la corticale caudale) ; vaste latéral et biceps fémoral à écarter',
    'médial': 'artère et veine fémorales et nerf saphène ; au fémur distal, artère génienne descendante',
  },
};
export function contraintesCoupe(x) {
  const { bone, L, ax, cp } = x;
  const out = [];
  const Lg = ax.y_top - ax.y_bot, y = cp.Pc[1];
  const f1 = (v_) => v_.toFixed(1).replace('.', ',');
  // 1. cartilage articulaire (et capsule) : le trait doit en rester à MARGE_COUPE_CARTILAGE
  if (Number.isFinite(cp.dCart)) {
    out.push(cp.dCart < MARGE_COUPE_CARTILAGE || cp.dansCoin
      ? { niveau: 'bloquant', id: 'cartilage', texte: `cartilage articulaire à ${f1(cp.dCart)} mm du trait (minimum ${MARGE_COUPE_CARTILAGE} mm)${cp.dansCoin ? ', et dans le coin à retirer' : ''} : fracture articulaire, arthrose ; déplacer la coupe vers la diaphyse` }
      : { niveau: 'ok', id: 'cartilage', texte: `cartilage articulaire à ${f1(cp.dCart)} mm du trait (≥ ${MARGE_COUPE_CARTILAGE} mm)` });
  }
  // 2. place pour la fixation : chaque fragment doit recevoir la plaque (≥ 3 vis) et ses broches
  for (const [nom, l] of [['proximal', ax.y_top - y], ['distal', y - ax.y_bot]]) {
    if (l < FRAGMENT_MIN_MM) out.push({ niveau: 'attention', id: `fragment_${nom}`, texte: `fragment ${nom} de ${f1(l)} mm seulement : peu de place pour la plaque (≥ 3 vis) et les broches` });
  }
  // 3. insertions tendineuses et ligamentaires
  if (bone === 'tibia' && L.tuberosity) {
    const d = Math.min(...cp.plans.map((pl) => Math.abs(V.dot(V.sub(L.tuberosity, pl.p), V.norm(pl.n)))));
    if (d < MARGE_TUBEROSITE_MM) out.push({ niveau: 'bloquant', id: 'tuberosite', texte: `trait à ${f1(d)} mm de la tubérosité tibiale : insertion du ligament patellaire (appareil extenseur) fragilisée ou détachée` });
  }
  if (bone === 'femur' && L.epi_med && L.epi_lat) {
    const d = Math.min(...[L.epi_med, L.epi_lat].flatMap((p) => cp.plans.map((pl) => Math.abs(V.dot(V.sub(p, pl.p), V.norm(pl.n))))));
    if (d < MARGE_EPICONDYLE_MM) out.push({ niveau: 'attention', id: 'epicondyles', texte: `trait à ${f1(d)} mm d'un épicondyle : origine des ligaments collatéraux du grasset` });
  }
  // 4. physes (chien en croissance) : une coupe à travers la physe arrête la croissance (déformité secondaire)
  const zp = ZONE_PHYSE[bone];
  if (x.croissance && zp) {
    if (ax.y_top - y < zp.prox * Lg + 3) out.push({ niveau: 'bloquant', id: 'physe_proximale', texte: `zone de la physe proximale (chien en croissance, zone approchée à ${Math.round(zp.prox * 100)} % de la longueur) : arrêt de croissance` });
    if (y - ax.y_bot < zp.dist * Lg + 3) out.push({ niveau: 'bloquant', id: 'physe_distale', texte: `zone de la physe distale (chien en croissance, zone approchée à ${Math.round(zp.dist * 100)} % de la longueur) : arrêt de croissance` });
  }
  // 5. consolidation : métaphyse (os spongieux bien vascularisé) ou diaphyse (os cortical, plus lent)
  const fr = (ax.y_top - y) / Lg;
  const meta = fr < 0.2 || fr > 0.8;
  out.push({ niveau: 'info', id: 'consolidation', texte: meta ? 'métaphyse : os spongieux bien vascularisé, large surface de contact : consolidation rapide' : 'diaphyse : os cortical, consolidation plus lente (contact osseux et stabilité de la fixation importants)' });
  if (bone === 'tibia' && fr > 0.66 && fr <= 0.8) out.push({ niveau: 'attention', id: 'tiers_distal', texte: 'tiers distal du tibia : peu de muscles autour de l\'os, vascularisation périostée pauvre : consolidation plus lente' });
  // 6. translation de la règle 2 : contact osseux
  if (x.regle === 2) {
    const r = x.translation / x.largeur;
    out.push({ niveau: r > 0.5 ? 'bloquant' : r > 0.25 ? 'attention' : 'info', id: 'translation', texte: `translation de ${f1(x.translation)} mm à l'ostéotomie (${Math.round(100 * r)} % de la largeur de l'os)${r > 0.5 ? ' : contact osseux insuffisant' : ''}` });
  }
  // 7. structures à protéger pendant l'abord et la coupe
  const s_ = x.abord && STRUCTURES_ABORD[bone]?.[x.abord];
  if (s_) out.push({ niveau: 'info', id: 'abord', texte: `abord ${x.abord} : ${s_}` });
  if (x.nonUsuel) out.push({ niveau: 'attention', id: 'abord', texte: 'abord non usuel pour ce type de coin : dissection plus large, structures du côté opposé à protéger' });
  return out;
}

// ------------------------------------------------------------- ouverture ou fermeture ? --
// Choix du type de coin, critère par critère ; le premier qui départage décide (les suivants restent affichés) :
//   1. accès : la lame doit entrer par un abord usuel, du côté opposé à la charnière (faisable) ;
//   2. charnière corticale conservée (stabilité, pas de translation) ;
//   3. règle 1 (coupe au CORA) plutôt que règle 2 (translation à l'ostéotomie) ;
//   4. coin de fermeture assez épais pour deux fentes de scie (≥ 1,5 mm de matière entre elles) ;
//   5. ouverture raisonnable (≤ OUVERTURE_MAX_FRAC de la largeur) : au-delà, greffe et consolidation plus longue ;
//   6. longueur : si le membre opéré est plus court (ou plus long) que le membre opposé, le coin qui compense le mieux ;
//   7. à défaut : fermeture (surfaces d'os en contact, stabilité primaire, pas de greffe).
export const OUVERTURE_MAX_FRAC = 0.40;    // choix raisonné du projet (à valider avec un chirurgien) : 40 % de la largeur,
                                           // soit ≈ 6 mm pour un tibia de 15 mm (les coins d'ouverture du pes varus approchent 30 %)
export function recommanderCoin(osteo, opts = {}) {
  const F = osteo.fermeture, O = osteo.ouverture;
  if (!F && !O) return null;
  if (!F || !O) return { kind: F ? 'fermeture' : 'ouverture', decisif: 'seul', criteres: [] };
  const pref = (bF, bO) => (bF === bO ? null : bF ? 'fermeture' : 'ouverture');
  const fente = INSTRUMENT.lame + INSTRUMENT.jeuFente;
  const ineg = Number.isFinite(opts.inegaliteLongueur) ? opts.inegaliteLongueur : 0;   // mm, + = membre opéré plus court
  let prefL = null;
  if (Math.abs(ineg) >= 3) {
    const eF = Math.abs(F.deltaOperation - ineg), eO = Math.abs(O.deltaOperation - ineg);
    if (Math.abs(eF - eO) >= 1) prefL = eF < eO ? 'fermeture' : 'ouverture';
  }
  const criteres = [
    { id: 'abord', nom: 'Accès : la lame entre par un abord usuel, du côté opposé à la charnière', fermeture: F.faisable, ouverture: O.faisable, prefere: pref(F.faisable, O.faisable) },
    { id: 'charniere', nom: 'Charnière corticale conservée (stabilité, pas de translation)', fermeture: F.charniereConservee, ouverture: O.charniereConservee, prefere: pref(F.charniereConservee, O.charniereConservee) },
    { id: 'regle', nom: 'Règle 1 : coupe au CORA, sans translation', fermeture: F.regle === 1, ouverture: O.regle === 1, prefere: pref(F.regle === 1, O.regle === 1) },
    { id: 'coinFin', nom: 'Coin de fermeture assez épais pour deux fentes (≥ 1,5 mm de matière)', fermeture: F.base - fente >= 1.5, ouverture: true, prefere: F.base - fente < 1.5 ? 'ouverture' : null },
    { id: 'ouverture', nom: `Ouverture ≤ ${Math.round(OUVERTURE_MAX_FRAC * 100)} % de la largeur de l'os (sinon greffe, consolidation longue)`, fermeture: true, ouverture: O.base <= OUVERTURE_MAX_FRAC * O.sectionCoupe.largeur, prefere: O.base > OUVERTURE_MAX_FRAC * O.sectionCoupe.largeur ? 'fermeture' : null },
    { id: 'longueur', nom: Math.abs(ineg) >= 3 ? `Longueur : membre opéré ${ineg > 0 ? 'plus court' : 'plus long'} de ${Math.abs(ineg)} mm` : 'Longueur : pas d\'inégalité de longueur indiquée', fermeture: F.deltaOperation, ouverture: O.deltaOperation, prefere: prefL },
    { id: 'stabilite', nom: 'À défaut : surfaces en contact, stabilité primaire, pas de greffe', fermeture: true, ouverture: false, prefere: 'fermeture' },
  ];
  const d = criteres.find((x) => x.prefere);
  return { kind: d.prefere, decisif: d.id, criteres };
}

// Radius : compromis équilibré (choix de Dorian, 26/11/2026). Un radius déformé à deux niveaux (diaphyse arquée ET
// articulation carpienne inclinée sur la diaphyse distale) ne peut pas avoir, avec un seul coin, à la fois l'angle
// articulaire (LDRA de face, CdDRA de profil) et l'angle entre les axes de la diaphyse (valgus de face, procurvatum de
// profil) dans la norme : corriger plus rapproche l'un et éloigne l'autre. Dans chaque vue, la cible articulaire qui
// construit l'axe distal est décalée de δ pour rendre le plus petit possible le pire des deux écarts à la norme (en
// écarts-types), mesurés sur l'os corrigé. δ dépend de l'os et des valeurs normales seulement : calculé une fois
// (4 planifications de plus, ≈ 3 s), gardé en cache sur le modèle.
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
  // d'abord le nombre d'angles hors norme (± 2 écarts-types), puis le pire écart, puis la somme des écarts
  const cout = (z) => 10 * z.filter((x) => Math.abs(x) > 2).length + Math.max(...z.map(Math.abs)) + 0.02 * z.reduce((s, x) => s + Math.abs(x), 0);
  // évaluation rapide : même coupe que la planification de base, seule la rotation du fragment distal change (axe distal
  // construit avec les cibles décalées de δ, même dérotation) ; angles remesurés sur l'os corrigé
  const ax = reference(model, 'radius').ax, L = P0.L, u = P0.axeProx.d, pl = O0.plans[O0.plans.length - 1];
  const nl = V.norm(pl.n);
  const evalue = (dF, dS) => {
    // correction de base O0.T, puis petite rotation autour de la charnière qui amène le nouvel axe distal sur l'axe proximal
    const A = axesRadius(L, { ...refN.valeurs, LDRA: refN.valeurs.LDRA + dF, CdDRA: refN.valeurs.CdDRA + dS });
    const w = M3.mv(O0.T.R, A.dist.d), k = V.cross(w, u);
    const T = V.len(k) < 1e-9 ? O0.T : RT.compose(RT.aboutAxis(O0.charniere, V.norm(k), V.angle(w, u) * RAD), O0.T);
    const Lx = {};
    for (const [key, q] of Object.entries(L)) Lx[key] = V.dot(V.sub(q, pl.p), nl) > 0 ? RT.apply(T, q) : [...q];
    return cout(zs(mesurer('radius', { ...Lx, ...diaphyseCorrigee(P0.main, O0.plans, T, ax) }, P0.axeProx)));
  };
  // recherche par motifs (pas de 8° réduit jusqu'à 0,25°) sur (δF, δS) ∈ [−20, 15]²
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
  // vérification par une planification complète (le CORA, donc la coupe, suit les nouveaux axes) : gardée si elle réduit
  // le pire écart à la norme, mesuré comme l'affichage
  // deux variantes : CORA de base gardé (même niveau de coupe) ou CORA libre (il suit les nouveaux axes) ; la meilleure
  // des trois (base comprise), mesurée comme l'affichage, est gardée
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
  // affinage avec la planification complète (la coupe et la dérotation suivent) : pas de 1° puis 0,5° autour du meilleur
  let budget = 4;                                           // planifications complètes au plus (≈ 0,8 s chacune)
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
// Radius et humérus, référence « os sain » (os fictif, ou os segmenté avec une déformité de test) : l'axe mécanique
// d'un os arqué (radius : 10 mm devant la diaphyse au milieu) ou dont la tête est décalée (humérus) passe hors de la
// diaphyse ; deux axes attachés à lui se couperaient loin de l'os (CORA hors de l'os dès que la déformité a une
// composante de profil). On recale donc l'os sain sur chaque segment par ses repères articulaires : le mouvement du
// segment distal par rapport au proximal est une rotation (angulation) composée d'une torsion autour de l'axe mécanique
// sain (traitée à part : dérotation) ; l'axe de l'angulation est le CORA 3D. Les deux axes passent par le point de cet
// axe le plus proche de la ligne centrale de la diaphyse saine, dans les directions de l'axe mécanique sain (mêmes
// directions, donc même θ, mêmes F et S, que la construction des autres os). null : pas d'angulation.
const rtCadre = (F) => ({ R: [F.e1[0], F.e2[0], F.e3[0], F.e1[1], F.e2[1], F.e3[1], F.e1[2], F.e2[2], F.e3[2]], t: F.o });   // repère -> monde
function axesParRecalage(ref, C3, Cref) {
  const Tp = RT.compose(rtCadre(C3.prox), RT.inv(rtCadre(Cref.prox)));   // os sain -> segment proximal
  const Td = RT.compose(rtCadre(C3.dist), RT.inv(rtCadre(Cref.dist)));   // os sain -> segment distal
  const M = RT.compose(RT.inv(Tp), Td);                                   // mouvement relatif, repère de l'os sain
  const d0 = V.norm(ref.axeSain.d), v = V.norm(M3.mv(M.R, d0));
  const th = V.angle(d0, v) * RAD;
  if (th < THETA_MIN * RAD) return null;
  // torsion (autour de l'axe mécanique sain) : première estimée = ce qui reste quand on retire l'angulation minimale
  // (d0 -> v) ; puis valeur exacte : celle qui laisse une rotation PURE (sans glissement le long de son axe), par la
  // méthode de la sécante. Sans torsion, c'est exactement la rotation de la déformité.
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
  const A = sansTorsion(b1);                                               // angulation seule : rotation d'axe (x0, n)
  const n = V.norm(axeRot(A.R)), thA = Math.acos(clamp((A.R[0] + A.R[4] + A.R[8] - 1) / 2, -1, 1));
  if (!(thA > 1e-6)) return null;
  const tp = V.sub(A.t, V.mul(n, V.dot(A.t, n)));
  const e1 = V.norm(V.perp(Math.abs(n[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0], n)), e2 = V.cross(n, e1);
  const c = Math.cos(thA), s = Math.sin(thA), t1 = V.dot(tp, e1), t2 = V.dot(tp, e2), den = (1 - c) ** 2 + s * s;
  const x0 = V.add(V.mul(e1, ((1 - c) * t1 - s * t2) / den), V.mul(e2, (s * t1 + (1 - c) * t2) / den));
  // point de l'axe le plus proche de la ligne centrale de la diaphyse saine
  const ecart = (k) => { const q = V.add(x0, V.mul(n, k)); return V.dist(q, ref.ax.centerAt(q[1])); };
  let kb = 0, eb = Infinity;
  for (let k = -150; k <= 150; k += 1) { const e = ecart(k); if (e < eb) { eb = e; kb = k; } }
  for (let h = 0.5; h > 1e-3; h /= 2) for (const k of [kb - h, kb + h]) { const e = ecart(k); if (e < eb) { eb = e; kb = k; } }
  const X = RT.apply(Tp, V.add(x0, V.mul(n, kb)));
  return {
    prox: { p: X, d: V.norm(M3.mv(Tp.R, d0)), depuis: 'os sain recalé sur le segment proximal (repères articulaires) ; passe par le CORA (axe de l\'angulation, au milieu de la diaphyse)' },
    dist: { p: X, d: V.norm(M3.mv(Tp.R, v)), depuis: 'os sain recalé sur le segment distal (repères articulaires) ; passe par le CORA (axe de l\'angulation, au milieu de la diaphyse)' },
  };
}
function planifierBase(model, cas, opts = {}) {
  appliquerInstrument(opts.parametresGuide);       // dimensions du guide générique choisies pour ce cas
  const { bone, frontal, sagittal } = cas;
  const R0 = REGLAGES[bone];
  const sansDef = !!opts.sansDeformite;
  const thetaF = sansDef ? 0 : (opts.thetaF ?? R0.thetaF), niveau = opts.niveau ?? R0.niveau;
  const thetaS = sansDef || sagittal === 'aucun' ? 0 : (opts.thetaS ?? R0.thetaS);
  const refN = opts.reference && opts.reference.type === 'normales' ? opts.reference : null;
  const ref = reference(model, bone);
  const ax = ref.ax;
  const noms = meshesOf(model, bone);

  // 1) os à planifier : os déformé (vérité terrain connue) ou os segmenté tel quel
  const tauTest = sansDef ? 0 : (opts.torsion ?? 0);
  // torsion de test : autour de l'axe mécanique sain ; radius et humérus : autour d'une droite de même direction passant par
  // l'apex, au milieu de la diaphyse (un os tordu tourne autour de sa diaphyse ; leur axe mécanique passe hors de l'os)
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

  // 2) lignes articulaires (3D) dans les deux plans, centres articulaires
  const J = JOL[bone];
  const jol = { F: { prox: paire(L, J.F.prox), dist: paire(L, J.F.dist) }, S: { prox: paire(L, J.S.prox), dist: paire(L, J.S.dist) } };
  const centres = commeTibia(bone)
    ? { prox: L.eminence, dist: L.distal_center }
    : { prox: L.head_center, dist: V.mid(L.cond_med_dist, L.cond_lat_dist) };

  // 3) axes des segments (3D)
  let axeProx, axeDist, milieux = null;
  const anat = bone === 'femur' ? axeAnatomique(main.pos, main.idx, ax) : null;
  if (anat) milieux = anat.milieux;
  if (refN) {
    const ap = anat ? { p: anat.p, d: anat.d, depuis: 'milieux de la diaphyse à 1/3 et 1/2 (deux vues)' } : null;
    // radius, compromis équilibré : cibles articulaires décalées (planifier) ; les valeurs normales affichées ne changent pas
    const cibles = bone === 'radius' && (opts.ajustLDRA || opts.ajustCdDRA)
      ? { ...refN.valeurs, LDRA: refN.valeurs.LDRA + (opts.ajustLDRA || 0), CdDRA: refN.valeurs.CdDRA + (opts.ajustCdDRA || 0) } : refN.valeurs;
    const A = axesNormales(bone, L, ap, cibles, refN.gabarit);
    if (cibles !== refN.valeurs && !opts.ajustCoraLibre) {
      // compromis : seule la DIRECTION de l'axe distal change ; il passe par le CORA des axes de base (même niveau de coupe)
      const A0 = axesNormales(bone, L, ap, refN.valeurs, refN.gabarit), cc0 = coraPerpCommune(A0.prox.p, A0.prox.d, A0.dist.p, A0.dist.d);
      if (cc0) A.dist = { ...A.dist, p: cc0.C, depuis: `${A.dist.depuis} ; compromis équilibré (cibles LDRA ${opts.ajustLDRA >= 0 ? '+' : ''}${(opts.ajustLDRA || 0).toFixed(1)}°, CdDRA ${opts.ajustCdDRA >= 0 ? '+' : ''}${(opts.ajustCdDRA || 0).toFixed(1)}°)` };
    }
    axeProx = A.prox; axeDist = A.dist;
  } else {
    // depuis les repères articulaires et l'orientation normale de l'os sain (membre controlatéral)
    const C3 = cadresArticulaires(bone, L);
    const rec = bone === 'radius' || bone === 'humerus' ? axesParRecalage(ref, C3, cadresArticulaires(bone, ref.L0)) : null;
    if (rec) {
      axeProx = rec.prox; axeDist = rec.dist;
    } else if (commeTibia(bone)) {
      const sp = SPEC_NORMALES[bone] || SPEC_NORMALES.tibia;
      axeProx = { p: depuisLocal(C3.prox, ref.prox.pt), d: V.norm(depuisLocalDir(C3.prox, ref.prox.dir)), depuis: `JOL proximales + orientation normale (${bone === 'radius' ? 'MPRA, CrPRA' : `${sp.prox.F[0]}, ${sp.prox.S[0]}`})` };
      axeDist = { p: depuisLocal(C3.dist, ref.dist.pt), d: V.norm(depuisLocalDir(C3.dist, ref.dist.dir)), depuis: `JOL distales + orientation normale (${bone === 'radius' ? 'LDRA, CdDRA' : `${sp.dist.F[0]}, ${sp.dist.S[0]}`})` };
    } else {
      axeProx = { p: anat.p, d: anat.d, depuis: 'milieux de la diaphyse à 1/3 et 1/2 (deux vues)' };
      axeDist = { p: depuisLocal(C3.dist, ref.dist.pt), d: V.norm(depuisLocalDir(C3.dist, ref.dist.dir)), depuis: 'JOL distales + orientation normale (aLDFA, aCdDFA)' };
    }
  }
  const pre = mesurer(bone, L, axeProx);
  // valeurs « normales » affichées : os sain (mesuré) ou valeurs de référence choisies
  const normal = refN ? { ...ref.normal, ...refN.valeurs, longueur: pre.longueur } : ref.normal;
  const sdRef = refN && refN.sd ? refN.sd : Object.fromEntries(Object.entries(LITTERATURE[bone]).map(([k, x]) => [k, x.sd]));
  const anomalies = [...CLES[bone].F, ...CLES[bone].S].filter((k) => Math.abs(pre[k] - normal[k]) > 2 * sdRef[k]);

  // 4) CORA 3D, angle vrai, projections dans les deux vues
  const u = axeProx.d, v = axeDist.d;
  const theta = V.angle(u, v);
  let cc = theta >= THETA_MIN ? coraPerpCommune(axeProx.p, u, axeDist.p, v) : null;
  const yMilieu = (ax.y_top + ax.y_bot) / 2;
  const coraDansOs = !!cc && cc.C[1] < ax.y_top - 0.04 * (ax.y_top - ax.y_bot) && cc.C[1] > ax.y_bot + 0.04 * (ax.y_top - ax.y_bot);
  const coraVrai = cc ? cc.C : null;                     // intersection réelle des axes (peut être loin de l'os)
  if (!coraDansOs) {                                     // axes parallèles ou CORA hors de l'os : point de tracé au milieu de l'os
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
  const typeF = Math.abs(Fm) < 0.5 ? 'aucun' : Fm < 0 ? 'varus' : 'valgus';
  const typeS = Math.abs(Sm) < 0.5 ? 'aucun' : Sm > 0 ? 'procurvatum' : 'recurvatum';
  const theta2D = Math.atan(Math.hypot(Math.tan(Fm * RAD), Math.tan(Sm * RAD))) * DEG;
  const phi = Math.atan2(Math.abs(Math.tan(Sm * RAD)), Math.abs(Math.tan(Fm * RAD))) * DEG;

  // 5) plan de la déformité, bissectrice, ACA ; c = côté convexe (vers l'apex)
  const nx = V.cross(u, v);
  const nACA = V.len(nx) > 1e-9 ? V.norm(nx) : V.norm(V.cross(u, [0, 0, 1]));   // axes parallèles : ACA crânio-caudal
  const b = V.norm(V.add(u, v));                      // normale du plan bissecteur transverse
  const c = V.len(V.sub(u, v)) > 1e-9 ? V.norm(V.sub(u, v)) : V.norm(V.cross(nACA, b));   // bissectrice transverse
  // section de l'os par le plan bissecteur : largeur le long de c, profondeur le long de l'ACA
  let sec = sectionPoints(main.pos, main.idx, C, b);
  const secOK = sec.length >= 6;
  if (!secOK) sec = sectionPoints(main.pos, main.idx, V.add(axeProx.p, V.mul(u, (yMilieu - axeProx.p[1]) / u[1])), b);
  let sMax = -Infinity, sMin = Infinity, wMin = Infinity, wMax = -Infinity;
  for (const p of sec) {
    const r = V.sub(p, C), s = V.dot(r, c), w = V.dot(r, nACA);
    sMax = Math.max(sMax, s); sMin = Math.min(sMin, s); wMin = Math.min(wMin, w); wMax = Math.max(wMax, w);
  }
  const section = { cvx: sMax, ccv: -sMin, largeur: sMax - sMin, profondeur: wMax - wMin, wMid: (wMin + wMax) / 2 };
  const Cc = V.add(C, V.mul(nACA, section.wMid));     // CORA ramené au milieu de l'os le long de l'ACA (même droite)
  // orientation de la charnière dans le plan transverse : 0° = crânio-caudale (frontal pur), 90° = médio-latérale
  const psi = Math.atan2(Math.abs(nACA[0]), Math.abs(nACA[2])) * DEG;
  // ostéotomie au CORA possible ? (axes non parallèles, CORA dans l'os, section valable)
  const osteoPossible = theta >= THETA_MIN && coraDansOs && secOK && section.cvx > CHARNIERE_RETRAIT && section.ccv > CHARNIERE_RETRAIT;

  // 6) torsion : mesure avant correction, cible et dérotation à ajouter à la correction angulaire.
  //    Référence « os sain » : la torsion de l'os sain (ou de l'os avant la déformité de test). Référence « valeurs
  //    normales » : on ne dérote que si la torsion sort des seuils publiés, jusqu'à la valeur normale moyenne.
  //    La décision se prend sur la torsion APRÈS la seule correction angulaire : une angulation pure incline les axes
  //    transverses (quelques dixièmes de degré de « fausse torsion » avant correction), que la correction annule.
  const TN = TORSION_NORMALE[bone];
  const torPre = mesuresTorsion(bone, L), torSain = mesuresTorsion(bone, ref.L0);
  const statutTorsion = (t) => (t < TN.seuils[0] ? (bone === 'femur' ? 'externe' : 'interne') : t > TN.seuils[1] ? (bone === 'femur' ? 'interne' : 'externe') : 'normale');
  const cibleTorsion = (tApresAngle) => (opts.derotation === false ? tApresAngle
    : refN ? (statutTorsion(tApresAngle) === 'normale' ? tApresAngle : TN.m) : torSain.torsion3D);
  const torsion = { avant: torPre.torsion3D, sain: torSain.torsion3D, publiee: torPre.publiee, axes: torPre.axes, normale: TN, statut: statutTorsion(torPre.torsion3D) };

  // 7) ostéotomies : fermeture et ouverture, dérotation éventuelle, broches de réduction du guide.
  //    Par défaut, règle 1 de Paley : coupe au CORA, charnière sur la bissectrice transverse (corticale concave en
  //    fermeture, convexe en ouverture), à opts.charniere mm de cette corticale (profondeur ; défaut 2 mm). Le niveau de
  //    la coupe peut être déplacé le long de l'os (opts.decalageCoupe, mm, + vers distal) : règle 2, l'ACA reste sur la
  //    bissectrice du CORA (axes réalignés) et le fragment glisse le long de la coupe (translation à l'ostéotomie).
  //    Sans décalage imposé, si un trait passe à moins de MARGE_COUPE_CARTILAGE du cartilage (CORA dans ou contre
  //    l'articulation, par exemple la trochlée du fémur), la coupe remonte vers la diaphyse (pas de 1 mm, au plus 35 % de
  //    la longueur) : règle 2 automatique.
  const k = V.norm(V.cross(v, u));                    // axe de correction : fait tourner v vers u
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
  const versProx = C[1] < yMilieu;                    // CORA dans la moitié distale : la coupe remonte (règle 2)
  const zImpose = Number.isFinite(opts.decalageCoupe) ? opts.decalageCoupe : null;
  const hDemande = (kind) => { const x = typeof opts.charniere === 'number' ? opts.charniere : opts.charniere?.[kind]; return Number.isFinite(x) ? x : CHARNIERE_RETRAIT; };
  // trait de coupe à z mm du CORA le long de l'os : + vers distal (sur l'axe distal), − vers proximal (sur l'axe proximal)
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
    const cote = kind === 'fermeture' ? V.neg(c) : c;              // du centre de la section vers la corticale de la charnière
    const loin = kind === 'fermeture' ? sec2.ccv : sec2.cvx;
    // profondeur de la charnière = distance à la corticale de la charnière, le long de la bissectrice. Fermeture : de
    // 0,3 mm jusqu'au centre de la section (coin neutre) ; ouverture : au plus CHARNIERE_OUVERTURE_MAX (au-delà, la partie
    // convexe derrière la charnière devrait se chevaucher : il faudrait y retirer un coin, hors d'atteinte de cet abord).
    const hMax = kind === 'fermeture' ? loin : Math.max(0.3, Math.min(CHARNIERE_OUVERTURE_MAX, loin - 0.5));
    const h = clamp(hDemande(kind), 0.3, hMax);
    const H = V.add(Pc, V.mul(cote, loin - h));
    const plans = kind === 'fermeture' ? [{ p: H, n: u }, { p: H, n: v }] : [{ p: H, n: b }];
    // distance du cartilage aux traits (dans le disque de la coupe) ; sûr si elle atteint la marge et si le coin de
    // fermeture ne contient pas de cartilage (entre les deux traits : le coin retiré en emporterait)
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
      if (!cp) alertes.push(`${kind} : à ${zImpose.toFixed(0)} mm du CORA, le trait sort de l'os ou la bissectrice ne traverse plus la section`);
    } else {
      cp = coupeAu(0, kind);
      if (cp && !cp.sur) {
        let trouve = null;
        for (let s = 1; s <= 0.35 * Lgr && !trouve; s += 1) { const c2 = coupeAu(versProx ? -s : s, kind); if (c2 && c2.sur) trouve = c2; }
        if (trouve) cp = trouve;
        else alertes.push(`${kind} : le trait de coupe reste à moins de ${MARGE_COUPE_CARTILAGE} mm du cartilage`);
      }
    }
    if (!cp) { osteo[kind] = null; continue; }
    const { H, plans } = cp, secK = cp.sec2;
    // Coupe hors du CORA (d1 = |z| > 0) : translation de Barksfield et Monsell 2015, T = 2·d1·tan(θ/2). Si le chirurgien a
    // fixé une tolérance T_max (opts.tMaxPct, % de la largeur de l'os à la coupe) et que T ≤ T_max : règle 3 (ACA sur la
    // charnière, rotation seule ; les axes restent parallèles mais décalés). Sinon règle 2 (ACA au CORA, translation).
    const tBarks = 2 * Math.abs(cp.z) * Math.tan(theta * RAD / 2);
    const tMax = Number.isFinite(opts.tMaxPct) && opts.tMaxPct > 0 ? opts.tMaxPct / 100 * secK.largeur : 0;
    const regle = cp.z === 0 ? 1 : tBarks <= tMax ? 3 : 2;
    const nDist = plans[plans.length - 1].n;
    const estDistal = (p) => V.dot(V.sub(p, H), nDist) > 0;
    // règle 1 : rotation autour de la charnière, sur la bissectrice transverse du CORA. Règle 2 : l'ACA reste sur cette
    // bissectrice (droite Cc + λ·c : les axes sont réalignés sans translation quel que soit λ), à la seule position qui
    // garde les faces de l'ostéotomie en contact : faces confondues (fermeture), arête de charnière posée sur la face
    // proximale (ouverture). Le fragment distal glisse alors le long de la coupe : c'est la translation de la règle 2.
    let Q = H;
    if (regle === 2) {
      const Rk = RT.aboutAxis([0, 0, 0], k, theta * RAD).R;
      const moinsI = (x) => V.sub(M3.mv(Rk, x), x);                       // (R − I)·x
      const nF = kind === 'fermeture' ? u : b;
      const den = V.dot(moinsI(c), nF);
      Q = V.add(Cc, V.mul(c, Math.abs(den) > 1e-12 ? V.dot(moinsI(V.sub(H, Cc)), nF) / den : 0));
    }
    const Tang = RT.aboutAxis(Q, k, theta * RAD);
    // dérotation, autour d'un axe que la correction garde aligné (aucun angle ni translation résiduels) :
    //   fermeture : autour de l'axe distal, AVANT la fermeture (la face distale, ⊥ à cet axe, tourne dans son plan) ;
    //   ouverture : autour de l'axe réaligné (axe proximal), APRÈS l'ouverture (l'espace d'ouverture est comblé).
    // L'angle est ajusté (méthode de la sécante) pour que la torsion mesurée après correction égale la cible.
    const surAxe = (A_, p) => V.add(A_.p, V.mul(A_.d, V.dot(V.sub(p, A_.p), A_.d)));
    let axeDer = kind === 'fermeture' ? { p: surAxe(axeDist, Cc), d: V.neg(v) } : { p: surAxe(axeProx, Cc), d: V.neg(u) };
    // radius : l'axe distal construit (depuis la surface carpienne) ne passe pas par l'os à la coupe (5 à 6 mm du milieu
    // de la section sur le chien A). Tourner autour de lui ferait glisser le fragment distal de côté à l'ostéotomie
    // (≈ 4,7 mm pour une dérotation de 43°) : les fragments ne seraient plus en face. Le fragment tourne donc autour de
    // la ligne centrale RÉELLE de l'os à la coupe (milieu de la section dans le plan qui tourne), comme le fait le
    // chirurgien, fragments en contact ; l'axe construit se décale alors un peu (translation entre les axes, signalée).
    // Règle 2 : l'axe construit est gardé, car la translation de la règle 2 est calculée pour réaligner les axes.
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
    // radius : les milieux de la diaphyse (20 à 80 %) sont REMESURÉS sur l'os corrigé, comme sur une radiographie après
    // l'opération ; déplacer les repères d'avant ne suffit pas : un repère dans le coin retiré (le 60 % du radius gauche
    // du chien A) resterait sur de l'os qui n'existe plus et fausserait l'angulation de face après correction
    const Lc = bone === 'radius' ? { ...sol.Lx, ...diaphyseCorrigee(main, plans, T, ax) } : sol.Lx;
    const post = mesurer(bone, Lc, axeProx);
    const vC = M3.mv(T.R, v);
    const Dl = secK.largeur - cp.h;                                          // charnière -> corticale d'entrée de la lame
    // os, cartilage et voisins limités à la région de la coupe (calcul rapide)
    const rayon = 3 * secK.largeur + 60;
    const dansRegion = (pts, i) => Math.abs(pts[i] - H[0]) < rayon && Math.abs(pts[i + 1] - H[1]) < rayon && Math.abs(pts[i + 2] - H[2]) < rayon;
    const proche = (pts, ref = pts) => {                     // (ref : tableau dont la position décide, même indexation)
      const out = [];
      for (let i = 0; i < pts.length; i += 3) if (dansRegion(ref, i)) out.push(pts[i], pts[i + 1], pts[i + 2]);
      return Float32Array.from(out);
    };
    const voisinsProches = obstacles.map((o_) => ({ nom: o_.nom, pts: proche(o_.pos) })).filter((x) => x.pts.length);
    // face du guide = côté d'entrée de la lame, toujours opposé à la charnière : la face du coin (convexe en fermeture,
    // concave en ouverture) si un abord usuel y donne accès et si aucun os voisin n'est sur le trajet de la lame ; sinon la
    // face accessible la plus proche, à moins de ANGLE_ENTREE_COIN_MAX (ostéotomie complète) ; sinon le coin n'est pas
    // réalisable par un abord usuel et le guide reste sur la face du coin (signalé, l'autre type de coin est recommandé)
    const faceCoin = kind === 'fermeture' ? c : V.neg(c);
    const f0Coin = V.norm(V.perp(faceCoin, u));
    const NOMS_OS = { fibula: 'la fibula', ulna: 'l\'ulna', patella: 'la rotule', fabellae: 'une fabelle' };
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
    // ligne centrale de chaque fragment (configuration planifiée), à la distance e du trait mesurée le long de l'os :
    // sur l'axe du segment où tombe le point (règle 2 : le fragment qui contient le CORA change d'axe au CORA)
    const pieds = { prox: surAxe(axeProx, H), dist: surAxe(axeDist, H) };           // pied du trait sur chaque axe
    const coraProx = surAxe(axeProx, Cc), coraDist = surAxe(axeDist, Cc);
    const zc = cp.z, sD = Math.abs(zc);
    const centreAxe = (frag, e) => {
      if (frag === 'proximal') {
        if (zc <= 0) return V.sub(pieds.prox, V.mul(u, e));                      // trait au CORA ou dans le segment proximal
        return e <= sD ? V.sub(pieds.dist, V.mul(v, e)) : V.sub(coraProx, V.mul(u, e - sD));
      }
      if (zc >= 0) return V.add(pieds.dist, V.mul(v, e));                        // trait au CORA ou dans le segment distal
      return e <= sD ? V.add(pieds.prox, V.mul(u, e)) : V.add(coraDist, V.mul(v, e - sD));
    };
    // radius : l'axe distal de planification ne suit pas l'os (courbure normale retirée, axe construit depuis la ligne
    // articulaire : à 25 mm du trait, il peut passer à 10 mm du milieu de l'os). Les broches se posent donc sur la ligne
    // centrale RÉELLE de l'os : milieu de sa section, au niveau du point de l'axe.
    const centre = bone === 'radius'
      ? (frag, e) => { const q = centreAxe(frag, e), m = diaphysisMidpoint(main.pos, main.idx, q[1]); return Number.isFinite(m.mid3[0]) ? m.mid3 : q; }
      : centreAxe;
    // zone de la plaque (option) : dans la configuration corrigée ; pour le fragment distal, ramenée avant la correction
    const plaque = INSTRUMENT.plaqueLongueur > 0 ? zonePlaque(main.pos, plans, T, centre('proximal', 0), u, face) : null;
    // bouts de l'os le long de l'axe de chaque fragment (proximal : vers −u ; distal : vers +v)
    const bouts = { proximal: Infinity, distal: -Infinity };
    for (let i = 0; i < main.pos.length; i += 3) {
      const q = [main.pos[i], main.pos[i + 1], main.pos[i + 2]];
      bouts.proximal = Math.min(bouts.proximal, V.dot(q, u)); bouts.distal = Math.max(bouts.distal, V.dot(q, v));
    }
    // vis de la plaque (option) : distances mesurées depuis le centre du trait, le long de l'os corrigé (axe proximal,
    // orienté vers le fragment proximal) ; les broches distales sont ramenées dans la configuration corrigée par T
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
    // os gardé entre les broches et les vis de la plaque (le plus petit des quatre), dans la configuration corrigée
    const degVis = visG ? Math.min(...[...pl.pp.ev, ...pl.pd.ev].map((ev) => (ev.ok && Number.isFinite(ev.degagementVis) ? ev.degagementVis : Infinity))) : null;
    const mk = (frag, pt, dir, h) => ({ fragment: frag, point: pt, dir, hauteurManchon: h });
    const brochesReduction = [
      ...pl.pp.pts.map((pt) => mk('proximal', pt, pl.pp.dir, 15)),
      ...pl.pd.pts.map((pt) => mk('distal', pt, pl.pd.dir, pl.pd.hauteurManchon)),
    ];
    // une broche représentative par fragment (format v2.1 de la prescription) ; les quatre sont dans brochesReduction
    const broches = ['proximal', 'distal'].map((fr_) => brochesReduction.find((x) => x.fragment === fr_)).filter(Boolean);
    const brochesApres = brochesReduction.map((bb) => (bb.fragment === 'distal' ? { ...bb, point: RT.apply(T, bb.point), dir: M3.mv(T.R, bb.dir) } : { ...bb }));
    const alertesK = [];
    for (const [frag, pr_] of [['proximal', pl.pp], ['distal', pl.pd]]) {
      pr_.ev.forEach((ev, i) => { if (!ev.ok) alertesK.push(`broche ${frag === 'proximal' ? 'P' : 'D'}${i + 1} : ${ev.raison}`); });
      if (!pr_.pts.length) alertesK.push(`fragment ${frag} : aucune position de broche possible`);
    }
    if (Math.abs(pl.beta) > 0) alertesK.push(`broches tournées de ${pl.beta}° autour de l'os (cartilage, os voisin${plaque ? ' ou zone de la plaque' : ''} évités)`);
    if (plaque) {
      alertesK.push(pl.pp.ok && pl.pd.ok
        ? `zone de la plaque laissée libre (${plaque.longueur} × ${plaque.largeur} mm sur la face d'appui, centrée sur le trait) : broches à ${Math.round(pl.pp.e)} et ${Math.round(pl.pd.e)} mm du trait ; la plaque se pose guide de réduction en place`
        : `zone de la plaque (${plaque.longueur} × ${plaque.largeur} mm) : pas de place pour les broches hors de la zone ; réduire la longueur de la zone ou poser la plaque après avoir retiré le guide de réduction`);
    }
    if (pl.gamma) alertesK.push(`broches inclinées de ${Math.abs(pl.gamma)}° le long de l'os (vers ${pl.gamma > 0 ? 'distal' : 'proximal'}) pour que le guide de coupe se retire en deux moitiés`);
    if (pl.retrait === false) alertesK.push('orientation des broches imposée par le cartilage ou les os voisins : les deux moitiés du guide de coupe ne peuvent pas sortir l\'une sans heurter l\'autre');
    if (pl.pd.ok && pl.pd.hauteurManchon < 15) alertesK.push(`manchons distaux raccourcis à ${pl.pd.hauteurManchon} mm (broches très inclinées : guidage moins précis)`);
    if (pl.imposeImpossible) {
      const vf = (x) => String(x).replace('.', ',');
      alertesK.push(`entraxe imposé de ${vf(pl.impose)} mm impossible (règles de sécurité${visG ? ' ou vis de la plaque' : ''}) : ${pl.pp.ok && pl.pd.ok
        ? `entraxe automatique de ${vf(pl.pp.ecart)} mm retenu pour les deux paires` : 'aucun entraxe automatique ne convient non plus (placement incomplet)'}`);
    }
    if (visG) {
      const dv = visG.distances.map((x) => x.toFixed(1).replace('.', ',')).join(', ');
      alertesK.push(pl.pp.ok && pl.pd.ok
        ? `vis de la plaque (${visG.distances.length} par fragment, à ${dv} mm du trait) : broches entre les vis, au moins ${Number.isFinite(degVis) ? degVis.toFixed(1).replace('.', ',') : '?'} mm d'os avec la vis la plus proche, même si la plaque se pose exactement sur le guide de réduction`
        : `vis de la plaque (à ${dv} mm du trait) : pas de place pour les broches entre les vis ; changer l'entraxe, la plaque ou retirer les broches avant de visser`);
    }
    for (const [nomF, pr_] of [['proximal', pl.pp], ['distal', pl.pd]]) {
      if (pr_.ok && pr_.disposition === 'transversale') alertesK.push(`fragment ${nomF} court : ses 2 broches sont côte à côte (écart ${pr_.ecart} mm)`);
      if (pr_.ok && pr_.decalage) alertesK.push(`broches du fragment ${nomF} décalées de ${Math.abs(pr_.decalage)} mm de la ligne centrale de l'os (cartilage ou os voisin évités)`);
    }
    const charniereConservee = ab.charniere && regle !== 2 && Math.abs(alpha) < DEROTATION_MIN && cp.h <= PONT_MAX + 1e-9;
    const coinMixte = kind === 'fermeture' && cp.h > PONT_MAX + 1e-9;
    const pourquoi = ab.charniere && !ab.nonUsuel ? null : bloqueePar ? `${bloqueePar} est sur le trajet de la lame` : 'hors des abords chirurgicaux usuels';
    if (ab.nonUsuel) {
      // os voisin sur le trajet de la lame : un guide sur cette face occuperait l'espace entre l'os et ce voisin (on ne
      // pourrait ni l'y glisser, ni le fixer, ni couper) : pas de guide de coupe (étape 7 : GuideImpossible)
      alertesK.push(`coin non réalisable par un abord usuel : la lame doit entrer par la face ${nomDirection(faceCoin)} (${pourquoi}) ; ${ab.voisinSurLame && bloqueePar ? `pas de guide de coupe : il occuperait l'espace entre l'os et ${bloqueePar}` : 'guide posé sur cette face (abord non usuel)'}${ab.abordProche ? ` ; l'abord ${ab.abordProche.abord} n'y entre qu'à ${Math.round(ab.abordProche.ecart)}° de la face du coin, du côté de la charnière` : ''}`);
    } else if (!ab.charniere) {
      alertesK.push(`face du coin ${nomDirection(faceCoin)} (${pourquoi}) : guide posé par l'abord ${ab.abord}, face ${nomDirection(face)} à ${Math.round(ab.ecart)}° de la face du coin, ostéotomie complète (charnière non conservée)`);
    }
    if (coinMixte) alertesK.push(`charnière à ${cp.h.toFixed(1)} mm de la corticale concave (> ${PONT_MAX} mm) : coin mixte, ostéotomie complète ; le côté concave s'ouvre de ${(2 * cp.h * Math.sin(theta * RAD / 2)).toFixed(1)} mm`);
    else if (cp.h > PONT_MAX + 1e-9) alertesK.push(`charnière à ${cp.h.toFixed(1)} mm de la corticale : pont d'os épais, il risque de casser`);
    // profondeur de coupe par fente : jusqu'à la charnière, ou complète (corticale opposée). Fermeture avec ostéotomie
    // complète et lame par la face du coin : la 1re fente traverse l'os, la 2e s'arrête à la charnière (sinon un éclat
    // d'os se détacherait entre les deux traits, côté concave)
    plans.forEach((pl_, i) => { pl_.profondeur = charniereConservee ? 'charniere' : (kind === 'fermeture' && i === 1 && ab.ecart === 0 && !ab.nonUsuel) ? 'charniere' : 'complete'; });
    const largeurFente = INSTRUMENT.lame + INSTRUMENT.jeuFente;
    if (kind === 'fermeture' && 2 * Dl * Math.tan(theta * RAD / 2) - largeurFente < 1.5) {
      alertesK.push(`coin de fermeture trop fin (base ≈ ${(2 * Dl * Math.tan(theta * RAD / 2)).toFixed(1)} mm) : les deux fentes du guide se touchent presque ; préférer le coin d'ouverture`);
    }
    const trans = V.dist(RT.apply(Tang, H), H);
    if (regle === 3) alertesK.push(`règle 3 de Paley : coupe à ${Math.abs(cp.z).toFixed(0)} mm du CORA, T = 2·d1·tan(θ/2) = ${tBarks.toFixed(1)} mm ≤ T_max = ${tMax.toFixed(1)} mm : rotation à la charnière, sans translation ; les axes restent parallèles mais décalés`);
    if (regle === 2) alertesK.push(`règle 2 de Paley : coupe à ${Math.abs(cp.z).toFixed(0)} mm ${cp.z < 0 ? 'au-dessus' : 'au-dessous'} du CORA${zImpose === null ? ' (hors du cartilage)' : ' (niveau choisi)'}, translation de ${trans.toFixed(1)} mm à l'ostéotomie`);
    // radius : l'ulna n'est pas coupée par ce plan (simple obstacle) ; elle a son propre guide (2e os, étape 14)
    if (bone === 'radius' && pos.ulna) alertesK.push('ulna intacte dans ce plan (obstacle pour la lame, le guide et les broches) : la couper avec son propre guide (2e os, étape 14) avant la correction, sinon elle l\'empêche');
    if (trans > 0.5 * secK.largeur) alertesK.push(`translation à l'ostéotomie de ${trans.toFixed(1)} mm (${Math.round(100 * trans / secK.largeur)} % de la largeur de l'os) : contact osseux insuffisant`);
    if (zImpose !== null && !cp.sur) alertesK.push(`trait de coupe à ${Number.isFinite(cp.dCart) ? cp.dCart.toFixed(1) : '?'} mm du cartilage (minimum ${MARGE_COUPE_CARTILAGE} mm)${cp.dansCoin ? ' ; le coin retiré emporterait du cartilage' : ''}`);
    const contraintes = contraintesCoupe({ bone, L, ax, kind, cp, regle, translation: trans, largeur: secK.largeur, croissance: !!opts.croissance, abord: ab.abord, nonUsuel: ab.nonUsuel });
    osteo[kind] = {
      kind, regle, decalageCoupe: Math.abs(cp.z), z: cp.z, translationOsteo: trans, tBarksfield: tBarks, tMax, aca: Q, centreCoupe: cp.Pc,
      abord: ab.abord, charniereConservee, faceCoin, raisonAbord: pourquoi,
      faisable: ab.faisable, abordNonUsuel: !!ab.nonUsuel, ecartFace: ab.ecart, voisinSurLame: bloqueePar,
      angleFaceCharniere: V.angle(V.norm(V.perp(face, u)), V.norm(V.perp(V.neg(faceCoin), u))),
      h: cp.h, hMax: cp.hMax, coinMixte, ouvertureCharniere: !charniereConservee && kind === 'fermeture' ? 2 * cp.h * Math.sin(theta * RAD / 2) : 0,
      dCart: cp.dCart, contraintes,
      charniere: H, plans, T, Tang, k, corr: theta, face, broches, brochesReduction, brochesApres,
      // trait de scie (mm) : en fermeture, chaque coupe enlève l'épaisseur de la lame, centrée sur son plan ; une fois
      // le coin refermé, le fragment distal avance encore de cette épaisseur le long de la normale au 1er plan (même
      // compensation que transformation_reelle de l'étape 7 : os, broches et guide de réduction coïncident)
      traitScie: kind === 'fermeture' && plans.length === 2 ? INSTRUMENT.lame : 0,
      plaque,
      placementBroches: { beta: pl.beta, eProx: pl.pp.e, eDist: pl.pd.e, ecartProx: pl.pp.ecart, ecartDist: pl.pd.ecart,
        dispositionProx: pl.pp.disposition, dispositionDist: pl.pd.disposition, decalageProx: pl.pp.decalage, decalageDist: pl.pd.decalage,
        retraitLibre: pl.retrait !== false, gamma: pl.gamma || 0,
        entraxeMode: pl.mode || 'automatique', entraxe: pl.pp.ecart, entraxeImpose: pl.impose ?? null, imposeImpossible: !!pl.imposeImpossible,
        degagementVis: degVis !== null && Number.isFinite(degVis) ? degVis : null,
        ok: !!(pl.pp.ok && pl.pd.ok) },
      visPlaque: visG ? { ...vp, centreTrait: c0Trait, axeProximal: axeVersProx } : null,
      alertes: alertesK, sectionCoupe: secK,
      derotation: alpha, axeDerotation: axeDer, torsionApres: mesuresTorsion(bone, Lc).torsion3D, torsionApresAngle: torApresAngle, torsionCible: torCible,
      angleBroches: V.angle(broches[0].dir, broches[broches.length - 1].dir),
      d: V.dot(V.sub(H, C), c),                                          // charnière -> CORA, + vers le convexe
      D: Dl,
      base: kind === 'fermeture' ? 2 * Dl * Math.tan(theta * RAD / 2) : 2 * Dl * Math.sin(theta * RAD / 2),
      angleCoupes: plans.length === 2 ? V.angle(plans[0].n, plans[1].n) : 0,
      inclinaisonCoupes: plans.map((pl_) => V.angle(pl_.n, u)),            // par rapport à la perpendiculaire à l'axe proximal
      post, Lc,
      residuel: V.angle(u, vC),                                           // angle restant entre les axes
      decalage: V.distLine(RT.apply(T, axeDist.p), axeProx.p, u),         // translation restante (mm)
      dLongueur: post.longueur - normal.longueur,                         // + allongement, − raccourcissement (/ référence)
      deltaOperation: post.longueur - pre.longueur,                       // changement de longueur dû à l'ostéotomie
      distanceApex: D && D.A ? V.dot(V.sub(H, D.A), c) : null,
    };
  }
  const recommandation = recommanderCoin(osteo, opts);

  // 7) validation : comparaison à la vérité terrain (seulement si une déformité connue a été imposée). F et S « vrais »
  // = angles projetés entre l'axe sain et ce même axe tourné par la déformité (si l'axe n'est pas exactement vertical,
  // ils diffèrent un peu des valeurs nominales imposées : c'est un effet de projection, pas une erreur de la méthode).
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
      apexBissectrice: Math.abs(V.dot(V.sub(D.A, C), b)),                 // distance de l'apex au plan bissecteur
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
    optionsStrategie: { decalageCoupe: zImpose, tMaxPct: opts.tMaxPct ?? null, charniere: opts.charniere ?? null, croissance: !!opts.croissance, inegaliteLongueur: opts.inegaliteLongueur ?? null },
    voisins: voisinsPos, articulaire: masque, alertesPlanif: alertes,
  };
}

// --------------------------------------------- prescription pour le guide de coupe --
// Même format que la v2 (Planificateur_CORA_3Dv2, schema v2.1) : le script etape4_guide.py de la v2 peut
// construire le guide imprimable à partir de ce fichier et du STL de l'os (déformé ou segmenté).
// Coordonnées : repère du maillage exporté (X latéral, Y proximal, Z caudal ; un membre gauche y est mis en miroir
// pour être traité comme un droit), en mm. Os segmenté : « repere_scanner » donne la matrice pour revenir aux
// coordonnées du scanner. Signes v2 : frontal + = varus, sagittal + = procurvatum.
export const nomFichierOs = (P) => (P.reel ? `${P.bone}_${P.D ? 'deforme_test' : 'segmente'}.stl` : `${P.bone}_deforme.stl`);
// Os segmenté : série, côté, miroir et matrice os -> scanner (inverse de scanner_vers_os) : p_scanner = M · [p_os, 1]
function blocOsSegmente(R) {
  const r = (x, d = 4) => +x.toFixed(d);
  const M = R.repere.scanner_vers_os, A = [M[0].slice(0, 3), M[1].slice(0, 3), M[2].slice(0, 3)], t = [M[0][3], M[1][3], M[2][3]];
  const det = A[0][0] * (A[1][1] * A[2][2] - A[1][2] * A[2][1]) - A[0][1] * (A[1][0] * A[2][2] - A[1][2] * A[2][0]) + A[0][2] * (A[1][0] * A[2][1] - A[1][1] * A[2][0]);
  const At = [[A[0][0], A[1][0], A[2][0]], [A[0][1], A[1][1], A[2][1]], [A[0][2], A[1][2], A[2][2]]];   // orthogonale : inverse = transposée
  const ti = At.map((row) => -(row[0] * t[0] + row[1] * t[1] + row[2] * t[2]));
  return {
    serie: R.serie, fichier_stl_scanner: R.fichier_stl, systeme_scanner: R.systeme, cote_anatomique: R.cote,
    miroir: !!R.miroir, reperes_detectes: 'etape6_reperes.py (repères automatiques)',
    repere_scanner: { os_vers_scanner: [...At.map((row, i) => [...row.map((x) => r(x, 6)), r(ti[i], 4)]), [0, 0, 0, 1]], determinant: r(det, 3) },
  };
}
// extra.parametresGuide : dimensions du guide générique choisies dans l'interface (etape7_guide.py les lit dans
// « parametres_guide » ; une dimension absente garde sa valeur par défaut de parametres.py).
export function prescription(P, kind, extra = {}) {
  const O = P.osteo[kind];
  if (!O) throw new Error('pas d\'ostéotomie au CORA possible pour ce cas');
  const r = (x, d = 4) => +x.toFixed(d);
  const p3 = (p) => p.map((x) => r(x));
  const R = P.reel;
  const out = {
    schema_version: 'v2.2',
    generateur: R ? 'CT-CORA3D (PMD2, ECAM), os segmenté sur CT' + (P.D ? ', déformité de test simulée' : '') : 'CORA 3D (PMD2, ECAM), modèle synthétique',
    os: P.bone, cote: 'droit', unites: 'mm',
    fichier_maillage: nomFichierOs(P),
    repere: R && R.miroir ? 'X latéral, Y proximal, Z caudal (repère du maillage ; membre gauche mis en miroir)' : 'X latéral, Y proximal, Z caudal (repère du maillage)',
    deformite: {
      theta_deg: r(P.theta), frontal_deg: r(-P.Fm), sagittal_deg: r(P.Sm), phi_deg: r(P.phi),
      torsion_mesuree_deg: R && R.torsion_deg != null ? r(R.torsion_deg, 2) : 0, ecart_axes_mm: r(P.cc.delta), cora: p3(P.cora),
    },
    reference: P.reference === 'normales' ? { type: 'valeurs normales (méthode de Paley)', valeurs: Object.fromEntries(Object.entries(P.mesures.normal).filter(([k]) => k !== 'longueur').map(([k, x]) => [k, r(x, 2)])) }
      : { type: R ? 'os avant la déformité de test (membre controlatéral idéal)' : 'os sain du modèle (membre controlatéral)' },
    strategie: { type_coin: kind, regle_paley: O.regle, torsion: Math.abs(O.derotation) >= DEROTATION_MIN ? `corrigée : dérotation de ${r(O.derotation, 1)}°` : 'non corrigée',
      decalage_coupe_mm: O.decalageCoupe, decalage_coupe_signe_mm: r(O.z ?? 0, 2), translation_osteotomie_mm: r(O.translationOsteo, 2), translation_barksfield_mm: r(O.tBarksfield || 0, 2), t_max_mm: r(O.tMax || 0, 2),
      abord: O.abord, face_du_coin: p3(O.faceCoin || O.face),
      abord_non_usuel: !!O.abordNonUsuel, faisable_abord_usuel: O.faisable !== false, ecart_face_coin_deg: r(O.ecartFace || 0, 1),
      // os voisin sur le trajet de la lame par la face du coin (« la fibula »…) : l'étape 7 ne construit alors pas de guide
      voisin_sur_lame: O.abordNonUsuel ? (O.voisinSurLame || null) : null,
      charniere_profondeur_mm: r(O.h ?? CHARNIERE_RETRAIT, 2), coin_mixte: !!O.coinMixte,
      configuration_broches: '2+2',
      // radius : compromis équilibré entre angle articulaire et angle entre les axes (cibles décalées, en degrés)
      compromis_radius: P.equilibre && (P.equilibre.dF || P.equilibre.dS) ? { decalage_cible_LDRA_deg: P.equilibre.dF, decalage_cible_CdDRA_deg: P.equilibre.dS, pire_ecart_avant_sd: P.equilibre.avant, pire_ecart_apres_sd: P.equilibre.apres } : null,
      recommandation: P.recommandation ? { type_coin: P.recommandation.kind, critere_decisif: P.recommandation.decisif } : null,
      osteotomie_complete: O.charniereConservee === undefined ? O.regle === 2 || Math.abs(O.derotation) >= DEROTATION_MIN : !O.charniereConservee },
    charniere: { point: p3(O.charniere), direction: p3(P.bis.n), d_mm: r(O.d), marge_mm: r(O.h ?? CHARNIERE_RETRAIT, 2),
      axe_correction_point: p3(O.aca || O.charniere) },                  // règle 2 : ACA sur la bissectrice du CORA
    // profondeur de chaque fente : 'charniere' (la lame s'arrête à la charnière) ou 'complete' (jusqu'à la corticale opposée)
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
    // système de réduction (CT-CORA3D) : 4 broches (2 par fragment) forées à travers le guide de coupe ; après la
    // correction planifiée, elles sont toutes parallèles et le guide de réduction s'enfile dessus. Il bloque 5 degrés
    // de liberté de chaque fragment ; le 6e (glissement le long des broches) est tenu par le contact des manchons sur
    // l'os et la fixation provisoire.
    broches_reduction: O.brochesReduction.map((bb) => ({ fragment: bb.fragment, point_axe: p3(bb.point), direction: p3(V.norm(bb.dir)), diametre_mm: INSTRUMENT.broche,
      hauteur_manchon_mm: bb.hauteurManchon || 15 })),
    placement_broches: { rotation_deg: O.placementBroches.beta, inclinaison_deg: O.placementBroches.gamma || 0, distance_coupe_mm: [r(O.placementBroches.eProx, 1), r(O.placementBroches.eDist, 1)],
      disposition: [O.placementBroches.dispositionProx, O.placementBroches.dispositionDist], ecart_mm: [O.placementBroches.ecartProx, O.placementBroches.ecartDist],
      // entraxe : 'automatique' (optimisé) ou 'imposé' (valeur du chirurgien) ; toujours le même pour les deux paires
      entraxe_mode: O.placementBroches.entraxeMode || 'automatique', entraxe_impose_mm: O.placementBroches.entraxeImpose ?? null,
      entraxe_impose_impossible: !!O.placementBroches.imposeImpossible,
      degagement_vis_mm: O.placementBroches.degagementVis === null || O.placementBroches.degagementVis === undefined ? null : r(O.placementBroches.degagementVis, 2),
      contraintes_respectees: O.placementBroches.ok },
    // vis de la plaque du chirurgien (option) : distances au trait le long de l'os corrigé, de chaque côté ; l'étape 7
    // contrôle sur le guide construit que chaque broche garde au moins marge_mm d'os avec chaque vis
    vis_plaque: O.visPlaque ? { par_fragment: O.visPlaque.distances.length, pas_mm: O.visPlaque.pas, espace_central_mm: O.visPlaque.espaceCentral,
      diametre_mm: O.visPlaque.diametre, marge_mm: O.visPlaque.marge, distances_coupe_mm: O.visPlaque.distances.map((x) => r(x, 2)),
      centre_trait: p3(O.visPlaque.centreTrait), axe_proximal: p3(V.norm(O.visPlaque.axeProximal)) } : null,
    guide_reduction: { broches_apres_correction: O.brochesApres.map((bb) => ({ fragment: bb.fragment, point_axe: p3(bb.point), direction: p3(V.norm(bb.dir)) })) },
    // zone laissée libre pour la plaque (option) : pavé dans la configuration corrigée ; l'étape 7 fait passer la barre du
    // guide de réduction au-dessus (la plaque se glisse de côté dessous et se visse, guide en place)
    plaque: O.plaque ? { longueur_mm: r(O.plaque.longueur, 1), largeur_mm: r(O.plaque.largeur, 1), epaisseur_mm: r(O.plaque.epaisseur, 1),
      hauteur_os_mm: r(O.plaque.hauteurOs, 2), centre: p3(O.plaque.centre), axes: O.plaque.axes.map((x) => p3(V.norm(x))), demi_mm: O.plaque.demi.map((x) => r(x, 3)),
      broches_hors_zone: !!O.placementBroches.ok } : null,
    torsion: {
      definition: P.bone === 'radius' ? 'tête radiale → surface carpienne (scanner ; normale : Kroner 2017)' : P.torsion.publiee ? 'publiée (Al Aiyan 2021 / Brühschwein 2023)' : 'CORA 3D (modèle synthétique)',
      avant_deg: r(P.torsion.avant, 2), apres_correction_angulaire_deg: r(O.torsionApresAngle, 2), cible_deg: r(O.torsionCible, 2),
      apres_deg: r(O.torsionApres, 2), derotation_deg: r(O.derotation, 2), normale: { moyenne_deg: P.torsion.normale.m, seuils_deg: P.torsion.normale.seuils, source: P.torsion.normale.src },
      convention: P.bone === 'femur' ? 'antéversion : + = col vers crânial' : '− = interne, + = externe (Longo 2022)',
    },
    guide: { face_appui: p3(O.face), axe_os: p3(P.axeProx.d), axe_distal: p3(P.axeDist.d), centre_section: p3(O.centreCoupe || P.coraC) },
    contraintes_coupe: (O.contraintes || []).map((x) => ({ niveau: x.niveau, id: x.id, texte: x.texte })),
    prevision: { angle_residuel_deg: r(O.residuel, 6), translation_residuelle_mm: r(O.decalage, 6) },
    alertes: [...(P.anomalies.length ? [] : (R && !P.D ? ['angles articulaires dans les normes : correction non indiquée (démonstration de la méthode)'] : [])), ...(O.alertes || []), ...(P.alertesPlanif || [])],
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

// ------------------------------------------------------------ 2e os : l'ulna --
// Choix de Dorian (25/11/2026) : le plan du radius ne coupe pas l'ulna (elle reste intacte, simple obstacle pour la lame,
// le guide et les broches) ; l'ulna a ensuite son PROPRE guide de coupe. Son niveau de coupe se choisit (z, mm le long de
// l'ulna depuis le niveau du 1er trait du radius) ; c'est une ostéotomie simple (un trait complet, perpendiculaire à
// l'ulna) et son bout distal SUIT le fragment distal du radius (même déplacement : correction réelle du radius, trait de
// scie compris), puisque les deux os sont liés au carpe. L'ulna n'a pas de CORA propre (pas de lignes articulaires) :
// le 1er os est toujours le radius.
export const ULNA_NIVEAU_MAX = 25;          // mm de part et d'autre du niveau de la coupe du radius
// opts.niveau : niveau choisi (mm) ; null ou absent : AUTOMATIQUE, le niveau le plus proche de celui du radius (0, ∓ 2,
// ± 2… mm) où les deux broches trouvent leur place hors des extrémités articulaires et du radius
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
  throw erreur || new Error('aucun niveau de coupe de l\'ulna possible');
}
function planifierUlnaA(model, P, kind, niveauDemande) {
  if (P.bone !== 'radius' || !P.pos.ulna || !model.bones.ulna) throw new Error('pas d\'ulna segmentée avec ce radius');
  const O = P.osteo[kind];
  if (!O) throw new Error('pas de correction du radius pour ce type de coin');
  const L = P.L, A0 = L.uln_prox_center, A1 = L.uln_styloid;
  if (!A0 || !A1) throw new Error('repères de l\'ulna absents (centre proximal, styloïde)');
  const pos = P.pos.ulna, idx = model.bones.ulna.idx, longueur = V.dist(A0, A1);
  const niveau = clamp(Number(niveauDemande) || 0, -ULNA_NIVEAU_MAX, ULNA_NIVEAU_MAX);
  // correction réelle du radius (trait de scie compris, comme l'affichage et l'étape 7) : l'ulna distale la suit
  const n1 = V.norm(O.plans[0].n);
  const Treel = { R: O.T.R, t: V.sub(O.T.t, V.mul(n1, O.traitScie || 0)) };
  // axe de l'ulna au niveau de la coupe : milieux des sections à ± 8 mm (l'ulna est courbe)
  let d = V.norm(V.sub(A1, A0));
  const tR = V.dot(V.sub(O.plans[0].p, A0), n1) / V.dot(d, n1);           // le 1er trait du radius coupe l'axe de l'ulna
  let P0 = V.add(A0, V.mul(d, tR + niveau));
  const ref = V.norm(V.perp(P.bis.c, d));
  for (let it = 0; it < 2; it++) {
    const a = milieuSection(pos, idx, V.sub(P0, V.mul(d, 8)), d, ref, 15), b = milieuSection(pos, idx, V.add(P0, V.mul(d, 8)), d, ref, 15);
    if (a && b) d = V.norm(V.sub(b, a));
  }
  const fraction = (tR + niveau) / longueur;
  if (fraction < 0.15 || fraction > 0.88) throw new Error(`coupe de l'ulna à ${Math.round(100 * fraction)} % de sa longueur : trop près d'une extrémité (articulation)`);
  const sec = sectionUlna(pos, idx, P0, d, ref, 15);
  if (!sec) throw new Error('à ce niveau, le plan de coupe ne traverse pas l\'ulna');
  const C = sec.centre, largeur = Math.max(sec.l1, sec.l2);
  // face d'appui (entrée de la lame et des broches) : à l'opposé du radius (abord caudo-latéral de l'ulna), pour laisser
  // libre l'espace entre les deux os
  const Cr = milieuSection(P.main.pos, P.main.idx, C, d, ref, 30) || C;
  const face = V.norm(V.perp(V.sub(C, Cr), d));
  const plans = [{ p: C, n: d, profondeur: 'complete' }];
  // obstacles : le radius planifié et ses broches (forées avant la coupe de l'ulna et laissées en place pour le guide de
  // réduction du radius), en nuages de points
  const rayon = largeur + 45;
  const proche = (pts) => {
    const out = [];
    for (let i = 0; i < pts.length; i += 3) if (Math.abs(pts[i] - C[0]) < rayon && Math.abs(pts[i + 1] - C[1]) < rayon && Math.abs(pts[i + 2] - C[2]) < rayon) out.push(pts[i], pts[i + 1], pts[i + 2]);
    return Float32Array.from(out);
  };
  const brochesRadius = (O.brochesReduction || O.broches).map((bb) => ({ a: V.sub(bb.point, V.mul(V.norm(bb.dir), 25)), b: V.add(bb.point, V.mul(V.norm(bb.dir), 15)) }));
  // surface des broches du radius (rayon de la broche + 0,2 mm, comme les cylindres envoyés à l'étape 7), tous les 0,5 mm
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
  // extrémités articulaires de l'ulna (pas de carte du cartilage pour elle) : les 10 mm de chaque bout le long de l'axe
  // (DISTANCE_MIN_ARTICULATION_MM de l'étape 7) sont traités comme du cartilage par le placement des broches
  let sMin = Infinity, sMax = -Infinity;
  for (let i = 0; i < pos.length; i += 3) { const s = (pos[i] - C[0]) * d[0] + (pos[i + 1] - C[1]) * d[1] + (pos[i + 2] - C[2]) * d[2]; sMin = Math.min(sMin, s); sMax = Math.max(sMax, s); }
  const bouts = [];
  for (let i = 0; i < pos.length; i += 3) {
    const s = (pos[i] - C[0]) * d[0] + (pos[i + 1] - C[1]) * d[1] + (pos[i + 2] - C[2]) * d[2];
    if (s < sMin + 10 || s > sMax - 10) bouts.push(pos[i], pos[i + 1], pos[i + 2]);
  }
  if (sMax < 10 + 8 || -sMin < 10 + 8) throw new Error(`coupe de l'ulna à ${Math.round(Math.min(sMax, -sMin))} mm d'une extrémité : pas de place pour une broche hors de l'articulation`);
  const sections = plans.map((pl_) => sectionPoints(pos, idx, pl_.p, pl_.n));
  const tours = toursFente(plans, face, pos, idx, largeur, sections);
  const centre = (frag, e) => {
    const q = V.add(C, V.mul(d, frag === 'proximal' ? -e : e));
    return milieuSection(pos, idx, q, d, ref, 15) || q;
  };
  // broches de l'ulna : 2 par fragment, parallèles (pas de guide de réduction de l'ulna : elle suit le radius, que son
  // guide de réduction tient) ; elles ne servent qu'à fixer le guide de coupe de l'ulna
  const pl = placerBroches({ u: d, v: d, face, Tinv: RT.I(), largeur, centre, tours, plansProx: plans, plansDist: plans, tousPlans: plans,
    ctx: { osPos: proche(pos), osNrm: proche(nrm), art: Float32Array.from(bouts), voisins: [proche(P.main.pos), Float32Array.from(ptsBroches)], demiLargeur: largeur / 2 } });
  const broches = [];
  for (const pt of pl?.pp?.pts || []) broches.push({ fragment: 'proximal', point: pt, dir: pl.pp.dir, hauteurManchon: 15 });
  for (const pt of pl?.pd?.pts || []) broches.push({ fragment: 'distal', point: pt, dir: pl.pd.dir, hauteurManchon: pl.pd.hauteurManchon });
  const alertes = [];
  for (const [frag, pr_] of [['proximal', pl?.pp], ['distal', pl?.pd]]) {
    if (!pr_?.ok) alertes.push(`broches du fragment ${frag} de l'ulna : ${pr_?.ev?.find((x) => !x.ok)?.raison || 'aucune position possible'}`);
  }
  if (pl && Math.abs(pl.beta) > 0) alertes.push(`broches de l'ulna tournées de ${pl.beta}° autour de l'os (radius ou ses broches évités)`);
  // écart entre les deux bouts de l'ulna après la correction (l'ulna distale suit le radius) : attendu, à signaler
  const CdApres = RT.apply(Treel, V.add(C, V.mul(d, 0)));
  return { niveau, fraction, d, centre: C, largeur, sec, face, plans, broches, bouts: Float32Array.from(bouts), distanceBouts: [-sMin, sMax], ok: !!(pl?.pp?.ok && pl?.pd?.ok), beta: pl?.beta || 0,
    eProx: pl?.pp?.e, eDist: pl?.pd?.e, Treel, brochesRadius, ecartApres: V.dist(CdApres, C), alertes };
}
// broches du radius (segments { a, b }) en cylindres fermés (rayon de la broche + 0,2 mm), pour l'étape 7 : le guide de
// l'ulna doit les éviter (elles restent en place jusqu'au guide de réduction du radius)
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
      idx.push(o + k, o + n + k2, o + n + k, o + k, o + k2, o + n + k2);     // flanc (normales vers l'extérieur)
      idx.push(ca, o + k2, o + k, cb, o + n + k, o + n + k2);                 // couvercles
    }
  }
  return { pos: Float32Array.from(pos), idx: Uint32Array.from(idx) };
}
// section de l'ulna par le plan (p0, d) : milieu et étendues (dans l'axe ref et sa perpendiculaire), à moins de rayon mm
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
// Prescription du guide de l'ulna pour l'étape 7 (type « section » : un trait complet, pas de coin)
export function prescriptionUlna(P, kind, U, extra = {}) {
  const O = P.osteo[kind], R = P.reel;
  const r = (x, dd = 4) => +x.toFixed(dd), p3 = (p) => p.map((x) => r(x));
  const hh = V.norm(V.cross(U.d, U.face));                                  // direction de la fente (⊥ face, ⊥ ulna)
  const out = {
    schema_version: 'v2.2',
    generateur: 'CT-CORA3D (PMD2, ECAM), os segmenté sur CT : 2e os (ulna), suit la correction du radius',
    os: 'ulna', cote: 'droit', unites: 'mm',
    fichier_maillage: nomFichierOs(P).replace(/radius/, 'ulna'),
    repere: R && R.miroir ? 'X latéral, Y proximal, Z caudal (repère du maillage ; membre gauche mis en miroir)' : 'X latéral, Y proximal, Z caudal (repère du maillage)',
    deformite: { theta_deg: r(P.theta), suit: 'radius' },
    strategie: { type_coin: 'section', regle_paley: null, abord: 'caudo-latéral', abord_non_usuel: false, faisable_abord_usuel: true,
      voisin_sur_lame: null, charniere_profondeur_mm: 0, coin_mixte: false, configuration_broches: '2+2', osteotomie_complete: true,
      suit_os: 'radius', type_coin_premier_os: kind, niveau_coupe_mm: r(U.niveau, 1), niveau_coupe_fraction: r(U.fraction, 3) },
    charniere: { point: p3(U.centre), direction: p3(hh), d_mm: 0, marge_mm: 0, axe_correction_point: p3(U.centre) },
    plans_coupe: U.plans.map((pl) => ({ point: p3(pl.p), normale: p3(V.norm(pl.n)), profondeur: 'complete' })),
    // déplacement du bout distal de l'ulna : celui du fragment distal du radius (correction réelle, trait de scie compris)
    correction: { angle_deg: 0, derotation_deg: 0, T_4x4: RT.toRows4(U.Treel).map((l) => l.map((x) => r(x, 6))), suit: 'fragment distal du radius' },
    broches: U.broches.map((bb) => ({ fragment: bb.fragment, point_axe: p3(bb.point), direction: p3(V.norm(bb.dir)), diametre_mm: INSTRUMENT.broche })),
    broches_reduction: U.broches.map((bb) => ({ fragment: bb.fragment, point_axe: p3(bb.point), direction: p3(V.norm(bb.dir)), diametre_mm: INSTRUMENT.broche, hauteur_manchon_mm: bb.hauteurManchon || 15 })),
    placement_broches: { rotation_deg: U.beta, inclinaison_deg: 0, distance_coupe_mm: [r(U.eProx || 0, 1), r(U.eDist || 0, 1)], contraintes_respectees: U.ok },
    guide: { face_appui: p3(U.face), axe_os: p3(U.d), axe_distal: p3(U.d), centre_section: p3(U.centre) },
    // pas de guide de réduction de l'ulna : elle suit le radius, que le guide de réduction du radius tient
    guide_reduction: false,
    // 1er os : l'étape 7 le corrige avec SES plans et sa correction (contrôles et aperçu après correction)
    premier_os: { os: 'radius', type_coin: kind, plans_coupe: O.plans.map((pl) => ({ point: p3(pl.p), normale: p3(V.norm(pl.n)) })),
      T_4x4: RT.toRows4(U.Treel).map((l) => l.map((x) => r(x, 6))) },
    prevision: { ecart_bouts_ulna_mm: r(U.ecartApres, 1) },
    alertes: [...U.alertes],
  };
  if (R) out.os_segmente = blocOsSegmente(R);
  if (extra.parametresGuide && Object.keys(extra.parametresGuide).length) out.parametres_guide = { ...extra.parametresGuide };
  return out;
}

// ------------------------------------------------------------ la torsion --
// « Laboratoire » : on tord l'os SAIN de τ autour de son axe long (segment distal tourné, transition
// progressive au milieu de la diaphyse), puis on pose tout l'os de travers de ρ sur la table (rotation de
// positionnement). On compare ce que voit une radiographie crânio-caudale (projection sur X, Y) et ce que
// mesure le scanner (angle entre deux axes transverses, en 3D).
// Convention (membre droit) : τ > 0 = torsion EXTERNE du segment distal (sa face crâniale tourne vers latéral),
// c'est-à-dire une rotation négative autour de +Y.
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
// Axes transverses utilisés pour mesurer la torsion (paires de repères, de médial à latéral).
// CORA 3D (modèle synthétique) : axe du col au ras de la tête, axe bimalléolaire.
export const AXES_TORSION = {
  femur: { prox: ['head_center', 'neck_base'], dist: ['cond_med_caud', 'cond_lat_caud'], nomProx: 'axe du col fémoral', nomDist: 'axe condylaire caudal' },
  tibia: { prox: ['caud_med', 'caud_lat'], dist: ['mall_med', 'mall_lat'], nomProx: 'axe condylaire caudal du tibia', nomDist: 'axe bimalléolaire' },
  radius: { prox: ['caud_med', 'caud_lat'], dist: ['mall_med', 'mall_lat'], nomProx: 'axe médio-latéral de la tête radiale', nomDist: 'axe des processus styloïdes' },
  humerus: { prox: ['caud_med', 'caud_lat'], dist: ['mall_med', 'mall_lat'], nomProx: 'axe des tubercules (mineur -> majeur)', nomDist: 'axe des épicondyles' },
};
// Définitions publiées (scanner), utilisées dès que les repères existent (os segmenté) :
//   fémur : Al Aiyan 2021 — axe de la diaphyse, axe du col = centre de la tête → base du col au niveau du petit
//           trochanter, ligne condylaire caudale ; + = antéversion (col dirigé vers crânial) ;
//   tibia : Brühschwein 2023 — axe long par les centres de la diaphyse, ligne condylaire caudale et axe antécochléaire ;
//           − = interne, + = externe (Méthodes de Longo 2022 ; le résumé de cet article inverse les deux mots).
export const AXES_TORSION_PUBLIES = {
  femur: { prox: ['head_center', 'neck_base_lt'], dist: ['cond_med_caud', 'cond_lat_caud'], long: ['fem_axe_13', 'fem_axe_12'], nomProx: 'axe du col (base au petit trochanter)', nomDist: 'ligne condylaire caudale' },
  tibia: { prox: ['caud_med', 'caud_lat'], dist: ['ant_med', 'ant_lat'], long: ['tib_shaft_prox', 'tib_shaft_dist'], nomProx: 'ligne condylaire caudale', nomDist: 'axe antécochléaire' },
  // radius (etape6_reperes.py, même définition) : axe médio-latéral de la tête radiale (perpendiculaire à la direction
  // radius → ulna au col) → grand axe de la surface carpienne, autour de l'axe mécanique
  radius: { prox: ['rad_prox_ml_med', 'rad_prox_ml_lat'], dist: ['rad_dist_ml_med', 'rad_dist_ml_lat'], long: ['eminence', 'distal_center'], nomProx: 'axe médio-latéral de la tête radiale', nomDist: 'grand axe de la surface carpienne' },
  humerus: { prox: ['hum_prox_ml_med', 'hum_prox_ml_lat'], dist: ['hum_epi_med', 'hum_epi_lat'], long: ['eminence', 'distal_center'], nomProx: 'axe des tubercules (mineur -> majeur)', nomDist: 'axe des épicondyles' },
};
// humérus : torsion (axe des tubercules -> axe des épicondyles) de l'humérus sain du modèle fictif (mesurée, en °)
export const TORSION_HUMERUS_SAIN = 22.2;
export const TORSION_NORMALE = {
  femur: { m: 31, sd: 5, seuils: [20, 35], nom: 'antéversion fémorale', src: 'Al Aiyan et al. 2021 (CT) ; seuils de Longo et al. 2022' },
  tibia: { m: -4, sd: null, seuils: [-10, 2], nom: 'torsion tibiale', src: 'Brühschwein et al. 2023 (3D-CT) ; seuils de Longo et al. 2022 (Méthodes)' },
  humerus: { m: TORSION_HUMERUS_SAIN, sd: 6, seuils: [TORSION_HUMERUS_SAIN - 12, TORSION_HUMERUS_SAIN + 12], nom: 'torsion humérale', src: 'pas de valeur publiée retenue : humérus sain du modèle fictif, ± 12°' },
  radius: { m: 3.6, sd: 6.4, seuils: [3.6 - 2 * 6.4, 3.6 + 2 * 6.4], nom: 'torsion radiale', src: 'Kroner et al. 2017 (CT, chiens moyens à grands sains : 3,6 ± 6,4°) ; Shih-Tzu 20,9 ± 3,0° (Jeong et al. 2020)' },
};
export const axesTorsion = (bone, L) => (AXES_TORSION_PUBLIES[bone][bone === 'femur' ? 'prox' : 'dist'].every((k) => L[k]) && AXES_TORSION_PUBLIES[bone].long.every((k) => L[k])
  ? { ...AXES_TORSION_PUBLIES[bone], publiee: true } : { ...AXES_TORSION[bone], publiee: false });
// angle signé (°) de a vers b autour de l'axe (règle de la main droite), après projection sur le plan ⊥ axe
const angleAutour = (a, b, axe) => { const pa = V.perp(a, axe), pb = V.perp(b, axe); return Math.atan2(V.dot(V.cross(pa, pb), axe), V.dot(pa, pb)) * DEG; };
// Mesures sur un os (repères L) : torsion 3D (scanner) et grandeurs lues sur la radiographie crânio-caudale.
export function mesuresTorsion(bone, L) {
  const A = axesTorsion(bone, L);
  const long = A.long
    ? V.norm(V.sub(L[A.long[0]], L[A.long[1]]))
    : bone === 'femur' ? V.norm(V.sub(L.head_center, V.mid(L.cond_med_dist, L.cond_lat_dist))) : V.norm(V.sub(L.eminence, L.distal_center));
  const tp = V.perp(V.sub(L[A.prox[1]], L[A.prox[0]]), long), td = V.perp(V.sub(L[A.dist[1]], L[A.dist[0]]), long);
  // fémur : angle d'antéversion (≈ +31° sain ; < 20° = torsion externe) ; tibia : − interne, + externe (Longo 2022)
  const torsion3D = bone === 'femur' ? angleAutour(tp, td, long) : -angleAutour(tp, td, long);
  const lx = (a, b) => Math.abs(L[b][0] - L[a][0]);
  const radio = bone === 'femur'
    ? { condyles: lx('cond_med_dist', 'cond_lat_dist'), epicondyles: lx('epi_med', 'epi_lat'), col: P2.dist(VUE.F.to2(L.head_center), VUE.F.to2(L.neck_base)) }
    : { condyles: lx('caud_med', 'caud_lat'), epicondyles: lx('mall_med', 'mall_lat'), col: lx('plat_med', 'plat_lat') };
  // orientation de chaque axe transverse par rapport au détecteur (0° = parallèle au film), autour de Y
  const orient = (t) => Math.atan2(-t[2], t[0]) * DEG;
  return { torsion3D, radio, orientProx: orient(tp), orientDist: orient(td), publiee: A.publiee, axes: A };
}
export function planTorsion(model, bone, tau, rho = 0) {
  const ref = reference(model, bone);
  const Tz = makeTorsion(ref.ax, tau, rho);
  const L = {};
  for (const [k, v] of Object.entries(ref.L0)) L[k] = torsionPoint(Tz, v);
  const m = mesuresTorsion(bone, L), m0 = mesuresTorsion(bone, ref.L0);
  // largeur épicondylienne (ou bimalléolaire) projetée en fonction de la rotation de l'extrémité distale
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

// ---------------------------------------------------- découpe de maillages ----
// (reprise de la v1) Maillage : { pos, nrm, attr: {…}, tri, tag } ; tag 0 = surface, k > 0 = face de coupe.
export function meshFromArrays(pos, idx, nrm, attrs) {
  return {
    pos: Array.from(pos), nrm: nrm ? Array.from(nrm) : null,
    attr: Object.fromEntries(Object.entries(attrs || {}).map(([k, a]) => [k, Array.from(a)])),
    tri: Array.from(idx), tag: new Array(idx.length / 3).fill(0),
  };
}

// Coupe par le plan (p0, n), conserve le côté sign·(x−p0)·n ≥ 0 et bouche la coupe (tag = capTag).
// Un sommet d'intersection par arête, partagé par les triangles voisins => fragment étanche.
// triangulate(contour2D, trous2D) -> [[i, j, k], …] (ex. THREE.ShapeUtils.triangulateShape)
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
  // bouchage : chaîner les segments en contours fermés, puis trianguler chaque contour (avec ses trous)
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
      out.tag.push(capTag + (holes.length ? 100 : 0));     // ≥ 100 : section avec canal médullaire (os compact)
    }
  }
  out.loops = loops.filter((_, i) => depth[i] % 2 === 0).map((lp) => lp.map(P));   // contours extérieurs (3D)
  return out;
}

// ------------------------------------------------------------- STL binaire --
// parts : [{ pos: Float32Array|number[], idx: Uint32Array|number[] }] -> Uint8Array (STL binaire, mm)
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

// accès de diagnostic (tests)
export const _interne = { evaluerBroche, manchonLibre, toursFente, distTour, placerBroches, normalesSommets, etendueLeLong };
