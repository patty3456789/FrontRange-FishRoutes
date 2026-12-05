import { useEffect, useMemo, useState } from 'react';
import {
  ArrowUpRight,
  Compass,
  Loader2,
  Snowflake,
  Tent,
  Thermometer,
  Wind,
  X,
} from 'lucide-react';
import { GAUGE_STATIONS, getCurrentSeason } from '../data/coloradoRivers';
import { fetchLocalWeather, getCachedWeather } from '../services/weatherApi';
import type { UsgsGaugeReading, WeatherReading } from '../types';
import { formatCfs } from '../utils/geo';

export interface SuggestedSpotPick {
  riverName: string;
  center: [number, number];
  zoom: number;
  gaugeId?: string;
}

interface SuggestionsDrawerProps {
  open: boolean;
  gauges: Record<string, UsgsGaugeReading>;
  gaugesLoading: boolean;
  onClose: () => void;
  onPickSpot: (spot: SuggestedSpotPick) => void;
}

type SuggestionsTab = 'prime' | 'tailwaters' | 'trips';

interface TailwaterCard {
  id: string;
  title: string;
  riverName: string;
  gaugeId: string;
  sourceNote: string;
  center: [number, number];
  zoom: number;
  optimalRange: [number, number];
  elevationFt: number;
  summary: string;
  bestWindow: string;
}

const WINTER_TAILWATERS: TailwaterCard[] = [
  {
    id: 'dream-stream',
    title: 'Dream Stream (Spinney → Eleven Mile)',
    riverName: 'South Platte River',
    gaugeId: 'PLAHARCO',
    sourceNote: 'CO DWR PLAHARCO · USGS 06695000',
    center: [38.948, -105.616],
    zoom: 13,
    optimalRange: [60, 220],
    elevationFt: 8650,
    summary: 'Open meadow Gold Medal flats holding lake-run browns, rainbows, and kokanee. Wind-exposed; dress in layers.',
    bestWindow: '10:30 AM – 3:00 PM',
  },
  {
    id: 'cheesman-deckers',
    title: 'Cheesman Canyon & Deckers',
    riverName: 'South Platte River',
    gaugeId: 'PLACHECO',
    sourceNote: 'CO DWR PLACHECO',
    center: [39.255, -105.227],
    zoom: 13,
    optimalRange: [80, 320],
    elevationFt: 6500,
    summary: 'Consistent bottom-release flows stay ice-free all winter. Technical 6X midge and BWO water with high trout density.',
    bestWindow: '11:00 AM – 3:30 PM',
  },
  {
    id: 'blue-river',
    title: 'Blue River below Dillon Dam',
    riverName: 'Blue River',
    gaugeId: '09050700',
    sourceNote: 'USGS 09050700',
    center: [39.633, -106.066],
    zoom: 13,
    optimalRange: [50, 250],
    elevationFt: 8740,
    summary: 'Year-round Mysis shrimp tailwater through Silverthorne. Easy walk-wade access with reliable winter stability.',
    bestWindow: '11:00 AM – 2:30 PM',
  },
  {
    id: 'taylor-river',
    title: 'Taylor River below Taylor Park',
    riverName: 'Taylor River',
    gaugeId: '09109000',
    sourceNote: 'USGS 09109000',
    center: [38.818, -106.609],
    zoom: 13,
    optimalRange: [80, 300],
    elevationFt: 9170,
    summary: 'Classic C&R Mysis trophy water right below the dam, transitioning into scenic pocket water down Taylor Canyon.',
    bestWindow: '11:30 AM – 2:30 PM',
  },
  {
    id: 'fryingpan',
    title: 'Fryingpan River below Ruedi Dam',
    riverName: 'Fryingpan River',
    gaugeId: '09080400',
    sourceNote: 'USGS 09080400',
    center: [39.364, -106.824],
    zoom: 13,
    optimalRange: [40, 200],
    elevationFt: 7600,
    summary: 'Famed 14-mile Gold Medal tailwater east of Basalt. Predictable winter midges, Mysis near the toilet bowl, and clear glides.',
    bestWindow: '11:30 AM – 3:00 PM',
  },
  {
    id: 'gunnison-gorge',
    title: 'Gunnison Gorge / East Portal',
    riverName: 'Gunnison River',
    gaugeId: '09128000',
    sourceNote: 'USGS 09128000',
    center: [38.529, -107.649],
    zoom: 12,
    optimalRange: [300, 950],
    elevationFt: 6530,
    summary: 'Lower-elevation western slope tailwater below Crystal Dam offering warmer winter canyon temps and big rainbows/browns.',
    bestWindow: '11:00 AM – 3:30 PM',
  },
];

