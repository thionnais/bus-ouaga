// ===== 1. IMPORTS =====
import { readFileSync, writeFileSync, existsSync } from "node:fs";

// ===== 2. RÉGLAGES =====
const OSRM_URL = "https://router.project-osrm.org/route/v1/driving";
// Le règlement du serveur demande d'identifier l'application
const USER_AGENT =
  "trajet-ouaga/0.1 (projet d'apprentissage; +https://github.com/thionnais/bus-ouaga)";
// Règle du serveur : pas plus d'une requête par seconde. On garde une marge.
const PAUSE_MS = 1500;

// ===== 3. LECTURE DES FICHIERS =====
const stopsUrl = new URL("../src/data/stops.json", import.meta.url);
const linesUrl = new URL("../src/data/lines.json", import.meta.url);
const routesUrl = new URL("../src/data/routes.json", import.meta.url);

const stops = JSON.parse(readFileSync(stopsUrl, "utf8"));
const lines = JSON.parse(readFileSync(linesUrl, "utf8"));
const routes = existsSync(routesUrl)
  ? JSON.parse(readFileSync(routesUrl, "utf8"))
  : {};
const stopsById = new Map(stops.map((stop) => [stop.id, stop]));

// ===== 4. OUTILS =====
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Les positions [lat, lng] des arrêts PLACÉS d'une ligne, dans l'ordre
function getPoints(line) {
  return line.stopIds
    .map((id) => stopsById.get(id))
    .filter((stop) => stop && stop.lat !== undefined && stop.lng !== undefined)
    .map((stop) => [stop.lat, stop.lng]);
}

// Empreinte des positions : elle change dès qu'un arrêt est déplacé,
// ce qui permet de ne recalculer que les lignes modifiées
const makeKey = (points) =>
  points.map(([lat, lng]) => `${lat},${lng}`).join("|");

// Distance à vol d'oiseau entre deux points (formule de Haversine, en mètres)
function distanceMeters([lat1, lng1], [lat2, lng2]) {
  const R = 6371000;
  const rad = (deg) => (deg * Math.PI) / 180;
  const a =
    Math.sin(rad(lat2 - lat1) / 2) ** 2 +
    Math.cos(rad(lat1)) *
      Math.cos(rad(lat2)) *
      Math.sin(rad(lng2 - lng1) / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

// Longueur de la ligne brisée qui relie les arrêts
function straightLength(points) {
  let total = 0;
  for (let i = 1; i < points.length; i++) {
    total += distanceMeters(points[i - 1], points[i]);
  }
  return total;
}

// ===== 5. DEMANDER LE TRACÉ SUR ROUTE À OSRM =====
async function fetchRoad(points) {
  // OSRM attend "longitude,latitude" : l'inverse de Leaflet
  const coordinates = points.map(([lat, lng]) => `${lng},${lat}`).join(";");
  // continue_straight=true : le véhicule ne fait pas demi-tour à un arrêt
  const url = `${OSRM_URL}/${coordinates}?overview=full&geometries=geojson&continue_straight=true`;

  const response = await fetch(url, { headers: { "User-Agent": USER_AGENT } });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);

  const data = await response.json();
  if (data.code !== "Ok" || !data.routes?.[0]) {
    throw new Error(data.message ?? data.code);
  }

  const route = data.routes[0];
  // Le tracé arrive en [lng, lat] : on le remet en [lat, lng], arrondi à 5 décimales
  const coords = route.geometry.coordinates.map(([lng, lat]) => [
    Number(lat.toFixed(5)),
    Number(lng.toFixed(5)),
  ]);
  return { coords, distance: route.distance };
}

// ===== 6. BOUCLE PRINCIPALE : une ligne après l'autre =====
let calls = 0;

for (const line of lines) {
  const points = getPoints(line);

  if (points.length < 2) {
    console.log(`- ${line.id} : moins de 2 arrêts placés, ignorée`);
    continue;
  }

  const key = makeKey(points);
  if (routes[line.id]?.key === key) {
    console.log(`= ${line.id} : déjà à jour`);
    continue;
  }

  // Pause entre deux requêtes, pour respecter le règlement du serveur
  if (calls > 0) await sleep(PAUSE_MS);
  calls++;

  try {
    const { coords, distance } = await fetchRoad(points);
    routes[line.id] = { key, coords };

    // Un tracé bien plus long que la ligne brisée trahit souvent un détour
    // (arrêt du mauvais côté de la route, par exemple)
    const ratio = distance / straightLength(points);
    const warning =
      ratio > 1.8 ? "  ⚠ tracé très long : vérifie la position des arrêts" : "";
    console.log(
      `+ ${line.id} : ${points.length} arrêts, ${(distance / 1000).toFixed(1)} km, ${coords.length} points${warning}`,
    );
  } catch (error) {
    console.log(
      `! ${line.id} : échec (${error.message}), l'ancien tracé est conservé`,
    );
  }
}

// ===== 7. NETTOYAGE ET SAUVEGARDE =====
// On retire les tracés des lignes qui n'existent plus
const lineIds = new Set(lines.map((line) => line.id));
for (const id of Object.keys(routes)) {
  if (!lineIds.has(id)) delete routes[id];
}

writeFileSync(routesUrl, JSON.stringify(routes));
console.log(`\nTerminé : ${Object.keys(routes).length} tracés enregistrés.`);