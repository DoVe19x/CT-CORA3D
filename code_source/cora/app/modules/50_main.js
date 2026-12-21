// =============================================================================
// 50: main program, state, interface, camera, animation, events
//     Two sources: the bone segmented on the CT (tab 1 of CT-CORA3D) or the synthetic bone of the model.
// =============================================================================
const S = {
  source: 'fictif',           // 'reel' (segmented bone, served by the local server) | 'fictif' (synthetic model)
  cas: 'tibia-varus-procurvatum',
  reglages: Object.fromEntries(OS.map((b) => [b, { thetaF: REGLAGES[b].thetaF, thetaS: REGLAGES[b].thetaS, niveau: REGLAGES[b].niveau, torsion: 0 }])),
  step: 0,
  kind: 'fermeture',          // wedge type: fermeture (closing) | ouverture (opening)
  progress: 0,                // progress of the correction (“Simulation of the correction” step)
  playing: false,
  ghost: true,
  tor: { tau: 20, rho: 0 },   // “torsion” step: anatomical torsion and rotation on the table (°)
  reel: {
    serveur: false,           // local server reachable (otherwise: synthetic bone only)
    cas: null,                // bone detected in the current series (tab 1): /api/cora/cas (cora_cas.json)
    choix: null,              // { serie, os } loaded
    json: null,               // cora_<bone>.json of the loaded bone
    chargement: false, erreur: null,
    test: { on: false, frontal: 'varus', sagittal: 'none', thetaF: 15, thetaS: 10, niveau: null, torsion: 0 },
    reference: 'normales',    // 'normales' (converted reference values) | 'sain' (bone before the test deformity)
    preset: 'vezzoni',        // reference of normality (publications only): vezzoni | litterature | race
    race: 'levrier',          // breed if preset = race (Tomlinson 2007 for the femur, Wilke 2002 for the tibial slope)
    raceRadius: null,         // radius: breed of Kwon 2022 chosen here (null = breed of step 6, cora_<radius>.json)
    normales: {},             // normal values used (definition of the automatic landmarks)
    sd: {},                   // standard deviations used for the screening (± 2 standard deviations)
    sources: {},              // publication each value comes from
    normOuvert: false,
  },
  // printable guides (step 7, built by the server)
  guide: { etat: 'none', cle: null, dossier: null, info: null, vue: 'coupe', journal: [], erreur: null },
  // neighbouring bones (ulna, fibula, patella, fabellae) shown? The CORA planning only shows the planned bone by default
  voisins: false,
  // 2nd bone (radius): cut of the ulna at its own level (null = automatic), its cutting guide (step 7)
  ulna: { actif: false, niveau: null, plan: null, erreurPlan: null, clePlan: null,
    etat: 'none', cle: null, dossier: null, info: null, journal: [], erreur: null },
  // surgical strategy (panel “2 · Strategy and guide”): wedge type (auto = recommendation), level of the cut
  // (z, mm from the CORA along the bone, + towards distal; null = rule 1, or automatic rule 2 if the CORA touches the
  // cartilage), depth of the hinge (y, mm from the cortex of the hinge, per wedge type)
  strat: { auto: true, decalage: null, charniere: { fermeture: CHARNIERE_RETRAIT, ouverture: CHARNIERE_RETRAIT }, tMax: 0 },
  guideParams: {},            // dimensions of the generic guide changed for this case (key -> value); empty = default values
  preset: '',                 // clinical preset chosen
};
let PLAN = null, TORS = null;
let DATA_F = null, MODEL_F = {}, GABARIT = null;          // synthetic bone (always loaded) and template of the femur
let DATA_R = null, MODEL_R = null;                        // segmented bone loaded
const casCourant = () => casDe(S.cas);
const ctx = {
  get kind() { return S.kind; },
  // manual choice of the wedge type (the automatic recommendation is suspended); setKindAuto: back to the recommendation
  setKind(k) { S.kind = k; S.strat.auto = false; S.progress = 0; refresh(); },
  setKindAuto() { S.strat.auto = true; if (PLAN?.recommandation) S.kind = PLAN.recommandation.kind; S.progress = 0; refresh(); },
  get strat() { return S.strat; },
  get guideParams() { return S.guideParams; },
  get torsion() { return TORS; },
  // tau / rho: new values (null = unchanged); complet: rebuild the whole panel (buttons)
  setTorsion(tau, rho, complet = false) {
    if (tau !== null) S.tor.tau = tau;
    if (rho !== null) S.tor.rho = rho;
    majTorsion(complet);
  },
  // printable guides (step 14)
  get guide() { return S.guide; },
  get guidePret() { return guidePret(); },
  get serveur() { return S.reel.serveur; },
  construireGuide() { construireGuide(); },
  vueGuide(v) { S.guide.vue = v; refresh(); },
  // 2nd bone: the ulna (cutting guide at its own level; its distal end follows the radius)
  get ulna() { return S.ulna; },
  get ulnaPret() { return ulnaPret(); },
  // was the reduction guide of the radius built with this cutting level of the ulna?
  get radiusAJourUlna() { return !guidePret() || S.guide.niveauUlna === (S.ulna.plan ? S.ulna.plan.niveau : null); },
  ulnaActiver(b) { S.ulna.actif = b; if (!b && S.guide.vue === 'ulna') S.guide.vue = 'coupe'; refresh(); },
  ulnaNiveau(x) { S.ulna.niveau = x; refresh(); },
  construireGuideUlna() { construireGuideUlna(); },
  get reference() { return { preset: S.reel.preset, race: S.reel.race }; },
};
const INTEGRE = window.parent !== window;

// ------------------------------------------------------------ update --
// planning case and options of the current source
const optsStrategie = () => ({ decalageCoupe: S.strat.decalage, tMaxPct: S.strat.tMax, charniere: { ...S.strat.charniere },
  parametresGuide: { ...S.guideParams } });
function casEtOptions() {
  if (S.source === 'fictif') { const c = casCourant(); return { cas: c, opts: { ...S.reglages[c.bone], ...optsStrategie() } }; }
  const R = S.reel, bone = R.json.os, T = R.test;
  const cas = casDe(`${bone}-${T.frontal}-${T.sagittal}`);
  const refN = { type: 'normales', valeurs: { ...R.normales }, sd: Object.fromEntries(Object.entries(R.json.normales).map(([k, x]) => [k, R.sd[k] ?? x.sd])), gabarit: GABARIT };
  const reference = T.on && R.reference === 'sain' ? 'sain' : refN;
  const opts = T.on ? { thetaF: T.thetaF, thetaS: T.thetaS, niveau: T.niveau ?? REGLAGES[bone].niveau, torsion: T.torsion, reference } : { sansDeformite: true, reference };
  return { cas, opts: { ...opts, ...optsStrategie() } };
}
function replan() {
  PLAN_ID++;
  if (S.guide.etat === 'pret') { S.guide.etat = 'none'; viderGuides(); }
  if (S.source === 'reel' && !MODEL_R) { PLAN = null; TORS = null; clearFragments(); clearGroup(G.bone); clearGroup(G.ghost); return; }
  const { cas, opts } = casEtOptions();
  PLAN = planifier(MODEL, cas, opts);
  if (S.strat.auto && PLAN.recommandation) S.kind = PLAN.recommandation.kind;     // recommended wedge (criteria: step 11)
  if (!PLAN.osteo[S.kind]) { const autre = S.kind === 'fermeture' ? 'ouverture' : 'fermeture'; if (PLAN.osteo[autre]) S.kind = autre; }
  buildBones(PLAN);
  clearFragments();
  const pos = PLAN.pos[PLAN.bone];
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < pos.length; i += 3) for (let c = 0; c < 3; c++) { lo[c] = Math.min(lo[c], pos[i + c]); hi[c] = Math.max(hi[c], pos[i + c]); }
  PLAN.box = { lo, hi };
  TORS = null;
}
function calculTorsion() {
  TORS = { ...planTorsion(MODEL, PLAN.bone, S.tor.tau, S.tor.rho), tau: S.tor.tau, rho: S.tor.rho };
  updateTorsionBone(PLAN.bone, S.tor.tau, S.tor.rho);
}
// the healthy bone (transparent) only makes sense if it differs from the planned bone
const fantomeDispo = () => !!PLAN && !!PLAN.D;

function dessiner(st) {
  OV.base.clear(); OV.dist.clear();
  if (!PLAN) return;
  const plan = st.plan2D === 'S' ? 'S' : 'F';
  OV.base.plane = OV.dist.plane = plan;
  OV.base.z = OV.dist.z = plan === 'S' ? PLAN.coraC[0] : PLAN.coraC[2];
  st.dessin(PLAN, ctx);
}
function refresh() {
  demanderImage();                              // (the image is computed after this refresh)
  const st = ETAPES[S.step];
  $('#vide-reel').hidden = !!PLAN;
  if (!PLAN) {
    for (const k of ['bone', 'ghost', 'prox', 'distFrag', 'wedge', 'gap', 'pins', 'pinsDist', 'torsion', 'guide', 'guideRed']) G[k].visible = false;
    dessiner(st);
    renderSteps(); renderExplain(); renderNav(); renderLegend(); renderContext(); renderTimeline(); renderStrategie();
    return;
  }
  if (st.torsion) calculTorsion();
  majUlna();
  const coupe = !!st.coupe && PLAN.osteoPossible && !!PLAN.osteo[S.kind];
  // intact bone, fragments or twisted bone
  if (coupe) buildFragments(PLAN, S.kind);
  G.torsion.visible = !!st.torsion;
  G.bone.visible = !coupe && !st.torsion;
  G.prox.visible = G.distFrag.visible = coupe;
  G.wedge.visible = coupe && S.kind === 'fermeture';
  G.gap.visible = coupe && S.kind === 'ouverture';
  G.pins.visible = G.pinsDist.visible = coupe && !!st.broches;
  // printable guides (step 14): cutting guide on the intact bone, or reduction guide on the corrected bone
  const gp = st.id === 'guide' && coupe && guidePret();
  const reduction = gp && S.guide.vue === 'reduction';
  // view “guide of the ulna” (2nd bone): bones before the correction, pins of the radius in place, cutting guide of the radius removed
  const vueUlna = st.id === 'guide' && coupe && S.guide.vue === 'ulna' && ulnaPret();
  G.guide.visible = gp && !reduction && !vueUlna;
  G.guideRed.visible = reduction;
  G.guideUlna.visible = vueUlna;
  if (reduction) { G.wedge.visible = false; G.gap.visible = S.kind === 'ouverture'; }
  opaciteOs(gp ? 1 : st.transparence ?? 1);
  if (coupe) applyCorrection(PLAN, S.kind, (st.fin || reduction) && !vueUlna ? 1 : st.anime ? S.progress : 0);
  else setMatrix(G.dist, RT.I());
  G.ghost.visible = S.ghost && fantomeDispo();
  majVoisins(S.voisins || vueUlna);                      // the ulna is shown with its guide
  $('#v-ghost').setAttribute('aria-pressed', String(S.ghost && fantomeDispo()));
  $('#v-ghost').disabled = !fantomeDispo();
  dessiner(st);
  renderSteps(); renderExplain(); renderNav(); renderLegend(); renderContext(); renderTimeline();
  if (st.anime && coupe) majCorrection(true);           // “live” values of the simulation (angle, pins)
  if (!glisseStrat) renderStrategie();
}
// translucent bone in the 3D steps (constructions and pins visible through the bone)
function opaciteOs(o) {
  for (const g of [G.bone, G.prox, G.distFrag]) g.traverse((m) => {
    if (!m.isMesh || m.material === MAT.wedge) return;
    m.material.opacity = o; m.material.depthWrite = o >= 1;
  });
}
// “torsion” step: light update while a slider is being dragged (the panel is not rebuilt)
function majTorsion(complet) {
  if (complet) { refresh(); return; }
  calculTorsion();
  dessiner(ETAPES[S.step]);
  const m = TORS.m;
  const set = (id, txt) => { const el = $('#' + id); if (el) el.textContent = txt; };
  set('tor-3d', deg(m.torsion3D)); set('tor-w', mm(m.radio.epicondyles, 2)); set('tor-c', mm(m.radio.condyles, 2));
  const ch = $('#tor-chart'); if (ch) ch.innerHTML = courbeTorsionSVG(PLAN, TORS);
  renderContext();
}

