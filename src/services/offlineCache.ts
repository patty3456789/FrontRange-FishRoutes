import type {
  BasemapType,
  MapViewportInfo,
  OfflineSnapshotMeta,
  UsgsGaugeReading,
} from '../types';
import { getAllCachedWeather } from './weatherApi';

const DB_NAME = 'frflow_offline_db';
const DB_VERSION = 1;
const STORE_NAME = 'snapshots';
const META_KEY = 'frflow_offline_meta_v1';
const TILE_CACHE_NAME = 'frflow-tiles-v1';
const DATA_CACHE_NAME = 'frflow-data-v1';
const MAX_TILES_PER_BATCH = 160;

const DATA_URLS = [
  '/data/public_lands.json',
  '/data/colorado_lakes.json',
  '/data/colorado_rivers.json',
  '/data/gold_medal_streams.json',
];

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function saveGaugeSnapshotToIdb(
  gauges: Record<string, UsgsGaugeReading>
): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(
        {
          savedAt: new Date().toISOString(),
          gauges,
          weather: getAllCachedWeather(),
        },
        'latest_snapshot'
      );
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // Non-fatal in private browsing modes
  }
}

export async function loadGaugeSnapshotFromIdb(): Promise<Record<string, UsgsGaugeReading> | null> {
  try {
    const db = await openDb();
    const data = await new Promise<{ gauges?: Record<string, UsgsGaugeReading> } | undefined>(
      (resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const req = tx.objectStore(STORE_NAME).get('latest_snapshot');
        req.onsuccess = () => resolve(req.result as { gauges?: Record<string, UsgsGaugeReading> } | undefined);
        req.onerror = () => reject(req.error);
      }
    );
    db.close();
    if (!data?.gauges) return null;
    const marked: Record<string, UsgsGaugeReading> = {};
    for (const [k, v] of Object.entries(data.gauges)) {
      marked[k] = { ...v, isCached: true };
    }
    return marked;
  } catch {
    return null;
  }
}

export function loadOfflineSnapshotMeta(): OfflineSnapshotMeta | null {
  try {
    const raw = localStorage.getItem(META_KEY);
    return raw ? (JSON.parse(raw) as OfflineSnapshotMeta) : null;
  } catch {
    return null;
  }
}

function latLngToTile(lat: number, lng: number, zoom: number): { x: number; y: number } {
  const latRad = (lat * Math.PI) / 180;
  const n = Math.pow(2, zoom);
  const x = Math.floor(((lng + 180) / 360) * n);
  const y = Math.floor(
    ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n
  );
  return {
    x: Math.max(0, Math.min(n - 1, x)),
    y: Math.max(0, Math.min(n - 1, y)),
  };
}

function buildTileUrlsForViewport(
  vp: MapViewportInfo,
  basemap: BasemapType
): { urls: string[]; minZ: number; maxZ: number } {
  const maxAllowed = basemap === 'topo' ? 16 : 17;
  const minZ = Math.max(6, Math.min(Math.round(vp.zoom), maxAllowed));
  const targetMaxZ = Math.min(minZ + 2, maxAllowed);

  const subdomains = ['a', 'b', 'c'];
  const urls: string[] = [];
  let actualMaxZ = minZ;

  for (let z = minZ; z <= targetMaxZ; z++) {
    const nw = latLngToTile(vp.north, vp.west, z);
    const se = latLngToTile(vp.south, vp.east, z);
    const levelUrls: string[] = [];
    for (let x = nw.x; x <= se.x; x++) {
      for (let y = nw.y; y <= se.y; y++) {
        const s = subdomains[(x + y) % subdomains.length];
        const url =
          basemap === 'topo'
            ? `https://${s}.tile.opentopomap.org/${z}/${x}/${y}.png`
            : `https://${s}.tile.openstreetmap.org/${z}/${x}/${y}.png`;
        levelUrls.push(url);
      }
    }
    if (urls.length + levelUrls.length > MAX_TILES_PER_BATCH) {
      // Take what fits cleanly within batch cap so mobile Safari stays responsive
      const remaining = MAX_TILES_PER_BATCH - urls.length;
      if (remaining > 0) {
        urls.push(...levelUrls.slice(0, remaining));
        actualMaxZ = z;
      }
      break;
    }
    urls.push(...levelUrls);
    actualMaxZ = z;
  }

  return { urls, minZ, maxZ: actualMaxZ };
}

