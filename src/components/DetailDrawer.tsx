import { useState } from 'react';
import {
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  ChevronRight,
  Clock,
  Compass,
  Crosshair,
  ExternalLink,
  Loader2,
  Mountain,
  Navigation,
  Pencil,
  RefreshCw,
  Trash2,
  Wind,
  X,
} from 'lucide-react';
import {
  GAUGE_STATIONS,
  getCurrentSeason,
  getGaugeStationsForRiver,
  resolveRiverProfile,
} from '../data/coloradoRivers';
import type {
  CustomDrawnLine,
  FlowTrend,
  GaugeStationMeta,
  NearbyGaugeResult,
  PrivateWaypoint,
  RiverProfile,
  SeasonKey,
  SelectedFeature,
  UsgsGaugeReading,
  WeatherReading,
} from '../types';
import {
  buildAppleMapsUrl,
  buildDirectionsUrl,
  buildGoogleMapsUrl,
  findNearestGauge,
  formatCfs,
  formatCoords,
  formatTimestamp,
  haversineMiles,
} from '../utils/geo';
import { buildSegmentTacticalPlan } from '../utils/tacticalGuide';
import { FlowSparkline } from './FlowSparkline';

interface DetailDrawerProps {
  selected: SelectedFeature | null;
  gauges: Record<string, UsgsGaugeReading>;
  gaugesLoading: boolean;
  gaugesError: string | null;
  nearbyGauge: NearbyGaugeResult | null;
  nearbyGaugeLoading: boolean;
  elevationFt: number | null;
  weather: WeatherReading | null;
  weatherLoading: boolean;
  weatherError: string | null;
  waypoints: PrivateWaypoint[];
  customLines: CustomDrawnLine[];
  refreshingPinFlows: boolean;
  onClose: () => void;
  onRefreshFlows: () => void;
  onRefreshPinFlows: () => void;
  onRetryWeather: () => void;
  onSelectFeature: (feature: SelectedFeature) => void;
  onEditWaypoint: (waypoint: PrivateWaypoint) => void;
  onDeleteWaypoint: (id: string) => void;
  onEditLine: (line: CustomDrawnLine) => void;
  onDeleteLine: (id: string) => void;
}

const SEASONS: Array<{ key: SeasonKey; label: string }> = [
  { key: 'winter', label: 'Winter' },
  { key: 'spring', label: 'Spring' },
  { key: 'runoff', label: 'Runoff' },
  { key: 'summer', label: 'Summer' },
  { key: 'fall', label: 'Fall' },
];

function getFlowConditionText(
  reading: UsgsGaugeReading | null,
  minCfs: number,
  maxCfs: number
): { label: string; className: string } {
  const cfs = reading?.cfs;
  if (cfs == null) {
    if (reading?.cfsStatus === 'ice_seasonal') {
      return { label: 'Ice / Seasonal · Winter sensor', className: 'text-sky-700 dark:text-sky-400' };
    }
    return { label: 'Reading unavailable', className: 'text-slate-500 dark:text-slate-400' };
  }
  if (reading?.iceAffected) {
    return { label: 'Ice-affected · Live estimate', className: 'text-sky-700 dark:text-sky-400' };
  }
  if (cfs < minCfs) {
    return { label: 'Low flow · Technical', className: 'text-sky-700 dark:text-sky-400' };
  }
  if (cfs > maxCfs * 1.4) {
    return { label: 'High water · Wade carefully', className: 'text-red-700 dark:text-red-400' };
  }
  if (cfs > maxCfs) {
    return { label: 'Elevated flow', className: 'text-amber-700 dark:text-amber-400' };
  }
  return { label: 'Prime wading range', className: 'text-emerald-700 dark:text-emerald-400' };
}

