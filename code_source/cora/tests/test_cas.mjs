// =============================================================================
// test_cas.mjs: checks the CORA 3D planning on the synthetic model
// -----------------------------------------------------------------------------
// 24 cases (femur / tibia / radius / humerus × varus / valgus × none / procurvatum / recurvatum), with the default
// settings, then on a grid of amplitudes F, S and apex levels. For each case:
//   · measured 3D θ = imposed θ; projected components F and S = imposed values; correct types;
//     formula tan²θ = tan²F + tan²S; orientation φ;
//   · almost secant axes (δ); imposed apex on the bisector plane; frontal and sagittal CORA at the same level;
//   · after correction (closing and opening): joint angles = normal values in both
//     planes, zero residual angle and translation, shortening / lengthening;
//   · the closing wedge contains bone, on the convex side;
//   · reduction pins: placed outside the cartilage and the neighbouring bones, angle ≤ θ before correction, parallel after;
//   · prescription for the guide (format v2.2 = v2.1 + reduction system) complete and consistent.
// Torsion: the 3D measurement finds τ again and ignores the positioning rotation ρ; the projected width
// only depends on τ + ρ.
//
// Usage: node tests/test_cas.mjs        (Node ≥ 22, no dependency)
//        node tests/test_cas.mjs --export <folder>   also writes prescription.json + STL of one case
// =============================================================================
import fs from 'fs';
import zlib from 'zlib';
import path from 'path';
import { fileURLToPath } from 'url';
import * as C from '../app/cora_simple.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const meta = JSON.parse(fs.readFileSync(path.join(ROOT, 'build/bones_pack.json'), 'utf8'));
const raw = zlib.gunzipSync(fs.readFileSync(path.join(ROOT, 'build/bones_pack.bin.gz')));
const buf = raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength);
const bones = {};
// same model as the application: femur, tibia, fibula, patella, fabellae; humerus, radius, ulna (front limb), with the
// cartilage map
for (const name of ['femur', 'tibia', 'fibula', 'patella', 'fabellae', 'humerus', 'radius', 'ulna']) {
  const info = meta.bones[name];
  const q = new Uint16Array(buf, info.pos[0], info.pos[1] / 2);
  const pos = new Float32Array(q.length);
  for (let i = 0; i < q.length; i++) pos[i] = info.lo[i % 3] + q[i] * info.scale[i % 3];
  const idx = info.index32 ? Uint32Array.from(new Uint32Array(buf, info.idx[0], info.idx[1] / 4)) : Uint32Array.from(new Uint16Array(buf, info.idx[0], info.idx[1] / 2));
  bones[name] = { pos, idx, cart: new Uint8Array(buf.slice(info.cart[0], info.cart[0] + info.cart[1])) };
}
const model = { meta, bones };

const f = (x, d = 2) => (Number.isFinite(x) ? x.toFixed(d) : String(x));
let echecs = 0, nLimites = 0;
const verifie = (cond, msg) => { if (!cond) { echecs++; console.log('   FAIL: ' + msg); } };
const pire = {};                                        // largest differences met (final summary)
const note = (k, x) => { pire[k] = Math.max(pire[k] ?? 0, Math.abs(x)); };

// ------------------------------------------------------------ normal values of the model
for (const bone of C.OS) {
  const n = C.reference(model, bone).normal, lit = C.LITTERATURE[bone];
  console.log(`Healthy bone (${bone}): ` + Object.keys(lit).map((k) => `${k} ${f(n[k], 1)}° (lit. ${lit[k].m} ± ${lit[k].sd})`).join(' · '));
}