export async function cacheMapAreaForOffline(
  viewport: MapViewportInfo,
  basemap: BasemapType,
  gauges: Record<string, UsgsGaugeReading>,
  onProgress?: (done: number, total: number) => void
): Promise<OfflineSnapshotMeta> {
  // 1. Save live gauge + weather snapshot into IndexedDB
  await saveGaugeSnapshotToIdb(gauges);

  // 2. Warm GeoJSON data layers in Cache Storage
  let dataLayersCached = 0;
  if ('caches' in window) {
    try {
      const dataCache = await caches.open(DATA_CACHE_NAME);
      for (const url of DATA_URLS) {
        const existing = await dataCache.match(url);
        if (existing) {
          dataLayersCached++;
          continue;
        }
        try {
          const res = await fetch(url);
          if (res.ok) {
            await dataCache.put(url, res.clone());
            dataLayersCached++;
          }
        } catch {
          // Skip unavailable data file
        }
      }
    } catch {
      // Ignore cache API errors
    }
  }

  // 3. Pre-cache visible map tiles (current zoom through zoom + 2)
  const { urls, minZ, maxZ } = buildTileUrlsForViewport(viewport, basemap);
  let tileCount = 0;
  let failedTileCount = 0;

  if ('caches' in window && urls.length > 0) {
    const tileCache = await caches.open(TILE_CACHE_NAME);
    const CONCURRENCY = 6;
    let cursor = 0;

    const worker = async () => {
      while (cursor < urls.length) {
        const idx = cursor++;
        const url = urls[idx];
        try {
          const hit = await tileCache.match(url);
          if (hit) {
            tileCount++;
          } else {
            const req = new Request(url, { mode: 'no-cors' });
            const res = await fetch(req);
            if (res.ok || res.type === 'opaque') {
              await tileCache.put(url, res);
              tileCount++;
            } else {
              failedTileCount++;
            }
          }
        } catch {
          failedTileCount++;
        }
        onProgress?.(tileCount + failedTileCount, urls.length);
      }
    };

    await Promise.all(Array.from({ length: CONCURRENCY }, () => worker()));
  }

  const meta: OfflineSnapshotMeta = {
    savedAt: new Date().toISOString(),
    tileCount,
    failedTileCount,
    zoomRange: minZ === maxZ ? `z${minZ}` : `z${minZ}–z${maxZ}`,
    basemap,
    gaugeCount: Object.keys(gauges).length,
    dataLayersCached,
  };

  try {
    localStorage.setItem(META_KEY, JSON.stringify(meta));
  } catch {
    // Ignore storage quota errors
  }

  return meta;
}

// ---------------------------------------------------------------------------
// Gaia GPS-Style Custom Polygon Offline Area Packs (z11–z15)
// ---------------------------------------------------------------------------

const PACKS_STORAGE_KEY = 'frflow_offline_packs_v1';
const MAX_POLYGON_TILES = 450;

export function viewportToPolygon(vp: MapViewportInfo): [number, number][] {
  return [
    [vp.north, vp.west],
    [vp.north, vp.east],
    [vp.south, vp.east],
    [vp.south, vp.west],
  ];
}

function tileToBounds(x: number, y: number, z: number): {
  north: number;
  south: number;
  west: number;
  east: number;
} {
  const n = Math.pow(2, z);
  const west = (x / n) * 360 - 180;
  const east = ((x + 1) / n) * 360 - 180;
  const north = (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / n))) * 180) / Math.PI;
  const south = (Math.atan(Math.sinh(Math.PI * (1 - (2 * (y + 1)) / n))) * 180) / Math.PI;
  return { north, south, west, east };
}

