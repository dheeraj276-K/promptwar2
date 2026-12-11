import { CAMPUS_ZONES, CampusZone, ItemReport } from '../types/domain.js';

const EARTH_RADIUS_METERS = 6371000;

function toRadians(deg: number): number {
  return (deg * Math.PI) / 180;
}

/**
 * Agent 3: Location Intelligence Agent
 * Calculates Haversine great-circle distance in meters between two coordinates.
 */
export function calculateDistanceMeters(
  a: { lat: number; lng: number },
  b: { lat: number; lng: number }
): number {
  const dLat = toRadians(b.lat - a.lat);
  const dLng = toRadians(b.lng - a.lng);
  const lat1 = toRadians(a.lat);
  const lat2 = toRadians(b.lat);

  const sinLat = Math.sin(dLat / 2);
  const sinLng = Math.sin(dLng / 2);
  const h = sinLat * sinLat + Math.cos(lat1) * Math.cos(lat2) * sinLng * sinLng;
  const c = 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
  return Math.round(EARTH_RADIUS_METERS * c);
}

export function formatDistance(meters: number): string {
  if (meters < 1000) {
    return `${meters} m`;
  }
  return `${(meters / 1000).toFixed(2)} km`;
}

/**
 * Privacy guard: rounds public coordinates to ~35m campus grid resolution so
 * exact personal coordinates or sensitive storage rooms are never publicly exposed.
 */
export function applyPublicLocationPrivacy(lat: number, lng: number): { lat: number; lng: number } {
  const grid = 0.0003;
  return {
    lat: Number((Math.round(lat / grid) * grid).toFixed(5)),
    lng: Number((Math.round(lng / grid) * grid).toFixed(5)),
  };
}

export function calculateLocationCompatibility(distanceMeters: number): number {
  if (distanceMeters <= 120) return 100;
  if (distanceMeters <= 300) return 85;
  if (distanceMeters <= 600) return 65;
  if (distanceMeters <= 1200) return 40;
  if (distanceMeters <= 2500) return 20;
  return 5;
}

export function findNearestCampusZone(
  lat: number,
  lng: number
): { zone: CampusZone; distanceMeters: number } {
  let bestZone = CAMPUS_ZONES[0];
  let bestDistance = calculateDistanceMeters(
    { lat, lng },
    { lat: bestZone.lat, lng: bestZone.lng }
  );

  for (let i = 1; i < CAMPUS_ZONES.length; i++) {
    const z = CAMPUS_ZONES[i];
    const dist = calculateDistanceMeters({ lat, lng }, { lat: z.lat, lng: z.lng });
    if (dist < bestDistance) {
      bestDistance = dist;
      bestZone = z;
    }
  }
  return { zone: bestZone, distanceMeters: bestDistance };
}

export function findNearbyReports(
  origin: { lat: number; lng: number },
  reports: ItemReport[],
  maxRadiusMeters = 800
): Array<{ report: ItemReport; distanceMeters: number }> {
  return reports
    .map((report) => ({
      report,
      distanceMeters: calculateDistanceMeters(origin, {
        lat: report.approximateLat,
        lng: report.approximateLng,
      }),
    }))
    .filter((entry) => entry.distanceMeters <= maxRadiusMeters)
    .sort((a, b) => a.distanceMeters - b.distanceMeters);
}
