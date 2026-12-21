// =============================================================================
// campagne_strategie.mjs: simulation campaign of the STRATEGY (planning, synthetic bone)
// -----------------------------------------------------------------------------
// Many deformities (the clinical presets with all their variants, then deformities drawn at
// random), as opening AND closing wedges, and check of precise rules for EACH wedge computed:
//   R1  the guide is never on the hinge side (angle bearing face / hinge ≥ 90°);
//   R2  hinge kept => guide on the wedge face, rule 1, no derotation, bridge ≤ 3 mm;
//   R3  wedge possible => bearing face within 60° of the wedge face; otherwise unusual approach, guide on the wedge face;
//   R4  the recommended wedge is possible as soon as one of the two is;
//   R5  pins: two proximal and two distal;
//   R6  pins parallel after the correction; R7 zero residual angle and translation;
//   R8  requested cutting level and hinge depth respected; R9 angles after correction = healthy bone.
// Writes <output>/strategie.jsonl and <output>/rapport_strategie.md; with --exporter, also prepares a subset of
// cases in <output>/guides/<id>/ for the construction and check of the guides (tests/campagne_guides.py).
// Usage (from code_source/): node tests/campagne_strategie.mjs <output> [random number] [seed] [--exporter]
// =============================================================================
import fs from 'fs';
import zlib from 'zlib';
import path from 'path';
import { fileURLToPath } from 'url';
import * as C from '../cora/app/cora_simple.js';

const ICI = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const EXPORTER = process.argv.includes('--exporter');
const [OUT, NB = '300', GRAINE = '2026'] = args;
if (!OUT) { console.error('usage: node tests/campagne_strategie.mjs <output> [random number] [seed] [--exporter]'); process.exit(1); }
fs.mkdirSync(OUT, { recursive: true });

// --- synthetic model (bones, cartilage, neighbours)
const meta = JSON.parse(fs.readFileSync(path.join(ICI, '../cora/build/bones_pack.json'), 'utf8'));
const raw = zlib.gunzipSync(fs.readFileSync(path.join(ICI, '../cora/build/bones_pack.bin.gz')));
const buf = raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength);
const bones = {};
for (const [name, info] of Object.entries(meta.bones)) {
  const q = new Uint16Array(buf, info.pos[0], info.pos[1] / 2);
  const pos = new Float32Array(q.length);
  for (let i = 0; i < q.length; i++) pos[i] = info.lo[i % 3] + q[i] * info.scale[i % 3];
  const idx = info.index32 ? Uint32Array.from(new Uint32Array(buf, info.idx[0], info.idx[1] / 4)) : Uint32Array.from(new Uint16Array(buf, info.idx[0], info.idx[1] / 2));
  bones[name] = { pos, idx, cart: new Uint8Array(buf.slice(info.cart[0], info.cart[0] + info.cart[1])) };
}
const MODELE = { meta, bones: Object.fromEntries(['femur', 'tibia', 'fibula', 'patella', 'fabellae', 'humerus', 'radius', 'ulna'].map((n) => [n, bones[n]])) };

// --- the cases
let s_ = +GRAINE >>> 0;
const rng = () => { s_ = (s_ * 1664525 + 1013904223) >>> 0; return s_ / 4294967296; };
const tire = (a, b) => a + rng() * (b - a);
const choisis = (l) => l[Math.floor(rng() * l.length)];
const cas = [];
const VARIANTES = [
  { nom: 'default' }, { nom: 'hinge 0.5 mm', charniere: 0.5 }, { nom: 'hinge 6 mm', charniere: 6 },
  { nom: 'cut −15 mm', decalageCoupe: -15 }, { nom: 'cut +15 mm', decalageCoupe: 15 }, { nom: 'growing dog', croissance: true },
];
for (const p of C.PRESETS_DEFORMITE) {
  for (const v of VARIANTES) {
    cas.push({ serie: 'presets', preset: p.id, bone: p.os, frontal: p.frontal, sagittal: p.sagittal, thetaF: p.thetaF, thetaS: p.thetaS,
      niveau: p.niveau, torsion: p.torsion || 0, variante: v.nom,
      opts: { charniere: v.charniere, decalageCoupe: v.decalageCoupe, croissance: v.croissance } });
  }
}
for (let i = 0; i < +NB; i++) {
  const bone = choisis(C.OS), R = C.REGLAGES[bone];
  const sagittal = choisis(C.SAGITTAL);
  let F = Math.round(tire(0, 30)), S = sagittal === 'none' ? 0 : Math.round(tire(3, 25));
  if (F < 5 && S < 5) F = 5 + Math.round(tire(0, 20));
  const c = { serie: 'random', bone, frontal: choisis(C.FRONTAL), sagittal, thetaF: F, thetaS: S || 10,
    torsion: Math.round(tire(-30, 30)), variante: 'random', opts: {} };
  c.niveau = +tire(R.niveaux[0], R.niveaux[1]).toFixed(3);
  c.opts = { charniere: rng() < 0.3 ? +tire(0.5, 8).toFixed(1) : undefined, decalageCoupe: rng() < 0.25 ? Math.round(tire(-20, 20)) : undefined, croissance: rng() < 0.15 };
  cas.push(c);
}

