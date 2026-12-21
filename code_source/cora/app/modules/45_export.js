// =============================================================================
// 45: export for the cutting guide, ZIP = prescription.json (format v2.2) + STL + instructions
// =============================================================================
// ZIP without compression (“store” method), taken from v1: no library needed.
const CRC_TABLE = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
function crc32(u8) { let c = 0xffffffff; for (let i = 0; i < u8.length; i++) c = CRC_TABLE[(c ^ u8[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }
function zipStore(files) {
  const enc = new TextEncoder();
  const chunks = [], central = [];
  let offset = 0;
  for (const f of files) {
    const name = enc.encode(f.name);
    const data = typeof f.data === 'string' ? enc.encode(f.data) : f.data;
    const crc = crc32(data);
    const lh = new DataView(new ArrayBuffer(30));
    lh.setUint32(0, 0x04034b50, true); lh.setUint16(4, 20, true); lh.setUint16(6, 0x0800, true); lh.setUint16(8, 0, true);
    lh.setUint16(10, 0, true); lh.setUint16(12, 0x21, true); lh.setUint32(14, crc, true);
    lh.setUint32(18, data.length, true); lh.setUint32(22, data.length, true); lh.setUint16(26, name.length, true); lh.setUint16(28, 0, true);
    chunks.push(new Uint8Array(lh.buffer), name, data);
    const ch = new DataView(new ArrayBuffer(46));
    ch.setUint32(0, 0x02014b50, true); ch.setUint16(4, 20, true); ch.setUint16(6, 20, true); ch.setUint16(8, 0x0800, true); ch.setUint16(10, 0, true);
    ch.setUint16(12, 0, true); ch.setUint16(14, 0x21, true); ch.setUint32(16, crc, true); ch.setUint32(20, data.length, true); ch.setUint32(24, data.length, true);
    ch.setUint16(28, name.length, true); ch.setUint16(30, 0, true); ch.setUint16(32, 0, true); ch.setUint16(34, 0, true); ch.setUint16(36, 0, true);
    ch.setUint32(38, 0, true); ch.setUint32(42, offset, true);
    central.push(new Uint8Array(ch.buffer), name);
    offset += 30 + name.length + data.length;
  }
  const cdSize = central.reduce((s, c) => s + c.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true);
  end.setUint32(12, cdSize, true); end.setUint32(16, offset, true);
  return new Blob([...chunks, ...central, new Uint8Array(end.buffer)], { type: 'application/zip' });
}
// mesh in the .bin format of the application (number of vertices, number of triangles, float32, uint32): keeps the order
// of the vertices (the cartilage map, one value per vertex, refers to it; an STL read back merges and reorders the vertices)
function binMaillage(pos, idx) {
  const nv = pos.length / 3, nf = idx.length / 3;
  const out = new Uint8Array(8 + 12 * nv + 12 * nf);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, nv, true); dv.setUint32(4, nf, true);
  new Float32Array(out.buffer, 8, 3 * nv).set(pos);
  new Uint32Array(out.buffer, 8 + 12 * nv, 3 * nf).set(idx);
  return out;
}
function telecharger(nom, blob) {
  const url = URL.createObjectURL(blob);
  const a = h('a', { href: url, download: nom });
  document.body.append(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(url); a.remove(); }, 2000);
}

function lisezMoiExport(P, kind, presc, voisins = [], cartilage = false) {
  const O = P.osteo[kind], R = P.reel, fos = nomFichierOs(P);
  const cas = R
    ? `Segmented ${NOM_OS[P.bone].toLowerCase()} (series ${R.serie}, ${NOM_COTE[R.cote] || R.cote} limb${R.miroir ? ', mirrored to be processed as a right one' : ''})` +
      (P.D ? `, test deformity: ${P.cas.titre.toLowerCase()} (F ${fr(P.thetaF, 0)}°, S ${fr(P.thetaS, 0)}°)` : ', analysed as is')
    : `${P.cas.titre} (synthetic model)`;
  const lignes = [
    `${R ? 'CT-CORA3D' : 'CORA 3D'}: export for the cutting guide (PMD2, ECAM)`,
    '',
    `Case       : ${cas}, ${kindNom[kind]}`,
    `Reference  : ${nomRef(P)}`,
    `Deformity  : F = ${fr(Math.abs(P.Fm), 2)}° (${P.typeF}), S = ${fr(Math.abs(P.Sm), 2)}° (${P.typeS}), true angle θ = ${fr(P.theta, 2)}°, plane at φ = ${fr(P.phi, 1)}° from the frontal plane`,
    `Hinge      : ${sens3(kind === 'fermeture' ? P.bis.ccv : P.bis.c)} cortex, orientation ψ = ${fr(P.psi, 1)}° (0° = craniocaudal)`,
    `Cut        : ${O.plans.length} slot(s), depth ${fr(O.D, 1)} mm, ${kind === 'fermeture' ? 'wedge base' : 'opening'} ${fr(O.base, 2)} mm`,
    `Torsion    : ${Math.abs(O.derotation) >= DEROTATION_MIN ? `derotation of ${fr(O.derotation, 1)}° (${fr(P.torsion.avant, 1)}° -> ${fr(O.torsionApres, 1)}°)` : `not corrected (${fr(P.torsion.avant, 1)}°)`}`,
    `Pins       : ${(O.brochesReduction || O.broches).length} × Ø ${fr(INSTRUMENT.broche)} mm (two per fragment), ${fr(O.angleBroches, 2)}° between the fragments (all parallel after correction)`,
    `Strategy   : ${nomDirection(O.face)} bearing face${O.abordNonUsuel ? ' (unusual approach)' : ` (${O.abord} approach)`}, hinge at ${fr(O.h, 1)} mm, cut ${Math.abs(O.z) < 0.5 ? 'at the CORA (rule 1)' : `${fr(O.z, 0)} mm from the CORA (rule ${O.regle})`}`,
  ];
  if (R && !P.D && !P.anomalies.length) lignes.push('', 'WARNING: the joint angles of this bone are within the norms; no correction is indicated. This export illustrates the method, without any surgical indication.');
  lignes.push('',
    'Files',
    `  prescription.json        contract part 1 -> part 2 (format v2.2: derotation and 4 reduction pins)`,
    `  ${fos.padEnd(24)} planned bone (mm; X lateral, Y proximal, Z caudal${R && R.miroir ? '; left limb mirrored' : ''})`,
    `  ${(P.bone + '_planifie.bin').padEnd(24)} same bone, format of the application (vertex order kept): input of etape7_guide.py`,
    `  ${P.bone}_corrige_prevu.stl   bone after the simulated correction (visual check)`);
  for (const n of voisins) lignes.push(`  ${('voisin_' + n + '.stl').padEnd(24)} neighbouring bone as planned (${n}): the guide and the pins avoid it`);
  if (cartilage) lignes.push(`  ${('cartilage_' + P.bone + '.u8').padEnd(24)} joint cartilage: 1 byte per vertex of ${P.bone}_planifie.bin (255 = cartilage)`);
  if (R) lignes.push(`  cora_${R.nom || P.bone}.json${' '.repeat(Math.max(1, 13 - (R.nom || P.bone).length))}automatic landmarks (landmark computation), in the frame of the bone and in the frame of the scanner`);
  lignes.push('',
    'Building the printable guides: “Build the 3D guides” button of step 14 in CT-CORA3D, or on the command',
    'line (from the PMD2 folder, after unzipping into <folder>):',
    `  macOS   : .venv/bin/python CT-CORA3D/code_source/etape7_guide.py --prescription <folder>/prescription.json --os <folder>/${P.bone}_planifie.bin${voisins.map((n) => ` --voisin ${n}=<folder>/voisin_${n}.stl`).join('')}${cartilage ? ` --cartilage <folder>/cartilage_${P.bone}.u8` : ''} --sortie <folder>`,
    `  Windows : .venv\\Scripts\\python CT-CORA3D\\code_source\\etape7_guide.py --prescription <folder>\\prescription.json --os <folder>\\${P.bone}_planifie.bin${voisins.map((n) => ` --voisin ${n}=<folder>\\voisin_${n}.stl`).join('')}${cartilage ? ` --cartilage <folder>\\cartilage_${P.bone}.u8` : ''} --sortie <folder>`,
    '(without the --voisin and --cartilage options, the guide would ignore the neighbouring bones and the cartilage).',
    'Result: guide_coupe.stl (cutting guide, to be printed in one piece: two halves joined by breakable bridges),',
    'guide_reduction.stl (reduction guide), os_corrige.stl (corrected bone), guide.json (checks and operating procedure), guide.png, 2D plans.');
  if (R) {
    lignes.push('',
      'Going back to the scanner coordinates (to overlay the guide on the CT, for example in 3D Slicer):',
      '  prescription.json > os_segmente > repere_scanner > os_vers_scanner is the 4 × 4 matrix: p_scanner = M · (x, y, z, 1).',
      R.miroir ? '  Its determinant is −1 (left limb mirrored): after the transformation, reverse the vertex order of each triangle.' : '  Its determinant is +1: a simple rotation + translation.',
      '  Example (Python, trimesh): m = trimesh.load("guide.stl"); m.apply_transform(M); m.export("guide_scanner.stl")',
      '  (trimesh corrects the orientation of the triangles itself when the determinant is negative).');
  }
  lignes.push('', `Generated on ${new Date().toLocaleString('en-GB')}, schema ${presc.schema_version}.`, '');
  return lignes.join('\r\n');
}

function exporterGuide(P, kind) {
  const msg = $('#export-msg');
  try {
    const presc = prescription(P, kind, { parametresGuide: S.guideParams });
    const fos = nomFichierOs(P);
    const files = [{ name: 'prescription.json', data: JSON.stringify(presc, null, 2) }];
    const parts = P.meshes.map((n) => ({ pos: P.pos[n], idx: MODEL.bones[n].idx }));
    files.push({ name: fos, data: stlBinary(parts.slice(0, 1), `${P.bone} ${P.reel ? 'CT-CORA3D' : 'CORA3D'}`) });
    buildFragments(P, kind);
    if (FRAG.raw) {
      const T = transformCorrection(P.osteo[kind], kind, 1), d = FRAG.raw.dist;   // like the display (saw kerf included)
      const posD = new Float32Array(d.pos.length);
      for (let i = 0; i < d.pos.length; i += 3) { const q = RT.apply(T, [d.pos[i], d.pos[i + 1], d.pos[i + 2]]); posD[i] = q[0]; posD[i + 1] = q[1]; posD[i + 2] = q[2]; }
      files.push({ name: `${P.bone}_corrige_prevu.stl`, data: stlBinary([{ pos: FRAG.raw.prox.pos, idx: FRAG.raw.prox.tri }, { pos: posD, idx: d.tri }], `${P.bone} corrige`) });
    }
    if (P.reel) files.push({ name: `cora_${P.reel.nom || P.bone}.json`, data: JSON.stringify(P.reel, null, 1) });
    // planned bone in .bin format, neighbouring bones and cartilage: etape7_guide.py on the command line then builds the
    // same guide as the application (it avoids the fibula, the patella and the fabellae and does not rest on the cartilage)
    files.push({ name: `${P.bone}_planifie.bin`, data: binMaillage(P.pos[P.bone], MODEL.bones[P.bone].idx) });
    const voisins = { ...Object.fromEntries(P.meshes.filter((n) => n !== P.bone).map((n) => [n, P.pos[n]])), ...(P.voisins || {}) };
    const nomsVoisins = Object.keys(voisins).filter((n) => MODEL.bones[n]);
    for (const n of nomsVoisins) files.push({ name: `voisin_${n}.stl`, data: stlBinary([{ pos: voisins[n], idx: MODEL.bones[n].idx }], `${n} (voisin)`) });
    if (P.articulaire) files.push({ name: `cartilage_${P.bone}.u8`, data: Uint8Array.from(P.articulaire, (x) => (x ? 255 : 0)) });
    files.push({ name: 'README.txt', data: lisezMoiExport(P, kind, presc, nomsVoisins, !!P.articulaire) });
    const nom = P.reel
      ? `CT-CORA3D_${P.reel.serie}_${P.reel.nom || P.bone}${P.D ? '_test-' + P.cas.id.split('-').slice(1).join('-') : ''}_${kind}.zip`
      : `CORA3D_${P.cas.id}_${kind}.zip`;
    telecharger(nom, zipStore(files));
    if (msg) msg.textContent = `File “${nom}” saved in the downloads folder.`;
  } catch (err) {
    console.error(err);
    if (msg) msg.textContent = `Export impossible: ${err.message}`;
  }
}
