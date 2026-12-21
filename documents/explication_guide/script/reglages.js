/* ---------- explorateur des 31 réglages du guide ----------
   Trois coupes réelles du fémur du kit (distance signée à l'os calculée par Python) : en travers au niveau de P2 (A),
   de côté avant correction (B, guide de coupe), de côté après correction (C, guide de réduction, plaque, vis). Le
   navigateur y refait les opérations de champ de l'étape 7 (coque, tours, manchons, unions lisses, contraintes, parties
   fines, fentes, trous), avec les réglages des curseurs. Les positions des broches suivent la règle de placement
   préférée ; les valeurs exactes du kit sont celles de Python. */
function initReglages() {
 const cv = $("cr");
 if (!cv) return;
 const g = cv.getContext("2d");
 const W = cv.width, H = cv.height, HS = Math.round(H * 0.6);
 const RAD = Math.PI / 180, AMB = "#f5c451";
 const D = M.dimensions, PK = D.parametres, LB = M.long.B, LC = M.long.C, CP = M.coupe;
 const LARG = D.fentes[0].largeur_os_mm, EBK = D.ecart_broches_mm.proximal;
 const COL = {fond: [23, 35, 58], iso: [44, 61, 92], os: [232, 220, 196], cart: [222, 150, 186], guide: [62, 146, 214],
  ret: [229, 87, 76], fin: [240, 160, 75], vois: [176, 164, 130], lim: [245, 196, 81]};

 /* ---------- les réglages (mêmes noms, symboles et bornes que l'application) ---------- */
 const PARAMS = [
  ["Coque", "j", "j", "Jeu entre l'os et la coque", 0.1, 1, 0.05, "mm", PK.jeu_mm, 0.3, "A",
   "Espace laissé entre l'os et la face intérieure du guide. Il absorbe les erreurs de segmentation et d'impression : trop petit, le guide ne se pose pas ; trop grand, il flotte."],
  ["Coque", "e", "e", "Épaisseur de la coque", 1.5, 6, 0.5, "mm", PK.epaisseur_coque_mm, 3, "A",
   "Épaisseur de la coque qui épouse l'os. Plus épaisse, elle est plus rigide mais plus haute au-dessus de l'os."],
  ["Coque", "al", "α", "Demi-ouverture de la coque autour de la face d'appui", 30, 120, 5, "°", PK.secteur_deg, 75, "A",
   "La coque couvre ±α autour de la face d'appui (le côté de l'abord chirurgical). Plus large, le guide tient mieux en rotation ; au-delà de 90°, elle passerait sous l'os et la contre-dépouille la coupe."],
  ["Coque", "m", "m", "Coque au-delà des broches extrêmes", 3, 25, 1, "mm", PK.marge_mm, 8, "B",
   "La coque dépasse de m la broche la plus éloignée de la coupe, de chaque côté. Plus longue, meilleure assise mais incision plus grande. Elle s'arrête toujours à 10 mm des bouts articulaires."],
  ["Coque", "de", "δ", "Dépouille (pose et retrait sans contre-dépouille)", 1, 15, 1, "°", PK.depouille_deg, 5, "A",
   "Le guide se pose en translation, le long de la face d'appui. Sous la partie la plus large de l'os, la matière est interdite : la limite (pointillés) s'évase de δ pour que le guide sorte sans accrocher."],
  ["Coque", "r", "r", "Rayon des congés", 0, 2, 0.1, "mm", PK.conge_mm, 0.8, "A",
   "Arrondi entre la coque, les tours et les manchons (union adoucie smin). Il supprime les angles vifs, où l'impression se fissure."],
  ["Coque", "emin", "e<sub>min</sub>", "Épaisseur minimale imprimable", 0.6, 3, 0.1, "mm", PK.epaisseur_min_mm, 1.2, "A",
   "Toute partie plus fine que emin est supprimée (ouverture morphologique, en orange). Ce sont surtout les lèvres en biseau au bord de la coque, qui casseraient à l'impression."],
  ["Fentes et manchons", "g", "g", "Hauteur de guidage au-dessus de la coque (tours, manchons)", 4, 25, 1, "mm", PK.guidage_mm, 10, "B",
   "Hauteur des tours de fente et des manchons au-dessus de la coque. Plus haut, la lame et les broches sont mieux tenues : la lame ne peut s'incliner que de atan(js / g)."],
  ["Fentes et manchons", "p", "p", "Paroi des tours et des manchons", 1.2, 4, 0.1, "mm", PK.paroi_mm, 2, "B",
   "Épaisseur des parois autour de la fente et autour des trous de broche."],
  ["Fentes et manchons", "s", "s", "Épaisseur de la lame de scie", 0.3, 1.5, 0.05, "mm", PK.lame_mm, 0.6, "B2",
   "Épaisseur de la lame de la scie oscillante (en gris dans la fente). La fente est un peu plus large : s + js."],
  ["Fentes et manchons", "js", "j<sub>s</sub>", "Jeu de la fente", 0.05, 0.6, 0.05, "mm", PK.jeu_fente_mm, 0.2, "B2",
   "Ajouté à la lame : assez pour qu'elle glisse, pas trop pour qu'elle ne s'incline pas. À calibrer avec des coupons imprimés."],
  ["Fentes et manchons", "ob", "Ø<sub>b</sub>", "Diamètre des broches", 1, 3.2, 0.1, "mm", PK.broche_mm, 1.6, "B",
   "Broches de Kirschner qui fixent chaque moitié du guide à l'os. Le kit imprimé utilise 3 mm : des broches de 1,6 mm imprimées casseraient."],
  ["Fentes et manchons", "jb", "j<sub>b</sub>", "Jeu du manchon", 0.05, 0.6, 0.05, "mm", PK.jeu_broche_mm, 0.2, "B",
   "Ajouté au diamètre de la broche pour percer le manchon : trou = Øb + jb."],
  ["Fentes et manchons", "hp", "h<sub>p</sub>", "Hauteur des ponts sécables", 2, 10, 0.5, "mm", PK.pont_mm, 5, "B2",
   "Les deux moitiés restent reliées par deux ponts, aux deux bouts de la fente de séparation, en haut de la tour (hachurés : ils sont devant et derrière ce plan). On les coupe à la pince après la coupe de l'os."],
  ["Fentes et manchons", "c", "c", "Chanfreins d'entrée (fentes, manchons)", 0, 1.5, 0.1, "mm", PK.chanfrein_mm, 0.5, "B2",
   "Entrée évasée à 45° des fentes et des manchons : la lame et la broche s'engagent sans accrocher."],
  ["Broches (planification)", "me", "", "Entraxe des broches : automatique ou imposé", 0, 1, 1, "", 0, 0, "B",
   "Automatique : l'application essaie eb, 10, 8 et 6,5 mm et garde le placement de plus petit coût ergonomique. Imposé : exactement eb, pour les deux paires."],
  ["Broches (planification)", "eb", "e<sub>b</sub>", "Entraxe des deux broches d'un fragment", 6.5, 20, 0.5, "mm", EBK, 10, "B",
   "Distance entre les deux broches d'un même fragment, la même pour les deux paires. Plus grande, le fragment tient mieux en rotation, mais le guide s'allonge."],
  ["Broches (planification)", "kd", "k<sub>d</sub>", "Distance préférée entre la broche et la coupe (× largeur de l'os)", 0.5, 3, 0.1, "×", 1.2, 1.2, "B",
   "La 1re broche est placée à kd fois la largeur de l'os de la coupe. Plus près, le pont d'os entre le trou et le trait s'amincit (risque de fissure) ; plus loin, le guide et l'incision s'allongent."],
  ["Voisins et cartilage", "jv", "j<sub>v</sub>", "Distance minimale aux os voisins", 0.5, 4, 0.5, "mm", PK.jeu_voisin_mm, 1, "A",
   "Aucune partie des guides à moins de jv d'un os voisin (fibula, rotule, fabelles). Le fémur du kit n'en a pas à cet endroit : la vue en travers montre un os voisin d'exemple."],
  ["Voisins et cartilage", "mc", "m<sub>c</sub>", "Écart supplémentaire de la coque au cartilage", 0.5, 5, 0.5, "mm", PK.marge_cartilage_mm, 1, "B3",
   "La coque ne se pose jamais sur le cartilage articulaire (en rose : celui du vrai scanner) : elle s'arrête à j + e + mc de ses points. La ligne jaune montre cette limite."],
  ["Guide de réduction", "er", "e<sub>r</sub>", "Distance de la barre à l'os", 2, 15, 0.5, "mm", PK.reduction_ecart_mm, 4, "C",
   "La barre qui relie les 4 manchons passe à er au-dessus du point le plus haut de l'os corrigé sous elle : place pour les tissus mous."],
  ["Guide de réduction", "lr", "l<sub>r</sub>", "Longueur des manchons", 6, 25, 1, "mm", PK.reduction_manchon_mm, 12, "C",
   "Longueur de guidage des manchons au-dessus de l'os (au moins 6 diamètres de broche) : les 4 broches restent parallèles."],
  ["Guide de réduction", "tb", "t<sub>b</sub>", "Épaisseur de la barre", 3, 12, 0.5, "mm", PK.reduction_barre_mm, 6, "C",
   "Épaisseur de la barre : c'est elle qui donne sa rigidité au guide de réduction."],
  ["Plaque (posée guide de réduction en place)", "Lp", "L<sub>p</sub>", "Zone de la plaque : longueur (0 = aucune zone)", 0, 160, 2, "mm", 0, 0, "C",
   "Option. Zone réservée à la plaque sur la face d'appui, centrée sur le trait. Les broches restent hors de la zone et la barre passe au-dessus : la plaque se glisse dessous et se visse, guide de réduction en place."],
  ["Plaque (posée guide de réduction en place)", "lp", "l<sub>p</sub>", "Zone de la plaque : largeur", 4, 16, 0.5, "mm", 8, 8, "C",
   "Largeur de la plaque, visible dans la vue de dessus."],
  ["Plaque (posée guide de réduction en place)", "ep", "e<sub>p</sub>", "Zone de la plaque : épaisseur au-dessus de l'os", 1.5, 8, 0.5, "mm", 4, 4, "C",
   "Épaisseur réservée au-dessus du point le plus haut de l'os sous la plaque. La barre passe au moins jv plus haut."],
  ["Vis de la plaque (option)", "nv", "n<sub>v</sub>", "Nombre de vis de chaque côté du trait (0 = non prises en compte)", 0, 8, 1, "", 0, 0, "C",
   "Option. Les vis prévues par le chirurgien, perpendiculaires à l'os. Chaque broche doit garder au moins mv d'os avec chaque vis, où que soit posée la plaque autour de l'os."],
  ["Vis de la plaque (option)", "pv", "p<sub>v</sub>", "Distance entre deux vis voisines", 4, 40, 0.5, "mm", 12, 12, "C",
   "Entraxe des trous de la plaque. En automatique, l'application essaie aussi un entraxe de broches égal à pv ou 2 pv : chaque broche tombe alors entre deux vis."],
  ["Vis de la plaque (option)", "cv", "c<sub>v</sub>", "Distance entre les deux vis qui encadrent le trait", 4, 80, 0.5, "mm", 12, 12, "C",
   "Espace central de la plaque : la 1re vis de chaque côté est à cv / 2 du trait."],
  ["Vis de la plaque (option)", "ov", "Ø<sub>v</sub>", "Diamètre des vis", 1.5, 5, 0.1, "mm", 2.7, 2.7, "C",
   "Diamètre des vis de la plaque."],
  ["Vis de la plaque (option)", "mv", "m<sub>v</sub>", "Os minimal entre une broche et une vis", 0.5, 5, 0.5, "mm", 1.5, 1.5, "C",
   "Os à garder entre le trou d'une broche et celui d'une vis. En rouge : une broche trop proche, que l'application déplacerait (au milieu entre deux vis)."],
 ].map(([gr, k, s, n, min, max, pas, u, kit, app, v, a]) => ({gr, k, s, n, min, max, pas, u, kit, app, v, a}));
 const PAR = Object.fromEntries(PARAMS.map((p) => [p.k, p]));
 const S = {};
 const dec = (p) => p.pas < 0.1 ? 2 : p.pas < 1 ? 1 : 0;
 const fv = (k) => { const p = PAR[k]; return k === "me" ? (S.me ? "imposé" : "automatique") : fr(S[k], dec(p)) + (p.u ? (p.u === "°" ? "°" : " " + p.u) : ""); };
 const f1 = (x, n = 1) => fr(x, n);
 let vue = "A", actif = "j", voisin = false;

 /* ---------- champs et profils ---------- */
 const i16 = (o, n) => new Int16Array(BUF, o, n);
 const SRC = {
  A: {arr: i16(CP.o, CP.n[0] * CP.n[1]), x0: CP.q1[0], y0: CP.q0[0], px: (CP.q1[1] - CP.q1[0]) / (CP.n[1] - 1), py: (CP.q0[1] - CP.q0[0]) / (CP.n[0] - 1), nx: CP.n[1], ny: CP.n[0]},
  B: {arr: i16(LB.o, LB.nx * LB.ny), x0: LB.x0, y0: LB.y0, px: LB.pas, py: LB.pas, nx: LB.nx, ny: LB.ny},
  C: {arr: i16(LC.o, LC.nx * LC.ny), x0: LC.x0, y0: LC.y0, px: LC.pas, py: LC.pas, nx: LC.nx, ny: LC.ny},
 };
 const CART = LB.o_cartilage != null ? {...SRC.B, arr: i16(LB.o_cartilage, LB.nx * LB.ny)} : null;
 const bil = (s, x, y) => ech(s.arr, s.ny, s.nx, (y - s.y0) / s.py, (x - s.x0) / s.px);
 function profil(s) {                     /* haut et bas de l'os, colonne par colonne (verticale = face d'appui) */
  const top = new Float32Array(s.nx).fill(NaN), bas = new Float32Array(s.nx).fill(NaN), a = s.arr, n = s.nx;
  for (let ix = 0; ix < n; ix++) {
   for (let iy = s.ny - 2; iy >= 0; iy--) if (a[iy * n + ix] < 0) { const v0 = a[iy * n + ix], v1 = a[(iy + 1) * n + ix]; top[ix] = s.y0 + (iy + v0 / (v0 - v1)) * s.py; break; }
   for (let iy = 1; iy < s.ny; iy++) if (a[iy * n + ix] < 0) { const v0 = a[iy * n + ix], v1 = a[(iy - 1) * n + ix]; bas[ix] = s.y0 + (iy - v0 / (v0 - v1)) * s.py; break; }
  }
  const ix = (x) => Math.min(n - 1, Math.max(0, Math.round((x - s.x0) / s.px)));
  return {
   haut: (x) => top[ix(x)], bas: (x) => bas[ix(x)],
   centre: (x) => 0.5 * (top[ix(x)] + bas[ix(x)]),
   hautMax: (xa, xb) => { let m = -1e9; for (let i = ix(xa); i <= ix(xb); i++) if (top[i] > m) m = top[i]; return m; },
   basMin: (xa, xb) => { let m = 1e9; for (let i = ix(xa); i <= ix(xb); i++) if (bas[i] < m) m = bas[i]; return m; },
  };
 }
 const PB = profil(SRC.B), PC = profil(SRC.C);
 const nrm = (v) => { const l = Math.hypot(v[0], v[1]); return [v[0] / l, v[1] / l]; };
 const dot = (a, b) => a[0] * b[0] + a[1] * b[1];

 /* coupe A : centre de l'os, broche P2, os voisin d'exemple (à 72° de la face d'appui, 2,5 mm de l'os) */
 const cbA = (() => { const s = SRC.A; let x = 0, y = 0, n = 0; for (let iy = 0; iy < s.ny; iy++) for (let ix = 0; ix < s.nx; ix++) if (s.arr[iy * s.nx + ix] < 0) { x += s.x0 + ix * s.px; y += s.y0 + iy * s.py; n++; } return [x / n, y / n]; })();
 const VOIS = (() => { const dir = [Math.sin(72 * RAD), Math.cos(72 * RAD)]; let t = 0; while (bil(SRC.A, cbA[0] + t * dir[0], cbA[1] + t * dir[1]) < 0 && t < 40) t += 0.05; const rv = 4; return {c: [cbA[0] + (t + 2.5 + rv) * dir[0], cbA[1] + (t + 2.5 + rv) * dir[1]], r: rv}; })();
 const dVois = (x, y) => Math.hypot(x - VOIS.c[0], y - VOIS.c[1]) - VOIS.r;

 /* ---------- fenêtres, échantillonnage, contre-dépouille, parties fines ---------- */
 function cadre(x0, x1, y0, y1, Wp, Hp, oy = 0) {
  const s = Math.max((x1 - x0) / Wp, (y1 - y0) / Hp), cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  return {s, X0: cx - s * Wp / 2, Y1: cy + s * Hp / 2, Wp, Hp, oy};
 }
 const mise = (f, Wp, Hp) => ({s: f.s * f.Wp / Wp, X0: f.X0, Y1: f.Y1, Wp, Hp, oy: f.oy});   /* même fenêtre, autre résolution */
 const PX = (f, x) => (x - f.X0) / f.s, PY = (f, y) => f.oy + (f.Y1 - y) / f.s;
 const P = (f, q) => [PX(f, q[0]), PY(f, q[1])];
 const CACHE = new Map();
 function echantillon(src, f, cle) {
  const k = cle + [f.s, f.X0, f.Y1, f.Wp, f.Hp].map((v) => v.toFixed(5)).join();
  let r = CACHE.get(k);
  if (r) return r;
  r = new Float32Array(f.Wp * f.Hp);
  const xa = src.x0, xb = src.x0 + (src.nx - 1) * src.px, ya = src.y0, yb = src.y0 + (src.ny - 1) * src.py;
  for (let jj = 0; jj < f.Hp; jj++) {
   const y = f.Y1 - (jj + 0.5) * f.s;
   for (let i = 0; i < f.Wp; i++) { const x = f.X0 + (i + 0.5) * f.s; r[jj * f.Wp + i] = x < xa || x > xb || y < ya || y > yb ? NaN : bil(src, x, y); }
  }
  if (CACHE.size > 16) CACHE.clear();
  CACHE.set(k, r);
  return r;
 }
 function ombre(f, obst, dir, J, del) {   /* carte de hauteur le long de dir, calotte J puis cône de dépouille (rayon 2 mm) */
  const {Wp, Hp, s} = f, pe = [-dir[1], dir[0]];
  let w0 = Infinity, w1 = -Infinity;
  for (const x of [f.X0, f.X0 + Wp * s]) for (const y of [f.Y1 - Hp * s, f.Y1]) { const w = x * pe[0] + y * pe[1]; w0 = Math.min(w0, w); w1 = Math.max(w1, w); }
  const nb = Math.ceil((w1 - w0) / s) + 2, top = new Float32Array(nb).fill(-1e9);
  for (let jj = 0; jj < Hp; jj++) {
   const y = f.Y1 - (jj + 0.5) * s;
   for (let i = 0; i < Wp; i++) if (obst[jj * Wp + i]) { const x = f.X0 + (i + 0.5) * s, b = Math.round((x * pe[0] + y * pe[1] - w0) / s), h = x * dir[0] + y * dir[1]; if (h > top[b]) top[b] = h; }
  }
  const r = Math.ceil(2 / s), Hd = new Float32Array(nb).fill(-1e9), tn = Math.tan(del);
  for (let b = 0; b < nb; b++) for (let db = -r; db <= r; db++) {
   const bb = b + db; if (bb < 0 || bb >= nb || top[bb] < -1e8) continue;
   const dd = Math.abs(db) * s, sx = dd <= J ? Math.sqrt(J * J - dd * dd) : -(dd - J) / tn;
   if (top[bb] + sx > Hd[b]) Hd[b] = top[bb] + sx;
  }
  const out = new Float32Array(Wp * Hp);
  for (let jj = 0; jj < Hp; jj++) {
   const y = f.Y1 - (jj + 0.5) * s;
   for (let i = 0; i < Wp; i++) { const x = f.X0 + (i + 0.5) * s, b = Math.round((x * pe[0] + y * pe[1] - w0) / s); out[jj * Wp + i] = Hd[b] > -1e8 ? Hd[b] - (x * dir[0] + y * dir[1]) : -1e9; }
  }
  return {G: out, Hd, w0, nb, pe, dir};
 }
 function dt1(f, n, d, v, z) {            /* transformée de distance 1D (Felzenszwalb), distances au carré */
  let k = 0; v[0] = 0; z[0] = -1e30; z[1] = 1e30;
  for (let q = 1; q < n; q++) {
   let s = ((f[q] + q * q) - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
   while (s <= z[k]) { k--; s = ((f[q] + q * q) - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]); }
   k++; v[k] = q; z[k] = s; z[k + 1] = 1e30;
  }
  k = 0;
  for (let q = 0; q < n; q++) { while (z[k + 1] < q) k++; d[q] = (q - v[k]) * (q - v[k]) + f[v[k]]; }
 }
 function edt(feat, Wp, Hp) {             /* distance (au carré, en pixels) au pixel marqué le plus proche */
  const n = Math.max(Wp, Hp), f = new Float64Array(n), d = new Float64Array(n), v = new Int32Array(n), z = new Float64Array(n + 1);
  const out = new Float32Array(Wp * Hp);
  for (let x = 0; x < Wp; x++) { for (let y = 0; y < Hp; y++) f[y] = feat[y * Wp + x] ? 0 : 1e10; dt1(f, Hp, d, v, z); for (let y = 0; y < Hp; y++) out[y * Wp + x] = d[y]; }
  for (let y = 0; y < Hp; y++) { for (let x = 0; x < Wp; x++) f[x] = out[y * Wp + x]; dt1(f, Wp, d, v, z); for (let x = 0; x < Wp; x++) out[y * Wp + x] = d[x]; }
  return out;
 }
 function ouverture(mask, Wp, Hp, rpx) {  /* érosion puis dilatation par un disque : ce qui reste quand on retire le trop fin */
  const N = Wp * Hp, fond = new Uint8Array(N), er = new Uint8Array(N), out = new Uint8Array(N), r2 = rpx * rpx;
  for (let i = 0; i < N; i++) fond[i] = mask[i] ? 0 : 1;
  const d1 = edt(fond, Wp, Hp);
  let n = 0;
  for (let i = 0; i < N; i++) if (mask[i] && d1[i] > r2) { er[i] = 1; n++; }
  if (!n) return out;
  const d2 = edt(er, Wp, Hp);
  for (let i = 0; i < N; i++) out[i] = mask[i] && d2[i] <= r2 ? 1 : 0;
  return out;
 }
 const boite = (x, y, c, a1, a2, h1, h2, r) => {
  const lx = (x - c[0]) * a1[0] + (y - c[1]) * a1[1], ly = (x - c[0]) * a2[0] + (y - c[1]) * a2[1];
  const qx = Math.abs(lx) - h1 + r, qy = Math.abs(ly) - h2 + r;
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
 };
 const axe = (x, y, a, o) => { const rx = x - a[0], ry = y - a[1]; return [rx * o[0] + ry * o[1], Math.abs(-rx * o[1] + ry * o[0])]; };
 const cyl = (x, y, a, o, rs, t0, t1) => { const [le, tr] = axe(x, y, a, o); return Math.max(tr - rs, t0 - le, le - t1); };
 function peindre(px, i, c, d, s) {
  if (!c) { const fr_ = d - Math.floor(d); c = fr_ < 1.3 * s ? COL.iso : COL.fond; }   /* hors des données (NaN) : fond uni */
  const k = 4 * i; px[k] = c[0]; px[k + 1] = c[1]; px[k + 2] = c[2]; px[k + 3] = 255;
 }

 /* ---------- placement des broches (règle préférée) ---------- */
 function placement() {
  const rh = (S.ob + S.jb) / 2, Rs = rh + S.p, Tt = S.s + S.js + 2 * S.p;
  const rhK = (PK.broche_mm + PK.jeu_broche_mm) / 2, RsK = rhK + PK.paroi_mm, TtK = PK.lame_mm + PK.jeu_fente_mm + 2 * PK.paroi_mm;
  const e1K = Math.max(1.2 * LARG, RsK + TtK / 2 + 3);
  let e1 = Math.max(S.kd * LARG, Rs + Tt / 2 + 3), plaque = false;
  if (S.Lp > 0) { const e0 = Math.ceil(S.Lp / 2 + Rs + 1.5); if (e0 > e1) { e1 = e0; plaque = true; } }
  const ecMin = Math.max(6.5, 2 * Rs + 0.7), eb = Math.max(S.eb, ecMin);
  return {rh, Rs, Tt, ws: S.s + S.js, e1, d1: e1 - e1K, d2: e1 - e1K + eb - EBK, eb, ecMin, plaque};
 }

 /* ---------- géométrie B : guide de coupe, de côté ---------- */
 function geoB() {
  const pl = placement(), {Rs} = pl, j = S.j, e = S.e;
  const uN = nrm(LB.u), vN = nrm(LB.vd);
  const br = LB.broches.map((b) => {
   const prox = b.fragment === "proximal", dir = prox ? [-uN[0], -uN[1]] : vN, dd = /1$/.test(b.nom) ? pl.d1 : pl.d2;
   const a = [b.a[0] + dd * dir[0], b.a[1] + dd * dir[1]];
   a[1] += PB.centre(a[0]) - PB.centre(b.a[0]);
   const nip = Math.hypot(b.o[0], b.o[1]), on = [b.o[0] / nip, b.o[1] / nip], pe = [-on[1], on[0]];
   let tos = null, tso = 0;
   for (let t = 50; t > -50; t -= 0.1) {
    const x = a[0] + t * on[0], y = a[1] + t * on[1], dc = bil(SRC.B, x, y);
    if (tos === null && Math.min(dc, bil(SRC.B, x - Rs * pe[0], y - Rs * pe[1]), bil(SRC.B, x + Rs * pe[0], y + Rs * pe[1])) < 0) tos = t;
    if (dc < 0) tso = t;
   }
   tos ??= 0;
   return {nom: b.nom, prox, a, on, nip, tos, tso, th: tos + (j + e + S.g) * nip};
  });
  const par = (n) => br.find((b) => b.nom === n);
  const Ph = par("P2"), Pb = par("D2");
  let sh = Math.max(dot(Ph.a, LB.u) - S.m, LB.bouts.u_min + M.long.distance_min_articulation_mm);
  sh = Math.min(sh, dot(Ph.a, LB.u) - Rs - 1);
  let sb = Math.min(Math.max(dot(Pb.a, LB.vd) + S.m, 0), LB.bouts.vd_max - M.long.distance_min_articulation_mm);
  sb = Math.max(sb, dot(Pb.a, LB.vd) + Rs + 1);
  const tours = LB.tours.map((t) => {
   const nn = nrm(t.n), hs = Math.hypot(t.hh[0], t.hh[1]), hn = [t.hh[0] / hs, t.hh[1] / hs];
   const htop = t.hmax + j + e + S.g, hbase = t.hc + 0.5 * (t.hmax - t.hc);
   const c = [t.p[0] + 0.5 * (hbase + htop) * hs * hn[0], t.p[1] + 0.5 * (hbase + htop) * hs * hn[1]];
   return {...t, nn, hn, hs, htop, hbase, Hp: Math.min(S.hp, htop - hbase), c, h1: pl.Tt / 2, h2: 0.5 * (htop - hbase) * hs};
  });
  const moy = (l) => [l.reduce((s, b) => s + b.a[0], 0) / l.length, l.reduce((s, b) => s + b.a[1], 0) / l.length];
  const cpe = (ax) => nrm([-ax[1] * ax[0], 1 - ax[1] * ax[1]]);      /* face d'appui (0, 1) sans sa composante le long de l'axe */
  const fp = nrm(moy(br.filter((b) => b.prox).map((b) => ({a: b.on})))), fd = nrm(moy(br.filter((b) => !b.prox).map((b) => ({a: b.on}))));
  return {...pl, br, par, sh, sb, tours, ap: moy(br.filter((b) => b.prox)), ad: moy(br.filter((b) => !b.prox)), cp: cpe(uN), cd: cpe(vN), uN, vN, fp, fd,
   Lcoque: sb - sh, n0: LB.plans[0].n, c0: LB.plans[0].c};
 }
 function fenetreB(G) {
  const xs = G.br.map((b) => b.a[0]), haut = Math.max(...G.br.map((b) => b.a[1] + b.th * b.on[1]), ...G.tours.map((t) => t.p[1] + t.htop * t.hs * t.hn[1]));
  const xa = Math.min(...xs, (G.sh - LB.u[1] * 5) / LB.u[0]) - 7, xb = Math.max(...xs, (G.sb - LB.vd[1] * 5) / LB.vd[0]) + 7;
  if (PAR[actif].v === "B2") {
   const t = G.tours, xm = t[0].p[0], ym = t[0].p[1] + t[0].htop * t[0].hs;
   return [xm - 11, xm + 11, ym - 15, ym + 4.5];
  }
  if (PAR[actif].v === "B3") return [xa, LB.x0 + LB.pas * (LB.nx - 1) - 2, PB.basMin(xa, xb) - 4, haut + 6];
  return [xa, xb, PB.basMin(xa, xb) - 3, haut + 5];
 }

 /* ---------- géométrie C : après correction ---------- */
 function geoC() {
  const pl = placement(), {Rs} = pl;
  const yt = PC.centre(LC.trait.c / LC.trait.n[0]), xt = (LC.trait.c - LC.trait.n[1] * yt) / LC.trait.n[0];
  const br = LC.broches.map((b) => {
   const prox = /^P/.test(b.nom), dd = /1$/.test(b.nom) ? pl.d1 : pl.d2, x = b.a[0] + (prox ? -dd : dd);
   return {nom: b.nom, prox, x, tos: PC.hautMax(x - Rs, x + Rs), bas: PC.bas(x)};
  });
  const xs = br.map((b) => b.x), xmin = Math.min(...xs), xmax = Math.max(...xs);
  const tbarre = PC.hautMax(xmin - Rs - S.er, xmax + Rs + S.er);
  let tb0 = tbarre + S.er, hpl = null, tpl = null;
  if (S.Lp > 0) { hpl = PC.hautMax(xt - S.Lp / 2, xt + S.Lp / 2); tpl = hpl + S.ep; tb0 = Math.max(tb0, tpl + S.jv); }
  const thb = tb0 + S.tb, ttop = Math.max(thb, Math.max(...br.map((b) => b.tos)) + S.lr);
  let vis = [], jeuMin = null;
  if (S.nv > 0) {
   for (let k = 0; k < S.nv; k++) { const d = S.cv / 2 + k * S.pv; vis.push({x: xt - d, d}, {x: xt + d, d}); }
   for (const b of br) {
    b.jv = Math.min(...vis.map((v) => Math.abs(b.x - v.x) - S.ob / 2 - S.ov / 2));
    jeuMin = jeuMin === null ? b.jv : Math.min(jeuMin, b.jv);
   }
  }
  for (const b of br) b.dansPlaque = S.Lp > 0 && Math.abs(b.x - xt) < S.Lp / 2 + Rs;
  return {...pl, br, xt, yt, xmin, xmax, tbarre, tb0, thb, ttop, hpl, tpl, vis, jeuMin};
 }
 function fenetreC(G) {
  let xa = G.xmin - G.Rs, xb = G.xmax + G.Rs;
  if (S.Lp > 0) { xa = Math.min(xa, G.xt - S.Lp / 2); xb = Math.max(xb, G.xt + S.Lp / 2); }
  for (const v of G.vis) { xa = Math.min(xa, v.x - 3); xb = Math.max(xb, v.x + 3); }
  return [xa - 10, xb + 10, PC.basMin(xa, xb) - 3, G.ttop + 12];
 }

 /* ---------- dessin ---------- */
 const off = document.createElement("canvas"), go = off.getContext("2d");
 const police = (t = 21, p = 600) => `${p} ${t}px Calibri, Carlito, system-ui, sans-serif`;
 function etiquette(x, y, txt, col = "#e8edf4", fond = "rgba(15,24,40,.86)", al = "center") {
  g.font = police(); const w = g.measureText(txt).width + 18;
  const x0 = al === "center" ? x - w / 2 : al === "left" ? x : x - w;
  const xx = Math.min(Math.max(x0, 4), W - w - 4), yy = Math.min(Math.max(y - 15, 4), H - 34);
  g.fillStyle = fond; g.beginPath(); g.roundRect(xx, yy, w, 30, 6); g.fill();
  g.fillStyle = col; g.textAlign = "left"; g.textBaseline = "middle"; g.fillText(txt, xx + 9, yy + 15.5);
 }
 function trait(a, b, col = AMB, lw = 2, pointille = null) { g.strokeStyle = col; g.lineWidth = lw; g.setLineDash(pointille || []); g.beginPath(); g.moveTo(a[0], a[1]); g.lineTo(b[0], b[1]); g.stroke(); g.setLineDash([]); }
 function fleche(p, d, col = AMB) { const s = 11, n = [-d[1], d[0]]; g.fillStyle = col; g.beginPath(); g.moveTo(p[0], p[1]); g.lineTo(p[0] - s * d[0] + 0.45 * s * n[0], p[1] - s * d[1] + 0.45 * s * n[1]); g.lineTo(p[0] - s * d[0] - 0.45 * s * n[0], p[1] - s * d[1] - 0.45 * s * n[1]); g.closePath(); g.fill(); }
 function cote(a, b, txt, decal = 0, pos = 0.5, col = AMB) {          /* a, b en pixels ; décalage perpendiculaire en pixels */
  const dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy) || 1, d = [dx / L, dy / L], n = [-d[1], d[0]];
  const A = [a[0] + n[0] * decal, a[1] + n[1] * decal], B = [b[0] + n[0] * decal, b[1] + n[1] * decal];
  if (decal) { trait(a, [A[0] + n[0] * 4 * Math.sign(decal), A[1] + n[1] * 4 * Math.sign(decal)], col, 1.2, [3, 3]); trait(b, [B[0] + n[0] * 4 * Math.sign(decal), B[1] + n[1] * 4 * Math.sign(decal)], col, 1.2, [3, 3]); }
  if (L >= 26) { trait(A, B, col); fleche(B, d, col); fleche(A, [-d[0], -d[1]], col); }
  else { trait([A[0] - d[0] * 22, A[1] - d[1] * 22], [B[0] + d[0] * 22, B[1] + d[1] * 22], col); fleche(A, d, col); fleche(B, [-d[0], -d[1]], col); }
  const m = [A[0] + (B[0] - A[0]) * pos, A[1] + (B[1] - A[1]) * pos], sg = decal < 0 ? -1 : 1;
  etiquette(m[0] + n[0] * 24 * sg, m[1] + n[1] * 24 * sg, txt, AMB);
 }
 function echelle(f, y0) {
  const cand = [0.5, 1, 2, 5, 10, 20, 50], mm = cand.find((c) => c / f.s >= 70) || 50, L = mm / f.s;
  g.fillStyle = "rgba(15,24,40,.8)"; g.beginPath(); g.roundRect(8, y0 - 36, L + 22, 48, 6); g.fill();
  trait([18, y0], [18 + L, y0], "#e8edf4", 3); trait([18, y0 - 6], [18, y0 + 6], "#e8edf4", 2); trait([18 + L, y0 - 6], [18 + L, y0 + 6], "#e8edf4", 2);
  g.font = police(19); g.fillStyle = "#e8edf4"; g.textAlign = "left"; g.textBaseline = "bottom"; g.fillText(`${fr(mm, mm < 1 ? 1 : 0)} mm`, 18, y0 - 9);
 }
 function pose(x, y0) {
  trait([x, y0 + 70], [x, y0], "#e8edf4", 2); fleche([x, y0], [0, -1], "#e8edf4");
  g.save(); g.translate(x - 12, y0 + 76); g.rotate(-Math.PI / 2); g.font = police(19); g.fillStyle = "#e8edf4"; g.textAlign = "left"; g.textBaseline = "middle"; g.fillText("pose", 0, 0); g.restore();
 }
 function tige(f, a, o, t0, t1, r, col = "#c3ccd8") {        /* broche ou lame : bande d'axe (a, o), de t0 à t1, demi-largeur r */
  const pe = [-o[1], o[0]], q = [[t0, -r], [t1, -r], [t1, r], [t0, r]].map(([t, w]) => P(f, [a[0] + t * o[0] + w * pe[0], a[1] + t * o[1] + w * pe[1]]));
  g.fillStyle = col; g.strokeStyle = "rgba(15,24,40,.7)"; g.lineWidth = 1.2; g.beginPath(); q.forEach((p, i) => i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1])); g.closePath(); g.fill(); g.stroke();
 }
 function hachures(f, pts, col = AMB) {
  const q = pts.map((p) => P(f, p));
  g.save(); g.beginPath(); q.forEach((p, i) => i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1])); g.closePath();
  g.fillStyle = "rgba(245,196,81,.18)"; g.fill(); g.strokeStyle = col; g.lineWidth = 2; g.stroke(); g.clip();
  g.strokeStyle = col; g.lineWidth = 1.4; const xs = q.map((p) => p[0]), ys = q.map((p) => p[1]);
  for (let c = Math.min(...xs) - (Math.max(...ys) - Math.min(...ys)); c < Math.max(...xs); c += 9) { g.beginPath(); g.moveTo(c, Math.max(...ys)); g.lineTo(c + (Math.max(...ys) - Math.min(...ys)), Math.min(...ys)); g.stroke(); }
  g.restore();
 }
 function image(f, rendu, brouillon) {    /* calcule l'image du champ, à demi-résolution pendant le glissé */
  const k = brouillon ? 2 : 1, fr_ = mise(f, Math.round(f.Wp / k), Math.round(f.Hp / k));
  const r = rendu(fr_);
  off.width = fr_.Wp; off.height = fr_.Hp; go.putImageData(r.img, 0, 0);
  g.imageSmoothingEnabled = true; g.drawImage(off, 0, f.oy, f.Wp, f.Hp);
  r.aire = (n) => n * fr_.s * fr_.s;
  return r;
 }

 /* ----- vue A : coupe en travers au niveau de P2 ----- */
 function geoA() {
  const pl = placement(), mc = CP.manchon, tos = mc.t1 - (PK.jeu_mm + PK.epaisseur_coque_mm + PK.guidage_mm);
  const a = [mc.p[1], mc.p[0]], o = [mc.o[1], mc.o[0]];
  let tso = tos; for (let t = tos; t > tos - 60; t -= 0.05) if (bil(SRC.A, a[0] + t * o[0], a[1] + t * o[1]) < 0) tso = t;
  return {...pl, a, o, tos, tso, t0: tos - 4, t1: tos + S.j + S.e + S.g};
 }
 function rendreA(f, G, vois) {
  const {Wp, Hp, s} = f, N = Wp * Hp, d = echantillon(SRC.A, f, "A");
  const j = S.j, e = S.e, k = S.r, A = S.al * RAD, ca = Math.cos(A), sa = Math.sin(A);
  const obst = new Uint8Array(N), Fp = new Float32Array(N), mask = new Uint8Array(N);
  for (let jj = 0; jj < Hp; jj++) for (let i = 0; i < Wp; i++) { const q = jj * Wp + i; obst[q] = d[q] < 0 || (vois && dVois(f.X0 + (i + 0.5) * s, f.Y1 - (jj + 0.5) * s) < 0) ? 1 : 0; }
  const om = ombre(f, obst, [0, 1], j, S.de * RAD);
  for (let jj = 0; jj < Hp; jj++) {
   const y = f.Y1 - (jj + 0.5) * s;
   for (let i = 0; i < Wp; i++) {
    const q = jj * Wp + i, x = f.X0 + (i + 0.5) * s, dd = d[q];
    const rx = x - cbA[0], ry = y - cbA[1], s1 = -rx * ca + ry * sa, s2 = rx * ca + ry * sa;
    let F = Math.max(dd - (j + e), A <= Math.PI / 2 ? -Math.min(s1, s2) : -Math.max(s1, s2));
    F = smin(F, cyl(x, y, G.a, G.o, G.Rs, G.t0, G.t1), k);
    let Gc = Math.max(j - dd, om.G[q]);
    if (vois) Gc = Math.max(Gc, S.jv - dVois(x, y));
    Fp[q] = F; mask[q] = Math.max(F, Gc) < 0 ? 1 : 0;
   }
  }
  const ouv = ouverture(mask, Wp, Hp, S.emin / 2 / s), img = new ImageData(Wp, Hp), px = img.data;
  let ng = 0, nr = 0, nf = 0;
  for (let jj = 0; jj < Hp; jj++) {
   const y = f.Y1 - (jj + 0.5) * s;
   for (let i = 0; i < Wp; i++) {
    const q = jj * Wp + i, x = f.X0 + (i + 0.5) * s, dd = d[q], [le, tr] = axe(x, y, G.a, G.o);
    const trou = le < G.t1 + 5 && tr < G.rh + Math.max(0, S.c - (G.t1 - le));
    let c = null;
    if (dd < 0) c = COL.os;
    else if (vois && dVois(x, y) < 0) c = COL.vois;
    else if (trou && (mask[q] || Fp[q] < 0)) c = null;
    else if (mask[q] && ouv[q]) { c = COL.guide; ng++; }
    else if (mask[q]) { c = COL.fin; nf++; }
    else if (Fp[q] < 0) { c = COL.ret; nr++; }
    peindre(px, q, c, dd, s);
   }
  }
  return {img, ng, nr, nf, om};
 }
 function dessinA(brouillon) {
  const G = geoA(), vois = voisin || actif === "jv";
  const f = cadre(CP.q1[0], CP.q1[1], CP.q0[0], CP.q0[1], W, H);
  const r = image(f, (fx) => rendreA(fx, G, vois), brouillon);
  tige(f, G.a, G.o, G.tso - 2, G.t1 + 9, S.ob / 2);
  if (vois) {
   const c = P(f, VOIS.c), rr = (VOIS.r + S.jv) / f.s;
   g.strokeStyle = actif === "jv" ? AMB : "rgba(232,237,244,.6)"; g.lineWidth = 2; g.setLineDash([7, 6]); g.beginPath(); g.arc(c[0], c[1], rr, 0, 2 * Math.PI); g.stroke(); g.setLineDash([]);
   etiquette(c[0], c[1] + VOIS.r / f.s + 30, "os voisin (exemple)");
  }
  g.font = police(22, 700); g.fillStyle = "#17233a"; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText("os", PX(f, cbA[0] + 5), PY(f, cbA[1] - 3));
  etiquette(PX(f, G.a[0]) - 150, PY(f, G.a[1] + G.t1 * G.o[1]) + 10, "manchon de P2");
  pose(W - 34, 40); echelle(f, H - 22);
  cotesA(f, G, r);
  return {G, mes: {"section du guide": fr(r.aire(r.ng), 1) + " mm²", "retirée par les contraintes": fr(r.aire(r.nr), 1) + " mm²", "trop fine (moins de emin)": fr(r.aire(r.nf), 1) + " mm²"}};
 }
 function rayonA(ang, seuils) {           /* points où d franchit chaque seuil, le long d'un rayon depuis le centre de l'os */
  const dir = [Math.sin(ang * RAD), Math.cos(ang * RAD)], out = [];
  let t = 0;
  for (const sv of seuils) { while (bil(SRC.A, cbA[0] + t * dir[0], cbA[1] + t * dir[1]) < sv && t < 60) t += 0.02; out.push([cbA[0] + t * dir[0], cbA[1] + t * dir[1]]); }
  return out;
 }
 function cotesManchon(f, a, o, rh, Rs, tTop, quoi, src) {
  const pe = [-o[1], o[0]], pt = (t, w) => P(f, [a[0] + t * o[0] + w * pe[0], a[1] + t * o[1] + w * pe[1]]);
  let tc = tTop; while (bil(src, a[0] + (tc) * o[0] + Rs * pe[0], a[1] + tc * o[1] + Rs * pe[1]) > S.j + S.e && tc > tTop - 40) tc -= 0.05;
  if (quoi === "g") cote(pt(tc, Rs), pt(tTop, Rs), `g = ${fv("g")}`, 34);
  if (quoi === "p") cote(pt(tTop - 1.5, rh), pt(tTop - 1.5, Rs), `p = ${fv("p")}`, 0, 0.5);
  if (quoi === "ob") cote(pt(tTop + 5, -S.ob / 2), pt(tTop + 5, S.ob / 2), `Øb = ${fv("ob")}`, 0);
  if (quoi === "jb") cote(pt(tTop - 4, -rh), pt(tTop - 4, rh), `trou = Øb + jb = ${f1(2 * rh, 2)} mm`, 0);
  if (quoi === "c") cote(pt(tTop, -rh - S.c), pt(tTop, rh + S.c), `entrée = ${f1(2 * rh + 2 * S.c, 1)} mm (c = ${fv("c")})`, -16);
  if (quoi === "r") { const p = pt(tc, Rs); g.strokeStyle = AMB; g.lineWidth = 2.5; g.beginPath(); g.arc(p[0], p[1], Math.max(S.r / f.s, 6), 0, 2 * Math.PI); g.stroke(); etiquette(p[0] + 90, p[1] - 30, `congé r = ${fv("r")}`, AMB); }
 }
 function cotesA(f, G, r) {
  const k = actif;
  if (k === "j" || k === "e") {
   const [p0, p1, p2] = rayonA(-38, [0, S.j, S.j + S.e]);
   if (k === "j") cote(P(f, p0), P(f, p1), `j = ${fv("j")}`, 0); else cote(P(f, p1), P(f, p2), `e = ${fv("e")}`, 0);
  } else if (k === "al") {
   const c = P(f, cbA), L = 24 / f.s;
   trait(c, [c[0], c[1] - L], "#e8edf4", 1.5, [6, 6]);
   for (const sg of [-1, 1]) trait(c, [c[0] + sg * L * Math.sin(S.al * RAD), c[1] - L * Math.cos(S.al * RAD)], AMB, 2.5, [8, 6]);
   g.strokeStyle = AMB; g.lineWidth = 2.5; g.beginPath(); g.arc(c[0], c[1], 9 / f.s, -Math.PI / 2 - S.al * RAD, -Math.PI / 2 + S.al * RAD); g.stroke();
   etiquette(c[0] + 10.5 / f.s * Math.sin(S.al * RAD / 2), c[1] - 10.5 / f.s * Math.cos(S.al * RAD / 2), `α = ${fv("al")}`, AMB);
  } else if (k === "de") {
   const om = r.om; g.strokeStyle = AMB; g.lineWidth = 2.5; g.setLineDash([8, 6]); g.beginPath(); let on = false;
   const sr = f.s * W / (r.img.width);
   for (let b = 0; b < om.nb; b++) { if (om.Hd[b] < -1e8) { on = false; continue; } const w = om.w0 + b * sr, x = -w, y = om.Hd[b]; const p = P(f, [x, y]); on ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1]); on = true; }
   g.stroke(); g.setLineDash([]);
   etiquette(W / 2, H - 60, `limite de pose : rien sous la ligne, dépouille δ = ${fv("de")}`, AMB);
  } else if (k === "emin") {
   etiquette(W / 2, 30, r.nf ? `en orange : ${fr(r.aire(r.nf), 1)} mm² plus fins que ${fv("emin")}, supprimés` : `aucune partie plus fine que ${fv("emin")} dans cette coupe`, AMB);
  } else if (k === "jv") {
   const c = VOIS.c, dir = nrm([cbA[0] - c[0], cbA[1] - c[1]]);
   cote(P(f, [c[0] + VOIS.r * dir[0], c[1] + VOIS.r * dir[1]]), P(f, [c[0] + (VOIS.r + S.jv) * dir[0], c[1] + (VOIS.r + S.jv) * dir[1]]), `jv = ${fv("jv")}`, 0);
  } else if (["g", "p", "ob", "jb", "c", "r"].includes(k)) cotesManchon(f, G.a, G.o, G.rh, G.Rs, G.t1, k, SRC.A);
 }

 /* ----- vue B : de côté, avant correction ----- */
 function rendreB(f, G) {
  const {Wp, Hp, s} = f, N = Wp * Hp, d = echantillon(SRC.B, f, "B"), dc = CART ? echantillon(CART, f, "Bc") : null;
  const j = S.j, e = S.e, k = S.r, sA = Math.sin(Math.min(S.al, 179) * RAD), mart = j + e + S.mc, rt = Math.min(k, 0.6);
  const obst = new Uint8Array(N); for (let q = 0; q < N; q++) obst[q] = d[q] < 0 ? 1 : 0;
  const del = S.de * RAD, omF = ombre(f, obst, [0, 1], j, del), omD = ombre(f, obst, G.fd, j, del);
  const omP = Math.acos(Math.min(1, G.fp[1])) > 0.5 * RAD ? ombre(f, obst, G.fp, j, del) : null;
  const Fp = new Float32Array(N), mask = new Uint8Array(N);
  const ws = G.ws;
  for (let jj = 0; jj < Hp; jj++) {
   const y = f.Y1 - (jj + 0.5) * s;
   for (let i = 0; i < Wp; i++) {
    const q = jj * Wp + i, x = f.X0 + (i + 0.5) * s, dd = d[q];
    let cq = dd - (j + e);
    if (dc && cq < 0.5) cq = Math.max(cq, mart - dc[q]);
    const qu = x * LB.u[0] + y * LB.u[1], qv = x * LB.vd[0] + y * LB.vd[1], sep = x * G.n0[0] + y * G.n0[1] - G.c0;
    const sp = -sA * ((x - G.ap[0]) * G.cp[0] + (y - G.ap[1]) * G.cp[1]), sd = -sA * ((x - G.ad[0]) * G.cd[0] + (y - G.ad[1]) * G.cd[1]);
    let F = Math.min(Math.max(cq, G.sh - qu, sep - 0.5, sp), Math.max(cq, qv - G.sb, -sep - 0.5, sd));
    for (const t of G.tours) F = smin(F, boite(x, y, t.c, t.nn, t.hn, t.h1, t.h2, rt), k);
    for (const b of G.br) F = smin(F, cyl(x, y, b.a, b.on, G.Rs, b.tos - 4 * b.nip, b.th), k);
    let Gc = Math.max(j - dd, omF.G[q]);
    Gc = Math.max(Gc, sep > 0 ? omD.G[q] : omP ? omP.G[q] : -1e9);
    if (dc) Gc = Math.max(Gc, 1.5 - dc[q]);
    Fp[q] = F; mask[q] = Math.max(F, Gc) < 0 ? 1 : 0;
   }
  }
  const ouv = ouverture(mask, Wp, Hp, S.emin / 2 / s), img = new ImageData(Wp, Hp), px = img.data;
  let nf = 0;
  for (let jj = 0; jj < Hp; jj++) {
   const y = f.Y1 - (jj + 0.5) * s;
   for (let i = 0; i < Wp; i++) {
    const q = jj * Wp + i, x = f.X0 + (i + 0.5) * s, dd = d[q];
    let vide = false;
    for (const t of G.tours) {
     const ln = Math.abs((x - t.p[0]) * t.nn[0] + (y - t.p[1]) * t.nn[1]), lh = ((x - t.p[0]) * t.hn[0] + (y - t.p[1]) * t.hn[1]) / t.hs;
     if (lh > t.hmin - 5 && lh < t.htop + 1 && ln < ws / 2 + Math.max(0, S.c - (t.htop - lh))) vide = true;
    }
    for (const b of G.br) { const [le, tr] = axe(x, y, b.a, b.on); if (le < b.th + 5 && tr < G.rh + Math.max(0, S.c - (b.th - le))) vide = true; }
    let c = null;
    if (dd < 0) c = dc && dc[q] < 0.9 ? COL.cart : COL.os;
    else if (vide && (mask[q] || Fp[q] < 0)) c = null;
    else if (mask[q] && ouv[q]) c = COL.guide;
    else if (mask[q]) { c = COL.fin; nf++; }
    else if (Fp[q] < 0) c = COL.ret;
    if (actif === "mc" && dc && Math.abs(dc[q] - mart) < 1.2 * s && dd >= 0) c = COL.lim;
    peindre(px, q, c, dd, s);
   }
  }
  return {img, nf, omF};
 }
 function dessinB(brouillon) {
  const G = geoB(), [x0, x1, y0, y1] = fenetreB(G), f = cadre(x0, x1, y0, y1, W, H);
  const r = image(f, (fx) => rendreB(fx, G), brouillon);
  const zoom = PAR[actif].v === "B2";
  for (const b of G.br) tige(f, b.a, b.on, b.tso - 2.5, b.th + 9, S.ob / 2);
  if (zoom) for (const t of G.tours) tige(f, t.p, t.hn, t.h_stop * t.hs, (t.htop + 7) * t.hs, S.s / 2, "#9aa6b8");
  const t0 = G.tours[0];
  if (actif === "hp") {
   const q = (h, w) => [t0.p[0] + h * t0.hs * t0.hn[0] + w * t0.nn[0], t0.p[1] + h * t0.hs * t0.hn[1] + w * t0.nn[1]];
   hachures(f, [q(t0.htop - t0.Hp, -G.Tt / 2), q(t0.htop, -G.Tt / 2), q(t0.htop, G.Tt / 2), q(t0.htop - t0.Hp, G.Tt / 2)]);
  }
  if (!zoom) {
   const xp = (G.par("P1").a[0] + G.sh / LB.u[0]) / 2, xd = (G.par("D1").a[0] + G.sb / LB.vd[0]) / 2;
   etiquette(PX(f, xp), Math.min(PY(f, PB.bas(xp)) + 30, H - 70), "moitié proximale du guide");
   etiquette(PX(f, xd), Math.min(PY(f, PB.bas(xd)) + 30, H - 70), "moitié distale du guide");
  } else if (actif === "hp") etiquette(PX(f, t0.p[0] + (t0.htop - t0.Hp / 2) * t0.hs * t0.hn[0]) - 210, PY(f, t0.p[1] + (t0.htop - t0.Hp / 2) * t0.hs * t0.hn[1]), "pont (devant et derrière)");
  pose(W - 34, 40); echelle(f, H - 22);
  cotesB(f, G, r);
  return {G, mes: {"fente s + js": f1(G.ws, 2) + " mm", "trou / manchon": `Ø ${f1(2 * G.rh, 1)} / ${f1(2 * G.Rs, 1)} mm`, "coque le long de l'os": f1(G.Lcoque, 0) + " mm"}};
 }
 function cotesB(f, G, r) {
  const k = actif, t0 = G.tours[0], tq = (t, h, w) => P(f, [t.p[0] + h * t.hs * t.hn[0] + w * t.nn[0], t.p[1] + h * t.hs * t.hn[1] + w * t.nn[1]]);
  const P1 = G.par("P1"), P2 = G.par("P2"), D1 = G.par("D1"), D2 = G.par("D2");
  const haut = (b, t) => [b.a[0] + t * b.on[0], b.a[1] + t * b.on[1]];
  if (k === "m") {
   const yp = P2.a[1] + P2.tos + S.j + S.e + 1.5, yd = D2.a[1] + D2.tos * D2.on[1] + S.j + S.e + 1.5;
   const xp = (G.sh - LB.u[1] * yp) / LB.u[0], xd = (G.sb - LB.vd[1] * yd) / LB.vd[0];
   cote(P(f, [xp, yp]), P(f, [P2.a[0] + (yp - P2.a[1]) * P2.on[0] / P2.on[1], yp]), `m = ${fv("m")}`, -30);
   cote(P(f, [D2.a[0] + (yd - D2.a[1]) * D2.on[0] / D2.on[1], yd]), P(f, [xd, yd]), `m = ${fv("m")}`, -30);
  } else if (k === "g") {
   cotesManchon(f, P2.a, P2.on, G.rh, G.Rs, P2.th, "g", SRC.B);
   cote(tq(t0, t0.hmax + S.j + S.e, -G.Tt / 2), tq(t0, t0.htop, -G.Tt / 2), `g = ${fv("g")}`, 30);
  } else if (k === "p") {
   cotesManchon(f, P1.a, P1.on, G.rh, G.Rs, P1.th, "p", SRC.B);
   cote(tq(t0, t0.htop - 3, -G.Tt / 2), tq(t0, t0.htop - 3, -G.ws / 2), `p = ${fv("p")}`, 0);
  } else if (k === "s") {
   cote(tq(t0, t0.htop + 1.6, -S.s / 2), tq(t0, t0.htop + 1.6, S.s / 2), `s = ${fv("s")}`, 0);
  } else if (k === "js") {
   cote(tq(t0, t0.htop - 2.5, -G.ws / 2), tq(t0, t0.htop - 2.5, G.ws / 2), `fente s + js = ${f1(G.ws, 2)} mm`, 0);
  } else if (k === "c") {
   cote(tq(t0, t0.htop, -G.ws / 2 - S.c), tq(t0, t0.htop, G.ws / 2 + S.c), `entrée = s + js + 2c = ${f1(G.ws + 2 * S.c, 2)} mm`, 0, 0.5);
  } else if (k === "hp") {
   cote(tq(t0, t0.htop - t0.Hp, G.Tt / 2), tq(t0, t0.htop, G.Tt / 2), `hp = ${f1(t0.Hp, 1)} mm`, -26);
  } else if (k === "ob" || k === "jb" || k === "r") {
   cotesManchon(f, P1.a, P1.on, G.rh, G.Rs, P1.th, k, SRC.B);
  } else if (k === "eb" || k === "me") {
   const y = Math.max(P1.th, P2.th) + 6;
   cote(P(f, haut(P2, y)), P(f, haut(P1, y)), `eb = ${f1(G.eb, 1)} mm${S.me ? " (imposé)" : ""}`, -14);
   cote(P(f, haut(D1, y)), P(f, haut(D2, y)), `eb = ${f1(G.eb, 1)} mm`, -14);
  } else if (k === "kd") {
   const yb = P1.a[1] + P1.tos + 0.5, xc = (G.c0 - G.n0[1] * yb) / G.n0[0];
   cote(P(f, [P1.a[0], yb]), P(f, [xc, yb]), `1re broche à ${f1(Math.abs(xc - P1.a[0]), 1)} mm de la coupe`, -42);
  } else if (k === "mc") {
   etiquette(W / 2, 30, `ligne jaune : la coque reste à j + e + mc = ${f1(S.j + S.e + S.mc, 1)} mm du cartilage (rose)`, AMB);
  } else if (k === "de") {
   const om = r.omF, sr = f.s * W / r.img.width; g.strokeStyle = AMB; g.lineWidth = 2.5; g.setLineDash([8, 6]); g.beginPath(); let on = false;
   for (let b = 0; b < om.nb; b++) { if (om.Hd[b] < -1e8) { on = false; continue; } const p = P(f, [-(om.w0 + b * sr), om.Hd[b]]); on ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1]); on = true; }
   g.stroke(); g.setLineDash([]);
  } else if (k === "emin") {
   etiquette(W / 2, 30, r.nf ? `en orange : ${fr(r.nf * (f.s * W / r.img.width) ** 2, 1)} mm² plus fins que ${fv("emin")}` : `aucune partie plus fine que ${fv("emin")} dans ce plan`, AMB);
  }
 }

 /* ----- vue C : après correction (de côté, et vue de dessus) ----- */
 function rendreC(f, G) {
  const {Wp, Hp, s} = f, N = Wp * Hp, d = echantillon(SRC.C, f, "C"), j = S.j, k = S.r;
  const obst = new Uint8Array(N); for (let q = 0; q < N; q++) obst[q] = d[q] < 0 ? 1 : 0;
  const om = ombre(f, obst, [0, 1], j, S.de * RAD), img = new ImageData(Wp, Hp), px = img.data;
  for (let jj = 0; jj < Hp; jj++) {
   const y = f.Y1 - (jj + 0.5) * s;
   for (let i = 0; i < Wp; i++) {
    const q = jj * Wp + i, x = f.X0 + (i + 0.5) * s, dd = d[q];
    let F = Math.max(Math.max(G.xmin - x, x - G.xmax, 0) - G.Rs, G.tb0 - y, y - G.thb);
    for (const b of G.br) F = smin(F, Math.max(Math.abs(x - b.x) - G.Rs, b.tos - 5 - y, y - G.ttop), k);
    const ok = Math.max(F, j - dd, om.G[q]) < 0, trou = G.br.some((b) => Math.abs(x - b.x) < G.rh && y < G.ttop + 5);
    let c = null;
    if (dd < 0) c = COL.os;
    else if (trou && F < 0) c = null;
    else if (ok) c = COL.guide;
    else if (F < 0) c = COL.ret;
    peindre(px, q, c, dd, s);
   }
  }
  return {img};
 }
 function dessinC(brouillon) {
  const G = geoC(), [x0, x1, y0, y1] = fenetreC(G), f = cadre(x0, x1, y0, y1, W, HS);
  image(f, (fx) => rendreC(fx, G), brouillon);
  const rouge = "#ff8a80";
  if (S.Lp > 0) {
   const xa = G.xt - S.Lp / 2, xb = G.xt + S.Lp / 2, zone = [[xa, G.tpl], [xb, G.tpl]];
   for (let x = xb; x >= xa - 1e-9; x -= 0.5) zone.push([x, PC.haut(x)]);
   hachures(f, zone, "#c9a7f2");
  }
  for (const v of G.vis) tige(f, [v.x, 0], [0, 1], PC.bas(v.x) - 1, (G.tpl ?? PC.haut(v.x)) + 1, S.ov / 2, "#8fa3bf");
  for (const b of G.br) tige(f, [b.x, 0], [0, 1], b.bas - 3, G.ttop + 9, S.ob / 2, (b.jv !== undefined && b.jv < S.mv) || b.dansPlaque ? rouge : "#c3ccd8");
  const ct = P(f, [G.xt, G.yt]);
  etiquette(PX(f, (G.xmin + G.xmax) / 2), PY(f, (G.tb0 + G.thb) / 2), "guide de réduction");
  if (S.Lp > 0) etiquette(PX(f, G.xt), PY(f, (G.tpl + G.hpl) / 2) + 2, "zone de la plaque", "#e2cffa");
  trait([ct[0], PY(f, G.yt + 30)], [ct[0], PY(f, G.yt - 30)], "rgba(232,237,244,.5)", 1.5, [5, 5]);
  echelle(f, HS - 22);
  /* vue de dessus : largeur de l'os vue depuis la face d'appui, plaque, vis, broches, manchons, barre */
  const oy = HS + 8, Ht = H - oy, ft = {s: f.s, X0: f.X0, Y1: (Ht / 2) * f.s, Wp: W, Hp: Ht, oy};
  g.fillStyle = "#17233a"; g.fillRect(0, oy, W, Ht);
  trait([0, oy - 4], [W, oy - 4], "#2b3b58", 2);
  const Z = LC.dessus, nz = Z.zmin.length, pts = [];
  for (let i = 0; i < nz; i++) pts.push([LC.x0 + 0.5 * i, Z.zmax[i]]);
  for (let i = nz - 1; i >= 0; i--) pts.push([LC.x0 + 0.5 * i, Z.zmin[i]]);
  g.save(); g.beginPath(); g.rect(0, oy, W, Ht); g.clip();
  g.fillStyle = "rgb(232,220,196)"; g.beginPath(); pts.forEach((p, i) => { const q = P(ft, p); i ? g.lineTo(q[0], q[1]) : g.moveTo(q[0], q[1]); }); g.closePath(); g.fill();
  if (S.Lp > 0) { const a = P(ft, [G.xt - S.Lp / 2, S.lp / 2]), b = P(ft, [G.xt + S.Lp / 2, -S.lp / 2]); g.fillStyle = "rgba(201,167,242,.55)"; g.strokeStyle = "#c9a7f2"; g.lineWidth = 2; g.fillRect(a[0], a[1], b[0] - a[0], b[1] - a[1]); g.strokeRect(a[0], a[1], b[0] - a[0], b[1] - a[1]); }
  { const a = P(ft, [G.xmin - G.Rs, G.Rs]), b = P(ft, [G.xmax + G.Rs, -G.Rs]); g.fillStyle = "rgba(62,146,214,.55)"; g.beginPath(); g.roundRect(a[0], a[1], b[0] - a[0], b[1] - a[1], G.Rs / f.s); g.fill(); }
  const rond = (x, r, col, plein = true) => { const c = P(ft, [x, 0]); g.beginPath(); g.arc(c[0], c[1], r / f.s, 0, 2 * Math.PI); if (plein) { g.fillStyle = col; g.fill(); } else { g.strokeStyle = col; g.lineWidth = 2; g.stroke(); } };
  for (const v of G.vis) rond(v.x, S.ov / 2, "#5d7395");
  for (const b of G.br) { rond(b.x, G.Rs, "#3e92d6"); rond(b.x, S.ob / 2, (b.jv !== undefined && b.jv < S.mv) || b.dansPlaque ? rouge : "#e8edf4"); }
  g.restore();
  g.font = police(19); g.fillStyle = "#a3b0c2"; g.textAlign = "left"; g.textBaseline = "top"; g.fillText("vue de dessus (depuis la face d'appui)", 14, oy + 8);
  cotesC(f, ft, G);
  const n = G.br.filter((b) => (b.jv !== undefined && b.jv < S.mv) || b.dansPlaque).length;
  return {G, mes: {"barre au-dessus de l'os": f1(G.tb0 - G.tbarre, 1) + " mm", "hauteur des manchons": f1(G.ttop - Math.min(...G.br.map((b) => b.tos)), 1) + " mm",
   [S.nv > 0 ? "os entre broche et vis (minimum)" : "broches dans la zone de la plaque"]: S.nv > 0 ? (G.jeuMin < 0 ? `chevauchement ${f1(-G.jeuMin, 1)} mm` : f1(G.jeuMin, 1) + " mm") : String(n)}};
 }
 function cotesC(f, ft, G) {
  const k = actif, b1 = G.br.find((b) => b.nom === "P1"), b2 = G.br.find((b) => b.nom === "P2"), d1 = G.br.find((b) => b.nom === "D1"), d2 = G.br.find((b) => b.nom === "D2");
  const xm = (G.xmin + G.xmax) / 2;
  if (k === "er") { trait(P(f, [G.xmin - 6, G.tbarre]), P(f, [G.xmax + 6, G.tbarre]), AMB, 1.5, [6, 5]); cote(P(f, [xm + 4, G.tbarre]), P(f, [xm + 4, G.tb0]), `er = ${fv("er")}`, 0); }
  else if (k === "lr") cote(P(f, [b1.x + G.Rs, b1.tos]), P(f, [b1.x + G.Rs, b1.tos + S.lr]), `lr = ${fv("lr")}`, -28);
  else if (k === "tb") cote(P(f, [G.xmin - G.Rs, G.tb0]), P(f, [G.xmin - G.Rs, G.thb]), `tb = ${fv("tb")}`, 26);
  else if (k === "Lp" || k === "ep" || (k === "jv" && S.Lp > 0)) {
   if (S.Lp <= 0) etiquette(W / 2, 30, "Lp = 0 : aucune zone réservée à la plaque", AMB);
   else if (k === "Lp") cote(P(f, [G.xt - S.Lp / 2, G.tpl]), P(f, [G.xt + S.Lp / 2, G.tpl]), `Lp = ${fv("Lp")}`, -16);
   else if (k === "ep") cote(P(f, [G.xt + S.Lp / 2, G.hpl]), P(f, [G.xt + S.Lp / 2, G.tpl]), `ep = ${fv("ep")}`, -26);
   else cote(P(f, [G.xt + 2, G.tpl]), P(f, [G.xt + 2, G.tb0]), `jv = ${fv("jv")}`, -26);
  } else if (k === "lp") {
   if (S.Lp <= 0) etiquette(W / 2, 30, "Lp = 0 : aucune zone réservée à la plaque", AMB);
   else cote(P(ft, [G.xt + S.Lp / 2, -S.lp / 2]), P(ft, [G.xt + S.Lp / 2, S.lp / 2]), `lp = ${fv("lp")}`, -26);
  } else if (["nv", "pv", "cv", "ov", "mv"].includes(k)) {
   if (!G.vis.length) etiquette(W / 2, 30, "nv = 0 : vis non prises en compte", AMB);
   else {
    const v0 = G.vis.filter((v) => v.x > G.xt).sort((a, b) => a.x - b.x);
    if (k === "cv") cote(P(f, [G.xt - S.cv / 2, G.tpl ?? G.yt + 12]), P(f, [G.xt + S.cv / 2, G.tpl ?? G.yt + 12]), `cv = ${fv("cv")}`, -40);
    else if (k === "pv" && v0.length > 1) cote(P(ft, [v0[0].x, 0]), P(ft, [v0[1].x, 0]), `pv = ${fv("pv")}`, -40);
    else if (k === "ov") cote(P(ft, [v0[0].x - S.ov / 2, 0]), P(ft, [v0[0].x + S.ov / 2, 0]), `Øv = ${fv("ov")}`, 40);
    else {
     const b = G.br.reduce((m, x) => (x.jv < m.jv ? x : m)), v = G.vis.reduce((m, x) => (Math.abs(x.x - b.x) < Math.abs(m.x - b.x) ? x : m));
     const sg = Math.sign(v.x - b.x) || 1;
     cote(P(ft, [b.x + sg * S.ob / 2, 0]), P(ft, [v.x - sg * S.ov / 2, 0]), b.jv < 0 ? `la vis chevauche la broche de ${f1(-b.jv, 1)} mm` : `os ${f1(b.jv, 1)} mm (mv = ${fv("mv")})`, 40, 0.5, b.jv < S.mv ? "#ff8a80" : AMB);
    }
   }
  } else if (k === "eb" || k === "me") {
   const y = G.ttop + 5; cote(P(f, [b2.x, y]), P(f, [b1.x, y]), `eb = ${f1(G.eb, 1)} mm`, -10); cote(P(f, [d1.x, y]), P(f, [d2.x, y]), `eb = ${f1(G.eb, 1)} mm`, -10);
  } else if (k === "kd") {
   const y = b1.tos + 2; cote(P(f, [b1.x, y]), P(f, [G.xt, y]), `${f1(G.e1, 1)} mm du trait`, -40);
  } else if (["ob", "jb", "p", "r"].includes(k)) {
   const y = G.ttop - 1.5;
   if (k === "ob") cote(P(f, [b1.x - S.ob / 2, G.ttop + 4]), P(f, [b1.x + S.ob / 2, G.ttop + 4]), `Øb = ${fv("ob")}`, 0);
   if (k === "jb") cote(P(f, [b1.x - G.rh, y]), P(f, [b1.x + G.rh, y]), `trou = ${f1(2 * G.rh, 2)} mm`, 0);
   if (k === "p") cote(P(f, [b1.x + G.rh, y]), P(f, [b1.x + G.Rs, y]), `p = ${fv("p")}`, 0);
  }
 }

 /* ---------- interface ---------- */
 const liste = $("rg-liste");
 let html = "", grp = "";
 for (const p of PARAMS) {
  if (p.gr !== grp) { html += `${grp ? "</div>" : ""}<div class="grp"><h3>${p.gr}</h3>`; grp = p.gr; }
  const sym = p.s ? `<i>${p.s}</i> = ` : "";
  if (p.k === "me") html += `<div class="rg" data-k="me"><span class="nm" id="rgl-me">${p.n}</span><span class="vl"><b id="rgv-me"></b></span><div class="choix" role="radiogroup" aria-labelledby="rgl-me"><label><input type="radio" name="rg-me" value="0"> automatique</label><label><input type="radio" name="rg-me" value="1"> imposé</label></div><p class="ai">${p.a}</p></div>`;
  else html += `<div class="rg" data-k="${p.k}"><label class="nm" for="rg-${p.k}">${p.n}</label><span class="vl">${sym}<b id="rgv-${p.k}"></b></span><input type="range" id="rg-${p.k}" min="${p.min}" max="${p.max}" step="${p.pas}"><p class="ai">${p.a}</p></div>`;
 }
 liste.innerHTML = html + "</div>";
 const lignes = [...liste.querySelectorAll(".rg")];
 function ecrire() {
  for (const p of PARAMS) {
   if (p.k === "me") liste.querySelector(`input[name=rg-me][value="${S.me}"]`).checked = true;
   else $(`rg-${p.k}`).value = S[p.k];
   $(`rgv-${p.k}`).textContent = fv(p.k);
  }
 }
 const VUES = {A: dessinA, B: dessinB, B2: dessinB, B3: dessinB, C: dessinC};
 function formule(G) {
  if (!G) return "";
  const deg = Math.atan(S.js / S.g) / RAD;
  switch (actif) {
   case "j": case "e": return `Coque de ${f1(S.j, 2)} à ${f1(S.j + S.e, 2)} mm de l'os.`;
   case "al": return `La coque couvre ${f1(2 * S.al, 0)}° autour de l'os.`;
   case "m": return G.Lcoque ? `Coque de ${f1(G.Lcoque, 0)} mm le long de l'os.` : "";
   case "g": return `La lame peut s'incliner de atan(js / g) = ${f1(deg, 1)}° au plus.`;
   case "s": case "js": return `Fente = s + js = ${f1(G.ws, 2)} mm ; la lame peut s'incliner de atan(js / g) = ${f1(deg, 1)}° au plus.`;
   case "p": case "ob": case "jb": return `Trou = Øb + jb = ${f1(2 * G.rh, 2)} mm ; manchon Ø ${f1(2 * G.Rs, 1)} mm ; tour de ${f1(G.Tt, 1)} mm d'épaisseur.`;
   case "c": return `Entrée de la fente : ${f1(G.ws + 2 * S.c, 2)} mm ; entrée du trou : Ø ${f1(2 * G.rh + 2 * S.c, 2)} mm.`;
   case "hp": return G.tours ? `Ponts de ${f1(G.tours[0].Hp, 1)} mm de haut (au plus la hauteur de la tour au-dessus de l'os).` : "";
   case "eb": case "me": return `Entraxe utilisé : ${f1(G.eb, 1)} mm (minimum ${f1(G.ecMin, 1)} mm : deux manchons côte à côte).`;
   case "kd": return `Position préférée : kd × largeur = ${f1(S.kd, 1)} × ${f1(LARG, 1)} = ${f1(S.kd * LARG, 1)} mm${G.plaque ? ", repoussée au-delà de la plaque" : ""} ; décalage par rapport au kit : ${f1(G.d1, 1)} mm.`;
   case "mc": return `Limite : j + e + mc = ${f1(S.j + S.e + S.mc, 1)} mm du cartilage.`;
   case "Lp": case "lp": case "ep": return S.Lp > 0 ? `Zone de ${f1(S.Lp, 0)} × ${f1(S.lp, 1)} mm, ${f1(S.ep, 1)} mm au-dessus de l'os${G.plaque ? " ; broches repoussées au-delà de ses bouts" : ""}.` : "Pas de zone de plaque (Lp = 0).";
   case "nv": case "pv": case "cv": case "ov": case "mv": return S.nv > 0 ? `Vis à ${Array.from({length: S.nv}, (_, i) => f1(S.cv / 2 + i * S.pv, 1)).join(" ; ")} mm du trait, de chaque côté.` : "Aucune vis (nv = 0).";
   case "er": case "lr": case "tb": return G.tbarre !== undefined ? `Barre de ${f1(S.tb, 1)} mm, ${f1(G.tb0 - G.tbarre, 1)} mm au-dessus de l'os ; manchons de ${f1(S.lr, 0)} mm au-dessus de l'os.` : "";
   default: return "";
  }
 }
 function fiche(r) {
  const p = PAR[actif], mes = r.mes || {};
  $("rg-form").textContent = formule(r.G);
  $("rg-nom").innerHTML = (p.s ? `<i>${p.s}</i> ` : "") + p.n;
  $("rg-val").textContent = fv(actif);
  $("rg-aide").textContent = p.a;
  $("rg-mes").innerHTML = Object.entries(mes).map(([l, v]) => `<div><b>${v}</b><span>${l}</span></div>`).join("");
  lignes.forEach((l) => l.classList.toggle("on", l.dataset.k === actif));
  for (const b of document.querySelectorAll("#rg-onglets button")) b.setAttribute("aria-pressed", String(b.dataset.v === vue));
 }
 let attente = 0, brouillonDemande = false;
 function maj(brouillon = false) {
  brouillonDemande = brouillon;
  if (!attente) attente = requestAnimationFrame(() => {
   attente = 0;
   g.clearRect(0, 0, W, H);
   fiche(VUES[vue](brouillonDemande));
  });
 }
 function choisir(k) { actif = k; const v = PAR[k].v; vue = v.startsWith("B") ? "B" : v; }
 function regler(k, val, brouillon) {
  S[k] = val;
  if (["pv", "cv", "ov", "mv"].includes(k) && S.nv === 0) S.nv = 2;
  if (["lp", "ep"].includes(k) && S.Lp === 0) S.Lp = 40;
  choisir(k); ecrire(); maj(brouillon);
 }
 for (const l of lignes) {
  const k = l.dataset.k;
  if (k === "me") {
   for (const r of l.querySelectorAll("input")) r.addEventListener("change", () => regler("me", +r.value, false));
   l.addEventListener("pointerdown", () => { choisir("me"); maj(); });
   continue;
  }
  l.addEventListener("pointerdown", () => { if (actif !== k) { choisir(k); maj(); } });
  const inp = $(`rg-${k}`);
  inp.addEventListener("input", () => regler(k, +inp.value, true));
  inp.addEventListener("change", () => regler(k, +inp.value, false));
  inp.addEventListener("focus", () => { if (actif !== k) { choisir(k); maj(); } });
 }
 for (const b of document.querySelectorAll("#rg-onglets button")) b.addEventListener("click", () => { vue = b.dataset.v; if (PAR[actif].v[0] !== vue) actif = PARAMS.find((p) => p.v[0] === vue).k; maj(); });
 $("rg-vois").addEventListener("change", (e) => { voisin = e.target.checked; vue = "A"; maj(); });
 const valeurs = (cle) => { for (const p of PARAMS) S[p.k] = p[cle]; ecrire(); maj(); };
 $("rg-kit").addEventListener("click", () => valeurs("kit"));
 $("rg-app").addEventListener("click", () => valeurs("app"));
 valeurs("kit");
}
