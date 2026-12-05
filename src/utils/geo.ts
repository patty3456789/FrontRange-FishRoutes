import type { Geometry } from 'geojson';
import { GAUGE_STATIONS } from '../data/coloradoRivers';
import type { GaugeStationMeta } from '../types';

export type BBox4 = [number, number, number, number]; // [minLat, minLng, maxLat, maxLng]

export function haversineMiles(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 3958.8; // Earth radius in miles
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

export function computePolylineMiles(coords: [number, number][]): number {
  if (coords.length < 2) return 0;
  let total = 0;
  for (let i = 1; i < coords.length; i++) {
    total += haversineMiles(coords[i - 1][0], coords[i - 1][1], coords[i][0], coords[i][1]);
  }
  return Math.round(total * 100) / 100;
}

export function computeGeometryBBox(geom: Geometry | null | undefined): BBox4 | null {
  if (!geom) return null;
  let minLat = Infinity;
  let minLng = Infinity;
  let maxLat = -Infinity;
  let maxLng = -Infinity;

  const visitCoord = (c: number[]) => {
    const lng = c[0];
    const lat = c[1];
    if (typeof lat !== 'number' || typeof lng !== 'number') return;
    if (lat < minLat) minLat = lat;
    if (lat > maxLat) maxLat = lat;
    if (lng < minLng) minLng = lng;
    if (lng > maxLng) maxLng = lng;
  };

  const walk = (arr: unknown, depth: number) => {
    if (!Array.isArray(arr)) return;
    if (depth === 0) {
      visitCoord(arr as number[]);
      return;
    }
    for (let i = 0; i < arr.length; i++) {
      walk(arr[i], depth - 1);
    }
  };

  switch (geom.type) {
    case 'Point':
      walk(geom.coordinates, 0);
      break;
    case 'LineString':
    case 'MultiPoint':
      walk(geom.coordinates, 1);
      break;
    case 'Polygon':
    case 'MultiLineString':
      walk(geom.coordinates, 2);
      break;
    case 'MultiPolygon':
      walk(geom.coordinates, 3);
      break;
    case 'GeometryCollection':
      for (const child of geom.geometries) {
        const b = computeGeometryBBox(child);
        if (b) {
          if (b[0] < minLat) minLat = b[0];
          if (b[1] < minLng) minLng = b[1];
          if (b[2] > maxLat) maxLat = b[2];
          if (b[3] > maxLng) maxLng = b[3];
        }
      }
      break;
  }

  if (!Number.isFinite(minLat) || !Number.isFinite(minLng)) return null;
  return [minLat, minLng, maxLat, maxLng];
}

export function bboxIntersects(a: BBox4, south: number, west: number, north: number, east: number): boolean {
  return a[2] >= south && a[0] <= north && a[3] >= west && a[1] <= east;
}

export function bboxCenter(b: BBox4): [number, number] {
  return [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2];
}

export function findNearestGauge(
  lat: number,
  lng: number
): { station: GaugeStationMeta; distanceMiles: number } {
  let best = GAUGE_STATIONS[0];
  let bestDist = Infinity;
  for (const st of GAUGE_STATIONS) {
    const d = haversineMiles(lat, lng, st.lat, st.lng);
    if (d < bestDist) {
      bestDist = d;
      best = st;
    }
  }
  return { station: best, distanceMiles: Math.round(bestDist * 10) / 10 };
}

export function getMidpointLatLng(coords: [number, number][]): [number, number] {
  const mid = coords[Math.floor(coords.length / 2)];
  return [mid[1], mid[0]];
}

export function formatCoords(lat: number, lng: number): string {
  const ns = lat >= 0 ? 'N' : 'S';
  const ew = lng >= 0 ? 'E' : 'W';
  return `${Math.abs(lat).toFixed(4)}° ${ns}, ${Math.abs(lng).toFixed(4)}° ${ew}`;
}

export function buildAppleMapsUrl(lat: number, lng: number, label?: string): string {
  const q = label ? `&q=${encodeURIComponent(label)}` : '';
  return `https://maps.apple.com/?daddr=${lat.toFixed(6)},${lng.toFixed(6)}${q}`;
}

export function buildGoogleMapsUrl(lat: number, lng: number): string {
  return `https://www.google.com/maps/dir/?api=1&destination=${lat.toFixed(6)},${lng.toFixed(6)}`;
}

export function buildDirectionsUrl(lat: number, lng: number, label?: string): string {
  const isApple =
    typeof navigator !== 'undefined' && /iphone|ipad|ipod|macintosh/i.test(navigator.userAgent);
  return isApple ? buildAppleMapsUrl(lat, lng, label) : buildGoogleMapsUrl(lat, lng);
}

export function formatTimestamp(iso: string | null): string {
  if (!iso) return 'Unavailable';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return 'Unavailable';
  return date.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

export function formatCfs(cfs: number | null | undefined): string {
  if (cfs == null) return '—';
  return cfs >= 100 ? Math.round(cfs).toLocaleString() : cfs.toFixed(1).replace(/\.0$/, '');
}
