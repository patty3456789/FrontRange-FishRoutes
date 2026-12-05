import {
  DWR_STATION_ABBREVS,
  GAUGE_STATIONS,
  USGS_SITE_IDS,
} from '../data/coloradoRivers';
import type {
  FlowPoint,
  FlowTrend,
  GaugeReadingStatus,
  NearbyGaugeResult,
  UsgsGaugeReading,
} from '../types';
import { haversineMiles } from '../utils/geo';

const CACHE_KEY = 'frflow_usgs_cache_v4';
const MAX_READING_AGE_MS = 7 * 24 * 60 * 60 * 1000; // Ignore multi-year stale archive values

// Bonus year-round winter tailwater gauges used on the Suggestions scouting page
export const EXTRA_TAILWATER_USGS_IDS = [
  '09080400', // Fryingpan River near Ruedi, CO
  '09128000', // Gunnison River below Gunnison Tunnel, CO
] as const;

// Official USGS Instantaneous Values REST API (48-hour window for 48h trend badge + 24h sparkline)
export const USGS_IV_URL = `https://waterservices.usgs.gov/nwis/iv/?format=json&sites=${[...USGS_SITE_IDS, ...EXTRA_TAILWATER_USGS_IDS].join(',')}&parameterCd=00060,00065,00010&period=P2D&siteStatus=all`;

// Colorado Division of Water Resources (CDSS) free live telemetry REST API (year-round winter CFS)
export const DWR_TELEMETRY_URL = `https://dwr.state.co.us/Rest/GET/api/v2/telemetrystations/telemetrystation/?format=json&abbrev=${DWR_STATION_ABBREVS.join(',')}`;

interface UsgsValueItem {
  value: string;
  dateTime: string;
  qualifiers?: string[];
}

interface UsgsTimeSeries {
  sourceInfo?: {
    siteName?: string;
    siteCode?: Array<{ value?: string }>;
    geoLocation?: {
      geogLocation?: {
        latitude?: number;
        longitude?: number;
      };
    };
  };
  variable?: {
    variableCode?: Array<{ value?: string }>;
  };
  values?: Array<{
    value?: UsgsValueItem[];
  }>;
}

interface UsgsResponse {
  value?: {
    timeSeries?: UsgsTimeSeries[];
  };
}

interface DwrStationItem {
  abbrev?: string;
  stationName?: string;
  usgsStationId?: string | null;
  parameter?: string;
  units?: string;
  measValue?: number | null;
  stage?: number | null;
  measDateTime?: string | null;
  flagA?: string | null;
  flagB?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  moreInformation?: string | null;
}

interface DwrResponse {
  ResultList?: DwrStationItem[];
}

interface ParsedUsgsSite {
  siteId: string;
  siteName?: string;
  lat?: number;
  lng?: number;
  cfs: number | null;
  cfsStatus: GaugeReadingStatus;
  cfsIceFlag: boolean;
  gageHeightFt: number | null;
  gageHeightStatus: GaugeReadingStatus;
  waterTempF: number | null;
  waterTempStatus: GaugeReadingStatus;
  timestamp: string | null;
  series24h: FlowPoint[];
  delta24hCfs: number | null;
  min24hCfs: number | null;
  max24hCfs: number | null;
  delta48hCfs: number | null;
  trend48h: FlowTrend;
}

function isUsgsSentinelOrIce(raw: string | undefined, qualifiers?: string[]): boolean {
  if (raw != null) {
    const trimmed = raw.trim().toLowerCase();
    if (trimmed === 'ice' || trimmed === 'ssn' || trimmed === 'eqp' || trimmed === 'dis') {
      return true;
    }
    const num = Number(trimmed);
    // USGS uses -999999 (or <= -99999) as sentinel for Ice / Seasonal / Equipment offline
    if (Number.isFinite(num) && num <= -99999) return true;
  }
  if (Array.isArray(qualifiers)) {
    return qualifiers.some((q) => {
      const lower = q.toLowerCase();
      return (
        lower.includes('ice') ||
        lower === 'ssn' ||
        lower.includes('season') ||
        lower === 'eqp' ||
        lower === 'dis'
      );
    });
  }
  return false;
}