interface TripZone {
  id: string;
  name: string;
  region: string;
  elevationRange: string;
  campNotes: string;
  summary: string;
  overviewCenter: [number, number];
  overviewZoom: number;
  stops: Array<{
    label: string;
    riverName: string;
    gaugeId?: string;
    center: [number, number];
    zoom: number;
  }>;
}

const TRIP_ZONES: TripZone[] = [
  {
    id: 'crested-butte',
    name: 'Crested Butte / East & Taylor Rivers',
    region: 'Gunnison Basin · Western Slope',
    elevationRange: '8,000 – 9,200 ft',
    campNotes: 'Dispersed USFS camping along Taylor Canyon, Cement Creek, and Brush Creek; town lodging in Almont & Crested Butte.',
    summary: 'Pair technical C&R tailwater fishing below Taylor Park Dam with freestone walks along the East and Slate Rivers.',
    overviewCenter: [38.795, -106.765],
    overviewZoom: 11,
    stops: [
      { label: 'Taylor below Dam', riverName: 'Taylor River', gaugeId: '09109000', center: [38.818, -106.609], zoom: 13 },
      { label: 'East River at Almont', riverName: 'East River', gaugeId: '09112500', center: [38.664, -106.847], zoom: 12 },
      { label: 'Slate River Flats', riverName: 'Slate River', center: [38.867, -106.968], zoom: 13 },
    ],
  },
  {
    id: 'south-park',
    name: 'South Park / Dream Stream & Eleven Mile',
    region: 'Park County · High Meadow',
    elevationRange: '8,000 – 8,700 ft',
    campNotes: 'Eleven Mile State Park campgrounds, USFS sites in Eleven Mile Canyon, and BLM pullouts near Hartsel.',
    summary: 'Iconic stillwater + tailwater weekend: fish the Dream Stream at sunrise, then slide into granite pocket water in Eleven Mile Canyon.',
    overviewCenter: [38.94, -105.51],
    overviewZoom: 11,
    stops: [
      { label: 'Dream Stream', riverName: 'South Platte River', gaugeId: 'PLAHARCO', center: [38.948, -105.616], zoom: 13 },
      { label: 'Eleven Mile Canyon', riverName: 'South Platte River', gaugeId: 'PLAGEOCO', center: [38.91, -105.365], zoom: 13 },
    ],
  },
  {
    id: 'boulder-stvrain',
    name: 'Boulder & St. Vrain Canyons',
    region: 'Northern Front Range',
    elevationRange: '5,200 – 8,200 ft',
    campNotes: 'Gross Reservoir, Brainard Lake corridor, and Roosevelt National Forest dispersed sites off Peak-to-Peak Hwy.',
    summary: 'Quick-strike canyon pocket water within 45 minutes of town. Compare high shaded boulder runs with warmer lower town beats.',
    overviewCenter: [40.09, -105.36],
    overviewZoom: 11,
    stops: [
      { label: 'Boulder Creek (Orodell)', riverName: 'Boulder Creek', gaugeId: 'BOCOROCO', center: [40.006, -105.329], zoom: 13 },
      { label: 'Boulder Creek (75th St)', riverName: 'Boulder Creek', gaugeId: '06730200', center: [40.052, -105.179], zoom: 13 },
      { label: 'South Boulder Creek', riverName: 'South Boulder Creek', gaugeId: 'BOCELSCO', center: [39.931, -105.284], zoom: 13 },
      { label: 'St. Vrain at Lyons', riverName: 'Saint Vrain Creek', gaugeId: 'SVCLYOCO', center: [40.218, -105.26], zoom: 13 },
    ],
  },
  {
    id: 'blue-dillon',
    name: 'Blue River & Dillon Corridor',
    region: 'Summit County · I-70',
    elevationRange: '8,200 – 8,800 ft',
    campNotes: 'Heaton Bay & Peak One USFS campgrounds on Dillon Reservoir, plus Green Mountain Reservoir sites north of Silverthorne.',
    summary: 'Year-round tailwater reliability paired with alpine reservoir trolling/shore access and quick hops to Gore Creek.',
    overviewCenter: [39.71, -106.13],
    overviewZoom: 11,
    stops: [
      { label: 'Blue below Dillon', riverName: 'Blue River', gaugeId: '09050700', center: [39.633, -106.066], zoom: 13 },
      { label: 'Lower Blue (Green Mtn)', riverName: 'Blue River', center: [39.882, -106.332], zoom: 12 },
    ],
  },
];

