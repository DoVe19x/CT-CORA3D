// =============================================================================
// 40: the 14 steps of the planning, 3D drawings, framing, legend, explanation
// =============================================================================
const NOMS = {
  mMPTA: 'mMPTA (medial proximal)', mMDTA: 'mMDTA (medial distal)', valgusTib: 'Tibial valgus (JOL / JOL)',
  mCaPTA: 'mCaPTA (caudal proximal)', mCrDTA: 'mCrDTA (cranial distal)',
  aLPFA: 'aLPFA (lateral proximal)', aLDFA: 'aLDFA (lateral distal)', varusFem: 'Femoral varus angle',
  aCdDFA: 'aCdDFA (caudal distal)',
  MPRA: 'MPRA (medial proximal)', LDRA: 'LDRA (lateral distal)', CrPRA: 'CrPRA (cranial proximal)', CdDRA: 'CdDRA (caudal distal)',
  procurvatum: 'Procurvatum (axes 20-40 / 60-80 %, side view)', angulation_frontale: 'Valgus (axes 20-40 / 60-80 %, front view)',
  mMPHA: 'mMPHA (medial proximal)', mLDHA: 'mLDHA (lateral distal)', mCaPHA: 'mCaPHA (caudal proximal)', mCrDHA: 'mCrDHA (cranial distal)',
};
const LEG = {
  plan: ['--accent', 'Plane of the view'], ghost: ['#8fb4d0', 'Healthy bone (transparent)'], reperes: ['--c-joint', 'Automatic landmarks', 'dot'],
  joint: ['--c-joint', 'Joint lines (JOL)'], mech: ['--c-mech', null, 'dash'],
  prox: ['--c-prox', 'Axis of the proximal segment'], dist: ['--c-dist', 'Axis of the distal segment'],
  cora: ['--c-cora', 'CORA', 'dot'], truth: ['--fg-2', 'Imposed apex (ground truth)', 'dot'],
  oblique: ['--c-plane', 'Deformity plane (oblique)'],
  bis: ['--c-bis', 'Transverse bisector plane'], aca: ['--c-cora', 'ACA (correction axis)', 'dash'],
  hinge: ['--c-hinge', 'Hinge', 'dot'], cut: ['--c-cut', 'Saw cuts'],
  wedge: ['#ff5b61', 'Removed bone wedge'], gap: ['#ffa640', 'Opening gap (to be filled)'],
  pin: ['--c-pin', 'Reduction pins'], face: ['--c-ok', 'Bearing face of the guide'],
  trans: ['--c-trans', 'Transverse axes (3D torsion)'], width: ['--c-cut', 'Projected width (radiograph)'],
  gprox: ['#2f6db5', 'Cutting guide: proximal half'], gdist: ['#23a08f', 'Cutting guide: distal half'],
  gponts: ['#e8822b', 'Breakable bridges'], gred: ['#8e44ad', 'Reduction guide (corrected bone)'],
};

// ------------------------------------------------------------ small tools --
const para = (html) => h('p', { html });
const boite = (cls, titre, ...kids) => h('div', { class: 'box ' + cls }, titre ? h('h3', {}, titre) : null, ...kids);
const ext = (a, b, e) => { const d = P2.norm(P2.sub(b, a)); return [P2.sub(a, P2.mul(d, e)), P2.add(b, P2.mul(d, e))]; };
const tAtY = (p, d, y) => (y - p[1]) / d[1];          // parameter of the line (p, d) at height y
const leOs = (P) => ({ tibia: 'the tibia', radius: 'the radius', humerus: 'the humerus' }[P.bone] || 'the femur');
const LeOs = (P) => ({ tibia: 'Tibia', radius: 'Radius', humerus: 'Humerus' }[P.bone] || 'Femur');
// bones whose diagnostic axes are MECHANICAL (joint centres): tibia and humerus
const mecanique = (P) => P.bone === 'tibia' || P.bone === 'humerus';
// segmented bone (CT) or synthetic model; reference of the “normal values”
const nomRef = (P) => (P.reference === 'normales' ? `published normal values (${P.reel ? nomPreset() : 'literature'})${P.bone === 'radius' ? '' : ', converted to the definition of the automatic landmarks'}`
  : P.reel ? 'bone before the test deformity (plays the role of the healthy opposite limb)' : 'healthy bone of the model (plays the role of the opposite limb)');
const colRef = (P) => (P.reference === 'normales' ? 'Normal' : P.reel ? 'Before def.' : 'Healthy bone');
const ecartRef = (P, k, x = P.mesures.pre[k]) => x - P.mesures.normal[k];
const anormal = (P, k, x = P.mesures.pre[k]) => Math.abs(ecartRef(P, k, x)) > 2 * P.sdRef[k];
const tousNormaux = (P, cles) => cles.every((k) => !anormal(P, k));
// readable list of the angles outside the norms among `cles`, with their difference
const horsNormes = (P, cles) => cles.filter((k) => anormal(P, k)).map((k) => `${court(k)} ${degS(ecartRef(P, k))}`).join(', ');
const depuis = (P) => ({ tibia: 'from the tibial plateau', radius: 'from the top of the radial head', humerus: 'from the top of the humerus (greater tubercle)' }[P.bone] || 'from the top of the femoral head');
const kindNom = { fermeture: 'closing wedge', ouverture: 'opening wedge' };
// anatomical direction of a vector ⊥ to the bone (right limb: +X lateral, −Z cranial)
function sens3(v) {
  const x = v[0], z = v[2], ax = Math.abs(x), az = Math.abs(z);
  const ml = (x > 0 ? 'lateral' : 'medial'), cc = (z < 0 ? 'cranial' : 'caudal');
  if (az < 0.3 * ax) return ml;
  if (ax < 0.3 * az) return cc;
  return (z < 0 ? 'cranio' : 'caudo') + ml;
}
const compF = (P) => `${deg(Math.abs(P.Fm))} of ${P.typeF}`;
const compS = (P) => (P.typeS === 'none' ? 'no sagittal component' : `${deg(Math.abs(P.Sm))} of ${P.typeS}`);
function statut(P, k, x) {
  const n = P.mesures.normal[k], tol = 2 * P.sdRef[k];
  return Math.abs(x - n) <= tol ? h('span', { class: 'tag ok' }, 'normal') : h('span', { class: 'tag bad' }, 'abnormal');
}
// table: measurement | this case | healthy bone (model) | literature
function tableMesures(P, valeurs, titre, cles, colonne = 'This case') {
  const L = P.mesures.litt, N = P.mesures.normal;
  return h('table', { class: 't' }, h('caption', {}, titre),
    h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, 'Measurement'), h('th', { scope: 'col' }, colonne), h('th', { scope: 'col' }, colRef(P)), h('th', { scope: 'col' }, 'Literature'))),
    h('tbody', {}, cles.map((k) => h('tr', {},
      h('td', {}, NOMS[k]),
      h('td', { class: 'hi' }, deg(valeurs[k]), statut(P, k, valeurs[k])),
      h('td', {}, deg(N[k])),
      h('td', {}, `${fr(L[k].m)} ± ${fr(L[k].sd)}°`)))));
}
const sources = (...keys) => h('p', { class: 'src' }, 'Sources: ', ...keys.flatMap((k, i) => [i ? ' · ' : '', srcLink(k)]));
// slider with its value shown (settings of the case, torsion step)
function curseur(id, label, min, max, step, val, affiche, onInput, gauche, droite, disabled = false) {
  const out = h('output', { for: id, id: id + '-v' }, affiche(val));
  const inp = h('input', { type: 'range', id, min, max, step, value: val, disabled });
  inp.addEventListener('input', () => { out.textContent = affiche(+inp.value); onInput(+inp.value); });
  return h('div', { class: 'row' + (disabled ? ' off' : '') }, h('label', { for: id }, label), out, inp, h('div', { class: 'sub' }, h('span', {}, gauche), h('span', {}, droite)));
}
const lignes = (rows) => h('table', { class: 't' }, h('tbody', {}, rows.map(([a, b]) => h('tr', {}, h('td', {}, a), h('td', { class: 'hi' }, b)))));

// Joint angles drawn in each view: JOL (pair of landmarks), measurement vector, direction of the axis
// (+1: axis towards distal, −1: towards proximal). Same definitions as mesurer() in the computation core.
const SPEC = {
  tibia: {
    F: { prox: { cle: 'mMPTA', a: ['plat_lat', 'plat_med'], s: 1 }, dist: { cle: 'mMDTA', a: ['groove_lat', 'groove_med'], s: -1 } },
    S: { prox: { cle: 'mCaPTA', a: ['plat_cran', 'plat_caud'], s: 1 }, dist: { cle: 'mCrDTA', a: ['dist_caud', 'dist_cran'], s: -1 } },
  },
  femur: {
    F: { prox: { cle: 'aLPFA', a: ['head_center', 'gt_tip'], s: 1 }, dist: { cle: 'aLDFA', a: ['cond_med_dist', 'cond_lat_dist'], s: -1 } },
    S: { prox: null, dist: { cle: 'aCdDFA', a: ['troch_dist', 'caud_mid'], s: -1 } },
  },
  // humerus (Wood 2014): mechanical axis, distal angle in the front view on the LATERAL side (mLDHA)
  humerus: {
    F: { prox: { cle: 'mMPHA', a: ['plat_lat', 'plat_med'], s: 1 }, dist: { cle: 'mLDHA', a: ['groove_med', 'groove_lat'], s: -1 } },
    S: { prox: { cle: 'mCaPHA', a: ['plat_cran', 'plat_caud'], s: 1 }, dist: { cle: 'mCrDHA', a: ['dist_caud', 'dist_cran'], s: -1 } },
  },
  // radius (Fox 2006, Kwon 2022): MPRA and LDRA in the front view with the axis 25 → 75 %; CrPRA (axis 20 → 40 %) and
  // CdDRA (axis 60 → 80 %) in the side view. The landmarks have the names of the tibia (alias, cora_simple.ALIAS_RADIUS).
  radius: {
    F: { prox: { cle: 'MPRA', a: ['plat_lat', 'plat_med'], s: 1 }, dist: { cle: 'LDRA', a: ['groove_med', 'groove_lat'], s: -1 } },
    S: { prox: { cle: 'CrPRA', a: ['plat_caud', 'plat_cran'], s: 1 }, dist: { cle: 'CdDRA', a: ['dist_cran', 'dist_caud'], s: -1 } },
  },
};
const court = (k) => NOMS[k].split(' ')[0];

// ------------------------------------------------------------ drawings --
function bornes(P) { const a = P.ref.ax; return { top: a.y_top + 8, bot: a.y_bot - 8 }; }
function dessinJOL(P, k, opacity = 1) {
  const c = COL.joint, to2 = VUE[k].to2;
  for (const [seg, calque] of [['prox', OV.base], ['dist', OV.dist]]) {
    const j = P.jol[k][seg];
    if (!j) continue;
    calque.line(ext(to2(j[0]), to2(j[1]), 10), c, 2.6, { opacity });
    if (opacity === 1) for (const p of j) calque.dot(to2(p), 1.3, c);
  }
}
function etiquettesJOL(P, k) {
  const to2 = VUE[k].to2;
  for (const [seg, calque, dy] of [['prox', OV.base, 6], ['dist', OV.dist, -6]]) {
    const j = P.jol[k][seg];
    if (!j) continue;
    const a = to2(j[0]), b = to2(j[1]), loin = a[0] > b[0] ? a : b;
    calque.label(`${seg === 'prox' ? 'Proximal' : 'Distal'} JOL`, P2.add(loin, [24, dy]), 'joint');
  }
}
function dessinOrientation(P, k) {
  const b = P.ref.ax, pos = P.pos[P.bone], c = k === 'S' ? 2 : 0;
  let lo = Infinity, hi = -Infinity;
  for (let i = c; i < pos.length; i += 3) { lo = Math.min(lo, pos[i]); hi = Math.max(hi, pos[i]); }
  const ym = (b.y_top + b.y_bot) / 2;
  OV.base.label(k === 'S' ? 'caudal' : 'lateral', [hi + 18, ym], 'orient');
  OV.base.label(k === 'S' ? 'cranial' : 'medial', [lo - 18, ym], 'orient');
  OV.base.label('proximal', [(lo + hi) / 2, b.y_top + 16], 'orient');
  OV.base.label('distal', [(lo + hi) / 2, b.y_bot - 16], 'orient');
}
function planVue(P, k) {
  const b = P.ref.ax, c = P.coraC;
  const [u, w] = k === 'S' ? [[0, 0, 1], [0, 1, 0]] : [[1, 0, 0], [0, 1, 0]];
  const ctr = k === 'S' ? [c[0], (b.y_top + b.y_bot) / 2, c[2]] : [c[0], (b.y_top + b.y_bot) / 2, c[2]];
  OV.base.rect(ctr, u, w, 48, (b.y_top - b.y_bot) / 2 + 14, cssColor('--accent'), 0.07);
}
// axis of a segment projected in view k; up to the CORA of the view, then dotted (if cut)
function dessinAxe(P, k, seg, coupe, opts = {}) {
  const axe = seg === 'prox' ? P.axeProx : P.axeDist, calque = seg === 'prox' ? OV.base : OV.dist, col = seg === 'prox' ? COL.prox : COL.dist;
  const to2 = VUE[k].to2, p = to2(axe.p), d = P2.norm(to2(axe.d)), B = bornes(P);
  const tTop = tAtY(p, d, B.top), tBot = tAtY(p, d, B.bot);
  const C2 = P.proj[k].cora;
  const ok = coupe && C2 && Math.abs(P.proj[k].angle) >= 0.5 && C2[1] < B.top && C2[1] > B.bot;
  if (!ok) return calque.ray(p, d, tTop, tBot, col, 3, opts);
  const tc = P2.dot(P2.sub(C2, p), d);
  const [plein, tiret] = seg === 'prox' ? [tTop, tBot] : [tBot, tTop];
  calque.ray(p, d, plein, tc, col, 3, opts);
  calque.ray(p, d, tc, tiret, col, 2, { dashed: true, dashSize: 5, gapSize: 4, opacity: 0.85 });
}
// arc of a joint angle (view k, prox / dist segment) between the JOL and the axis given; returns the value
function arcArticulaire(P, k, seg, axe, Lset, calque, couleur, suffixe = '', valeur = null) {
  const sp = SPEC[P.bone][k][seg];
  if (!sp) return null;
  const to2 = VUE[k].to2, J = JOL[P.bone][k][seg];
  const A = to2(Lset[J[0]]), B = to2(Lset[J[1]]);
  const p = to2(axe.p), d = P2.norm(to2(axe.d));
  const X = P2.intersect(p, d, A, P2.sub(B, A));
  if (!X) return null;
  const va = P2.sub(to2(Lset[sp.a[1]]), to2(Lset[sp.a[0]])), vb = P2.mul(d, sp.s);
  const v = valeur ?? P2.angU(va, vb);
  const cls = couleur === COL.joint ? 'joint' : couleur === COL.prox ? 'prox' : 'dist';
  calque.arc(X, va, vb, 13, couleur, 2, `${court(sp.cle)} ${deg(v)}${suffixe}`, cls);
  return v;
}
// “diagnostic” axis of the whole bone: mechanical (tibia) or anatomical (femur, radius)
function dessinAxeGlobal(P, k) {
  const to2 = VUE[k].to2, B = bornes(P);
  if (P.bone === 'radius') {
    // midpoints of the shaft (Kwon 2022); front view: a single axis, 25 → 75 % (MPRA, LDRA); side view: axes 20 → 40 %
    // (CrPRA) and 60 → 80 % (CdDRA). The arcs show the measured values (each joint in its own frame).
    const L = P.L, axe = (a, b) => ({ p: L[a], d: V.norm(V.sub(L[b], L[a])) });
    for (const f of [20, 25, 40, 60, 75, 80]) if (L[`rad_shaft_${f}`]) OV.base.dot(to2(L[`rad_shaft_${f}`]), 1.4, COL.mech);
    const axes = k === 'F' ? [axe('rad_shaft_25', 'rad_shaft_75')] : [axe('rad_shaft_20', 'rad_shaft_40'), axe('rad_shaft_60', 'rad_shaft_80')];
    for (const a of axes) { const p = to2(a.p), d = P2.norm(to2(a.d)); OV.base.ray(p, d, tAtY(p, d, B.top), tAtY(p, d, B.bot), COL.mech, 1.8, { dashed: true, dashSize: 6, gapSize: 4 }); }
    ['prox', 'dist'].forEach((seg, i) => arcArticulaire(P, k, seg, axes[Math.min(i, axes.length - 1)], L, seg === 'prox' ? OV.base : OV.dist, COL.joint, '', P.mesures.pre[SPEC.radius[k][seg].cle]));
    return;
  }
  if (mecanique(P)) {
    const a = to2(P.centres.prox), b = to2(P.centres.dist), hum = P.bone === 'humerus';
    OV.base.seg(a, b, COL.mech, 1.8, { dashed: true, dashSize: 6, gapSize: 4 });
    OV.base.dot(a, 1.8, COL.mech); OV.dist.dot(b, 1.8, COL.mech);
    OV.base.label(hum ? 'centre of the head' : 'eminence', P2.add(a, [0, 9]), 'mech');
    OV.dist.label(hum ? 'centre of the condyle' : k === 'F' ? 'intermediate ridge' : 'distal centre', P2.add(b, [0, -9]), 'mech');
    const axe = { p: P.centres.prox, d: V.norm(V.sub(P.centres.dist, P.centres.prox)) };
    for (const seg of ['prox', 'dist']) arcArticulaire(P, k, seg, axe, P.L, seg === 'prox' ? OV.base : OV.dist, COL.joint, '', P.mesures.pre[SPEC[P.bone][k][seg].cle]);
  } else {
    for (const [i, m] of P.milieux.entries()) {
      const M = m[k];
      OV.base.seg(P2.add(M.a, [-4, 0]), P2.add(M.b, [4, 0]), COL.mech, 1.4);
      OV.base.dot(M.mid, 1.6, COL.mech);
      OV.base.label(i ? '1/2' : '1/3', P2.add(M.b, [16, 0]), 'mech');
    }
    const p = to2(P.axeProx.p), d = P2.norm(to2(P.axeProx.d));
    OV.base.ray(p, d, tAtY(p, d, B.top), tAtY(p, d, B.bot), COL.mech, 1.8, { dashed: true, dashSize: 6, gapSize: 4 });
    for (const seg of ['prox', 'dist']) if (SPEC.femur[k][seg]) arcArticulaire(P, k, seg, P.axeProx, P.L, seg === 'prox' ? OV.base : OV.dist, COL.joint, '', P.mesures.pre[SPEC.femur[k][seg].cle]);
  }
}
function dessinCORA2D(P, k) {
  const pr = P.proj[k], C = pr.cora, B = bornes(P);
  if (!C || Math.abs(pr.angle) < 0.5 || C[1] > B.top || C[1] < B.bot) return false;
  OV.base.dot(C, 2.2, COL.cora);
  OV.base.ring(C, 4.4, COL.cora, 1.6, { opacity: 0.8 });
  OV.base.arc(C, pr.up, pr.vp, 24, COL.cora, 2);
  const mid = P2.norm(P2.add(pr.up, pr.vp)), lat = P2.perp(mid);
  OV.base.label(`${k === 'F' ? 'F' : 'S'} = ${deg(Math.abs(pr.angle))}`, P2.add(C, P2.add(P2.mul(mid, 34), P2.mul(lat, 6))), 'cora');
  OV.base.label(k === 'F' ? 'frontal CORA' : 'sagittal CORA', P2.add(C, P2.mul(lat, -26)), 'cora');
  return true;
}
function dessinVerite(P) {
  if (!P.D) return;
  OV.base.octa(P.D.A, 2.6, COL.truth);
  OV.base.label('imposed apex', V.add(P.D.A, V.mul(P.bis.c, P.section.cvx + 22)), '');
}
// anatomical landmarks detected automatically (segmented bone)
const COURTS = {
  head_center: 'head', gt_tip: 'greater trochanter', neck_base: 'neck', cond_med_dist: 'med. condyle (distal)',
  cond_lat_dist: 'lat. condyle (distal)', cond_med_caud: 'med. condyle (caudal)', cond_lat_caud: 'lat. condyle (caudal)',
  epi_med: 'med. epicondyle', epi_lat: 'lat. epicondyle', troch_dist: 'trochlea', eminence: 'eminence',
  plat_med: 'med. plateau', plat_lat: 'lat. plateau', plat_cran: 'plateau (cranial)', plat_caud: 'plateau (caudal)',
  caud_med: 'med. condyle (caudal)', caud_lat: 'lat. condyle (caudal)', tuberosity: 'tuberosity',
  groove_med: 'med. groove', groove_lat: 'lat. groove', distal_center: 'distal centre', dist_cran: 'distal (cranial)',
  dist_caud: 'distal (caudal)', mall_med: 'med. malleolus', mall_lat: 'lat. malleolus', fib_head: 'fibular head',
};
// radius: its own landmarks (the aliases of the tibia, at the same positions, are not labelled a second time)
const COURTS_RADIUS = {
  rad_prox_center: 'centre of the radial head', rad_head_med: 'head (med.)', rad_head_lat: 'head (lat.)',
  rad_head_cran: 'head (cranial)', rad_head_caud: 'head (caudal)', rad_dist_center: 'distal centre',
  rad_dist_med: 'carpal surface (med.)', rad_dist_lat: 'carpal surface (lat.)', rad_dist_cran: 'carpal surface (cranial)',
  rad_dist_caud: 'carpal surface (caudal)', rad_styloid: 'styloid of the radius', uln_styloid: 'styloid of the ulna',
  uln_olecranon: 'olecranon (ulna)',
};
// humerus (synthetic bone): its own landmarks
const COURTS_HUMERUS = {
  hum_head_center: 'centre of the head', hum_head_med: 'head (med.)', hum_head_lat: 'head (lat.)', hum_head_cran: 'head (cranial)',
  hum_head_caud: 'head (caudal)', hum_dist_center: 'centre of the condyle', hum_dist_med: 'condyle (med.)', hum_dist_lat: 'condyle (lat.)',
  hum_dist_cran: 'condyle (cranial)', hum_dist_caud: 'condyle (caudal)', hum_epi_med: 'med. epicondyle', hum_epi_lat: 'lat. epicondyle',
  hum_gt_tip: 'greater tubercle',
};
function dessinReperes(P, etiquettes = true) {
  const pts = Object.entries(P.bone === 'radius' ? COURTS_RADIUS : P.bone === 'humerus' ? COURTS_HUMERUS : COURTS).filter(([k]) => P.L[k]).map(([k, nom]) => ({ k, nom, p: P.L[k] }));
  for (const it of pts) OV.base.dot(it.p, 1.1, COL.joint);
  if (!etiquettes || !P.box) return;
  // legends arranged on either side of the bone (side of the landmark), at least 9 mm apart, linked by a line
  const { lo, hi } = P.box, xm = (lo[0] + hi[0]) / 2, zm = (lo[2] + hi[2]) / 2;
  for (const cote of [-1, 1]) {
    const groupe = pts.filter((it) => (it.p[0] >= xm ? 1 : -1) === cote).sort((a, b) => b.p[1] - a.p[1]);
    let yPrec = Infinity;
    const xl = cote > 0 ? hi[0] + 14 : lo[0] - 14;
    for (const it of groupe) {
      const y = Math.min(it.p[1], yPrec - 9);
      yPrec = y;
      OV.base.seg(it.p, [xl, y, zm], COL.joint, 1, { opacity: 0.55 });
      // front and 3/4 views: the lateral side (+X) is on the left of the screen; the label extends outwards
      OV.base.label(it.nom, [xl, y, zm], 'joint', cote > 0 ? 1 : 0);
    }
  }
}
// no osteotomy at the CORA: why (steps 11 to 14)
function boiteSansOsteo(P) {
  const raison = P.theta < THETA_MIN
    ? `the proximal and distal axes are parallel (θ = ${deg(P.theta, 2)}): there is no angular deformity to correct.`
    : !P.coraDansOs
      ? `the axes cross outside the bone (CORA at ${mm(P.validation.niveauCORA, 0)} ${depuis(P)}, bone of ${mm(P.validation.longueurOs, 0)}): with θ = ${deg(P.theta)}, this is the sign of nearly parallel, offset axes, not of an angulation.`
      : `the CORA is not inside the section of the bone: rule 1 (hinge on the bisector, inside the bone) does not apply.`;
  return boite('warn', 'No osteotomy at the CORA for this bone', para(`No cutting plane: ${raison}`),
    P.reel && !P.D ? para('To see the whole planning on this real bone, switch on a <b>test deformity</b> in the left panel: the method must then find the imposed angulation.') : null);
}
// segmented bone without imposed deformity and angles within the norms: the planning is an exercise
function boiteExercice(P) {
  if (!P.reel || P.D || P.anomalies.length) return null;
  return boite('warn', 'No correction indicated', para(`The joint angles of this bone are <b>within the norms</b>: no correction is indicated. The ${deg(P.theta)} between the axes come from the natural variation of the bone around the normal values; what follows shows the method, not a surgical indication.`));
}