function parseNumeric(raw: string | number | null | undefined, allowNegative = false): number | null {
  if (raw == null || raw === '') return null;
  const num = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isFinite(num) || num <= -99999) return null;
  if (!allowNegative && num < 0) return null;
  return num;
}

function isFreshTimestamp(iso: string | null | undefined): boolean {
  if (!iso) return false;
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return false;
  return Date.now() - t <= MAX_READING_AGE_MS;
}

function classifyTrend(latest: number, baseline: number): FlowTrend {
  const delta = latest - baseline;
  const threshold = Math.max(1.5, baseline * 0.05);
  if (delta >= threshold) return 'Rising';
  if (delta <= -threshold) return 'Dropping';
  return 'Steady';
}

function downsampleSeries(points: FlowPoint[], maxPoints = 32): FlowPoint[] {
  if (points.length <= maxPoints) return points;
  const result: FlowPoint[] = [];
  const step = (points.length - 1) / (maxPoints - 1);
  for (let i = 0; i < maxPoints; i++) {
    const idx = Math.round(i * step);
    result.push(points[idx]);
  }
  return result;
}

export function loadCachedUsgsFlows(): Record<string, UsgsGaugeReading> | null {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Record<string, UsgsGaugeReading>;
    const marked: Record<string, UsgsGaugeReading> = {};
    for (const [k, v] of Object.entries(parsed)) {
      marked[k] = { ...v, isCached: true };
    }
    return marked;
  } catch {
    return null;
  }
}

function saveCachedUsgsFlows(data: Record<string, UsgsGaugeReading>) {
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify(data));
  } catch {
    // Ignore storage quota errors
  }
}