// ------------------------------------------------------------ source: segmented bone / synthetic bone --
function renderSource() {
  for (const b of $$('#source button')) {
    b.setAttribute('aria-pressed', String(b.dataset.source === S.source));
    if (b.dataset.source === 'reel') b.title = S.reel.serveur ? 'Bone segmented in the “CT segmentation” tab' : 'Unavailable: open CT-CORA3D (local server) for the segmented bones';
  }
  $('#h-cas').textContent = S.source === 'reel' ? '1 · Detected bone (CT)' : '1 · Choose the case';
  $('#adjust-wrap').hidden = S.source === 'reel' && !(MODEL_R && S.reel.test.on);
  $('#adjust-titre').textContent = S.source === 'reel' ? 'Adjust the test deformity' : 'Adjust the amplitudes and the level';
}
async function choisirSource(src, cadrer = true) {
  if (src === S.source && (src === 'fictif' || MODEL_R)) return;
  S.source = src; S.step = Math.min(S.step, ETAPES.length - 1); S.progress = 0; S.playing = false;
  try { localStorage.setItem('ct-cora3d-source', src); } catch (e) { /* storage not available */ }
  if (src === 'fictif') { MODEL = MODEL_F; DATA = DATA_F; MODEL_ID++; }
  else if (MODEL_R) { MODEL = MODEL_R; DATA = DATA_R; MODEL_ID++; actualiserCas(true); }   // follows the series of tab 1
  else await actualiserCas(true);
  replan();
  renderSource(); renderCases(); renderAdjust(); refresh();
  if (cadrer && PLAN) setView(ETAPES[S.step].vue);
}

// Bone detected in the current series of tab 1 (one DICOM folder = one femur OR one tibia): /api/cora/cas.
// auto: load this bone if it is not loaded yet (only when working on the segmented bone).
// serie: the case of a given series (the one of the bone just opened) rather than the one of tab 1.
async function actualiserCas(auto = false, serie = null) {
  const R = S.reel;
  try {
    R.cas = await lireJSON(`/api/cora/cas${serie ? `?serie=${encodeURIComponent(serie)}` : ''}`);
    R.serveur = true;
  } catch (e) {
    R.serveur = false; R.cas = null;
  }
  const c = R.cas;
  const deja = !!(c && MODEL_R && R.choix && R.choix.serie === c.serie && c.candidats.some((x) => x.complet && x.nom === R.choix.os));
  if (auto && c?.cible && !deja && S.source === 'reel') { await ouvrirOs(c.serie, c.cible, true); return; }
  if (S.source === 'reel') renderCases();
  renderSource();
}

async function ouvrirOs(serie, os, cadrer = true) {
  S.source = 'reel';
  S.reel.chargement = true; S.reel.erreur = null; S.reel.choix = { serie, os };
  renderSource(); renderCases();
  try {
    const { json, bones } = await chargerReel(serie, os);
    DATA_R = { meta: null, bones };
    MODEL_R = modeleReel(json, Object.fromEntries(Object.entries(bones).map(([k, b]) => [k, { pos: b.pos, idx: b.idx }])));
    DATA_R.meta = MODEL_R.meta;
    S.reel.json = json;
    S.reel.normales = Object.fromEntries(Object.entries(json.normales).map(([k, x]) => [k, x.valeur]));
    S.reel.sd = Object.fromEntries(Object.entries(json.normales).map(([k, x]) => [k, x.sd]));
    appliquerReference();
    if (!S.reel.test.on) S.reel.reference = 'normales';
    MODEL = MODEL_R; DATA = DATA_R; MODEL_ID++;
  } catch (e) {
    console.error(e);
    S.reel.erreur = `${os} (${serie}): ${e.message}`;
    MODEL_R = DATA_R = null; S.reel.json = null;
  }
  S.reel.chargement = false;
  await actualiserCas(false, serie);
  S.progress = 0; S.playing = false;
  replan();
  renderSource(); renderCases(); renderAdjust(); refresh();
  if (cadrer && PLAN) setView(ETAPES[S.step].vue);
}

// ------------------------------------------------------------ references of normality (segmented bone) --
// Published values only (“radiographic” definition of the articles); the value used adds to them the difference
// of definition of the automatic landmarks (json.normales[k].ecart_definition, measured once on the healthy bone of the model).
// 1. Work of the Vezzoni team (checked on PubMed and in the open access full text):
//    aLDFA 94 ± 3.3°: limit of normality of Vezzoni L et al. 2022 (distal valgus of the femur below it), quoting Tomlinson;
//    mMPTA 93.3 ± 1.78°: Olsen, Vezzoni L, Vezzoni A et al. 2016 (proximal valgus of the tibia above it), quoting Dismukes;
//    tibial slope: controls of Guénégo, Vezzoni and Vezzoni 2021 (40 healthy Labradors over 11 years old), TPA 26.3°
//    (20.4 to 30.8°) → mCaPTA = 90° − TPA = 63.7°, estimated standard deviation = range / 4 = 2.6°.
// For the angles this work does not give: literature (LITTERATURE of the computation core).
const VEZZONI_PUBLIE = {
  femur: { aLDFA: { m: 94, sd: 3.3, src: 'Vezzoni L et al. 2022: normal limit 94 ± 3.3° (= Tomlinson 2007, German Shepherd)' } },
  tibia: {
    mMPTA: { m: 93.3, sd: 1.78, src: 'Olsen, Vezzoni L, Vezzoni A et al. 2016: normal limit 93.3 ± 1.78° (= Dismukes 2007)' },
    mCaPTA: { m: 63.7, sd: 2.6, src: 'Guénégo, Vezzoni and Vezzoni 2021: healthy Labradors, TPA 26.3° (20.4 to 30.8°); mCaPTA = 90° − TPA, standard deviation ≈ range / 4' },
  },
};
// 2. By breed: Tomlinson et al. 2007 (PubMed abstract 17686134: means, without standard deviation) for the femur; Wilke et
//    al. 2002 (PubMed abstract 12458611: mean “traditional” TPA) for the tibial slope (mCaPTA = 90° − TPA). The
//    missing standard deviations are those of the literature (Labrador of Tomlinson; Dismukes 2008 for mCaPTA).
const RACES = {
  levrier: { nom: 'Greyhound', tibia: { mCaPTA: { m: 67.5, src: 'Wilke et al. 2002: healthy Greyhounds, TPA 22.5° (“should be considered normal”)' } } },
  labrador: { nom: 'Labrador', femur: { aLDFA: { m: 97 }, aLPFA: { m: 103 } }, tibia: { mCaPTA: { m: 62.0, src: 'Wilke et al. 2002: healthy Labradors, TPA 28.0°' } } },
  golden: { nom: 'Golden Retriever', femur: { aLDFA: { m: 97 }, aLPFA: { m: 98 } } },
  berger: { nom: 'German Shepherd', femur: { aLDFA: { m: 94 }, aLPFA: { m: 101 } } },
  rottweiler: { nom: 'Rottweiler', femur: { aLDFA: { m: 98 }, aLPFA: { m: 96 } } },
  // 3. Reference table by breed of the group (documents/Imane, after Aghapour et al. 2021, table 16): angles of the tibia
  //    in the side view (same definitions as Dismukes 2008; mCdPTA = mCaPTA), with their standard deviation.
  chihuahua: { nom: 'Chihuahua', tibia: { mCaPTA: { m: 65.3, sd: 2.6, src: 'Phetkaew et al. 2018 (Aghapour 2021, table 16)' }, mCrDTA: { m: 94.9, sd: 3.1, src: 'Phetkaew et al. 2018 (Aghapour 2021, table 16)' } } },
  caniche_toy: { nom: 'Toy Poodle', tibia: { mCrDTA: { m: 98.5, sd: 3.8, src: 'Yasukawa et al. 2016 (Aghapour 2021, table 16)' } } },
  bouledogue_anglais: { nom: 'English Bulldog', tibia: { mCaPTA: { m: 63.2, sd: 6.1, src: 'Lusetti et al. 2017 (Aghapour 2021, table 16)' } } },
  petites_races: { nom: 'Small breeds', tibia: { mCaPTA: { m: 65.0, sd: 3.02, src: 'Olimpo et al. 2016 (Aghapour 2021, table 16)' }, mCrDTA: { m: 86.3, sd: 1.5, src: 'Olimpo et al. 2016 (Aghapour 2021, table 16)' } } },
};
const PRESETS = [['vezzoni', 'Vezzoni'], ['litterature', 'Literature'], ['race', 'Breed']];
const NOM_PRESET = {
  vezzoni: 'work of the Vezzoni team, completed by the literature',
  litterature: 'literature (Tomlinson 2007, Labrador; Dismukes 2007-2008)',
  race: 'published values for the breed',
};
const raceRadiusUtilisee = () => S.reel.raceRadius || S.reel.json?.normales?.MPRA?.race || 'Beagle';
const nomPreset = () => (S.reel.json?.os === 'radius' ? `${raceRadiusUtilisee()} (Kwon 2022), curvature from Duncan 2022`
  : S.reel.preset === 'race' ? `breed: ${RACES[S.reel.race].nom} (reference table by breed)` : NOM_PRESET[S.reel.preset]);
// published value { m, sd, src } of angle k for a reference; null = no published value (the literature is kept)
function valeurReference(preset, bone, k, race = S.reel.race) {
  const lit = LITTERATURE[bone][k];
  if (!lit) return null;
  if (preset === 'vezzoni') return VEZZONI_PUBLIE[bone]?.[k] || null;
  if (preset === 'race') {
    const r = RACES[race]?.[bone]?.[k];
    return r ? { m: r.m, sd: r.sd ?? lit.sd, src: r.src || `Tomlinson et al. 2007, ${RACES[race].nom} (standard deviation: ${lit.src})` } : null;
  }
  return { m: lit.m, sd: lit.sd, src: lit.src };
}
function appliquerReference() {
  const R = S.reel, J = R.json;
  if (!J) return;
  if (J.os === 'radius') {
    const N = RACES_RADIUS[R.raceRadius];
    for (const [k, n] of Object.entries(J.normales)) {
      const r = N && N[k];
      R.normales[k] = r ? r[0] : n.valeur;
      R.sd[k] = r ? r[1] : n.sd;
      R.sources[k] = r ? `Kwon et al. 2022, ${R.raceRadius}` : [n.source, n.note].filter(Boolean).join(', ');
    }
    return;
  }
  for (const [k, n] of Object.entries(J.normales)) {
    // aCdDFA: no published value with the same definition (healthy bone of the model measured by the program)
    const v = k === 'aCdDFA' ? null : valeurReference(R.preset, J.os, k) || valeurReference('litterature', J.os, k);
    R.normales[k] = v ? v.m + (n.ecart_definition || 0) : n.valeur;
    R.sd[k] = v ? v.sd : n.sd;
    R.sources[k] = v ? v.src : (n.note || n.source);
  }
}

