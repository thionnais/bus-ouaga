// ===== 1. IMPORTS =====
import { readFileSync } from "node:fs";

// ===== 2. LECTURE DES DEUX FICHIERS DE DONNÉES =====
const read = (path) =>
  JSON.parse(readFileSync(new URL(path, import.meta.url), "utf8"));
const stops = read("../src/data/stops.json");
const lines = read("../src/data/lines.json");

// ===== 3. OUTILS =====
// Affiche un titre et la liste des problèmes trouvés
function report(title, items) {
  console.log(`\n${title} : ${items.length}`);
  for (const item of items) console.log("  - " + item);
}

// Rend un nom comparable : sans accents, sans majuscules, sans ponctuation
const normalize = (text) =>
  text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

// Distance en mètres entre deux points GPS (formule de Haversine)
function distanceMeters(lat1, lng1, lat2, lng2) {
  const R = 6371000;
  const rad = (deg) => (deg * Math.PI) / 180;
  const dLat = rad(lat2 - lat1);
  const dLng = rad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

// ===== 4. ENSEMBLES UTILES =====
const knownIds = new Set(stops.map((stop) => stop.id));
const usedIds = new Set(lines.flatMap((line) => line.stopIds));

console.log(
  `${stops.length} arrêts, ${lines.length} lignes, ${usedIds.size} arrêts utilisés par au moins une ligne.`,
);

// ===== 5. CONTRÔLE 1 : identifiants en double dans stops.json =====
const seenIds = new Set();
const duplicateIds = [];
for (const stop of stops) {
  if (seenIds.has(stop.id)) duplicateIds.push(stop.id);
  seenIds.add(stop.id);
}
report("Identifiants en double dans stops.json", duplicateIds);

// ===== 6. CONTRÔLE 2 : une ligne utilise un arrêt qui n'existe pas =====
const unknown = [];
for (const line of lines) {
  for (const id of line.stopIds) {
    if (!knownIds.has(id)) unknown.push(`${line.id} utilise « ${id} »`);
  }
}
report("Arrêts inconnus dans lines.json", unknown);

// ===== 7. CONTRÔLE 3 : arrêts que plus aucune ligne n'utilise =====
const orphans = stops
  .filter((stop) => !usedIds.has(stop.id))
  .map((stop) => `${stop.id} (${stop.name})`);
report("Arrêts utilisés par aucune ligne (à supprimer ?)", orphans);

// ===== 8. CONTRÔLE 4 : arrêts utilisés mais sans position GPS =====
const unplaced = stops
  .filter(
    (stop) =>
      usedIds.has(stop.id) &&
      (stop.lat === undefined || stop.lng === undefined),
  )
  .map((stop) => `${stop.id} (${stop.name})`);
report("Arrêts utilisés mais pas encore placés", unplaced);

// ===== 9. CONTRÔLE 5 : deux arrêts avec le même nom (ou un alias identique) =====
const idsByName = new Map();
for (const stop of stops) {
  for (const name of [stop.name, ...(stop.aliases ?? [])]) {
    const key = normalize(name);
    if (!idsByName.has(key)) idsByName.set(key, new Set());
    idsByName.get(key).add(stop.id);
  }
}
const sameName = [...idsByName.entries()]
  .filter(([, ids]) => ids.size > 1)
  .map(([name, ids]) => `« ${name} » : ${[...ids].join(", ")}`);
report("Noms identiques sur plusieurs arrêts (doublons probables)", sameName);

// ===== 10. CONTRÔLE 6 : arrêts très proches l'un de l'autre =====
// Deux arrêts à moins de 40 m peuvent être un doublon... ou deux vrais arrêts
// voisins (comme les "Charles de Gaulle") : c'est à toi de juger.

// Paires déjà vérifiées : deux arrêts voisins, un par sens de circulation
const KNOWN_NEIGHBORS = [
  ["av-charles-de-gaulle", "chu-charles-de-gaulle"],
  ["ost", "carfo-paspanga"],
  ["maison-du-peuple", "sobca"],
  ["echangeur-ouaga-2000", "camp-baba-sy"],
];
const isKnown = (a, b) =>
  KNOWN_NEIGHBORS.some(
    ([x, y]) => (x === a && y === b) || (x === b && y === a),
  );

const placed = stops.filter(
  (stop) => stop.lat !== undefined && stop.lng !== undefined,
);
const close = [];
for (let i = 0; i < placed.length; i++) {
  for (let j = i + 1; j < placed.length; j++) {
    const d = distanceMeters(
      placed[i].lat,
      placed[i].lng,
      placed[j].lat,
      placed[j].lng,
    );
    if (d < 40 && !isKnown(placed[i].id, placed[j].id)) {
      close.push(`${placed[i].id} et ${placed[j].id} : ${Math.round(d)} m`);
    }
  }
}
report("Arrêts à moins de 40 m l'un de l'autre", close);

// ===== 11. CONTRÔLE 7 : un même arrêt deux fois de suite dans une ligne =====
const repeated = [];
for (const line of lines) {
  line.stopIds.forEach((id, index) => {
    if (index > 0 && id === line.stopIds[index - 1]) {
      repeated.push(`${line.id} : « ${id} » répété`);
    }
  });
}
report("Arrêts répétés dans une ligne", repeated);