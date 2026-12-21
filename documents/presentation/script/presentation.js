// Présentation orale CT-CORA3D (15 min : 10 min de diapositives, 5 min de démonstration de l'application).
// Sortie : ../CT-CORA3D_presentation.pptx
// Images 3D : lancer d'abord rendus.py (images/rendus/ et calques.json).
// Modules : pptxgenjs, jszip, react, react-dom, react-icons, sharp (npm install pptxgenjs react react-dom react-icons sharp),
// puis : NODE_PATH=<dossier>/node_modules node presentation.js <chemin/apply_theme.js>
const fs = require("fs");
const path = require("path");
const pptxgen = require("pptxgenjs");
const JSZip = require("jszip");
const React = require("react");
const ReactDOMServer = require("react-dom/server");
const sharp = require("sharp");
const fa = require("react-icons/fa");

const ICI = __dirname;
const IMG = (n) => path.join(ICI, "..", "images", n);
const REN = (n) => path.join(ICI, "..", "images", "rendus", n);
const SORTIE = path.join(ICI, "..", "CT-CORA3D_presentation.pptx");
const APPLY_THEME = process.argv[2];
const CALQUES = JSON.parse(fs.readFileSync(REN("calques.json"), "utf8"));

const THEME = {
  name: "CT-CORA3D",
  headFontFace: "Cambria",
  bodyFontFace: "Calibri",
  colors: {
    dk1: "17233A",     // nuit : fonds sombres, titres sur fond clair
    lt1: "FFFFFF",
    dk2: "4A5A70",     // texte secondaire sur fond clair
    lt2: "EEF2F6",     // cartes sur fond clair
    accent1: "3E92D6", // bleu du guide de coupe
    accent2: "43B57F", // vert du guide de réduction
    accent3: "E5574C", // rouge du coin
    accent4: "E8DCC4", // ivoire de l'os
    accent5: "9FB0C6", // ardoise claire : texte secondaire sur fond sombre
    accent6: "F2B84B", // ambre : axes, choix du chirurgien
    hlink: "3E92D6",
    folHlink: "4A5A70",
  },
};
const HEX = THEME.colors;
const CARTE_SOMBRE = "22314D";   // carte sur fond sombre (hex : utilisé seulement pour des remplissages)

async function icone(Composant, couleur) {
  const svg = ReactDOMServer.renderToStaticMarkup(React.createElement(Composant, { color: "#" + couleur, size: 256 }));
  const png = await sharp(Buffer.from(svg)).resize(256, 256).png().toBuffer();
  return "image/png;base64," + png.toString("base64");
}

async function taille(fichier) {
  const m = await sharp(fichier).metadata();
  return { l: m.width, h: m.height };
}

// image centrée dans une boîte, proportions gardées
async function placer(slide, fichier, x, y, w, h, nom, alt) {
  const t = await taille(fichier);
  const k = Math.min(w / t.l, h / t.h);
  const iw = t.l * k, ih = t.h * k;
  const b = { x: x + (w - iw) / 2, y: y + (h - ih) / 2, w: iw, h: ih };
  slide.addImage({ path: fichier, ...b, objectName: nom, altText: alt || nom });
  return b;
}

// ---------------------------------------------------------------- séquence 3D (vue le long de l'axe de correction)
const SEQ = CALQUES.sequence;
const CADRE = SEQ.cadre_mm;
const SEQ_Y0 = 0.3, SEQ_H = 6.85;
const K_SEQ = SEQ_H / (CADRE.y1 - CADRE.y0);           // pouces par mm
const SEQ_X0 = 0.55;
// position d'un calque sur la diapositive ; décalage (dx, dy) en mm dans le plan de la vue (y vers le haut)
function boiteCalque(nom, dx = 0, dy = 0, k = K_SEQ, x0 = SEQ_X0, y0 = SEQ_Y0) {
  const L = SEQ.calques[nom];
  return { x: x0 + (L.x_mm + dx - CADRE.x0) * k, y: y0 + (CADRE.y1 - L.y_haut_mm - dy) * k, w: L.w_mm * k, h: L.h_mm * k };
}

