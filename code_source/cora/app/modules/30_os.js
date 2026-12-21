// =============================================================================
// 30: bones in the scene, deformed bone, healthy bone (ghost), osteotomy fragments,
//     reduction pins, twisted bone of the “torsion” step
// =============================================================================
let DATA = null;                     // { meta, bones }: bones shown (synthetic model or segmented bone)
let MODEL = {};                      // model passed to the computation core (meta + healthy meshes)
let PLAN_ID = 0;                     // changes at each new planning (caches of the fragments)
let MODEL_ID = 0;                    // changes when going from one bone to another (cache of the twisted bone)
const G = {};                        // groups of the scene
const OV = {};                       // drawing layers: base (fixed) and dist (follows the distal fragment)

function initGroups() {
  for (const k of ['bone', 'ghost', 'prox', 'dist', 'wedge', 'gap', 'pins', 'torsion', 'guide', 'guideRed', 'guideUlna']) { G[k] = new THREE.Group(); scene.add(G[k]); }
  G.distFrag = new THREE.Group(); G.dist.add(G.distFrag);      // distal fragments (the layer OV.dist is beside)
  G.pinsDist = new THREE.Group(); G.dist.add(G.pinsDist);      // distal pin: follows the distal fragment
  G.dist.matrixAutoUpdate = false;
  G.wedge.matrixAutoUpdate = false;
  OV.base = new Overlay(scene);
  OV.dist = new Overlay(G.dist);
}
function setMatrix(g, T) { g.matrix.fromArray(RT.toMat4(T)); g.matrixWorldNeedsUpdate = true; }

function clearGroup(g) {
  const partages = [...Object.values(MAT), ...Object.values(MAT_GUIDE)];
  g.traverse((o) => { if (o.geometry) o.geometry.dispose(); if (o.material && !partages.includes(o.material) && o.material.dispose) o.material.dispose(); });
  g.clear();
}

// Three.js geometry of a bone (positions possibly deformed) with its rendering attributes
function boneGeometry(name, pos) {
  const b = DATA.bones[name];
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('aAO', new THREE.BufferAttribute(b.ao, 1));
  g.setAttribute('aCart', new THREE.BufferAttribute(b.cart, 1));
  g.setAttribute('aMed', new THREE.BufferAttribute(b.med, 1));
  g.setIndex(new THREE.BufferAttribute(b.idx, 1));
  g.computeVertexNormals();
  g.computeBoundingBox();
  return g;
}

// intact deformed bone + transparent healthy bone; neighbouring bones (patella and fabellae of the femur), which the
// guide and the pins avoid, as planned
function buildBones(P) {
  clearGroup(G.bone); clearGroup(G.ghost);
  const voisins = Object.entries(P.voisins || {}).filter(([n]) => DATA.bones[n]);
  for (const [n, pos] of [...P.meshes.map((n) => [n, P.pos[n]]), ...voisins]) {
    const m = new THREE.Mesh(boneGeometry(n, pos), boneMaterial());
    const gh = new THREE.Mesh(boneGeometry(n, DATA.bones[n].pos), MAT.ghost);
    gh.renderOrder = 4;
    if (n !== P.bone) m.userData.voisin = gh.userData.voisin = true;     // neighbouring bone: shown only on request
    G.bone.add(m);
    G.ghost.add(gh);
  }
}
// Neighbouring bones (ulna, fibula, patella, fabellae): the CORA planning only shows the planned bone; the “show” box
// makes them appear. They are taken into account (blade, guide, pins) whether they are shown or not.
function majVoisins(visible) {
  for (const g of [G.bone, G.ghost, G.prox, G.distFrag, G.wedge]) g.traverse((o) => { if (o.userData.voisin) o.visible = visible; });
}

// ------------------------------------------------------------ fragments --
const triangulate2D = (contour, holes) => THREE.ShapeUtils.triangulateShape(
  contour.map((p) => new THREE.Vector2(p[0], p[1])), holes.map((hh) => hh.map((p) => new THREE.Vector2(p[0], p[1]))));

