import { useMemo, useState } from 'react';
import {
  CloudDownload,
  Eye,
  EyeOff,
  Loader2,
  MapPin,
  Pentagon,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import { estimatePolygonTiles } from '../services/offlineCache';
import type { BasemapType, OfflineAreaPack } from '../types';
import { formatTimestamp } from '../utils/geo';

interface OfflineAreasModalProps {
  open: boolean;
  isOnline: boolean;
  basemap: BasemapType;
  stagedPolygon: [number, number][] | null;
  savedPacks: OfflineAreaPack[];
  showOutlines: boolean;
  downloading: boolean;
  progress: { done: number; total: number } | null;
  onClose: () => void;
  onStartDrawPolygon: () => void;
  onUseCurrentScreenBox: () => void;
  onClearStaged: () => void;
  onToggleOutlines: () => void;
  onDownloadPack: (name: string, minZoom: number, maxZoom: number) => void;
  onJumpToPack: (pack: OfflineAreaPack) => void;
  onDeletePack: (id: string) => void;
}

const MIN_ZOOM = 11;

export function OfflineAreasModal({
  open,
  isOnline,
  basemap,
  stagedPolygon,
  savedPacks,
  showOutlines,
  downloading,
  progress,
  onClose,
  onStartDrawPolygon,
  onUseCurrentScreenBox,
  onClearStaged,
  onToggleOutlines,
  onDownloadPack,
  onJumpToPack,
  onDeletePack,
}: OfflineAreasModalProps) {
  const [packName, setPackName] = useState('');
  const [maxZoom, setMaxZoom] = useState<13 | 14 | 15>(14);

  const estimate = useMemo(() => {
    if (!stagedPolygon || stagedPolygon.length < 3) return null;
    return estimatePolygonTiles(stagedPolygon, MIN_ZOOM, maxZoom, basemap);
  }, [stagedPolygon, maxZoom, basemap]);

  if (!open) return null;

  const totalSavedMb = savedPacks.reduce((acc, p) => acc + p.estimatedMb, 0);
  const progressPct =
    progress && progress.total > 0 ? Math.min(100, Math.round((progress.done / progress.total) * 100)) : 0;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end md:items-center justify-center bg-slate-950/55 backdrop-blur-xs p-0 md:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="offline-areas-title"
    >
      <div className="w-full md:max-w-lg max-h-[88dvh] rounded-t-3xl md:rounded-2xl bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-5 pt-4 pb-3.5 border-b border-slate-200 dark:border-slate-800 flex items-start justify-between gap-3 shrink-0">
          <div>
            <div className="text-xs font-semibold text-teal-700 dark:text-teal-400">
              Offline Canyon Maps · {basemap === 'topo' ? 'OpenTopoMap' : 'OSM Street'}
            </div>
            <h2
              id="offline-areas-title"
              className="text-lg font-bold tracking-tight text-slate-900 dark:text-white"
            >
              Download Offline Area
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={downloading}
            className="min-h-[44px] min-w-[44px] -mr-2 -mt-1 inline-flex items-center justify-center rounded-xl text-slate-500 hover:text-slate-900 hover:bg-slate-100 dark:text-slate-400 dark:hover:text-white dark:hover:bg-slate-800 transition-colors disabled:opacity-40"
            aria-label="Close offline maps modal"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="px-5 py-4 pb-safe overflow-y-auto frflow-scroll space-y-5">
          {/* Step 1: Select Area */}
          <div className="space-y-2.5">
            <div className="text-xs font-semibold text-slate-600 dark:text-slate-300">
              1. Define Canyon or Trip Boundary
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <button
                type="button"
                onClick={onStartDrawPolygon}
                disabled={downloading}
                className="min-h-[44px] px-3.5 rounded-xl border border-teal-600 bg-teal-50 dark:bg-teal-950/40 text-teal-900 dark:text-teal-200 text-xs font-bold inline-flex items-center justify-center gap-2 hover:bg-teal-100 dark:hover:bg-teal-900/50 transition-colors disabled:opacity-40"
              >
                <Pentagon className="w-4 h-4" />
                Draw Custom Polygon
              </button>
              <button
                type="button"
                onClick={onUseCurrentScreenBox}
                disabled={downloading}
                className="min-h-[44px] px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 text-xs font-semibold inline-flex items-center justify-center gap-2 hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors disabled:opacity-40"
              >
                <Square className="w-4 h-4" />
                Use Current Screen Box
              </button>
            </div>
          </div>

          {/* Step 2: Configure & Download Staged Polygon */}
          {stagedPolygon && stagedPolygon.length >= 3 && estimate && (
            <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-teal-300 dark:border-teal-700 space-y-3.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-teal-800 dark:text-teal-300">
                  Selected Polygon ({stagedPolygon.length} vertices)
                </span>
                <button
                  type="button"
                  onClick={onClearStaged}
                  disabled={downloading}
                  className="text-[11px] font-semibold text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-white"
                >
                  Clear
                </button>
              </div>

              <div>
                <label
                  htmlFor="offline-pack-name"
                  className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1"
                >
                  Area Name
                </label>
                <input
                  id="offline-pack-name"
                  type="text"
                  value={packName}
                  onChange={(e) => setPackName(e.target.value)}
                  placeholder="e.g., Crested Butte Trip, Cheesman Canyon"
                  disabled={downloading}
                  className="w-full min-h-[42px] px-3 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-500"
                />
              </div>

              <div>
                <div className="text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1.5">
                  Detail Level (Zoom Range)
                </div>
                <div className="grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-slate-200/70 dark:bg-slate-900">
                  {([13, 14, 15] as const).map((z) => {
                    const active = maxZoom === z;
                    return (
                      <button
                        key={z}
                        type="button"
                        disabled={downloading}
                        onClick={() => setMaxZoom(z)}
                        className={`min-h-[36px] rounded-lg text-xs font-semibold transition-colors ${
                          active
                            ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                            : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                        }`}
                      >
                        z{MIN_ZOOM}–{z}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Live Tile & Size Preview */}
              <div className="grid grid-cols-2 gap-3 pt-1">
                <div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    Estimated Tiles
                  </div>
                  <div className="text-lg font-bold font-mono tabular-nums text-slate-900 dark:text-white">
                    {estimate.cappedCount.toLocaleString()}
                    {estimate.isCapped ? ' (max)' : ''}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    Estimated Size
                  </div>
                  <div className="text-lg font-bold font-mono tabular-nums text-slate-900 dark:text-white">
                    ~{estimate.estimatedMb.toFixed(1)} MB
                  </div>
                </div>
              </div>

              {estimate.isCapped && (
                <p className="text-[11px] text-amber-700 dark:text-amber-400 leading-snug">
                  Full polygon covers {estimate.totalCount.toLocaleString()} tiles. Capped at 450
                  tiles for fast mobile caching — draw a tighter canyon polygon or lower max zoom
                  for complete coverage.
                </p>
              )}

              {downloading && progress && (
                <div className="space-y-1">
                  <div className="h-2 w-full rounded-full bg-slate-200 dark:bg-slate-700 overflow-hidden">
                    <div
                      className="h-full bg-teal-600 transition-all duration-150"
                      style={{ width: `${progressPct}%` }}
                    />
                  </div>
                  <div className="flex justify-between text-[11px] font-mono tabular-nums text-slate-600 dark:text-slate-300">
                    <span>
                      Caching {progress.done} / {progress.total} tiles
                    </span>
                    <span>{progressPct}%</span>
                  </div>
                </div>
              )}

              <button
                type="button"
                disabled={downloading || !isOnline || estimate.cappedCount === 0}
                onClick={() => {
                  onDownloadPack(
                    packName.trim() || `Offline Area (${new Date().toLocaleDateString()})`,
                    MIN_ZOOM,
                    maxZoom
                  );
                  setPackName('');
                }}
                className="w-full min-h-[44px] px-4 rounded-xl bg-slate-900 dark:bg-teal-600 text-white text-sm font-bold inline-flex items-center justify-center gap-2 hover:bg-slate-800 dark:hover:bg-teal-500 transition-colors disabled:opacity-50"
              >
                {downloading ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Downloading Pack…
                  </>
                ) : (
                  <>
                    <CloudDownload className="w-4 h-4" />
                    Download Tiles, GIS &amp; Flows
                  </>
                )}
              </button>
              {!isOnline && (
                <p className="text-[11px] text-amber-700 dark:text-amber-400">
                  Reconnect to cell/Wi-Fi to download new map tiles.
                </p>
              )}
            </div>
          )}

          {/* Saved Offline Areas Manager */}
          <div className="pt-2 border-t border-slate-200 dark:border-slate-800 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                Saved Offline Areas ({savedPacks.length})
                {savedPacks.length > 0 && (
                  <span className="ml-1.5 font-mono font-normal text-slate-500 dark:text-slate-400">
                    · ~{totalSavedMb.toFixed(1)} MB
                  </span>
                )}
              </div>
              {savedPacks.length > 0 && (
                <button
                  type="button"
                  onClick={onToggleOutlines}
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-teal-700 dark:text-teal-400 hover:underline"
                >
                  {showOutlines ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                  {showOutlines ? 'Hide outlines' : 'Show outlines'}
                </button>
              )}
            </div>

            {savedPacks.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                No offline areas saved yet. Draw a polygon around a canyon before losing cell
                service to save topo tiles, statewide GeoJSON layers, and live flows.
              </p>
            ) : (
              <div className="space-y-2">
                {savedPacks.map((pack) => (
                  <div
                    key={pack.id}
                    className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="text-sm font-bold text-slate-900 dark:text-white truncate">
                        {pack.name}
                      </div>
                      <div className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                        {pack.tileCount} tiles · ~{pack.estimatedMb.toFixed(1)} MB · z{pack.minZoom}
                        –{pack.maxZoom} · {pack.basemap === 'topo' ? 'Topo' : 'Street'}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        Saved {formatTimestamp(pack.savedAt)} · {pack.gaugeCount} gauges
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => onJumpToPack(pack)}
                        className="min-h-[38px] min-w-[38px] inline-flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                        title="Jump to saved area"
                        aria-label={`Jump to ${pack.name}`}
                      >
                        <MapPin className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeletePack(pack.id)}
                        disabled={downloading}
                        className="min-h-[38px] min-w-[38px] inline-flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 disabled:opacity-40"
                        title="Delete offline pack"
                        aria-label={`Delete ${pack.name}`}
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
