import { useRef, useState } from 'react';
import { Download, FileJson, MapPin, RefreshCw, Route, Upload, X } from 'lucide-react';
import { CUSTOM_LINE_META, normalizeWaypointCategory } from '../data/coloradoRivers';
import type { CustomDrawnLine, CustomLineCategory, PrivateWaypoint } from '../types';
import { computePolylineMiles, formatCfs, formatTimestamp } from '../utils/geo';

interface BackupModalProps {
  waypoints: PrivateWaypoint[];
  customLines: CustomDrawnLine[];
  refreshingPinFlows: boolean;
  onRefreshPinFlows: () => void;
  onClose: () => void;
  onImport: (
    incoming: { waypoints: PrivateWaypoint[]; customLines: CustomDrawnLine[] },
    mode: 'merge' | 'replace'
  ) => void;
  onJumpToWaypoint: (wp: PrivateWaypoint) => void;
  onJumpToLine: (line: CustomDrawnLine) => void;
}

const VALID_LINE_CATEGORIES = new Set<CustomLineCategory>([
  'Favorite Beat',
  'Hike-In Trail',
  'Private / No-Trespass Boundary',
]);

function normalizeImportedPack(raw: unknown): {
  waypoints: PrivateWaypoint[];
  customLines: CustomDrawnLine[];
} {
  let rawWaypoints: unknown[] = [];
  let rawLines: unknown[] = [];

  if (Array.isArray(raw)) {
    rawWaypoints = raw;
  } else if (typeof raw === 'object' && raw !== null) {
    const obj = raw as { waypoints?: unknown; customLines?: unknown; lines?: unknown };
    if (Array.isArray(obj.waypoints)) rawWaypoints = obj.waypoints;
    if (Array.isArray(obj.customLines)) rawLines = obj.customLines;
    else if (Array.isArray(obj.lines)) rawLines = obj.lines;
  } else {
    throw new Error('File must contain a FrontRange Flow Trip Pack JSON object.');
  }

  const now = new Date().toISOString();
  const waypoints: PrivateWaypoint[] = [];
  for (const item of rawWaypoints) {
    if (typeof item !== 'object' || item === null) continue;
    const obj = item as Record<string, unknown>;
    const lat = Number(obj.lat);
    const lng = Number(obj.lng);
    const title = typeof obj.title === 'string' ? obj.title.trim() : '';
    if (!title || !Number.isFinite(lat) || !Number.isFinite(lng)) continue;
    if (lat < -90 || lat > 90 || lng < -180 || lng > 180) continue;

    waypoints.push({
      id:
        typeof obj.id === 'string' && obj.id.trim()
          ? obj.id.trim()
          : `wp_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
      title: title.slice(0, 80),
      category: normalizeWaypointCategory(obj.category),
      lat,
      lng,
      notes: typeof obj.notes === 'string' ? obj.notes : '',
      createdAt: typeof obj.createdAt === 'string' ? obj.createdAt : now,
      updatedAt: typeof obj.updatedAt === 'string' ? obj.updatedAt : now,
      snapshot:
        typeof obj.snapshot === 'object' && obj.snapshot !== null
          ? (obj.snapshot as PrivateWaypoint['snapshot'])
          : null,
      liveCfs: typeof obj.liveCfs === 'number' ? obj.liveCfs : null,
      liveCfsUpdatedAt:
        typeof obj.liveCfsUpdatedAt === 'string' ? obj.liveCfsUpdatedAt : null,
      liveGaugeId: typeof obj.liveGaugeId === 'string' ? obj.liveGaugeId : null,
      liveGaugeName: typeof obj.liveGaugeName === 'string' ? obj.liveGaugeName : null,
      liveGaugeSource:
        obj.liveGaugeSource === 'DWR' || obj.liveGaugeSource === 'USGS'
          ? obj.liveGaugeSource
          : null,
      liveDistanceMiles:
        typeof obj.liveDistanceMiles === 'number' ? obj.liveDistanceMiles : null,
      liveIceAffected: Boolean(obj.liveIceAffected),
    });
  }

  const customLines: CustomDrawnLine[] = [];
  for (const item of rawLines) {
    if (typeof item !== 'object' || item === null) continue;
    const obj = item as Record<string, unknown>;
    const name = typeof obj.name === 'string' ? obj.name.trim() : '';
    const coordsRaw = Array.isArray(obj.coordinates) ? obj.coordinates : [];
    const coordinates: [number, number][] = [];
    for (const pt of coordsRaw) {
      if (Array.isArray(pt) && pt.length >= 2) {
        const lat = Number(pt[0]);
        const lng = Number(pt[1]);
        if (Number.isFinite(lat) && Number.isFinite(lng)) {
          coordinates.push([lat, lng]);
        }
      }
    }
    if (!name || coordinates.length < 2) continue;

    const rawCat = obj.category as CustomLineCategory;
    const category: CustomLineCategory = VALID_LINE_CATEGORIES.has(rawCat)
      ? rawCat
      : 'Favorite Beat';

    customLines.push({
      id:
        typeof obj.id === 'string' && obj.id.trim()
          ? obj.id.trim()
          : `ln_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
      name: name.slice(0, 80),
      category,
      color:
        typeof obj.color === 'string' && obj.color.startsWith('#')
          ? obj.color
          : CUSTOM_LINE_META[category].color,
      notes: typeof obj.notes === 'string' ? obj.notes : '',
      coordinates,
      lengthMiles:
        typeof obj.lengthMiles === 'number' && Number.isFinite(obj.lengthMiles)
          ? obj.lengthMiles
          : computePolylineMiles(coordinates),
      createdAt: typeof obj.createdAt === 'string' ? obj.createdAt : now,
      updatedAt: typeof obj.updatedAt === 'string' ? obj.updatedAt : now,
    });
  }

  if (waypoints.length === 0 && customLines.length === 0) {
    throw new Error('No valid spot pins or drawn lines found in that JSON file.');
  }

  return { waypoints, customLines };
}

