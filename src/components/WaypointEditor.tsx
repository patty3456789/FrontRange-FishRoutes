import { useEffect, useState } from 'react';
import { Loader2, MapPin, X } from 'lucide-react';
import {
  WAYPOINT_CATEGORIES,
  WAYPOINT_CATEGORY_META,
  normalizeWaypointCategory,
} from '../data/coloradoRivers';
import { findNearestLiveGaugeStatewide } from '../services/usgsApi';
import { fetchLocalWeather } from '../services/weatherApi';
import type {
  NearbyGaugeResult,
  PrivateWaypoint,
  UsgsGaugeReading,
  WaypointCategory,
  WaypointSnapshot,
} from '../types';
import { findNearestGauge, formatCfs, formatCoords } from '../utils/geo';

interface WaypointEditorProps {
  coords: { lat: number; lng: number };
  existingWaypoint?: PrivateWaypoint | null;
  gauges: Record<string, UsgsGaugeReading>;
  onCancel: () => void;
  onSave: (data: {
    id?: string;
    title: string;
    category: WaypointCategory;
    notes: string;
    lat: number;
    lng: number;
    snapshot: WaypointSnapshot | null;
    liveMeta?: {
      liveCfs: number | null;
      liveCfsUpdatedAt: string;
      liveGaugeId: string;
      liveGaugeName: string;
      liveGaugeSource: 'DWR' | 'USGS';
      liveDistanceMiles: number;
      liveIceAffected: boolean;
    };
  }) => void;
}