function fragmentObject(M, surfaceMat) {
  const grp = new THREE.Group();
  const surf = [], spongy = [], compact = [];
  for (let f = 0; f < M.tri.length / 3; f++) {
    const t = M.tag[f], tri = [M.tri[3 * f], M.tri[3 * f + 1], M.tri[3 * f + 2]];
    if (t === 0) surf.push(...tri); else if (t >= 100) compact.push(...tri); else spongy.push(...tri);
  }
  if (surf.length) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(M.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(M.nrm, 3));
    g.setAttribute('aAO', new THREE.Float32BufferAttribute(M.attr.ao, 1));
    g.setAttribute('aCart', new THREE.Float32BufferAttribute(M.attr.cart, 1));
    g.setAttribute('aMed', new THREE.Float32BufferAttribute(M.attr.med, 1));
    g.setIndex(surf);
    grp.add(new THREE.Mesh(g, surfaceMat || boneMaterial()));
  }
  for (const [list, mat] of [[compact, MAT.capCompact], [spongy, MAT.capSpongy]]) {
    if (!list.length) continue;
    const pos = new Float32Array(list.length * 3);
    for (let i = 0; i < list.length; i++) for (let c = 0; c < 3; c++) pos[3 * i + c] = M.pos[3 * list[i] + c];
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.computeVertexNormals();
    grp.add(new THREE.Mesh(g, surfaceMat || mat));
  }
  return grp;
}

const FRAG = { key: null, gapLoops: null, raw: null };
// ULNA: cut of the ulna (2nd bone, planifierUlna) when it is planned; otherwise the ulna stays intact in the plane of the radius
let ULNA = null;
const cleFragments = (P, kind) => `${PLAN_ID}|${kind}|${ULNA ? ULNA.niveau : '-'}`;
// Real cutting of the deformed mesh by the planes of the osteotomy chosen.
function buildFragments(P, kind) {
  const key = cleFragments(P, kind);
  if (FRAG.key === key) return;
  clearFragments();
  FRAG.key = key;
  const O = P.osteo[kind];
  const [P1, P2b] = O.plans;
  // closing: each saw cut removes the thickness of the blade, centred on its plane (like os_corrige of step 7)
  const s2 = (O.traitScie || 0) / 2;
  const decale = (pl, s) => V.add(pl.p, V.mul(V.norm(pl.n), s));
  const voisin = (o) => { o.userData.voisin = true; return o; };
  for (const n of P.meshes) {
    const geo = G.bone.children.find((m) => m.geometry.attributes.position.array === P.pos[n])?.geometry || boneGeometry(n, P.pos[n]);
    const b = DATA.bones[n];
    const M = meshFromArrays(P.pos[n], b.idx, geo.attributes.normal.array, { ao: b.ao, cart: b.cart, med: b.med });
    let prox, dist, wedge = null;
    if (P.bone === 'radius' && n !== P.bone) {
      // ulna: not cut by the plane of the radius (obstacle only); cut at its own level when the 2nd bone is
      // planned, its distal end then following the distal fragment of the radius (saw kerf of the ulna included)
      if (!ULNA) { G.prox.add(voisin(fragmentObject(M))); continue; }
      const pu = ULNA.plans[0], su = (INSTRUMENT.lame || 0) / 2;
      G.prox.add(voisin(fragmentObject(clipMesh(M, decale(pu, -su), pu.n, -1, 1, triangulate2D))));
      G.distFrag.add(voisin(fragmentObject(clipMesh(M, decale(pu, su), pu.n, +1, 1, triangulate2D))));
      continue;
    }
    if (kind === 'fermeture') {
      // beyond the hinge, the two planes cross: the distal fragment is there below the 1st cut (a single cut
      // passes there, the bone opens during the closing); the ulna or the fibula, on that side, is therefore cut only once
      prox = clipMesh(M, decale(P1, -s2), P1.n, -1, 1, triangulate2D);      // above the proximal cut
      const below = clipMesh(M, decale(P1, s2), P1.n, +1, 1, triangulate2D);
      dist = clipMesh(below, decale(P2b, s2), P2b.n, +1, 2, triangulate2D);  // below the distal cut
      wedge = clipMesh(below, decale(P2b, -s2), P2b.n, -1, 2, triangulate2D); // between the two: wedge removed
    } else {
      prox = clipMesh(M, P1.p, P1.n, -1, 1, triangulate2D);
      dist = clipMesh(M, P1.p, P1.n, +1, 1, triangulate2D);
      if (n === P.bone) FRAG.gapLoops = prox.loops;                          // outline of the cut (opening gap)
    }
    if (n === P.bone) FRAG.raw = { prox, dist, kind };                       // for the export of the planned corrected bone
    const marque = (o) => (n === P.bone ? o : voisin(o));
    G.prox.add(marque(fragmentObject(prox)));
    G.distFrag.add(marque(fragmentObject(dist)));
    if (wedge && wedge.tri.length) G.wedge.add(marque(fragmentObject(wedge, MAT.wedge)));
  }
  // whole neighbouring bones: on the distal side of the cut, they follow the distal fragment (patella, fabellae)
  const Pl = O.plans[O.plans.length - 1];
  for (const [n, pos] of Object.entries(P.voisins || {})) {
    if (!DATA.bones[n]) continue;
    let s = 0;
    for (let i = 0; i < pos.length; i += 3) s += (pos[i] - Pl.p[0]) * Pl.n[0] + (pos[i + 1] - Pl.p[1]) * Pl.n[1] + (pos[i + 2] - Pl.p[2]) * Pl.n[2];
    (s > 0 ? G.distFrag : G.prox).add(voisin(new THREE.Mesh(boneGeometry(n, pos), boneMaterial())));
  }
  if (kind === 'ouverture' && FRAG.gapLoops) buildGap(P, O);
  buildPins(P, O);
}
function clearFragments() {
  for (const k of ['prox', 'distFrag', 'wedge', 'gap', 'pins', 'pinsDist']) if (G[k]) clearGroup(G[k]);
  FRAG.key = null; FRAG.gapLoops = null; FRAG.gap = null; FRAG.raw = null;
}