function pointInPolygon(lat: number, lng: number, polygon: [number, number][]): boolean {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const yi = polygon[i][0];
    const xi = polygon[i][1];
    const yj = polygon[j][0];
    const xj = polygon[j][1];
    const intersect =
      yi > lat !== yj > lat && lng < ((xj - xi) * (lat - yi)) / (yj - yi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function tileIntersectsPolygon(
  x: number,
  y: number,
  z: number,
  polygon: [number, number][]
): boolean {
  const b = tileToBounds(x, y, z);
  const cLat = (b.north + b.south) / 2;
  const cLng = (b.west + b.east) / 2;

  // Center or any corner of tile inside polygon
  if (
    pointInPolygon(cLat, cLng, polygon) ||
    pointInPolygon(b.north, b.west, polygon) ||
    pointInPolygon(b.north, b.east, polygon) ||
    pointInPolygon(b.south, b.west, polygon) ||
    pointInPolygon(b.south, b.east, polygon)
  ) {
    return true;
  }

  // Or any polygon vertex inside tile
  for (const [pLat, pLng] of polygon) {
    if (pLat <= b.north && pLat >= b.south && pLng >= b.west && pLng <= b.east) {
      return true;
    }
  }
  return false;
}

export interface PolygonTileEstimate {
  urls: string[];
  totalCount: number;
  cappedCount: number;
  estimatedMb: number;
  isCapped: boolean;
}

export function estimatePolygonTiles(
  polygon: [number, number][],
  minZoom: number,
  maxZoom: number,
  basemap: BasemapType
): PolygonTileEstimate {
  if (polygon.length < 3) {
    return { urls: [], totalCount: 0, cappedCount: 0, estimatedMb: 0, isCapped: false };
  }

  let south = Infinity;
  let north = -Infinity;
  let west = Infinity;
  let east = -Infinity;
  for (const [lat, lng] of polygon) {
    if (lat < south) south = lat;
    if (lat > north) north = lat;
    if (lng < west) west = lng;
    if (lng > east) east = lng;
  }

  const subdomains = ['a', 'b', 'c'];
  const urls: string[] = [];
  let totalCount = 0;

  for (let z = minZoom; z <= maxZoom; z++) {
    const nw = latLngToTile(north, west, z);
    const se = latLngToTile(south, east, z);
    for (let x = nw.x; x <= se.x; x++) {
      for (let y = nw.y; y <= se.y; y++) {
        if (!tileIntersectsPolygon(x, y, z, polygon)) continue;
        totalCount++;
        if (urls.length < MAX_POLYGON_TILES) {
          const s = subdomains[(x + y) % subdomains.length];
          const url =
            basemap === 'topo'
              ? `https://${s}.tile.opentopomap.org/${z}/${x}/${y}.png`
              : `https://${s}.tile.openstreetmap.org/${z}/${x}/${y}.png`;
          urls.push(url);
        }
      }
    }
  }

  const kbPerTile = basemap === 'topo' ? 28 : 18;
  const cappedCount = urls.length;
  const estimatedMb = Math.max(0.1, Math.round(((cappedCount * kbPerTile) / 1024) * 10) / 10);

  return {
    urls,
    totalCount,
    cappedCount,
    estimatedMb,
    isCapped: totalCount > MAX_POLYGON_TILES,
  };
}

export function loadOfflineAreaPacks(): import('../types').OfflineAreaPack[] {
  try {
    const raw = localStorage.getItem(PACKS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as import('../types').OfflineAreaPack[]) : [];
  } catch {
    return [];
  }
}

function persistOfflineAreaPacks(packs: import('../types').OfflineAreaPack[]): void {
  try {
    localStorage.setItem(PACKS_STORAGE_KEY, JSON.stringify(packs));
  } catch {
    // Ignore storage quota errors
  }
}

export async function downloadOfflineAreaPack(params: {
  name: string;
  polygon: [number, number][];
  basemap: BasemapType;
  minZoom: number;
  maxZoom: number;
  gauges: Record<string, UsgsGaugeReading>;
  onProgress?: (done: number, total: number) => void;
}): Promise<import('../types').OfflineAreaPack> {
  const { name, polygon, basemap, minZoom, maxZoom, gauges, onProgress } = params;

  // 1. Save live gauges & cached weather snapshot to IndexedDB
  await saveGaugeSnapshotToIdb(gauges);

  // 2. Ensure statewide GeoJSON layers are warmed in Cache Storage
  let dataLayersCached = 0;
  if ('caches' in window) {
    try {
      const dataCache = await caches.open(DATA_CACHE_NAME);
      for (const url of DATA_URLS) {
        const hit = await dataCache.match(url);
        if (hit) {
          dataLayersCached++;
          continue;
        }
        try {
          const res = await fetch(url);
          if (res.ok) {
            await dataCache.put(url, res.clone());
            dataLayersCached++;
          }
        } catch {
          // Skip unavailable layer
        }
      }
    } catch {
      // Ignore cache API errors
    }
  }

  // 3. Download tiles intersecting custom polygon across [minZoom..maxZoom]
  const est = estimatePolygonTiles(polygon, minZoom, maxZoom, basemap);
  const { urls } = est;
  let tileCount = 0;
  let failedTileCount = 0;
  const cachedUrls: string[] = [];

  if ('caches' in window && urls.length > 0) {
    const tileCache = await caches.open(TILE_CACHE_NAME);
    const CONCURRENCY = 6;
    let cursor = 0;

    const worker = async () => {
      while (cursor < urls.length) {
        const idx = cursor++;
        const url = urls[idx];
        try {
          const hit = await tileCache.match(url);
          if (hit) {
            tileCount++;
            cachedUrls.push(url);
          } else {
            const req = new Request(url, { mode: 'no-cors' });
            const res = await fetch(req);
            if (res.ok || res.type === 'opaque') {
              await tileCache.put(url, res);
              tileCount++;
              cachedUrls.push(url);
            } else {
              failedTileCount++;
            }
          }
        } catch {
          failedTileCount++;
        }
        onProgress?.(tileCount + failedTileCount, urls.length);
      }
    };

    await Promise.all(Array.from({ length: CONCURRENCY }, () => worker()));
  }

  const pack: import('../types').OfflineAreaPack = {
    id: `pack_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    name: name.trim() || 'Colorado Canyon Area',
    polygon,
    basemap,
    minZoom,
    maxZoom,
    tileCount,
    failedTileCount,
    estimatedMb: est.estimatedMb,
    savedAt: new Date().toISOString(),
    gaugeCount: Object.keys(gauges).length,
    dataLayersCached,
    tileUrls: cachedUrls,
  };

  const existing = loadOfflineAreaPacks();
  persistOfflineAreaPacks([pack, ...existing]);
  return pack;
}

export async function deleteOfflineAreaPack(
  packId: string
): Promise<import('../types').OfflineAreaPack[]> {
  const current = loadOfflineAreaPacks();
  const target = current.find((p) => p.id === packId);
  const remaining = current.filter((p) => p.id !== packId);
  persistOfflineAreaPacks(remaining);

  if (target && 'caches' in window) {
    try {
      const sharedUrls = new Set<string>();
      for (const p of remaining) {
        for (const u of p.tileUrls) sharedUrls.add(u);
      }
      const tileCache = await caches.open(TILE_CACHE_NAME);
      for (const url of target.tileUrls) {
        if (!sharedUrls.has(url)) {
          await tileCache.delete(url);
        }
      }
    } catch {
      // Ignore cache delete errors
    }
  }

  return remaining;
}