// ------------------------------------------------------------ printable guides (step 7, local server) --
const cleGuide = () => `${PLAN_ID}|${S.kind}`;
const guidePret = () => S.guide.etat === 'pret' && S.guide.cle === cleGuide();
function enBase64(t) {
  const u8 = new Uint8Array(t.buffer, t.byteOffset, t.byteLength);
  let s = '';
  for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
  return btoa(s);
}
const fichierGuide = (dossier, nom, telecharger = false) => `/api/cora/guide/fichier?dossier=${encodeURIComponent(dossier)}&f=${nom}${telecharger ? '&telecharger=1' : ''}`;
function majJournalGuide() {
  const el = $('#guide-journal');
  if (el) el.textContent = S.guide.journal.length ? S.guide.journal.join('\n') : 'Starting…';
}
// Sends the prescription and the planned bone to the server, which builds the cutting guide and the reduction guide
// (code_source/etape7_guide.py) in the computation thread; follows the computation, then loads the meshes for the 3D view.
async function construireGuide() {
  const Gd = S.guide;
  if (!PLAN?.osteo[S.kind] || Gd.etat === 'calcul') return;
  Object.assign(Gd, { etat: 'calcul', cle: cleGuide(), info: null, dossier: null, journal: [], erreur: null, vue: 'coupe' });
  viderGuides(); refresh();
  try {
    const presc = prescription(PLAN, S.kind, { parametresGuide: S.guideParams });
    // ulna already planned (2nd bone): the reduction guide of the radius takes ITS cutting level into account
    if (ULNA) presc.coupes_voisins = { ulna: { niveau_mm: ULNA.niveau, plans_coupe: ULNA.plans.map((pl) => ({ point: pl.p.map((x) => +x.toFixed(4)), normale: V.norm(pl.n).map((x) => +x.toFixed(5)) })) } };
    Gd.niveauUlna = ULNA ? ULNA.niveau : null;
    const corps = { action: 'guide', prescription: presc,
      sommets: enBase64(Float32Array.from(PLAN.pos[PLAN.bone])), triangles: enBase64(Uint32Array.from(DATA.bones[PLAN.bone].idx)) };
    // neighbouring bones as planned (fibula of the tibia; patella and fabellae of the femur) and joint cartilage of the bone:
    // the guide and the pins must avoid them
    const voisins = { ...Object.fromEntries(PLAN.meshes.filter((n) => n !== PLAN.bone).map((n) => [n, PLAN.pos[n]])), ...(PLAN.voisins || {}) };
    corps.voisins = Object.entries(voisins).filter(([n]) => DATA.bones[n]).map(([nom, pos]) => ({
      nom, sommets: enBase64(Float32Array.from(pos)), triangles: enBase64(Uint32Array.from(DATA.bones[nom].idx)) }));
    if (PLAN.articulaire) corps.articulaire = enBase64(Uint8Array.from(PLAN.articulaire, (x) => (x ? 255 : 0)));
    if (PLAN.reel && S.reel.choix) { corps.serie = S.reel.choix.serie; corps.nom_os = S.reel.choix.os; }
    const r = await fetch('/api/action', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corps) });
    if (!r.ok) throw new Error((await r.json().catch(() => ({}))).erreur || r.statusText);
    let t;
    for (;;) {
      await new Promise((res) => setTimeout(res, 700));
      t = (await lireJSON('/api/etat')).travail;
      Gd.journal = t.journal.filter((l) => l.startsWith('[step 7]')).map((l) => l.replace('[step 7] ', ''));
      majJournalGuide();
      if (t.etat !== 'en_cours') break;
    }
    if (t.etat === 'erreur') throw new Error(t.erreur || 'error during the computation');
    const dossier = t.resultat?.dossier;
    if (!dossier) throw new Error('the server did not return a results folder');
    const info = await lireJSON(`/api/cora/guide?dossier=${encodeURIComponent(dossier)}`);
    const meshes = {};
    const liste = [['proximal', 'guide_coupe_proximal.bin'], ['distal', 'guide_coupe_distal.bin'], ['ponts', 'guide_coupe_ponts.bin'],
      ['reduction', 'guide_reduction.bin']];
    for (const [k, n] of liste) {
      if (info.disponibles.includes(n)) meshes[k] = await lireMaillage(fichierGuide(dossier, n));
    }
    if (Gd.cle !== cleGuide()) { Gd.etat = 'none'; refresh(); return; }     // the planning has changed in the meantime
    construireGuides(meshes);
    ajouterZonePlaque(info.plaque);
    Object.assign(Gd, { etat: 'pret', dossier, info });
  } catch (e) {
    console.error(e);
    Object.assign(Gd, { etat: 'erreur', erreur: e.message });
  }
  refresh();
  if (guidePret() && ETAPES[S.step].id === 'guide') setView(ETAPES[S.step].vue);
}
// 2nd bone (radius): cut of the ulna at its own level, computed again when the plane of the radius, the wedge or the level changes
const ulnaPossible = () => !!(PLAN && PLAN.bone === 'radius' && PLAN.pos.ulna && PLAN.osteo[S.kind] && MODEL.bones?.ulna);
function majUlna() {
  const U = S.ulna;
  const cle = ulnaPossible() && U.actif ? `${PLAN_ID}|${S.kind}|${U.niveau}` : null;
  if (cle === U.clePlan) return;
  U.clePlan = cle; U.plan = null; U.erreurPlan = null;
  if (cle) {
    try { U.plan = planifierUlna(MODEL, PLAN, S.kind, { niveau: U.niveau }); } catch (e) { U.erreurPlan = e.message; }
  }
  ULNA = U.plan;
  clearFragments();
}
const cleGuideUlna = () => `${S.ulna.clePlan}|${S.ulna.plan?.niveau}`;
const ulnaPret = () => S.ulna.etat === 'pret' && S.ulna.cle === cleGuideUlna();
// sends a construction of guides to the server (step 7) and follows the computation; returns the folder and guide.json
async function executerEtape7(corps, Gd, majJournal) {
  const r = await fetch('/api/action', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corps) });
  if (!r.ok) throw new Error((await r.json().catch(() => ({}))).erreur || r.statusText);
  let t;
  for (;;) {
    await new Promise((res) => setTimeout(res, 700));
    t = (await lireJSON('/api/etat')).travail;
    Gd.journal = t.journal.filter((l) => l.startsWith('[step 7]')).map((l) => l.replace('[step 7] ', ''));
    majJournal();
    if (t.etat !== 'en_cours') break;
  }
  if (t.etat === 'erreur') throw new Error(t.erreur || 'error during the computation');
  const dossier = t.resultat?.dossier;
  if (!dossier) throw new Error('the server did not return a results folder');
  return { dossier, info: await lireJSON(`/api/cora/guide?dossier=${encodeURIComponent(dossier)}`) };
}
// cutting guide of the ulna: planned ulna, radius and pins of the radius as obstacles (the guide avoids them)
async function construireGuideUlna() {
  const Gd = S.ulna, U = Gd.plan;
  if (!U || Gd.etat === 'calcul') return;
  Object.assign(Gd, { etat: 'calcul', cle: cleGuideUlna(), info: null, dossier: null, journal: [], erreur: null });
  clearGroup(G.guideUlna); refresh();
  try {
    const cyl = cylindresBroches(U.brochesRadius);
    const corps = { action: 'guide', prescription: prescriptionUlna(PLAN, S.kind, U, { parametresGuide: S.guideParams }),
      sommets: enBase64(Float32Array.from(PLAN.pos.ulna)), triangles: enBase64(Uint32Array.from(DATA.bones.ulna.idx)),
      voisins: [{ nom: 'radius', sommets: enBase64(Float32Array.from(PLAN.pos.radius)), triangles: enBase64(Uint32Array.from(DATA.bones.radius.idx)) },
        { nom: 'broches_radius', sommets: enBase64(cyl.pos), triangles: enBase64(cyl.idx) }] };
    if (PLAN.reel && S.reel.choix) { corps.serie = S.reel.choix.serie; corps.nom_os = S.reel.choix.os.replace(/^radius/, 'ulna'); }
    const { dossier, info } = await executerEtape7(corps, Gd, () => { const el = $('#guide-ulna-journal'); if (el) el.textContent = Gd.journal.join('\n') || 'Starting…'; });
    const meshes = {};
    for (const [k, n] of [['proximal', 'guide_coupe_proximal.bin'], ['distal', 'guide_coupe_distal.bin'], ['ponts', 'guide_coupe_ponts.bin']]) {
      if (info.disponibles.includes(n)) meshes[k] = await lireMaillage(fichierGuide(dossier, n));
    }
    if (Gd.cle !== cleGuideUlna()) { Gd.etat = 'none'; refresh(); return; }
    construireGuideUlna3D(meshes, U);
    Object.assign(Gd, { etat: 'pret', dossier, info });
    S.guide.vue = 'ulna';
  } catch (e) {
    console.error(e);
    Object.assign(Gd, { etat: 'erreur', erreur: e.message });
  }
  refresh();
}
function montrerDossierGuide() {
  if (S.guide.dossier) fetch('/api/montrer', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ dossier_guide: S.guide.dossier }) });
}

// ------------------------------------------------------------ left panel --
const ICONE = {
  varus: '<svg width="16" height="22" viewBox="0 0 16 22" aria-hidden="true"><path d="M6 1v9l-3 11" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  valgus: '<svg width="16" height="22" viewBox="0 0 16 22" aria-hidden="true"><path d="M10 1v9l3 11" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  none: '<svg width="16" height="22" viewBox="0 0 16 22" aria-hidden="true"><path d="M8 1v20" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>',
  procurvatum: '<svg width="16" height="22" viewBox="0 0 16 22" aria-hidden="true"><path d="M11 1 5 11l6 10" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  recurvatum: '<svg width="16" height="22" viewBox="0 0 16 22" aria-hidden="true"><path d="M5 1l6 10-6 10" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
};
const LIBELLE = { femur: 'Femur', tibia: 'Tibia', radius: 'Radius', humerus: 'Humerus', varus: 'Varus', valgus: 'Valgus', none: 'None', procurvatum: 'Procurv.', recurvatum: 'Recurv.' };
const groupeCas = (titre, valeurs, courant, choisir, icones = true) => h('div', { class: 'case-group' },
  h('span', { class: 'case-lbl' }, titre),
  h('div', { class: `case-row n${valeurs.length}`, role: 'group', 'aria-label': titre }, valeurs.map((v) => h('button', {
    type: 'button', class: 'case', 'aria-pressed': String(v === courant), title: v,
    onclick: () => choisir(v), html: `${icones ? ICONE[v] : ''}<span>${LIBELLE[v]}</span>`,
  }))));
