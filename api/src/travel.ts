// Real travel times between a few places, from the free OSRM server of FOSSGIS (OpenStreetMap data).
// Asked only when a person presses the button; one request for all places at once. The person's
// place is rounded to about 100 m and sent without anything else about them.

import { ApiError } from "./validate";

export const TRAVEL_MODES = { car: "routed-car", bike: "routed-bike", foot: "routed-foot" } as const;
export type TravelMode = keyof typeof TRAVEL_MODES;
const SERVER = "https://routing.openstreetmap.de";
const MAX_PLACES = 10;
const TIMEOUT_MS = 8000;

interface Point {
  lat: number;
  lon: number;
}

const bad = (message: string) => new ApiError(400, "invalid_parameter", message);

function point(raw: any, digits: number): Point {
  const lat = raw?.lat, lon = raw?.lon;
  if (typeof lat !== "number" || typeof lon !== "number" || !(Math.abs(lat) <= 90) || !(Math.abs(lon) <= 180)) throw bad("Svako mjesto mora imati lat i lon.");
  const f = 10 ** digits;
  return { lat: Math.round(lat * f) / f, lon: Math.round(lon * f) / f };
}

export function travelRequest(body: any): { mode: TravelMode; points: Point[] } {
  if (typeof body !== "object" || body === null) throw bad("Tijelo zahtjeva mora biti JSON objekt.");
  const mode = body.mode ?? "car";
  if (typeof mode !== "string" || !Object.hasOwn(TRAVEL_MODES, mode)) throw bad('Parametar mode mora biti "car", "bike" ili "foot".');
  if (!Array.isArray(body.to) || !body.to.length || body.to.length > MAX_PLACES) throw bad(`Polje to mora imati od 1 do ${MAX_PLACES} mjesta.`);
  return { mode: mode as TravelMode, points: [point(body.from, 3), ...body.to.map((p: any) => point(p, 4))] };
}

/** Minutes and km from every place to every other; the first place is `from`. null = no way found. */
export async function travel(mode: TravelMode, points: Point[], get: typeof fetch = fetch) {
  const busy = new ApiError(503, "travel_unavailable", "Vrijeme puta trenutačno nije dostupno. Pokušajte malo kasnije.");
  let data: any;
  try {
    const r = await get(`${SERVER}/${TRAVEL_MODES[mode]}/table/v1/driving/${points.map((p) => `${p.lon},${p.lat}`).join(";")}?annotations=duration,distance`, {
      headers: { "User-Agent": "CijeneApp/1.0 (supermarket price comparison)" },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!r.ok) throw busy;
    data = await r.json();
  } catch {
    throw busy;
  }
  const n = points.length;
  const table = (t: any, by: number, digits: number) => {
    if (!Array.isArray(t) || t.length !== n) throw busy;
    const f = 10 ** digits;
    return t.map((row: any) => Array.from({ length: n }, (_, i) => (typeof row?.[i] === "number" ? Math.round((row[i] / by) * f) / f : null)));
  };
  if (data?.code !== "Ok") throw busy;
  return { mode, minutes: table(data.durations, 60, 1), km: table(data.distances, 1000, 2) };
}