// --- checks
const r6 = (x) => (Number.isFinite(x) ? +x.toFixed(6) : x);
function verifierCoin(P, O, kind, c, E) {
  const tag = `${kind}`;
  if (O.angleFaceCharniere < 90 - 1e-6) E.push(`R1 ${tag}: guide on the hinge side (${O.angleFaceCharniere.toFixed(1)}°)`);
  if (O.charniereConservee && (O.ecartFace > 1e-6 || O.regle !== 1 || Math.abs(O.derotation) >= C.DEROTATION_MIN || O.h > C.PONT_MAX + 1e-9)) E.push(`R2 ${tag}: hinge kept inconsistently`);
  if (O.faisable && O.ecartFace > C.ANGLE_ENTREE_COIN_MAX + 1e-6) E.push(`R3 ${tag}: bearing face at ${O.ecartFace.toFixed(0)}° from the wedge face`);
  if (!O.faisable && (!O.abordNonUsuel || C.V.angle(O.face, O.faceCoin) > 1e-3)) E.push(`R3 ${tag}: wedge not possible but guide outside the wedge face`);
  const nP = O.brochesReduction.filter((b) => b.fragment === 'proximal').length, nD = O.brochesReduction.filter((b) => b.fragment === 'distal').length;
  if (nP !== 2 || nD !== 2) E.push(`R5 ${tag}: ${nP}+${nD} pins instead of 2+2`);
  const dirs = O.brochesApres.map((b) => C.V.norm(b.dir));
  const par = Math.max(...dirs.map((x) => C.V.angle(x, dirs[0])));
  if (par > 0.01) E.push(`R6 ${tag}: pins not parallel after correction (${par.toFixed(4)}°)`);
  if (O.residuel > 0.01) E.push(`R7 ${tag}: residual angle ${O.residuel.toFixed(4)}°`);
  if (O.decalage > 0.5) E.push(`R7 ${tag}: residual translation ${O.decalage.toFixed(3)} mm`);
  if (Number.isFinite(c.opts.decalageCoupe) && Math.abs(O.z - c.opts.decalageCoupe) > 1e-6) E.push(`R8 ${tag}: cut at ${O.z} mm instead of ${c.opts.decalageCoupe}`);
  if (O.z !== 0 && O.regle !== 2) E.push(`R8 ${tag}: cut away from the CORA without rule 2`);
  if (Number.isFinite(c.opts.charniere)) {
    const attendu = Math.min(Math.max(c.opts.charniere, 0.3), O.hMax);
    if (Math.abs(O.h - attendu) > 1e-6) E.push(`R8 ${tag}: hinge at ${O.h.toFixed(2)} mm instead of ${attendu.toFixed(2)}`);
  }
  const cles = [...C.CLES[P.bone].F, ...C.CLES[P.bone].S];
  const post = Math.max(...cles.map((k) => Math.abs(O.post[k] - P.mesures.normal[k])));
  // radius: anatomical axes measured again on the corrected bone (midpoints of the shaft), tolerance 1° like test_cas.mjs
  if (post > (P.bone === 'radius' ? 1.0 : 0.1)) E.push(`R9 ${tag}: angles after correction ${post.toFixed(3)}° from the healthy bone`);
  return { post, par };
}
const lignes = [];
const t0 = Date.now();
const exportes = [];
cas.forEach((c, i) => {
  const id = `${String(i + 1).padStart(4, '0')}_${c.bone}_${c.preset || c.serie.replace(/[ ,]+/g, '-')}_${c.variante.replace(/[ ,]+/g, '-')}`;
  const E = [], A = [], M = {};
  let P;
  try {
    P = C.planifier(MODELE, C.casDe(`${c.bone}-${c.frontal}-${c.sagittal}`), { thetaF: c.thetaF, thetaS: c.thetaS, niveau: c.niveau, torsion: c.torsion,
      reference: 'sain', ...Object.fromEntries(Object.entries(c.opts).filter(([, x]) => x !== undefined)) });
  } catch (e) {
    lignes.push({ id, cas: c, erreurs: [`exception: ${e.message}`], avertissements: [], mesures: {} });
    return;
  }
  if (!P.osteoPossible) E.push('planning: no osteotomy at the CORA');
  const kinds = ['fermeture', 'ouverture'].filter((k) => P.osteo[k]);
  for (const k of kinds) {
    const r = verifierCoin(P, P.osteo[k], k, c, E);
    M[`post_${k}`] = r6(r.post);
    M[`face_${k}`] = C.nomDirection(P.osteo[k].face);
    M[`faisable_${k}`] = P.osteo[k].faisable;
    M[`charniere_${k}`] = P.osteo[k].charniereConservee;
    if (!P.osteo[k].placementBroches.ok) A.push(`pins ${k}: incomplete placement`);
  }
  const R = P.recommandation;
  if (R) {
    M.recommande = R.kind; M.decisif = R.decisif;
    const fais = kinds.filter((k) => P.osteo[k].faisable);
    if (fais.length && !P.osteo[R.kind].faisable) E.push(`R4: recommended wedge (${R.kind}) not possible although ${fais.join(', ')} is`);
    if (fais.length === 1 && R.kind !== fais[0]) E.push(`R4: only ${fais[0]} is possible but ${R.kind} is recommended`);
  }
  for (const k of kinds) for (const x of P.osteo[k].contraintes || []) if (x.niveau === 'bloquant') A.push(`constraint ${k}: ${x.id}`);
  lignes.push({ id, cas: c, erreurs: E, avertissements: A, mesures: M });
  // subset for the construction of the guides
  if (EXPORTER && (c.serie === 'presets' && (c.variante === 'default' || ['hinge 6 mm', 'cut −15 mm'].includes(c.variante)))) {
    const kinds = [P.recommandation.kind, ...(c.variante === 'default' ? [P.recommandation.kind === 'fermeture' ? 'ouverture' : 'fermeture'] : [])];
    for (const kind of kinds) {
      if (!P.osteo[kind]) continue;
      const d = path.join(OUT, 'guides', `${id}_${kind}`);
      fs.mkdirSync(d, { recursive: true });
      const ecrireBin = (f, pos, idx) => fs.writeFileSync(f, Buffer.concat([Buffer.from(new Uint32Array([pos.length / 3, idx.length / 3]).buffer), Buffer.from(Float32Array.from(pos).buffer), Buffer.from(Uint32Array.from(idx).buffer)]));
      const pr = C.prescription(P, kind);
      fs.writeFileSync(path.join(d, 'prescription.json'), JSON.stringify(pr));
      ecrireBin(path.join(d, 'os.bin'), P.pos[c.bone], bones[c.bone].idx);
      fs.writeFileSync(path.join(d, `cartilage_${c.bone}.u8`), bones[c.bone].cart);
      const voisins = { ...Object.fromEntries(P.meshes.filter((n) => n !== c.bone).map((n) => [n, P.pos[n]])), ...P.voisins };
      for (const [nom, pos] of Object.entries(voisins)) { ecrireBin(path.join(d, `voisin_${nom}.bin`), pos, bones[nom].idx); fs.writeFileSync(path.join(d, `cartilage_${nom}.u8`), bones[nom].cart); }
      const O = P.osteo[kind], v = P.validation;
      const plan = { id: `${id}_${kind}`, bone: c.bone, frontal: c.frontal, sagittal: c.sagittal, F: c.thetaF, S: c.sagittal === 'none' ? 0 : c.thetaS, niveau: c.niveau,
        torsion: c.torsion, kind, serie: c.serie, preset: c.preset, variante: c.variante, recommande: P.recommandation.kind,
        osteoPossible: true, theta: r6(P.theta), thetaVrai: r6(v.thetaVrai), ecartTheta: r6(v.ecartTheta),
        section: { largeur: r6(P.section.largeur), cvx: r6(P.section.cvx), ccv: r6(P.section.ccv), profondeur: r6(P.section.profondeur) } };
      if (O) {
        const cles = [...C.CLES[c.bone].F, ...C.CLES[c.bone].S], dirs = O.brochesApres.map((b) => C.V.norm(b.dir));
        plan.osteo = { residuel: r6(O.residuel), decalage: r6(O.decalage), dLongueur: r6(O.dLongueur), base: r6(O.base), D: r6(O.D),
          postMax: r6(Math.max(...cles.map((k) => Math.abs(O.post[k] - P.mesures.normal[k])))), derotation: r6(O.derotation), torsionApres: r6(O.torsionApres),
          torsionCible: r6(O.torsionCible), brochesParalleles: r6(Math.max(...dirs.map((x) => C.V.angle(x, dirs[0])))), angleBroches: r6(O.angleBroches),
          regle: O.regle, decalageCoupe: O.decalageCoupe, translationOsteo: r6(O.translationOsteo), placementBroches: O.placementBroches, alertes: O.alertes,
          largeurCoupe: r6(O.sectionCoupe.largeur), faisable: O.faisable, abordNonUsuel: O.abordNonUsuel };
      }
      fs.writeFileSync(path.join(d, 'planification.json'), JSON.stringify(plan));
      exportes.push(plan.id);
    }
  }
});
const duree = (Date.now() - t0) / 1000;
fs.writeFileSync(path.join(OUT, 'strategie.jsonl'), lignes.map((l) => JSON.stringify(l)).join('\n') + '\n');