// Reduction pins (Kirschner): two per fragment (reduction system of CT-CORA3D). The distal ones are drilled with the
// inverse of the correction: all of them become parallel when the correction (angle + derotation) is made: the reduction
// guide then slides onto them.
function buildPins(P, O) {
  const r = INSTRUMENT.broche / 2, longueur = P.section.largeur + 26;
  for (const bb of O.brochesReduction || O.broches) {
    const g = new THREE.CylinderGeometry(r, r, longueur, 16);
    const m = new THREE.Mesh(g, MAT.pin);
    const d = new THREE.Vector3(...bb.dir).normalize();
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d);
    // the pin enters through the bearing face (side −dir) and crosses the bone
    m.position.set(...V.add(bb.point, V.mul(bb.dir, 4 - longueur / 2 + P.section.largeur / 2)));
    (bb.fragment === 'proximal' ? G.pins : G.pinsDist).add(m);
  }
}

// Opening gap: volume swept by the outline of the cut when the distal fragment turns
// around the hinge. K rings between angle 0 and the current angle; updated at each image.
const GAP_K = 10;
function buildGap(P, O) {
  const loops = FRAG.gapLoops.filter((l) => l.length >= 3);
  let nv = 0; const idx = [];
  for (const loop of loops) {
    const N = loop.length;
    for (let k = 0; k < GAP_K; k++) for (let i = 0; i < N; i++) {
      const a = nv + k * N + i, b = nv + k * N + (i + 1) % N, c = a + N, d = b + N;
      idx.push(a, b, d, a, d, c);
    }
    nv += N * (GAP_K + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(nv * 3), 3));
  g.setIndex(idx);
  const m = new THREE.Mesh(g, MAT.gap);
  m.renderOrder = 6;
  G.gap.add(m);
  FRAG.gap = { mesh: m, loops, H: O.aca || O.charniere, k: O.k };
}
function updateGap(angle) {
  const gp = FRAG.gap;
  if (!gp) return;
  const arr = gp.mesh.geometry.attributes.position.array;
  let o = 0;
  for (const loop of gp.loops) for (let k = 0; k <= GAP_K; k++) {
    const T = RT.aboutAxis(gp.H, gp.k, angle * k / GAP_K);
    for (const p of loop) { const q = RT.apply(T, p); arr[o++] = q[0]; arr[o++] = q[1]; arr[o++] = q[2]; }
  }
  gp.mesh.geometry.attributes.position.needsUpdate = true;
  gp.mesh.geometry.computeVertexNormals();
  gp.mesh.geometry.computeBoundingSphere();
  gp.mesh.visible = Math.abs(angle) > 1e-4;
}

