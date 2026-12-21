// =============================================================================
// test_reel.mjs: CORA planning on the segmented bones (femur, tibia, radius of the CT)
// -----------------------------------------------------------------------------
// Reads exemples/<series>/ (or the folder given): cora_<bone>.json and cora_<bone>.bin (written by etape6_reperes.py) and checks:
//   1. the bone as is, reference “normal values”: planning without error, angles compared with the norms;
//   2. test deformities on the real bone (6 cases: varus / valgus × none / procurvatum / recurvatum), reference =
//      the bone before deformity (ideal contralateral limb): θ, F, S recovered, postoperative angles = normal,
//      zero residual angle and translation, pins parallel after correction, complete prescription;
//   3. same deformities, reference “normal values”: θ recovered within the natural difference of the bone; femur: CORA
//      at the level of the apex (rule “a single angulation”);
//   4. matrix bone -> scanner of the prescription: gives back the landmarks in the scanner frame;
//   5. radius (front limb, dog A: deformed on both sides): closing wedge feasible, valid pins, torsion
//      brought back to normal, without residual angle or translation, and after correction LDRA, CdDRA and procurvatum
//      within the norms (± 2 standard deviations): this is the target of the method (distal axis built from the carpal
//      surface). The results of dog A are not in the repository: without them, this part is skipped. The test deformities
//      (2, 3 and torsion) assume a healthy bone: they do not apply to these radii already bowed by 30° (a straight axis
//      leaves the bone there, the CORA would fall outside the section).
//
// Usage: node tests/test_reel.mjs [folder]   (default: ../../exemples; resultats/ for your own series)
// =============================================================================
import fs from 'fs';
import zlib from 'zlib';
import path from 'path';
import { fileURLToPath } from 'url';
import * as C from '../app/cora_simple.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const RES = path.resolve(process.argv[2] || path.join(ROOT, '..', '..', 'exemples'));
let echecs = 0;
const V3n = (a) => { const l = Math.hypot(...a); return a.map((x) => x / l); };
const angDeg = (a, b) => Math.acos(Math.min(1, Math.max(-1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2]))) * 180 / Math.PI;
const ok = (cond, txt) => { console.log(`${cond ? '  ok    ' : '  FAIL   '}${txt}`); if (!cond) echecs++; };

function lireBin(f) {
  const b = fs.readFileSync(f);
  const ab = b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
  const [nv, nf] = new Uint32Array(ab, 0, 2);
  return { pos: new Float32Array(ab, 8, nv * 3).slice(), idx: new Uint32Array(ab, 8 + nv * 12, nf * 3).slice() };
}
// template of the femur: healthy bone of the synthetic model
function modeleFictif() {
  const meta = JSON.parse(fs.readFileSync(path.join(ROOT, 'build/bones_pack.json'), 'utf8'));
  const raw = zlib.gunzipSync(fs.readFileSync(path.join(ROOT, 'build/bones_pack.bin.gz')));
  const buf = raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength);
  const bones = {};
  for (const name of ['femur', 'tibia', 'fibula']) {
    const info = meta.bones[name];
    const q = new Uint16Array(buf, info.pos[0], info.pos[1] / 2);
    const pos = new Float32Array(q.length);
    for (let i = 0; i < q.length; i++) pos[i] = info.lo[i % 3] + q[i] * info.scale[i % 3];
    const idx = info.index32 ? Uint32Array.from(new Uint32Array(buf, info.idx[0], info.idx[1] / 4)) : Uint32Array.from(new Uint16Array(buf, info.idx[0], info.idx[1] / 2));
    bones[name] = { pos, idx };
  }
  return { meta, bones };
}
const GABARIT = C.gabaritFemur(modeleFictif());
console.log(`Template of the femur (healthy model): the anatomical axis crosses the distal JOL at ${(GABARIT.fF * 100).toFixed(1)} % (front), ${(GABARIT.fS * 100).toFixed(1)} % (side)`);