// --- report
const n = lignes.length, ok = lignes.filter((l) => !l.erreurs.length).length;
const compte = (f) => { const m = new Map(); for (const l of lignes) for (const x of f(l)) m.set(x, (m.get(x) || 0) + 1); return [...m.entries()].sort((a, b) => b[1] - a[1]); };
const regle = (e) => e.split(' : ')[0].split(' ')[0];
const par = (k) => { const m = new Map(); for (const l of lignes) { const v_ = l.mesures[k]; if (v_ !== undefined) m.set(String(v_), (m.get(String(v_)) || 0) + 1); } return [...m.entries()].sort((a, b) => b[1] - a[1]); };
const series = compte((l) => [l.cas.serie]);
const R = [];
R.push(`# Simulation campaign of the strategy (planning), ${new Date().toLocaleString('en-GB')}`, '');
R.push(`${n} cases (${series.map(([k, v]) => `${v} ${k}`).join(', ')}), in ${duree.toFixed(0)} s: **${ok} without error** (${(100 * ok / n).toFixed(1)} %).`, '');
R.push('For each case, both wedges (closing and opening) are planned and checked.', '');
R.push('| Rule | Check | Errors |', '|---|---|---|');
const TXT = { R1: 'guide never on the hinge side', R2: 'hinge kept consistently', R3: 'bearing face within 60° of the wedge face, otherwise unusual approach reported',
  R4: 'recommended wedge possible', R5: 'two proximal and two distal pins', R6: 'pins parallel after correction',
  R7: 'zero residual angle and translation', R8: 'level of the cut and depth of the hinge respected', R9: 'angles after correction = healthy bone' };