export function BackupModal({
  waypoints,
  customLines,
  refreshingPinFlows,
  onRefreshPinFlows,
  onClose,
  onImport,
  onJumpToWaypoint,
  onJumpToLine,
}: BackupModalProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [stagedImport, setStagedImport] = useState<{
    fileName: string;
    waypoints: PrivateWaypoint[];
    customLines: CustomDrawnLine[];
  } | null>(null);
  const [importError, setImportError] = useState<string | null>(null);

  const totalCount = waypoints.length + customLines.length;

  const handleExport = () => {
    const payload = {
      app: 'FrontRange Flow',
      type: 'trip_pack',
      version: 2,
      exportedAt: new Date().toISOString(),
      waypointCount: waypoints.length,
      customLineCount: customLines.length,
      waypoints,
      customLines,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const dateStamp = new Date().toISOString().slice(0, 10);
    const a = document.createElement('a');
    a.href = url;
    a.download = `frontrange-flow-trip-pack-${dateStamp}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    setImportError(null);
    setStagedImport(null);
    const file = e.target.files?.[0];
    if (!file) return;

    try {
      const text = await file.text();
      const json = JSON.parse(text) as unknown;
      const pack = normalizeImportedPack(json);
      setStagedImport({ fileName: file.name, ...pack });
    } catch (err) {
      setImportError(err instanceof Error ? err.message : 'Could not read that JSON file.');
    } finally {
      e.target.value = '';
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end md:items-center justify-center bg-slate-950/55 backdrop-blur-xs p-0 md:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="backup-modal-title"
    >
      <div className="w-full md:max-w-lg max-h-[88dvh] rounded-t-3xl md:rounded-2xl bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 shadow-2xl flex flex-col overflow-hidden">
        <div className="md:hidden pt-2.5 pb-1 flex justify-center shrink-0">
          <div className="w-10 h-1.5 rounded-full bg-slate-300 dark:bg-slate-700" />
        </div>

        <div className="px-5 pt-3 pb-4 md:pt-5 flex items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 shrink-0">
          <div>
            <h2
              id="backup-modal-title"
              className="text-lg font-bold text-slate-900 dark:text-white"
            >
              Trip Pack Backup &amp; My Data
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Stored privately on this device · {waypoints.length}{' '}
              {waypoints.length === 1 ? 'pin' : 'pins'} · {customLines.length}{' '}
              {customLines.length === 1 ? 'line' : 'lines'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] min-w-[44px] -mr-2 inline-flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
            aria-label="Close Trip Pack modal"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="px-5 py-5 space-y-6 overflow-y-auto frflow-scroll flex-1">
          {/* Export / Import actions */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <button
              type="button"
              onClick={handleExport}
              disabled={totalCount === 0}
              className="min-h-[48px] px-4 rounded-xl bg-slate-900 dark:bg-teal-600 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 hover:bg-slate-800 dark:hover:bg-teal-500 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <Download className="w-4 h-4" />
              Export Trip Pack
            </button>

            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="min-h-[48px] px-4 rounded-xl border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 text-sm font-semibold inline-flex items-center justify-center gap-2 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            >
              <Upload className="w-4 h-4" />
              Import Trip Pack
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept="application/json,.json"
              onChange={handleFileChange}
              className="hidden"
            />
          </div>

          <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed -mt-3">
            Exports all saved Spot Pins and Custom Drawn Lines into one portable{' '}
            <span className="font-mono">.json</span> file to back up or share with fishing buddies.
          </p>

          {importError && (
            <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs text-red-800 dark:text-red-200">
              {importError}
            </div>
          )}

          {stagedImport && (
            <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 space-y-3">
              <div className="flex items-start gap-2.5">
                <FileJson className="w-4 h-4 text-teal-700 dark:text-teal-400 mt-0.5 shrink-0" />
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                    {stagedImport.fileName}
                  </p>
                  <p className="text-xs text-slate-600 dark:text-slate-300">
                    Found {stagedImport.waypoints.length} spot{' '}
                    {stagedImport.waypoints.length === 1 ? 'pin' : 'pins'} and{' '}
                    {stagedImport.customLines.length} drawn{' '}
                    {stagedImport.customLines.length === 1 ? 'line' : 'lines'}.
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    onImport(
                      {
                        waypoints: stagedImport.waypoints,
                        customLines: stagedImport.customLines,
                      },
                      'merge'
                    );
                    setStagedImport(null);
                  }}
                  className="flex-1 min-h-[42px] px-3 rounded-lg bg-slate-900 dark:bg-teal-600 text-white text-xs font-semibold hover:bg-slate-800 dark:hover:bg-teal-500"
                >
                  Merge (Keep Mine)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onImport(
                      {
                        waypoints: stagedImport.waypoints,
                        customLines: stagedImport.customLines,
                      },
                      'replace'
                    );
                    setStagedImport(null);
                  }}
                  className="flex-1 min-h-[42px] px-3 rounded-lg border border-red-300 dark:border-red-800 text-red-700 dark:text-red-300 text-xs font-semibold hover:bg-red-50 dark:hover:bg-red-950/40"
                >
                  Replace All
                </button>
              </div>
            </div>
          )}

          {/* Saved Spot Pins */}
          <div className="pt-4 border-t border-slate-200 dark:border-slate-800">
            <div className="flex items-center justify-between gap-2 mb-2">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                My Spot Pins ({waypoints.length})
              </h3>
              {waypoints.length > 0 && (
                <button
                  type="button"
                  onClick={onRefreshPinFlows}
                  disabled={refreshingPinFlows}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-teal-700 dark:text-teal-400 hover:underline disabled:opacity-50"
                >
                  <RefreshCw
                    className={`w-3.5 h-3.5 ${refreshingPinFlows ? 'animate-spin' : ''}`}
                  />
                  Refresh Pin Flows
                </button>
              )}
            </div>
            {waypoints.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400 py-2">
                No spot pins saved yet. Tap <strong>Drop Pin</strong> on the map to log a pullout,
                honey hole, wade entry, camp spot, or hazard.
              </p>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {waypoints.map((wp) => {
                  const cfs = wp.liveCfs ?? wp.snapshot?.cfs ?? null;
                  return (
                    <button
                      key={wp.id}
                      type="button"
                      onClick={() => {
                        onJumpToWaypoint(wp);
                        onClose();
                      }}
                      className="w-full min-h-[54px] py-2.5 flex items-start justify-between gap-3 text-left hover:bg-slate-50 dark:hover:bg-slate-800/60 -mx-2 px-2 rounded-lg transition-colors"
                    >
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                          {wp.title}
                        </div>
                        <div className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                          {wp.category} · {formatTimestamp(wp.createdAt)}
                          {cfs != null ? ` · ~${formatCfs(cfs)} CFS` : ''}
                        </div>
                      </div>
                      <MapPin className="w-4 h-4 text-slate-400 mt-1 shrink-0" />
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Saved Custom Drawn Lines */}
          <div className="pt-4 border-t border-slate-200 dark:border-slate-800">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 mb-2">
              My Beats &amp; Access Lines ({customLines.length})
            </h3>
            {customLines.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400 py-2">
                No drawn lines yet. Tap <strong>Draw Line</strong> to trace a favorite beat, hike-in
                trail, or private boundary.
              </p>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {customLines.map((line) => (
                  <button
                    key={line.id}
                    type="button"
                    onClick={() => {
                      onJumpToLine(line);
                      onClose();
                    }}
                    className="w-full min-h-[54px] py-2.5 flex items-start justify-between gap-3 text-left hover:bg-slate-50 dark:hover:bg-slate-800/60 -mx-2 px-2 rounded-lg transition-colors"
                  >
                    <div className="min-w-0 flex items-start gap-2.5">
                      <span
                        className="w-3 h-3 rounded-full mt-1.5 shrink-0"
                        style={{ backgroundColor: line.color }}
                        aria-hidden="true"
                      />
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                          {line.name}
                        </div>
                        <div className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                          {line.category} · {line.lengthMiles.toFixed(2)} mi
                        </div>
                      </div>
                    </div>
                    <Route className="w-4 h-4 text-slate-400 mt-1 shrink-0" />
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