function controle(cas, opts, bavard) {
  const P = C.planifier(model, cas, opts);
  const v = P.validation, n = P.mesures.normal;
  const tag = `${cas.id} F=${P.thetaF}° S=${P.thetaS}° level=${P.niveau}`;
  const cles = [...C.CLES[cas.bone].F, ...C.CLES[cas.bone].S];
  if (bavard) {
    console.log(`\n${tag}`);
    console.log(`   θ ${f(v.thetaMesure, 3)}° (imposed ${f(v.thetaVrai, 3)}°, 2D formula ${f(v.theta2D, 3)}°) · F ${f(v.FMesure)}° ${v.typeF} · S ${f(v.SMesure)}° ${v.typeS} · φ ${f(v.phi, 1)}° (imposed ${f(v.phiVrai, 1)}°) · ψ ${f(P.psi, 1)}°`);
    console.log(`   CORA: level ${f(v.niveauCORA, 1)} mm (apex ${f(v.niveauApex, 1)} mm; frontal ${f(v.niveauF, 1)}, sagittal ${v.typeS === 'none' ? 'n/a' : f(v.niveauS, 1)}), δ ${f(v.delta, 3)} mm, apex → bisector plane ${f(v.apexBissectrice, 3)} mm`);
  }
  // deformity recovered
  verifie(Math.abs(v.ecartTheta) < 0.05, `${tag}: θ difference ${f(v.ecartTheta, 3)}°`); note('θ (°)', v.ecartTheta);
  // θ: angle between the axes built = angle between the healthy axis and the rotated healthy axis (exact)
  verifie(Math.abs(v.thetaMesure - v.thetaAxesVrai) < 1e-3, `${tag}: θ ${f(v.thetaMesure, 4)}° ≠ ${f(v.thetaAxesVrai, 4)}°`); note('θ − θ axes (°)', v.thetaMesure - v.thetaAxesVrai);
  // measured F and S = true projected values (exact); difference from the nominal values (projection effect) noted
  verifie(Math.abs(P.Fm - v.FProjVrai) < 1e-3 && Math.abs(P.Sm - v.SProjVrai) < 1e-3, `${tag}: F ${f(P.Fm, 4)} / ${f(v.FProjVrai, 4)}, S ${f(P.Sm, 4)} / ${f(v.SProjVrai, 4)}`);
  note('F − true projected F (°)', P.Fm - v.FProjVrai); note('S − true projected S (°)', P.Sm - v.SProjVrai);
  note('F − F nominal (°) [projection]', v.FMesure - P.thetaF); note('S − S nominal (°) [projection]', v.SMesure - P.thetaS);
  verifie(Math.abs(v.FMesure - P.thetaF) < 0.5 && Math.abs(v.SMesure - P.thetaS) < 0.5, `${tag}: F ${f(v.FMesure, 3)}°, S ${f(v.SMesure, 3)}° far from the imposed values`);
  verifie(v.typeF === cas.frontal && v.typeS === cas.sagittal, `${tag}: types ${v.typeF} / ${v.typeS}`);
  verifie(Math.abs(v.theta2D - v.thetaMesure) < 0.5, `${tag}: 2D formula ${f(v.theta2D, 3)}° ≠ 3D θ`); note('2D formula − 3D θ (°) [projection]', v.theta2D - v.thetaMesure);
  verifie(Math.abs(v.phi - v.phiVrai) < 1, `${tag}: φ ${f(v.phi, 2)}° instead of ${f(v.phiVrai, 2)}°`); note('φ (°) [projection]', v.phi - v.phiVrai);
  verifie(v.delta < 0.1, `${tag}: skew axes, δ = ${f(v.delta, 3)} mm`); note('δ (mm)', v.delta);
  verifie(v.apexBissectrice < 0.2, `${tag}: apex ${f(v.apexBissectrice, 3)} mm from the bisector plane`); note('apex → bisector (mm)', v.apexBissectrice);
  if (cas.sagittal !== 'none') { verifie(Math.abs(v.niveauF - v.niveauS) < 1, `${tag}: frontal CORA ${f(v.niveauF, 1)} / sagittal ${f(v.niveauS, 1)}`); note('levels F / S (mm)', v.niveauF - v.niveauS); }
  // osteotomies
  for (const kind of ['fermeture', 'ouverture']) {
    const O = P.osteo[kind];
    const ecarts = cles.map((k) => Math.abs(O.post[k] - n[k]));
    if (bavard) console.log(`   ${kind.padEnd(10)}: hinge d = ${f(O.d, 1)} mm, ${kind === 'fermeture' ? 'base' : 'opening'} ${f(O.base)} mm, pins ${f(O.angleBroches, 3)}°, ` +
      `after correction ${cles.map((k) => `${k} ${f(O.post[k])}°`).join(' · ')}, residual ${f(O.residuel, 4)}°, translation ${f(O.decalage, 3)} mm, Δ length ${f(O.dLongueur)} mm`);
    // radius: its axes are ANATOMICAL (midpoints of the shaft at 20, 25, 40, 60, 75 and 80 % of the length), measured
    // again on the corrected bone as on a postoperative radiograph; the shortened (closing) or lengthened (opening) bone
    // shifts these levels by 1 to 2 mm on a bowed bone: the bowing angles (procurvatum, frontal angle)
    // move by a few tenths of a degree, the joint angles by a few hundredths. Tolerance 1° (norms ± 2 SD:
    // 3 to 8°). The other bones (mechanical axes): 0.05°.
    const tolPost = cas.bone === 'radius' ? 1.0 : 0.05;
    verifie(Math.max(...ecarts) < tolPost, `${tag} ${kind}: post-op angles ≠ normal (${ecarts.map((e) => f(e, 3)).join(', ')})`);
    note(cas.bone === 'radius' ? 'post-op angles radius (°) [axes measured again]' : 'post-op angles (°)', Math.max(...ecarts));
    verifie(O.residuel < 0.01 && O.decalage < 0.1, `${tag} ${kind}: residual ${f(O.residuel, 3)}°, translation ${f(O.decalage, 3)} mm`); note('residual translation (mm)', O.decalage);
    // faces of the osteotomy in contact after the angular correction: coincident faces (closing), hinge edge
    // on the proximal face (opening); rule 2: the fragment slides along the cut (planned translation)
    const glisse = C.V.sub(C.RT.apply(O.Tang, O.charniere), O.charniere);
    const contact = Math.abs(C.V.dot(glisse, kind === 'fermeture' ? P.axeProx.d : P.bis.b));
    verifie(contact < 1e-6, `${tag} ${kind}: osteotomy faces ${f(contact, 6)} mm apart after correction`); note('faces: distance after correction (mm)', contact);
    // rule 1: closing shortens, opening lengthens (rule 2: the translation may reverse a small difference)
    if (O.regle === 1) verifie(kind === 'fermeture' ? O.dLongueur < 0 : O.dLongueur > 0, `${tag} ${kind}: Δ length ${f(O.dLongueur)} mm of unexpected sign`);
    else verifie(Math.abs(C.V.dot(glisse, P.axeProx.d)) < 1e-6 || kind === 'ouverture', `${tag} ${kind}: rule 2, translation outside the cutting plane`);
    // pins: θ between them, parallel after correction
    const dDistCorr = C.M3.mv(O.T.R, O.broches[1].dir);
    // (tolerance 1e-4°: acos is only accurate to ≈ 1e-6° close to 0)
    // pins rotated around the bone to avoid the fibula or the cartilage: the angle between the pairs is then at most θ;
    // the clinical invariant is that they are parallel after the correction
    // known limit: radius, apex at 85 % (distal fragment of 24 mm, carpus) and opening wedge of more than 35°: the distal
    // pin finds no room outside the cartilage (planning reported, no guide); noted, not counted as a failure
    const limite = cas.bone === 'radius' && P.niveau >= 0.85 && P.theta > 35 && kind === 'ouverture' && !O.placementBroches.ok;
    if (limite) { nLimites++; console.log(`   limit: ${tag} ${kind}: ${O.alertes.filter((a) => /pin/.test(a)).join('; ')}`); }
    verifie(O.angleBroches <= P.theta + 1e-4 && C.V.angle(O.broches[0].dir, dDistCorr) < 1e-4 && (O.placementBroches.ok || limite), `${tag} ${kind}: pins ${f(O.angleBroches, 4)}° (placement ${O.placementBroches.ok ? 'ok' : 'impossible'})`);
    // pin spacing necessarily symmetric: the same between P1-P2 and between D1-D2
    verifie(O.placementBroches.ecartProx === O.placementBroches.ecartDist, `${tag} ${kind}: different spacings (${O.placementBroches.ecartProx} / ${O.placementBroches.ecartDist} mm)`);
    if (kind === 'fermeture') verifie(Math.abs(O.angleCoupes - P.theta) < 1e-4, `${tag}: angle between the cuts ${f(O.angleCoupes, 4)}° ≠ θ`);
    // prescription
    const pr = C.prescription(P, kind);
    verifie(pr.schema_version === 'v2.2' && pr.plans_coupe.length === (kind === 'fermeture' ? 2 : 1) && pr.broches.length === 2
      && Math.abs(pr.coin.angle_deg - P.theta) < 1e-3 && pr.guide && pr.guide.centre_section.length === 3, `${tag} ${kind}: incomplete prescription`);
  }
  // the closing wedge: vertices between the two planes, on the convex side of the hinge
  const Of = P.osteo.fermeture, [p1, p2] = Of.plans, pos = P.pos[cas.bone];
  let nIn = 0, sCvx = 0;
  for (let i = 0; i < pos.length; i += 3) {
    const x = [pos[i], pos[i + 1], pos[i + 2]];
    if (C.V.dot(C.V.sub(x, p1.p), p1.n) > 0 && C.V.dot(C.V.sub(x, p2.p), p2.n) < 0) { nIn++; sCvx += C.V.dot(C.V.sub(x, Of.charniere), P.bis.c); }
  }
  verifie(nIn > 20 && sCvx > 0, `${tag}: closing wedge empty or on the wrong side (${nIn} vertices)`);
  return P;
}