function renderCases() {
  if (S.source === 'reel') { renderReel(); return; }
  const c = casCourant();
  $('#cases').replaceChildren(
    selectPresets(),
    groupeCas('Bone', OS, c.bone, (v) => choisirCas(`${v}-${c.frontal}-${c.sagittal}`), false),
    groupeCas('Frontal plane (front view)', FRONTAL, c.frontal, (v) => choisirCas(`${c.bone}-${v}-${c.sagittal}`)),
    groupeCas('Sagittal plane (side view)', SAGITTAL, c.sagittal, (v) => choisirCas(`${c.bone}-${c.frontal}-${v}`)),
    h('p', { class: 'src', id: 'case-sum' }, resumeCas()),
  );
}
function resumeCas() {
  if (!PLAN) return '';
  const v = PLAN.validation;
  if (!PLAN.D) return `θ between the axes: ${deg(PLAN.theta)} (F ${deg(Math.abs(PLAN.Fm))}, S ${deg(Math.abs(PLAN.Sm))}).`;
  return PLAN.sagittal === 'none'
    ? `Pure deformity in the frontal plane: θ = ${deg(v.thetaVrai)}.`
    : `A single angulation of θ = ${deg(v.thetaVrai)} in an oblique plane at ${deg(v.phiVrai, 0)} from the frontal plane.`;
}
const nomSerie = (s) => s.replace(/^greyhound_hindlimb_/, '').replace(/_/g, ' ');
const libOs = (nom) => `${NOM_OS[nom.split('_')[0]] || nom}${nom.includes('_') ? ', ' + (NOM_COTE[nom.split('_')[1]] || nom.split('_')[1]) : ''}`;
function renderReel() {
  const R = S.reel, el = [];
  if (!R.serveur) {
    el.push(h('div', { class: 'box warn' }, h('h3', {}, 'No local server'),
      para('The segmented bones are provided by the CT-CORA3D application (double-click on <b>CT-CORA3D.app</b> or <b>Run on Windows.bat</b>). Opened alone, this file only shows the synthetic bone.'),
      h('button', { type: 'button', class: 'btn', onclick: () => choisirSource('fictif') }, 'See the synthetic bone')));
    $('#cases').replaceChildren(...el);
    return;
  }
  const cas = R.cas;
  const boutons = h('div', { class: 'ligne-btn' },
    h('button', { type: 'button', class: 'btn petit', onclick: () => actualiserCas(true) }, 'Refresh'),
    INTEGRE ? h('button', { type: 'button', class: 'btn petit', onclick: () => window.parent.postMessage({ type: 'onglet', nom: 'ct' }, '*') }, '← CT segmentation') : null);
  if (!cas || !cas.serie || !cas.cible) {
    el.push(h('div', { class: 'box warn' }, h('h3', {}, cas?.serie ? 'No bone can be planned in this series' : 'No bone detected'),
      para(cas?.raison || 'Segment a series in the “CT segmentation” tab: the complete femur, tibia or radius is detected there automatically.'),
      ...(cas?.candidats || []).map((c) => h('p', { class: 'src' }, `${libOs(c.nom)}: ${c.complet ? 'complete' : c.raison}`))), boutons);
    $('#cases').replaceChildren(...el);
    return;
  }
  // the detected bone (complete femur, tibia or radius); the other bones of the scan cannot be planned
  const actif = R.choix && R.choix.serie === cas.serie ? R.choix.os : cas.cible;
  const c = cas.candidats.find((x) => x.nom === actif) || cas.candidats.find((x) => x.nom === cas.cible);
  const complets = cas.candidats.filter((x) => x.complet), ignores = cas.candidats.filter((x) => !x.complet);
  const J = R.json && MODEL_R && R.choix?.serie === cas.serie && R.choix?.os === c.nom ? R.json : null;
  el.push(h('div', { class: 'os-detecte' },
    h('div', { class: 'od-tete' }, h('b', {}, `${libOs(c.nom)}${c.nom.includes('_') || !c.cote ? '' : `, ${NOM_COTE[c.cote] || c.cote}`}`), h('span', { class: 'tag ok' }, 'detected')),
    h('div', { class: 'od-meta' }, `Series ${nomSerie(cas.serie)}${c.longueur_mm ? ` · ${fr(c.longueur_mm, 0)} mm` : ''}${J ? ` · ${Object.keys(J.reperes).length} automatic landmarks` : ''}`),
    h('p', { class: 'src' }, cas.raison + (cas.ouverte === false ? ' (the series open in tab 1 is not segmented yet: last segmented series)' : '')),
    J?.miroir ? h('p', { class: 'src' }, 'Left limb: analysed mirrored, as a right limb.') : null,
    complets.length > 1 ? h('div', { class: 'case-row n2', role: 'group', 'aria-label': 'Complete bones' }, complets.map((x) => h('button', {
      type: 'button', class: 'case', 'aria-pressed': String(x.nom === c.nom), onclick: () => ouvrirOs(cas.serie, x.nom),
    }, h('span', {}, libOs(x.nom) + (x.nom === cas.controlateral ? ' (opp.)' : ''))))) : null,
    ignores.length ? h('p', { class: 'src' }, `Ignored: ${ignores.map((x) => `${libOs(x.nom).toLowerCase()} (${(x.raison || 'incomplete').split(/ ?:/)[0]})`).join('; ')}.`) : null));
  el.push(boutons);
  if (R.chargement) el.push(h('p', { class: 'src' }, `Loading the bone (${nomSerie(cas.serie)})…`));
  if (R.erreur) el.push(h('div', { class: 'box warn' }, para(R.erreur)));
  if (J) {
    // test deformity
    const T = R.test;
    el.push(h('div', { class: 'case-group' },
      h('span', { class: 'case-lbl' }, 'Test deformity (simulation)'),
      h('label', { class: 'bascule' }, h('input', { type: 'checkbox', checked: T.on, onchange: (e) => { T.on = e.target.checked; if (!T.on) R.reference = 'normales'; replanUI(); } }),
        h('span', {}, T.on ? 'Impose a known deformity on this real bone' : 'Bone analysed as is (no imposed deformity)'))));
    if (PRESETS_DEFORMITE.some((p) => p.os === J.os)) el.push(selectPresets(J.os));
    if (T.on) {
      el.push(groupeCas('Frontal plane', FRONTAL, T.frontal, (v) => { T.frontal = v; replanUI(); }));
      el.push(groupeCas('Sagittal plane', SAGITTAL, T.sagittal, (v) => { T.sagittal = v; replanUI(); }));
    }
    // reference
    el.push(h('div', { class: 'case-group' },
      h('span', { class: 'case-lbl' }, 'Reference'),
      h('div', { class: 'case-row n2', role: 'group', 'aria-label': 'Reference' },
        h('button', { type: 'button', class: 'case', 'aria-pressed': String(R.reference === 'normales' || !T.on), onclick: () => { R.reference = 'normales'; replanUI(); } }, h('span', {}, 'Normal values')),
        h('button', { type: 'button', class: 'case', 'aria-pressed': String(R.reference === 'sain' && T.on), disabled: !T.on, title: T.on ? 'The bone before the test deformity plays the role of the healthy opposite limb' : 'Available with a test deformity', onclick: () => { R.reference = 'sain'; replanUI(); } }, h('span', {}, 'Bone before deformity')))));
    if (R.reference === 'normales' || !T.on) el.push(tableNormales());
    el.push(h('p', { class: 'src', id: 'case-sum' }, resumeCas()));
  }
  $('#cases').replaceChildren(...el);
}
// normal values of the segmented bone: choice of the reference (publications only) and values used, with their source
function tableNormales() {
  const R = S.reel, J = R.json, bone = J.os;
  if (bone === 'radius') return tableNormalesRadius();
  const nouveau = (f) => () => { f(); appliquerReference(); replanUI(); };
  const presets = h('div', { class: 'seg presets', role: 'group', 'aria-label': 'Reference for normality' },
    PRESETS.map(([id, nom]) => h('button', { type: 'button', 'aria-pressed': String(R.preset === id), onclick: nouveau(() => { R.preset = id; }) }, nom)));
  const race = R.preset === 'race'
    ? h('select', { class: 'choix', 'aria-label': 'Breed', onchange: (e) => { R.race = e.target.value; appliquerReference(); replanUI(); } },
      Object.entries(RACES).map(([k, r]) => h('option', { value: k, selected: k === R.race },
        `${r.nom}: ${[r.femur ? 'femur' : null, r.tibia ? 'tibia in side view' : null].filter(Boolean).join(', ')}`)))
    : null;
  const ligne = (k) => h('tr', {}, h('td', {}, court(k)),
    h('td', { class: 'hi' }, deg(R.normales[k])),
    h('td', { class: 'src', title: `${R.sources[k] || ''}; definition offset ${degS(J.normales[k].ecart_definition)}` },
      k === 'aCdDFA' ? 'bone of the model' : `${fr(R.normales[k] - (J.normales[k].ecart_definition || 0))} ± ${fr(R.sd[k], 1)}`));
  const det = h('details', { class: 'adjust' },
    h('summary', {}, `Normal values: ${nomPreset()}`),
    h('div', { class: 'adjust-body' }, presets, race,
      h('table', { class: 't compact' }, h('thead', {}, h('tr', {}, h('th', {}, 'Angle'), h('th', {}, 'Used'), h('th', {}, 'Published'))),
        h('tbody', {}, Object.keys(J.normales).filter((k) => k !== 'varusFem').map(ligne))),
      h('p', { class: 'src' }, 'Values taken only from publications (hover over a row for its source). “Used” = published value + definition offset of the automatic landmarks. Comparison and explanations: step 1.')));
  det.open = R.normOuvert;
  det.addEventListener('toggle', () => { R.normOuvert = det.open; });
  return det;
}
// radius: breed of Kwon 2022 (joint angles); bowing of Duncan 2022; values used and their source
function tableNormalesRadius() {
  const R = S.reel, J = R.json, n6 = J.normales.MPRA || {};
  const choix = h('select', { class: 'choix', 'aria-label': 'Breed of the dog (Kwon 2022)', onchange: (e) => { R.raceRadius = e.target.value || null; appliquerReference(); replanUI(); } },
    h('option', { value: '', selected: !R.raceRadius }, `Breed suggested by the landmark computation: ${n6.race || 'Beagle'}${/closest|proches/.test(n6.note || '') ? ' (the closest to the measured angles)' : ''}`),
    ...Object.keys(RACES_RADIUS).map((k) => h('option', { value: k, selected: R.raceRadius === k }, k)));
  const ligne = (k) => h('tr', {}, h('td', {}, court(k)), h('td', { class: 'hi' }, deg(R.normales[k])),
    h('td', { class: 'src', title: R.sources[k] || '' }, `± ${fr(R.sd[k], 1)}`));
  const det = h('details', { class: 'adjust' },
    h('summary', {}, `Normal values: ${nomPreset()}`),
    h('div', { class: 'adjust-body' }, choix,
      h('table', { class: 't compact' }, h('thead', {}, h('tr', {}, h('th', {}, 'Angle'), h('th', {}, 'Normal'), h('th', {}, 'Standard deviation'))),
        h('tbody', {}, Object.keys(J.normales).map(ligne))),
      h('p', { class: 'src' }, 'Joint angles: Kwon et al. 2022 (six breeds of healthy dogs; unknown breed: the one whose norms are the closest to the measured angles, to be confirmed). Curvature: Duncan et al. 2022. The breed changes the constructed distal axis, and therefore the correction. Hover over a row for its source.')));
  det.open = R.normOuvert;
  det.addEventListener('toggle', () => { R.normOuvert = det.open; });
  return det;
}
// new planning after a change of setting (segmented bone)
function replanUI(reconstruire = true) {
  S.progress = 0; S.playing = false;
  replan();
  if (reconstruire) renderCases(); else { const s = $('#case-sum'); if (s) s.textContent = resumeCas(); }
  renderSource(); renderAdjust(); refresh();
}
function renderAdjust() {
  if (S.source === 'reel') {
    if (!MODEL_R || !S.reel.test.on) { $('#adjust').replaceChildren(); return; }
    const T = S.reel.test, bone = S.reel.json.os, R = REGLAGES[bone];
    if (T.niveau === null) T.niveau = R.niveau;
    $('#adjust').replaceChildren(
      curseur('r-thetaF', `Frontal component F (${T.frontal})`, 0, R.thetasF[1], 1, T.thetaF, (x) => deg(x, 0), (x) => { T.thetaF = x; planifierBientot(); }, `${R.thetasF[0]}°`, `${R.thetasF[1]}°`),
      curseur('r-thetaS', `Sagittal component S${T.sagittal === 'none' ? ' (none)' : ` (${T.sagittal})`}`, R.thetasS[0], R.thetasS[1], 1, T.thetaS, (x) => deg(x, 0), (x) => { T.thetaS = x; planifierBientot(); }, `${R.thetasS[0]}°`, `${R.thetasS[1]}°`, T.sagittal === 'none'),
      curseur('r-niveau', 'Level of the apex', R.niveaux[0], R.niveaux[1], 0.01, T.niveau, (x) => `${fr(x * 100, 0)} %`, (x) => { T.niveau = x; planifierBientot(); }, 'more proximal', 'more distal'),
      curseur('r-tau', 'Test torsion τ (distal segment)', -30, 30, 1, T.torsion, (x) => `${x > 0 ? '+' : ''}${fr(x, 0)}°`, (x) => { T.torsion = x; planifierBientot(); }, 'internal', 'external'),
      h('p', { class: 'src' }, `Deformity imposed on the real bone (rotation of the distal segment around an oblique axis through the apex, and torsion τ around its long axis). Level: fraction of the length ${depuis({ bone })}. If the torsion is outside the normal range, the correction adds a derotation (steps 10 to 12).`),
    );
    return;
  }
  const c = casCourant(), R = REGLAGES[c.bone], v = S.reglages[c.bone];
  $('#adjust').replaceChildren(
    curseur('r-thetaF', `Frontal component F (${c.frontal})`, 0, R.thetasF[1], 1, v.thetaF, (x) => deg(x, 0), (x) => { v.thetaF = x; S.preset = ''; planifierBientot(); }, '0°', `${R.thetasF[1]}°`),
    curseur('r-thetaS', `Sagittal component S${c.sagittal === 'none' ? ' (none)' : ` (${c.sagittal})`}`, R.thetasS[0], R.thetasS[1], 1, v.thetaS, (x) => deg(x, 0), (x) => { v.thetaS = x; planifierBientot(); }, `${R.thetasS[0]}°`, `${R.thetasS[1]}°`, c.sagittal === 'none'),
    curseur('r-niveau', 'Level of the apex', R.niveaux[0], R.niveaux[1], 0.01, v.niveau, (x) => `${fr(x * 100, 0)} %`, (x) => { v.niveau = x; planifierBientot(); }, 'more proximal', 'more distal'),
    curseur('r-tau', 'Torsion τ of the distal segment', -30, 30, 1, v.torsion, (x) => `${x > 0 ? '+' : ''}${fr(x, 0)}°`, (x) => { v.torsion = x; planifierBientot(); }, 'internal', 'external'),
    h('p', { class: 'src' }, `F and S are the projected angles (what the front view and the side view show). Level: fraction of the length ${depuis(PLAN || { bone: c.bone })}, with a limited range so that the landmarks used stay outside the deformed zone.`),
    h('button', { type: 'button', class: 'btn', onclick: () => { Object.assign(v, { thetaF: R.thetaF, thetaS: R.thetaS, niveau: R.niveau, torsion: 0 }); renderAdjust(); planifierBientot(); } }, 'Default values'),
  );
}
// ------------------------------------------------------------ clinical presets --
// Drop-down list: typical deformities (PRESETS_DEFORMITE of the computation core). Synthetic bone: chooses the bone and the
// deformity; segmented bone: imposes the deformity as a test deformity (only the presets of this bone).
function selectPresets(bone = null) {
  const liste = PRESETS_DEFORMITE.filter((p) => !bone || p.os === bone);
  const groupes = [['Tibia', (p) => p.os === 'tibia'], ['Femur', (p) => p.os === 'femur'], ['Radius (front leg)', (p) => p.os === 'radius'], ['Humerus (front leg)', (p) => p.os === 'humerus']];
  const sel = h('select', { class: 'choix', 'aria-label': 'Clinical preset', onchange: (e) => appliquerPreset(e.target.value) },
    h('option', { value: '', selected: !S.preset }, bone ? 'Test deformity: clinical preset…' : 'Clinical preset…'),
    ...groupes.map(([nom, f]) => {
      const items = liste.filter(f);
      return items.length ? h('optgroup', { label: nom }, items.map((p) => h('option', { value: p.id, selected: S.preset === p.id }, p.titre))) : null;
    }));
  const p = PRESETS_DEFORMITE.find((x) => x.id === S.preset);
  return h('div', { class: 'case-group' }, sel, p ? h('p', { class: 'src' }, p.contexte) : null);
}
function appliquerPreset(id) {
  const p = PRESETS_DEFORMITE.find((x) => x.id === id);
  S.preset = p ? id : '';
  if (!p) { renderCases(); return; }
  if (S.source === 'fictif') {
    S.cas = casDe(`${p.os}-${p.frontal}-${p.sagittal}`).id;
    Object.assign(S.reglages[p.os], { thetaF: p.thetaF, thetaS: p.thetaS || REGLAGES[p.os].thetaS, niveau: p.niveau, torsion: p.torsion || 0 });
  } else if (S.reel.json && S.reel.json.os === p.os) {
    Object.assign(S.reel.test, { on: true, frontal: p.frontal, sagittal: p.sagittal, thetaF: p.thetaF, thetaS: p.thetaS || 10, niveau: p.niveau, torsion: p.torsion || 0 });
  }
  Object.assign(S.strat, { auto: true, decalage: null });
  S.progress = 0; S.playing = false;
  replan();
  renderCases(); renderAdjust(); refresh();
  if (PLAN) setView(ETAPES[S.step].vue);
}