interface PrimeCandidate {
  id: string;
  label: string;
  riverName: string;
  gaugeId: string;
  center: [number, number];
  zoom: number;
  optMin: number;
  optMax: number;
  isTailwater: boolean;
}

const PRIME_CANDIDATES: PrimeCandidate[] = [
  ...GAUGE_STATIONS.map((st) => ({
    id: st.siteId,
    label: st.shortName,
    riverName: st.riverName,
    gaugeId: st.siteId,
    center: [st.lat, st.lng] as [number, number],
    zoom: 13,
    optMin: st.optimalMinCfs,
    optMax: st.optimalMaxCfs,
    isTailwater: /south platte|blue river|taylor river|south boulder/i.test(st.riverName),
  })),
  {
    id: '09080400',
    label: 'Fryingpan below Ruedi',
    riverName: 'Fryingpan River',
    gaugeId: '09080400',
    center: [39.364, -106.824],
    zoom: 13,
    optMin: 40,
    optMax: 200,
    isTailwater: true,
  },
  {
    id: '09128000',
    label: 'Gunnison Gorge',
    riverName: 'Gunnison River',
    gaugeId: '09128000',
    center: [38.529, -107.649],
    zoom: 12,
    optMin: 300,
    optMax: 950,
    isTailwater: true,
  },
];