// --- 3D drawings
function pointAxe(axe, y) { return V.add(axe.p, V.mul(axe.d, (y - axe.p[1]) / axe.d[1])); }
function axe3D(P, seg, coupe, opts = {}) {
  const axe = seg === 'prox' ? P.axeProx : P.axeDist, calque = seg === 'prox' ? OV.base : OV.dist, col = seg === 'prox' ? COL.prox : COL.dist;
  const B = bornes(P), top = pointAxe(axe, B.top), bot = pointAxe(axe, B.bot);
  if (!coupe) return calque.seg(top, bot, col, 3, opts);
  const C = seg === 'prox' ? P.cc.Pp : P.cc.Pd;
  const [plein, tiret] = seg === 'prox' ? [top, bot] : [bot, top];
  calque.seg(plein, C, col, 3, opts);
  calque.seg(C, tiret, col, 2, { dashed: true, dashSize: 5, gapSize: 4, opacity: 0.85 });
}
function dessinCORA3D(P, avecTheta = true) {
  OV.base.dot(P.cora, avecTheta ? 2.2 : 1.2, COL.cora);
  if (avecTheta) OV.base.arc3(P.cora, P.axeProx.d, P.axeDist.d, 26, COL.cora, 2, `θ = ${deg(P.theta)}`, 'cora');
}
function dessinPlanOblique(P) {
  const S = P.section;
  OV.base.rect(P.coraC, P.bis.b, P.bis.c, 52, S.largeur / 2 + 16, COL.plane, 0.07);
  OV.base.label('deformity plane', V.add(P.coraC, V.add(V.mul(P.bis.b, 44), V.mul(P.bis.c, S.largeur / 2 + 16))), 'plane');
}
function dessinBissectrice3D(P, avecACA = true) {
  const C = P.coraC, S = P.section, c = P.bis.c, n = P.bis.n;
  OV.base.seg(V.add(C, V.mul(c, -(S.ccv + 14))), V.add(C, V.mul(c, S.cvx + 14)), COL.bis, 2.6);
  OV.base.rect(C, c, n, S.largeur / 2 + 10, S.profondeur / 2 + 10, COL.bis, 0.1, false);
  if (avecACA) {
    const a = V.add(C, V.mul(n, -(S.profondeur / 2 + 18))), b = V.add(C, V.mul(n, S.profondeur / 2 + 18));
    OV.base.seg(a, b, COL.cora, 2.6, { dashed: true, dashSize: 4, gapSize: 3 });
    OV.base.label('ACA', V.add(a, V.mul(n, -6)), 'cora');
  }
}
// orientation of the ACA in the transverse plane: angle ψ with the craniocaudal direction
function dessinPsi(P) {
  const C = P.coraC, n = P.bis.n, S = P.section;
  const nT = V.norm([n[0], 0, n[2]]), z = [0, 0, Math.sign(nT[2]) || 1];
  const r = S.profondeur / 2 + 14;
  OV.base.seg(V.add(C, V.mul(z, -r)), V.add(C, V.mul(z, r)), COL.fg3, 1.4, { dashed: true, dashSize: 3, gapSize: 3 });
  OV.base.label('craniocaudal direction', V.add(C, V.mul(z, -(r + 8))), '');
  if (P.psi > 0.5) OV.base.arc3(C, z, nT, r - 4, COL.cora, 2, `ψ = ${deg(P.psi)}`, 'cora');
}
function dessinOsteo3D(P, kind, avecEtiquettes = true) {
  const O = P.osteo[kind], S = P.section, H = O.charniere, n = P.bis.n;
  OV.base.seg(V.add(H, V.mul(n, -(S.profondeur / 2 + 12))), V.add(H, V.mul(n, S.profondeur / 2 + 12)), COL.hinge, 3);
  OV.base.dot(H, avecEtiquettes ? 0.9 : 1.4, COL.hinge);
  const versOs = kind === 'fermeture' ? P.bis.c : V.neg(P.bis.c);       // from the hinge to the opposite cortex
  if (avecEtiquettes) OV.base.label('hinge', V.add(H, V.mul(versOs, -16)), 'hinge');
  for (const pl of O.plans) {
    const w = V.norm(V.perp(versOs, V.norm(pl.n)));
    OV.base.rect(V.add(H, V.mul(w, O.D / 2)), w, n, O.D / 2 + 5, S.profondeur / 2 + 7, COL.cut, 0.16);
  }
  if (avecEtiquettes) {
    const loin = V.add(H, V.add(V.mul(versOs, O.D + 12), V.mul(P.bis.b, 7)));     // slightly towards distal
    OV.base.label(`${kind === 'fermeture' ? 'wedge base' : 'opening'} ${mm(O.base)}`, loin, 'cut');
    if (O.plans.length === 2) {                         // angle between the two cuts = θ
      const [w1, w2] = O.plans.map((pl) => V.norm(V.perp(versOs, V.norm(pl.n))));
      OV.base.arc3(H, w1, w2, O.D * 0.62, COL.cut, 2);
      OV.base.label(`${deg(O.angleCoupes)} between the cuts`, V.add(H, V.add(V.mul(V.norm(V.add(w1, w2)), O.D * 0.5), V.mul(P.bis.b, -7))), 'cut');
    }
  }
}
function dessinBroches(P, kind) {
  const O = P.osteo[kind], liste = O.brochesReduction || O.broches;
  for (const frag of ['proximal', 'distal']) {
    const bb = liste.filter((x) => x.fragment === frag);
    if (!bb.length) continue;
    const m = V.mul(bb.reduce((a, x) => V.add(a, x.point), [0, 0, 0]), 1 / bb.length);
    const calque = frag === 'proximal' ? OV.base : OV.dist;
    calque.label(`${frag} pin${bb.length > 1 ? 's' : ''}`, V.add(m, V.mul(bb[0].dir, -(P.section.largeur / 2 + 24))), 'pin');
  }
}

// ------------------------------------------------------------ normal angles --
// Role of each angle (view, lines that form it, direction of a difference when established in the publications cited)
const SENS_ANGLE = {
  aLPFA: 'hip, front view: anatomical axis / line from the centre of the head to the greater trochanter',
  aLDFA: 'stifle, front view: anatomical axis / line of the condyles; too low = distal valgus, too high = distal varus',
  varusFem: 'front view: deviation of the line of the condyles from the perpendicular to the anatomical axis (aLDFA − 90°)',
  aCdDFA: 'stifle, side view: distal anatomical axis / condylar line (procurvatum, recurvatum)',
  mMPTA: 'stifle, front view: mechanical axis / line of the plateaus; too high = proximal valgus',
  mMDTA: 'hock, front view: mechanical axis / line of the cochlea',
  valgusTib: 'front view: angle between the two joint lines of the tibia',
  mCaPTA: 'stifle, side view: mechanical axis / line of the plateaus (tibial slope)',
  mCrDTA: 'hock, side view: mechanical axis / distal line',
  MPRA: 'elbow, front view: anatomical axis (25 → 75 %) / line of the radial head',
  LDRA: 'carpus, front view: anatomical axis (25 → 75 %) / line of the carpal surface; too low = distal valgus',
  CrPRA: 'elbow, side view: proximal axis (20 → 40 %) / craniocaudal line of the radial head',
  CdDRA: 'carpus, side view: distal axis (60 → 80 %) / craniocaudal line of the carpal surface',
  procurvatum: 'side view: angle between the axes 20 → 40 % and 60 → 80 %; the normal radius is bowed cranially',
  angulation_frontale: 'front view: angle between the same axes; + = valgus (distal part pointing laterally)',
  mMPHA: 'shoulder, front view: mechanical axis of the humerus / line of the head',
  mLDHA: 'elbow, front view: mechanical axis / line of the condyle (lateral side); too low = distal valgus',
  mCaPHA: 'shoulder, side view: mechanical axis / craniocaudal line of the head',
  mCrDHA: 'elbow, side view: mechanical axis / craniocaudal line of the condyle',
};
// The normal angles and their published references: work of the Vezzoni team and other studies; value of this bone
// converted to the “radiographic” definition of the articles.
// Radius: joint norms by breed (Kwon 2022), bowing (Duncan 2022), torsion (Kroner 2017); values of this bone
function boiteNormalesRadius(P) {
  const J = P.reel ? S.reel.json : null;
  const val = (k) => (J ? J.angles[k] : P.mesures.pre[k]);
  const cles = ['MPRA', 'LDRA', 'CrPRA', 'CdDRA'];
  const cellule = (k, m, sd) => {
    const z = (val(k) - m) / sd;
    return h('td', { title: `standard score of this bone z = ${fr(z, 1)}` }, h('span', { class: 'nw' }, `${fr(m)} ± ${fr(sd)}`), ' ', h('span', { class: `tag ${Math.abs(z) <= 2 ? 'ok' : 'bad'}` }, Math.abs(z) <= 2 ? 'in' : 'out'));
  };
  const utilisee = S.reel.raceRadius || J?.normales?.MPRA?.race || null;
  const lignesR = Object.entries(RACES_RADIUS).map(([race, N]) => h('tr', { class: race === utilisee ? 'decisif' : '' },
    h('td', {}, race + (race === utilisee ? ' ★' : '')), ...cles.map((k) => cellule(k, N[k][0], N[k][1]))));
  const table = h('table', { class: 't compact enveloppe' }, h('caption', {}, 'Normal joint angles by breed (Kwon 2022)'),
    h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, 'Breed'), ...cles.map((k) => h('th', { scope: 'col', title: SENS_ANGLE[k] }, k)))),
    h('tbody', {}, h('tr', {}, h('td', {}, h('b', {}, J ? 'This bone' : 'Bone')), ...cles.map((k) => h('td', { class: 'hi' }, deg(val(k))))), lignesR));
  const L = LITTERATURE.radius, tor = P.torsion;
  return boite('def', 'The normal angles of the radius',
    para('A <b>normal angle</b> is the usual orientation of a joint line relative to the axis of its segment. For the radius, it varies a lot between breeds (LDRA from 77 to 90°): the <b>breed of the dog</b> selects the reference (left panel; ★ = breed in use).'),
    table,
    para(`<b>Curvature</b>: the normal radius is bowed cranially (procurvatum <b>${fr(L.procurvatum.m)} ± ${fr(L.procurvatum.sd)}°</b>) and slightly in valgus (<b>${fr(L.angulation_frontale.m)} ± ${fr(L.angulation_frontale.sd)}°</b>) in small non-chondrodystrophic dogs (Duncan 2022); normal ranges 8 to 35° in the side view and 0 to 8° in the front view (Knapp 2016). This bone: procurvatum ${deg(val('procurvatum'))}, valgus ${deg(val('angulation_frontale'))}. The planning only corrects the <b>excess</b> of curvature.`),
    para(`<b>Torsion</b>: ${fr(tor.normale.m, 1)} ± ${fr(tor.normale.sd, 1)}° in healthy dogs (Kroner 2017); this bone: <b>${deg(tor.avant)}</b> (${STATUT_TORSION[tor.statut] || tor.statut}).`),
    para('<b>Definitions</b>: the angles are measured in 3D, each joint in its own frame (elbow: mediolateral axis of the radial head; carpus: long axis of the carpal surface), as on a radiograph centred on it. The proximal line of Kwon goes from the lateral edge of the radial head to the medial coronoid process of the ulna; here it goes from one edge of the radial head to the other: the MPRA is only approximately comparable.'),
    sources('kwon22', 'fox06', 'duncan22', 'knapp16', 'kroner17'));
}
function boiteNormales(P) {
  if (P.bone === 'radius') return boiteNormalesRadius(P);
  const bone = P.bone, cles = [...CLES[bone].F, ...CLES[bone].S];
  const J = P.reel ? S.reel.json : null;
  // segmented bone: angles of the bone as segmented, minus the difference of definition of the automatic landmarks;
  // synthetic bone: healthy bone of the model (exact landmarks, same definitions as the articles)
  const radio = (k) => (J ? J.angles[k] - (J.normales[k]?.ecart_definition ?? 0) : P.mesures.normal[k]);
  const ref = (r) => h('span', { class: 'nw' }, `${fr(r.m)} ± ${fr(r.sd)}`);
  const badge = (x, r) => {
    if (!r || !isNum(x)) return null;
    const z = (x - r.m) / r.sd;
    return h('span', { class: `tag ${Math.abs(z) <= 2 ? 'ok' : 'bad'}`, title: `standard score z = ${fr(z, 1)}` }, Math.abs(z) <= 2 ? 'in' : 'out');
  };
  const lit = (k) => LITTERATURE[bone][k], vez = (k) => VEZZONI_PUBLIE[bone]?.[k] || null;
  const lignes = cles.map((k) => h('tr', {},
    h('td', { title: SENS_ANGLE[k] }, k === 'varusFem' ? 'Fem. varus' : court(k)),
    h('td', { title: vez(k)?.src || 'no value in this work' }, vez(k) ? h('span', {}, ref(vez(k)), ' ', badge(radio(k), vez(k))) : 'n/a'),
    h('td', { title: lit(k).src }, h('span', {}, ref(lit(k)), ' ', badge(radio(k), lit(k)))),
    h('td', { class: 'hi' }, deg(radio(k)))));
  if (bone === 'tibia') {                // slope of the tibial plateau, the quantity used in the work of the Vezzoni team
    const tpa = 90 - radio('mCaPTA'), dans = tpa >= 20.4 && tpa <= 30.8;
    lignes.push(h('tr', {},
      h('td', { title: 'slope of the tibial plateau (Slocum), side view: TPA = 90° − mCaPTA' }, 'TPA'),
      h('td', { title: 'Guénégo, Vezzoni and Vezzoni 2021: 40 healthy Labradors (median and range)' }, h('span', {}, h('span', { class: 'nw' }, '26.3 (20.4 to 30.8)'), ' ', h('span', { class: `tag ${dans ? 'ok' : 'bad'}` }, dans ? 'in' : 'out'))),
      h('td', { title: 'Wilke et al. 2002: healthy Greyhounds 22.5°, healthy Labradors 28.0° (means)' }, h('span', { class: 'nw' }, '22.5 (Greyhound)')),
      h('td', { class: 'hi' }, deg(tpa))));
  }
  const table = h('table', { class: 't compact enveloppe' }, h('caption', {}, 'Normal angles: published references'),
    h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, 'Angle'), h('th', { scope: 'col' }, 'Vezzoni'), h('th', { scope: 'col' }, 'Other studies'),
      h('th', { scope: 'col' }, J ? 'This bone*' : 'Healthy bone*'))),
    h('tbody', {}, lignes));
  const nVez = cles.filter((k) => vez(k)).length;
  const dansVez = cles.filter((k) => vez(k) && Math.abs(radio(k) - vez(k).m) <= 2 * vez(k).sd).length;
  const dansLit = cles.filter((k) => isNum(radio(k)) && Math.abs(radio(k) - lit(k).m) <= 2 * lit(k).sd).length;
  return boite('def', 'Normal angles: work of Vezzoni and other studies',
    para('A <b>normal angle</b> is the usual orientation of a joint line relative to the axis of its segment. It is used twice in the Paley method: to build the axis of a deformed segment from its joint line, and to detect a deformity. Hover over a row for the definition of the angle and the source of each value.'),
    table,
    h('p', { class: 'src' }, `* value ${J ? 'of this bone as segmented' : 'of the healthy bone of the model'} converted to the radiographic definition of the articles${J ? ' (3D measurement − definition offset of the automatic landmarks)' : ''}; “in” = within 2 standard deviations (TPA: within the published range).`),
    para('<b>Work of the Vezzoni team</b> (Clinica Veterinaria Vezzoni, Cremona):'),
    h('ul', {},
      h('li', { html: '<b>aLDFA 94 ± 3.3°</b>: below, distal valgus of the femur (inclusion criterion for hemiepiphysiodesis, Vezzoni L 2022). This is the value of the German Shepherd in Tomlinson 2007, the lowest of the four breeds studied.' }),
      h('li', { html: '<b>mMPTA 93.3 ± 1.78°</b>: above, proximal valgus of the tibia (Olsen, Vezzoni 2016, after Dismukes 2007). In their series of TPLO with a medial closing wedge, the valgus tibias had 101° (98 to 107°), brought back to 92.8° (88 to 97°) (Vezzoni L 2020).' }),
      h('li', { html: '<b>Slope of the tibial plateau</b>: in 40 healthy Labradors over 11 years old, TPA 26.3° (20.4 to 30.8°) and AMA angle (distal anatomical axis of the tibia / mechanical axis, side view) 0.99° (0 to 3.39°); in dogs operated on for cranial cruciate ligament rupture, TPA ≈ 30 to 31° and AMA ≈ 3° (Guénégo, Vezzoni 2021 and 2025). The AMA angle is not measured by the application yet.' }),
      h('li', { html: '<b>Pes varus of the Dachshund</b>: mMDTA 62° (52 to 70°) before correction and 82° (76 to 87°) after, undercorrection is common (Petazzoni, Vezzoni 2012): these are pathological values, not a norm.' })),
    para('<b>Other studies</b>, for the angles not given by this work and for comparison: Tomlinson 2007 (femur, four breeds: aLDFA from 94 to 98°); Dismukes 2007 and 2008 (tibia, front and side views) and Dismukes 2008b (whole limb: mMPTA 92.2 ± 1.8°, mMDTA 95.9 ± 2.2°); Wilke 2002 (Greyhound: TPA 22.5°, “should be considered normal”); Guénégo 2017 (AMA angle > 1.87° associated with cruciate ligament rupture); Kara 2018 (aCdDFA on CT); Brühschwein 2023 (CT: values specific to each breed).'),
    para('<b>Normal or abnormal?</b> An angle is considered abnormal beyond 2 standard deviations from the reference chosen in the left panel: “Vezzoni” (default; the angles missing from this work use the literature), “Literature” or “Breed” (including the Greyhound). The breed matters: the best control remains the healthy opposite limb of the same dog.'),
    para(`<b>The 2D/3D trap</b>: the articles measure on radiographs, the application measures in 3D with automatic landmarks. The definition offset, measured once on the healthy bone of the model (for example +9.5° for mCaPTA), is added to the published values. Check on ${J ? 'this healthy bone' : 'the healthy bone of the model'}: ${dansVez} of ${nVez} angle${nVez > 1 ? 's' : ''} within the Vezzoni limits, ${dansLit} of ${cles.length} within the literature limits.`),
    sources('vezzoni22', 'olsen16', 'guenego21', 'guenego25', 'vezzoni20', 'petazzoni', 'tomlinson', 'dismukes', 'dismukes08', 'dismukes08b', 'wilke02', 'guenego17', 'kara', 'bruhRaces'));
}