// Progress of the correction p ∈ [0, 1] -> transformations of the fragments
//   closing: 0 to 0.25 the wedge is removed (slides towards the convex side), 0.25 to 1 rotation
//   opening: 0 to 1 rotation, the opening gap appears
//   the possible derotation is made at the same time: around the distal axis for a closing wedge (before the
//   closing in the composition), around the realigned axis for an opening wedge (after the opening); radius in
//   rule 1 or 3: around the real centre line of the bone at the cut (O.axeDerotation, see planifier)
//   closing: at the end of the closing, the distal fragment moves further by the thickness of the saw cuts along the
//   normal to the 1st plane (fragments cut with the blade: buildFragments), like transformation_reelle of step 7
//   the angular rotation is made around the ACA (O.aca): the hinge in rules 1 and 3, the point of the bisector that
//   realigns the axes in rule 2 (the fragment then slides along the cut: translation of rule 2), exactly
//   like the prescribed correction O.T (otherwise, in rule 2, the fragment and its pin would be shown beside the guide)
function transformCorrection(O, kind, e) {
  const Ta = RT.aboutAxis(O.aca || O.charniere, O.k, O.corr * RAD * e);
  let T = Ta;
  if (O.derotation && O.axeDerotation) {
    const Rd = RT.aboutAxis(O.axeDerotation.p, O.axeDerotation.d, O.derotation * RAD * e);
    T = kind === 'fermeture' ? RT.compose(Ta, Rd) : RT.compose(Rd, Ta);
  }
  if (O.traitScie) T = { R: T.R, t: V.sub(T.t, V.mul(V.norm(O.plans[0].n), O.traitScie * e)) };
  return T;
}
function applyCorrection(P, kind, p) {
  const O = P.osteo[kind];
  const s = kind === 'fermeture' ? clamp((p - 0.25) / 0.75, 0, 1) : clamp(p, 0, 1);
  const e = s * s * (3 - 2 * s);
  setMatrix(G.dist, transformCorrection(O, kind, e));
  if (kind === 'fermeture') {
    const w = clamp(p / 0.25, 0, 1);
    const off = V.add(V.mul(P.bis.c, 30 * w), V.mul(P.bis.n, 14 * w));
    setMatrix(G.wedge, { R: M3.I(), t: off });
    MAT.wedge.opacity = 0.7 * (1 - w);
    G.wedge.visible = w < 1;
  } else {
    updateGap(O.corr * RAD * e);
  }
  return e;
}