function parseUsgsResponse(json: UsgsResponse): Record<string, ParsedUsgsSite> {
  const seriesList = json.value?.timeSeries ?? [];
  const bySite: Record<string, ParsedUsgsSite> = {};

  for (const ts of seriesList) {
    const siteId = ts.sourceInfo?.siteCode?.[0]?.value;
    const paramCode = ts.variable?.variableCode?.[0]?.value;
    if (!siteId || !paramCode) continue;

    if (!bySite[siteId]) {
      bySite[siteId] = {
        siteId,
        cfs: null,
        cfsStatus: 'not_reported',
        cfsIceFlag: false,
        gageHeightFt: null,
        gageHeightStatus: 'not_reported',
        waterTempF: null,
        waterTempStatus: 'not_reported',
        timestamp: null,
        series24h: [],
        delta24hCfs: null,
        min24hCfs: null,
        max24hCfs: null,
        delta48hCfs: null,
        trend48h: null,
      };
    }

    const entry = bySite[siteId];
    if (ts.sourceInfo?.siteName) {
      entry.siteName = ts.sourceInfo.siteName;
    }
    const geo = ts.sourceInfo?.geoLocation?.geogLocation;
    if (geo?.latitude && geo?.longitude) {
      entry.lat = geo.latitude;
      entry.lng = geo.longitude;
    }

    const rawValues = ts.values?.[0]?.value ?? [];
    if (rawValues.length === 0) continue;

    const latestRaw = rawValues[rawValues.length - 1];
    const latestIsIce = isUsgsSentinelOrIce(latestRaw.value, latestRaw.qualifiers);
    const anyIce = rawValues.some((item) => isUsgsSentinelOrIce(item.value, item.qualifiers));

    const validValues: Array<{ val: number; dateTime: string; ms: number }> = [];
    for (const item of rawValues) {
      if (isUsgsSentinelOrIce(item.value, item.qualifiers)) continue;
      if (!isFreshTimestamp(item.dateTime)) continue;
      const val = parseNumeric(item.value, paramCode === '00010');
      if (val !== null) {
        validValues.push({ val, dateTime: item.dateTime, ms: new Date(item.dateTime).getTime() });
      }
    }

    if (paramCode === '00060') {
      if (validValues.length > 0 && !latestIsIce) {
        const latest = validValues[validValues.length - 1];
        entry.cfs = Math.round(latest.val * 10) / 10;
        entry.cfsStatus = 'live';
        entry.cfsIceFlag = anyIce;
        entry.timestamp = latest.dateTime;

        // 48-hour trend from full P2D window
        const oldest48 = validValues[0];
        entry.delta48hCfs = Math.round((latest.val - oldest48.val) * 10) / 10;
        entry.trend48h =
          validValues.length >= 2 ? classifyTrend(latest.val, oldest48.val) : 'Steady';

        // Last 24h slice for compact sparkline
        const cutoff24 = latest.ms - 24 * 60 * 60 * 1000;
        const slice24 = validValues.filter((v) => v.ms >= cutoff24);
        const sparkSource = slice24.length >= 2 ? slice24 : validValues;
        const allPoints: FlowPoint[] = sparkSource.map((v) => ({
          time: v.dateTime,
          cfs: Math.round(v.val * 10) / 10,
        }));
        entry.series24h = downsampleSeries(allPoints, 32);
        const first24 = sparkSource[0].val;
        entry.delta24hCfs = Math.round((latest.val - first24) * 10) / 10;
        entry.min24hCfs = Math.round(Math.min(...sparkSource.map((v) => v.val)) * 10) / 10;
        entry.max24hCfs = Math.round(Math.max(...sparkSource.map((v) => v.val)) * 10) / 10;
      } else if (latestIsIce || anyIce || !isFreshTimestamp(latestRaw.dateTime)) {
        entry.cfs = null;
        entry.cfsStatus = 'ice_seasonal';
        entry.cfsIceFlag = true;
      }
    } else if (paramCode === '00065') {
      if (validValues.length > 0 && !latestIsIce) {
        const latest = validValues[validValues.length - 1];
        entry.gageHeightFt = Math.round(latest.val * 100) / 100;
        entry.gageHeightStatus = 'live';
        if (!entry.timestamp) entry.timestamp = latest.dateTime;
      } else if (latestIsIce || anyIce) {
        entry.gageHeightStatus = 'ice_seasonal';
      }
    } else if (paramCode === '00010') {
      if (validValues.length > 0 && !latestIsIce) {
        const latest = validValues[validValues.length - 1];
        const tempF = latest.val * (9 / 5) + 32;
        entry.waterTempF = Math.round(tempF * 10) / 10;
        entry.waterTempStatus = 'live';
        if (!entry.timestamp) entry.timestamp = latest.dateTime;
      } else if (latestIsIce || anyIce) {
        entry.waterTempStatus = 'ice_seasonal';
      }
    }
  }

  return bySite;
}

async function fetchRawUsgs(signal: AbortSignal): Promise<Record<string, ParsedUsgsSite>> {
  const res = await fetch(USGS_IV_URL, { signal });
  if (!res.ok) {
    throw new Error(`USGS API returned status ${res.status}`);
  }
  const json = (await res.json()) as UsgsResponse;
  return parseUsgsResponse(json);
}

async function fetchRawDwrUrl(url: string, signal: AbortSignal): Promise<DwrStationItem[]> {
  const res = await fetch(url, { signal });
  if (!res.ok) {
    throw new Error(`Colorado DWR API returned status ${res.status}`);
  }
  const text = await res.text();
  try {
    const json = JSON.parse(text) as DwrResponse;
    return json.ResultList ?? [];
  } catch {
    // CDSS returns plain text when zero records match
    return [];
  }
}

async function fetchRawDwr(signal: AbortSignal): Promise<Record<string, DwrStationItem>> {
  const list = await fetchRawDwrUrl(DWR_TELEMETRY_URL, signal);
  const byAbbrev: Record<string, DwrStationItem> = {};
  for (const item of list) {
    const abbrev = item.abbrev?.trim().toUpperCase();
    if (!abbrev) continue;
    const existing = byAbbrev[abbrev];
    const isDischarge =
      (item.parameter ?? '').toUpperCase() === 'DISCHRG' ||
      (item.units ?? '').toUpperCase() === 'CFS';
    const existingIsDischarge =
      existing &&
      ((existing.parameter ?? '').toUpperCase() === 'DISCHRG' ||
        (existing.units ?? '').toUpperCase() === 'CFS');

    if (!existing || (isDischarge && !existingIsDischarge)) {
      byAbbrev[abbrev] = item;
    }
  }
  return byAbbrev;
}