// ------------------------------------------------------------ strategy: wedge, cutting level, hinge, pins --
// Left panel (survives the refreshes): while one of its sliders is being dragged, the planning is
// computed again continuously but the panel is only rebuilt on release (otherwise the slider would be replaced under the mouse).
let glisseStrat = false;
const RAISON_RECO = {
  abord: 'only wedge type whose blade entry face is accessible through a usual approach',
  charniere: 'it keeps the cortical hinge (stability, no translation)',
  regle: 'it allows cutting at the CORA (rule 1, without translation)',
  coinFin: 'the closing wedge would be too thin for two slots',
  ouverture: 'the opening would be too large (graft, long healing)',
  stabilite: 'by default: bone surfaces in contact, primary stability, no graft',
  seul: 'only possible wedge type',
};
function curseurStrat(...args) {
  const row = curseur(...args);
  const inp = $('input', row);
  inp.addEventListener('input', () => { glisseStrat = true; });
  inp.addEventListener('change', () => { glisseStrat = false; renderStrategie(); refresh(); });
  return row;
}
function replanStrat() { S.progress = 0; S.playing = false; planifierBientot(); }
function renderStrategie() {
  const el = $('#strat');
  if (!el) return;
  $('#sec-strat').hidden = !PLAN;
  if (!PLAN) { el.replaceChildren(); return; }
  const Sg = S.strat;
  if (!PLAN.osteoPossible) { el.replaceChildren(h('p', { class: 'strat-note' }, 'No osteotomy at the CORA for this case.')); return; }
  const O = PLAN.osteo[S.kind], rec = PLAN.recommandation;
  const nomK = { fermeture: 'closing', ouverture: 'opening' };
  const fe = PLAN.osteo.fermeture, neutreActif = !Sg.auto && S.kind === 'fermeture' && !!fe && fe.h >= fe.hMax - 0.05;
  const btnK = (k) => h('button', { type: 'button', 'aria-pressed': String(!Sg.auto && S.kind === k && !(k === 'fermeture' && neutreActif)), disabled: !PLAN.osteo[k],
    title: PLAN.osteo[k]?.faisable === false ? 'not possible through a usual approach (see step 11)' : '', onclick: () => {
      if (k === 'fermeture' && neutreActif) { Sg.charniere.fermeture = CHARNIERE_RETRAIT; replanStrat(); }
      ctx.setKind(k);
    } },
  k === 'fermeture' ? 'Closing' : 'Opening', rec?.kind === k ? h('span', { class: 'etoile', title: 'recommended' }, '★') : null);
  const coin = h('div', { class: 'case-group' }, h('span', { class: 'case-lbl' }, 'Type of osteotomy'),
    h('div', { class: 'seg coin', role: 'group', 'aria-label': 'Type of osteotomy' },
      h('button', { type: 'button', 'aria-pressed': String(Sg.auto), onclick: () => ctx.setKindAuto() }, `Auto (${rec ? nomK[rec.kind] : 'n/a'})`),
      btnK('fermeture'), btnK('ouverture'),
      // neutral: closing wedge whose hinge is in the centre of the bone (length kept)
      h('button', { type: 'button', disabled: !PLAN.osteo.fermeture, title: 'closing wedge, hinge in the centre of the bone: length kept',
        'aria-pressed': String(neutreActif),
        onclick: () => { Sg.charniere.fermeture = PLAN.osteo.fermeture.hMax; replanStrat(); ctx.setKind('fermeture'); renderStrategie(); } }, 'Neutral')),
    rec ? h('p', { class: 'strat-note' }, `★ ${rec.kind === 'fermeture' ? 'Closing' : 'Opening'} wedge recommended: ${RAISON_RECO[rec.decisif] || rec.decisif}.`) : null,
    O && O.faisable === false ? h('p', { class: 'strat-note', style: { color: 'var(--c-warn)' } }, O.voisinSurLame
      ? `This wedge cannot be done through a usual approach: through the ${nomDirection(O.faceCoin)} face, ${O.voisinSurLame} is in the path of the blade; a guide would fill the space between the bone and ${O.voisinSurLame}: no cutting guide.`
      : `This wedge cannot be done through a usual approach: the guide is placed on the ${nomDirection(O.faceCoin)} face (unusual approach).`) : null);
  if (!O) { el.replaceChildren(coin); return; }
  const Lg = PLAN.validation.longueurOs, zMax = Math.round(0.3 * Lg);
  const zVal = Sg.decalage ?? O.z;
  const niveau = curseurStrat('s-z', 'Distance d1 (CORA to cut)', -zMax, zMax, 1, zVal,
    (x) => (Math.abs(x) < 0.5 ? 'at the CORA (rule 1)' : `${x > 0 ? '+' : '−'}${fr(Math.abs(x), 0)} mm`),
    (x) => { Sg.decalage = x; replanStrat(); }, '← proximal', 'distal →');
  const auto = Sg.decalage === null;
  const niveauBtns = h('div', { class: 'ligne-btn' },
    h('button', { type: 'button', class: 'btn petit', 'aria-pressed': String(Sg.decalage === 0), onclick: () => { Sg.decalage = 0; replanStrat(); renderStrategie(); } }, 'At the CORA (rule 1)'),
    h('button', { type: 'button', class: 'btn petit', 'aria-pressed': String(auto), onclick: () => { Sg.decalage = null; replanStrat(); renderStrategie(); } }, 'Automatic'));
  const noteZ = h('p', { class: 'strat-note' }, auto
    ? (O.regle === 2 ? `Automatic: the CORA touches the cartilage, the cut is moved by ${fr(O.decalageCoupe, 0)} mm (rule 2).` : 'Automatic: Paley rule 1, cut at the CORA.')
    : O.regle === 3 ? `Rule 3: T = 2·d1·tan(θ/2) = ${fr(O.tBarksfield, 1)} mm ≤ T_max = ${fr(O.tMax, 1)} mm. The ACA is on the hinge: rotation alone, the axes stay parallel but offset (offset accepted).`
      : `Rule 2: T = 2·d1·tan(θ/2) = ${fr(O.tBarksfield, 1)} mm${O.tMax ? ` > T_max = ${fr(O.tMax, 1)} mm` : ' (T_max not set)'}. The ACA stays at the CORA (axes realigned) and the fragment slides by ${fr(O.translationOsteo, 1)} mm along the cut. Constraints at the chosen level: “Osteotomy and Paley rule” step.`);
  const tmax = curseurStrat('s-tmax', 'Tolerance T_max (% of the bone width)', 0, 50, 1, Sg.tMax,
    (x) => (x === 0 ? 'not set (rule 2)' : `${fr(x, 0)} %${O.tMax ? ` = ${fr(O.tMax, 1)} mm` : ''}`), (x) => { Sg.tMax = x; replanStrat(); }, '0 %', '50 %');
  const hMax = Math.max(0.6, O.hMax);
  const prof = curseurStrat('s-h', `Depth of the hinge (y): from the ${S.kind === 'fermeture' ? 'concave' : 'convex'} cortex`, 0.5, Math.round(hMax * 10) / 10, 0.1, O.h,
    (x) => `${fr(x, 1)} mm`, (x) => { Sg.charniere[S.kind] = x; replanStrat(); },
    'flush with the cortex', S.kind === 'fermeture' ? 'centre (neutral wedge)' : `${fr(hMax, 1)} mm (max.)`);
  const noteH = h('p', { class: 'strat-note' }, S.kind === 'fermeture'
    ? `≤ ${PONT_MAX} mm: bone bridge that bends (hinge kept). Beyond: mixed wedge, complete osteotomy; in the centre, neutral wedge (length kept). Currently: ${O.coinMixte ? 'mixed wedge' : O.charniereConservee ? 'hinge kept' : 'complete osteotomy'}, length ${O.deltaOperation >= 0 ? '+' : '−'}${fr(Math.abs(O.deltaOperation), 1)} mm.`
    : `Opening wedge: the hinge stays at most ${CHARNIERE_OUVERTURE_MAX} mm from the convex cortex (beyond, the convex part would have to overlap). Currently: ${O.charniereConservee ? 'hinge kept' : 'complete osteotomy'}, length +${fr(Math.abs(O.deltaOperation), 1)} mm.`);
  const broches = h('div', { class: 'case-group' }, h('span', { class: 'case-lbl' }, 'Reduction pins'),
    h('p', { class: 'strat-note' }, `${NOM_BROCHES}${O.placementBroches.ok ? '' : ': incomplete placement, see the warnings (step 14)'}.`));
  el.replaceChildren(...[coin, niveau, niveauBtns, tmax, noteZ, prof, noteH, broches].filter(Boolean));
}