export function SuggestionsDrawer({
  open,
  gauges,
  gaugesLoading,
  onClose,
  onPickSpot,
}: SuggestionsDrawerProps) {
  const [tab, setTab] = useState<SuggestionsTab>('prime');
  const [weatherById, setWeatherById] = useState<Record<string, WeatherReading>>({});
  const [weatherLoading, setWeatherLoading] = useState(false);

  // Hydrate live Open-Meteo air temp & wind for candidate rivers when drawer opens
  useEffect(() => {
    if (!open) return;
    let cancelled = false;

    const initial: Record<string, WeatherReading> = {};
    for (const c of PRIME_CANDIDATES) {
      const cached = getCachedWeather(c.center[0], c.center[1]);
      if (cached) initial[c.id] = cached;
    }
    if (Object.keys(initial).length > 0) {
      setWeatherById((prev) => ({ ...initial, ...prev }));
    }

    const missing = PRIME_CANDIDATES.filter((c) => !initial[c.id]);
    if (missing.length === 0) return;

    setWeatherLoading(true);
    Promise.all(
      missing.map(async (c) => {
        try {
          const w = await fetchLocalWeather(c.center[0], c.center[1]);
          return [c.id, w] as const;
        } catch {
          return null;
        }
      })
    )
      .then((results) => {
        if (cancelled) return;
        const patch: Record<string, WeatherReading> = {};
        for (const r of results) {
          if (r) patch[r[0]] = r[1];
        }
        if (Object.keys(patch).length > 0) {
          setWeatherById((prev) => ({ ...prev, ...patch }));
        }
      })
      .finally(() => {
        if (!cancelled) setWeatherLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [open]);

  const season = getCurrentSeason();

  const rankedPrime = useMemo(() => {
    return PRIME_CANDIDATES.map((c) => {
      const r = gauges[c.gaugeId];
      const w = weatherById[c.id];
      let score = 50;
      const reasons: string[] = [];

      if (r?.cfs != null) {
        if (r.iceAffected) {
          score -= 10;
          reasons.push('ice-affected flow');
        } else if (r.cfs >= c.optMin && r.cfs <= c.optMax) {
          score += 26;
          reasons.push('in prime wading range');
        } else if (r.cfs < c.optMin) {
          score += 8;
          reasons.push('low technical flow');
        } else if (r.cfs <= c.optMax * 1.4) {
          score += 4;
          reasons.push('slightly elevated flow');
        } else {
          score -= 16;
          reasons.push('high water');
        }
      } else {
        score -= 22;
        reasons.push('winter / seasonal sensor');
      }

      if (season.key === 'winter' && c.isTailwater) {
        score += 14;
        reasons.push('ice-free tailwater');
      }

      if (w) {
        if (w.windSpeedMph <= 8) {
          score += 12;
          reasons.push('calm wind');
        } else if (w.windSpeedMph <= 14) {
          score += 5;
        } else {
          score -= 10;
          reasons.push(`gusty (${w.windSpeedMph} mph)`);
        }

        if (w.tempF >= 42 && w.tempF <= 72) {
          score += 12;
          reasons.push(`mild ${w.tempF}°F air`);
        } else if (w.tempF >= 32 && w.tempF < 42) {
          score += 4;
        } else if (w.tempF < 25) {
          score -= 8;
        } else if (w.tempF > 82) {
          score -= 6;
        }
      }

      const clamped = Math.max(10, Math.min(99, Math.round(score)));
      const verdict =
        clamped >= 80
          ? 'Prime'
          : clamped >= 62
          ? 'Good'
          : clamped >= 45
          ? 'Fair'
          : 'Tough';

      const summary =
        reasons.length > 0
          ? reasons.slice(0, 2).join(' · ').replace(/^\w/, (ch) => ch.toUpperCase())
          : 'Live telemetry monitoring';

      return { candidate: c, reading: r, weather: w, score: clamped, verdict, summary };
    }).sort((a, b) => b.score - a.score);
  }, [gauges, weatherById, season.key]);

  if (!open) return null;

  return (
    <aside
      aria-label="Where to fish today scouting suggestions"
      className="fixed z-40 bottom-0 left-0 right-0 max-h-[85dvh] rounded-t-3xl md:rounded-t-none md:rounded-l-2xl md:top-[76px] md:bottom-4 md:left-auto md:right-4 md:max-h-none md:w-[440px] bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 shadow-2xl flex flex-col overflow-hidden"
    >
      {/* Mobile handle */}
      <div className="md:hidden pt-2.5 pb-1 flex justify-center shrink-0">
        <div className="w-10 h-1.5 rounded-full bg-slate-300 dark:bg-slate-700" />
      </div>

      {/* Header */}
      <div className="px-5 pt-3 pb-3 md:pt-5 border-b border-slate-200 dark:border-slate-800 shrink-0">
        <div className="flex items-start justify-between gap-3 mb-3">
          <div>
            <div className="text-xs font-semibold text-teal-700 dark:text-teal-400 flex items-center gap-1.5">
              <Compass className="w-3.5 h-3.5" />
              Scouting Report · {season.label}
            </div>
            <h2 className="text-lg font-bold tracking-tight text-slate-900 dark:text-white leading-snug">
              Where to Fish Today
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] min-w-[44px] -mr-2 -mt-1 inline-flex items-center justify-center rounded-xl text-slate-500 hover:text-slate-900 hover:bg-slate-100 dark:text-slate-400 dark:hover:text-white dark:hover:bg-slate-800 transition-colors"
            aria-label="Close suggestions"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* 3-Tab Switcher */}
        <div
          className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800"
          role="tablist"
          aria-label="Scouting sections"
        >
          {(
            [
              { id: 'prime', label: 'Prime Today' },
              { id: 'tailwaters', label: 'Tailwaters' },
              { id: 'trips', label: 'Trip Zones' },
            ] as Array<{ id: SuggestionsTab; label: string }>
          ).map((t) => {
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setTab(t.id)}
                className={`min-h-[36px] px-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {t.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Scrollable Body */}
      <div className="px-5 py-4 pb-safe overflow-y-auto frflow-scroll flex-1 space-y-3">
        {tab === 'prime' && (
          <>
            <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 pb-1">
              <span>Auto-ranked by live CFS, wind &amp; air temp</span>
              {(weatherLoading || gaugesLoading) && (
                <span className="inline-flex items-center gap-1 text-teal-700 dark:text-teal-400">
                  <Loader2 className="w-3 h-3 animate-spin" />
                  Updating
                </span>
              )}
            </div>

            {rankedPrime.map(({ candidate, reading, weather, verdict, summary }, idx) => {
              const verdictColor =
                verdict === 'Prime'
                  ? 'text-emerald-700 dark:text-emerald-400'
                  : verdict === 'Good'
                  ? 'text-teal-700 dark:text-teal-400'
                  : verdict === 'Fair'
                  ? 'text-amber-700 dark:text-amber-400'
                  : 'text-slate-500 dark:text-slate-400';

              return (
                <button
                  key={candidate.id}
                  type="button"
                  onClick={() =>
                    onPickSpot({
                      riverName: candidate.riverName,
                      center: candidate.center,
                      zoom: candidate.zoom,
                      gaugeId: candidate.gaugeId,
                    })
                  }
                  className="w-full text-left p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 hover:border-teal-500 dark:hover:border-teal-500 bg-white dark:bg-slate-900/80 hover:bg-slate-50 dark:hover:bg-slate-800/60 transition-colors group"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 text-[11px] font-semibold">
                        <span className="font-mono text-slate-400">#{idx + 1}</span>
                        <span className={verdictColor}>{verdict}</span>
                        {candidate.isTailwater && (
                          <span className="text-slate-400 dark:text-slate-500 font-normal">
                            · Tailwater
                          </span>
                        )}
                      </div>
                      <div className="text-sm font-bold text-slate-900 dark:text-white truncate mt-0.5">
                        {candidate.label}
                      </div>
                      <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">{summary}</p>
                    </div>
                    <ArrowUpRight className="w-4 h-4 text-slate-400 group-hover:text-teal-600 dark:group-hover:text-teal-400 shrink-0 mt-1" />
                  </div>

                  <div className="mt-2.5 pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center gap-4 text-xs font-mono tabular-nums text-slate-700 dark:text-slate-200">
                    <span className="font-bold">
                      {reading?.cfs != null
                        ? `${formatCfs(reading.cfs)} CFS`
                        : gaugesLoading
                        ? '··· CFS'
                        : 'Ice / Seasonal'}
                    </span>
                    {weather && (
                      <>
                        <span className="inline-flex items-center gap-1 text-slate-600 dark:text-slate-300">
                          <Thermometer className="w-3 h-3 text-slate-400" />
                          {weather.tempF}°F
                        </span>
                        <span className="inline-flex items-center gap-1 text-slate-600 dark:text-slate-300">
                          <Wind className="w-3 h-3 text-slate-400" />
                          {weather.windSpeedMph} mph
                        </span>
                      </>
                    )}
                  </div>
                </button>
              );
            })}
          </>
        )}

        {tab === 'tailwaters' && (
          <>
            <p className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1.5 pb-1">
              <Snowflake className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400 shrink-0" />
              Bottom-release tailwaters that stay fishable through Colorado winter.
            </p>

            {WINTER_TAILWATERS.map((tw) => {
              const r = gauges[tw.gaugeId];
              return (
                <button
                  key={tw.id}
                  type="button"
                  onClick={() =>
                    onPickSpot({
                      riverName: tw.riverName,
                      center: tw.center,
                      zoom: tw.zoom,
                      gaugeId: tw.gaugeId,
                    })
                  }
                  className="w-full text-left p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 hover:border-teal-500 bg-white dark:bg-slate-900/80 hover:bg-slate-50 dark:hover:bg-slate-800/60 transition-colors group"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                        {tw.sourceNote} · {tw.elevationFt.toLocaleString()} ft
                      </div>
                      <div className="text-sm font-bold text-slate-900 dark:text-white mt-0.5">
                        {tw.title}
                      </div>
                    </div>
                    <ArrowUpRight className="w-4 h-4 text-slate-400 group-hover:text-teal-600 shrink-0 mt-1" />
                  </div>

                  <p className="text-xs text-slate-600 dark:text-slate-300 mt-1.5 leading-relaxed">
                    {tw.summary}
                  </p>

                  <div className="mt-2.5 pt-2 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs font-mono tabular-nums">
                    <span className="font-bold text-slate-900 dark:text-white">
                      {r?.cfs != null
                        ? `${formatCfs(r.cfs)} CFS`
                        : gaugesLoading
                        ? '··· CFS'
                        : 'Ice / Seasonal'}
                      {r?.waterTempF != null ? ` · ${r.waterTempF.toFixed(1)}°F H₂O` : ''}
                    </span>
                    <span className="text-[11px] text-slate-500 dark:text-slate-400">
                      Best: {tw.bestWindow}
                    </span>
                  </div>
                </button>
              );
            })}
          </>
        )}

        {tab === 'trips' && (
          <>
            <p className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1.5 pb-1">
              <Tent className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
              Multi-water weekend hubs with nearby public camping.
            </p>

            {TRIP_ZONES.map((zone) => (
              <div
                key={zone.id}
                className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/80 space-y-2.5"
              >
                <div>
                  <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                    {zone.region} · {zone.elevationRange}
                  </div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white mt-0.5">
                    {zone.name}
                  </h3>
                </div>

                <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                  {zone.summary}
                </p>

                <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                  <strong className="text-slate-700 dark:text-slate-200 font-semibold">
                    Camping:
                  </strong>{' '}
                  {zone.campNotes}
                </p>

                <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex flex-wrap gap-1.5">
                  {zone.stops.map((stop) => {
                    const r = stop.gaugeId ? gauges[stop.gaugeId] : undefined;
                    return (
                      <button
                        key={stop.label}
                        type="button"
                        onClick={() =>
                          onPickSpot({
                            riverName: stop.riverName,
                            center: stop.center,
                            zoom: stop.zoom,
                            gaugeId: stop.gaugeId,
                          })
                        }
                        className="min-h-[34px] px-2.5 py-1 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-800 dark:text-slate-100 hover:bg-teal-50 dark:hover:bg-teal-950/50 hover:border-teal-500 transition-colors inline-flex items-center gap-1.5"
                      >
                        <span>{stop.label}</span>
                        {r?.cfs != null && (
                          <span className="font-mono text-[11px] text-teal-700 dark:text-teal-400">
                            {formatCfs(r.cfs)}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </>
        )}
      </div>
    </aside>
  );
}