for (const cas of C.CAS) controle(cas, {}, true);

// grid: amplitudes F × S × levels
let nGrille = 0;
for (const cas of C.CAS) {
  const R = C.REGLAGES[cas.bone];
  for (const thetaF of [5, 15, 30]) for (const thetaS of cas.sagittal === 'none' ? [0] : [3, 12, 25]) for (let k = 0; k <= 2; k++) {
    controle(cas, { thetaF, thetaS, niveau: +(R.niveaux[0] + (R.niveaux[1] - R.niveaux[0]) * k / 2).toFixed(3) }, false);
    nGrille++;
  }
}
console.log(`\nGrid: ${nGrille} additional variants checked${nLimites ? ` (${nLimites} known limit(s), see above)` : ''}.`);

// ------------------------------------------------------------ pin spacing and plate screws
// 1) imposed spacing: the value requested, the same for both pairs; 2) plate screws: each pin keeps at least
// the requested margin of bone with each screw; 3) critical scenario: screws placed exactly where the placement without
// screws puts the pins (plate over the reduction guide): the pins must move, still with a common spacing.
console.log('\nPin spacing and plate screws:');
for (const id of ['femur-varus-none', 'tibia-varus-procurvatum', 'radius-valgus-procurvatum']) {
  const cas = C.casDe(id);
  const P0 = C.planifier(model, cas, {});
  const P8 = C.planifier(model, cas, { parametresGuide: { ecart_broches_mode: 1, ecart_broches_mm: 8 } });
  for (const kind of ['fermeture', 'ouverture']) {
    const b0 = P0.osteo[kind].placementBroches, b8 = P8.osteo[kind].placementBroches;
    verifie(b8.ok && b8.entraxeMode === 'imposed' && b8.ecartProx === 8 && b8.ecartDist === 8, `${id} ${kind}: imposed spacing of 8 mm not respected (${b8.ecartProx} / ${b8.ecartDist})`);
    // screws at the exact place of the pins without screws (1st screw on P1, step = spacing)
    const pg = { vis_par_fragment: 3, vis_pas_mm: b0.ecartProx, vis_espace_central_mm: 2 * b0.eProx };
    const Pv = C.planifier(model, cas, { parametresGuide: pg });
    const bv = Pv.osteo[kind].placementBroches, prv = C.prescription(Pv, kind);
    verifie(bv.ok && bv.ecartProx === bv.ecartDist && bv.degagementVis >= C.INSTRUMENT.margeVis - 1e-9,
      `${id} ${kind}: screws on the default pins: placement ${bv.ok ? 'ok' : 'impossible'}, spacings ${bv.ecartProx} / ${bv.ecartDist}, bone kept ${f(bv.degagementVis)} mm`);
    verifie(prv.vis_plaque && prv.vis_plaque.distances_coupe_mm.length === 3 && prv.placement_broches.degagement_vis_mm === +bv.degagementVis.toFixed(2),
      `${id} ${kind}: incomplete vis_plaque prescription`);
    console.log(`   ${id} ${kind}: without screws P1 at ${f(b0.eProx, 1)} mm, spacing ${b0.ecartProx} mm; screws at ${prv.vis_plaque.distances_coupe_mm.join(', ')} mm -> P1 at ${f(bv.eProx, 1)} mm, D1 at ${f(bv.eDist, 1)} mm, spacing ${bv.ecartProx} mm, bone kept ≥ ${f(bv.degagementVis)} mm`);
  }
}