// ------------------------------------------------------------ generic guide: dimensions --
// All the design dimensions of the guide are parameters (PARAMS_GUIDE); those that depend on the bone
// follow from them for each scan. Changed value -> new planning (pins, towers) and guide to be rebuilt.
function renderGuideParams() {
  const el = $('#gparams');
  if (!el) return;
  const G_ = S.guideParams;
  const lignes = [];
  let groupe = null;
  for (const p of PARAMS_GUIDE) {
    if (p.groupe !== groupe) { groupe = p.groupe; lignes.push(h('tr', {}, h('td', { colspan: 3, class: 'gparams-groupe' }, groupe))); }
    const val = G_[p.cle] ?? p.def;
    // parameter with a choice (mode of the pin spacing…): drop-down list, the value is the number of the choice
    const inp = p.choix
      ? h('select', { 'aria-label': p.nom, class: G_[p.cle] !== undefined ? 'modifie' : '' }, p.choix.map((txt, i) => h('option', { value: i, selected: i === Math.round(val) }, txt)))
      : h('input', { type: 'number', min: p.min, max: p.max, step: p.pas, value: val, 'aria-label': p.nom, class: G_[p.cle] !== undefined ? 'modifie' : '' });
    inp.addEventListener('change', () => {
      let x = +inp.value;
      if (!Number.isFinite(x)) x = p.def;
      x = clamp(x, p.min, p.max);
      if (Math.abs(x - p.def) < 1e-9) delete G_[p.cle]; else G_[p.cle] = x;
      renderGuideParams(); replanStrat();
    });
    lignes.push(h('tr', { title: p.choix ? `${p.nom}: default ${p.choix[p.def]}` : `${p.nom}: default ${fr(p.def, p.pas < 0.1 ? 2 : 1)} ${p.unite}, from ${fr(p.min, p.pas < 0.1 ? 2 : 1)} to ${fr(p.max, p.pas < 0.1 ? 2 : 1)}` },
      h('td', {}, h('b', {}, p.sym), ` ${p.nom}`), h('td', {}, inp), h('td', {}, p.unite)));
  }
  const n = Object.keys(G_).length;
  el.replaceChildren(
    h('p', { class: 'strat-note' }, 'The guide is a parametric model: these design dimensions are the same for all cases (unless you change them here). Those that depend on the bone (length of the slots, height of the towers, position of the pins, length of the shell…) derive from them for each CT: dimensioned 2D plan in step 14.'),
    h('table', { class: 't compact gp' }, h('tbody', {}, lignes)),
    h('div', { class: 'ligne-btn' }, h('button', { type: 'button', class: 'btn petit', disabled: !n, onclick: () => { S.guideParams = {}; renderGuideParams(); replanStrat(); } }, `Default values${n ? ` (${n} changed)` : ''}`)));
}

let planTimer = null;
function planifierBientot() {
  clearTimeout(planTimer);
  planTimer = setTimeout(() => { replan(); S.progress = 0; refresh(); const s = $('#case-sum'); if (s) s.textContent = resumeCas(); }, 60);
}
function renderSteps() {
  const ol = $('#steps');
  if (!ol.childElementCount) {
    ETAPES.forEach((st, i) => ol.append(h('li', {}, h('button', { type: 'button', class: 'step', 'data-i': i, onclick: () => allerA(i) },
      h('span', { class: 'n' }, String(i + 1)), h('span', { class: 't' }, st.court)))));
  }
  $$('.step', ol).forEach((b, i) => {
    if (i === S.step) b.setAttribute('aria-current', 'step'); else b.removeAttribute('aria-current');
    b.classList.toggle('done', i < S.step);
    b.disabled = !PLAN;
  });
}

// ------------------------------------------------------------ explanation --
function renderExplain() {
  const st = ETAPES[S.step];
  if (!PLAN) {
    $('#explain').replaceChildren(h('h2', { class: 'title' }, 'Segmented bone'),
      para('Choose a <b>complete</b> femur, tibia or radius in the left panel. It comes from the segmentation of the CT (tab 1); its anatomical landmarks are placed automatically.'),
      para('A bone cut by the field of the scanner cannot be planned: the CORA method needs both joints.'),
      h('button', { type: 'button', class: 'btn', onclick: () => choisirSource('fictif') }, 'See the synthetic bone instead'));
    return;
  }
  $('#explain').replaceChildren(
    h('h2', { class: 'title' }, h('span', { class: 'n' }, `${S.step + 1}/${ETAPES.length}`), st.titre(PLAN)),
    ...st.texte(PLAN, ctx).filter(Boolean),
  );
}
function renderNav() {
  const st = ETAPES[S.step];
  $('#where-title').textContent = PLAN ? st.titre(PLAN) : 'No bone loaded';
  $('#where-n').textContent = `Step ${S.step + 1} of ${ETAPES.length} · ← → to navigate`;
  $('#prev').setAttribute('aria-disabled', String(S.step === 0 || !PLAN));
  const nx = $('#next');
  nx.setAttribute('aria-disabled', String(S.step === ETAPES.length - 1 || !PLAN));
  $('.t', nx).textContent = S.step === ETAPES.length - 1 ? 'Done' : 'Next';
}
function renderLegend() {
  const st = ETAPES[S.step], L = $('#legend');
  if (!PLAN) { L.hidden = true; return; }
  let keys = [...st.legende];
  if (S.kind === 'ouverture') keys = keys.map((k) => (k === 'wedge' ? 'gap' : k));
  if (st.id === 'corr') keys.push(S.kind === 'fermeture' ? 'wedge' : 'gap');
  if (S.ghost && fantomeDispo() && !keys.includes('ghost')) keys.push('ghost');
  if (!S.ghost || !fantomeDispo()) keys = keys.filter((k) => k !== 'ghost');
  if (!PLAN.D) keys = keys.filter((k) => k !== 'truth');
  if (st.id === 'cas' && PLAN.reel) keys.unshift('reperes');
  if (st.coupe && !PLAN.osteoPossible) keys = keys.filter((k) => !['hinge', 'cut', 'wedge', 'gap', 'pin', 'face', 'bis'].includes(k));
  if (st.id === 'guide' && guidePret()) {
    keys = S.guide.vue === 'reduction' ? ['gred', 'pin'] : ['gprox', 'gdist', 'gponts', 'pin', 'cut'];
  }
  L.replaceChildren(...keys.map((k) => {
    const [c, t, forme] = LEG[k];
    const txt = k === 'mech' ? (PLAN.bone === 'tibia' || PLAN.bone === 'humerus' ? 'Mechanical axis (whole bone)' : PLAN.bone === 'radius' ? 'Anatomical axes (midpoints of the shaft)' : 'Anatomical axis (midpoints of the shaft)') : k === 'plan' ? (st.plan2D === 'S' ? 'Sagittal plane' : 'Frontal plane') : k === 'ghost' && PLAN.reel ? 'Bone before deformity (transparent)' : t;
    const col = c.startsWith('--') ? `var(${c})` : c;
    return h('div', {}, h('i', { class: forme || '', style: { background: col, color: col } }), txt);
  }));
  L.hidden = !keys.length;
}
function renderContext() {
  if (!PLAN) { $('#ctx').replaceChildren(); return; }
  const v = PLAN.validation, st = ETAPES[S.step], nomOs = NOM_OS[PLAN.bone];
  let pills;
  if (PLAN.reel) {
    const R = PLAN.reel;
    pills = [
      h('span', { class: 'glass pill' }, `${nomOs}, ${NOM_COTE[R.cote] || R.cote}${R.miroir ? ' (mirrored)' : ''} · ${nomSerie(R.serie)}`),
      st.torsion ? h('span', { class: 'glass pill' }, `torsion τ ${deg(S.tor.tau, 0)} · rotation on the table ρ ${deg(S.tor.rho, 0)}`)
        : h('span', { class: 'glass pill' }, PLAN.D ? `test: ${PLAN.frontal} ${deg(PLAN.thetaF, 0)}${PLAN.sagittal === 'none' ? '' : ` + ${PLAN.sagittal} ${deg(PLAN.thetaS, 0)}`} · true θ ${deg(v.thetaVrai)}` : `θ between the axes ${deg(PLAN.theta)}`),
      st.torsion ? null : h('span', { class: `glass pill ${PLAN.anomalies.length ? 'bad' : 'ok'}` }, PLAN.anomalies.length ? `${PLAN.anomalies.length} angle${PLAN.anomalies.length > 1 ? 's' : ''} outside the norms` : 'angles within the norms'),
    ];
  } else {
    const comp = `${PLAN.frontal} ${deg(PLAN.thetaF, 0)}${PLAN.sagittal === 'none' ? '' : ` + ${PLAN.sagittal} ${deg(PLAN.thetaS, 0)}`}`;
    pills = [
      st.torsion
        ? h('span', { class: 'glass pill' }, `healthy ${nomOs.toLowerCase()} · torsion τ ${deg(S.tor.tau, 0)} · rotation on the table ρ ${deg(S.tor.rho, 0)}`)
        : h('span', { class: 'glass pill' }, `right ${nomOs.toLowerCase()} · ${comp} · true θ ${deg(v.thetaVrai)}`),
      st.torsion ? null : h('span', { class: 'glass pill' }, `apex at ${fr(PLAN.niveau * 100, 0)} % (${mm(v.niveauApex, 0)})`),
    ];
  }
  // neighbouring bones (ulna, fibula, patella, fabellae): hidden by default, a box shows them (they are still taken into account)
  const noms = [...PLAN.meshes.filter((n) => n !== PLAN.bone), ...Object.keys(PLAN.voisins || {}).filter((n) => DATA.bones[n])];
  if (noms.length) {
    const NOMS = { fibula: 'the fibula', ulna: 'the ulna', patella: 'the patella', fabellae: 'the fabellae' };
    pills.push(h('label', { class: 'glass pill case-voisin', title: 'Neighbouring bone: taken into account by the planning (blade, guide, pins) even when hidden' },
      h('input', { type: 'checkbox', checked: S.voisins, onchange: (e) => { S.voisins = e.target.checked; refresh(); } }),
      ` Show ${noms.map((n) => NOMS[n] || n).join(' and ')}`));
  }
  $('#ctx').replaceChildren(...pills.filter(Boolean));
}
function renderTimeline() {
  const st = ETAPES[S.step];
  $('#timeline').hidden = !st.anime || !PLAN || !PLAN.osteoPossible;
  if ($('#timeline').hidden) return;
  $('#sim-progress').value = Math.round(S.progress * 1000);
  $('#sim-pct').textContent = `${Math.round(S.progress * 100)} %`;
  const lab = S.kind === 'fermeture' ? ['Removed wedge', 'Closing', 'Realigned axes'] : ['Saw cut', 'Opening', 'Realigned axes'];
  $('#tl-steps').replaceChildren(...lab.map((t) => h('span', {}, t)));
  $('#ico-play').hidden = S.playing; $('#ico-pause').hidden = !S.playing;
  $('#sim-play').setAttribute('aria-label', S.playing ? 'Pause' : 'Play the correction');
}