// ------------------------------------------------------------ the steps --
const ETAPES_DEF = [
  {
    id: 'cas', court: 'The case', titre: (P) => (P.reel ? `Segmented ${LeOs(P).toLowerCase()}${P.D ? ' + test deformity' : ''}: the case to plan` : `${P.cas.titre}: the case to plan`),
    // segmented bone as is: front view, where the legends of the landmarks are neatly arranged on either side of the bone
    get vue() { return PLAN && PLAN.reel && !PLAN.D ? { dir: 'cc', focus: 'os' } : { dir: 'iso', focus: 'os' }; },
    fantome: true, legende: ['ghost', 'truth'],
    dessin(P) { if (P.reel) dessinReperes(P, !P.D); dessinVerite(P); },
    texte(P) {
      if (P.reel) return texteCasReel(P);
      const v = P.validation;
      return [
        para(`The right ${LeOs(P).toLowerCase()} of the <b>synthetic model</b> (procedural bone calibrated on the published angles) carries an imposed angular deformity, whose apex is at <b>${fr(P.niveau * 100, 0)} %</b> of the length (${mm(v.niveauApex, 0)} ${depuis(P)}):`),
        lignes([
          ['Frontal plane (front view)', `${deg(P.thetaF, 0)} of ${P.frontal}`],
          ['Sagittal plane (side view)', P.sagittal === 'none' ? 'none' : `${deg(P.thetaS, 0)} of ${P.sagittal}`],
          ['True angle θ (3D)', deg(v.thetaVrai)],
          ['Orientation of the deformity plane φ', `${deg(v.phiVrai)} from the frontal plane`],
        ]),
        boite('def', 'Vocabulary',
          para('<b>Varus</b>: distal segment deviated <b>medially</b> (the angle points laterally). <b>Valgus</b>: deviated <b>laterally</b>.'),
          para('<b>Procurvatum</b>: the bone is bowed <b>cranially</b> (cranial apex, distal segment deviated caudally). <b>Recurvatum</b>: the opposite (caudal apex).')),
        P.sagittal === 'none'
          ? para('This deformity is <b>pure</b>: it lies entirely in the frontal plane. It is a textbook case; in a real patient, a sagittal component (and often a torsion) is almost always present as well.')
          : para(`As in most real patients, the deformity is <b>not pure</b>: a ${P.frontal} and a ${P.sagittal} coexist. These are not two deformities: it is <b>a single</b> angulation of θ = ${deg(v.thetaVrai)} in an <b>oblique plane</b>, of which each radiograph only sees a part.`),
        para('The healthy bone is shown as transparent. The small octahedron marks the imposed apex (ground truth): the method does not use it, we will check that it finds it.'),
        boite('def', 'What we are going to do (project workflow)',
          h('ol', {}, h('li', {}, 'Measurements: joint lines and angles in the front view, then in the side view; torsion.'),
            h('li', {}, 'Comparison with the reference values: deformity or not, type of correction.'),
            h('li', {}, 'Axes of the segments and CORA (front, side), true angle θ in 3D, bisector and ACA.'),
            h('li', {}, 'Type of osteotomy and Paley rule (rule 1 by default; d1 and T_max chosen by the surgeon), simulation, check.'),
            h('li', {}, 'Part 2: cutting and reduction guides.'))),
        sources('paley', 'shihtzu'),
      ];
    },
  },
  {
    id: 'F-jol', court: 'Frontal: joint lines', titre: () => 'Front view: joint orientation lines', vue: { dir: 'cc', focus: 'os' }, plan2D: 'F', legende: ['plan', 'joint'],
    dessin(P) { planVue(P, 'F'); dessinOrientation(P, 'F'); dessinJOL(P, 'F'); etiquettesJOL(P, 'F'); },
    texte(P) {
      const M = P.mesures;
      const commun = [
        para('We start with the <b>craniocaudal view</b> (front view), as on a radiograph or a CT reconstruction in the frontal plane. The camera is orthographic: the angles seen on the screen are the true angles <b>projected</b> on this plane. For this right limb, <b>medial is on the right</b> of the screen.'),
      ];
      if (P.bone === 'radius') {
        return [...commun,
          para('<b>Proximal JOL</b>: line joining the medial and lateral edges of the articular surface of the <b>radial head</b> (facing the humerus). <b>Distal JOL</b>: line joining the medial and lateral edges of the <b>carpal surface</b> of the radius.'),
          para('Each articular surface is found by <b>contact</b> with the neighbouring bone (humerus, carpus) then summarised by its mean plane; its edges are taken along the joint\'s <b>own</b> mediolateral axis, as on a radiograph centred on the elbow or on the carpus: the torsion of the forearm does not distort the angles.'),
          sources('fox06', 'kwon22')];
      }
      if (P.bone === 'humerus') {
        return [...commun,
          para('<b>Proximal JOL</b>: chord of the articular surface of the <b>humeral head</b> (medial and lateral edges). <b>Distal JOL</b>: tangent to the most distal points of the <b>condyle</b> (medial trochlea, lateral capitulum).'),
          para('The humerus is measured with its <b>mechanical axis</b>, from the centre of the head to the centre of the condyle, like the tibia: the angles mMPHA (medial side, proximal) and mLDHA (lateral side, distal) are read in the next step.'),
          sources('wood14', 'shihtzuHum')];
      }
      if (P.bone === 'tibia') {
        const dv = M.pre.valgusTib - M.normal.valgusTib;
        const phraseV = anormal(P, 'valgusTib')
          ? `It has ${dv < 0 ? 'decreased' : 'increased'} by <b>${deg(Math.abs(dv))}</b>: this is the <b>frontal</b> component of the deformity. It gives the size of the deformity in the front view, not its <b>location</b>, nor what happens in the side view.`
          : `Deviation from the reference: ${degS(dv)}, within the norms (± ${deg(2 * P.sdRef.valgusTib)}). In the front view, no clear frontal deformity.`;
        return [...commun,
          para('<b>Proximal JOL</b>: line joining the subchondral concavities of the medial and lateral tibial plateaus. <b>Distal JOL</b>: line joining the medial and lateral grooves of the tibial cochlea.'),
          boite('def', 'Tibial valgus (IMAIOS)', para('“Angle created between the proximal joint orientation line of the tibia and the distal joint orientation line of the tibia”, measured on a craniocaudal view.'), sources('imaiosValgus', 'newman')),
          tableMesures(P, M.pre, 'Angle between the two JOLs', ['valgusTib']),
          para(phraseV),
          boite('def', 'Valid radiograph (IMAIOS)', para('Tibia perpendicular to the beam; medial and lateral cortices of the femur passing through the middle of the fabellae; medial edge of the calcaneus aligned with the intermediate ridge of the tibial cochlea.'), sources('imaiosMDTA')),
        ];
      }
      return [...commun,
        para('<b>Proximal JOL</b>: line joining the centre of the femoral head to the tip of the greater trochanter. <b>Distal JOL</b>: tangent to the most distal points of the medial and lateral condyles.'),
        para('These lines are the reference for the joint angles of the femur (aLPFA and aLDFA), measured in the next step relative to the anatomical axis.'),
        boite('def', 'Valid radiograph (IMAIOS)', para('Ventrodorsal view, hips extended: symmetrical pelvis, femoral cortices centred on the fabellae, patellae centred in the trochleae. These criteria exist because a rotation of the limb on the table changes the measured angles (see the “torsion” step).'), sources('imaiosMecaF', 'tomlinson')),
      ];
    },
  },
  {
    id: 'F-ang', court: 'Frontal: joint angles', titre: (P) => (mecanique(P) ? 'Front view: mechanical axis and angles' : 'Front view: anatomical axis and angles'), vue: { dir: 'cc', focus: 'os' }, plan2D: 'F', legende: ['joint', 'mech'],
    dessin(P) { dessinJOL(P, 'F', 0.55); dessinAxeGlobal(P, 'F'); },
    texte(P) {
      const M = P.mesures, d = (k) => M.pre[k] - M.normal[k];
      if (P.bone === 'radius') {
        return [
          boite('def', 'Anatomical axes of the radius (Fox 2006, Kwon 2022)', para('Perpendiculars to the shaft are drawn at <b>20, 25, 40, 60, 75 and 80 %</b> of its length and their midpoints are taken. In the front view the radius is almost straight: a single axis, through the midpoints at 25 and 75 %, is used for the angles <b>MPRA</b> (medial side, with the line of the radial head) and <b>LDRA</b> (lateral side, with the line of the carpal surface). The angle between the axes 20 → 40 % and 60 → 80 % (valgus) is normally 4.8 ± 2.5° (Duncan 2022).'), sources('fox06', 'kwon22', 'duncan22')),
          tableMesures(P, M.pre, 'Measurements in the frontal plane', CLES.radius.F),
          tousNormaux(P, CLES.radius.F)
            ? para(`Deviations from the reference: MPRA ${degS(d('MPRA'))}, LDRA ${degS(d('LDRA'))}, valgus ${degS(d('angulation_frontale'))}: within the norms.`)
            : para(`${horsNormes(P, CLES.radius.F)}${anormal(P, 'LDRA') ? `: the carpal surface is tilted (<b>distal ${d('LDRA') < 0 ? 'valgus' : 'varus'}</b>, LDRA ${d('LDRA') < 0 ? 'decreased' : 'increased'})` : ''}. The 25 → 75 % axis goes through the deformity: it does not tell <b>where</b> it is; so one axis is built per segment.`),
        ];
      }
      if (P.bone === 'humerus') {
        return [
          boite('def', 'Mechanical axis of the humerus (Wood 2014)', para('It goes from the <b>centre of the humeral head</b> to the <b>centre of the condyle</b>. <b>mMPHA</b>: angle, on the medial side, between this axis and the proximal JOL. <b>mLDHA</b>: angle, on the <b>lateral</b> side, between this axis and the distal JOL.'), sources('wood14', 'shihtzuHum')),
          tableMesures(P, M.pre, 'Measurements in the frontal plane', CLES.humerus.F),
          tousNormaux(P, CLES.humerus.F)
            ? para(`Deviations from the reference: ${degS(d('mMPHA'))} and ${degS(d('mLDHA'))}, within the norms. One axis is still built per segment: this is what will tell whether the two segments are aligned.`)
            : para(`The angles deviate from the reference (mMPHA ${degS(d('mMPHA'))}, mLDHA ${degS(d('mLDHA'))}): the deformity is <b>between the two joints</b>. The mechanical axis of the whole bone goes through it without telling <b>where</b> it is: so one axis is built per segment.`),
        ];
      }
      if (P.bone === 'tibia') {
        return [
          boite('def', 'Mechanical axis of the tibia (IMAIOS)', para('In the frontal plane, it goes from the centre of the intercondylar eminence to the most distal point of the intermediate ridge of the tibial cochlea. mMPTA and mMDTA are the angles, on the <b>medial side</b>, between this axis and the proximal or distal JOL.'), sources('imaiosMeca', 'imaiosMPTA', 'dismukes')),
          tableMesures(P, M.pre, 'Measurements in the frontal plane', CLES.tibia.F),
          tousNormaux(P, ['mMPTA', 'mMDTA'])
            ? para(`Deviations from the reference: ${degS(d('mMPTA'))} and ${degS(d('mMDTA'))}, within the norms. One axis is still built per segment: this is what will tell whether the two segments are aligned.`)
            : para(`The angles deviate from the reference (${degS(d('mMPTA'))} and ${degS(d('mMDTA'))}): the deformity is <b>between the two joints</b>. But the mechanical axis of the whole bone goes through the deformity: it does not tell <b>where</b> it is. So one axis is built per segment.`),
        ];
      }
      return [
        boite('def', 'Anatomical axis of the femur', para('Two lines perpendicular to the shaft are drawn, at <b>1/3</b> and <b>1/2</b> of the length of the femur, and their midpoints are joined (medial and lateral edges of the outline).'), sources('tomlinson')),
        tableMesures(P, M.pre, 'Measurements in the frontal plane', CLES.femur.F),
        anormal(P, 'aLDFA')
          ? para(`${anormal(P, 'aLPFA') ? `The aLPFA also deviates (${degS(d('aLPFA'))}).` : 'The aLPFA is normal: the proximal segment is healthy.'} The aLDFA is ${deg(M.pre.aLDFA)} instead of ${deg(M.normal.aLDFA)} (${degS(d('aLDFA'))}): the deformity is <b>distal</b>, and it is a <b>${d('aLDFA') > 0 ? 'varus' : 'valgus'}</b> (aLDFA ${d('aLDFA') > 0 ? 'increased' : 'decreased'}).`)
          : para(`aLPFA ${degS(d('aLPFA'))} and aLDFA ${degS(d('aLDFA'))} relative to the reference: ${anormal(P, 'aLPFA') ? 'the aLPFA is outside the norms (proximal segment)' : 'within the norms'}; no clear distal varus or valgus.`),
        boite('def', 'Femoral varus angle (IMAIOS)', para(`Angle between the anatomical axis and the perpendicular to the distal JOL, that is aLDFA − 90°. Here ${deg(M.pre.varusFem)} against ${deg(M.normal.varusFem)} on the healthy bone.`), sources('imaiosVarusF')),
      ];
    },
  },
  {
    id: 'F-cora', court: 'Frontal: axes and CORA', titre: () => 'Front view: axes of the segments and frontal CORA', vue: { dir: 'cc', focus: 'os' }, plan2D: 'F', legende: ['joint', 'prox', 'dist', 'cora'],
    dessin(P) {
      dessinJOL(P, 'F', 0.45);
      dessinAxe(P, 'F', 'prox', true); dessinAxe(P, 'F', 'dist', true);
      if (mecanique(P)) arcArticulaire(P, 'F', 'prox', P.axeProx, P.L, OV.base, COL.prox, ' (normal)');
      else if (P.bone === 'radius') for (const f of [20, 40]) OV.base.dot(VUE.F.to2(P.L[`rad_shaft_${f}`]), 1.6, COL.prox);
      else for (const m of P.milieux) OV.base.dot(m.F.mid, 1.6, COL.prox);
      arcArticulaire(P, 'F', 'dist', P.axeDist, P.L, OV.dist, COL.dist, ' (normal)');
      dessinCORA2D(P, 'F');
    },
    texte(P) {
      const n = P.mesures.normal, pr = P.proj.F;
      const axes = P.bone === 'radius' ? paraAxesRadius(P) : P.bone === 'humerus'
        ? para(`<b>Proximal axis</b>: from the centre of the head, line making the <b>normal mMPHA angle (${deg(n.mMPHA)})</b> with the proximal JOL. <b>Distal axis</b>: from the centre of the condyle, line making the <b>normal mLDHA angle (${deg(n.mLDHA)})</b> with the distal JOL.${P.reference === 'normales' ? '' : ' With the healthy bone as reference, both axes pass through the axis of the rotation that separates the two segments (healthy bone registered on each segment), in the middle of the shaft: the mechanical axis of the humerus runs outside the shaft (caudal head).'}`)
        : P.bone === 'tibia'
        ? para(`<b>Proximal axis</b>: from the eminence, line making the <b>normal mMPTA angle (${deg(n.mMPTA)})</b> with the proximal JOL. <b>Distal axis</b>: from the intermediate ridge, line making the <b>normal mMDTA angle (${deg(n.mMDTA)})</b> with the distal JOL.`)
        : para(`<b>Proximal axis</b>: the anatomical axis (the proximal segment is healthy). <b>Distal axis</b>: the distal segment is too short to take shaft midpoints; so we start from the distal JOL with the <b>normal aLDFA (${deg(n.aLDFA)})</b>.`);
      return [
        axes,
        boite('def', 'Paley principle', para(`The axis of a segment is built from its joint line and from the <b>normal</b> joint angle. Reference used here: <b>${nomRef(P)}</b>. In clinical practice: healthy opposite limb, or published values (work of the Vezzoni team, other studies, values by breed).`),
          P.reference === 'normales' && P.bone === 'femur' ? para('Femur: the distal axis starts from the distal JOL in the front view as on the healthy bone of the model; in the side view, it crosses the proximal axis at the level of the frontal CORA (a single angulation: same levels in both views). The canine femur is naturally bowed cranially: a side-view template would be wrong from one dog to another.') : null,
          sources('paley', 'dismukes', 'tomlinson')),
        P.typeF === 'none'
          ? para(`In the front view, the two axes are almost parallel (F = ${deg(Math.abs(pr.angle), 2)}): <b>no frontal component</b>.`)
          : para(`The <b>frontal CORA</b> is the intersection of the two axes in the front view. The angle between them is the <b>frontal component</b>: <b>F = ${deg(Math.abs(pr.angle))}</b> of ${P.typeF}${pr.niveau !== null ? `, at ${mm(pr.niveau, 0)} ${depuis(P)}` : ''}.`),
        P.typeS === 'none' ? null : boite('def', 'What the front view does not see',
          para(`The distal segment is also tilted ${P.typeS === 'procurvatum' ? 'caudally' : 'cranially'}, that is <b>perpendicular to the screen</b>. In the front view this tilt is invisible: the side view is needed.`),
          para(`The “(normal)” arcs are ${deg(arcValeur(P, 'F', 'dist'))} instead of ${deg(n[SPEC[P.bone].F.dist.cle])} for the distal segment: when a segment is tilted out of the plane, its <b>projected</b> angle changes slightly. This is why the program builds the axes in 3D (complete joint frame) and only shows their projection here.`)),
      ];
    },
  },
  {
    id: 'S-ang', court: 'Sagittal: lines and angles', titre: () => 'Side view: joint lines and angles', vue: { dir: 'ml', focus: 'os' }, plan2D: 'S', legende: ['plan', 'joint', 'mech'],
    dessin(P) { planVue(P, 'S'); dessinOrientation(P, 'S'); dessinJOL(P, 'S'); etiquettesJOL(P, 'S'); dessinAxeGlobal(P, 'S'); },
    texte(P) {
      const M = P.mesures, d = (k) => M.pre[k] - M.normal[k];
      const intro = para('The bone is turned by 90°: <b>mediolateral view</b> (side view), cranial on the right of the screen. Exactly the same work is repeated in the <b>sagittal plane</b>.');
      if (P.bone === 'radius') {
        return [intro,
          boite('def', 'Sagittal angles of the radius (Fox 2006, Kwon 2022)', para('The canine radius is naturally <b>bowed cranially</b>: in the side view, <b>two axes</b> are used, proximal (midpoints at 20 and 40 %) and distal (midpoints at 60 and 80 %). <b>CrPRA</b>: cranial angle between the proximal axis and the craniocaudal line of the radial head. <b>CdDRA</b>: caudal angle between the distal axis and the craniocaudal line of the carpal surface. <b>Procurvatum</b>: angle between the two axes (16.8 ± 4.1° in small non-chondrodystrophic dogs, Duncan 2022; 8 to 35° according to Knapp 2016).'), sources('fox06', 'kwon22', 'duncan22', 'knapp16')),
          tableMesures(P, M.pre, 'Measurements in the sagittal plane', CLES.radius.S),
          tousNormaux(P, CLES.radius.S)
            ? para(`Within the norms (CrPRA ${degS(d('CrPRA'))}, CdDRA ${degS(d('CdDRA'))}, procurvatum ${degS(d('procurvatum'))}): the curvature of the radius is normal, no clear sagittal component.`)
            : para(`${horsNormes(P, CLES.radius.S)}${anormal(P, 'procurvatum') ? `: the radius is <b>too bowed</b> cranially` : ''}. It is the <b>excess</b> over the normal curvature that is corrected, not the curvature itself.`),
        ];
      }
      if (P.bone === 'humerus') {
        return [intro,
          boite('def', 'Sagittal angles of the humerus (Wood 2014)', para('<b>Proximal JOL</b>: cranial and caudal edges of the articular surface of the head (it faces caudoproximally). <b>Distal JOL</b>: cranial and caudal edges of the articular surface of the condyle. <b>mCaPHA</b>: caudal angle between the mechanical axis and the proximal JOL (43.3 ± 5.4°). <b>mCrDHA</b>: cranial angle between the axis and the distal JOL (71.9 ± 4.0°; 72.9 ± 7.8° for Smith 2017).'), sources('wood14', 'smith17', 'shihtzuHum')),
          tableMesures(P, M.pre, 'Measurements in the sagittal plane', CLES.humerus.S),
          tousNormaux(P, CLES.humerus.S)
            ? para(`Both angles are within the norms (${degS(d('mCaPHA'))}, ${degS(d('mCrDHA'))}): <b>no</b> clear <b>sagittal component</b>.`)
            : para(`${horsNormes(P, CLES.humerus.S)}: ${anormal(P, 'mCaPHA') && !anormal(P, 'mCrDHA') ? 'the proximal segment is the one tilted' : !anormal(P, 'mCaPHA') ? 'the distal segment is tilted' : 'both segments are tilted'} in the sagittal plane${P.typeS !== 'none' ? ` (<b>${P.typeS}</b>)` : ''}.`),
        ];
      }
      if (P.bone === 'tibia') {
        return [intro,
          boite('def', 'Sagittal angles of the tibia (Dismukes 2008)', para('<b>Proximal JOL</b>: slope of the medial tibial plateau (cranial and caudal edges). <b>Distal JOL</b>: cranial and caudal edges of the distal articular surface. <b>mCaPTA</b>: caudal angle between the mechanical axis and the proximal JOL (plateau slope TPA = 90° − mCaPTA). <b>mCrDTA</b>: cranial angle between the axis and the distal JOL.'), sources('dismukes08')),
          tableMesures(P, M.pre, 'Measurements in the sagittal plane', CLES.tibia.S),
          tousNormaux(P, CLES.tibia.S)
            ? para(`Both angles are within the norms (${degS(d('mCaPTA'))}, ${degS(d('mCrDTA'))}): <b>no</b> clear <b>sagittal component</b>. This check is essential: without the side view, a deformity cannot be said to be purely frontal.`)
            : para(`${horsNormes(P, CLES.tibia.S)}: ${anormal(P, 'mCaPTA') && !anormal(P, 'mCrDTA') ? 'the proximal segment (plateau slope) is the one tilted' : !anormal(P, 'mCaPTA') ? 'the plateau slope is normal, the distal segment is tilted' : 'both segments are tilted'} in the sagittal plane${P.typeS !== 'none' ? ` (<b>${P.typeS}</b>)` : ''}.`),
        ];
      }
      return [intro,
        para('The proximal segment is still described by the <b>anatomical axis</b> (midpoints of the cranial and caudal edges of the shaft at 1/3 and 1/2). For the distal segment, a <b>sagittal JOL</b> is drawn from the bottom of the trochlea (distal end) to the middle of the caudal points of the condyles.'),
        boite('def', 'aCdDFA (caudal distal angle of the femur)', para(`Angle, on the caudal side, between the anatomical axis and the distal sagittal JOL. Kara et al. (2018, 3D-CT, 75 femurs) report a distal procurvatum angle “CDFA” of 89.1 to 91.9° (95 % CI) with a similar but not identical definition: the reference used here is ${P.reference === 'normales' ? `the healthy bone of the model measured with the automatic landmarks (${deg(P.mesures.normal.aCdDFA)})` : P.reel ? 'the bone before the test deformity' : 'the value of the healthy bone of the model (96.4°)'}.`), sources('kara')),
        tableMesures(P, M.pre, 'Measurement in the sagittal plane', CLES.femur.S),
        !anormal(P, 'aCdDFA')
          ? para(`The angle is within the norms (${degS(d('aCdDFA'))}): <b>no</b> clear <b>sagittal component</b>. Without this view, a deformity could not be said to be purely frontal.`)
          : para(`The aCdDFA deviates by ${degS(d('aCdDFA'))}: the distal segment is tilted in the sagittal plane${P.typeS !== 'none' ? ` (<b>${P.typeS}</b>)` : ''}. Note: the canine femur is naturally bowed cranially; it is the deviation from the reference that counts, not the curvature itself.`),
      ];
    },
  },
  {
    id: 'S-cora', court: 'Sagittal: axes and CORA', titre: () => 'Side view: axes of the segments and sagittal CORA', vue: { dir: 'ml', focus: 'os' }, plan2D: 'S', legende: ['joint', 'prox', 'dist', 'cora'],
    dessin(P) {
      dessinJOL(P, 'S', 0.45);
      dessinAxe(P, 'S', 'prox', true); dessinAxe(P, 'S', 'dist', true);
      if (mecanique(P)) arcArticulaire(P, 'S', 'prox', P.axeProx, P.L, OV.base, COL.prox, ' (normal)');
      else if (P.bone === 'radius') for (const f of [20, 40]) OV.base.dot(VUE.S.to2(P.L[`rad_shaft_${f}`]), 1.6, COL.prox);
      else for (const m of P.milieux) OV.base.dot(m.S.mid, 1.6, COL.prox);
      arcArticulaire(P, 'S', 'dist', P.axeDist, P.L, OV.dist, COL.dist, ' (normal)');
      dessinCORA2D(P, 'S');
    },
    texte(P) {
      const pr = P.proj.S, v = P.validation;
      if (P.typeS === 'none') {
        return [
          para('The proximal and distal axes, built as in the front view but with the normal sagittal angles, are <b>parallel</b> in the side view: they do not cross, there is <b>no sagittal CORA</b>.'),
          para(`Sagittal component: S = ${deg(Math.abs(pr.angle), 2)}. The deformity lies entirely in the frontal plane: the true angle is F = ${deg(P.theta)} and the correction axis (ACA) will be craniocaudal.`),
          boite('def', 'To remember', para('A deformity is only “pure” if it has been checked in <b>both views</b>. The same case with a procurvatum or a recurvatum (left panel) shows it.')),
        ];
      }
      return [
        para(`In the side view, the axes cross at the <b>sagittal CORA</b>. The angle between them is the <b>sagittal component</b>: <b>S = ${deg(Math.abs(pr.angle))}</b> of ${P.typeS}.`),
        lignes([
          ['Level of the frontal CORA', mm(v.niveauF, 1)],
          ['Level of the sagittal CORA', mm(v.niveauS, 1)],
          ['Difference between the two levels', mm(Math.abs(v.niveauF - v.niveauS), 1)],
        ]),
        v.niveauF !== null && v.niveauS !== null && Math.abs(v.niveauF - v.niveauS) < 10
          ? para('The two CORAs are at the <b>same level</b>: this is the signature of a <b>single</b> angulation in an oblique plane (and not of two distinct deformities). If the levels clearly differed, it would be the sign of a translation or of two apices (Paley).')
          : para('The two CORAs are <b>not at the same level</b>: this is the sign of a translation, of two apices (the program only plans one), or of nearly parallel axes (small, poorly defined angulation). The 3D CORA (next step) takes the middle of the common perpendicular to the two axes.'),
        sources('paley', 'dismukes08'),
      ];
    },
  },
  {
    id: 'obl', court: 'True angle (3D)', titre: () => 'In 3D: true angle and deformity plane', vue: { dir: 'aca', focus: 'cora', r: 72 }, transparence: 0.45, legende: ['prox', 'dist', 'cora', 'oblique', 'truth'],
    dessin(P) { dessinPlanOblique(P); axe3D(P, 'prox', true); axe3D(P, 'dist', true); dessinCORA3D(P); dessinVerite(P); },
    texte(P) {
      const v = P.validation;
      const vF = M3.mv(M3.axisAngle([0, 0, 1], -P.Fm * RAD), P.axeDist.d);
      const resteF = V.angle(P.axeProx.d, vF);
      return [
        para('The view looks <b>perpendicular to the deformity plane</b> (along the ACA): θ appears in true size. Rotate the view (click and drag, or 3D button) to see that this plane is oblique.'),
        para(`In 3D, the proximal and distal axes cross at the <b>CORA</b> (middle of their common perpendicular; distance between the axes ${mm(v.delta, 2)}). They define a plane: the <b>deformity plane</b> (in pink). The angle between them, measured <b>in this plane</b>, is the <b>true angle θ = ${deg(P.theta)}</b>.`),
        h('table', { class: 't' }, h('caption', {}, 'From the two views to the oblique plane'),
          h('tbody', {},
            h('tr', {}, h('td', {}, 'Frontal component F (front view)'), h('td', { class: 'hi' }, compF(P))),
            h('tr', {}, h('td', {}, 'Sagittal component S (side view)'), h('td', { class: 'hi' }, compS(P))),
            h('tr', {}, h('td', {}, 'θ from the formula tan²θ = tan²F + tan²S'), h('td', { class: 'hi' }, deg(P.theta2D, 2))),
            h('tr', {}, h('td', {}, 'θ measured directly in 3D'), h('td', { class: 'hi' }, deg(P.theta, 2))),
            P.D ? h('tr', {}, h('td', {}, 'imposed θ (ground truth)'), h('td', {}, deg(v.thetaVrai, 2))) : null,
            h('tr', {}, h('td', {}, 'Orientation φ = atan(tan S / tan F)'), h('td', { class: 'hi' }, `${deg(P.phi)} from the frontal plane`)))),
        P.theta < THETA_MIN ? boiteSansOsteo(P) : para(`The apex is on the <b>${sens3(P.bis.c)}</b> side: this is the direction of the convexity. φ = 0° would be a pure ${P.Fm < 0 ? 'varus' : 'valgus'}, φ = 90° a pure ${P.Sm >= 0 ? 'procurvatum' : 'recurvatum'}.`),
        boiteExercice(P),
        P.typeS === 'none' || P.typeF === 'none' ? null : boite('def', 'The trap of “view by view” planning',
          para(`If only what the front view shows is corrected (a wedge of F = ${deg(Math.abs(P.Fm))} with a craniocaudal hinge), <b>${deg(resteF)}</b> of angulation remain, almost all of it in the sagittal plane.`),
          para(`Two successive wedges (F then S) would remove ${deg(Math.abs(P.Fm) + Math.abs(P.Sm))} of angle in total; <b>a single oblique wedge of θ = ${deg(P.theta)}</b> is enough and corrects both components at once.`)),
        sources('paley', 'qatu', 'shihtzu'),
      ];
    },
  },
  {
    id: 'bis', court: 'Bisector and ACA', titre: () => 'Bisector plane and correction axis (ACA)', vue: { dir: 'haut', focus: 'cora', r: 46 }, transparence: 0.4, legende: ['prox', 'dist', 'cora', 'bis', 'aca'],
    dessin(P) { axe3D(P, 'prox', true, { opacity: 0.8 }); axe3D(P, 'dist', true, { opacity: 0.8 }); dessinCORA3D(P, false); dessinBissectrice3D(P); dessinPsi(P); },
    texte(P) {
      return [
        para('The <b>transverse bisector plane</b> passes through the CORA and divides the angle θ in two. It crosses the bone from one cortex to the other (yellow line: the transverse bisector, in the deformity plane).'),
        P.osteoPossible ? null : boiteSansOsteo(P),
        para(`The <b>ACA</b> (angular correction axis) is the line around which the distal segment will be rotated: it is <b>perpendicular to the deformity plane</b>. For a pure varus or valgus it would be craniocaudal; here it is turned by <b>ψ = ${deg(P.psi)}</b> in the transverse plane.`),
        boite('def', 'Paley rule', para('Every point of the transverse bisector is an equivalent CORA: if the hinge (the ACA) is placed on it, the rotation realigns the axes <b>without translation</b>. The hinge can therefore be placed anywhere on this line: this is what decides between an opening, a closing or a neutral wedge.'), sources('paley')),
        para(`Width of the bone along the bisector: <b>${mm(P.section.largeur)}</b> (${mm(P.section.cvx)} on the convex, ${sens3(P.bis.c)} side, ${mm(P.section.ccv)} on the concave, ${sens3(P.bis.ccv)} side).`),
        P.psi > 0.5 ? boite('def', 'Why it matters for the guide', para(`A badly oriented hinge also changes the neighbouring plane: in human surgery, a tibial opening wedge whose hinge is badly oriented changes the slope of the plateau (≈ 2° of slope per millimetre of cranial opening error). The guide must therefore impose the 3D orientation of the hinge, here ψ = ${deg(P.psi)}.`), sources('noyes', 'ducat')) : null,
      ];
    },
  },
  {
    id: 'osteo', court: 'Osteotomy and Paley rule', titre: () => 'Osteotomy: angle and cuts', vue: { dir: 'aca', focus: 'cora', r: 30 }, legende: ['prox', 'dist', 'bis', 'hinge', 'cut', 'wedge'],
    coupe: true,
    dessin(P, ctx) { axe3D(P, 'prox', true, { opacity: 0.8 }); axe3D(P, 'dist', true, { opacity: 0.8 }); OV.base.dot(P.cora, 0.8, COL.cora); if (!P.osteoPossible) return; dessinBissectrice3D(P, false); dessinOsteo3D(P, ctx.kind); },
    texte(P, ctx) {
      if (!P.osteoPossible) return [boiteSansOsteo(P)];
      const O = P.osteo[ctx.kind], ccv = sens3(P.bis.ccv), cvx = sens3(P.bis.c);
      if (!O) return [boiteSansOsteo(P)];
      const rec = P.recommandation;
      const choix = h('div', { class: 'seg', role: 'group', 'aria-label': 'Type of osteotomy' },
        ...['fermeture', 'ouverture'].map((k) => h('button', { type: 'button', 'aria-pressed': String(k === ctx.kind), disabled: !P.osteo[k], onclick: () => ctx.setKind(k) },
          k === 'fermeture' ? 'Closing wedge' : 'Opening wedge', rec?.kind === k ? ' ★' : '')));
      const sommet = O.charniereConservee ? '<b>Hinge</b>' : '<b>Tip of the wedge</b> (complete osteotomy: reference of the angle, the cortex is cut as well)';
      const corps = ctx.kind === 'fermeture'
        ? [para(`${sommet} on the <b>concave (${ccv})</b> cortex, ${fr(O.h, 1)} mm inside${O.charniereConservee ? ' to keep a bone bridge' : ''}.`),
          para(`<b>Two saw cuts</b> start from the hinge: one <b>perpendicular to the proximal axis</b>, the other <b>perpendicular to the distal axis</b>. The angle between the two cuts is therefore <b>θ = ${deg(O.angleCoupes)}</b>. The bone wedge between them (in red) is removed <b>through the convex (${cvx}) face</b>: this is where the blade enters, and where the guide is placed.`),
          para(`Base of the wedge on the ${cvx} cortex: <b>${mm(O.base)}</b> (= 2·D·tan(θ/2), D = ${mm(O.D)} from the hinge to the entry cortex). The bone is <b>${O.deltaOperation < 0 ? 'shortened' : 'lengthened'}</b> by ${mm(Math.abs(O.deltaOperation))}${O.coinMixte ? ` (mixed wedge: the concave side opens by ${mm(O.ouvertureCharniere)})` : ''}.`)]
        : [para(O.charniereConservee
          ? `<b>Hinge</b> on the <b>convex (${cvx})</b> cortex, ${fr(O.h, 1)} mm inside. This cortex must stay intact: if it breaks, the correction is inaccurate (often undercorrected).`
          : `${sommet} on the <b>convex (${cvx})</b> cortex, ${fr(O.h, 1)} mm inside.`),
          para(`<b>A single saw cut</b>, in the transverse bisector plane, entered through the <b>concave (${ccv}) face</b>: this is where the guide is placed. The bone is opened by <b>θ = ${deg(P.theta)}</b> on the concave side: the gap (in orange) will have to be filled (graft) and stabilised (plate).`),
          para(`Opening at the ${ccv} cortex: <b>${mm(O.base)}</b> (= 2·D·sin(θ/2), D = ${mm(O.D)}). The bone is <b>lengthened</b> by ${mm(Math.abs(O.deltaOperation))}.`)];
      return [
        choix,
        boiteRecommandation(P, ctx),
        boiteExercice(P),
        para('The view looks <b>along the ACA</b>: the deformity is seen in its own plane, so the true angle θ appears without projection distortion.'),
        ...corps,
        boiteCharniere(P, O, ctx.kind),
        boiteContraintes(P, O),
        boiteStrategie(P, O, ctx.kind),
        P.bone === 'tibia' && P.meshes.includes('fibula') ? para('The <b>fibula</b>, next to the tibia, is cut by the same planes: otherwise it would block the correction.') : null,
        P.bone === 'radius' && P.meshes.includes('ulna') ? para('The <b>ulna</b>, parallel to the radius, is cut at the same level (osteotomy of the ulna, through a short caudolateral approach): intact, it would block the correction. The guide is never placed between the radius and the ulna.') : null,
        boite('def', 'What is the cutting angle based on?',
          h('ol', {},
            h('li', { html: `The angle to correct is the <b>deviation from the normal orientation</b>: measured joint angle − reference value (published values${P.bone === 'radius' ? ' by breed and normal curvature' : ': work of the Vezzoni team and other studies, possibly by breed'}; or healthy opposite limb). Here: ${nomRef(P)}.` }),
            h('li', { html: `With two radiographs, F and S are measured then combined: tan²θ = tan²F + tan²S, plane at φ = atan(tan S / tan F). In 3D, θ is measured directly (here ${deg(P.theta)}).` }),
            h('li', { html: '<b>The same θ is used for opening and for closing</b>: only the position of the hinge changes (concave = closing, convex = opening, middle = neutral).' }),
            h('li', { html: 'Closing: one cut ⊥ to each axis, so the angle between the cuts = θ. Opening: one cut along the bisector, opened by θ.' }),
            h('li', { html: `Accuracy: 1° of correction is only ${mm(O.D * Math.PI / 180, 2)} at the opposite cortex (bone of ${mm(O.D, 0)}): the angle is what must be controlled, not the millimetres.` })),
          sources('paley', 'qatu')),
        P.bone === 'radius' ? boite('def', 'Published examples for the forearm',
          para('<b>A single oblique osteotomy</b> for an angular and torsional deformity of the forearm: 23° of valgus and 23° of procurvatum form a single angulation of 32° in an oblique plane at 45° (Kim 2017); this is the principle of the oblique wedge of θ computed here.'),
          para('<b>3D-printed guides</b>: with cutting guides alone, one limb in 7 was reoperated for a badly corrected rotation (Worth 2019); with repositioning (reduction) guides, more than 90 % of the planned parameters are obtained within 5° and 5 mm (De Armond 2022; Carwardine 2021). Hence the reduction guide, which also fixes the derotation.'),
          sources('shihtzu', 'worth19', 'dearmond22', 'carwardine21')) : null,
        P.bone === 'radius' || P.bone === 'humerus' ? null : boite('def', 'The examples of the Vezzoni team',
          para('<b>“AMA-based” CCWO</b> (cranial closing wedge of the proximal tibia): wedge angle = angle between the anatomical axis and the mechanical axis (= 0.65 × TPA); distal cut ⊥ to the anatomical axis, proximal cut ⊥ to the axis of rotation; tip of the wedge (hinge) at the caudal insertion of the medial collateral ligament. This is exactly the rule above: one cut ⊥ to each axis, hinge on the concave cortex.'),
          para('<b>TPLO + medial closing wedge</b> for a tibial valgus: mMPTA 101° → 92.8°. <b>Pes varus of the Dachshund</b>: medial opening wedge at the CORA, keeping the lateral cortex (the hinge) to avoid undercorrection.'),
          sources('guenego21', 'guenego25', 'vezzoni20', 'petazzoni')),
        boiteDome(P, O),
      ];
    },
  },
  {
    id: 'corr', court: 'Simulation of the correction', titre: () => 'Simulate the correction', vue: { dir: 'aca', focus: 'cora', r: 74 }, legende: ['prox', 'dist', 'hinge', 'pin'],
    coupe: true, anime: true, broches: true, transparence: 0.6,
    dessin(P, ctx) {
      const O = P.osteo[ctx.kind];
      axe3D(P, 'prox', false); axe3D(P, 'dist', false);
      if (!O) return;
      OV.base.dot(O.charniere, 1.8, COL.hinge);
      OV.base.label(O.charniereConservee ? 'hinge' : 'tip of the wedge', V.add(O.charniere, V.mul(ctx.kind === 'fermeture' ? P.bis.ccv : P.bis.c, 14)), 'hinge');
      dessinBroches(P, ctx.kind);
    },
    texte(P, ctx) {
      const O = P.osteo[ctx.kind];
      if (!O) return [boiteSansOsteo(P)];
      return [
        boiteExercice(P),
        para(O.regle === 2
          ? `The distal fragment rotates by <b>${deg(P.theta)}</b> around the ACA placed on the bisector of the CORA (rule 2): as the cut is ${mm(O.decalageCoupe, 0)} away, it <b>slides by ${mm(O.translationOsteo, 1)}</b> along the cut. Press play or drag the slider under the view.`
          : `The distal fragment rotates by <b>${deg(P.theta)}</b> around the hinge, that is around the oblique ACA. Press play or drag the slider under the view.`),
        para(ctx.kind === 'fermeture' ? 'The bone wedge is first removed, then the two cut faces close against each other.' : 'The two cut faces move apart on the concave side; the gap that opens is in orange.'),
        para('Look at the distal axis (green): it moves onto the proximal axis (purple), in both planes at once.'),
        Math.abs(O.derotation) >= DEROTATION_MIN
          ? boite('warn', 'Derotation', para(`The measured torsion (${P.torsion.publiee ? 'published definition' : 'definition of the model'}) goes from ${deg(P.torsion.avant)} before correction to ${deg(O.torsionApresAngle)} after the angular correction alone, for a target of ${deg(O.torsionCible)}: the distal fragment also rotates by <b>${deg(O.derotation)}</b> around its long axis (${ctx.kind === 'fermeture' ? 'before closing the wedge' : 'after the opening'}). Final torsion: ${deg(O.torsionApres)}.`),
            para(`A derotation requires a <b>complete</b> osteotomy (the cortical hinge cannot twist): the <b>reduction guide</b> then sets the position of the fragments.`))
          : null,
        para(`The <b>four reduction pins</b> (two per fragment) were drilled with an angle of ${deg(O.angleBroches)} between the fragments: at the end of the correction they are <b>parallel</b>, and the reduction guide slides onto them (step 14).`),
        h('table', { class: 't' }, h('tbody', {},
          h('tr', {}, h('td', {}, 'Remaining angle between the axes'), h('td', { class: 'hi', id: 'live-angle' }, deg(P.theta))),
          h('tr', {}, h('td', {}, 'Angle between the proximal and distal pins'), h('td', { class: 'hi', id: 'live-pins' }, deg(O.angleBroches))),
          h('tr', {}, h('td', {}, 'Torsion (before → after)'), h('td', { class: 'hi' }, `${deg(P.torsion.avant)} → ${deg(O.torsionApres)}`)))),
        boiteBroches(P, O),
        boiteDerotation(P, O, ctx.kind),
      ];
    },
  },
  {
    id: 'ctrl', court: 'Check', titre: () => 'Check the result in both planes', vue: { dir: 'cc', focus: 'os' }, plan2D: 'F', fantome: true, legende: ['joint', 'prox', 'dist', 'ghost'],
    coupe: true, fin: true,
    dessin(P, ctx) {
      const O = P.osteo[ctx.kind];
      dessinJOL(P, 'F');
      dessinAxe(P, 'F', 'prox', false); dessinAxe(P, 'F', 'dist', false, { opacity: 0.9 });
      if (!O) return;
      arcArticulaire(P, 'F', 'prox', P.axeProx, P.L, OV.base, COL.joint, '', O.post[SPEC[P.bone].F.prox.cle]);
      arcArticulaire(P, 'F', 'dist', P.axeDist, P.L, OV.dist, COL.joint, '', O.post[SPEC[P.bone].F.dist.cle]);   // distal layer: follows the corrected fragment
    },
    texte(P, ctx) {
      const O = P.osteo[ctx.kind], pre = P.mesures.pre, v = P.validation, N = P.mesures.normal;
      const cles = [...CLES[P.bone].F, ...CLES[P.bone].S];
      if (!O) return [boiteSansOsteo(P)];
      return [
        para(`After the ${kindNom[ctx.kind]}, the angles are measured again on the corrected bone, <b>in the front and side views</b>${P.D || !P.reel ? ' (the healthy bone is transparent; use the ML button for the side view)' : ' (ML button for the side view)'}.`),
        h('table', { class: 't' }, h('caption', {}, 'Before / after correction'),
          h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, 'Measurement'), h('th', { scope: 'col' }, 'Before'), h('th', { scope: 'col' }, 'After'), h('th', { scope: 'col' }, colRef(P)))),
          h('tbody', {},
            cles.map((k) => h('tr', {}, h('td', {}, NOMS[k]), h('td', {}, deg(pre[k])), h('td', { class: 'hi' }, deg(O.post[k]), statut(P, k, O.post[k])), h('td', {}, deg(N[k])))),
            h('tr', {}, h('td', {}, 'True angle between the axes'), h('td', {}, deg(v.thetaMesure)), h('td', { class: 'hi' }, deg(O.residuel, 2)), h('td', {}, deg(0))),
            h('tr', {}, h('td', {}, 'Translation between the axes'), h('td', {}, 'n/a'), h('td', { class: 'hi' }, mm(O.decalage, 2)), h('td', {}, mm(0))),
            h('tr', {}, h('td', {}, `Torsion (${P.torsion.publiee ? 'published definition' : 'definition of the model'})`), h('td', {}, deg(P.torsion.avant)), h('td', { class: 'hi' }, deg(O.torsionApres)), h('td', {}, deg(O.torsionCible))),
            h('tr', {}, h('td', {}, 'Length (joint centres)'), h('td', {}, mm(pre.longueur)), h('td', { class: 'hi' }, mm(O.post.longueur)), h('td', {}, P.reference === 'normales' ? 'n/a' : mm(N.longueur))))),
        P.bone === 'radius' && P.equilibre && (P.equilibre.dF || P.equilibre.dS) ? boite('def', 'Balanced compromise (radius)',
          para(`This radius is deformed at two levels: the shaft is bowed AND the carpal joint is tilted relative to the distal shaft. A single wedge cannot bring both the joint angle (LDRA in the front view, CdDRA in the side view) and the angle between the axes of the shaft (valgus, procurvatum) back within the norm: correcting more brings one closer and moves the other away.`),
          para(`The planning therefore chooses the wedge that makes the worst deviation from the norm as small as possible, measured on the corrected bone: LDRA target shifted by <b>${fr(P.equilibre.dF, 1)}°</b>, CdDRA target by <b>${fr(P.equilibre.dS, 1)}°</b>. Worst deviation: ${fr(P.equilibre.avant, 1)} standard deviations with the joint target alone, <b>${fr(P.equilibre.apres, 1)}</b> with the compromise.`),
          cles.some((k) => k === 'MPRA' && Math.abs(O.post.MPRA - N.MPRA) > 2 * P.sdRef.MPRA) ? para('The MPRA (elbow) stays outside the norm: the proximal joint itself is badly oriented; a distal wedge cannot correct it (a proximal cut would be needed).') : null) : null,
        boite('ok', 'Conclusion', para(`${O.regle === 3
          ? `The axes are parallel (${deg(O.residuel, 2)} apart) but <b>offset by ${mm(O.decalage, 2)}</b>: this is <b>rule 3</b>, chosen because T = ${mm(O.tBarksfield, 1)} ≤ T_max = ${mm(O.tMax, 1)} (offset accepted)`
          : P.bone === 'radius' && O.regle === 1 && O.decalage > 0.05
          ? `The axes are parallel (${deg(O.residuel, 2)} apart) and <b>offset by ${mm(O.decalage, 2)}</b>: the derotation is made around the real central line of the radius at the cut, so that the fragments stay facing each other; the distal axis built from the carpal surface does not pass through the bone and is offset by the same amount (rule 1, without translation at the osteotomy)`
          : `The axes are realigned (${deg(O.residuel, 2)} apart) without translation between them (${mm(O.decalage, 2)}): <b>rule ${O.regle === 2 ? '2' : '1'}</b> is respected${O.regle === 2 ? ` (translation of ${mm(O.translationOsteo, 1)} at the osteotomy, not between the axes)` : ''}`} and the joint angles are back to their normal value in both planes, with <b>a single</b> osteotomy. Only the length changes (${O.dLongueur > 0 ? '+' : '−'}${mm(Math.abs(O.dLongueur))}), as expected for ${ctx.kind === 'fermeture' ? 'a' : 'an'} ${kindNom[ctx.kind]}.`)),
        boite('def', 'Limitations', para(P.reel
          ? 'Real but rigid bone; automatic landmarks (± 1 mm on the bone of the model for the robust landmarks, a few degrees for the sagittal angles, whose joint lines are only 20 to 30 mm long); torsion corrected by derotation if it is outside the normal range; soft tissues not modelled. Check the landmarks in step 1. Published targets for the whole planning + guide + surgery chain: < 2° and < 1 mm (pes varus of the Dachshund), ≤ 5° and ≤ 5 mm acceptable.'
          : 'Ideal model: rigid bone, exact anatomical landmarks, torsion corrected by derotation if needed, soft tissues not modelled. In a real patient, the accuracy mostly depends on the placement of the landmarks. Published targets for the whole planning + guide + surgery chain: < 2° and < 1 mm (pes varus of the Dachshund), ≤ 5° and ≤ 5 mm acceptable.')),
      ];
    },
  },
  {
    id: 'guide', court: 'Cutting guides', titre: () => 'Cutting and reduction guides',
    get vue() { return guidePret() ? { dir: 'face', focus: 'cora', r: 70 } : { dir: 'iso', focus: 'cora', r: 44 }; },
    legende: ['hinge', 'cut', 'pin', 'face'],
    coupe: true, broches: true, transparence: 0.5,
    dessin(P, ctx) {
      const O = P.osteo[ctx.kind], Sec = P.section;
      if (!O) return;
      if (ctx.guidePret) {                       // the printable parts replace the arrow of the bearing face
        if (ctx.guide.vue === 'coupe') dessinOsteo3D(P, ctx.kind, false);
        dessinBroches(P, ctx.kind);
        return;
      }
      dessinOsteo3D(P, ctx.kind, false);
      dessinBroches(P, ctx.kind);
      const cg = O.centreCoupe || P.coraC, fg = O.face;                   // centre of the cut (rule 2: shifted), face of the guide
      const a = V.add(cg, V.mul(fg, Sec.largeur / 2 + 4)), b = V.add(cg, V.mul(fg, Sec.largeur / 2 + 24));
      OV.base.seg(a, b, COL.ok, 3);
      OV.base.label('bearing face of the guide', V.add(b, V.mul(fg, 6)), 'ok');
    },
    texte(P, ctx) {
      const O = P.osteo[ctx.kind];
      if (!O) return [boiteSansOsteo(P)];
      return [
        boiteExercice(P),
        para('Everything above comes down to a few numbers that the <b>cutting guide</b> must materialise. It fits onto the surface of the bone (imprint taken from the CT) and can only be placed in one position; it carries the saw slots and the pin sleeves. A second guide, the <b>reduction guide</b>, then imposes the final position of the fragments.'),
        tablePrescription(P, O, ctx.kind),
        boiteStrategie(P, O, ctx.kind),
        ...boiteGuide3D(P, O, ctx),
        boiteBrochesTorsion(P, O),
        boite('def', 'Export the prescription',
          para(`ZIP: prescription (JSON v2.2${P.reel ? ', with the matrix to go back to the scanner coordinates' : ''}), planned bone (STL and .bin) and expected corrected bone, neighbouring bones (fibula, patella, fabellae) and cartilage map when they are known, instructions. To rebuild the same guides outside the application: <code>etape7_guide.py --prescription … --os … --voisin … --cartilage …</code> (full command in the README of the ZIP).`),
          h('button', { type: 'button', class: 'btn', onclick: () => exporterGuide(PLAN, ctx.kind) }, 'Export the prescription (ZIP)'),
          h('p', { class: 'src', id: 'export-msg' }, '')),
      ];
    },
  },
  {
    id: 'tors', court: 'Torsion', titre: () => 'Torsion: why radiographs are not enough', vue: { dir: 'cc', focus: 'os' }, plan2D: 'F', fantome: true, legende: ['trans', 'width', 'ghost'],
    torsion: true,
    dessin(P, ctx) { dessinTorsion(P, ctx); },
    texte(P, ctx) { return texteTorsion(P, ctx); },
  },
  {
    // workflow: data → uniapical deformity? → comparison with the reference values → type of correction
    id: 'ref', court: 'Comparison with references', titre: () => 'Comparison with the reference values and type of correction',
    get vue() { return PLAN && PLAN.reel && !PLAN.D ? { dir: 'cc', focus: 'os' } : { dir: 'iso', focus: 'os' }; },
    fantome: true, legende: ['ghost', 'truth'],
    dessin(P) { if (P.reel) dessinReperes(P, !P.D); dessinVerite(P); },
    texte(P) { return texteReference(P); },
  },
];
// Order of the steps: the one of the workflow of the project (Workflow_vetoV3.drawio): data of the bone (joint lines,
// angles, torsion), comparison with the references and type of correction, CORA and true angle, bisector and ACA, type
// of osteotomy and Paley rule, simulation, check, then guides (part 2).
const ORDRE_ETAPES = ['cas', 'F-jol', 'F-ang', 'S-ang', 'tors', 'ref', 'F-cora', 'S-cora', 'obl', 'bis', 'osteo', 'corr', 'ctrl', 'guide'];
const ETAPES = ORDRE_ETAPES.map((id) => ETAPES_DEF.find((e) => e.id === id));
// “comparison” step: each measured angle against its reference value, torsion, uniapical, type of correction
function texteReference(P) {
  const cles = [...CLES[P.bone].F, ...CLES[P.bone].S], T = P.torsion, TN = T.normale;
  const angul = P.reel ? P.anomalies.length > 0 : P.theta > 1;
  const tors = T.statut !== 'normale';
  const type = angul && tors ? 'Angulation + torsion (combined correction)' : angul ? 'Angulation alone' : tors ? 'Torsion alone' : 'No correction indicated';
  return [
    para('Each measured angle is compared with its <b>reference value</b>: a deviation of more than 2 standard deviations reveals a deformity and gives its size. The reference is chosen in the left panel (Vezzoni, literature or breed).'),
    tableMesures(P, P.mesures.pre, 'Measured angles and reference values', cles, 'This bone'),
    lignes([
      [`Measured ${TN.nom}`, deg(T.avant)],
      ['Normal range', `${deg(TN.m)}, normal between ${deg(TN.seuils[0])} and ${deg(TN.seuils[1])}`],
      ['Status', tors ? `${STATUT_TORSION[T.statut]}` : 'normal'],
    ]),
    // “breed” reference: an angle without a published value for this breed keeps the literature; it is stated (workflow)
    P.reel && P.bone !== 'radius' && S.reel.preset === 'race' && cles.some((k) => !RACES[S.reel.race]?.[P.bone]?.[k])
      ? boite('warn', 'No reliable reference for this breed', para(`${cles.filter((k) => !RACES[S.reel.race]?.[P.bone]?.[k]).map(court).join(', ')}: no published value for the breed “${RACES[S.reel.race].nom}”; the value from the literature is used instead.`))
      : null,
    P.anomalies.length
      ? boite('warn', 'Angles outside the norms', para(`${horsNormes(P, cles)}: more than 2 standard deviations from the reference (${nomRef(P)}).`))
      : boite('ok', 'Angles within the norms', para(`All the angles are within 2 standard deviations of the reference (${nomRef(P)}).`)),
    boite('def', 'A single deformity (single apex)',
      para('The method looks for <b>a single CORA per bone</b>. A bone that deviates at several places (multi-apical deformity) is outside the scope of the project: the software reports it with a warning.')),
    boite(angul || tors ? 'warn' : 'ok', `Type of correction: ${type}`,
      para(tors && !angul
        ? 'A torsion has no CORA: the Paley rule does not apply. The correction is a derotation alone, around the axis of the bone.'
        : angul ? `The angulation is corrected at the CORA (next steps)${tors ? ', with a derotation of the distal fragment in the same osteotomy' : ''}.`
          : 'Neither the angles nor the torsion are outside the norms: what follows shows the method as a demonstration.')),
    boiteNormales(P),
  ];
}
// Opening or closing: the criteria of the program (recommanderCoin), the first one that separates them decides
function boiteRecommandation(P, ctx) {
  const R = P.recommandation;
  if (!R || !R.criteres?.length) return null;
  const val = (c, k) => {
    const x = c[k];
    return x === true ? 'yes' : x === false ? 'no' : String(x);
  };
  const cls = (c, k) => (typeof c[k] === 'boolean' ? (c[k] ? 'oui' : 'non') : '');
  const lignes = R.criteres.map((c) => h('tr', { class: c.id === R.decisif ? 'decisif' : '' },
    h('td', {}, c.nom), h('td', { class: cls(c, 'fermeture') }, val(c, 'fermeture')), h('td', { class: cls(c, 'ouverture') }, val(c, 'ouverture')),
    h('td', {}, c.prefere ? (c.prefere === 'fermeture' ? 'closing' : 'opening') : 'n/a')));
  const nomR = R.kind === 'fermeture' ? 'closing' : 'opening';
  return boite(R.kind === ctx.kind ? 'ok' : 'warn', 'Opening or closing: how the program chooses',
    para(`The criteria are examined in order; the <b>first one that separates them</b> decides (highlighted row): <b>${nomR} wedge recommended</b>${R.kind === ctx.kind ? '' : `; you are looking at the other wedge (manual choice, “Auto” in the left panel to go back to the recommendation)`}.`),
    h('table', { class: 't compact crit' }, h('thead', {}, h('tr', {}, h('th', {}, 'Criterion'), h('th', {}, 'Clos.'), h('th', {}, 'Open.'), h('th', {}, 'Favours'))), h('tbody', {}, lignes)),
    para('Basic rule: <b>the blade always enters from the side opposite to the hinge</b>. Closing wedge: it enters through the <b>convex</b> cortex, where the wedge is removed; opening wedge: through the <b>concave</b> cortex, which opens. The guide is placed on this entry face. The surgical approach therefore decides which wedge keeps its hinge: at the tibia, approached through its subcutaneous medial face, a <b>varus</b> is corrected with a medial <b>opening</b> wedge (lateral hinge), a <b>valgus</b> with a medial <b>closing</b> wedge (lateral hinge). At the femur, approached through the lateral or medial face, both wedges are possible: the following criteria decide.'),
    h('p', { class: 'src' }, `Thresholds (reasoned choices of the project, to be validated with a surgeon): entry face within ${ANGLE_ENTREE_COIN_MAX}° of the wedge face; closing wedge ≥ 1.5 mm of material between the two slots; opening ≤ ${Math.round(OUVERTURE_MAX_FRAC * 100)} % of the bone width.`));
}
// The hinge: default position, chosen depth, best place
function boiteCharniere(P, O, kind) {
  const cort = kind === 'fermeture' ? `concave (${sens3(P.bis.ccv)})` : `convex (${sens3(P.bis.c)})`;
  return boite('def', 'The hinge: where it is, where to place it',
    para(`<b>By default</b>: on the transverse bisector of the CORA, <b>${fr(CHARNIERE_RETRAIT, 0)} mm</b> inside the ${cort} cortex. Any rotation around a point of this bisector realigns the axes without translation (Paley rule); the blade stops at this point and leaves a bone bridge that bends.`),
    para(`<b>Here</b>: hinge <b>${fr(O.h, 1)} mm</b> from the ${cort} cortex (depth y, adjustable in the left panel); the blade cuts ${mm(O.D)} from the entry cortex.${O.coinMixte ? ' Mixed wedge: complete osteotomy.' : ''}`),
    h('ul', {},
      h('li', { html: '<b>Best place</b> for an opening or closing wedge: the cortex <b>opposite to the approach</b>, with a thin bridge (1 to 3 mm). It bends without breaking, holds the fragments in place, prevents any translation and limits undercorrection (lateral cortex preserved: Petazzoni 2012).' }),
      h('li', { html: `<b>Deeper</b> (thicker bridge): it no longer bends and breaks unpredictably. Closing wedge beyond ${PONT_MAX} mm: complete osteotomy and <b>mixed</b> wedge (less bone removed on the convex side, opening on the concave side). Opening wedge: at most ${CHARNIERE_OUVERTURE_MAX} mm, otherwise the convex part behind the hinge would have to overlap.` }),
      h('li', { html: '<b>In the centre</b> of the bone: <b>neutral</b> wedge (Paley), half closing, half opening, the <b>length is kept</b>; complete osteotomy, the stability comes from the plate and the reduction guide.' }),
      h('li', { html: 'Outside the bisector (rule 3), the rotation leaves a translation between the axes: to be avoided.' })),
    sources('paley', 'petazzoni'));
}
// Surgical (biological) constraints at the level of the cut
function boiteContraintes(P, O) {
  const C = O.contraintes || [];
  const bloq = C.some((x) => x.niveau === 'bloquant');
  return boite(bloq ? 'warn' : 'def', 'Can the bone be cut at this level?',
    para(`Cut ${O.z === 0 ? '<b>at the CORA</b> (rule 1)' : `<b>${fr(Math.abs(O.z), 0)} mm ${O.z < 0 ? 'above' : 'below'}</b> the CORA (rule 2)`}; level adjustable in the left panel (z).`),
    h('ul', { class: 'contraintes' }, C.map((x) => h('li', { class: x.niveau }, x.texte))),
    para('<b>What forbids cutting at a level</b>: the cartilage and the joint capsule (joint fracture, osteoarthritis); an open physis in a young dog (growth arrest, new deformity); a tendon or ligament insertion (tibial tuberosity and patellar ligament, epicondyles and collateral ligaments); a fragment too short for the plate (≥ 3 screws) and the pins; a rule 2 translation that leaves too little bone contact. <b>What advises against it</b>: the diaphysis and the distal third of the tibia, less vascularised than the metaphysis (slower healing). <b>What must be protected</b>: vessels and nerves on the side opposite to the blade (retractor).'),
    h('p', { class: 'src' }, 'Physes: zones estimated as a fraction of the length (not segmented, to be checked on the CT). Margins: reasoned choices of the project, to be validated with a surgeon.'));
}
// The dome osteotomy: when, why it is not offered, hypothesis chosen
function boiteDome(P, O) {
  return boite('def', 'What about the dome osteotomy?',
    para('<b>When is it used?</b> When the cut cannot be made at the CORA (CORA very close to the joint, or in a forbidden zone) and the translation of rule 2 must be avoided: the cut is a <b>cylinder centred on the CORA</b>; the fragments rotate against each other along this cut, around the CORA, without translation and keeping bone contact. It is described for the canine radius for deformities with one or two apices (Fox 2006).'),
    para('<b>Why the program does not offer it</b>: (1) it needs a curved blade of fixed radius and a guide that rotates the blade around a pivot, harder to print and to check than a flat slot; (2) a cylindrical dome only rotates around its axis: it corrects the angulation, not the torsion (a derotation requires a complete planar cut); (3) at the distal femur and at the tibia, the CORA is most often in a zone where rule 1 is possible.'),
    para(`<b>Assumption retained</b>: planar cuts guided by slots, rule 1 by default; if the level has to change, rule 2 with a computed translation and a warning beyond 50 % of the bone width.${O.regle === 2 ? ` Here, a dome centred on the CORA would have a radius of about ${mm(O.decalageCoupe, 0)}.` : ''}`),
    sources('fox06', 'paley'));
}
// What are the pins for? (step 12)
function boiteBroches(P, O) {
  return boite('def', 'What are the pins for?',
    h('ol', {},
      h('li', { html: '<b>Fixing the cutting guide</b> on the bone during the cut: it can neither slide nor tilt.' }),
      h('li', { html: '<b>Memorising the correction</b>: the distal pins are drilled with the inverse of the correction (angle + derotation). When the fragments are in the planned position, the four pins become <b>parallel</b>: an immediately visible reference.' }),
      h('li', { html: '<b>Handling the fragments</b>: they act as handles during the reduction.' }),
      h('li', { html: '<b>Carrying the reduction guide</b>: it slides onto the parallel pins until it touches the bone and holds the position while the plate is applied.' }),
      h('li', { html: '<b>Removing the cutting guide</b>: after the bridges are cut, each half slides along its two pins.' })),
    para('<b>Two pins per fragment</b> (P1, P2 proximal; D1, D2 distal). With a single pin, a fragment could rotate around it without any change in parallelism; two parallel pins block this rotation. Once on the four pins, the reduction guide only leaves the sliding along the pins, held by the sleeves resting on the bone and then by the provisional fixation.'));
}
// How does the derotation work? (step 12)
function boiteDerotation(P, O, kind) {
  const T = P.torsion, der = Math.abs(O.derotation) >= DEROTATION_MIN;
  return boite('def', 'How does the derotation work?',
    h('ol', {},
      h('li', { html: `<b>Measurement</b>: the torsion is the angle, around the long axis of the bone, between a proximal transverse axis and a distal transverse axis (${P.bone === 'femur' ? 'femur: neck axis against caudal condylar line, Al Aiyan 2021' : P.bone === 'radius' ? 'radius: mediolateral axis of the radial head (perpendicular to the radius → ulna direction) against long axis of the carpal surface, norm of Kroner 2017' : 'tibia: caudal condylar line against antecochlear axis, Brühschwein 2023'}). Here: ${deg(T.avant)} before correction.` }),
      h('li', { html: `<b>Decision</b>: “normal values” reference: the bone is only derotated if the torsion is outside the published thresholds (${fr(T.normale.seuils[0], 0)} to ${fr(T.normale.seuils[1], 0)}°), up to the mean value (${fr(T.normale.m, 0)}°); “healthy bone” reference: up to the torsion of the healthy bone. Threshold: ${fr(DEROTATION_MIN, 0)}°.` }),
      h('li', { html: `<b>Axis</b>: the distal fragment rotates around its own long axis, chosen so as not to undo the angular correction: ${kind === 'fermeture' ? 'closing wedge: around the distal axis, before closing (the distal face, perpendicular to this axis, rotates in its own plane and stays facing the proximal face)' : 'opening wedge: around the realigned axis, after the opening'}.${P.bone === 'radius' ? (O.regle === 2 ? ' Radius, rule 2: the constructed distal axis is kept, because the translation of rule 2 is computed to realign the axes.' : ' <b>Radius</b>: the distal axis is built from the carpal surface and does not pass through the bone at the cut; the fragment therefore rotates around the <b>real central line</b> of the bone at the cut (middle of the section), as the surgeon would do: the fragments stay facing each other. The ulna, cut at the same level, follows the distal fragment and rotates around the radius: its two ends no longer face each other after a large derotation, which is expected.') : ''}` }),
      h('li', { html: '<b>Angle</b>: computed by iterations (secant method) so that the torsion measured <b>after</b> the whole correction equals the target: the angulation itself changes the measured torsion by a few tenths of a degree.' }),
      h('li', { html: '<b>Consequences</b>: a cortical hinge cannot twist, the osteotomy becomes complete; the distal pins are drilled with the inverse of the correction <b>including the derotation</b>: the reduction guide controls the torsion without having to measure it during surgery.' })),
    para(der ? `<b>Here</b>: derotation of <b>${deg(O.derotation)}</b>; torsion ${deg(T.avant)} → ${deg(O.torsionApres)} (target ${deg(O.torsionCible)}).` : `<b>Here</b>: no derotation (torsion ${deg(T.avant)}, ${T.statut === 'normale' ? 'within the normal range' : 'target reached by the angular correction alone'}).`),
    sources('alaiyan', 'bruhT', 'longo'));
}
// Surgical strategy chosen by the planning: Paley rule, approach, hinge or complete cut, pins
function boiteStrategie(P, O, kind) {
  const li = [];
  const choisi = P.optionsStrategie && P.optionsStrategie.decalageCoupe !== null;
  li.push(O.regle === 3
    ? `<b>Paley rule 3</b>: cut placed ${mm(O.decalageCoupe, 0)} ${O.z < 0 ? 'above' : 'below'} the CORA; T = 2·d1·tan(θ/2) = ${mm(O.tBarksfield, 1)} ≤ T_max = ${mm(O.tMax, 1)}: the rotation is made around the hinge, on the cut, <b>without translation</b>; the axes stay parallel but offset by ${mm(O.decalage, 1)} (offset accepted by the surgeon).`
    : O.regle === 2
    ? `<b>Paley rule 2</b>: ${choisi ? `cut placed ${mm(O.decalageCoupe, 0)} ${O.z < 0 ? 'above' : 'below'} the CORA (level chosen)` : `the CORA touches the joint cartilage; the cut is moved by ${mm(O.decalageCoupe, 0)} towards the shaft`}. The correction still rotates around the ACA placed on the bisector of the CORA, which realigns the axes, but the distal fragment <b>slides by ${mm(O.translationOsteo, 1)}</b> along the cut (translation at the osteotomy, expected). Classical alternative: dome osteotomy centred on the CORA (radius ≈ ${mm(O.decalageCoupe, 0)}).`
    : '<b>Paley rule 1</b>: cut at the CORA, hinge on the transverse bisector; no translation at the osteotomy.');
  const face = nomDirection(O.face), faceCoin = nomDirection(O.faceCoin || O.face);
  const raisons = [O.regle === 2 ? 'the translation of rule 2' : null, Math.abs(O.derotation) >= DEROTATION_MIN ? 'the derotation' : null,
    O.h > PONT_MAX + 1e-9 ? `the hinge at ${fr(O.h, 1)} mm (bridge too thick to bend)` : null].filter(Boolean);
  li.push(O.abordNonUsuel
    ? (O.voisinSurLame
      ? `<b>Unusual approach</b>: the blade must enter through the wedge face (${faceCoin}); ${O.raisonAbord}. A guide placed on this face would fill the space between the bone and ${O.voisinSurLame}: <b>no cutting guide is built</b>; choose the recommended wedge.`
      : `<b>Unusual approach</b>: the blade must enter through the wedge face (${faceCoin}); ${O.raisonAbord || 'outside the usual approaches'}. The guide is still placed on it (it is never on the hinge side); the recommended wedge is simpler.`)
    : O.charniereConservee
      ? `<b>${O.abord[0].toUpperCase()}${O.abord.slice(1)} approach</b> (${face} face): the blade enters through the ${faceCoin} face, the opposite cortex acts as the hinge and stays intact.`
      : O.ecartFace > 0
        ? `<b>${O.abord[0].toUpperCase()}${O.abord.slice(1)} approach</b>: wedge face (${faceCoin}) ${O.raisonAbord || 'outside the usual approaches'}; the guide is placed on the closest accessible face (${face}, at ${fr(O.ecartFace, 0)}° from the wedge face, on the side opposite to the hinge) and the <b>osteotomy is complete</b>. The reduction guide sets the position of the fragments.`
        : `<b>${O.abord[0].toUpperCase()}${O.abord.slice(1)} approach</b> (${face} face): <b>complete osteotomy</b>${raisons.length ? ` (${raisons.join(', ')} ${raisons.length > 1 ? 'prevent' : 'prevents'} keeping a hinge)` : ''}. The reduction guide sets the position of the fragments.`);
  const pb = O.placementBroches || {};
  li.push(`<b>Pins</b>: two proximal and two distal${pb.ecartProx ? `, ${fr(pb.ecartProx, 1)} mm apart in each pair (${pb.entraxeMode === 'imposed' ? (pb.imposeImpossible ? `spacing imposed at ${fr(pb.entraxeImpose, 1)} mm but impossible, automatic value used` : 'spacing imposed by the surgeon') : 'automatic spacing'}, the same for both pairs)` : ''}${pb.dispositionProx === 'transversale' || pb.dispositionDist === 'transversale' ? ' (side by side on a short fragment)' : ''}${pb.beta ? `; rotated by ${fr(pb.beta, 0)}° around the bone` : ''}${pb.decalageProx || pb.decalageDist ? '; shifted from the central line' : ''}, outside the cartilage (≥ 3 mm), ≥ 2 mm from the neighbouring bones, sleeves outside the slot towers, entry on the cortex within ${ANGLE_ENTREE_MAX}° of the normal. Among the allowed positions, the software keeps the easiest one to place: the closest to the preferred distance from the cut, centred on the bone, with the widest spacing and the least rotation.`);
  if (O.visPlaque) {
    const dv = O.visPlaque.distances.map((x) => fr(x, 1)).join(', ');
    li.push(`<b>Plate screws</b>: ${O.visPlaque.distances.length} on each side of the cut, at ${dv} mm (Ø ${fr(O.visPlaque.diametre, 1)} mm). ${pb.ok && pb.degagementVis !== null && pb.degagementVis !== undefined
      ? `Each pin passes <b>between the screws</b>, with at least ${fr(pb.degagementVis, 1)} mm of bone to the closest screw (minimum ${fr(O.visPlaque.marge, 1)} mm), measured along the corrected bone: the plate can be placed anywhere around the bone, even exactly on the reduction guide, without any screw touching a pin.`
      : 'No placement leaves the pins between the screws: change the spacing or the plate, or remove the pins before screwing.'}`);
  }
  const autres = (O.alertes || []).filter((a) => /trop fin|contact osseux|impossible|dans le cartilage|os voisin|trop près|oblique|manchon|non réalisable|aucune position|du cartilage \(minimum|épais|pas de place pour les broches entre les vis/.test(a));
  return boite(autres.length ? 'warn' : 'def', 'Surgical strategy', h('ul', {}, ...li.map((x) => h('li', { html: x }))),
    autres.length ? h('ul', {}, ...autres.map((a) => h('li', {}, a))) : null);
}
// ------------------------------------------------------------ step 14: prescription and guides --
function tablePrescription(P, O, kind) {
  const largeurFente = INSTRUMENT.lame + INSTRUMENT.jeuFente, nb = (O.brochesReduction || O.broches).length;
  return h('table', { class: 't enveloppe' }, h('caption', {}, `Prescription (${kindNom[kind]})`),
    h('tbody', {},
      h('tr', {}, h('td', {}, 'Correction angle θ (angle between the slots, or opening)'), h('td', { class: 'hi' }, deg(P.theta))),
      h('tr', {}, h('td', {}, 'Derotation (torsion)'), h('td', { class: 'hi' }, Math.abs(O.derotation) >= DEROTATION_MIN ? `${deg(O.derotation)} (${deg(P.torsion.avant)} → ${deg(O.torsionApres)})` : 'none')),
      h('tr', {}, h('td', {}, 'Saw slots (blade + clearance)'), h('td', { class: 'hi' }, `${O.plans.length} × ${mm(largeurFente)}`)),
      h('tr', {}, h('td', {}, 'Hinge: cortex'), h('td', { class: 'hi' }, sens3(kind === 'fermeture' ? P.bis.ccv : P.bis.c))),
      h('tr', {}, h('td', {}, 'Hinge: depth y (from this cortex)'), h('td', { class: 'hi' }, `${mm(O.h)}${O.coinMixte ? ' (mixed wedge)' : ''}`)),
      h('tr', {}, h('td', {}, 'Level of the cut z (from the CORA)'), h('td', { class: 'hi' }, Math.abs(O.z) < 0.5 ? 'at the CORA' : `${O.z > 0 ? '+' : '−'}${mm(Math.abs(O.z), 0)} (${O.z > 0 ? 'distal' : 'proximal'})`)),
      h('tr', {}, h('td', {}, 'Bearing face of the guide (blade entry)'), h('td', { class: 'hi' }, `${nomDirection(O.face)}${O.abordNonUsuel ? ' (unusual approach)' : ''}`)),
      h('tr', {}, h('td', {}, 'Orientation of the hinge ψ (0° = craniocaudal)'), h('td', { class: 'hi' }, deg(P.psi))),
      h('tr', {}, h('td', {}, 'Paley rule'), h('td', { class: 'hi' }, O.regle === 2 ? `2: cut ${mm(O.decalageCoupe, 0)} from the CORA, translation ${mm(O.translationOsteo, 1)}`
        : O.regle === 3 ? `3: cut ${mm(O.decalageCoupe, 0)} from the CORA, rotation alone (T = ${mm(O.tBarksfield, 1)} ≤ T_max = ${mm(O.tMax, 1)})` : '1: cut at the CORA')),
      h('tr', {}, h('td', {}, 'Approach / cut'), h('td', { class: 'hi' }, `${O.abord || 'n/a'}; ${O.charniereConservee ? 'hinge kept' : 'complete osteotomy'}`)),
      h('tr', {}, h('td', {}, O.charniereConservee ? 'Cutting depth (stop before the hinge)' : 'Cutting depth (hinge → opposite cortex)'), h('td', { class: 'hi' }, mm(O.D))),
      h('tr', {}, h('td', {}, kind === 'fermeture' ? 'Wedge base' : 'Opening'), h('td', { class: 'hi' }, mm(O.base))),
      h('tr', {}, h('td', {}, `Reduction pins (Ø ${fr(INSTRUMENT.broche)} mm)`), h('td', { class: 'hi' }, `${nb} (2 + 2)`)),
      h('tr', {}, h('td', {}, 'Spacing of the two pins of a fragment (the same for both pairs)'), h('td', { class: 'hi' }, O.placementBroches && O.placementBroches.entraxe
        ? `${mm(O.placementBroches.entraxe, 1)} (${O.placementBroches.entraxeMode === 'imposed' && !O.placementBroches.imposeImpossible ? 'imposed' : 'automatic'})` : 'n/a')),
      O.visPlaque ? h('tr', {}, h('td', {}, 'Plate screws: distances to the cut, on each side'), h('td', { class: 'hi' }, `${O.visPlaque.distances.map((x) => fr(x, 1)).join(', ')} mm${O.placementBroches.degagementVis !== null && O.placementBroches.degagementVis !== undefined ? ` (bone kept ≥ ${mm(O.placementBroches.degagementVis, 1)})` : ''}`)) : null,
      h('tr', {}, h('td', {}, 'Angle between the proximal and distal pins (before correction)'), h('td', { class: 'hi' }, deg(O.angleBroches))),
      h('tr', {}, h('td', {}, O.regle === 3 ? 'Expected offset of the axes (rule 3, accepted)' : 'Expected residual translation'), h('td', { class: 'hi' }, mm(O.decalage, 2)))));
}
// construction of the guides by the server (step 7), results and checks
function boiteGuide3D(P, O, ctx) {
  const Gd = ctx.guide;
  if (!ctx.serveur) {
    return [boite('warn', 'Printable guides', para('The 3D guides are built in the CT-CORA3D application (local server). Opened alone, this file only prepares the prescription: export the ZIP below and run <code>etape7_guide.py</code>.'))];
  }
  if (Gd.etat === 'calcul') {
    return [boite('def', 'Building the guides',
      para(`Distance to the bone on a 0.3 mm grid, shell moulded without undercut, exact slots and holes, reduction guide, checks (≈ 30 s)…`),
      h('pre', { class: 'journal', id: 'guide-journal', 'aria-live': 'polite' }, Gd.journal.length ? Gd.journal.join('\n') : 'Starting…'))];
  }
  // wedge face behind a neighbouring bone (fibula…): a guide would occupy the space between the two bones there, where it
  // can neither be slid in, nor fixed, nor used for cutting; the server refuses it (etape7_guide.verifier_abord): explained here
  if (!ctx.guidePret && O.abordNonUsuel && O.voisinSurLame) {
    const reco = P.recommandation?.kind;
    return [boite('warn', 'Cutting guide impossible for this wedge',
      para(`For this ${kindNom[ctx.kind]}, the blade must enter through the ${nomDirection(O.faceCoin)} face, where <b>${O.voisinSurLame}</b> is in its path. A guide placed on this face would fill <b>the space between the bone and ${O.voisinSurLame}</b>: the surgeon could neither slide it in, nor fix it with its pins, nor cut. The program therefore does not build this guide.`),
      para(reco && reco !== ctx.kind ? `Choose the <b>${kindNom[reco]}</b> (recommended) under “Type of osteotomy”, on the left: its entry face is accessible and the space between the two bones stays free.` : 'Change the wedge type or the cutting level.'))];
  }
  if (!ctx.guidePret) {
    return [boite('ok', 'Build the printable guides',
      para(`For <b>this bone</b> and this ${kindNom[ctx.kind]}, the program builds:`),
      h('ul', {},
        h('li', { html: `the <b>cutting guide</b>: shell moulded on the bone (clearance ${fr(ctx.guideParams.jeu_mm ?? 0.3, 2)} mm, thickness ${fr(ctx.guideParams.epaisseur_coque_mm ?? 3, 1)} mm, without undercut), ${O.plans.length === 2 ? 'two saw slots' : 'one saw slot'} in the prescribed planes, ${(O.brochesReduction || O.broches).length} pin sleeves; two halves joined by <b>2 breakable bridges</b>, so that each half comes out along its two pins; the blade depth of each slot is given in the operating procedure; chamfered entries, rounded edges;` }),
        h('li', { html: `the <b>reduction guide</b>: ${(O.brochesReduction || O.broches).length} parallel sleeves that slide onto the pins after the correction and rest on the corrected bone;` }),
        h('li', { html: 'the <b>2D plans</b>: generic plan (dimensions as symbols, parameter table) and dimensioned plan of this guide (orthogonal views, scale on A3);' }),
        h('li', {}, 'independent checks: measured clearance, interpenetration, removal of each half (ray casting and sweeping), watertightness of the STL files.')),
      Gd.etat === 'erreur' ? boite('warn', 'Failure', para(Gd.erreur || 'unknown error')) : null,
      h('button', { type: 'button', class: 'btn primary', onclick: () => ctx.construireGuide() }, Gd.etat === 'erreur' ? 'Try again' : 'Build the 3D guides'))];
  }
  const I = Gd.info, C = I.guide_coupe, R = I.guide_reduction;
  const NOMS_VOISINS = { fibula: 'fibula', ulna: 'ulna', patella: 'patella', fabellae: 'fabellae' };
  const tag = (ok, oui = 'yes', non = 'no') => h('span', { class: `tag ${ok ? 'ok' : 'bad'}` }, ok ? oui : non);
  const ligne = (a, b) => h('tr', {}, h('td', {}, a), h('td', { class: 'hi' }, ...[b].flat()));
  const piece = C.pieces[0];
  const moitie = (k) => k.replace(/ale$/, 'al');          // guides built before the English version: “proximale”, “distale”
  const fichier = (n, txt) => (I.disponibles.includes(n) ? h('a', { class: 'btn petit', href: fichierGuide(Gd.dossier, n, true), download: n }, txt) : null);
  const vue = h('div', { class: 'seg', role: 'group', 'aria-label': 'Part displayed' },
    h('button', { type: 'button', 'aria-pressed': String(Gd.vue === 'coupe'), onclick: () => ctx.vueGuide('coupe') }, 'Cutting guide'),
    h('button', { type: 'button', 'aria-pressed': String(Gd.vue === 'reduction'), onclick: () => ctx.vueGuide('reduction') }, 'Reduction guide'),
    ctx.ulnaPret ? h('button', { type: 'button', 'aria-pressed': String(Gd.vue === 'ulna'), onclick: () => ctx.vueGuide('ulna') }, 'Ulna guide') : null);
  const out = [
    boite('ok', 'Printable guides built', vue,
      para(Gd.vue === 'ulna' && ctx.ulnaPret
        ? 'Cutting guide of the ulna (2nd bone), placed after the cut of the radius: the pins of the radius stay in place, the ulna guide avoids them.'
        : Gd.vue === 'coupe' || Gd.vue === 'ulna'
        ? 'Cutting guide on the bone, before the cut: proximal half in blue, distal half in green, breakable bridges in orange.'
        : 'Corrected bone (angle and derotation): the pins are parallel and the reduction guide (purple) slides onto them until it touches the bone.'
          + (I.plaque?.libre ? ` Grey zone: space reserved for the plate (${fr(I.plaque.longueur_mm, 0)} × ${fr(I.plaque.largeur_mm, 0)} mm), which slides under the bar of the guide.` : '')),
      h('table', { class: 't compact enveloppe' }, h('caption', {}, 'Checks of the cutting guide'), h('tbody', {},
        ligne('Minimum clearance between guide and bone (measured)', [mm(C.jeu_minimal_mesure_mm, 2), ' ', tag(C.jeu_minimal_mesure_mm >= C.jeu_demande_mm - 0.05, `≥ ${fr(C.jeu_demande_mm)}`, 'too close')]),
        ligne('Interpenetration with the bone', `${fr(C.volume_interpenetration_mm3 ?? 0, 2)} mm³`),
        ligne('Bearing surface (clearance ≤ 0.45 mm)', `${fr(C.surface_appui_mm2, 0)} mm²`),
        ligne('Watertight STL (read back)', tag(C.etanche_stl)),
        ligne('Parts after cutting the bridges', [String(C.moities_apres_coupe_des_ponts), ' ', tag(C.moities_apres_coupe_des_ponts === (C.pieces_attendues ?? 2), 'two halves')]),
        ligne('Removal without hitting the bone or the other half', Object.entries(C.retrait).map(([k, r]) => h('span', {}, `${moitie(k)} `, tag(r.libre), ' '))),
        ligne('Removal order', `${moitie(C.ordre_retrait[0])} half, then ${moitie(C.ordre_retrait[1])} half`),
        C.appui_moities ? ligne('Support of each half (alone on its 2 pins)', Object.entries(C.appui_moities).map(([k, a]) => h('span', {}, `${moitie(k)} ${fr(a.surface_mm2, 0)} mm² over ${fr(a.couverture_deg, 0)}° `, tag(a.surface_mm2 >= 100), ' '))) : null,
        ...Object.entries(I.voisins_et_cartilage?.voisins || {}).map(([n, r]) => ligne(`Clearance between guide and ${NOMS_VOISINS[n] || n}`, [r.distance_guide_mm === null ? 'far' : mm(r.distance_guide_mm, 1), ' ', tag(r.distance_guide_mm === null || r.distance_guide_mm >= (I.parametres.jeu_voisin_mm ?? 1) - 0.1, `≥ ${fr(I.parametres.jeu_voisin_mm ?? 1)}`, 'too close')])),
        I.voisins_et_cartilage?.cartilage ? ligne('Distance between guide and joint cartilage', I.voisins_et_cartilage.cartilage.distance_guide_mm === null
          ? ['far (no cartilage near the guide) ', tag(true, 'outside the cartilage')]
          : [mm(I.voisins_et_cartilage.cartilage.distance_guide_mm, 1), ' ', tag(I.voisins_et_cartilage.cartilage.distance_guide_mm >= 1, 'outside the cartilage', 'on the cartilage')]) : null,
        C.broches.every((b) => Number.isFinite(b.profondeur_forage_mm)) ? ligne('Pins: insertion depth (mark on the pin, from the top of the sleeve)',
          C.broches.map((b) => `${b.nom} ${mm(b.profondeur_forage_mm, 1)} (bone ${mm(b.os_traverse_mm, 1)}, ± ${deg(b.guidage_angulaire_deg, 1)})`).join(', ')) : null,
        ligne('Distance between pins and blade path', [mm(Math.min(...C.broches.map((b) => b.distance_trajet_lame_mm ?? 99)), 1), ' ', tag(C.broches.every((b) => (b.distance_trajet_lame_mm ?? 99) >= 0.3), 'clear', 'the blade touches a pin')]),
        ...C.fentes.map((f) => ligne(`Slot ${f.plan}${f.role.startsWith('separation') ? ' (separation)' : ''}`, `${mm(f.largeur_mm)} × ${mm(f.longueur_mm, 0)}; guidance ${mm(f.guidage_mm, 0)} (blade ± ${deg(f.inclinaison_max_lame_deg)}); blade inserted by ${mm(f.profondeur_lame_mm, 1)} from the top of the tower (down to the ${f.arret_lame ?? (O.charniereConservee ? 'hinge' : 'opposite cortex')})${f.chanfrein_entree_mm ? `; chamfered entry ${mm(f.chanfrein_entree_mm, 1)}` : ''}`)),
        C.epaisseur_entre_fentes_mm !== null && C.epaisseur_entre_fentes_mm !== undefined ? ligne('Material between the two slots', mm(C.epaisseur_entre_fentes_mm)) : null,
        ligne('Pins: angle between the proximal and the distal ones', deg(C.angle_broches_deg)),
        ligne('Part (PA12)', `${fr(piece.masse_g, 1)} g · ${piece.dimensions_mm.map((x) => fr(x, 0)).join(' × ')} mm`))),
      R ? h('table', { class: 't compact enveloppe' }, h('caption', {}, 'Checks of the reduction guide'), h('tbody', {},
        ligne('Distance between bar and corrected bone', [mm(R.distance_barre_os_mm), ' ', tag(R.distance_barre_os_mm >= R.ecart_demande_mm - 0.5, `≥ ${fr(R.ecart_demande_mm, 0)}`, 'too close')]),
        ligne('Minimum clearance with the corrected bone', mm(R.jeu_minimal_mesure_mm, 2)),
        ligne('Parallel sleeves', deg(R.parallelisme_manchons_deg, 3)),
        ligne('Pin length to leave out of the bone', `≥ ${mm(R.longueur_broche_hors_os_min_mm, 0)}`),
        ligne('Watertight STL (read back)', tag(R.etanche_stl)))) : null),
  ];
  out.push(I.alertes.length
    ? boite('warn', 'Warnings', h('ul', {}, I.alertes.map((a) => h('li', {}, a))))
    : boite('ok', 'No warning', para(`Clearance respected everywhere, no interpenetration, free removal of each half, watertight STL files.`)));
  if (I.disponibles.includes('plan_guide.png')) {
    out.push(boite('def', '2D plans of the guide',
      para('<b>Dimensioned plan</b> of this guide (orthogonal views, dimensions in mm, scale given on A3) and <b>generic plan</b> (the parametric model: dimensions as symbols, parameter table, formulas of the dimensions that derive from the bone). Click on the image to enlarge it.'),
      h('a', { href: fichierGuide(Gd.dossier, 'plan_guide.png'), target: '_blank', rel: 'noopener' }, h('img', { class: 'plan2d', src: fichierGuide(Gd.dossier, 'plan_guide.png'), alt: 'Dimensioned plan of the cutting guide' })),
      h('div', { class: 'ligne-btn' },
        fichier('plan_guide.pdf', 'Dimensioned plan (PDF)'),
        fichier('plan_generique.pdf', 'Generic plan (PDF)'), fichier('plan_generique.png', 'Generic plan (PNG)')),
      Object.keys(I.parametres_modifies || {}).length ? h('p', { class: 'src' }, `Dimensions changed for this case: ${Object.entries(I.parametres_modifies).map(([k, v]) => `${k} = ${fr(v, 2)}`).join(', ')}.`) : null));
  }
  out.push(boite('def', 'Operating procedure', h('ol', {}, I.protocole.map((l) => h('li', {}, l)))));
  out.push(boite('def', 'Files', h('div', { class: 'ligne-btn' },
    fichier('guide_coupe.stl', 'Cutting guide (STL)'), fichier('guide_reduction.stl', 'Reduction guide (STL)'),
    fichier('guide_coupe_scanner.stl', 'Cutting guide, scanner frame'), fichier('os_corrige.stl', 'Corrected bone (STL)'),
    fichier('guide.json', 'Checks (JSON)'), fichier('guide.png', 'Preview (PNG)')),
    h('div', { class: 'ligne-btn' },
      h('button', { type: 'button', class: 'btn petit', onclick: montrerDossierGuide }, 'Open the folder'),
      h('button', { type: 'button', class: 'btn petit', onclick: () => ctx.construireGuide() }, 'Rebuild')),
    h('p', { class: 'src' }, `Folder: resultats/${Gd.dossier}. Recommended printing: PA12 (laser sintering) or sterilisable resin; first print slot and sleeve test pieces to adjust the clearances (0.2 mm). Research prototype, not clinically validated.`)));
  if (P.bone === 'radius' && P.pos.ulna) out.push(boiteUlna(P, O, ctx));
  return out;
}
// 2nd bone: cutting guide of the ulna. The plane of the radius does not cut the ulna; it has its own guide, at its own
// level, and its distal end follows the distal fragment of the radius (both bones are held by the carpus)
function boiteUlna(P, O, ctx) {
  const U = ctx.ulna, plan = U.plan;
  const intro = para('<b>The ulna</b> is not cut by the plan of the radius: there it only acts as an obstacle (blade, guide, pins). Intact, it would prevent the correction: it therefore has its <b>own cutting guide</b>, at a level that you choose (simple osteotomy, one complete cut). Its distal end <b>follows the distal fragment of the radius</b>: no reduction guide for the ulna, the one of the radius holds everything. It has no CORA of its own (no joint lines): the radius is always the 1st bone.');
  if (!U.actif) {
    return boite('def', '2nd bone: cutting guide of the ulna', intro,
      h('button', { type: 'button', class: 'btn primary', onclick: () => ctx.ulnaActiver(true) }, 'Plan the cut of the ulna'));
  }
  const nv = plan ? plan.niveau : (U.niveau ?? 0);
  const curseur = h('div', { class: 'case-group' },
    h('label', { class: 'case-lbl', for: 's-ulna' }, `Level of the cut of the ulna: ${nv > 0 ? '+' : nv < 0 ? '−' : ''}${fr(Math.abs(nv), 0)} mm, ${nv > 0 ? 'more distal than' : nv < 0 ? 'more proximal than' : 'level with'} the 1st cut of the radius${plan?.auto ? ' (automatic)' : ''}`),
    h('input', { type: 'range', id: 's-ulna', min: -ULNA_NIVEAU_MAX, max: ULNA_NIVEAU_MAX, step: 1, value: nv, onchange: (e) => ctx.ulnaNiveau(Number(e.target.value)) }),
    h('div', { class: 'ligne-btn' },
      h('button', { type: 'button', class: 'btn petit', 'aria-pressed': String(U.niveau === null), onclick: () => ctx.ulnaNiveau(null) }, 'Automatic'),
      h('button', { type: 'button', class: 'btn petit', onclick: () => ctx.ulnaActiver(false) }, 'Intact ulna (cancel)')));
  const lignes = plan ? h('table', { class: 't compact' }, h('tbody', {},
    h('tr', {}, h('td', {}, 'Level on the ulna'), h('td', { class: 'hi' }, `${fr(100 * plan.fraction, 0)} % of its length (from proximal)`)),
    h('tr', {}, h('td', {}, 'Section of the ulna at the cut'), h('td', { class: 'hi' }, `${mm(plan.sec.l1, 1)} × ${mm(plan.sec.l2, 1)}`)),
    h('tr', {}, h('td', {}, 'Pins of the ulna (2 + 2, parallel)'), h('td', { class: 'hi' }, plan.ok ? `placed${plan.beta ? `, rotated by ${deg(plan.beta, 0)} to avoid the radius and its pins` : ''}` : 'impossible position')),
    h('tr', {}, h('td', {}, 'Distance between the two ends of the ulna after the correction'), h('td', { class: 'hi' }, `${mm(plan.ecartApres, 0)} (expected: the ulna is not fixed)`)))) : null;
  const erreur = U.erreurPlan ? boite('warn', 'Cut of the ulna impossible at this level', para(U.erreurPlan))
    : plan && !ctx.radiusAJourUlna ? boite('warn', 'Guides of the radius to rebuild', para('The reduction guide of the radius was built before this cutting level of the ulna: it assumed the ulna cut at the level of the radius. Click on “Rebuild” (files of the radius, above) so that it avoids the ulna corrected at this level.')) : null;
  let etat = null;
  if (U.etat === 'calcul') {
    etat = h('pre', { class: 'journal', id: 'guide-ulna-journal', 'aria-live': 'polite' }, U.journal.length ? U.journal.join('\n') : 'Starting…');
  } else if (ctx.ulnaPret) {
    const I = U.info, C = I.guide_coupe;
    const fichier = (n, txt) => (I.disponibles.includes(n) ? h('a', { class: 'btn petit', href: fichierGuide(U.dossier, n, true), download: `ulna_${n}` }, txt) : null);
    etat = [
      h('table', { class: 't compact enveloppe' }, h('caption', {}, 'Checks of the ulna guide'), h('tbody', {},
        h('tr', {}, h('td', {}, 'Minimum clearance between guide and ulna'), h('td', { class: 'hi' }, mm(C.jeu_minimal_mesure_mm, 2))),
        h('tr', {}, h('td', {}, 'Bearing surface'), h('td', { class: 'hi' }, `${fr(C.surface_appui_mm2, 0)} mm²`)),
        h('tr', {}, h('td', {}, 'Parts after cutting the bridges'), h('td', { class: 'hi' }, String(C.moities_apres_coupe_des_ponts))),
        h('tr', {}, h('td', {}, 'Watertight STL (read back)'), h('td', { class: 'hi' }, C.etanche_stl ? 'yes' : 'no')),
        ...Object.entries(I.voisins_et_cartilage?.voisins || {}).map(([n, r]) => h('tr', {}, h('td', {}, `Clearance with ${n === 'broches_radius' ? 'the pins of the radius' : n}`),
          h('td', { class: 'hi' }, r.distance_guide_mm === null ? 'far' : mm(r.distance_guide_mm, 1)))))),
      I.alertes.length ? boite('warn', 'Warnings (ulna)', h('ul', {}, I.alertes.map((a) => h('li', {}, a)))) : null,
      boite('def', 'Operating procedure (ulna)', h('ol', {}, I.protocole.map((l) => h('li', {}, l)))),
      h('div', { class: 'ligne-btn' }, fichier('guide_coupe.stl', 'Ulna guide (STL)'), fichier('guide_coupe_scanner.stl', 'Scanner frame'),
        fichier('plan_guide.pdf', 'Dimensioned plan (PDF)'), fichier('guide.png', 'Preview (PNG)'),
        h('button', { type: 'button', class: 'btn petit', onclick: () => ctx.construireGuideUlna() }, 'Rebuild')),
      h('p', { class: 'src' }, `Folder: resultats/${U.dossier}.`)];
  } else {
    etat = [U.etat === 'erreur' ? boite('warn', 'Failure', para(U.erreur || 'unknown error')) : null,
      h('button', { type: 'button', class: 'btn primary', disabled: !plan, onclick: () => ctx.construireGuideUlna() }, 'Build the ulna guide')];
  }
  return boite('def', '2nd bone: cutting guide of the ulna', intro, curseur, erreur, lignes, ...[etat].flat());
}
// check of the torsion: pins, reduction guide or other means
function boiteBrochesTorsion(P, O) {
  const der = Math.abs(O.derotation) >= DEROTATION_MIN;
  return boite('def', 'Control of the torsion',
    para('Controlling the torsion requires a way to block the rotation of the fragments, not necessarily pins. A single pin per fragment does it badly:'),
    h('ul', {},
      h('li', { html: 'with <b>a single pin per fragment</b>, the parallelism is judged by eye (a few degrees of accuracy), and a rotation of the fragment <b>around its own pin</b> does not change the parallelism at all: this is why each fragment carries two pins;' }),
      h('li', { html: 'with a <b>cutting guide alone</b>, the rotation is the remaining error: 1 limb in 7 reoperated for a badly corrected rotation (Worth 2019).' })),
    para(`<b>Here</b>: ${NOM_BROCHES}, drilled through the cutting guide; the distal ones with the inverse of the correction${der ? ` (angle θ + derotation of ${deg(O.derotation)})` : ''}. After the correction, the ${(O.brochesReduction || O.broches).length} pins are parallel and the <b>reduction guide</b> slides onto them until it touches the bone: it can only do so if the position is right. Two pins per fragment block the rotation around the pins; only the sliding along the pins stays free, held by the sleeves resting on the bone. The torsion is <b>controlled without being measured</b>.`),
    para('With reduction guides, publications report a torsion 1.7 ± 2.1° from the target (femur, Hall 2019), 2.6 ± 1.3° in the transverse plane (tibia, Jeon 2023), less than 2° and 1 mm in all planes (pes varus, Bright 2024), more than 90 % of the parameters within 5° (De Armond 2022).'),
    para('<b>Without pins</b>: a <b>patient-specific plate</b> (printed in titanium: Carwardine 2021) whose screw holes are drilled through the cutting guide before the osteotomy imposes the position once screwed; <b>rotation marks</b> drawn on both sides of the cut (offset by the value expected after derotation); an intraoperative check (fluoroscopy, CT) or navigation. The patient-specific plate is not offered by the application; the reduction guide remains the easiest to verify.'),
    sources('worth19', 'hall19', 'jeon23', 'bright24', 'dearmond22', 'carwardine21'));
}

// step 1, segmented bone: origin, side, landmarks, screening of the angles, indication
function texteCasReel(P) {
  const R = P.reel, cles = [...CLES[P.bone].F, ...CLES[P.bone].S], v = P.validation;
  const lignesOs = [
    ['CT series', nomSerie(R.serie)],
    ['Bone', `${LeOs(P)}, ${R.cote === 'gauche' ? 'left' : 'right'}${R.miroir ? ' (mirrored)' : ''}`],
    ['Length', mm(R.longueur_mm, 0)],
    ['Automatic landmarks', `${Object.keys(R.reperes).length} (automatic computation)`],
  ];
  const out = [
    para(`Bone analysed: ${leOs(P)} <b>segmented on the CT</b> (tab 1). Its anatomical landmarks were placed <b>automatically</b> by the program (landmark computation): these, and not the synthetic bone, are what the CORA method uses here.`),
    lignes(lignesOs),
    R.miroir ? para('Left limb: it is analysed <b>mirrored</b>, as a right limb (same conventions as the synthetic bone); the exported prescription keeps the matrix to go back to the scanner.') : null,
  ];
  if (R.avertissements?.length) out.push(boite('warn', 'To check', ...R.avertissements.map((a) => para(a))));
  if (P.D) {
    out.push(boite('def', 'Test deformity (simulation)',
      para(`A known deformity was imposed on this real bone: <b>${deg(P.thetaF, 0)} of ${P.frontal}</b>${P.sagittal === 'none' ? '' : ` + <b>${deg(P.thetaS, 0)} of ${P.sagittal}</b>`}, apex at ${fr(P.niveau * 100, 0)} % of the length (true θ = ${deg(v.thetaVrai)}). The octahedron marks the imposed apex; the bone before deformity is transparent.`),
      para(`Reference: <b>${nomRef(P)}</b>. ${P.reference === 'sain' ? 'The method must find exactly the imposed deformity.' : 'The difference with the imposed deformity will show the effect of the natural variation of this bone around the norms.'}`)));
  }
  out.push(para(`The points ${P.D ? 'mark' : 'show'} the detected landmarks; rotate the view to check them.`));
  out.push(P.bone === 'radius' ? sources('paley', 'fox06', 'kwon22', 'duncan22', 'kroner17') : P.bone === 'humerus' ? sources('paley', 'wood14', 'smith17', 'shihtzuHum') : sources('paley', 'dismukes', 'dismukes08', 'tomlinson'));
  return out;
}
// Radius: how the axes of the two segments are built (step “Frontal: axes and CORA”)
function paraAxesRadius(P) {
  const n = P.mesures.normal;
  return P.axeDist.depuis.startsWith('joint line')
    ? para(`<b>Proximal axis</b>: the anatomical axis of the proximal segment (midpoints of the shaft at 20 and 40 %), healthy in this dog. <b>Distal axis</b>: the distal segment is short and deformed; so we start from the <b>carpal surface</b> with the <b>normal</b> angles LDRA (${deg(n.LDRA)}) and CdDRA (${deg(n.CdDRA)}), as in Fox (2006), then the normal curvature of the radius is removed (procurvatum ${deg(n.procurvatum)}, half of the normal valgus): a normal radius would give two parallel axes. In the side view, the distal axis crosses the proximal axis at the level of the frontal CORA (a single angulation).`)
    : para('<b>Proximal axis</b>: midpoints of the shaft at 20 and 40 %. <b>Distal axis</b>: midpoints at 60 and 80 %, minus the normal curvature of the radius (no joint norms for this case).');
}

// value of the projected angle of the axis built (view k, segment), used in the text of step 7
function arcValeur(P, k, seg) {
  const sp = SPEC[P.bone][k][seg], to2 = VUE[k].to2, axe = seg === 'prox' ? P.axeProx : P.axeDist;
  return P2.angU(P2.sub(to2(P.L[sp.a[1]]), to2(P.L[sp.a[0]])), P2.mul(P2.norm(to2(axe.d)), sp.s));
}

// ------------------------------------------------------------ torsion step --
function dessinTorsion(P, ctx) {
  const T = ctx.torsion, L = T.L, A = T.m?.axes || axesTorsion(P.bone, L), b = P.ref.ax;     // definition used (published if possible)
  // transverse axes in 3D (CT)
  for (const [k, nom] of [['prox', A.nomProx], ['dist', A.nomDist]]) {
    const [a, c] = A[k].map((key) => L[key]);
    const d = V.norm(V.sub(c, a));
    OV.base.seg(V.sub(a, V.mul(d, 8)), V.add(c, V.mul(d, 8)), COL.trans, 3);
    OV.base.label(nom, V.add(c, V.mul(d, 14)), 'trans');
  }
  // width projected on the craniocaudal radiograph (epicondyles or malleoli)
  const [k1, k2] = P.bone === 'femur' ? ['epi_med', 'epi_lat'] : ['mall_med', 'mall_lat'];
  const y = (L[k1][1] + L[k2][1]) / 2, z = P.coraC[2];
  const xs = [L[k1][0], L[k2][0]];
  OV.base.seg([xs[0], y, z], [xs[1], y, z], COL.cut, 2.6);
  for (const x of xs) OV.base.seg([x, y - 5, z], [x, y + 5, z], COL.cut, 2);
  OV.base.label(`projected width ${mm(T.m.radio.epicondyles)}`, [Math.max(...xs) + 34, y, z], 'cut');
  // the two transverse axes brought into one transverse plane, under the bone (readable in the axial view)
  const yc = b.y_bot + 10;
  const proj = (key) => { const p = L[key]; return [p[0], yc, p[2]]; };
  const tp = V.norm(V.sub(proj(A.prox[1]), proj(A.prox[0]))), td = V.norm(V.sub(proj(A.dist[1]), proj(A.dist[0])));
  const c0 = V.mid(proj(A.dist[0]), proj(A.dist[1]));
  OV.base.seg(V.sub(c0, V.mul(td, 22)), V.add(c0, V.mul(td, 22)), COL.trans, 1.6, { opacity: 0.6 });
  OV.base.seg(V.sub(c0, V.mul(tp, 22)), V.add(c0, V.mul(tp, 22)), COL.trans, 1.6, { dashed: true, dashSize: 3, gapSize: 3, opacity: 0.8 });
}
function courbeTorsionSVG(P, T) {
  const W = 340, H = 150, m = { l: 38, r: 10, t: 12, b: 28 };
  const pts = T.courbe, xs = pts.map((p) => p.a), ys = pts.map((p) => p.largeur);
  const x0 = xs[0], x1 = xs[xs.length - 1], yMax = Math.max(...ys), y0 = Math.floor(Math.min(...ys) - 1), y1 = Math.ceil(yMax + 1);
  const X = (a) => m.l + (a - x0) / (x1 - x0) * (W - m.l - m.r), Y = (v) => m.t + (y1 - v) / (y1 - y0) * (H - m.t - m.b);
  const path = pts.map((p, i) => `${i ? 'L' : 'M'}${X(p.a).toFixed(1)},${Y(p.largeur).toFixed(1)}`).join('');
  const prec = 0.5;                                    // measurement accuracy on the radiograph (mm)
  const aCur = T.tau + T.rho, wCur = T.m.radio.epicondyles;          // total rotation of the distal end
  const ticksX = [-40, -20, 0, 20, 40].map((a) => `<line x1="${X(a)}" x2="${X(a)}" y1="${H - m.b}" y2="${H - m.b + 4}" stroke="var(--fg-3)"/><text x="${X(a)}" y="${H - m.b + 15}" text-anchor="middle">${a}°</text>`).join('');
  const ticksY = [y0, Math.round((y0 + y1) / 2), y1].map((v) => `<text x="${m.l - 6}" y="${Y(v) + 4}" text-anchor="end">${v}</text>`).join('');
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Projected width as a function of the rotation of the distal end">
    <rect x="${m.l}" y="${Y(yMax)}" width="${W - m.l - m.r}" height="${Y(yMax - prec) - Y(yMax)}" fill="var(--c-cut)" opacity=".14"/>
    <line x1="${m.l}" x2="${m.l}" y1="${m.t}" y2="${H - m.b}" stroke="var(--line)"/><line x1="${m.l}" x2="${W - m.r}" y1="${H - m.b}" y2="${H - m.b}" stroke="var(--line)"/>
    ${ticksX}${ticksY}
    <path d="${path}" fill="none" stroke="var(--c-cut)" stroke-width="2"/>
    <circle cx="${X(clamp(aCur, x0, x1))}" cy="${Y(wCur)}" r="4.5" fill="var(--c-cora)"/>
    <text x="${W - m.r}" y="${Y(yMax) - 3}" text-anchor="end" fill="var(--fg-3)">±${fr(prec)} mm band: undetectable rotation</text>
    <text x="${(W + m.l) / 2}" y="${H - 1}" text-anchor="middle">rotation of the distal end relative to the film</text>
  </svg>`;
}
function texteTorsion(P, ctx) {
  const T = ctx.torsion, m = T.m, m0 = T.m0, A = m?.axes || axesTorsion(P.bone, T.L);
  const W0 = Math.max(...T.courbe.map((p) => p.largeur));
  const aPrec = Math.acos(1 - 0.5 / W0) * DEG, aMag = Math.acos(0.95) * DEG;
  const rad = P.bone === 'radius', hum = P.bone === 'humerus';
  const nomAngle = P.bone === 'femur' ? 'femoral torsion angle (anteversion)' : rad ? 'radial torsion angle' : hum ? 'humeral torsion angle' : 'tibial torsion angle';
  const [bProx, bDist] = P.bone === 'femur' ? ['the hip', 'of the stifle'] : rad ? ['the elbow', 'of the carpus'] : hum ? ['the shoulder', 'of the elbow'] : ['the stifle', 'of the hock'];
  const bDistNu = P.bone === 'femur' ? 'the stifle' : rad ? 'the carpus' : hum ? 'the elbow' : 'the hock';
  const TNh = TORSION_NORMALE.humerus;
  const seuil = P.bone === 'femur' ? 'anteversion < 20°: external torsion; > 35°: internal torsion'
    : rad ? 'radial torsion of the healthy dog 3.6 ± 6.4° (Kroner 2017): above +16.4°, external torsion; below −9.2°, internal torsion (± 2 standard deviations)'
      : hum ? `humeral torsion: no published value retained; reference = healthy humerus of the model (${fr(TNh.m, 1)}°), thresholds ± 12°`
        : 'tibial torsion < −10°: internal torsion; > +2°: external torsion (− internal, + external)';
  const largeurNom = P.bone === 'femur' ? 'epicondylar' : rad ? 'bistyloid (styloids of the radius and of the ulna)' : hum ? 'epicondylar' : 'bimalleolar';
  const curseurs = h('div', { class: 'sliders' },
    curseur('t-tau', 'Torsion of the bone τ (anatomical)', -40, 40, 1, T.tau, (x) => `${x > 0 ? '+' : ''}${fr(x, 0)}°`, (x) => ctx.setTorsion(x, null), 'internal', 'external'),
    curseur('t-rho', 'Rotation on the table ρ (positioning)', -40, 40, 1, T.rho, (x) => `${x > 0 ? '+' : ''}${fr(x, 0)}°`, (x) => ctx.setTorsion(null, x), 'medially', 'laterally'),
    h('div', { class: 'seg', role: 'group', 'aria-label': 'Examples' },
      h('button', { type: 'button', onclick: () => ctx.setTorsion(20, 0, true) }, 'τ = 20°'),
      h('button', { type: 'button', onclick: () => ctx.setTorsion(0, 20, true) }, 'ρ = 20°'),
      h('button', { type: 'button', onclick: () => ctx.setTorsion(20, -20, true) }, 'τ = 20°, ρ = −20°'),
      h('button', { type: 'button', onclick: () => ctx.setTorsion(0, 0, true) }, '0')));
  const JT = P.reel ? S.reel.json?.torsion : null;
  const nomStatut = { normale: 'within the normal range', externe: 'external torsion', interne: 'internal torsion' };
  const statutDe = (t) => { const sl = TORSION_NORMALE[P.bone].seuils; return t < sl[0] ? (P.bone === 'femur' ? 'externe' : 'interne') : t > sl[1] ? (P.bone === 'femur' ? 'interne' : 'externe') : 'normale'; };
  const mesureReel = JT ? boite(JT.statut === 'normale' ? 'ok' : 'warn', 'Measurement on this bone (CT)',
    para(`${P.bone === 'femur' ? 'Femoral anteversion' : rad ? 'Radial torsion' : 'Tibial torsion'} of the segmented bone: <b>${deg(JT.valeur_deg)}</b>, ${nomStatut[JT.statut] || JT.statut} (normal ${fr(JT.normale.m, 0)}°${JT.normale.sd ? ` ± ${fr(JT.normale.sd, 0)}°` : ''}; ${seuil}).`),
    para(`Published definition: ${JT.definition}.`),
    rad && isNum(S.reel.json?.torsion_coude_deg) ? para(`Relative to the <b>elbow</b> (axis of the condyles of the humerus), the carpus is turned by ${deg(S.reel.json.torsion_coude_deg)}: this value includes the position of the forearm on the table (pronation, supination), not only the torsion of the bone; it is only indicative.`) : null,
    !rad && isNum(JT.definition_cora3d_deg) ? para(`With the other common definition (${P.bone === 'femur' ? 'neck axis close to the head' : 'bimalleolar axis'}), this same bone would give ${deg(JT.definition_cora3d_deg)}, that is “${nomStatut[statutDe(JT.definition_cora3d_deg)]}”: the definition matters as much as the measurement. ${P.bone === 'femur' ? 'The centre of the head and the base of the neck are still estimated automatically: to be confirmed by manual picking.' : ''}`) : null,
    rad ? sources('kroner17', 'kwon22') : sources(P.bone === 'femur' ? 'alaiyan' : 'bruhT', 'longo')) : null;
  return [
    para(`The <b>torsion</b> is a rotation of one end of the bone relative to the other, <b>around the long axis</b>. Here the ${P.reel ? 'segmented' : '<b>healthy</b>'} bone is twisted by τ and it can also be laid askew on the table (ρ). <b>Ax</b> button: axial view, along the bone.`),
    mesureReel,
    curseurs,
    h('table', { class: 't' }, h('caption', {}, 'CT (3D) / front-view radiograph (2D)'),
      h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, 'Measurement'), h('th', { scope: 'col' }, 'Here'), h('th', { scope: 'col' }, P.reel ? 'Bone as is' : 'Healthy bone'))),
      h('tbody', {},
        h('tr', {}, h('td', {}, `3D: ${nomAngle}`), h('td', { class: 'hi', id: 'tor-3d' }, deg(m.torsion3D)), h('td', {}, deg(m0.torsion3D))),
        h('tr', {}, h('td', {}, `2D: projected ${largeurNom} width`), h('td', { class: 'hi', id: 'tor-w' }, mm(m.radio.epicondyles, 2)), h('td', {}, mm(m0.radio.epicondyles, 2))),
        h('tr', {}, h('td', {}, `2D: distance between ${P.bone === 'femur' ? 'the condyles (distal points)' : rad ? 'the edges of the radial head' : hum ? 'the lesser and greater tubercles' : 'the caudal condyles'}`), h('td', { class: 'hi', id: 'tor-c' }, mm(m.radio.condyles, 2)), h('td', {}, mm(m0.radio.condyles, 2))))),
    h('div', { id: 'tor-chart', html: courbeTorsionSVG(P, T) }),
    boite('def', 'Projected width and torsion: limits of the front-view radiograph',
      para(`Geometrically, the projected width of an end is W·cos α, where α is its rotation <b>relative to the film</b> (here ${largeurNom} width, W = ${mm(W0)}; the same computation applies to the distance between the condyles). This measurement has four limits:`),
      h('ol', {},
        h('li', { html: `<b>cos α is flat near 0</b>: the bone must rotate by ${deg(aPrec, 0)} to lose 0.5 mm (the accuracy of a measurement on a radiograph), and by ${deg(aMag, 0)} to lose 5 %, the usual uncertainty on the magnification.` }),
        h('li', { html: '<b>No sign</b>: an internal and an external rotation of the same value give the same width.' }),
        h('li', { html: `<b>Rotation on the table or torsion?</b> The width only depends on τ + ρ. The examples “ρ = 20°” and “τ = 20°” give the same radiograph ${bDist}, but only the second one is a torsion. With “τ = 20°, ρ = −20°”, ${bDistNu} looks perfect and the torsion “moves” to ${bProx}.` }),
        h('li', { html: 'The torsion is a <b>difference</b> between two ends: the orientation of both ends in the same frame is needed, which a single front view does not give.' })),
      para('The principle is nevertheless used in clinical practice, in a more robust form: the beam (image intensifier) is rotated until the “standard” profile of the knee is obtained, then that of the neck; the difference between the two rotation angles is the anteversion (Tornetta method). Reported error: 4 to 9°. In humans, the “diameter difference” and “cortical step” signs (Krettek) use the same idea, with a correct sensitivity only above ≈ 15°.'),
      sources('tornetta', 'ivanov', 'krettek', 'fang')),
    boite('def', 'Locating the torsion in 3D (CT)',
      para(`A transverse axis is chosen at each end (${A.nomProx}; ${A.nomDist}), both are projected on the plane perpendicular to the long axis and the angle between them is measured. The rotation of the bone on the table has <b>no effect</b> (ρ slider): this is the benefit of a frame attached to the bone.`),
      para(`Published thresholds (Longo et al. 2022, dog): ${seuil}.`),
      sources('aper', 'dudley', 'bruhF', 'longo')),
    boite('def', 'In the dog: radiography versus CT',
      h('ul', {},
        h('li', {}, 'Tibia: a standard radiograph cannot tell a torsion from a rotation of the limb during the exposure; a normal tibia can look twisted and vice versa (Apelt 2005).'),
        h('li', {}, 'Femur: a well-positioned axial view can be enough in normal dogs (Dudley 2006), but the radiographic methods do not correlate with CT in Labradors and only CT locates the torsion (Mostafa 2014).'),
        h('li', {}, 'A rotation of the femur of more than ±5° changes the aLDFA unpredictably (Miles 2016): the torsion also distorts the frontal angles.'),
        h('li', {}, 'Radius: beyond 15° of torsion, the angles measured in the front view on a radiograph are wrong by more than 5° (Kwon 2022); here each joint is measured in its own frame, and the torsion is measured on CT (Kroner 2017).'),
        h('li', {}, 'Two orthogonal radiographs are only enough with a 3D model of the bone (EOS system in humans ≈ CT): that is a 3D reconstruction, not a 2D reading.')),
      sources('apelt', 'dudley', 'mostafa', 'miles', 'folinais')),
  ];
}
