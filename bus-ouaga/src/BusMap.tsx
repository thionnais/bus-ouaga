// ===== 1. IMPORTS : les outils dont on a besoin =====
import { useEffect, useMemo, useState } from "react";
import {
  MapContainer,
  TileLayer,
  CircleMarker,
  Popup,
  Polyline,
  useMap,
  ZoomControl,
} from "react-leaflet";

import "leaflet/dist/leaflet.css";
import type { Stop, Line } from "./types";
import { FARE_FCFA } from "./constants";
import stopsData from "./data/stops.json";
import linesData from "./data/lines.json";
import { getDayType, getNextDepartures, DAY_LABELS } from "./timetable";
import { findNearestStops, formatDistance } from "./geo";
import type { NearbyStop } from "./geo";
import FloatingPanel from "./FloatingPanel";
import routesData from "./data/routes.json";

// ===== 2. DONNÉES : on lit les fichiers JSON =====
const stops = stopsData as Stop[];
const lines = linesData as Line[];
// Tracés sur route, calculés par le script (clé = identifiant de la ligne)
const routes = routesData as Record<
  string,
  { key: string; coords: [number, number][] }
>;

// Dictionnaire pour retrouver un arrêt à partir de son id
const stopsById = new Map(stops.map((stop) => [stop.id, stop]));

// Une couleur par ligne (on recommence au début s'il y a plus de lignes)
const lineColors = [
  "#e63946", "#2a9d8f", "#f4a261", "#457b9d",
  "#8338ec", "#fb5607", "#06a77d", "#6c757d",
  "#ffbe0b", "#d90368", "#3a86ff", "#7f5539",
];

// ===== 3. OUTIL : vérifier qu'un arrêt a des coordonnées GPS =====
type LocatedStop = Stop & { lat: number; lng: number };

const hasCoords = (stop: Stop | undefined): stop is LocatedStop =>
  stop !== undefined && stop.lat !== undefined && stop.lng !== undefined;

// ===== 3c. OUTIL : les lignes qui passent par un arrêt =====
// Set enlève les doublons (sinon on lirait "UO1, UO1, UO1")
function linesAtStop(stopId: string): string {
  const numbers = lines
    .filter((line) => line.stopIds.includes(stopId))
    .map((line) => line.number);
  return [...new Set(numbers)].join(", ");
}
// ===== 3b. COMPOSANT : cadre la carte sur la ligne sélectionnée =====
// Il n'affiche rien : il commande la carte quand la liste de positions change.
function FitToLine({ positions }: { positions: [number, number][] }) {
  const map = useMap(); // accès à la carte Leaflet

  useEffect(() => {
    // On ne zoome que s'il y a au moins deux points à encadrer
    if (positions.length >= 2) {
      map.fitBounds(positions, { padding: [40, 40] }); // marge de 40 px
    }
  }, [map, positions]);

  return null;
}