// ------------------------------------------------------------ navigation --
function allerA(i, cadrer = true) {
  if (!PLAN) return;
  i = clamp(i, 0, ETAPES.length - 1);
  const change = i !== S.step;
  S.step = i;
  S.playing = false;
  if (change) S.ghost = !!ETAPES[i].fantome;
  if (ETAPES[i].anime && change) S.progress = 0;
  refresh();
  if (cadrer) setView(ETAPES[i].vue);
}
function choisirCas(id) {
  if (S.cas === id) return;
  const ancienOs = casCourant().bone;
  S.cas = casDe(id).id; S.progress = 0; S.playing = false;
  S.preset = '';                                          // manual choice: no more preset
  replan();
  renderCases();
  renderAdjust();
  refresh();
  if (casCourant().bone !== ancienOs || ETAPES[S.step].vue.dir === 'aca') setView(ETAPES[S.step].vue);
}

// ------------------------------------------------------------ camera --
let orthoR = 120, tween = null, currentDir = 'iso';
// direction of the camera (from the target) and top of the screen
const DIRS = {
  cc: { d: [0, 0, -1] },                       // craniocaudal: from cranial, medial on the right
  ml: { d: [1, 0, 0] },                        // mediolateral: from lateral, cranial on the right
  iso: { d: [0.62, 0.26, -0.74] },             // craniolateral 3/4
  haut: { d: [0.5, 0.62, -0.6] },              // 3/4 from above, proximal (readable transverse plane)
  ax: { d: [0, 1, 0], up: [0, 0, -1] },        // axial: from proximal, cranial at the top
};
function dirVue(dir) {
  if (dir === 'aca') {                         // along the ACA, from the cranial side: the true angle θ is visible
    const n = PLAN.bis.n;
    return { d: n[2] <= 0 ? n : V.neg(n) };
  }
  if (dir === 'face') {                        // three-quarter view from the bearing face of the guide: guides seen from above
    const O = PLAN.osteo[S.kind];
    if (O) return { d: V.norm(V.add(V.mul(O.face, 0.8), V.mul(V.norm(V.cross([0, 1, 0], O.face)), 0.45))) };
    return DIRS.iso;
  }
  return DIRS[dir];
}
function setView(spec, animate = true) {
  if (!PLAN) return;
  if (spec.focus === 'cora' && !PLAN.coraDansOs) spec = { ...spec, focus: 'os' };   // no CORA inside the bone: the bone is framed
  currentDir = spec.dir;
  for (const b of $$('[data-view]')) b.setAttribute('aria-pressed', String(b.dataset.view === spec.dir));
  const w = viewportEl.clientWidth || 1, hpx = viewportEl.clientHeight || 1, a = w / hpx;
  // space really free: below the badges at the top (≈ 56 px) and above the navigation at the bottom
  const bas = ($('.ov-bc').offsetHeight || 60) + 24, haut = 56;
  const libre = Math.max(120, hpx - bas - haut);
  const D = dirVue(spec.dir);
  const d = new THREE.Vector3(...D.d).normalize();
  const up = new THREE.Vector3(...(D.up || [0, 1, 0]));
  const right = new THREE.Vector3().crossVectors(up, d).normalize(), upS = new THREE.Vector3().crossVectors(d, right).normalize();
  let center, halfH, halfW;
  if (spec.focus === 'cora') {
    center = new THREE.Vector3(...PLAN.coraC);
    // segmented bone: the distances are at the scale of the bone (the model measures ≈ 200 mm)
    halfH = halfW = spec.r * (PLAN.reel ? PLAN.validation.longueurOs / 200 : 1);
  } else {
    const { lo, hi } = PLAN.box;
    center = new THREE.Vector3((lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2);
    const size = new THREE.Vector3(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]);
    const ext = (ax) => 0.5 * (Math.abs(ax.x) * size.x + Math.abs(ax.y) * size.y + Math.abs(ax.z) * size.z);
    halfH = ext(upS) + 14; halfW = ext(right) + 40;     // margin for the side labels
    if (spec.dir === 'ax') { halfH = ext(upS) + 18; halfW = ext(right) + 18; }
  }
  const r = Math.max(halfH * hpx / libre, halfW / a);
  // shifts the target to centre the bone in the free zone
  const shift = ((bas - haut) / 2) * (2 * r / hpx);
  const target = center.clone().addScaledVector(upS, -shift);
  const to = { pos: target.clone().addScaledVector(d, 800), target, up: upS.clone(), r };
  demanderImage();
  if (!animate) { applyCam(to); return; }
  tween = { t0: performance.now(), dur: 750, from: { pos: camera.position.clone(), target: controls.target.clone(), up: camera.up.clone(), r: orthoR / camera.zoom }, to };
}
function applyCam(c) {
  camera.position.copy(c.pos); camera.up.copy(c.up); camera.lookAt(c.target);
  controls.target.copy(c.target);
  orthoR = c.r; camera.zoom = 1;
  updateOrtho();
}
function stepTween(now) {
  const k = clamp((now - tween.t0) / tween.dur, 0, 1);
  const e = k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
  const { from, to } = tween;
  applyCam({ pos: from.pos.clone().lerp(to.pos, e), target: from.target.clone().lerp(to.target, e), up: from.up.clone().lerp(to.up, e).normalize(), r: from.r + (to.r - from.r) * e });
  if (k >= 1) tween = null;
}
function updateOrtho() {
  const w = viewportEl.clientWidth || 1, hpx = viewportEl.clientHeight || 1, a = w / hpx;
  Object.assign(camera, { left: -orthoR * a, right: orthoR * a, top: orthoR, bottom: -orthoR });
  camera.updateProjectionMatrix();
}
function resize() {
  const w = viewportEl.clientWidth, hpx = viewportEl.clientHeight;
  if (!w || !hpx) return;
  renderer.setSize(w, hpx, false);
  labelRenderer.setSize(w, hpx);
  updateOrtho();
  for (const m of lineMats) m.resolution.set(w, hpx);
  demanderImage();
}

// ------------------------------------------------------------ animation --
let lastT = performance.now(), lastUI = 0;
function majCorrection(force) {
  const e = applyCorrection(PLAN, S.kind, S.progress);
  const now = performance.now();
  if (force || now - lastUI > 90) {
    lastUI = now;
    renderTimeline();
    const live = $('#live-angle'), pins = $('#live-pins');
    if (live) live.textContent = deg(PLAN.theta * (1 - e), 1);
    if (pins && PLAN.osteo[S.kind]) pins.textContent = deg(PLAN.osteo[S.kind].angleBroches * (1 - e), 1);
  }
}
// Rendering ON DEMAND: an image only when something changes (camera, view transition, animation of the
// correction, refresh(), interaction, message of the home page), instead of 60 images per second all the time;
// at rest, the 3D and its labels cost nothing (graphics processor, fan, battery).
let imageDemandee = false;
function demanderImage() {
  if (imageDemandee) return;
  imageDemandee = true;
  requestAnimationFrame(animate);
}
function animate(t) {
  imageDemandee = false;
  const dt = Math.min(0.05, (t - lastT) / 1000);
  lastT = t;
  if (tween) stepTween(t);
  controls.update();                            // triggers “change” (hence another image) as long as the view moves
  if (S.playing && PLAN && PLAN.osteoPossible && ETAPES[S.step].anime) {
    S.progress = Math.min(1, S.progress + dt / 4.5);       // complete correction in 4.5 s
    if (S.progress >= 1) S.playing = false;
    majCorrection(!S.playing);
  }
  placeLights();
  renderer.render(scene, camera);
  labelRenderer.render(scene, camera);
  if (tween || S.playing) demanderImage();
}
function togglePlay() {
  if (!PLAN || !PLAN.osteoPossible || !ETAPES[S.step].anime) return;
  if (S.progress >= 1) S.progress = 0;
  S.playing = !S.playing;
  renderTimeline();
  demanderImage();
}

// ------------------------------------------------------------ theme --
function appliquerTheme(theme) {
  if (theme) document.documentElement.dataset.theme = theme; else delete document.documentElement.dataset.theme;
  $('meta[name="color-scheme"]').content = theme || 'light dark';
  readColors(); refresh();
}
function toggleTheme() {
  const sysLight = matchMedia('(prefers-color-scheme: light)').matches;
  const next = isLight() ? 'dark' : 'light';
  const pinned = (next === 'light') === sysLight ? null : next;     // back to the system setting if identical
  try { if (pinned) localStorage.setItem('cora3d-simple-theme', pinned); else localStorage.removeItem('cora3d-simple-theme'); } catch (e) { /* storage not available */ }
  appliquerTheme(pinned);
}