async function main() {
  const pres = new pptxgen();
  pres.layout = "LAYOUT_WIDE";                      // 13,33 × 7,5 pouces
  pres.theme = { headFontFace: THEME.headFontFace, bodyFontFace: THEME.bodyFontFace };
  pres.title = "CT-CORA3D : du scanner au guide chirurgical";
  pres.author = "Dorian Verstappen, Imane Bikass, Mohamed-Amine Ahmidouch";
  pres.company = "ECAM Bruxelles";
  const C = pres.SchemeColor;
  const SH = pres.shapes;

  const PIED = "CT-CORA3D · PMD2 · ECAM Bruxelles 2026-2027";

  // ------------------------------------------------------------------ dispositions (layouts)
  pres.defineSlideMaster({
    title: "TITRE",
    background: { color: HEX.dk1 },
    objects: [
      { placeholder: { options: { name: "title", type: "title", x: 0.8, y: 1.2, w: 7.6, h: 1.5, fontSize: 66, bold: true, color: C.background1, valign: "bottom", align: "left", margin: 0 }, text: "" } },
      { placeholder: { options: { name: "sous_titre", type: "body", x: 0.8, y: 2.95, w: 7.4, h: 1.5, fontSize: 24, color: C.accent4, valign: "top", align: "left", margin: 0 }, text: "" } },
      { placeholder: { options: { name: "auteurs", type: "body", x: 0.8, y: 4.75, w: 7.6, h: 1.0, fontSize: 16, color: C.accent5, valign: "top", align: "left", margin: 0 }, text: "" } },
    ],
  });
  pres.defineSlideMaster({
    title: "CLAIR",
    background: { color: HEX.lt1 },
    objects: [
      { placeholder: { options: { name: "title", type: "title", x: 0.6, y: 0.35, w: 12.1, h: 0.85, fontSize: 30, bold: true, color: C.text1, valign: "middle", align: "left", margin: 0 }, text: "" } },
      { text: { text: PIED, options: { x: 0.6, y: 7.05, w: 8, h: 0.3, fontSize: 10, color: C.text2, margin: 0 } } },
    ],
    slideNumber: { x: 12.2, y: 7.05, w: 0.5, h: 0.3, fontSize: 10, color: HEX.dk2, align: "right" },
  });
  pres.defineSlideMaster({
    title: "SOMBRE",
    background: { color: HEX.dk1 },
    objects: [
      { placeholder: { options: { name: "title", type: "title", x: 0.6, y: 0.35, w: 12.1, h: 0.85, fontSize: 30, bold: true, color: C.background1, valign: "middle", align: "left", margin: 0 }, text: "" } },
      { text: { text: PIED, options: { x: 0.6, y: 7.05, w: 8, h: 0.3, fontSize: 10, color: C.accent5, margin: 0 } } },
    ],
    slideNumber: { x: 12.2, y: 7.05, w: 0.5, h: 0.3, fontSize: 10, color: HEX.accent5, align: "right" },
  });
  pres.defineSlideMaster({          // pleine page sombre, sans titre : accroche et séquence 3D
    title: "SCENE",
    background: { color: HEX.dk1 },
    objects: [],
    slideNumber: { x: 12.2, y: 7.05, w: 0.5, h: 0.3, fontSize: 10, color: HEX.accent5, align: "right" },
  });

  // ------------------------------------------------------------------ petits éléments répétés
  const carte = (s, x, y, w, h, nom, couleur = C.background2) =>
    s.addShape(SH.ROUNDED_RECTANGLE, { x, y, w, h, rectRadius: 0.12, fill: { color: couleur }, line: { color: couleur, width: 0 }, objectName: nom });
  const carteSombre = (s, x, y, w, h, nom) =>
    s.addShape(SH.ROUNDED_RECTANGLE, { x, y, w, h, rectRadius: 0.12, fill: { color: CARTE_SOMBRE }, line: { color: CARTE_SOMBRE, width: 0 }, objectName: nom });
  const pastille = (s, x, y, d, couleur, nom) =>
    s.addShape(SH.OVAL, { x, y, w: d, h: d, fill: { color: couleur }, line: { color: couleur, width: 0 }, objectName: nom });
  const numero = (s, x, y, n, couleur = C.accent1, d = 0.55, nom = `numéro ${n}`, taillePolice = 18) => {
    pastille(s, x, y, d, couleur, nom);
    s.addText(String(n), { x, y, w: d, h: d, align: "center", valign: "middle", fontSize: taillePolice, bold: true, color: C.background1, margin: 0, isTextBox: true, objectName: nom + " (chiffre)" });
  };
  const rondIcone = (s, x, y, d, couleur, img, nom) => {
    pastille(s, x, y, d, couleur, nom);
    const m = d * 0.25;
    s.addImage({ data: img, x: x + m, y: y + m, w: d - 2 * m, h: d - 2 * m, objectName: nom + " (icône)", altText: nom });
  };
  // titre en gras + texte, dans une même zone
  const bloc = (s, x, y, w, h, titre, texte, nom, tailleTexte = 15, couleurs = [C.text1, C.text2]) =>
    s.addText([
      { text: titre, options: { bold: true, fontSize: tailleTexte + 3, color: couleurs[0], breakLine: true } },
      { text: texte, options: { fontSize: tailleTexte, color: couleurs[1] } },
    ], { x, y, w, h, valign: "top", margin: 0, paraSpaceAfter: 4, isTextBox: true, objectName: nom });
  // grand chiffre + légende
  const stat = (s, x, y, w, valeur, legende, nom, couleurValeur, couleurLegende, taille = 44, hValeur = 0.9) => {
    s.addText(valeur, { x, y, w, h: hValeur, fontSize: taille, bold: true, fontFace: THEME.headFontFace, color: couleurValeur, margin: 0, valign: "bottom", isTextBox: true, objectName: nom });
    s.addText(legende, { x, y: y + hValeur + 0.08, w, h: 0.9, fontSize: 14, color: couleurLegende, margin: 0, valign: "top", isTextBox: true, objectName: nom + " (légende)" });
  };

  const blanc = HEX.lt1;
  const I = {
    scanner: await icone(fa.FaXRay, blanc), os: await icone(fa.FaBone, blanc), regle: await icone(fa.FaRulerCombined, blanc),
    compas: await icone(fa.FaDraftingCompass, blanc), imprimante: await icone(fa.FaPrint, blanc), chirurgien: await icone(fa.FaUserMd, blanc),
    alerte: await icone(fa.FaExclamationTriangle, blanc), chien: await icone(fa.FaDog, blanc), cible: await icone(fa.FaCrosshairs, blanc),
    couches: await icone(fa.FaLayerGroup, blanc), flacon: await icone(fa.FaFlask, blanc), hopital: await icone(fa.FaHospital, blanc),
    fusee: await icone(fa.FaRocket, blanc), outils: await icone(fa.FaTools, blanc), livre: await icone(fa.FaBook, blanc),
    main: await icone(fa.FaHandPaper, blanc), balance: await icone(fa.FaBalanceScale, blanc), github: await icone(fa.FaGithub, blanc),
    ordi: await icone(fa.FaLaptopMedical, blanc), cube: await icone(fa.FaCube, blanc),
  };

  // ================================================================== 1. titre
  pres.addSection({ title: "Accroche" });
  let s = pres.addSlide({ masterName: "TITRE", sectionTitle: "Accroche" });
  s.addText("CT-CORA3D", { placeholder: "title" });
  s.addText("Du scanner au guide chirurgical imprimé : corriger en 3D les déformations osseuses du chien", { placeholder: "sous_titre" });
  s.addText([
    { text: "Dorian Verstappen · Imane Bikass · Mohamed-Amine Ahmidouch", options: { breakLine: true, color: C.background1 } },
    { text: "PMD2 · Master en ingénierie biomédicale · ECAM Bruxelles · 2026-2027" },
  ], { placeholder: "auteurs" });
  carte(s, 0.8, 6.0, 1.3, 1.0, "fond du logo", C.background1);
  await placer(s, IMG("logo_ecam.png"), 0.88, 6.06, 1.14, 0.88, "Logo ECAM");
  {
    const L = CALQUES.hero, h = 6.9, w = L.w_mm * (h / L.h_mm);
    s.addImage({ path: REN("hero.png"), x: 10.6 - w / 2, y: 0.3, w, h, objectName: "Fémur déformé, guide de coupe et broches", altText: "Rendu 3D : fémur de lévrier déformé, guide de coupe bleu et quatre broches" });
  }
  s.addNotes("0:00 à 0:20. Se présenter (les trois membres du groupe). Une phrase : nous avons construit une application qui part du scanner d'une patte de chien et sort, en quelques secondes, les guides chirurgicaux à imprimer pour corriger un os déformé. À droite : un vrai fémur de lévrier, avec le guide de coupe que le logiciel a dessiné.");

  // ================================================================== 2 et 3. accroche : 15° + 10° = ?
  const V = CALQUES.vues;
  const K_VUE = 5.55 / V.vue_face.h_mm;             // même échelle pour les trois os
  const vueBoite = (nom, x) => ({ x, y: 0.45, w: V[nom].w_mm * K_VUE, h: V[nom].h_mm * K_VUE });
  const etiquette = (sl, x, w, valeur, texte, nom, couleur) => sl.addText([
    { text: valeur, options: { fontSize: 34, bold: true, fontFace: THEME.headFontFace, color: couleur, breakLine: true } },
    { text: texte, options: { fontSize: 15, color: C.accent5 } },
  ], { x: x - 0.3, y: 6.1, w: w + 0.6, h: 0.95, align: "center", valign: "top", margin: 0, isTextBox: true, objectName: nom });

  s = pres.addSlide({ masterName: "SCENE", sectionTitle: "Accroche" });
  {
    const bf = vueBoite("vue_face", 0.8), bp = vueBoite("vue_profil", 3.0);
    s.addImage({ path: REN("vue_face_axes.png"), ...bf, objectName: "!!os_face", altText: "Fémur déformé vu de face, axes proximal et distal : 15°" });
    s.addImage({ path: REN("vue_profil_axes.png"), ...bp, objectName: "!!os_profil", altText: "Fémur déformé vu de profil, axes proximal et distal : 10°" });
    etiquette(s, bf.x, bf.w, "15°", "de face (valgus)", "!!etiq_face", C.accent6);
    etiquette(s, bp.x, bp.w, "10°", "de profil (procurvatum)", "!!etiq_profil", C.accent6);
  }
  s.addText("15° + 10° = ?", { x: 6.2, y: 2.3, w: 6.7, h: 1.4, fontSize: 64, bold: true, fontFace: THEME.headFontFace, color: C.background1, margin: 0, valign: "middle", isTextBox: true, objectName: "!!grand_angle" });
  s.addText("De combien faut-il corriger cet os ?", { x: 6.2, y: 3.75, w: 6.7, h: 0.6, fontSize: 24, color: C.accent5, margin: 0, isTextBox: true, objectName: "!!sous_angle" });
  s.addNotes("0:20 à 0:50. Laisser la question en suspens. Voici un fémur de lévrier déformé. La radio de face montre 15° de valgus, la radio de profil 10° de procurvatum. Question au public : de combien faut-il tourner l'os ? 25° ? 15° ? (laisser 2 secondes de silence, puis passer : la transition Morph fait apparaître la réponse).");

  s = pres.addSlide({ masterName: "SCENE", sectionTitle: "Accroche" });
  {
    const bf = vueBoite("vue_face", 0.55), bp = vueBoite("vue_profil", 2.6), bk = vueBoite("vue_k", 5.05);
    s.addImage({ path: REN("vue_face_axes.png"), ...bf, objectName: "!!os_face", altText: "Fémur déformé vu de face : 15°" });
    s.addImage({ path: REN("vue_profil_axes.png"), ...bp, objectName: "!!os_profil", altText: "Fémur déformé vu de profil : 10°" });
    s.addImage({ path: REN("vue_k_axes.png"), ...bk, objectName: "!!os_k", altText: "Fémur déformé vu perpendiculairement au plan de la déformité : 17,8°" });
    etiquette(s, bf.x, bf.w, "15°", "de face", "!!etiq_face", C.accent6);
    etiquette(s, bp.x, bp.w, "10°", "de profil", "!!etiq_profil", C.accent6);
    etiquette(s, bk.x, bk.w, "17,8°", "dans le plan vrai", "!!etiq_k", C.accent3);
  }
  s.addText("17,8°", { x: 8.15, y: 1.55, w: 4.8, h: 1.75, fontSize: 110, bold: true, fontFace: THEME.headFontFace, color: C.accent3, margin: 0, valign: "middle", isTextBox: true, objectName: "!!grand_angle" });
  s.addText("Ni 25°, ni 15° : un seul angle, dans un plan oblique qu'aucune radiographie ne montre.", { x: 8.15, y: 3.45, w: 4.75, h: 1.2, fontSize: 22, color: C.background1, margin: 0, valign: "top", isTextBox: true, objectName: "!!sous_angle" });
  s.addText("Notre logiciel le trouve dans le scanner, puis construit les outils pour le corriger.", { x: 8.15, y: 4.75, w: 4.75, h: 0.9, fontSize: 17, color: C.accent5, margin: 0, valign: "top", isTextBox: true, objectName: "phrase logiciel" });
  s.addNotes("0:50 à 1:30. La réponse : 17,8°. Les deux angles ne s'additionnent pas : la déformité est une seule rotation, dans un plan oblique (le plan vrai). On le voit sur l'os de droite, regardé perpendiculairement à ce plan : un seul coin rouge, un seul angle. Avec seulement deux radios, le chirurgien doit le reconstruire de tête, et la torsion n'y apparaît presque pas. Notre logiciel le calcule directement dans le scanner (tan θ = √(tan²15° + tan²10°)).");

  // ================================================================== 4. le problème
  pres.addSection({ title: "Méthode" });
  s = pres.addSlide({ masterName: "CLAIR", sectionTitle: "Méthode" });
  s.addText("Aujourd'hui : une déformité 3D, planifiée en 2D", { placeholder: "title" });
  {
    const t = await taille(IMG("methode_cora.png")), w = 5.3, h = w * t.h / t.l, y = 1.5 + (5.3 - h) / 2;
    carte(s, 0.6, y - 0.15, w + 0.3, h + 0.3, "cadre de la figure CORA", C.background2);
    s.addImage({ path: IMG("methode_cora.png"), x: 0.75, y, w, h, objectName: "Méthode CORA de Paley", altText: "Méthode CORA : axes des segments du haut et du bas, angle de la déformité, coupe au CORA" });
  }
  const douleurs = [
    [I.regle, "Mesure vue par vue", "Le chirurgien trace les axes à la main, sur la radio de face puis sur celle de profil (méthode CORA de Paley)."],
    [I.alerte, "Torsion presque invisible", "Un os vrillé et une patte mal posée sur la table donnent presque la même radio."],
    [I.compas, "Guide sur mesure : du travail manuel", "Reconstruire l'os en 3D puis dessiner le guide en CAO demande un opérateur expérimenté."],
    [I.cible, "Quelques degrés d'erreur suffisent", "Une déformité résiduelle peut obliger à réopérer."],
  ];
  douleurs.forEach(([ic, t, d], i) => {
    const y = 1.5 + i * 1.33;
    rondIcone(s, 6.55, y, 0.62, i < 3 ? C.accent3 : C.text2, ic, `problème ${i + 1}`);
    bloc(s, 7.4, y - 0.02, 5.3, 1.2, t, d, `texte problème ${i + 1}`, 15);
  });
  s.addNotes("1:30 à 2:20. Rappeler le contexte clinique : anomalie de croissance ou fracture mal consolidée, l'os est penché, arqué ou vrillé. On coupe l'os (ostéotomie), on redresse, on fixe avec une plaque. Aujourd'hui la planification se fait sur radios, vue par vue, avec la méthode CORA (à gauche). Quatre limites à droite. Transition : et si on partait directement du scanner ?");

  // ================================================================== 5. notre idée : la chaîne complète
  s = pres.addSlide({ masterName: "CLAIR", sectionTitle: "Méthode" });
  s.addText("Du scanner au guide, dans une seule application", { placeholder: "title" });
  const etapes = [
    [I.scanner, "Scanner", "Lecture du DICOM de la patte"],
    [I.os, "Os en 3D", "Segmentation, maillage, repère propre à chaque os"],
    [I.regle, "Mesures", "Angles articulaires, torsion, comparaison aux références"],
    [I.cible, "Plan CORA 3D", "Angle vrai, coin, règle de Paley, broches"],
    [I.imprimante, "Guides", "Guide de coupe, guide de réduction, plans cotés, mode opératoire"],
  ];
  const xE = (i) => 0.75 + i * 2.5;
  // accolades « partie 1 / partie 2 »
  s.addShape(SH.ROUNDED_RECTANGLE, { x: 0.6, y: 1.45, w: 9.75, h: 0.42, rectRadius: 0.08, fill: { color: C.background2 }, line: { color: C.background2, width: 0 }, objectName: "bandeau partie 1" });
  s.addText("Partie 1 : du scanner à la prescription", { x: 0.6, y: 1.45, w: 9.75, h: 0.42, fontSize: 14, bold: true, color: C.text2, align: "center", valign: "middle", margin: 0, isTextBox: true, objectName: "texte partie 1" });
  s.addShape(SH.ROUNDED_RECTANGLE, { x: 10.55, y: 1.45, w: 2.15, h: 0.42, rectRadius: 0.08, fill: { color: C.background2 }, line: { color: C.background2, width: 0 }, objectName: "bandeau partie 2" });
  s.addText("Partie 2 : les guides", { x: 10.55, y: 1.45, w: 2.15, h: 0.42, fontSize: 14, bold: true, color: C.text2, align: "center", valign: "middle", margin: 0, isTextBox: true, objectName: "texte partie 2" });
  etapes.forEach(([ic, t, d], i) => {
    const x = xE(i);
    const coul = i === 4 ? C.accent2 : C.accent1;
    rondIcone(s, x + 0.55, 2.2, 1.0, coul, ic, `étape ${i + 1}`);
    if (i < 4) s.addShape(SH.RIGHT_ARROW, { x: x + 1.8, y: 2.55, w: 0.55, h: 0.3, fill: { color: C.accent5 }, line: { color: C.accent5, width: 0 }, objectName: `flèche ${i + 1}` });
    s.addText(t, { x: x - 0.1, y: 3.35, w: 2.3, h: 0.45, fontSize: 19, bold: true, color: C.text1, align: "center", margin: 0, isTextBox: true, objectName: `nom étape ${i + 1}` });
    s.addText(d, { x: x - 0.1, y: 3.8, w: 2.3, h: 0.95, fontSize: 14, color: C.text2, align: "center", valign: "top", margin: 0, isTextBox: true, objectName: `détail étape ${i + 1}` });
  });
  // le chirurgien valide (entre la planification et les guides)
  rondIcone(s, xE(3) + 0.75, 4.85, 0.6, C.accent6, I.chirurgien, "le chirurgien valide");
  s.addText("Le chirurgien valide", { x: xE(3) - 0.1, y: 5.5, w: 2.3, h: 0.35, fontSize: 13, bold: true, color: C.text1, align: "center", margin: 0, isTextBox: true, objectName: "texte chirurgien" });
  carte(s, 0.6, 6.0, 12.1, 0.85, "bandeau message", C.background2);
  s.addText([
    { text: "Le chirurgien garde la décision. ", options: { bold: true, color: C.text1 } },
    { text: "Le logiciel mesure, calcule les conséquences de chaque choix, vérifie qu'il est réalisable et dessine les pièces.", options: { color: C.text2 } },
  ], { x: 0.85, y: 6.0, w: 11.6, h: 0.85, fontSize: 16, valign: "middle", margin: 0, isTextBox: true, objectName: "message décision" });
  s.addNotes("2:20 à 3:10. La chaîne complète, dans une seule application : 1 lire le scanner, 2 obtenir l'os en 3D, 3 le mesurer, 4 planifier la correction en 3D avec la méthode CORA, 5 générer les guides. Point important : on ne remplace pas le chirurgien. Il choisit (type de coin, niveau de coupe) et valide la prescription ; le logiciel calcule et construit.");

  // ================================================================== 6. partie 1 : du scanner à l'os mesurable
  s = pres.addSlide({ masterName: "CLAIR", sectionTitle: "Méthode" });
  s.addText("Partie 1 : du scanner à un os que l'on peut mesurer", { placeholder: "title" });
  await placer(s, IMG("segmentation_principe.png"), 0.6, 1.4, 12.1, 4.15, "Segmentation en 4 étapes", "Segmentation : image du scanner, seuil à 226 HU, seuil plus haut (un noyau par os), chaque grain grandit jusqu'à l'articulation");
  const stats1 = [
    ["0,16 mm", "écart de surface mesuré sur un faux scanner de forme connue"],
    ["< 1 mm", "écart des repères anatomiques automatiques, os posé au hasard"],
    ["8 sur 8", "côté (gauche ou droit) reconnu, os en miroir compris"],
  ];
  stats1.forEach(([v, l], i) => stat(s, 0.6 + i * 4.1, 5.55, 3.8, v, l, `statistique partie 1 n° ${i + 1}`, C.accent1, C.text2, 36, 0.62));
  s.addNotes("3:10 à 3:50. Le scanner est lu, puis l'os est isolé par seuillage et croissance de région : chaque os part d'un noyau et grandit jusqu'à l'articulation, ce qui sépare des os qui se touchent. On obtient un maillage 3D, un repère propre à chaque os et les angles articulaires. Les chiffres sont mesurés sur des cas de forme connue.");

  // ================================================================== 7. le chirurgien choisit, le logiciel calcule
  s = pres.addSlide({ masterName: "CLAIR", sectionTitle: "Méthode" });
  s.addText("Le chirurgien choisit, le logiciel calcule", { placeholder: "title" });
  carte(s, 0.6, 1.4, 7.0, 5.45, "cadre de la capture", C.background2);
  await placer(s, IMG("capture_angle_vrai.png"), 0.72, 1.52, 6.76, 5.21, "Capture de l'application", "Capture de l'application : angle vrai et plan de la déformité en 3D");
  const choix = [
    ["Type de coin", "fermeture, ouverture ou neutre ; le logiciel recommande et justifie"],
    ["Niveau de la coupe", "au CORA (règle 1), ou ailleurs : la translation qui en découle est calculée (règles 2 et 3)"],
    ["Torsion", "corrigée par une rotation séparée, autour de l'axe de l'os"],
  ];
  choix.forEach(([t, d], i) => {
    const y = 1.5 + i * 1.32;
    rondIcone(s, 7.95, y, 0.58, C.accent6, I.chirurgien, `choix ${i + 1}`);
    bloc(s, 8.75, y - 0.02, 4.0, 1.2, t, d, `texte choix ${i + 1}`, 15);
  });
  carte(s, 7.95, 5.5, 4.75, 1.35, "cadre prescription", C.background2);
  bloc(s, 8.15, 5.62, 4.4, 1.15, "Résultat : la prescription", "plans de coupe, rotation du fragment, 4 broches ; tout est contrôlé par des règles écrites à l'avance", "texte prescription", 14);
  s.addNotes("3:50 à 4:40. Dans l'application (capture à gauche), l'angle vrai et le plan de la déformité sont affichés en 3D. Le chirurgien fait trois choix : le type de coin, le niveau de la coupe, la torsion. Le reste est calculé : où couper, de combien tourner, où mettre les broches. C'est la prescription, que la partie 2 transforme en pièces à imprimer. Annoncer : on va voir maintenant à quoi servent ces pièces, sur le kit imprimé.");

  // ================================================================== 8 à 11. le moment de vérité (Morph)
  pres.addSection({ title: "Moment de vérité" });
  const rot = SEQ.rotation_ppt_deg;
  const dirP = SEQ.direction_broches_P, sortCoin = SEQ.sortie_coin;
  const etats = [
    {
      titre: "Le guide de coupe pose 4 broches et guide la scie",
      texte: "Il ne s'emboîte sur l'os que dans une seule position. Deux broches par fragment passent par ses manchons ; ses deux fentes guident la lame.",
      valeur: "17,8°", couleur: C.accent3, legende: "entre broches du haut et broches du bas",
      calques: { coin: [0, 0], dist: 0, guide_coupe: true, guide_reduction: null },
      notes: "4:40 à 5:10. Sortir le kit imprimé et le montrer. Le guide de coupe (bleu) épouse l'os : il ne tient que dans une seule position. On fore 4 broches à travers ses manchons, deux par fragment, puis on scie par les deux fentes jusqu'à la charnière. Remarquer : les broches du haut et du bas ne sont pas parallèles, elles font 17,8°.",
    },
    {
      titre: "On retire le guide, puis le coin",
      texte: "Les broches restent dans l'os. Leur écart de 17,8° est exactement la correction à faire.",
      valeur: "17,8°", couleur: C.accent3, legende: "entre broches du haut et broches du bas",
      calques: { coin: [30 * sortCoin[0], 30 * sortCoin[1]], dist: 0, guide_coupe: false, guide_reduction: null },
      notes: "5:10 à 5:35. Sur le kit : retirer le guide de coupe (ses deux moitiés glissent le long de leurs broches), puis retirer le coin rouge. L'angle entre les broches, c'est la correction.",
    },
    {
      titre: "On referme : les broches deviennent parallèles",
      texte: "Aucun angle à mesurer pendant l'opération : on ferme jusqu'à ce que les 4 broches soient parallèles.",
      valeur: "0,002°", couleur: C.accent2, legende: "entre les broches, après la correction simulée",
      calques: { coin: null, dist: rot, guide_coupe: false, guide_reduction: 40 },
      notes: "5:35 à 6:05. Moment clé : refermer le kit devant le public. Les broches deviennent parallèles, l'os est droit. Le chirurgien n'a pas besoin de rapporteur : le parallélisme des broches lui dit que l'angle est bon. En simulation, l'écart restant est de 0,002°.",
    },
    {
      titre: "Le guide de réduction verrouille la correction",
      texte: "Il s'enfile sur les 4 broches et tient la correction. La plaque se pose directement, guide en place : ses vis passent entre les broches.",
      valeur: "0,002°", couleur: C.accent2, legende: "entre les broches, après la correction simulée",
      calques: { coin: null, dist: rot, guide_coupe: false, guide_reduction: 0 },
      notes: "6:05 à 6:40. Enfiler le guide de réduction (vert) sur les 4 broches du kit. Il ne rentre que si la correction est la bonne. On pose directement la plaque, guide de réduction en place : ses vis passent entre les broches (slide suivante). On retire ensuite le guide et les broches. Faire passer le kit dans la salle : chacun peut essayer de refermer le coin.",
    },
  ];
  for (const [i, e] of etats.entries()) {
    s = pres.addSlide({ masterName: "SCENE", sectionTitle: "Moment de vérité" });
    // calques 3D, dans l'ordre de profondeur (le guide de coupe et le guide de réduction devant)
    s.addImage({ path: REN("seq_prox.png"), ...boiteCalque("seq_prox"), objectName: "!!fragment_proximal", altText: "Fragment proximal du fémur et ses deux broches" });
    s.addImage({ path: REN("seq_dist.png"), ...boiteCalque("seq_dist"), rotate: e.calques.dist, objectName: "!!fragment_distal", altText: "Fragment distal du fémur et ses deux broches" });
    if (e.calques.coin) s.addImage({ path: REN("seq_coin.png"), ...boiteCalque("seq_coin", ...e.calques.coin), objectName: "!!coin", altText: "Coin osseux à retirer" });
    if (e.calques.guide_coupe) s.addImage({ path: REN("seq_guide_coupe.png"), ...boiteCalque("seq_guide_coupe"), objectName: "!!guide_coupe", altText: "Guide de coupe posé sur l'os" });
    if (e.calques.guide_reduction !== null) {
      const d = e.calques.guide_reduction;
      s.addImage({ path: REN("seq_guide_reduction.png"), ...boiteCalque("seq_guide_reduction", -d * dirP[0], -d * dirP[1]), objectName: "!!guide_reduction", altText: "Guide de réduction enfilé sur les broches" });
    }
    // texte
    s.addText("Le moment de vérité, sur le kit imprimé", { x: 5.55, y: 0.55, w: 7.2, h: 0.4, fontSize: 16, bold: true, color: C.accent6, margin: 0, isTextBox: true, objectName: "!!surtitre" });
    for (let j = 0; j < 4; j++) {
      const actif = j === i, fait = j < i;
      const coul = actif ? C.accent6 : fait ? C.accent5 : CARTE_SOMBRE;
      numero(s, 5.55 + j * 0.72, 1.1, j + 1, coul, 0.5, `!!pastille_${j + 1}`, 16);
    }
    s.addText(e.titre, { x: 5.55, y: 1.85, w: 7.2, h: 1.5, fontSize: 34, bold: true, fontFace: THEME.headFontFace, color: C.background1, margin: 0, valign: "bottom", isTextBox: true, objectName: "!!titre_etape" });
    s.addText(e.texte, { x: 5.55, y: 3.45, w: 7.0, h: 1.2, fontSize: 19, color: C.accent5, margin: 0, valign: "top", isTextBox: true, objectName: "!!texte_etape" });
    s.addText(e.valeur, { x: 5.55, y: 4.8, w: 4.2, h: 1.15, fontSize: 72, bold: true, fontFace: THEME.headFontFace, color: e.couleur, margin: 0, valign: "bottom", isTextBox: true, objectName: "!!valeur_angle" });
    s.addText(e.legende, { x: 5.55, y: 6.0, w: 7.0, h: 0.4, fontSize: 16, color: C.accent5, margin: 0, isTextBox: true, objectName: "!!legende_angle" });
    s.addText("Fémur de lévrier (vrai scanner), déformité fictive : valgus 15° et procurvatum 10°", { x: 5.55, y: 6.65, w: 6.4, h: 0.3, fontSize: 11, color: C.accent5, margin: 0, isTextBox: true, objectName: "!!source_cas" });
    s.addNotes(e.notes);
  }

  // ================================================================== 12. quatre broches et plaque
  pres.addSection({ title: "Résultats" });
  s = pres.addSlide({ masterName: "CLAIR", sectionTitle: "Résultats" });
  s.addText("Pourquoi 4 broches, et où les placer", { placeholder: "title" });
  await placer(s, IMG("simulation_ddl.png"), 0.6, 1.35, 6.4, 3.05, "Simulation 2 broches contre 4 broches", "Avec 2 broches le fragment distal tourne autour de sa broche ; avec 4 broches il est bloqué");
  await placer(s, IMG("fig_superposition.png"), 0.6, 4.55, 6.4, 2.35, "Broches entre les vis de la plaque", "Les broches D2, D1, P1, P2 passent entre les vis de la plaque, avec le même entraxe sur les deux paires");
  const broches = [
    [I.couches, "Deux par fragment", "Avec une seule broche, le fragment peut tourner autour d'elle. Avec deux, il est bloqué."],
    [I.balance, "Même entraxe sur les deux paires", "Calculé automatiquement, ou imposé par le chirurgien."],
    [I.outils, "Entre les vis de la plaque", "Aucune collision dans l'os, même si la plaque recouvre le guide de réduction."],
    [I.cible, "Placement ergonomique", "Côté de l'abord, au moins 10 mm du bout de l'os et loin du trait de scie."],
  ];
  broches.forEach(([ic, t, d], i) => {
    const y = 1.45 + i * 1.37;
    rondIcone(s, 7.4, y, 0.6, C.accent1, ic, `broches ${i + 1}`);
    bloc(s, 8.2, y - 0.02, 4.5, 1.25, t, d, `texte broches ${i + 1}`, 15);
  });
  s.addNotes("6:40 à 7:20. Pourquoi quatre broches : la simulation en haut à gauche le montre, avec une broche par fragment le fragment tourne autour d'elle ; avec deux, plus rien ne bouge. Les deux paires ont le même entraxe, et les broches sont placées entre les vis de la future plaque (en bas à gauche) : pas de collision dans l'os.");

  // ================================================================== 13. les chiffres
  s = pres.addSlide({ masterName: "SOMBRE", sectionTitle: "Résultats" });
  s.addText("Ce que montrent les essais numériques", { placeholder: "title" });
  const gros = [
    ["0,0065°", "erreur maximale sur l'angle retrouvé, 264 déformations simulées"],
    ["> 2 300", "cas simulés, chacun contrôlé par des règles écrites à l'avance"],
    ["≈ 15 s", "pour générer les guides d'un cas (médiane ; 9 à 25 s)"],
    ["0,3 mm", "jeu guide-os mesuré : 0,29 à 0,33 mm pour 0,30 visé"],
  ];
  gros.forEach(([v, l], i) => {
    const x = 0.6 + i * 3.08;
    carteSombre(s, x, 1.5, 2.85, 2.25, `carte chiffre ${i + 1}`);
    stat(s, x + 0.22, 1.7, 2.45, v, l, `chiffre ${i + 1}`, i === 2 ? C.accent6 : C.background1, C.accent5, 40, 0.85);
  });
  // les campagnes ont d'abord trouvé nos erreurs
  s.addText("Les campagnes ont d'abord servi à trouver nos propres erreurs", { x: 0.6, y: 4.5, w: 12.1, h: 0.5, fontSize: 20, bold: true, color: C.background1, margin: 0, isTextBox: true, objectName: "titre campagnes" });
  const barre = (y, frac, coul, etiq, val, nom) => {
    s.addText(etiq, { x: 0.6, y, w: 2.6, h: 0.55, fontSize: 15, color: C.accent5, valign: "middle", margin: 0, isTextBox: true, objectName: nom + " (étiquette)" });
    s.addShape(SH.ROUNDED_RECTANGLE, { x: 3.3, y: y + 0.08, w: 7.4, h: 0.4, rectRadius: 0.06, fill: { color: CARTE_SOMBRE }, line: { color: CARTE_SOMBRE, width: 0 }, objectName: nom + " (fond)" });
    s.addShape(SH.ROUNDED_RECTANGLE, { x: 3.3, y: y + 0.08, w: Math.max(7.4 * frac, 0.15), h: 0.4, rectRadius: 0.06, fill: { color: coul }, line: { color: coul, width: 0 }, objectName: nom });
    s.addText(val, { x: 10.9, y, w: 1.8, h: 0.55, fontSize: 18, bold: true, color: coul, valign: "middle", margin: 0, isTextBox: true, objectName: nom + " (valeur)" });
  };
  barre(5.15, 46 / 480, C.accent3, "Première campagne", "46 / 480", "barre première campagne");
  barre(5.85, 1, C.accent2, "Après corrections", "640 / 640", "barre après corrections");
  s.addText("cas sans aucune erreur", { x: 3.3, y: 6.45, w: 7.4, h: 0.35, fontSize: 13, color: C.accent5, margin: 0, isTextBox: true, objectName: "légende barres" });
  s.addNotes("7:20 à 8:10. Quatre chiffres. L'angle est retrouvé à 0,0065° près sur 264 déformations simulées. Plus de 2 300 cas simulés et contrôlés automatiquement (stratégies et guides, 6 campagnes : 264 + 462 + 640 + 520 + 400 + 108). Une quinzaine de secondes pour générer les guides d'un cas. Le jeu entre le guide et l'os est celui visé. Et surtout : la première campagne n'avait que 46 cas sur 480 sans erreur. Chaque type d'erreur a été corrigé dans le code ; la campagne suivante : 640 sur 640. Attention : ce sont des essais numériques, pas une précision clinique.");

  // ================================================================== 14. limites
  pres.addSection({ title: "Limites et suite" });
  s = pres.addSlide({ masterName: "CLAIR", sectionTitle: "Limites et suite" });
  s.addText("Ce que notre prototype ne prouve pas encore", { placeholder: "title" });
  const limites = [
    [I.main, "Précision réelle non mesurée", "Le kit montre le principe. Impression, stérilisation, pose et geste ajoutent leur erreur."],
    [I.chien, "Peu de vrais chiens", "Un lévrier sain (déformités simulées) et un seul vrai cas déformé, de race inconnue."],
    [I.cube, "Un seul sommet de déformité", "Pas de déformité à plusieurs apex, pas d'ostéotomie en dôme."],
    [I.os, "L'humérus sur scanner", "Repères instables : jusqu'à 28° d'écart entre deux humérus presque symétriques."],
    [I.couches, "Tissus mous absents", "Muscles, nerfs, vaisseaux non modélisés ; cartilage estimé ; os voisins évités s'ils sont segmentés."],
    [I.livre, "Références incomplètes", "Peu de races ; tolérance de translation Tmax à fixer avec les chirurgiens."],
  ];
  limites.forEach(([ic, t, d], i) => {
    const col = i % 3, lig = Math.floor(i / 3);
    const x = 0.6 + col * 4.1, y = 1.45 + lig * 2.3;
    carte(s, x, y, 3.85, 2.05, `carte limite ${i + 1}`, C.background2);
    rondIcone(s, x + 0.25, y + 0.25, 0.55, C.accent3, ic, `limite ${i + 1}`);
    bloc(s, x + 0.95, y + 0.22, 2.7, 1.75, t, d, `texte limite ${i + 1}`, 14);
  });
  s.addText([
    { text: "Prototype de recherche, pas un dispositif médical : ", options: { bold: true, color: C.text1 } },
    { text: "aucun guide ne sert sur un animal sans validation d'un chirurgien vétérinaire et essais physiques.", options: { color: C.text2 } },
  ], { x: 0.6, y: 6.15, w: 12.1, h: 0.7, fontSize: 15, valign: "middle", margin: 0, isTextBox: true, objectName: "avertissement" });
  s.addNotes("8:10 à 8:55. Être honnête : tous nos résultats sont numériques. Le kit imprimé montre le principe, pas encore la précision. Peu de vrais chiens. Un seul apex. L'humérus n'est pas fiable sur scanner. Les tissus mous ne sont pas modélisés. Les références par race sont incomplètes. Conclusion de la slide : c'est un prototype de recherche, pas un dispositif médical.");

  // ================================================================== 15. et après
  s = pres.addSlide({ masterName: "CLAIR", sectionTitle: "Limites et suite" });
  s.addText("Et après : trois étapes jusqu'au bloc opératoire", { placeholder: "title" });
  const horizons = [
    [C.accent1, I.flacon, "Valider sur la table", "Niveau 3 : essais physiques", [
      "Coupons imprimés pour régler les jeux des fentes et des manchons",
      "Guides essayés sur des os imprimés",
      "Erreur finale mesurée au scanner de l'os corrigé"]],
    [C.accent2, I.hopital, "Valider avec les chirurgiens", "Sur de vrais cas cliniques", [
      "Comparer à une planification faite par un chirurgien",
      "Tables de référence par race ; fixer Tmax",
      "Rendre fiables les repères de l'humérus"]],
    [C.accent6, I.fusee, "Aller plus loin", "Ce que la méthode permet ensuite", [
      "Déformités à plusieurs apex, ostéotomie en dôme",
      "Plaque sur mesure, à partir des vis déjà calculées",
      "La même chaîne pour l'orthopédie humaine (méthode de Paley)"]],
  ];
  s.addShape(SH.LINE, { x: 1.2, y: 1.95, w: 8.0, h: 0, line: { color: C.accent5, width: 2, dashType: "dash" }, objectName: "ligne du temps" });
  horizons.forEach(([coul, ic, t, st, items], i) => {
    const x = 0.6 + i * 4.1;
    rondIcone(s, x + 0.2, 1.55, 0.8, coul, ic, `horizon ${i + 1}`);
    carte(s, x, 2.6, 3.85, 3.75, `carte horizon ${i + 1}`, C.background2);
    s.addText([
      { text: t, options: { bold: true, fontSize: 20, color: C.text1, breakLine: true } },
      { text: st, options: { fontSize: 14, italic: true, color: C.text2 } },
    ], { x: x + 0.25, y: 2.75, w: 3.4, h: 0.95, valign: "top", margin: 0, isTextBox: true, objectName: `titre horizon ${i + 1}` });
    s.addText(items.map((it, j) => ({ text: it, options: { bullet: true, breakLine: j < items.length - 1 } })),
      { x: x + 0.25, y: 3.8, w: 3.4, h: 2.4, fontSize: 15, color: C.text1, valign: "top", margin: 0, paraSpaceAfter: 10, isTextBox: true, objectName: `liste horizon ${i + 1}` });
  });
  s.addNotes("8:55 à 9:40. Trois horizons. 1 : valider sur la table, c'est le niveau 3 de notre stratégie de validation (coupons, guides sur os imprimés, scanner de l'os corrigé). 2 : valider avec les chirurgiens, sur de vrais cas, avec des références par race. 3 : aller plus loin. Plusieurs apex et ostéotomie en dôme ; une plaque sur mesure, puisque les vis sont déjà calculées ; et la méthode de Paley est la même en orthopédie humaine, la chaîne pourrait s'y transposer. Transition : place à la démo.");

  // ================================================================== 16. démonstration
  pres.addSection({ title: "Démonstration" });
  s = pres.addSlide({ masterName: "SOMBRE", sectionTitle: "Démonstration" });
  s.addText("Démonstration : 5 minutes dans l'application", { placeholder: "title" });
  const demo = [
    ["Ouvrir le cas", "fémur du lévrier, déformité valgus et procurvatum", "0:30"],
    ["Lire les mesures", "repères, angles, angle vrai et plan de la déformité en 3D", "1:00"],
    ["Choisir la correction", "type de coin et niveau de coupe : la simulation suit en direct", "1:00"],
    ["Générer les guides", "environ 15 s, contrôles compris", "1:30"],
    ["Ouvrir les fichiers", "STL à imprimer, plan coté, mode opératoire", "1:00"],
  ];
  demo.forEach(([t, d, duree], i) => {
    const y = 1.5 + i * 1.07;
    numero(s, 0.6, y + 0.05, i + 1, i === 3 ? C.accent2 : C.accent1, 0.6, `démo étape ${i + 1}`);
    s.addText([
      { text: t, options: { bold: true, fontSize: 20, color: C.background1, breakLine: true } },
      { text: d, options: { fontSize: 15, color: C.accent5 } },
    ], { x: 1.45, y, w: 5.9, h: 0.95, valign: "top", margin: 0, isTextBox: true, objectName: `texte démo ${i + 1}` });
    s.addText(duree, { x: 7.35, y, w: 0.9, h: 0.5, fontSize: 15, color: C.accent6, bold: true, align: "right", margin: 0, isTextBox: true, objectName: `durée démo ${i + 1}` });
  });
  {
    // os corrigé + guide de réduction (mêmes calques que la séquence, sans Morph)
    const k = 6.2 / (CADRE.y1 - CADRE.y0), x0 = 8.5, y0 = 0.75;
    s.addImage({ path: REN("seq_prox.png"), ...boiteCalque("seq_prox", 0, 0, k, x0, y0), objectName: "démo fragment proximal", altText: "Fémur corrigé" });
    s.addImage({ path: REN("seq_dist.png"), ...boiteCalque("seq_dist", 0, 0, k, x0, y0), rotate: rot, objectName: "démo fragment distal", altText: "Fémur corrigé, fragment distal" });
    s.addImage({ path: REN("seq_guide_reduction.png"), ...boiteCalque("seq_guide_reduction", 0, 0, k, x0, y0), objectName: "démo guide de réduction", altText: "Guide de réduction sur les broches" });
  }
  s.addNotes("9:40 à 14:40 : démonstration en direct. Avoir l'application déjà ouverte sur le cas du fémur de lévrier (éviter l'attente du chargement). 1 ouvrir le cas. 2 montrer les repères et l'angle vrai en 3D, tourner l'os. 3 changer le type de coin ou le niveau : la simulation suit. 4 lancer la génération des guides (environ 15 s) et commenter les contrôles affichés. 5 ouvrir le dossier de sortie : STL, plan coté PDF, mode opératoire. Plan B si l'ordinateur ne coopère pas : revenir aux slides 8 à 11 et au kit imprimé.");

  // ================================================================== 17. merci
  s = pres.addSlide({ masterName: "TITRE", sectionTitle: "Démonstration" });
  s.addText("Merci", { placeholder: "title" });
  s.addText("Des questions ? Le kit imprimé circule : essayez de refermer le coin vous-mêmes.", { placeholder: "sous_titre" });
  s.addText([
    { text: "Dorian Verstappen · Imane Bikass · Mohamed-Amine Ahmidouch", options: { breakLine: true, color: C.background1 } },
    { text: "Code source : github.com/DoVe19x/CT-CORA3D", options: { hyperlink: { url: "https://github.com/DoVe19x/CT-CORA3D" } } },
  ], { placeholder: "auteurs" });
  carte(s, 0.8, 6.0, 1.3, 1.0, "fond du logo", C.background1);
  await placer(s, IMG("logo_ecam.png"), 0.88, 6.06, 1.14, 0.88, "Logo ECAM");
  {
    const k = 6.9 / (CADRE.y1 - CADRE.y0), x0 = 8.9, y0 = 0.3;
    s.addImage({ path: REN("seq_prox.png"), ...boiteCalque("seq_prox", 0, 0, k, x0, y0), objectName: "fin fragment proximal", altText: "Fémur corrigé" });
    s.addImage({ path: REN("seq_dist.png"), ...boiteCalque("seq_dist", 0, 0, k, x0, y0), rotate: rot, objectName: "fin fragment distal", altText: "Fémur corrigé, fragment distal" });
    s.addImage({ path: REN("seq_guide_reduction.png"), ...boiteCalque("seq_guide_reduction", 0, 0, k, x0, y0), objectName: "fin guide de réduction", altText: "Guide de réduction sur les broches" });
  }
  s.addNotes("14:40 à 15:00. Remercier, inviter aux questions, laisser circuler le kit. Questions probables : précision réelle (réponse : pas encore mesurée, c'est l'étape 1 de la suite) ; pourquoi pas une seule broche par fragment (rotation autour de la broche) ; temps de calcul (environ 15 s) ; stérilisation (PA12 fritté ou résine stérilisable, à vérifier).");

  await pres.writeFile({ fileName: SORTIE });
  if (APPLY_THEME) {
    const { applyTheme } = require(APPLY_THEME);
    await applyTheme(SORTIE, THEME);
  }
  await ajouterMorph(SORTIE, [3, 9, 10, 11]);
  console.log("écrit :", SORTIE);
}