// ===== 4. COMPOSANT PRINCIPAL =====
export default function BusMap() {
   // --- 4a. ÉTAT : quelle ligne est sélectionnée (null = aucune) ---
  const [selectedLineId, setSelectedLineId] = useState<string | null>(null);

  // La ligne sélectionnée (undefined si aucune)
  const selectedLine = lines.find((line) => line.id === selectedLineId);
  // Positions des arrêts de la ligne sélectionnée (useMemo : recalculé seulement
  // quand la ligne change, sinon la carte se recadrerait à chaque affichage)
  const selectedPositions = useMemo(
    () =>
      selectedLine
        ? selectedLine.stopIds
            .map((id) => stopsById.get(id))
            .filter(hasCoords)
            .map((stop) => [stop.lat, stop.lng] as [number, number])
        : [],
    [selectedLine],
  );

  // L'heure actuelle et le type de jour (jour ouvrable, samedi, dimanche/férié)
  const now = new Date();
  const dayType = getDayType(now);

  // Horaires de la ligne sélectionnée (undefined si pas encore disponibles)
  const timetable = selectedLine?.timetable;

  // --- 4a-bis. POSITION DE L'UTILISATRICE ET ARRÊTS PROCHES ---
  const [nearby, setNearby] = useState<NearbyStop[]>([]);
  const [userPos, setUserPos] = useState<[number, number] | null>(null);
  const [geoMessage, setGeoMessage] = useState<string | null>(null);

  // Demande la position au navigateur (une autorisation est demandée à l'utilisatrice)
  function locateMe() {
    if (!navigator.geolocation) {
      setGeoMessage("La géolocalisation n'est pas disponible sur cet appareil.");
      return;
    }
    setGeoMessage("Recherche de votre position...");

    navigator.geolocation.getCurrentPosition(
      // Succès : on garde la position et on calcule les arrêts proches
      (position) => {
        const { latitude, longitude } = position.coords;
        setUserPos([latitude, longitude]);
        setNearby(findNearestStops(latitude, longitude, stops));
        setGeoMessage(null);
      },
      // Échec : refus de l'autorisation, pas de signal, etc.
      () =>
        setGeoMessage(
          "Impossible d'obtenir votre position. Vérifiez que la localisation est autorisée.",
        ),
    );
  }

  return (
    // --- 4b. MISE EN PAGE : panneau à gauche + carte à droite ---
        <div className="app">
      {/* ===== PANNEAU DE GAUCHE ===== */}
         <FloatingPanel title="Lignes">

             {/* Tarif : valable pour les lignes ordinaires seulement (info du site SOTRACO) */}
        <p>Ticket à la course : {FARE_FCFA} F sur les lignes ordinaires</p>

        {/* Bouton : trouver les arrêts les plus proches de l'utilisatrice */}
        <button
          onClick={locateMe}
          style={{ width: "100%", padding: 6, marginBottom: 8, cursor: "pointer" }}
        >
          Arrêts proches de moi
        </button>
        {geoMessage && <p>{geoMessage}</p>}

               {/* Les 3 arrêts les plus proches, avec leur distance et leurs lignes */}
        {nearby.length > 0 && (
          <ul>
            {nearby.map(({ stop, distance }) => (
              <li key={stop.id} style={{ marginBottom: 4 }}>
                <strong>{stop.name}</strong> : {formatDistance(distance)}
                <br />
                Lignes : {linesAtStop(stop.id)}
              </li>
            ))}
          </ul>
        )}

        {/* Honnêteté : ce n'est pas la distance à pied */}
        {nearby.length > 0 && (
          <p style={{ fontSize: 12, color: "#666" }}>
            Distances à vol d'oiseau : le trajet à pied peut être plus long.
          </p>
        )}

        {/* Un bouton par ligne : un clic sélectionne ou désélectionne */}
        {lines.map((line, index) => (
          <button
            key={line.id}
            onClick={() =>
              setSelectedLineId(line.id === selectedLineId ? null : line.id)
            }
            style={{
              display: "block",
              width: "100%",
              marginBottom: 4,
              padding: 6,
              textAlign: "left",
              cursor: "pointer",
              border: `3px solid ${lineColors[index % lineColors.length]}`,
              background: line.id === selectedLineId ? "#eee" : "white",
              borderRadius: 6,
            }}
          >
            Ligne {line.number} : {line.from} - {line.to}
          </button>
        ))}

        {/* Liste des arrêts, seulement si une ligne est sélectionnée */}
        {selectedLine && (
          <>
            {/* Prochains départs, dans les deux sens (si les horaires existent) */}
            {timetable ? (
              <>
               {/* Les heures sont celles des départs aux terminus, pas aux arrêts intermédiaires */}
                <h3>Prochains départs au terminus</h3>
                <p>Horaire : {DAY_LABELS[dayType]}</p>
                <p style={{ fontSize: 12, color: "#666" }}>
                  Heures de départ aux terminus, elles peuvent varier selon
                  la circulation.
                </p>

                {(["forward", "backward"] as const).map((direction) => {
                  const departures = getNextDepartures(
                    timetable[dayType][direction],
                    now,
                  );
                  return (
                    <div key={direction}>
                      <strong>
                        {direction === "forward"
                          ? `${selectedLine.from} → ${selectedLine.to}`
                          : `${selectedLine.to} → ${selectedLine.from}`}
                      </strong>
                      {departures.length === 0 ? (
                        <p>Plus de départ aujourd'hui</p>
                      ) : (
                        <ul>
                          {departures.map((d) => (
                            <li key={d.time}>
                              {d.time} (dans {d.inMinutes} min)
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  );
                })}
              </>
            ) : (
              <p>Horaires bientôt disponibles.</p>
            )}
            
            <h3>Arrêts</h3>
            <ol>
              {selectedLine.stopIds.map((id) => (
                <li key={id}>{stopsById.get(id)?.name ?? "Arrêt inconnu"}</li>
              ))}
            </ol>
          </>
        )}
          {/* Abréviations utilisées sur le site de la SOTRACO */}
          <p style={{ fontSize: 12, color: "#666", marginTop: 24 }}>
            UJKZ : Université Joseph Ki-Zerbo
          </p>
          <p style={{ fontSize: 12, color: "#666" }}>
          UTS : Université Thomas Sankara
          </p>
       </FloatingPanel>

      {/* ===== CARTE À DROITE ===== */}
       <div className="map-area">
       <MapContainer
        center={[12.37, -1.52]}
        zoom={13}
        zoomControl={false}
        style={{ height: "100%", width: "100%" }}
        >
          {/* Fond de carte OpenStreetMap */}
          <TileLayer
            attribution="&copy; OpenStreetMap contributors"
            url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
          />
          
         {/* Boutons + et − déplacés en bas à droite, hors du chemin du panneau */}
          <ZoomControl position="bottomright" />
          {/* Cadre la carte sur la ligne choisie dans le panneau */}
          <FitToLine positions={selectedPositions} />
          
          {/* Tracé de chaque ligne (seulement avec les arrêts géolocalisés) */}
          {lines.map((line, index) => {
            // Positions des arrêts placés (utilisées si le tracé sur route manque)
            const stopPositions = line.stopIds
              .map((id) => stopsById.get(id))
              .filter(hasCoords)
              .map((stop) => [stop.lat, stop.lng] as [number, number]);

            // On préfère le tracé sur route, sinon des traits droits
            const positions = routes[line.id]?.coords ?? stopPositions;

            const isSelected = line.id === selectedLineId;
            const isVisible = selectedLineId === null || isSelected;

            return (
              <Polyline
                key={line.id}
                positions={positions}
                pathOptions={{
                  color: lineColors[index % lineColors.length],
                  weight: isSelected ? 7 : 4,
                  opacity: isVisible ? 1 : 0.2,
                }}
              />
            );
          })}

          {/* Un rond par arrêt géolocalisé, avec son nom au clic */}
          {stops.filter(hasCoords).map((stop) => (
            <CircleMarker
              key={stop.id}
              center={[stop.lat, stop.lng]}
              radius={8}
            >
              <Popup>{stop.name}</Popup>
            </CircleMarker>
          ))}
         {/* Point vert : la position de l'utilisatrice */}
          {userPos && (
            <CircleMarker
              center={userPos}
              radius={10}
              pathOptions={{ color: "#2b9348", fillOpacity: 0.8 }}
            >
              <Popup>Vous êtes ici</Popup>
            </CircleMarker>
          )}

        </MapContainer>
      </div>
    </div>
  );
}