const series = fs.existsSync(RES) ? fs.readdirSync(RES).filter((d) => fs.statSync(path.join(RES, d)).isDirectory()) : [];
let nbOs = 0;
for (const serie of series) {
  const fichiers = ['cora_femur.json', 'cora_tibia.json', ...fs.readdirSync(path.join(RES, serie)).filter((f) => /^cora_radius(_gauche|_droit)?\.json$/.test(f)).sort()];
  for (const nomFichier of fichiers) {
    const fj = path.join(RES, serie, nomFichier);
    if (!fs.existsSync(fj)) continue;
    const json = JSON.parse(fs.readFileSync(fj, 'utf8'));
    const bone = json.os;
    if (!json.complet) { console.log(`\n${serie} / ${bone}: not analysed (${json.raison})`); continue; }
    nbOs++;
    const meshes = {};
    for (const [n, f] of Object.entries(json.maillages)) meshes[n] = lireBin(path.join(RES, serie, f));
    let model;
    try { model = C.modeleReel(json, meshes); } catch (e) { console.log(`\n${serie} / ${nomFichier.slice(5, -5)}: ignored (${e.message})`); continue; }
    const normales = { type: 'normales', valeurs: Object.fromEntries(Object.entries(json.normales).map(([k, x]) => [k, x.valeur])),
      sd: Object.fromEntries(Object.entries(json.normales).map(([k, x]) => [k, x.sd])), gabarit: GABARIT };
    console.log(`\n${serie} / ${nomFichier.slice(5, -5)} (${json.cote === 'gauche' ? 'left' : 'right'} limb${json.miroir ? ', mirrored' : ''}, ${json.longueur_mm} mm, mesh ${meshes[bone].idx.length / 3} triangles)`);

    // 1. bone as is
    const t0 = Date.now();
    const P0 = C.planifier(model, C.casDe(`${bone}-varus-none`), { sansDeformite: true, reference: normales });
    const cles = [...C.CLES[bone].F, ...C.CLES[bone].S];
    console.log(`   as is (${Date.now() - t0} ms): ` + cles.map((k) => `${k} ${P0.mesures.pre[k].toFixed(1)}° (normal ${P0.mesures.normal[k].toFixed(1)})`).join(', '));
    ok(cles.every((k) => Number.isFinite(P0.mesures.pre[k])), 'measured angles finite');
    if (bone !== 'radius') ok(P0.anomalies.length === 0, `angles within the norms (± 2 standard deviations)${P0.anomalies.length ? ', outside the norms: ' + P0.anomalies.join(', ') : ''}`);
    else {
      // 5. deformed radius (dog A): the planned correction brings the bone back within the norms
      const O = P0.osteo.fermeture;
      ok(P0.osteoPossible && O && O.faisable && O.placementBroches.ok, `radius: closing wedge possible (${O?.abord} approach), valid pins; outside the norms before: ${P0.anomalies.join(', ') || 'none'}`);
      if (O) {
        const N = P0.mesures.normal, sd = P0.sdRef;
        const dans = ['LDRA', 'CdDRA', 'procurvatum'].map((k) => [k, O.post[k], Math.abs(O.post[k] - N[k]) <= 2 * sd[k]]);
        ok(dans.every((x) => x[2]), `radius: after correction ${dans.map(([k, x]) => `${k} ${x.toFixed(1)}°`).join(', ')} within the norms`);
        ok(Math.abs(O.torsionApres - P0.torsion.normale.m) < 0.1 && O.residuel < 0.01,
          `radius: torsion ${P0.torsion.avant.toFixed(1)}° → ${O.torsionApres.toFixed(2)}° (derotation ${O.derotation.toFixed(1)}°), residual ${O.residuel.toFixed(4)}°`);
        // realigned fragments: the derotation turns around the real centre line of the bone at the cut (the distal axis
        // built does not pass through the bone): after the correction, the middle of the distal face faces the middle of
        // the proximal face (rule 1, without translation at the osteotomy); the axis built shifts a little (reported, < 1/3
        // of the width of the bone)
        const mesh = meshes[bone], pl1 = O.plans[0], pl2 = O.plans[O.plans.length - 1], lg = O.sectionCoupe.largeur;
        const m1 = C.milieuSection(mesh.pos, mesh.idx, pl1.p, pl1.n, P0.bis.c, 2 * lg);
        const m2 = C.RT.apply(O.T, C.milieuSection(mesh.pos, mesh.idx, pl2.p, pl2.n, P0.bis.c, 2 * lg));
        const dm = C.V.sub(m2, m1), n1 = C.V.norm(pl1.n), ecart = C.V.len(C.V.perp(dm, n1));
        ok(O.regle !== 1 || (ecart < 1.0 && O.decalage < lg / 3),
          `radius: fragments facing each other after correction (centres of the faces ${ecart.toFixed(2)} mm apart, rule ${O.regle}); translation between the axes ${O.decalage.toFixed(2)} mm (width ${lg.toFixed(1)} mm)`);
        const dirs = O.brochesApres.map((bb) => V3n(bb.dir));
        ok(Math.max(...dirs.map((d) => angDeg(d, dirs[0]))) < 1e-4, 'radius: the 4 pins parallel after correction');   // (10⁻⁴ °: rounding noise of acos close to 1)
        // 2nd bone: the ulna, cut at its own level (automatic), its distal end follows the radius
        if (meshes.ulna) {
          let U = null, err = null;
          try { U = C.planifierUlna(model, P0, 'fermeture', { niveau: null }); } catch (e) { err = e.message; }
          const pr = U ? C.prescriptionUlna(P0, 'fermeture', U) : null;
          ok(!!U && U.ok && pr.plans_coupe.length === 1 && pr.broches.length === 4 && pr.guide_reduction === false && pr.premier_os?.os === 'radius',
            U ? `ulna (2nd bone): cut ${U.niveau} mm from the level of the radius (${(100 * U.fraction).toFixed(0)} % of the ulna), pins placed (β ${U.beta}°), ends ${U.ecartApres.toFixed(1)} mm apart after correction` : `ulna (2nd bone): ${err}`);
        }
      }
    }
    console.log(`   θ between the axes ${P0.theta.toFixed(2)}° (F ${P0.Fm.toFixed(2)}°, S ${P0.Sm.toFixed(2)}°), CORA ${P0.coraDansOs ? 'inside the bone' : 'outside the bone'}, osteotomy ${P0.osteoPossible ? 'computable' : 'not computed'}`);
    ok(Number.isFinite(P0.theta) && Number.isFinite(P0.coraC[0]) && Number.isFinite(P0.section.largeur), 'planning without undefined value');

    // 4. matrix bone -> scanner
    if (P0.osteoPossible) {
      const pr = C.prescription(P0, 'fermeture');
      const M = pr.os_segmente.repere_scanner.os_vers_scanner;
      let e = 0;
      for (const [k, p] of Object.entries(json.reperes)) {
        const q = [0, 1, 2].map((i) => M[i][0] * p[0] + M[i][1] * p[1] + M[i][2] * p[2] + M[i][3]);
        e = Math.max(e, Math.hypot(...q.map((x, i) => x - json.reperes_scanner[k][i])));
      }
      ok(e < 0.01, `bone → scanner matrix of the prescription (max difference ${e.toFixed(4)} mm, determinant ${pr.os_segmente.repere_scanner.determinant})`);
    }

    if (bone === 'radius') continue;      // radius of dog A: already deformed, no test deformity (see header)

    // 2. and 3. test deformities
    let pireTheta = 0, pirePost = 0, pireRes = 0, pireTrans = 0, pireBroches = 0, pireNorm = 0, pireNiveau = 0;
    for (const frontal of C.FRONTAL) for (const sagittal of C.SAGITTAL) {
      const cas = C.casDe(`${bone}-${frontal}-${sagittal}`);
      const P = C.planifier(model, cas, { reference: 'sain' });
      const v = P.validation;
      pireTheta = Math.max(pireTheta, Math.abs(v.ecartTheta));
      ok(P.osteoPossible && P.typeF === frontal && P.typeS === sagittal && Math.abs(P.Fm) > 0 && Math.abs(v.ecartTheta) < 0.05,
        `${cas.titre} (ref. bone before deformity): θ ${P.theta.toFixed(2)}° for ${v.thetaVrai.toFixed(2)}°, F ${Math.abs(P.Fm).toFixed(2)}° (true ${Math.abs(v.FProjVrai).toFixed(2)}), S ${Math.abs(P.Sm).toFixed(2)}° (true ${Math.abs(v.SProjVrai).toFixed(2)})`);
      for (const kind of ['fermeture', 'ouverture']) {
        const O = P.osteo[kind];
        if (!O) { ok(false, `${cas.titre}: no ${kind} computed`); continue; }
        pirePost = Math.max(pirePost, ...cles.map((k) => Math.abs(O.post[k] - P.mesures.normal[k])));
        pireRes = Math.max(pireRes, O.residuel); pireTrans = Math.max(pireTrans, O.decalage);
        const dirsApres = O.brochesApres.map((bb) => V3n(bb.dir));
        pireBroches = Math.max(pireBroches, ...dirsApres.map((dd) => angDeg(dd, dirsApres[0])));
        const pr = C.prescription(P, kind);
        if (!(pr.plans_coupe.length === (kind === 'fermeture' ? 2 : 1) && pr.broches.length === 2 && pr.os_segmente && pr.verite_terrain)) ok(false, `incomplete ${kind} prescription`);
      }
      const Pn = C.planifier(model, cas, { reference: normales });
      pireNorm = Math.max(pireNorm, Math.abs(Pn.validation.ecartTheta));
      if (bone === 'femur' && Pn.coraDansOs) pireNiveau = Math.max(pireNiveau, Math.abs(Pn.validation.niveauCORA - Pn.validation.niveauApex));
    }
    ok(pireTheta < 0.05, `θ recovered (ref. bone before deformity): max difference ${pireTheta.toFixed(4)}°`);
    ok(pirePost < 0.1, `angles after correction = angles before deformity: max difference ${pirePost.toFixed(4)}°`);
    ok(pireRes < 0.01 && pireTrans < 0.5, `max residual angle ${pireRes.toFixed(4)}°, max residual translation ${pireTrans.toFixed(3)} mm`);
    ok(pireBroches < 0.01, `pins: the 4 parallel after correction (max difference ${pireBroches.toFixed(4)}°)`);
    console.log(`   ref. normal values: max difference with true θ ${pireNorm.toFixed(2)}° (natural difference of this bone with the norms)` +
      (bone === 'femur' ? `; level of the CORA − level of the apex: max ${pireNiveau.toFixed(1)} mm` : ''));
    ok(pireNorm < 10, `ref. normal values: θ recovered within 10°`);

    // 5. test torsion (15° external) + varus + procurvatum: the derotation restores the torsion of the healthy bone,
    //    without residual angle or translation; the 4 reduction pins are parallel after the correction (and not before)
    for (const kind of ['fermeture', 'ouverture']) {
      const Pt = C.planifier(model, C.casDe(`${bone}-varus-procurvatum`), { reference: 'sain', torsion: 15 });
      const O = Pt.osteo[kind];
      const dirs = O.brochesApres.map((bb) => V3n(bb.dir));
      const parall = Math.max(...dirs.map((d) => angDeg(d, dirs[0])));
      const avant = O.brochesReduction.map((bb) => V3n(bb.dir));
      ok(Math.abs(O.torsionApres - Pt.torsion.sain) < 0.1 && O.residuel < 0.01 && O.decalage < 0.5 && parall < 1e-6 && angDeg(avant[0], avant[2]) > 5,
        `${kind}, test torsion 15°: torsion ${Pt.torsion.avant.toFixed(1)}° → ${O.torsionApres.toFixed(2)}° (healthy bone ${Pt.torsion.sain.toFixed(2)}°), derotation ${O.derotation.toFixed(2)}°, residual ${O.residuel.toFixed(4)}°, pins parallel within ${parall.toExponential(1)}°`);
      const pr = C.prescription(Pt, kind);
      if (!(pr.broches_reduction.length === 4 && pr.guide_reduction.broches_apres_correction.length === 4 && Math.abs(pr.correction.derotation_deg - O.derotation) < 0.01)) ok(false, 'prescription: incomplete reduction system');
    }
  }
}
if (!nbOs) console.log(`No complete bone analysed in ${RES}: run etape6_reperes.py first`);
console.log(`\n${echecs ? `${echecs} FAILURE(S)` : 'All the checks passed.'}`);
process.exit(echecs ? 1 : 0);