// transition Morph (PowerPoint 2019 et plus récent ; fondu sinon) sur les diapositives données (numéros à partir de 1)
async function ajouterMorph(fichier, numeros) {
  const zip = await JSZip.loadAsync(fs.readFileSync(fichier), { createFolders: false });
  const morph = '<mc:AlternateContent xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006">' +
    '<mc:Choice xmlns:p159="http://schemas.microsoft.com/office/powerpoint/2015/09/main" Requires="p159">' +
    '<p:transition xmlns:p14="http://schemas.microsoft.com/office/powerpoint/2010/main" spd="slow" p14:dur="1800"><p159:morph option="byObject"/></p:transition>' +
    '</mc:Choice><mc:Fallback><p:transition spd="slow"><p:fade/></p:transition></mc:Fallback></mc:AlternateContent>';
  for (const n of numeros) {
    const nom = `ppt/slides/slide${n}.xml`;
    let xml = await zip.file(nom).async("string");
    if (!xml.includes("</p:clrMapOvr>")) throw new Error(`${nom} : pas de clrMapOvr`);
    xml = xml.replace("</p:clrMapOvr>", "</p:clrMapOvr>" + morph);
    zip.file(nom, xml);
  }
  // sans entrées de dossier (elles gênent l'ouverture depuis un service en ligne)
  const propre = new JSZip();
  for (const [nom, f] of Object.entries(zip.files)) if (!f.dir) propre.file(nom, await f.async("nodebuffer"), { createFolders: false });
  fs.writeFileSync(fichier, await propre.generateAsync({ type: "nodebuffer", compression: "DEFLATE" }));
}

main().catch((e) => { console.error(e); process.exit(1); });