// ------------------------------------------------------------ help --
function renderHelp() {
  const b = $('#help-body');
  if (b.childElementCount) return;
  const li = (html) => h('li', { html });
  b.append(
    h('h3', {}, 'What the application does'),
    h('p', {}, 'Two sources, same method. “Segmented bone (CT)”: the femur, tibia or radius segmented on the CT (tab 1 of CT-CORA3D), with its anatomical landmarks placed automatically; it can be analysed as is or given a test deformity. “Synthetic bone (model)”: a synthetic bone (right femur, tibia, radius or humerus, procedural model calibrated on the literature) on which a known deformity is imposed (varus or valgus, alone or combined with a procurvatum or a recurvatum).'),
    h('p', {}, 'The planning with the CORA method of Paley is then followed step by step in both views, then in 3D, up to the prescription of the cutting guide. A last step explains why the torsion is measured in 3D.'),
    h('h3', {}, 'The method in short'),
    h('ol', {},
      li('Front view then side view: joint orientation lines (JOL) and joint angles.'),
      li('Axis of each segment, built from its JOLs with the <b>normal</b> orientation: healthy bone (opposite limb) or published normal values.'),
      li('CORA of each view: components F (frontal) and S (sagittal). Same levels = a single oblique angulation.'),
      li('In 3D: <b>true angle θ</b> (tan²θ = tan²F + tan²S), deformity plane (φ), bisector plane, <b>oblique ACA</b> (orientation ψ).'),
      li('<b>Rule 1</b>: osteotomy at the CORA, closing wedge (concave hinge, 2 cuts ⊥ to the axes) or opening wedge (convex hinge, 1 cut along the bisector). Same angle θ in both cases.'),
      li('Correction (with derotation if the torsion is outside the normal range), check in both planes, then prescription: slots, hinge, 4 reduction pins (2 per fragment), parallel after correction.'),
      li('<b>Printable guides</b> (step 14, CT-CORA3D application): cutting guide moulded on the bone (two halves joined by breakable bridges) and reduction guide, built and checked by <code>etape7_guide.py</code>; STL files to download.')),
    h('h3', {}, 'Surgical strategy (“2 · Strategy and guide” panel)'),
    h('ul', {},
      li('<b>Clinical presets</b>: ready-to-use deformities, with their context and their reference.'),
      li('<b>Where the guide is placed</b>: the blade always enters from the side opposite to the hinge (convex face for closing, concave for opening); the guide is placed on this face, within a usual approach. If this is impossible within 60°, the wedge is declared not possible through a usual approach and the other one is recommended.'),
      li('<b>Opening or closing</b>: “Auto” follows the recommendation (★), decided by the first criterion that separates them: access, hinge kept, rule 1, wedge thick enough, opening ≤ 40 % of the width, then stability.'),
      li('<b>Level of the cut (z)</b>: Paley rule 1 by default (cut at the CORA); the slider moves the cutting plane along the bone (rule 2: computed translation). <b>Depth of the hinge (y)</b>: 2 mm inside the cortex by default (bone bridge that bends); deeper, complete osteotomy.'),
      li('<b>Biological constraints</b> at the level of the cut: cartilage, tibial tuberosity, epicondyles, room for the fixation, healing, structures of the approach.'),
      li('<b>Generic guide</b>: adjustable design dimensions (“Generic guide: dimensions” panel); the others derive from the bone. Step 14: 3D guide and <b>2D plans</b> (generic and dimensioned).')),
    h('h3', {}, 'Segmented bone: landmarks and references'),
    h('ul', {},
      li('The CORA tab takes the complete bone detected in the series of tab 1: femur, tibia or radius (the bones cut by the field of the scanner are ignored). If there are several (both limbs), choose the bone to plan.'),
      li('<b>Radius</b> (front leg): proximal anatomical axis (midpoints of the shaft at 20 and 40 %), distal axis built from the carpal surface with the normal angles LDRA and CdDRA of the breed (Kwon 2022), minus the normal curvature (Duncan 2022); the ulna is cut at the same level; the torsion is corrected towards 3.6° (Kroner 2017).'),
      li('The landmarks (eminence, plateaus, cochlea, malleoli; femoral head, condyles, trochlea…) are placed by <code>etape6_reperes.py</code>: frame of the bone, side recognised from the anatomy (a left limb is processed mirrored, as a right one).'),
      li('<b>Normal values</b>: only published values: work of the Vezzoni team (by default, completed by the literature), literature, or values by breed (Tomlinson 2007, Wilke 2002 for the Greyhound); always corrected by the definition offset of the automatic landmarks.'),
      li('<b>Bone before deformity</b> (with a test deformity): the undeformed real bone plays the role of the opposite limb; the method must find exactly the imposed deformity.')),
    h('h3', {}, 'Conventions'),
    h('ul', {},
      li('Right limb (a left one is mirrored). Frame of the bone: X lateral, Y proximal, Z caudal (mm).'),
      li('<b>Varus</b>: distal segment deviated medially. <b>Valgus</b>: laterally. <b>Procurvatum</b>: cranial apex (distal part pointing caudally). <b>Recurvatum</b>: caudal apex.'),
      li('Front view (CrCd): from cranial, medial on the right. Side view (ML): from lateral, cranial on the right. Axial view (Ax): from proximal.'),
      li('“Abnormal” = more than 2 published standard deviations from the reference.')),
    h('h3', {}, 'Controls'),
    h('ul', {},
      li('<b>← →</b>: previous / next step · <b>Space</b>: play the correction (step 12).'),
      li('Click and drag: rotate · wheel: zoom · right-click and drag: move · framing button: back to the view of the step.')),
    h('h3', {}, 'References'),
    h('ul', {}, Object.keys(REFS).map((k) => h('li', {}, srcLink(k)))),
    h('h3', {}, 'Limitations'),
    h('p', {}, 'Rigid bone, a single apex (as CORA 3D), soft tissues not modelled; no dome osteotomy; femur: distal deformities only (apex between 62 and 82 % of the length; coxa vara or valga and anteversion of the neck: other method, out of scope). Synthetic bone: exact landmarks. Segmented bone: automatic landmarks (≈ 1 mm for the robust landmarks on the bone of the model; the sagittal angles, measured on joint lines of 20 to 30 mm, are sensitive to a few degrees; femoral anteversion indicative). Guides: research prototypes, not clinically validated (print test pieces to adjust the clearances).'),
  );
}

// ------------------------------------------------------------ events --
function wire() {
  $('#prev').addEventListener('click', () => allerA(S.step - 1));
  $('#next').addEventListener('click', () => allerA(S.step + 1));
  for (const b of $$('[data-view]')) b.addEventListener('click', () => setView({ ...ETAPES[S.step].vue, dir: b.dataset.view, focus: b.dataset.view === 'ax' ? 'os' : ETAPES[S.step].vue.focus }));
  $('#v-step').addEventListener('click', () => setView(ETAPES[S.step].vue));
  $('#v-ghost').addEventListener('click', () => { S.ghost = !S.ghost; refresh(); });
  $('#btn-theme').addEventListener('click', toggleTheme);
  $('#btn-help').addEventListener('click', () => { renderHelp(); $('#dlg-help').showModal(); });
  for (const b of $$('#source button')) b.addEventListener('click', () => choisirSource(b.dataset.source));
  const dlg = $('#dlg-help');
  dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); });
  $('[data-close]', dlg).addEventListener('click', () => dlg.close());
  $('#sim-play').addEventListener('click', togglePlay);
  $('#sim-progress').addEventListener('input', (e) => { if (!PLAN?.osteoPossible) return; S.progress = +e.target.value / 1000; S.playing = false; majCorrection(true); });
  window.addEventListener('keydown', (e) => {
    if (e.target.closest('input, textarea, select, dialog') || e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === 'ArrowRight' || e.key === 'PageDown') { e.preventDefault(); allerA(S.step + 1); }
    else if (e.key === 'ArrowLeft' || e.key === 'PageUp') { e.preventDefault(); allerA(S.step - 1); }
    else if (e.key === ' ' && ETAPES[S.step].anime && !e.target.closest('button')) { e.preventDefault(); togglePlay(); }
  });
  new ResizeObserver(() => resize()).observe(viewportEl);
  controls.addEventListener('change', demanderImage);
  // safety net of the rendering on demand: any interaction or answer may change the scene → one image
  for (const ev of ['pointerdown', 'pointerup', 'wheel', 'keydown', 'input', 'change', 'click']) document.addEventListener(ev, demanderImage, { capture: true, passive: true });
  matchMedia('(prefers-color-scheme: light)').addEventListener('change', () => { readColors(); refresh(); });
  // messages of the two-tab page (CT-CORA3D)
  window.addEventListener('message', (e) => {
    demanderImage();
    const m = e.data || {};
    if (m.type === 'theme') appliquerTheme(m.theme);
    else if (m.type === 'ouvrir-os' && m.serie && m.os) ouvrirOs(m.serie, m.os);
    else if (m.type === 'actualiser') actualiserCas(true);                     // a segmentation has just finished
    else if (m.type === 'visible') {                                           // the CORA tab becomes visible again
      resize(); if (PLAN) setView(ETAPES[S.step].vue, false);
      if (S.reel.serveur && S.guide.etat !== 'calcul') actualiserCas(true);     // follows the series of tab 1
    }
  });
}

async function init() {
  const prog = (f, txt) => { $('#loading-bar').style.width = `${Math.round(f * 100)}%`; if (txt) $('#loading-text').textContent = txt; };
  try {
    if (INTEGRE) document.body.classList.add('integre');
    DATA_F = await loadBones(prog);
    // the core also receives the cartilage map (joint zones to be avoided by the cuts and the pins)
    MODEL_F = { meta: DATA_F.meta, bones: Object.fromEntries(Object.entries(DATA_F.bones).map(([k, b]) => [k, { pos: b.pos, idx: b.idx, cart: b.cart }])) };
    GABARIT = gabaritFemur(MODEL_F);
    MODEL = MODEL_F; DATA = DATA_F;
    prog(0.8, 'Building the scene…');
    await new Promise((r) => setTimeout(r, 0));
    readColors();
    initGroups();
    wire();
    resize();
    // source at start-up: segmented bone if the server offers one, otherwise synthetic bone
    let pref = null;
    try { pref = localStorage.getItem('ct-cora3d-source'); } catch (e) { /* nothing */ }
    await actualiserCas(false);
    const cas = S.reel.cas;
    if (S.reel.serveur && pref !== 'fictif' && cas?.cible) { prog(0.9, 'Loading the detected bone…'); await ouvrirOs(cas.serie, cas.cible, false); }
    else { S.source = 'fictif'; replan(); }
    renderSource();
    renderCases();
    renderAdjust();
    renderGuideParams();
    refresh();
    if (PLAN) setView(ETAPES[0].vue, false);
    $('#loading').classList.add('done');
    demanderImage();
  } catch (err) {
    console.error(err);
    $('#loading-text').textContent = `The 3D view could not start: ${err.message}. Check that WebGL is enabled and that the browser is up to date (recent Chrome, Edge, Safari or Firefox).`;
  }
}
// diagnostic handle in the console of the browser
window.CORA3D = { S, get PLAN() { return PLAN; }, get TORS() { return TORS; }, allerA, choisirCas, choisirSource, ouvrirOs, setView, camera, controls, construireGuide, replanUI, appliquerPreset };
init();