function renderTrendLabel(trend: FlowTrend, delta48hCfs?: number | null) {
  if (!trend) return null;
  const deltaText =
    delta48hCfs != null && delta48hCfs !== 0
      ? ` (${delta48hCfs > 0 ? '+' : ''}${delta48hCfs.toFixed(1)} CFS)`
      : '';
  if (trend === 'Rising') {
    return (
      <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 dark:text-emerald-400">
        <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
        48h Rising{deltaText}
      </span>
    );
  }
  if (trend === 'Dropping') {
    return (
      <span className="inline-flex items-center gap-1 text-xs font-semibold text-amber-700 dark:text-amber-400">
        <ArrowDownRight className="w-3.5 h-3.5" aria-hidden="true" />
        48h Dropping{deltaText}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 text-xs font-semibold text-slate-600 dark:text-slate-300">
      <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
      48h Steady{deltaText}
    </span>
  );
}

function formatGisDate(raw: string | number | null | undefined): string | null {
  if (raw == null || raw === '') return null;
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return String(raw);
  return d.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
}

function formatMetersToMiles(meters: number | undefined): string | null {
  if (typeof meters !== 'number' || !Number.isFinite(meters) || meters <= 0) return null;
  return `${(meters / 1609.344).toFixed(1)} mi`;
}

function getAccessStatusDisplay(raw: string | undefined): { label: string; className: string } {
  const val = (raw ?? '').trim();
  if (!val) {
    return { label: 'Verify locally', className: 'text-slate-600 dark:text-slate-300' };
  }
  const lower = val.toLowerCase();
  if (lower === 'yes' || lower === 'open' || lower.includes('public')) {
    return { label: `Open (${val})`, className: 'text-emerald-700 dark:text-emerald-400' };
  }
  if (lower.includes('restrict') || lower.includes('permit') || lower.includes('fee')) {
    return { label: val, className: 'text-amber-700 dark:text-amber-400' };
  }
  if (lower === 'no' || lower.includes('closed')) {
    return { label: `Closed (${val})`, className: 'text-red-700 dark:text-red-400' };
  }
  return { label: val, className: 'text-slate-800 dark:text-slate-200' };
}

export function DetailDrawer({
  selected,
  gauges,
  gaugesLoading,
  gaugesError,
  nearbyGauge,
  nearbyGaugeLoading,
  elevationFt,
  weather,
  weatherLoading,
  weatherError,
  waypoints,
  customLines,
  refreshingPinFlows,
  onClose,
  onRefreshFlows,
  onRefreshPinFlows,
  onRetryWeather,
  onSelectFeature,
  onEditWaypoint,
  onDeleteWaypoint,
  onEditLine,
  onDeleteLine,
}: DetailDrawerProps) {
  const defaultSeason = getCurrentSeason().key;
  const [seasonTab, setSeasonTab] = useState<SeasonKey>(defaultSeason);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  if (!selected) return null;

  const waypoint =
    selected.type === 'waypoint' ? waypoints.find((w) => w.id === selected.id) ?? null : null;
  const customLine =
    selected.type === 'custom_line'
      ? customLines.find((l) => l.id === selected.id) ?? null
      : null;

  const riverProfile: RiverProfile | null =
    selected.type === 'river'
      ? resolveRiverProfile(selected.riverName)
      : selected.type === 'gold_medal'
      ? resolveRiverProfile(selected.properties.WATERNAME)
      : selected.type === 'gauge'
      ? resolveRiverProfile(GAUGE_STATIONS.find((g) => g.siteId === selected.id)?.riverName)
      : null;

  const renderNearbyAutoGaugeSection = (heading = 'Nearest Active Statewide Gauge') => (
    <section className="py-5 border-t border-slate-200 dark:border-slate-800">
      <div className="flex items-center justify-between gap-2 mb-3">
        <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">{heading}</h3>
        {nearbyGaugeLoading && (
          <span className="inline-flex items-center gap-1 text-xs text-teal-700 dark:text-teal-400">
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
            Scanning 25 mi
          </span>
        )}
      </div>

      {nearbyGaugeLoading && !nearbyGauge ? (
        <div className="grid grid-cols-3 gap-3 animate-pulse">
          <div className="h-12 rounded-lg bg-slate-100 dark:bg-slate-800" />
          <div className="h-12 rounded-lg bg-slate-100 dark:bg-slate-800" />
          <div className="h-12 rounded-lg bg-slate-100 dark:bg-slate-800" />
        </div>
      ) : nearbyGauge ? (
        <>
          <div className="flex items-baseline justify-between gap-2 mb-2.5">
            <div className="min-w-0">
              <div className="text-xs font-semibold text-slate-800 dark:text-slate-100 truncate">
                {nearbyGauge.name}
              </div>
              <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 truncate">
                {nearbyGauge.sourceLabel} · {nearbyGauge.distanceMiles} mi away
              </div>
            </div>
            <a
              href={nearbyGauge.moreInfoUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-[11px] font-medium text-teal-700 dark:text-teal-400 hover:underline whitespace-nowrap shrink-0"
            >
              {nearbyGauge.source === 'DWR' ? 'CO DWR' : 'USGS'}
              <ExternalLink className="w-3 h-3" />
            </a>
          </div>

          <div className="grid grid-cols-3 gap-3 mb-2">
            <div>
              <div className="text-xs text-slate-500 dark:text-slate-400 mb-0.5">Discharge</div>
              {nearbyGauge.cfs == null ? (
                <div className="text-sm font-bold text-sky-700 dark:text-sky-400 leading-tight pt-1">
                  Ice / Seasonal
                </div>
              ) : (
                <div className="text-2xl font-bold font-mono tabular-nums tracking-tight text-slate-900 dark:text-white leading-none">
                  {formatCfs(nearbyGauge.cfs)}
                </div>
              )}
              <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 mt-1">
                {nearbyGauge.cfs == null ? 'Winter status' : 'CFS'}
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500 dark:text-slate-400 mb-0.5">Gage Height</div>
              <div className="text-2xl font-bold font-mono tabular-nums tracking-tight text-slate-900 dark:text-white leading-none">
                {nearbyGauge.gageHeightFt != null ? nearbyGauge.gageHeightFt.toFixed(2) : '—'}
              </div>
              <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 mt-1">ft</div>
            </div>
            <div>
              <div className="text-xs text-slate-500 dark:text-slate-400 mb-0.5">Water Temp</div>
              <div className="text-2xl font-bold font-mono tabular-nums tracking-tight text-slate-900 dark:text-white leading-none">
                {nearbyGauge.waterTempF != null ? `${nearbyGauge.waterTempF.toFixed(1)}°` : '—'}
              </div>
              <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 mt-1">
                {nearbyGauge.waterTempF != null ? '°F' : 'Not reported'}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            {nearbyGauge.iceAffected && nearbyGauge.cfs != null && (
              <span className="font-semibold text-sky-700 dark:text-sky-400">
                Ice-affected estimate
              </span>
            )}
            {renderTrendLabel(nearbyGauge.trend48h)}
          </div>

          <p className="mt-1.5 text-[11px] text-slate-500 dark:text-slate-400">
            {nearbyGauge.source === 'DWR' ? 'CO DWR 25-mi query' : 'USGS 0.3° query'} ·{' '}
            {nearbyGauge.timestamp ? formatTimestamp(nearbyGauge.timestamp) : 'Ice / Seasonal'}
          </p>
        </>
      ) : (
        <p className="text-xs text-slate-500 dark:text-slate-400">
          No active DWR or USGS stream gauge reported within 25 miles of this point.
        </p>
      )}
    </section>
  );

  const renderSingleGaugeBlock = (
    station: GaugeStationMeta,
    options?: { compact?: boolean; distanceMiles?: number; isClosestSegment?: boolean }
  ) => {
    const reading = gauges[station.siteId] ?? null;
    const condition = getFlowConditionText(reading, station.optimalMinCfs, station.optimalMaxCfs);
    const activeSource = reading?.source ?? station.primarySource;
    const sourceBadgeText =
      reading?.sourceLabel ??
      (activeSource === 'DWR'
        ? station.usgsCompanionId
          ? `CO DWR ${station.dwrAbbrev ?? station.siteId} · USGS ${station.usgsCompanionId}`
          : `CO DWR ${station.dwrAbbrev ?? station.siteId}`
        : `USGS ${station.siteId}`);
    const infoUrl =
      reading?.moreInfoUrl ??
      (activeSource === 'DWR'
        ? `https://dwr.state.co.us/Tools/Stations/${encodeURIComponent(station.dwrAbbrev ?? station.siteId)}`
        : `https://waterdata.usgs.gov/monitoring-location/${encodeURIComponent(station.siteId)}/`);
    const isIceOffline =
      !gaugesLoading && reading?.cfs == null && reading?.cfsStatus === 'ice_seasonal';

    return (
      <div
        key={station.siteId}
        className={
          options?.isClosestSegment
            ? 'p-3.5 -mx-1 rounded-xl bg-teal-50/70 dark:bg-teal-950/30 border border-teal-200 dark:border-teal-800/70'
            : options?.compact
            ? 'pt-4 first:pt-0 border-t first:border-t-0 border-slate-100 dark:border-slate-800'
            : ''
        }
      >
        <div className="flex items-baseline justify-between gap-2 mb-2.5">
          <div className="min-w-0">
            {options?.isClosestSegment && (
              <div className="text-[10px] font-bold uppercase tracking-wider text-teal-700 dark:text-teal-400 mb-0.5">
                Closest Segment Gauge
                {options.distanceMiles != null ? ` · ${options.distanceMiles.toFixed(1)} mi` : ''}
              </div>
            )}
            <div className="text-xs font-semibold text-slate-800 dark:text-slate-100 truncate">
              {station.shortName}
            </div>
            <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 truncate">
              {sourceBadgeText}
              {!options?.isClosestSegment && options?.distanceMiles != null
                ? ` · ${options.distanceMiles.toFixed(1)} mi away`
                : ''}
            </div>
          </div>
          <a
            href={infoUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-[11px] font-medium text-teal-700 dark:text-teal-400 hover:underline whitespace-nowrap shrink-0"
          >
            {activeSource === 'DWR' ? 'CO DWR' : 'USGS'}
            <ExternalLink className="w-3 h-3" />
          </a>
        </div>

        {gaugesError && !reading ? (
          <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-xs text-amber-900 dark:text-amber-200">
            Could not load live river telemetry. Check signal or tap refresh.
          </div>
        ) : (
          <>
            <div className="grid grid-cols-3 gap-3 mb-2.5">
              <div>
                <div className="text-xs text-slate-500 dark:text-slate-400 mb-0.5">Discharge</div>
                {isIceOffline ? (
                  <div className="text-sm font-bold text-sky-700 dark:text-sky-400 leading-tight pt-1">
                    Ice / Seasonal
                  </div>
                ) : (
                  <div className="text-2xl font-bold font-mono tabular-nums tracking-tight text-slate-900 dark:text-white leading-none">
                    {gaugesLoading && !reading ? '···' : formatCfs(reading?.cfs)}
                  </div>
                )}
                <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 mt-1">
                  {isIceOffline ? 'Winter status' : 'CFS'}
                </div>
              </div>

              <div>
                <div className="text-xs text-slate-500 dark:text-slate-400 mb-0.5">Gage Height</div>
                {reading?.gageHeightStatus === 'ice_seasonal' ? (
                  <div className="text-sm font-bold text-sky-700 dark:text-sky-400 leading-tight pt-1">
                    Ice / Seasonal
                  </div>
                ) : (
                  <div className="text-2xl font-bold font-mono tabular-nums tracking-tight text-slate-900 dark:text-white leading-none">
                    {gaugesLoading && !reading
                      ? '···'
                      : reading?.gageHeightFt != null
                      ? reading.gageHeightFt.toFixed(2)
                      : '—'}
                  </div>
                )}
                <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 mt-1">
                  ft
                </div>
              </div>

              <div>
                <div className="text-xs text-slate-500 dark:text-slate-400 mb-0.5">Water Temp</div>
                {reading?.waterTempStatus === 'ice_seasonal' ? (
                  <div className="text-sm font-bold text-sky-700 dark:text-sky-400 leading-tight pt-1">
                    Ice / Seasonal
                  </div>
                ) : (
                  <div className="text-2xl font-bold font-mono tabular-nums tracking-tight text-slate-900 dark:text-white leading-none">
                    {gaugesLoading && !reading
                      ? '···'
                      : reading?.waterTempF != null
                      ? `${reading.waterTempF.toFixed(1)}°`
                      : '—'}
                  </div>
                )}
                <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 mt-1">
                  {reading?.waterTempF != null
                    ? '°F'
                    : reading?.waterTempStatus === 'ice_seasonal'
                    ? 'Winter status'
                    : 'Not reported'}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs mb-2">
              <span className={`font-semibold ${condition.className}`}>{condition.label}</span>
              {reading?.trend48h && renderTrendLabel(reading.trend48h, reading.delta48hCfs)}
            </div>

            <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums mb-2.5">
              Optimal wading range: {station.optimalMinCfs}–{station.optimalMaxCfs} CFS
            </div>

            {reading && reading.series24h.length >= 2 && (
              <FlowSparkline
                points={reading.series24h}
                delta24hCfs={reading.delta24hCfs}
                min24hCfs={reading.min24hCfs}
                max24hCfs={reading.max24hCfs}
              />
            )}

            <p className="mt-2 text-[11px] text-slate-500 dark:text-slate-400">
              {activeSource === 'DWR' ? 'CO DWR Telemetry' : 'USGS IV'} ·{' '}
              {reading?.timestamp ? formatTimestamp(reading.timestamp) : 'Ice / Seasonal'}
              {reading?.isCached ? ' · Cached for offline' : ''}
            </p>
          </>
        )}
      </div>
    );
  };

  const renderUpstreamDownstreamBar = (
    stationsWithDist: Array<{ station: GaugeStationMeta; distanceMiles: number }>,
    closestSiteId: string
  ) => {
    if (stationsWithDist.length < 2) return null;
    const ordered = [...stationsWithDist].sort(
      (a, b) => b.station.elevationFt - a.station.elevationFt
    );
    return (
      <div className="mb-4 pb-3.5 border-b border-slate-200 dark:border-slate-800">
        <div className="flex items-center justify-between text-[11px] font-semibold text-slate-500 dark:text-slate-400 mb-2">
          <span>Upstream → Downstream</span>
          <span className="font-mono">High to low elev.</span>
        </div>
        <div
          className={`grid gap-1.5 ${
            ordered.length === 2 ? 'grid-cols-2' : 'grid-cols-3'
          }`}
        >
          {ordered.map(({ station, distanceMiles }, idx) => {
            const r = gauges[station.siteId];
            const isClosest = station.siteId === closestSiteId;
            const roleLabel =
              idx === 0
                ? 'Upstream'
                : idx === ordered.length - 1
                ? 'Downstream'
                : 'Mid';
            return (
              <button
                key={station.siteId}
                type="button"
                onClick={() => onSelectFeature({ type: 'gauge', id: station.siteId })}
                className={`text-left p-2 rounded-lg border transition-colors ${
                  isClosest
                    ? 'bg-teal-50 dark:bg-teal-950/40 border-teal-400 dark:border-teal-600'
                    : 'bg-slate-50 dark:bg-slate-800/60 border-slate-200 dark:border-slate-700 hover:border-slate-400'
                }`}
              >
                <div className="flex items-center justify-between gap-1 text-[10px] text-slate-500 dark:text-slate-400">
                  <span className="truncate">{roleLabel}</span>
                  <span className="font-mono tabular-nums shrink-0">
                    {distanceMiles.toFixed(0)}mi
                  </span>
                </div>
                <div className="text-[11px] font-semibold text-slate-900 dark:text-white truncate">
                  {station.labelTag}
                </div>
                <div className="text-xs font-bold font-mono tabular-nums text-slate-900 dark:text-white mt-0.5">
                  {r?.cfs != null ? `${formatCfs(r.cfs)} CFS` : 'Ice / Seas.'}
                </div>
                <div className="text-[10px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                  {r?.waterTempF != null
                    ? `${r.waterTempF.toFixed(0)}°F`
                    : `${(station.elevationFt / 1000).toFixed(1)}k ft`}
                </div>
              </button>
            );
          })}
        </div>
      </div>
    );
  };

  const renderGaugesSection = (
    stations: Array<{
      station: GaugeStationMeta;
      distanceMiles?: number;
      isClosestSegment?: boolean;
    }>,
    heading = 'Live River Flow',
    showComparison = false
  ) => {
    if (stations.length === 0) return null;
    const closestId = stations[0]?.station.siteId ?? '';
    const comparisonList = showComparison
      ? stations.map((s) => ({
          station: s.station,
          distanceMiles: s.distanceMiles ?? 0,
        }))
      : [];

    return (
      <section className="py-5 border-t border-slate-200 dark:border-slate-800">
        <div className="flex items-center justify-between gap-2 mb-3">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            {heading}
            {stations.length > 1 ? ` (${stations.length} Gauges)` : ''}
          </h3>
          <button
            type="button"
            onClick={onRefreshFlows}
            disabled={gaugesLoading}
            className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors disabled:opacity-50"
            aria-label="Refresh river flows"
            title="Refresh flows"
          >
            <RefreshCw className={`w-4 h-4 ${gaugesLoading ? 'animate-spin' : ''}`} />
          </button>
        </div>

        {showComparison &&
          comparisonList.length >= 2 &&
          renderUpstreamDownstreamBar(comparisonList, closestId)}

        <div className="space-y-4">
          {stations.map(({ station, distanceMiles, isClosestSegment }) =>
            renderSingleGaugeBlock(station, {
              compact: stations.length > 1,
              distanceMiles,
              isClosestSegment,
            })
          )}
        </div>
      </section>
    );
  };

  const renderTacticalSection = (
    riverName: string,
    primaryStation: GaugeStationMeta | null
  ) => {
    const primaryReading = primaryStation ? gauges[primaryStation.siteId] ?? null : null;
    const plan = buildSegmentTacticalPlan({
      riverName,
      elevationFt: elevationFt ?? primaryStation?.elevationFt ?? null,
      cfs: primaryReading?.cfs ?? nearbyGauge?.cfs ?? null,
      waterTempF: primaryReading?.waterTempF ?? nearbyGauge?.waterTempF ?? null,
      airTempF: weather?.tempF ?? null,
      windSpeedMph: weather?.windSpeedMph ?? null,
      optimalMinCfs: primaryStation?.optimalMinCfs,
      optimalMaxCfs: primaryStation?.optimalMaxCfs,
      iceAffected: primaryReading?.iceAffected ?? nearbyGauge?.iceAffected ?? false,
    });

    return (
      <section className="py-5 border-t border-slate-200 dark:border-slate-800 space-y-4">
        <div className="grid grid-cols-1 gap-3">
          <div>
            <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
              <Mountain className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400" />
              Terrain Character
            </div>
            <div className="text-sm font-bold text-slate-900 dark:text-white mt-0.5">
              {plan.terrainLabel}
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5 leading-relaxed">
              {plan.stretchNote}
            </p>
          </div>

          <div className="pt-2.5 border-t border-slate-100 dark:border-slate-800">
            <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
              <Clock className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
              Ideal Fishing / Sun Window
            </div>
            <div className="text-sm font-bold font-mono tabular-nums text-slate-900 dark:text-white mt-0.5">
              {plan.primeWindow}
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5 leading-relaxed">
              {plan.windowReason}
            </p>
          </div>
        </div>

        <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 p-3.5 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-900 dark:text-white flex items-center gap-1.5">
              <Crosshair className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400" />
              Tactical Gameplan
            </h3>
            <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
              {plan.seasonLabel}
            </span>
          </div>

          <div className="text-xs">
            <div className="font-semibold text-slate-800 dark:text-slate-100 mb-0.5">
              Where to Target
            </div>
            <p className="text-slate-700 dark:text-slate-300 leading-relaxed">
              {plan.whereToTarget}
            </p>
          </div>

          <div className="text-xs pt-2 border-t border-slate-200 dark:border-slate-700">
            <div className="font-semibold text-slate-800 dark:text-slate-100 mb-0.5">
              Suggested 2-Fly Rig
            </div>
            <p className="text-slate-800 dark:text-slate-200 font-medium leading-relaxed">
              {plan.twoFlyRig}
            </p>
            <p className="text-[11px] font-mono text-slate-600 dark:text-slate-400 mt-1 leading-snug">
              {plan.tippetAndDepth}
            </p>
          </div>
        </div>
      </section>
    );
  };

  const renderWeatherSection = (title = 'Hyper-Local Weather', coordsLabel?: string) => (
    <section className="py-5 border-t border-slate-200 dark:border-slate-800">
      <div className="flex items-center justify-between gap-2 mb-3">
        <div>
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">{title}</h3>
          {coordsLabel && (
            <p className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
              {coordsLabel}
            </p>
          )}
        </div>
        {weather && (
          <span className="text-xs text-slate-500 dark:text-slate-400 text-right">
            {weather.conditionLabel}
            {weather.isCached ? ' · Cached' : ''}
          </span>
        )}
      </div>

      {weatherLoading && !weather ? (
        <div className="grid grid-cols-3 gap-3 animate-pulse">
          <div className="h-12 rounded-lg bg-slate-100 dark:bg-slate-800" />
          <div className="h-12 rounded-lg bg-slate-100 dark:bg-slate-800" />
          <div className="h-12 rounded-lg bg-slate-100 dark:bg-slate-800" />
        </div>
      ) : weatherError && !weather ? (
        <div className="flex items-center justify-between gap-3 text-xs text-slate-600 dark:text-slate-300">
          <span>Unable to reach Open-Meteo for this coordinate.</span>
          <button
            type="button"
            onClick={onRetryWeather}
            className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 font-medium hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
          >
            Retry
          </button>
        </div>
      ) : weather ? (
        <>
          <div className="grid grid-cols-3 gap-3">
            <div>
              <div className="text-xs text-slate-500 dark:text-slate-400 mb-0.5">Air Temp</div>
              <div className="text-xl font-bold font-mono tabular-nums text-slate-900 dark:text-white">
                {weather.tempF}°F
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500 dark:text-slate-400 mb-0.5 flex items-center gap-1">
                <Wind className="w-3 h-3" aria-hidden="true" />
                Wind
              </div>
              <div className="text-xl font-bold font-mono tabular-nums text-slate-900 dark:text-white">
                {weather.windSpeedMph}
                <span className="text-xs font-medium text-slate-500 dark:text-slate-400 ml-0.5">
                  mph
                </span>
              </div>
              <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                {weather.windCardinal} ({weather.windDirectionDeg}°)
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500 dark:text-slate-400 mb-0.5">Barometer</div>
              <div className="text-xl font-bold font-mono tabular-nums text-slate-900 dark:text-white">
                {weather.pressureInHg.toFixed(2)}
                <span className="text-xs font-medium text-slate-500 dark:text-slate-400 ml-0.5">
                  inHg
                </span>
              </div>
              <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                {weather.pressureHpa} hPa
              </div>
            </div>
          </div>
          <p className="mt-2.5 text-[11px] text-slate-500 dark:text-slate-400">
            Open-Meteo · Updated {formatTimestamp(weather.fetchedAt)}
            {elevationFt != null ? ` · Elev. ${elevationFt.toLocaleString()} ft` : ''}
          </p>
        </>
      ) : null}
    </section>
  );

  const renderHatchSection = (profile: RiverProfile) => {
    const entries = profile.hatches[seasonTab] ?? [];
    const current = getCurrentSeason();

    return (
      <section className="py-5 border-t border-slate-200 dark:border-slate-800">
        <div className="flex items-center justify-between gap-2 mb-3">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Seasonal Hatch &amp; Fly Box
          </h3>
          <span className="text-xs text-slate-500 dark:text-slate-400">Now: {current.label}</span>
        </div>

        <div
          className="flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800/80 mb-4 overflow-x-auto"
          role="tablist"
          aria-label="Select fishing season"
        >
          {SEASONS.map((s) => {
            const active = seasonTab === s.key;
            return (
              <button
                key={s.key}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setSeasonTab(s.key)}
                className={`flex-1 min-h-[34px] px-2.5 py-1 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {s.label}
              </button>
            );
          })}
        </div>

        <div className="space-y-3.5">
          {entries.map((entry) => (
            <div key={entry.insect} className="text-sm">
              <div className="flex items-baseline justify-between gap-2">
                <span className="font-semibold text-slate-900 dark:text-slate-100">
                  {entry.insect}
                </span>
                <span className="text-xs font-mono tabular-nums text-slate-600 dark:text-slate-300 whitespace-nowrap shrink-0">
                  {entry.sizes}
                </span>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {entry.timeWindow}
              </p>
              <p className="text-xs text-slate-700 dark:text-slate-200 mt-1">
                {entry.patterns.join(' · ')}
              </p>
            </div>
          ))}
        </div>
      </section>
    );
  };

  const publicLandName =
    selected.type === 'public_land'
      ? selected.properties.NAME?.trim() ||
        selected.properties.MGMT_DESCR?.trim() ||
        'Public Land Parcel'
      : '';
  const publicLandManager =
    selected.type === 'public_land'
      ? selected.properties.MANAGER?.trim() ||
        selected.properties.MANAGER_DE?.trim() ||
        'Unknown Agency'
      : '';

  const singleGaugeMeta =
    selected.type === 'gauge'
      ? GAUGE_STATIONS.find((g) => g.siteId === selected.id) ?? null
      : null;

  return (
    <aside
      aria-label="River, lake, public land, line, and waypoint details"
      className="fixed z-30 bottom-0 left-0 right-0 max-h-[82dvh] rounded-t-3xl md:rounded-t-none md:rounded-l-2xl md:top-[76px] md:bottom-4 md:left-auto md:right-4 md:max-h-none md:w-[420px] bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 shadow-2xl flex flex-col overflow-hidden transition-transform duration-200"
    >
      {/* Mobile drag handle */}
      <div className="md:hidden pt-2.5 pb-1 flex justify-center shrink-0">
        <div className="w-10 h-1.5 rounded-full bg-slate-300 dark:bg-slate-700" />
      </div>

      {/* Sticky Drawer Header */}
      <div className="px-5 pt-3 pb-4 md:pt-5 flex items-start justify-between gap-3 border-b border-slate-200 dark:border-slate-800 shrink-0">
        <div className="min-w-0">
          {selected.type === 'river' && (
            <>
              <div className="flex items-center gap-2 text-xs font-semibold mb-1">
                <span className="inline-block w-2.5 h-2.5 rounded-xs shrink-0 bg-sky-600 dark:bg-sky-400" />
                <span className="text-sky-700 dark:text-sky-400">Colorado Stream</span>
                {elevationFt != null && (
                  <span className="text-slate-500 dark:text-slate-400 font-mono font-normal">
                    · {elevationFt.toLocaleString()} ft
                  </span>
                )}
              </div>
              <h2 className="text-lg font-bold tracking-tight text-slate-900 dark:text-white leading-snug text-balance">
                {selected.riverName}
              </h2>
            </>
          )}

          {selected.type === 'lake' && (
            <>
              <div className="flex items-center gap-2 text-xs font-semibold mb-1">
                <span className="inline-block w-2.5 h-2.5 rounded-xs shrink-0 bg-sky-500/70 border border-sky-600" />
                <span className="text-sky-700 dark:text-sky-400">Lake &amp; Reservoir</span>
                {(selected.properties.elevation != null || elevationFt != null) && (
                  <span className="text-slate-500 dark:text-slate-400 font-mono font-normal">
                    ·{' '}
                    {Math.round(
                      typeof selected.properties.elevation === 'number'
                        ? selected.properties.elevation
                        : elevationFt ?? 0
                    ).toLocaleString()}{' '}
                    ft
                  </span>
                )}
              </div>
              <h2 className="text-lg font-bold tracking-tight text-slate-900 dark:text-white leading-snug text-balance">
                {selected.properties.lake_name?.trim() || 'Alpine Lake / Pond'}
              </h2>
            </>
          )}

          {selected.type === 'gold_medal' && (
            <>
              <div className="flex items-center gap-2 text-xs font-semibold mb-1">
                <span className="inline-block w-2.5 h-2.5 rounded-xs shrink-0 bg-amber-500" />
                <span className="text-amber-700 dark:text-amber-400">CPW Gold Medal Water</span>
                {formatMetersToMiles(selected.properties.Shape__Length) && (
                  <span className="text-slate-500 dark:text-slate-400 font-mono font-normal">
                    · {formatMetersToMiles(selected.properties.Shape__Length)}
                  </span>
                )}
              </div>
              <h2 className="text-lg font-bold tracking-tight text-slate-900 dark:text-white leading-snug text-balance">
                {selected.properties.WATERNAME?.trim() || 'Gold Medal Stream'}
              </h2>
            </>
          )}

          {selected.type === 'public_land' && (
            <>
              <div className="flex items-center gap-2 text-xs font-semibold mb-1">
                <span className="inline-block w-2.5 h-2.5 rounded-xs shrink-0 bg-green-600/50 border border-green-700" />
                <span className="text-green-700 dark:text-green-400">
                  Public Land · {publicLandManager}
                </span>
              </div>
              <h2 className="text-lg font-bold tracking-tight text-slate-900 dark:text-white leading-snug text-balance">
                {publicLandName}
              </h2>
            </>
          )}

          {selected.type === 'gauge' && singleGaugeMeta && (
            <>
              <div className="text-xs font-semibold text-sky-700 dark:text-sky-400 mb-1">
                {singleGaugeMeta.primarySource === 'DWR'
                  ? `CO DWR Flowmeter · ${singleGaugeMeta.dwrAbbrev ?? singleGaugeMeta.siteId}`
                  : `USGS Flowmeter · Site ${singleGaugeMeta.siteId}`}
              </div>
              <h2 className="text-lg font-bold tracking-tight text-slate-900 dark:text-white leading-snug text-balance">
                {singleGaugeMeta.shortName}
              </h2>
            </>
          )}

          {selected.type === 'waypoint' && waypoint && (
            <>
              <div className="text-xs font-semibold text-teal-700 dark:text-teal-400 mb-1">
                Spot Pin · {waypoint.category}
              </div>
              <h2 className="text-lg font-bold tracking-tight text-slate-900 dark:text-white leading-snug text-balance">
                {waypoint.title}
              </h2>
            </>
          )}

          {selected.type === 'custom_line' && customLine && (
            <>
              <div className="flex items-center gap-2 text-xs font-semibold mb-1">
                <span
                  className="inline-block w-3 h-1.5 rounded-full shrink-0"
                  style={{ backgroundColor: customLine.color }}
                />
                <span className="text-slate-700 dark:text-slate-300">
                  {customLine.category} · {customLine.lengthMiles.toFixed(2)} mi
                </span>
              </div>
              <h2 className="text-lg font-bold tracking-tight text-slate-900 dark:text-white leading-snug text-balance">
                {customLine.name}
              </h2>
            </>
          )}
        </div>

        <button
          type="button"
          onClick={onClose}
          className="min-h-[44px] min-w-[44px] -mr-2 -mt-1 inline-flex items-center justify-center rounded-xl text-slate-500 hover:text-slate-900 hover:bg-slate-100 dark:text-slate-400 dark:hover:text-white dark:hover:bg-slate-800 transition-colors shrink-0"
          aria-label="Close details panel"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {/* Scrollable Body */}
      <div className="px-5 pb-6 pb-safe overflow-y-auto frflow-scroll flex-1">
        {/* STATEWIDE RIVER / CREEK VIEW */}
        {selected.type === 'river' && (() => {
          const [cLat, cLng] = selected.clickLatLng;
          const mappedSorted = getGaugeStationsForRiver(selected.riverName)
            .map((station) => ({
              station,
              distanceMiles: haversineMiles(cLat, cLng, station.lat, station.lng),
            }))
            .sort((a, b) => a.distanceMiles - b.distanceMiles);
          const primaryStation = mappedSorted[0]?.station ?? null;

          return (
            <>
              <div className="py-3.5 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-3 text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                  <span className="inline-flex items-center gap-1">
                    <Compass className="w-3.5 h-3.5 text-slate-400 shrink-0" aria-hidden="true" />
                    {formatCoords(cLat, cLng)}
                  </span>
                  {elevationFt != null && (
                    <span className="inline-flex items-center gap-1">
                      <Mountain className="w-3.5 h-3.5 text-slate-400 shrink-0" aria-hidden="true" />
                      {elevationFt.toLocaleString()} ft
                    </span>
                  )}
                </div>
                <a
                  href={buildDirectionsUrl(cLat, cLng, selected.riverName)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-teal-700 dark:text-teal-400 hover:underline whitespace-nowrap shrink-0"
                >
                  <Navigation className="w-3.5 h-3.5" />
                  Directions
                </a>
              </div>

              {mappedSorted.length > 0
                ? renderGaugesSection(
                    mappedSorted.map((item, idx) => ({
                      station: item.station,
                      distanceMiles: item.distanceMiles,
                      isClosestSegment: mappedSorted.length > 1 && idx === 0,
                    })),
                    mappedSorted.length > 1 ? 'Segment River Flows' : 'Mapped River Flow',
                    mappedSorted.length > 1
                  )
                : renderNearbyAutoGaugeSection('Nearest Active Gauge (25-mi Auto Lookup)')}

              {renderTacticalSection(selected.riverName, primaryStation)}

              {renderWeatherSection(
                'Hyper-Local Weather',
                `At clicked point · ${formatCoords(cLat, cLng)}`
              )}

              {riverProfile && (
                <>
                  <section className="py-5 border-t border-slate-200 dark:border-slate-800 space-y-3.5 text-sm">
                    <div>
                      <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 mb-1">
                        Regulations Summary
                      </h3>
                      <p className="text-slate-700 dark:text-slate-300 leading-relaxed">
                        {riverProfile.regulationsSummary}
                      </p>
                    </div>
                    <div>
                      <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 mb-1">
                        Access Notes
                      </h3>
                      <p className="text-slate-700 dark:text-slate-300 leading-relaxed">
                        {riverProfile.accessSummary}
                      </p>
                    </div>
                    <div>
                      <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 mb-1">
                        Wading &amp; Species
                      </h3>
                      <p className="text-slate-700 dark:text-slate-300 leading-relaxed">
                        {riverProfile.wadingNotes}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-1.5">
                        Primary species: {riverProfile.species.join(' · ')}
                      </p>
                    </div>
                  </section>

                  {renderHatchSection(riverProfile)}
                </>
              )}
            </>
          );
        })()}

        {/* LAKE & RESERVOIR VIEW */}
        {selected.type === 'lake' && (() => {
          const props = selected.properties;
          const areaSqKm = typeof props.areasqkm === 'number' ? props.areasqkm : null;
          const acres = areaSqKm != null ? Math.round(areaSqKm * 247.105) : null;
          const displayElev =
            typeof props.elevation === 'number' ? Math.round(props.elevation) : elevationFt;
          const label = props.lake_name?.trim() || 'Alpine Lake / Pond';

          return (
            <>
              <section className="py-4 space-y-3.5 text-sm">
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <div className="text-xs text-slate-500 dark:text-slate-400">Elevation</div>
                    <div className="text-lg font-bold font-mono tabular-nums text-slate-900 dark:text-white">
                      {displayElev != null ? `${displayElev.toLocaleString()} ft` : '···'}
                    </div>
                  </div>
                  <div>
                    <div className="text-xs text-slate-500 dark:text-slate-400">Surface Area</div>
                    <div className="text-lg font-bold font-mono tabular-nums text-slate-900 dark:text-white">
                      {acres != null ? `${acres.toLocaleString()} ac` : '—'}
                    </div>
                    {areaSqKm != null && (
                      <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                        {areaSqKm.toFixed(2)} km²
                      </div>
                    )}
                  </div>
                </div>

                <div className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                  <Compass className="w-3.5 h-3.5 text-slate-400 shrink-0" aria-hidden="true" />
                  {formatCoords(selected.clickLatLng[0], selected.clickLatLng[1])}
                </div>

                <a
                  href={buildDirectionsUrl(selected.clickLatLng[0], selected.clickLatLng[1], label)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl bg-slate-900 dark:bg-teal-600 text-white text-sm font-semibold hover:bg-slate-800 dark:hover:bg-teal-500 transition-colors"
                >
                  <Navigation className="w-4 h-4" />
                  Directions to Lake / Reservoir
                </a>
              </section>

              {renderWeatherSection('Local Wind & Temperature')}
              {renderNearbyAutoGaugeSection('Nearest Active Stream Gauge')}
            </>
          );
        })()}

        {/* GOLD MEDAL WATER VIEW */}
        {selected.type === 'gold_medal' && (() => {
          const props = selected.properties;
          const [cLat, cLng] = selected.clickLatLng;
          const lengthLabel = formatMetersToMiles(props.Shape__Length);
          const editDate = formatGisDate(props.EDIT_DATE);
          const mappedSorted = getGaugeStationsForRiver(props.WATERNAME)
            .map((station) => ({
              station,
              distanceMiles: haversineMiles(cLat, cLng, station.lat, station.lng),
            }))
            .sort((a, b) => a.distanceMiles - b.distanceMiles);
          const primaryStation = mappedSorted[0]?.station ?? null;
          const reachName = props.WATERNAME?.trim() || 'Gold Medal Water';

          return (
            <>
              <section className="py-4 space-y-3 text-sm">
                <div>
                  <span className="text-xs text-slate-500 dark:text-slate-400 block mb-0.5">
                    Gold Medal Designated Reach
                  </span>
                  <p className="font-semibold text-slate-900 dark:text-white leading-snug">
                    {props.Gold_Medal?.trim() || 'Colorado Parks & Wildlife Gold Medal Water'}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600 dark:text-slate-300">
                  {lengthLabel && (
                    <span className="font-mono tabular-nums">Reach length: {lengthLabel}</span>
                  )}
                  {elevationFt != null && (
                    <span className="font-mono tabular-nums">
                      Elev: {elevationFt.toLocaleString()} ft
                    </span>
                  )}
                  {editDate && <span>CPW updated: {editDate}</span>}
                </div>

                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  CPW Gold Medal Waters sustain at least 60 lbs of trout per acre and 12+ quality
                  trout (14&quot;+) per acre. Special artificial flies &amp; lures and
                  catch-and-release or slot limits apply — verify posted trailhead kiosks.
                </p>

                <a
                  href={buildDirectionsUrl(cLat, cLng, reachName)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl bg-slate-900 dark:bg-teal-600 text-white text-sm font-semibold hover:bg-slate-800 dark:hover:bg-teal-500 transition-colors"
                >
                  <Navigation className="w-4 h-4" />
                  Directions to Clicked Reach
                </a>
              </section>

              {mappedSorted.length > 0
                ? renderGaugesSection(
                    mappedSorted.map((item, idx) => ({
                      station: item.station,
                      distanceMiles: item.distanceMiles,
                      isClosestSegment: mappedSorted.length > 1 && idx === 0,
                    })),
                    mappedSorted.length > 1 ? 'Segment Stream Gauges' : 'Mapped Stream Gauge',
                    mappedSorted.length > 1
                  )
                : renderNearbyAutoGaugeSection('Nearest Active Gauge (25-mi Auto Lookup)')}

              {renderTacticalSection(reachName, primaryStation)}

              {renderWeatherSection('Hyper-Local Weather', formatCoords(cLat, cLng))}

              {riverProfile && (
                <>
                  <section className="py-5 border-t border-slate-200 dark:border-slate-800 space-y-3 text-sm">
                    <div>
                      <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 mb-1">
                        Regulations &amp; Access Summary
                      </h3>
                      <p className="text-slate-700 dark:text-slate-300 leading-relaxed">
                        {riverProfile.regulationsSummary}
                      </p>
                      <p className="text-slate-700 dark:text-slate-300 leading-relaxed mt-2">
                        {riverProfile.accessSummary}
                      </p>
                    </div>
                  </section>
                  {renderHatchSection(riverProfile)}
                </>
              )}
            </>
          );
        })()}

        {/* PUBLIC LAND POLYGON VIEW */}
        {selected.type === 'public_land' && (() => {
          const props = selected.properties;
          const access = getAccessStatusDisplay(props.PUBLIC_ACC);
          const nearest = findNearestGauge(selected.clickLatLng[0], selected.clickLatLng[1]);

          return (
            <>
              <section className="py-4 space-y-3 text-sm">
                <div className="grid grid-cols-1 gap-3">
                  <div>
                    <span className="text-xs text-slate-500 dark:text-slate-400 block">
                      Parcel Name
                    </span>
                    <span className="font-semibold text-slate-900 dark:text-white">
                      {publicLandName}
                    </span>
                  </div>
                  <div>
                    <span className="text-xs text-slate-500 dark:text-slate-400 block">
                      Managing Agency
                    </span>
                    <span className="font-medium text-slate-900 dark:text-slate-100">
                      {publicLandManager}
                    </span>
                  </div>
                  {props.MGMT_DESCR &&
                    props.MGMT_DESCR.trim() !== '' &&
                    props.MGMT_DESCR.trim() !== publicLandName && (
                      <div>
                        <span className="text-xs text-slate-500 dark:text-slate-400 block">
                          Management Designation
                        </span>
                        <span className="text-slate-700 dark:text-slate-300">
                          {props.MGMT_DESCR.trim()}
                        </span>
                      </div>
                    )}
                  <div>
                    <span className="text-xs text-slate-500 dark:text-slate-400 block">
                      Public Access Status
                    </span>
                    <span className={`font-semibold ${access.className}`}>{access.label}</span>
                  </div>
                </div>

                <div className="pt-1 text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                  <Compass className="w-3.5 h-3.5 text-slate-400 shrink-0" aria-hidden="true" />
                  {formatCoords(selected.clickLatLng[0], selected.clickLatLng[1])}
                </div>

                <a
                  href={buildDirectionsUrl(
                    selected.clickLatLng[0],
                    selected.clickLatLng[1],
                    publicLandName
                  )}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl bg-slate-900 dark:bg-teal-600 text-white text-sm font-semibold hover:bg-slate-800 dark:hover:bg-teal-500 transition-colors"
                >
                  <Navigation className="w-4 h-4" />
                  Get Directions Here
                </a>
              </section>

              {renderWeatherSection('Hyper-Local Weather')}
              {renderGaugesSection([nearest], 'Nearest Stream Gauge')}
            </>
          );
        })()}

        {/* PHYSICAL FLOWMETER GAUGE VIEW */}
        {selected.type === 'gauge' && singleGaugeMeta && (() => {
          const reading = gauges[singleGaugeMeta.siteId];
          const lat = reading?.lat ?? singleGaugeMeta.lat;
          const lng = reading?.lng ?? singleGaugeMeta.lng;

          return (
            <>
              <div className="py-3 text-xs text-slate-500 dark:text-slate-400 space-y-1">
                <p>{reading?.siteName ?? singleGaugeMeta.fullName}</p>
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono tabular-nums">
                    {formatCoords(lat, lng)} · Elev. {singleGaugeMeta.elevationFt.toLocaleString()}{' '}
                    ft
                  </span>
                  <a
                    href={buildDirectionsUrl(lat, lng, singleGaugeMeta.shortName)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 font-semibold text-teal-700 dark:text-teal-400 hover:underline whitespace-nowrap shrink-0"
                  >
                    <Navigation className="w-3 h-3" />
                    Directions
                  </a>
                </div>
              </div>

              {renderGaugesSection([{ station: singleGaugeMeta }], 'Live Flowmeter Telemetry')}
              {renderWeatherSection()}

              {riverProfile && (
                <section className="py-5 border-t border-slate-200 dark:border-slate-800">
                  <button
                    type="button"
                    onClick={() =>
                      onSelectFeature({
                        type: 'river',
                        riverName: riverProfile.riverName,
                        clickLatLng: [lat, lng],
                      })
                    }
                    className="w-full min-h-[52px] px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 flex items-center justify-between gap-3 text-left hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
                  >
                    <div className="min-w-0">
                      <div className="text-xs text-slate-500 dark:text-slate-400">
                        Mapped River Guide &amp; Hatches
                      </div>
                      <div className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                        {riverProfile.riverName}
                      </div>
                    </div>
                    <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
                  </button>
                </section>
              )}
            </>
          );
        })()}

        {/* CUSTOM DRAWN LINE VIEW */}
        {selected.type === 'custom_line' && customLine && (() => {
          const startPt = customLine.coordinates[0];
          return (
            <>
              <div className="py-4 space-y-3">
                <div className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                  {customLine.lengthMiles.toFixed(2)} miles · {customLine.coordinates.length} points
                  · Saved {formatTimestamp(customLine.createdAt)}
                </div>

                <div className="flex items-center gap-2">
                  <a
                    href={buildDirectionsUrl(startPt[0], startPt[1], customLine.name)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex-1 min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl bg-slate-900 dark:bg-teal-600 text-white text-sm font-semibold hover:bg-slate-800 dark:hover:bg-teal-500 transition-colors"
                  >
                    <Navigation className="w-4 h-4" />
                    Directions to Start
                  </a>
                  <button
                    type="button"
                    onClick={() => onEditLine(customLine)}
                    className="min-h-[44px] px-4 inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-700 text-sm font-semibold text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                  >
                    <Pencil className="w-4 h-4" />
                    Edit
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setConfirmDeleteId(confirmDeleteId === customLine.id ? null : customLine.id)
                    }
                    className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl border border-slate-300 dark:border-slate-700 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 transition-colors"
                    aria-label="Delete drawn line"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>

                {confirmDeleteId === customLine.id && (
                  <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 flex items-center justify-between gap-3">
                    <span className="text-xs font-medium text-red-900 dark:text-red-200">
                      Delete this drawn line?
                    </span>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(null)}
                        className="px-2.5 py-1.5 text-xs font-medium rounded-lg text-slate-700 dark:text-slate-200 hover:bg-white/60 dark:hover:bg-slate-800"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setConfirmDeleteId(null);
                          onDeleteLine(customLine.id);
                        }}
                        className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-red-600 text-white hover:bg-red-700"
                      >
                        Delete
                      </button>
                    </div>
                  </div>
                )}
              </div>

              <section className="py-5 border-t border-slate-200 dark:border-slate-800">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 mb-1.5">
                  Line Notes
                </h3>
                {customLine.notes.trim() ? (
                  <p className="text-sm text-slate-700 dark:text-slate-300 whitespace-pre-wrap leading-relaxed">
                    {customLine.notes}
                  </p>
                ) : (
                  <p className="text-sm text-slate-500 dark:text-slate-400 italic">
                    No notes recorded yet. Tap Edit to add access tips or boundary details.
                  </p>
                )}
              </section>

              {renderNearbyAutoGaugeSection('Nearest Active Gauge')}
              {renderWeatherSection('Local Weather at Start Point')}
            </>
          );
        })()}

        {/* SMART SPOT PIN VIEW */}
        {selected.type === 'waypoint' && waypoint && (() => {
          const liveEst = waypoint.liveCfs ?? waypoint.snapshot?.cfs ?? null;
          return (
            <>
              <div className="py-4 space-y-3">
                <div className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                  {formatCoords(waypoint.lat, waypoint.lng)}
                  {elevationFt != null ? ` · ${elevationFt.toLocaleString()} ft` : ''} · Saved{' '}
                  {formatTimestamp(waypoint.createdAt)}
                </div>

                {/* Live estimated CFS summary + Refresh */}
                <div className="flex items-center justify-between gap-2 py-2.5 px-3 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700">
                  <div className="min-w-0">
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      Live Estimated Flow
                    </div>
                    <div className="text-base font-bold font-mono tabular-nums text-slate-900 dark:text-white">
                      {liveEst != null ? `~${formatCfs(liveEst)} CFS` : 'Ice / Seasonal'}
                    </div>
                    {(waypoint.liveGaugeName || waypoint.snapshot?.nearestRiverName) && (
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                        {waypoint.liveGaugeName ?? waypoint.snapshot?.nearestRiverName}
                        {waypoint.liveDistanceMiles != null
                          ? ` (${waypoint.liveDistanceMiles} mi)`
                          : waypoint.snapshot?.distanceMiles != null
                          ? ` (${waypoint.snapshot.distanceMiles} mi)`
                          : ''}
                      </div>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={onRefreshPinFlows}
                    disabled={refreshingPinFlows}
                    className="min-h-[38px] px-3 rounded-lg border border-slate-300 dark:border-slate-600 text-xs font-semibold text-slate-800 dark:text-slate-100 inline-flex items-center gap-1.5 hover:bg-white dark:hover:bg-slate-700 transition-colors disabled:opacity-50 shrink-0"
                  >
                    <RefreshCw
                      className={`w-3.5 h-3.5 ${refreshingPinFlows ? 'animate-spin' : ''}`}
                    />
                    Refresh
                  </button>
                </div>

                {/* One-tap Apple / Google Maps Directions */}
                <div className="flex items-center gap-2">
                  <a
                    href={buildAppleMapsUrl(waypoint.lat, waypoint.lng, waypoint.title)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex-1 min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl bg-slate-900 dark:bg-teal-600 text-white text-xs sm:text-sm font-semibold hover:bg-slate-800 dark:hover:bg-teal-500 transition-colors px-3"
                  >
                    <Navigation className="w-4 h-4 shrink-0" />
                    Open in Apple Maps
                  </a>
                  <a
                    href={buildGoogleMapsUrl(waypoint.lat, waypoint.lng)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="min-h-[44px] px-3 inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-700 text-xs sm:text-sm font-semibold text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
                  >
                    Google Maps
                  </a>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onEditWaypoint(waypoint)}
                    className="flex-1 min-h-[42px] px-4 inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-700 text-sm font-semibold text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                  >
                    <Pencil className="w-4 h-4" />
                    Edit Pin
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setConfirmDeleteId(confirmDeleteId === waypoint.id ? null : waypoint.id)
                    }
                    className="min-h-[42px] min-w-[44px] inline-flex items-center justify-center rounded-xl border border-slate-300 dark:border-slate-700 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 transition-colors"
                    aria-label="Delete waypoint"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>

                {confirmDeleteId === waypoint.id && (
                  <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 flex items-center justify-between gap-3">
                    <span className="text-xs font-medium text-red-900 dark:text-red-200">
                      Delete this spot pin?
                    </span>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(null)}
                        className="px-2.5 py-1.5 text-xs font-medium rounded-lg text-slate-700 dark:text-slate-200 hover:bg-white/60 dark:hover:bg-slate-800"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setConfirmDeleteId(null);
                          onDeleteWaypoint(waypoint.id);
                        }}
                        className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-red-600 text-white hover:bg-red-700"
                      >
                        Delete
                      </button>
                    </div>
                  </div>
                )}
              </div>

              <section className="py-5 border-t border-slate-200 dark:border-slate-800">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 mb-1.5">
                  Fly / Rig Notes
                </h3>
                {waypoint.notes.trim() ? (
                  <p className="text-sm text-slate-700 dark:text-slate-300 whitespace-pre-wrap leading-relaxed">
                    {waypoint.notes}
                  </p>
                ) : (
                  <p className="text-sm text-slate-500 dark:text-slate-400 italic">
                    No notes recorded yet. Tap Edit Pin to log flies, tippet, or clarity.
                  </p>
                )}
              </section>

              {waypoint.snapshot && (
                <section className="py-5 border-t border-slate-200 dark:border-slate-800">
                  <div className="flex items-center justify-between gap-2 mb-3">
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      Conditions When Logged
                    </h3>
                    <span className="text-xs text-slate-500 dark:text-slate-400">
                      {formatTimestamp(waypoint.snapshot.capturedAt)}
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mb-3">
                    Gauge: {waypoint.snapshot.nearestRiverName} ({waypoint.snapshot.distanceMiles}{' '}
                    mi away)
                  </p>
                  <div className="grid grid-cols-3 gap-3 text-sm font-mono tabular-nums">
                    <div>
                      <div className="text-xs font-sans text-slate-500 dark:text-slate-400">Flow</div>
                      <div className="font-semibold text-slate-900 dark:text-white">
                        {waypoint.snapshot.cfs != null
                          ? `${formatCfs(waypoint.snapshot.cfs)} CFS`
                          : 'Ice / Seasonal'}
                      </div>
                    </div>
                    <div>
                      <div className="text-xs font-sans text-slate-500 dark:text-slate-400">
                        Air Temp
                      </div>
                      <div className="font-semibold text-slate-900 dark:text-white">
                        {waypoint.snapshot.airTempF != null
                          ? `${waypoint.snapshot.airTempF}°F`
                          : '—'}
                      </div>
                    </div>
                    <div>
                      <div className="text-xs font-sans text-slate-500 dark:text-slate-400">Wind</div>
                      <div className="font-semibold text-slate-900 dark:text-white">
                        {waypoint.snapshot.windSpeedMph != null
                          ? `${waypoint.snapshot.windSpeedMph} ${waypoint.snapshot.windCardinal ?? ''}`
                          : '—'}
                      </div>
                    </div>
                    <div>
                      <div className="text-xs font-sans text-slate-500 dark:text-slate-400">
                        Gage Ht
                      </div>
                      <div className="font-semibold text-slate-900 dark:text-white">
                        {waypoint.snapshot.gageHeightFt != null
                          ? `${waypoint.snapshot.gageHeightFt.toFixed(2)} ft`
                          : '—'}
                      </div>
                    </div>
                    <div>
                      <div className="text-xs font-sans text-slate-500 dark:text-slate-400">
                        Water
                      </div>
                      <div className="font-semibold text-slate-900 dark:text-white">
                        {waypoint.snapshot.waterTempF != null
                          ? `${waypoint.snapshot.waterTempF.toFixed(1)}°F`
                          : '—'}
                      </div>
                    </div>
                    <div>
                      <div className="text-xs font-sans text-slate-500 dark:text-slate-400">
                        Pressure
                      </div>
                      <div className="font-semibold text-slate-900 dark:text-white">
                        {waypoint.snapshot.pressureInHg != null
                          ? `${waypoint.snapshot.pressureInHg.toFixed(2)} inHg`
                          : '—'}
                      </div>
                    </div>
                  </div>
                </section>
              )}

              {renderNearbyAutoGaugeSection('Current Nearest Active Gauge')}
              {renderWeatherSection('Current Local Weather')}
            </>
          );
        })()}
      </div>
    </aside>
  );
}