export async function fetchUsgsFlows(): Promise<Record<string, UsgsGaugeReading>> {
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 14000);

  try {
    const [usgsResult, dwrResult] = await Promise.allSettled([
      fetchRawUsgs(controller.signal),
      fetchRawDwr(controller.signal),
    ]);

    if (usgsResult.status === 'rejected' && dwrResult.status === 'rejected') {
      throw new Error('Unable to reach USGS or Colorado DWR telemetry APIs.');
    }

    const usgsBySite = usgsResult.status === 'fulfilled' ? usgsResult.value : {};
    const dwrByAbbrev = dwrResult.status === 'fulfilled' ? dwrResult.value : {};
    const fetchedAt = new Date().toISOString();

    const map: Record<string, UsgsGaugeReading> = {};

    for (const meta of GAUGE_STATIONS) {
      let dwr: DwrStationItem | undefined;
      if (meta.dwrAbbrev) {
        dwr = dwrByAbbrev[meta.dwrAbbrev.toUpperCase()];
      }
      if (!dwr && meta.dwrAliasAbbrevs) {
        for (const alias of meta.dwrAliasAbbrevs) {
          if (dwrByAbbrev[alias.toUpperCase()]) {
            dwr = dwrByAbbrev[alias.toUpperCase()];
            break;
          }
        }
      }

      const usgs =
        usgsBySite[meta.siteId] ??
        (meta.usgsCompanionId ? usgsBySite[meta.usgsCompanionId] : undefined);

      const dwrCfs = dwr && isFreshTimestamp(dwr.measDateTime) ? parseNumeric(dwr.measValue) : null;
      const dwrStage = dwr && isFreshTimestamp(dwr.measDateTime) ? parseNumeric(dwr.stage) : null;
      const dwrFlagB = (dwr?.flagB ?? '').trim();
      const dwrIce = /ice/i.test(dwrFlagB);

      const useDwrPrimary =
        meta.primarySource === 'DWR' && dwr != null && (dwrCfs !== null || dwrStage !== null);

      const cfs = useDwrPrimary
        ? dwrCfs !== null
          ? Math.round(dwrCfs * 10) / 10
          : usgs?.cfs ?? null
        : usgs?.cfs ?? (dwrCfs !== null ? Math.round(dwrCfs * 10) / 10 : null);

      const cfsStatus: GaugeReadingStatus = cfs !== null ? 'live' : 'ice_seasonal';

      const gageHeightFt = useDwrPrimary
        ? dwrStage !== null
          ? Math.round(dwrStage * 100) / 100
          : usgs?.gageHeightFt ?? null
        : usgs?.gageHeightFt ?? (dwrStage !== null ? Math.round(dwrStage * 100) / 100 : null);

      const gageHeightStatus: GaugeReadingStatus =
        gageHeightFt !== null
          ? 'live'
          : usgs?.gageHeightStatus === 'ice_seasonal'
          ? 'ice_seasonal'
          : 'not_reported';

      const waterTempF = usgs?.waterTempF ?? null;
      const waterTempStatus: GaugeReadingStatus =
        waterTempF !== null
          ? 'live'
          : usgs?.waterTempStatus === 'ice_seasonal'
          ? 'ice_seasonal'
          : 'not_reported';

      const source = useDwrPrimary ? 'DWR' : 'USGS';
      const activeAbbrev = dwr?.abbrev?.trim() || meta.dwrAbbrev || meta.siteId;
      const usgsIdForLabel = meta.usgsCompanionId || meta.siteId;

      const sourceLabel =
        source === 'DWR'
          ? meta.usgsCompanionId
            ? `CO DWR ${activeAbbrev} · USGS ${meta.usgsCompanionId}`
            : `CO DWR ${activeAbbrev}`
          : `USGS ${usgsIdForLabel}`;

      const moreInfoUrl =
        source === 'DWR'
          ? dwr?.moreInformation?.trim() ||
            `https://dwr.state.co.us/Tools/Stations/${encodeURIComponent(activeAbbrev)}`
          : `https://waterdata.usgs.gov/monitoring-location/${encodeURIComponent(usgsIdForLabel)}/`;

      const lat =
        (useDwrPrimary && typeof dwr?.latitude === 'number' ? dwr.latitude : undefined) ??
        usgs?.lat ??
        meta.lat;
      const lng =
        (useDwrPrimary && typeof dwr?.longitude === 'number' ? dwr.longitude : undefined) ??
        usgs?.lng ??
        meta.lng;

      const dwrTime = dwr?.measDateTime ?? null;
      const usgsTime = usgs?.timestamp ?? null;
      const timestamp = useDwrPrimary ? (dwrTime ?? usgsTime) : (usgsTime ?? dwrTime);

      const iceAffected =
        cfsStatus === 'ice_seasonal' || dwrIce || Boolean(usgs?.cfsIceFlag);

      const flagNote =
        dwrIce && cfs !== null
          ? 'Ice-affected estimate (DWR)'
          : usgs?.cfsIceFlag && cfs !== null
          ? 'Ice-affected (USGS)'
          : cfsStatus === 'ice_seasonal'
          ? 'Ice / Seasonal sensor status'
          : null;

      // For DWR-only winter stations without a live USGS P2D series, default trend to 'Steady'
      // if no significant change signal exists (or null if completely offline)
      const trend48h: FlowTrend =
        usgs?.trend48h ?? (cfs !== null ? 'Steady' : null);

      map[meta.siteId] = {
        siteId: meta.siteId,
        siteName:
          (useDwrPrimary ? dwr?.stationName : undefined) ??
          usgs?.siteName ??
          meta.fullName,
        source,
        sourceLabel,
        moreInfoUrl,
        lat,
        lng,
        cfs,
        cfsStatus,
        iceAffected,
        flagNote,
        gageHeightFt,
        gageHeightStatus,
        waterTempF,
        waterTempStatus,
        timestamp,
        series24h: usgs?.series24h ?? [],
        delta24hCfs: usgs?.delta24hCfs ?? null,
        min24hCfs: usgs?.min24hCfs ?? null,
        max24hCfs: usgs?.max24hCfs ?? null,
        delta48hCfs: usgs?.delta48hCfs ?? null,
        trend48h,
        fetchedAt,
        isCached: false,
      };
    }

    // Also include bonus tailwater gauges (Fryingpan, Gunnison Gorge) for Suggestions page
    for (const extraId of EXTRA_TAILWATER_USGS_IDS) {
      const u = usgsBySite[extraId];
      if (!u) continue;
      map[extraId] = {
        siteId: extraId,
        siteName: u.siteName ?? `USGS ${extraId}`,
        source: 'USGS',
        sourceLabel: `USGS ${extraId}`,
        moreInfoUrl: `https://waterdata.usgs.gov/monitoring-location/${extraId}/`,
        lat: u.lat ?? 0,
        lng: u.lng ?? 0,
        cfs: u.cfs,
        cfsStatus: u.cfs !== null ? 'live' : 'ice_seasonal',
        iceAffected: u.cfsIceFlag || u.cfs === null,
        flagNote: u.cfs === null ? 'Ice / Seasonal sensor status' : null,
        gageHeightFt: u.gageHeightFt,
        gageHeightStatus: u.gageHeightStatus,
        waterTempF: u.waterTempF,
        waterTempStatus: u.waterTempStatus,
        timestamp: u.timestamp,
        series24h: u.series24h,
        delta24hCfs: u.delta24hCfs,
        min24hCfs: u.min24hCfs,
        max24hCfs: u.max24hCfs,
        delta48hCfs: u.delta48hCfs,
        trend48h: u.trend48h,
        fetchedAt,
        isCached: false,
      };
    }

    saveCachedUsgsFlows(map);
    return map;
  } finally {
    window.clearTimeout(timeout);
  }
}