// ------------------------------------------------------------ torsion
console.log('\nTorsion (healthy bone twisted by τ, laid askew by ρ):');
for (const bone of C.OS) {
  const T0 = C.planTorsion(model, bone, 0, 0);
  for (const [tau, rho] of [[20, 0], [0, 20], [20, -20], [-15, 10], [35, 0]]) {
    const T = C.planTorsion(model, bone, tau, rho);
    const ref = C.planTorsion(model, bone, tau + rho, 0);          // same rotation of the distal end
    console.log(`   ${bone} τ ${String(tau).padStart(3)}° ρ ${String(rho).padStart(3)}°: 3D torsion ${f(T.m.torsion3D, 1)}° (Δ ${f(T.dTorsion, 2)}°), projected width ${f(T.m.radio.epicondyles)} mm (healthy ${f(T0.m.radio.epicondyles)} mm)`);
    // femur: an external torsion reduces the anteversion; tibia: external = positive (Methods of Longo 2022)
    const sg = bone === 'femur' ? -1 : 1;
    verifie(Math.abs(sg * T.dTorsion - tau) < 0.5, `${bone} τ=${tau} ρ=${rho}: 3D torsion Δ ${f(T.dTorsion, 2)}°`); note('3D torsion (°)', sg * T.dTorsion - tau);
    verifie(Math.abs(T.m.radio.epicondyles - ref.m.radio.epicondyles) < 1e-6, `${bone} τ=${tau} ρ=${rho}: the projected width does not only depend on τ + ρ`);
  }
  const W = Math.max(...T0.courbe.map((p) => p.largeur));
  console.log(`   ${bone}: max width ${f(W)} mm; rotation to lose 0.5 mm: ${f(Math.acos(1 - 0.5 / W) * C.DEG, 1)}°; to lose 5 %: ${f(Math.acos(0.95) * C.DEG, 1)}°`);
}

console.log('\nLargest differences: ' + Object.entries(pire).map(([k, x]) => `${k} ${f(x, 4)}`).join(' · '));

// ------------------------------------------------------------ export (optional)
const iExp = process.argv.indexOf('--export');
if (iExp > 0) {
  const dir = process.argv[iExp + 1];
  fs.mkdirSync(dir, { recursive: true });
  const cas = C.casDe(process.argv[iExp + 2] || 'tibia-varus-procurvatum'), kind = process.argv[iExp + 3] || 'fermeture';
  const P = C.planifier(model, cas, {});
  fs.writeFileSync(path.join(dir, 'prescription.json'), JSON.stringify(C.prescription(P, kind), null, 2));
  fs.writeFileSync(path.join(dir, `${cas.bone}_deforme.stl`), C.stlBinary([{ pos: P.pos[cas.bone], idx: bones[cas.bone].idx }], `${cas.bone} deforme`));
  console.log(`\nExport: ${cas.id}, ${kind} -> ${dir}`);
}

console.log(echecs ? `\n${echecs} failure(s).` : '\nAll the checks passed.');
process.exit(echecs ? 1 : 0);