// ------------------------------------------------------------ torsion --
// Healthy bone twisted by τ and laid askew by ρ (“torsion” step): geometries reused, positions updated.
const TOR = { cle: null, meshes: [] };
function buildTorsionBone(bone) {
  if (TOR.cle === `${MODEL_ID}|${bone}`) return;
  clearGroup(G.torsion);
  TOR.cle = `${MODEL_ID}|${bone}`; TOR.meshes = [];
  for (const n of meshesOf(MODEL, bone)) {
    const pos = new Float32Array(DATA.bones[n].pos.length);
    pos.set(DATA.bones[n].pos);
    const m = new THREE.Mesh(boneGeometry(n, pos), boneMaterial());
    G.torsion.add(m);
    TOR.meshes.push({ n, m });
  }
}
function updateTorsionBone(bone, tau, rho) {
  buildTorsionBone(bone);
  const Tz = makeTorsion(reference(MODEL, bone).ax, tau, rho);
  for (const { n, m } of TOR.meshes) {
    const attr = m.geometry.attributes.position;
    torsionArray(Tz, DATA.bones[n].pos, attr.array);
    attr.needsUpdate = true;
    m.geometry.computeVertexNormals();
    m.geometry.computeBoundingBox();
    m.geometry.computeBoundingSphere();
  }
}

// ------------------------------------------------------------ printable guides (step 7) --
// Meshes read from the server (frame of the bone): halves of the cutting guide and breakable bridges; after the
// correction (proximal fragment fixed): reduction guide.
const MAT_GUIDE = {
  proximal: new THREE.MeshStandardMaterial({ color: 0x2f6db5, roughness: 0.55, metalness: 0.05 }),
  distal: new THREE.MeshStandardMaterial({ color: 0x23a08f, roughness: 0.55, metalness: 0.05 }),
  ponts: new THREE.MeshStandardMaterial({ color: 0xe8822b, roughness: 0.5, metalness: 0.05 }),
  reduction: new THREE.MeshStandardMaterial({ color: 0x8e44ad, roughness: 0.5, metalness: 0.05 }),
};
// parts shown after the correction (“reduction” view) and their material
const APRES_CORRECTION = { reduction: 'reduction' };
function meshGuide(m, mat) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(m.pos, 3));
  g.setIndex(new THREE.BufferAttribute(m.idx, 1));
  g.computeVertexNormals();
  return new THREE.Mesh(g, mat);
}
function construireGuides(meshes) {
  clearGroup(G.guide); clearGroup(G.guideRed);
  // keys “proximal”, “distal”, “ponts” (cutting guide); “reduction” (after the correction)
  for (const [k, m] of Object.entries(meshes)) {
    if (APRES_CORRECTION[k]) G.guideRed.add(meshGuide(m, MAT_GUIDE[APRES_CORRECTION[k]]));
    else if (MAT_GUIDE[k]) G.guide.add(meshGuide(m, MAT_GUIDE[k]));
  }
}
// plate zone (option): translucent grey box, shown with the reduction guide (corrected configuration)
function ajouterZonePlaque(pl) {
  if (!pl?.centre || !pl.demi_mm || !pl.axes) return;
  const [a, w, f] = pl.axes.map((x) => new THREE.Vector3(...x));
  const m = new THREE.Mesh(new THREE.BoxGeometry(2 * pl.demi_mm[0], 2 * pl.demi_mm[1], 2 * pl.demi_mm[2]),
    new THREE.MeshStandardMaterial({ color: 0x9aa3ad, roughness: 0.6, transparent: true, opacity: 0.35, depthWrite: false }));
  m.matrixAutoUpdate = false;
  m.matrix.makeBasis(a, w, f).setPosition(pl.centre[0], pl.centre[1], pl.centre[2]);
  G.guideRed.add(m);
}
function viderGuides() { clearGroup(G.guide); clearGroup(G.guideRed); }
// cutting guide of the ulna (2nd bone) and its pins, on the bones before the correction
function construireGuideUlna3D(meshes, U) {
  clearGroup(G.guideUlna);
  for (const [k, m] of Object.entries(meshes)) if (MAT_GUIDE[k]) G.guideUlna.add(meshGuide(m, MAT_GUIDE[k]));
  const r = INSTRUMENT.broche / 2, longueur = (U?.largeur || 8) + 26;
  for (const bb of U?.broches || []) {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, longueur, 16), MAT.pin);
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(...bb.dir).normalize());
    m.position.set(...V.add(bb.point, V.mul(bb.dir, 4 - longueur / 2 + U.largeur / 2)));
    G.guideUlna.add(m);
  }
}