// In-memory cache for statewide 20-mile / 0.25-deg auto-gauge lookups
const nearbyLookupCache = new Map<string, { at: number; result: NearbyGaugeResult | null }>();
const NEARBY_TTL_MS = 10 * 60 * 1000;

/**
 * Statewide auto-gauge lookup: queries Colorado DWR within a 20-mile radius AND
 * USGS within a 0.25-degree bounding box around any clicked river/spot in Colorado.
 * Falls back cleanly to pre-loaded gauges when offline.
 */
export async function findNearestLiveGaugeStatewide(
  lat: number,
  lng: number,
  loadedGauges: Record<string, UsgsGaugeReading>,
  forceRefresh = false
): Promise<NearbyGaugeResult | null> {
  const cacheKey = `${lat.toFixed(2)},${lng.toFixed(2)}`;
  const cached = nearbyLookupCache.get(cacheKey);
  if (!forceRefresh && cached && Date.now() - cached.at < NEARBY_TTL_MS) {
    return cached.result;
  }

  const candidates: NearbyGaugeResult[] = [];

  // Seed with any already-loaded primary gauges within 25 miles
  for (const meta of GAUGE_STATIONS) {
    const r = loadedGauges[meta.siteId];
    const gLat = r?.lat ?? meta.lat;
    const gLng = r?.lng ?? meta.lng;
    const dist = haversineMiles(lat, lng, gLat, gLng);
    if (dist <= 25 && r) {
      candidates.push({
        id: meta.siteId,
        name: meta.shortName,
        source: r.source,
        sourceLabel: r.sourceLabel,
        cfs: r.cfs,
        cfsStatus: r.cfsStatus,
        iceAffected: r.iceAffected,
        gageHeightFt: r.gageHeightFt,
        waterTempF: r.waterTempF,
        timestamp: r.timestamp,
        distanceMiles: Math.round(dist * 10) / 10,
        lat: gLat,
        lng: gLng,
        moreInfoUrl: r.moreInfoUrl,
        trend48h: r.trend48h,
      });
    }
  }

  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 9000);

  try {
    const dwrUrl = `https://dwr.state.co.us/Rest/GET/api/v2/telemetrystations/telemetrystation/?format=json&latitude=${lat.toFixed(4)}&longitude=${lng.toFixed(4)}&radius=25&units=miles`;
    const minLng = (lng - 0.3).toFixed(4);
    const minLat = (lat - 0.3).toFixed(4);
    const maxLng = (lng + 0.3).toFixed(4);
    const maxLat = (lat + 0.3).toFixed(4);
    const usgsUrl = `https://waterservices.usgs.gov/nwis/iv/?format=json&bBox=${minLng},${minLat},${maxLng},${maxLat}&parameterCd=00060,00065,00010&siteStatus=active`;

    const [dwrRes, usgsRes] = await Promise.allSettled([
      fetchRawDwrUrl(dwrUrl, controller.signal),
      fetch(usgsUrl, { signal: controller.signal }).then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json() as Promise<UsgsResponse>;
      }),
    ]);

    if (dwrRes.status === 'fulfilled') {
      for (const item of dwrRes.value) {
        const param = (item.parameter ?? '').toUpperCase();
        const units = (item.units ?? '').toUpperCase();
        if (param !== 'DISCHRG' && units !== 'CFS') continue;
        // Skip reservoir storage or ditch diversions when better stream gauges exist
        const sName = item.stationName?.trim() || '';
        if (/reservoir storage|elevation|pipeline/i.test(sName)) continue;
        if (typeof item.latitude !== 'number' || typeof item.longitude !== 'number') continue;
        if (!isFreshTimestamp(item.measDateTime)) continue;
        const val = parseNumeric(item.measValue);
        if (val === null) continue;

        const dist = haversineMiles(lat, lng, item.latitude, item.longitude);
        const abbrev = item.abbrev?.trim() || 'DWR';
        const stage = parseNumeric(item.stage);
        const ice = /ice/i.test(item.flagB ?? '');

        candidates.push({
          id: abbrev,
          name: sName || abbrev,
          source: 'DWR',
          sourceLabel: `CO DWR ${abbrev}`,
          cfs: Math.round(val * 10) / 10,
          cfsStatus: 'live',
          iceAffected: ice,
          gageHeightFt: stage !== null ? Math.round(stage * 100) / 100 : null,
          waterTempF: null,
          timestamp: item.measDateTime ?? null,
          distanceMiles: Math.round(dist * 10) / 10,
          lat: item.latitude,
          lng: item.longitude,
          moreInfoUrl:
            item.moreInformation?.trim() ||
            `https://dwr.state.co.us/Tools/Stations/${encodeURIComponent(abbrev)}`,
          trend48h: null,
        });
      }
    }

    if (usgsRes.status === 'fulfilled') {
      const parsed = parseUsgsResponse(usgsRes.value);
      for (const site of Object.values(parsed)) {
        if (typeof site.lat !== 'number' || typeof site.lng !== 'number') continue;
        const dist = haversineMiles(lat, lng, site.lat, site.lng);
        candidates.push({
          id: site.siteId,
          name: site.siteName || `USGS ${site.siteId}`,
          source: 'USGS',
          sourceLabel: `USGS ${site.siteId}`,
          cfs: site.cfs,
          cfsStatus: site.cfs !== null ? 'live' : 'ice_seasonal',
          iceAffected: site.cfsIceFlag || site.cfs === null,
          gageHeightFt: site.gageHeightFt,
          waterTempF: site.waterTempF,
          timestamp: site.timestamp,
          distanceMiles: Math.round(dist * 10) / 10,
          lat: site.lat,
          lng: site.lng,
          moreInfoUrl: `https://waterdata.usgs.gov/monitoring-location/${encodeURIComponent(site.siteId)}/`,
          trend48h: site.trend48h,
        });
      }
    }
  } catch {
    // Offline fallback uses pre-seeded candidates below
  } finally {
    window.clearTimeout(timeout);
  }

  // Prefer live CFS gauges (avoiding irrigation ditches if a river/creek gauge is close)
  const liveCandidates = candidates.filter((c) => c.cfs !== null);
  const nonDitchLive = liveCandidates.filter(
    (c) => !/\bditch\b|\bcanal\b|\bdiversion\b/i.test(c.name)
  );

  const pool =
    nonDitchLive.length > 0
      ? nonDitchLive
      : liveCandidates.length > 0
      ? liveCandidates
      : candidates;

  pool.sort((a, b) => a.distanceMiles - b.distanceMiles);
  let best: NearbyGaugeResult | null = pool[0] ?? null;

  // Absolute fallback: nearest pre-loaded station statewide
  if (!best) {
    let bestDist = Infinity;
    for (const meta of GAUGE_STATIONS) {
      const r = loadedGauges[meta.siteId];
      const gLat = r?.lat ?? meta.lat;
      const gLng = r?.lng ?? meta.lng;
      const dist = haversineMiles(lat, lng, gLat, gLng);
      if (dist < bestDist) {
        bestDist = dist;
        best = {
          id: meta.siteId,
          name: meta.shortName,
          source: r?.source ?? meta.primarySource,
          sourceLabel: r?.sourceLabel ?? `${meta.primarySource} ${meta.siteId}`,
          cfs: r?.cfs ?? null,
          cfsStatus: r?.cfs != null ? 'live' : 'ice_seasonal',
          iceAffected: r?.iceAffected ?? false,
          gageHeightFt: r?.gageHeightFt ?? null,
          waterTempF: r?.waterTempF ?? null,
          timestamp: r?.timestamp ?? null,
          distanceMiles: Math.round(dist * 10) / 10,
          lat: gLat,
          lng: gLng,
          moreInfoUrl:
            r?.moreInfoUrl ??
            (meta.primarySource === 'DWR'
              ? `https://dwr.state.co.us/Tools/Stations/${encodeURIComponent(meta.dwrAbbrev ?? meta.siteId)}`
              : `https://waterdata.usgs.gov/monitoring-location/${encodeURIComponent(meta.siteId)}/`),
          trend48h: r?.trend48h ?? null,
        };
      }
    }
  }

  nearbyLookupCache.set(cacheKey, { at: Date.now(), result: best });
  return best;
}