export function WaypointEditor({
  coords,
  existingWaypoint,
  gauges,
  onCancel,
  onSave,
}: WaypointEditorProps) {
  const [title, setTitle] = useState(existingWaypoint?.title ?? '');
  const [category, setCategory] = useState<WaypointCategory>(
    normalizeWaypointCategory(existingWaypoint?.category ?? 'Honey Hole')
  );
  const [notes, setNotes] = useState(existingWaypoint?.notes ?? '');
  const [error, setError] = useState('');

  const [snapshot, setSnapshot] = useState<WaypointSnapshot | null>(
    existingWaypoint?.snapshot ?? null
  );
  const [nearbyGauge, setNearbyGauge] = useState<NearbyGaugeResult | null>(null);
  const [capturing, setCapturing] = useState(!existingWaypoint);

  useEffect(() => {
    if (existingWaypoint) return;

    let cancelled = false;
    const { station, distanceMiles } = findNearestGauge(coords.lat, coords.lng);
    const localReading = gauges[station.siteId];
    const nowIso = new Date().toISOString();

    const initialSnapshot: WaypointSnapshot = {
      nearestSiteId: station.siteId,
      nearestRiverName: station.shortName,
      nearestSource: localReading?.source ?? station.primarySource,
      distanceMiles,
      cfs: localReading?.cfs ?? null,
      gageHeightFt: localReading?.gageHeightFt ?? null,
      waterTempF: localReading?.waterTempF ?? null,
      airTempF: null,
      windSpeedMph: null,
      windCardinal: null,
      pressureInHg: null,
      conditionLabel: null,
      capturedAt: nowIso,
    };
    setSnapshot(initialSnapshot);
    setCapturing(true);

    // Query nearest active CO DWR / USGS gauge within 20 miles AND Open-Meteo weather in parallel
    Promise.allSettled([
      findNearestLiveGaugeStatewide(coords.lat, coords.lng, gauges),
      fetchLocalWeather(coords.lat, coords.lng),
    ])
      .then(([gaugeRes, weatherRes]) => {
        if (cancelled) return;
        const g = gaugeRes.status === 'fulfilled' ? gaugeRes.value : null;
        const w = weatherRes.status === 'fulfilled' ? weatherRes.value : null;
        if (g) setNearbyGauge(g);

        setSnapshot({
          nearestSiteId: g?.id ?? initialSnapshot.nearestSiteId,
          nearestRiverName: g?.name ?? initialSnapshot.nearestRiverName,
          nearestSource: g?.source ?? initialSnapshot.nearestSource,
          distanceMiles: g?.distanceMiles ?? initialSnapshot.distanceMiles,
          cfs: g ? g.cfs : initialSnapshot.cfs,
          gageHeightFt: g ? g.gageHeightFt : initialSnapshot.gageHeightFt,
          waterTempF: g ? g.waterTempF : initialSnapshot.waterTempF,
          airTempF: w ? w.tempF : null,
          windSpeedMph: w ? w.windSpeedMph : null,
          windCardinal: w ? w.windCardinal : null,
          pressureInHg: w ? w.pressureInHg : null,
          conditionLabel: w ? w.conditionLabel : null,
          capturedAt: new Date().toISOString(),
        });
      })
      .finally(() => {
        if (!cancelled) setCapturing(false);
      });

    return () => {
      cancelled = true;
    };
  }, [coords.lat, coords.lng, existingWaypoint, gauges]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = title.trim();
    if (!trimmed) {
      setError('Enter a short title for this spot pin.');
      return;
    }
    onSave({
      id: existingWaypoint?.id,
      title: trimmed,
      category,
      notes: notes.trim(),
      lat: coords.lat,
      lng: coords.lng,
      snapshot,
      liveMeta: nearbyGauge
        ? {
            liveCfs: nearbyGauge.cfs,
            liveCfsUpdatedAt: new Date().toISOString(),
            liveGaugeId: nearbyGauge.id,
            liveGaugeName: nearbyGauge.name,
            liveGaugeSource: nearbyGauge.source,
            liveDistanceMiles: nearbyGauge.distanceMiles,
            liveIceAffected: nearbyGauge.iceAffected,
          }
        : undefined,
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end md:items-center justify-center bg-slate-950/55 backdrop-blur-xs p-0 md:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="waypoint-editor-title"
    >
      <form
        onSubmit={handleSubmit}
        className="w-full md:max-w-md max-h-[90dvh] rounded-t-3xl md:rounded-2xl bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 shadow-2xl flex flex-col overflow-hidden"
      >
        <div className="md:hidden pt-2.5 pb-1 flex justify-center shrink-0">
          <div className="w-10 h-1.5 rounded-full bg-slate-300 dark:bg-slate-700" />
        </div>

        <div className="px-5 pt-3 pb-4 md:pt-5 flex items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 shrink-0">
          <div>
            <h2
              id="waypoint-editor-title"
              className="text-lg font-bold text-slate-900 dark:text-white"
            >
              {existingWaypoint ? 'Edit Spot Pin' : 'Save Smart Spot Pin'}
            </h2>
            <p className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400 flex items-center gap-1 mt-0.5">
              <MapPin className="w-3 h-3" aria-hidden="true" />
              {formatCoords(coords.lat, coords.lng)}
            </p>
          </div>
          <button
            type="button"
            onClick={onCancel}
            className="min-h-[44px] min-w-[44px] -mr-2 inline-flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
            aria-label="Cancel"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="px-5 py-4 space-y-4 overflow-y-auto frflow-scroll flex-1">
          {/* Title */}
          <div>
            <label
              htmlFor="wp-title"
              className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1.5"
            >
              Spot Title
            </label>
            <input
              id="wp-title"
              type="text"
              autoFocus
              value={title}
              onChange={(e) => {
                setTitle(e.target.value);
                if (error) setError('');
              }}
              placeholder="e.g., Deep seam below lone boulder"
              maxLength={80}
              className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-600"
            />
            {error && <p className="text-xs text-red-600 dark:text-red-400 mt-1">{error}</p>}
          </div>

          {/* Category segmented selector */}
          <div>
            <span className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1.5">
              Category
            </span>
            <div className="grid grid-cols-2 gap-2">
              {WAYPOINT_CATEGORIES.map((cat) => {
                const active = category === cat;
                const meta = WAYPOINT_CATEGORY_META[cat];
                return (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setCategory(cat)}
                    className={`min-h-[42px] px-3 rounded-xl text-xs font-semibold border transition-colors flex items-center gap-2 whitespace-nowrap ${
                      active
                        ? 'bg-slate-900 dark:bg-teal-600 text-white border-slate-900 dark:border-teal-600'
                        : 'bg-slate-50 dark:bg-slate-800/70 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    <span
                      className="w-5 h-5 rounded-full text-[10px] font-bold text-white inline-flex items-center justify-center shrink-0"
                      style={{ backgroundColor: meta.bg }}
                      aria-hidden="true"
                    >
                      {meta.glyph}
                    </span>
                    <span className="truncate">{cat}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Notes */}
          <div>
            <label
              htmlFor="wp-notes"
              className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1.5"
            >
              Fly / Rig Notes &amp; Conditions
            </label>
            <textarea
              id="wp-notes"
              rows={3}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="e.g., #20 Black Beauty under #16 dry dropper, 5X fluoro. Clean bank entry river right."
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-600 resize-none"
            />
          </div>

          {/* Auto-attached 20-mi gauge + weather snapshot preview */}
          {snapshot && (
            <div className="pt-3 border-t border-slate-200 dark:border-slate-800">
              <div className="flex items-center justify-between gap-2 mb-1">
                <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                  {existingWaypoint ? 'Original Logged Snapshot' : 'Auto-Attached Flow & Weather'}
                </span>
                {capturing && (
                  <span className="inline-flex items-center gap-1 text-[11px] text-teal-700 dark:text-teal-400">
                    <Loader2 className="w-3 h-3 animate-spin" />
                    Scanning 20 mi
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums leading-relaxed">
                {snapshot.nearestRiverName} ({snapshot.distanceMiles} mi) ·{' '}
                {snapshot.cfs != null ? `~${formatCfs(snapshot.cfs)} CFS` : 'Ice / Seasonal'}
                {snapshot.airTempF != null ? ` · ${snapshot.airTempF}°F` : ''}
                {snapshot.windSpeedMph != null
                  ? ` · Wind ${snapshot.windSpeedMph} mph ${snapshot.windCardinal ?? ''}`
                  : ''}
                {snapshot.pressureInHg != null ? ` · ${snapshot.pressureInHg.toFixed(2)} inHg` : ''}
              </p>
            </div>
          )}
        </div>

        <div className="px-5 py-4 pb-safe border-t border-slate-200 dark:border-slate-800 flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={onCancel}
            className="min-h-[46px] px-4 rounded-xl border border-slate-300 dark:border-slate-700 text-sm font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
          >
            Cancel
          </button>
          <button
            type="submit"
            className="flex-1 min-h-[46px] rounded-xl bg-slate-900 dark:bg-teal-600 text-white text-sm font-semibold hover:bg-slate-800 dark:hover:bg-teal-500 transition-colors"
          >
            {existingWaypoint ? 'Save Changes' : 'Save Spot Pin'}
          </button>
        </div>
      </form>
    </div>
  );
}