const errs = compte((l) => l.erreurs.map(regle));
for (const r of Object.keys(TXT)) R.push(`| ${r} | ${TXT[r]} | ${errs.find(([k]) => k === r)?.[1] || 0} |`);
const autres = errs.filter(([k]) => !TXT[k]);
for (const [k, v] of autres) R.push(`| — | ${k} | ${v} |`);
R.push('', '## The recommended wedge', '');
const reco = compte((l) => (l.mesures.recommande ? [`${l.cas.bone} ${l.cas.frontal}${l.cas.sagittal === 'none' ? '' : ' + ' + l.cas.sagittal} → ${l.mesures.recommande} (${l.mesures.decisif})`] : []));
R.push('| Deformity → recommended wedge (decisive criterion) | Cases |', '|---|---|', ...reco.map(([k, v]) => `| ${k} | ${v} |`));
R.push('', '## Bearing faces of the guide', '');
R.push('| Wedge | Bearing face | Cases |', '|---|---|---|');
for (const k of ['fermeture', 'ouverture']) for (const [f, v] of par(`face_${k}`)) R.push(`| ${k} | ${f} | ${v} |`);
R.push('', `Wedge possible through a usual approach: closing ${par('faisable_fermeture').map(([a, b]) => `${a === 'true' ? 'yes' : 'no'} ${b}`).join(', ')}; opening ${par('faisable_ouverture').map(([a, b]) => `${a === 'true' ? 'yes' : 'no'} ${b}`).join(', ')}.`);
R.push(`Hinge kept: closing ${par('charniere_fermeture').map(([a, b]) => `${a === 'true' ? 'yes' : 'no'} ${b}`).join(', ')}; opening ${par('charniere_ouverture').map(([a, b]) => `${a === 'true' ? 'yes' : 'no'} ${b}`).join(', ')}.`);
R.push('', '## Warnings (not blocking)', '', '| Warning | Cases |', '|---|---|');
for (const [k, v] of compte((l) => l.avertissements.map((a) => a.split(' (')[0]))) R.push(`| ${k} | ${v} |`);
R.push('', '## Cases with errors', '');
for (const l of lignes.filter((x) => x.erreurs.length).slice(0, 60)) R.push(`* \`${l.id}\`: ${l.erreurs.slice(0, 4).join('; ')}`);
if (!lignes.some((x) => x.erreurs.length)) R.push('none');
if (EXPORTER) R.push('', `${exportes.length} cases exported to build the guides: ${path.join(OUT, 'guides')}.`);
fs.writeFileSync(path.join(OUT, 'rapport_strategie.md'), R.join('\n') + '\n');
console.log(`${ok}/${n} cases without error in ${duree.toFixed(0)} s; report: ${path.join(OUT, 'rapport_strategie.md')}${EXPORTER ? `; ${exportes.length} cases exported` : ''}`);
for (const [k, v] of errs) console.log(`  ${String(v).padStart(4)}  ${k}`);
