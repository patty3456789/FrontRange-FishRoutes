import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Feature, FeatureCollection, Geometry } from 'geojson';
import {
  Check,
  ChevronDown,
  CloudDownload,
  Compass,
  FolderDown,
  Layers,
  LocateFixed,
  Maximize2,
  Moon,
  Plus,
  RefreshCw,
  Route,
  Sun,
  Undo2,
  WifiOff,
  X,
} from 'lucide-react';
import { BackupModal } from './components/BackupModal';
import { DetailDrawer } from './components/DetailDrawer';
import { LineEditorModal } from './components/LineEditorModal';
import { OfflineAreasModal } from './components/OfflineAreasModal';
import { PWAInstallButton } from './components/PWAInstallButton';
import {
  FALLBACK_GOLD_MEDAL_FC,
  FALLBACK_RIVERS_FC,
  type FlyToRequest,
  RiverMap,
} from './components/RiverMap';
import { SearchBar } from './components/SearchBar';
import { SuggestionsDrawer, type SuggestedSpotPick } from './components/SuggestionsDrawer';
import { WaypointEditor } from './components/WaypointEditor';
import {
  ALL_WATERSHEDS_BOUNDS,
  GAUGE_STATIONS,
  LAYER_STYLE_META,
  WATERSHED_OPTIONS,
  normalizeWaypointCategory,
} from './data/coloradoRivers';
import { useOnlineStatus } from './hooks/usePWAInstall';
import {
  deleteOfflineAreaPack,
  downloadOfflineAreaPack,
  loadGaugeSnapshotFromIdb,
  loadOfflineAreaPacks,
  saveGaugeSnapshotToIdb,
  viewportToPolygon,
} from './services/offlineCache';
import {
  fetchUsgsFlows,
  findNearestLiveGaugeStatewide,
  loadCachedUsgsFlows,
} from './services/usgsApi';
import {
  fetchElevationFt,
  fetchLocalWeather,
  getCachedElevationFt,
  getCachedWeather,
} from './services/weatherApi';
import type {
  BasemapType,
  CustomDrawnLine,
  CustomLineCategory,
  LayerVisibility,
  MapViewportInfo,
  NearbyGaugeResult,
  OfflineAreaPack,
  PrivateWaypoint,
  SearchIndexItem,
  SelectedFeature,
  ToastMessage,
  UsgsGaugeReading,
  WaypointCategory,
  WaypointSnapshot,
  WeatherReading,
} from './types';
import { bboxCenter, computeGeometryBBox, computePolylineMiles } from './utils/geo';

const WAYPOINTS_STORAGE_KEY = 'frflow_waypoints_v1';
const CUSTOM_LINES_STORAGE_KEY = 'frflow_custom_lines_v1';
const THEME_STORAGE_KEY = 'frflow_theme';

function loadSavedWaypoints(): PrivateWaypoint[] {
  try {
    const raw = localStorage.getItem(WAYPOINTS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return (parsed as PrivateWaypoint[]).map((wp) => ({
      ...wp,
      category: normalizeWaypointCategory(wp.category),
    }));
  } catch {
    return [];
  }
}

function loadSavedCustomLines(): CustomDrawnLine[] {
  try {
    const raw = localStorage.getItem(CUSTOM_LINES_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as CustomDrawnLine[]) : [];
  } catch {
    return [];
  }
}

function filterValidFeatures(fc: FeatureCollection): FeatureCollection {
  const valid = fc.features.filter((f): f is Feature<Geometry> => {
    const geom = f.geometry;
    if (!geom) return false;
    if (geom.type === 'GeometryCollection') {
      return Array.isArray(geom.geometries) && geom.geometries.length > 0;
    }
    return Array.isArray(geom.coordinates) && geom.coordinates.length > 0;
  });
  return { type: 'FeatureCollection', features: valid };
}

export default function App() {
  const isOnline = useOnlineStatus();

  const [darkMode, setDarkMode] = useState<boolean>(() =>
    document.documentElement.classList.contains('dark')
  );
  const [basemap, setBasemap] = useState<BasemapType>('topo');
  const [layers, setLayers] = useState<LayerVisibility>({
    publicLands: true,
    targetRivers: true,
    lakes: true,
    goldMedal: true,
    gauges: true,
    customLines: true,
    privatePins: true,
  });
  const [layersOpen, setLayersOpen] = useState(false);
  const [activeWatershed, setActiveWatershed] = useState<string>('all');
  const [flyToRequest, setFlyToRequest] = useState<FlyToRequest | null>(null);
  const [currentViewport, setCurrentViewport] = useState<MapViewportInfo>({
    south: ALL_WATERSHEDS_BOUNDS[0][0],
    west: ALL_WATERSHEDS_BOUNDS[0][1],
    north: ALL_WATERSHEDS_BOUNDS[1][0],
    east: ALL_WATERSHEDS_BOUNDS[1][1],
    zoom: 9,
  });

  // Async Statewide GeoJSON layers from /data/ (with graceful starter fallbacks)
  const [publicLandsData, setPublicLandsData] = useState<FeatureCollection | null>(null);
  const [publicLandsLoading, setPublicLandsLoading] = useState<boolean>(true);
  const [lakesData, setLakesData] = useState<FeatureCollection | null>(null);
  const [lakesLoading, setLakesLoading] = useState<boolean>(true);
  const [riversData, setRiversData] = useState<FeatureCollection | null>(null);
  const [riversLoading, setRiversLoading] = useState<boolean>(true);
  const [goldMedalData, setGoldMedalData] = useState<FeatureCollection | null>(null);

  // Dual-agency live telemetry (Colorado DWR + USGS)
  const [gauges, setGauges] = useState<Record<string, UsgsGaugeReading>>(
    () => loadCachedUsgsFlows() ?? {}
  );
  const [gaugesLoading, setGaugesLoading] = useState<boolean>(true);
  const [gaugesError, setGaugesError] = useState<string | null>(null);

  // Selection, hyper-local weather, elevation & statewide 20-mi auto-gauge lookup
  const [selectedFeature, setSelectedFeature] = useState<SelectedFeature | null>(null);
  const [weather, setWeather] = useState<WeatherReading | null>(null);
  const [weatherLoading, setWeatherLoading] = useState<boolean>(false);
  const [weatherError, setWeatherError] = useState<string | null>(null);
  const [weatherNonce, setWeatherNonce] = useState<number>(0);
  const [elevationFt, setElevationFt] = useState<number | null>(null);
  const [nearbyGauge, setNearbyGauge] = useState<NearbyGaugeResult | null>(null);
  const [nearbyGaugeLoading, setNearbyGaugeLoading] = useState<boolean>(false);

  // Smart Spot Pins & Drop Pin mode
  const [waypoints, setWaypoints] = useState<PrivateWaypoint[]>(loadSavedWaypoints);
  const [dropPinMode, setDropPinMode] = useState<boolean>(false);
  const [pendingPinCoords, setPendingPinCoords] = useState<{ lat: number; lng: number } | null>(
    null
  );
  const [editingWaypoint, setEditingWaypoint] = useState<PrivateWaypoint | null>(null);
  const [refreshingPinFlows, setRefreshingPinFlows] = useState<boolean>(false);

  // Custom Drawn Lines ("My Beats & Access Lines")
  const [customLines, setCustomLines] = useState<CustomDrawnLine[]>(loadSavedCustomLines);
  const [drawLineMode, setDrawLineMode] = useState<boolean>(false);
  const [draftLinePoints, setDraftLinePoints] = useState<[number, number][]>([]);
  const [pendingLineCoords, setPendingLineCoords] = useState<[number, number][] | null>(null);
  const [editingLine, setEditingLine] = useState<CustomDrawnLine | null>(null);

  // Trip Pack Backup Modal
  const [backupOpen, setBackupOpen] = useState<boolean>(false);

  // Scouting Suggestions Drawer ("Where to Fish Today")
  const [suggestionsOpen, setSuggestionsOpen] = useState<boolean>(false);

  // Gaia-Style Polygon Offline Map Downloader
  const [offlineModalOpen, setOfflineModalOpen] = useState<boolean>(false);
  const [savedOfflinePacks, setSavedOfflinePacks] = useState<OfflineAreaPack[]>(
    loadOfflineAreaPacks
  );
  const [showOfflineOutlines, setShowOfflineOutlines] = useState<boolean>(true);
  const [drawOfflinePolyMode, setDrawOfflinePolyMode] = useState<boolean>(false);
  const [draftOfflinePolygon, setDraftOfflinePolygon] = useState<[number, number][]>([]);
  const [stagedOfflinePolygon, setStagedOfflinePolygon] = useState<[number, number][] | null>(null);
  const [cachingOffline, setCachingOffline] = useState<boolean>(false);
  const [cacheProgress, setCacheProgress] = useState<{ done: number; total: number } | null>(null);

  // GPS Locate Me
  const [userLocation, setUserLocation] = useState<{
    lat: number;
    lng: number;
    accuracy: number;
  } | null>(null);
  const [locating, setLocating] = useState<boolean>(false);

  // Toasts
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const layersMenuRef = useRef<HTMLDivElement | null>(null);

  const showToast = useCallback((text: string, tone: ToastMessage['tone'] = 'neutral') => {
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    setToast({ id: String(Date.now()), text, tone });
    toastTimerRef.current = window.setTimeout(() => setToast(null), 3500);
  }, []);

  // Hydrate gauges from IndexedDB snapshot if localStorage was empty
  useEffect(() => {
    if (Object.keys(gauges).length > 0) return;
    loadGaugeSnapshotFromIdb().then((snap) => {
      if (snap && Object.keys(snap).length > 0) {
        setGauges((prev) => (Object.keys(prev).length > 0 ? prev : snap));
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Async load all statewide GeoJSON layers from /data/ (non-blocking, with fallback)
  useEffect(() => {
    let cancelled = false;

    const loadJson = async (url: string): Promise<FeatureCollection | null> => {
      try {
        const res = await fetch(url);
        if (!res.ok) return null;
        const fc = (await res.json()) as FeatureCollection;
        return fc && Array.isArray(fc.features) ? filterValidFeatures(fc) : null;
      } catch {
        return null;
      }
    };

    setPublicLandsLoading(true);
    setLakesLoading(true);
    setRiversLoading(true);

    loadJson('/data/public_lands.json').then((fc) => {
      if (!cancelled) {
        setPublicLandsData(fc);
        setPublicLandsLoading(false);
      }
    });

    loadJson('/data/gold_medal_streams.json').then((fc) => {
      if (!cancelled) {
        setGoldMedalData(fc ?? FALLBACK_GOLD_MEDAL_FC);
      }
    });

    loadJson('/data/colorado_lakes.json').then((fc) => {
      if (!cancelled) {
        setLakesData(fc);
        setLakesLoading(false);
      }
    });

    loadJson('/data/colorado_rivers.json').then((fc) => {
      if (!cancelled) {
        setRiversData(fc ?? FALLBACK_RIVERS_FC);
        setRiversLoading(false);
      }
    });

    return () => {
      cancelled = true;
    };
  }, []);

  // Build fast deduplicated statewide search index (rivers, lakes, gold medal reaches, flowmeters)
  const searchIndex = useMemo<SearchIndexItem[]>(() => {
    const items: SearchIndexItem[] = [];
    const seenRiver = new Set<string>();
    const seenLake = new Set<string>();

    for (const st of GAUGE_STATIONS) {
      items.push({
        id: `gauge:${st.siteId}`,
        name: st.shortName,
        kind: 'gauge',
        center: [st.lat, st.lng],
        zoom: 13,
        subtitle: `${st.primarySource === 'DWR' ? 'CO DWR' : 'USGS'} ${st.siteId}`,
      });
    }

    const gmSource = goldMedalData ?? FALLBACK_GOLD_MEDAL_FC;
    for (let i = 0; i < gmSource.features.length; i++) {
      const f = gmSource.features[i];
      const name = String(f.properties?.WATERNAME ?? '').trim();
      if (!name) continue;
      const bbox = computeGeometryBBox(f.geometry);
      if (!bbox) continue;
      items.push({
        id: `gm:${i}:${name}`,
        name,
        kind: 'gold_medal',
        center: bboxCenter(bbox),
        zoom: 12,
        subtitle: String(f.properties?.Gold_Medal ?? 'Gold Medal Water').slice(0, 60),
      });
    }

    const rSource = riversData ?? FALLBACK_RIVERS_FC;
    for (let i = 0; i < rSource.features.length; i++) {
      const f = rSource.features[i];
      const name = String(f.properties?.river_name ?? '').trim();
      if (!name) continue;
      const key = name.toLowerCase();
      if (seenRiver.has(key)) continue;
      seenRiver.add(key);
      const bbox = computeGeometryBBox(f.geometry);
      if (!bbox) continue;
      items.push({
        id: `rv:${i}:${key}`,
        name,
        kind: 'river',
        center: bboxCenter(bbox),
        zoom: /\briver\b/i.test(name) ? 11 : 13,
      });
    }

    if (lakesData) {
      for (let i = 0; i < lakesData.features.length; i++) {
        const f = lakesData.features[i];
        const name = String(f.properties?.lake_name ?? '').trim();
        if (!name || name === 'Alpine Lake / Pond') continue;
        const key = name.toLowerCase();
        if (seenLake.has(key)) continue;
        seenLake.add(key);
        const bbox = computeGeometryBBox(f.geometry);
        if (!bbox) continue;
        const area = typeof f.properties?.areasqkm === 'number' ? f.properties.areasqkm : null;
        items.push({
          id: `lk:${i}:${key}`,
          name,
          kind: 'lake',
          center: bboxCenter(bbox),
          zoom: area && area >= 2 ? 12 : 14,
          subtitle: area ? `${Math.round(area * 247.105).toLocaleString()} acres` : undefined,
        });
      }
    }

    return items;
  }, [riversData, lakesData, goldMedalData]);

  // Close layers popover on outside click
  useEffect(() => {
    if (!layersOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (layersMenuRef.current && !layersMenuRef.current.contains(e.target as Node)) {
        setLayersOpen(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    return () => document.removeEventListener('mousedown', onPointerDown);
  }, [layersOpen]);

  // Persist waypoints & custom drawn lines to localStorage
  useEffect(() => {
    try {
      localStorage.setItem(WAYPOINTS_STORAGE_KEY, JSON.stringify(waypoints));
    } catch {
      // Ignore storage errors
    }
  }, [waypoints]);

  useEffect(() => {
    try {
      localStorage.setItem(CUSTOM_LINES_STORAGE_KEY, JSON.stringify(customLines));
    } catch {
      // Ignore storage errors
    }
  }, [customLines]);

  const toggleTheme = () => {
    setDarkMode((prev) => {
      const next = !prev;
      document.documentElement.classList.toggle('dark', next);
      try {
        localStorage.setItem(THEME_STORAGE_KEY, next ? 'dark' : 'light');
      } catch {
        // Ignore
      }
      return next;
    });
  };

  // Load live Colorado DWR + USGS flows (11 primary physical flowmeter pins)
  const refreshFlows = useCallback(
    async (notify = false) => {
      setGaugesLoading(true);
      setGaugesError(null);
      try {
        const fresh = await fetchUsgsFlows();
        setGauges(fresh);
        void saveGaugeSnapshotToIdb(fresh);
        if (notify) showToast('Live CO DWR & USGS flows updated.', 'success');
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unable to fetch river flows.';
        setGaugesError(msg);
        const cached = loadCachedUsgsFlows() ?? (await loadGaugeSnapshotFromIdb());
        if (cached && Object.keys(cached).length > 0) {
          setGauges(cached);
          if (notify) showToast('Offline — showing last cached river flows.', 'warning');
        } else if (notify) {
          showToast('Could not refresh river flows. Check connection.', 'error');
        }
      } finally {
        setGaugesLoading(false);
      }
    },
    [showToast]
  );

  useEffect(() => {
    void refreshFlows(false);
  }, [refreshFlows]);

  // Refresh live estimated CFS pill badges on ALL saved Spot Pins
  const handleRefreshPinFlows = useCallback(async () => {
    if (waypoints.length === 0) {
      showToast('No saved spot pins to refresh.', 'neutral');
      return;
    }
    setRefreshingPinFlows(true);
    try {
      const updated = await Promise.all(
        waypoints.map(async (wp) => {
          const hit = await findNearestLiveGaugeStatewide(wp.lat, wp.lng, gauges, true);
          if (!hit) return wp;
          return {
            ...wp,
            liveCfs: hit.cfs,
            liveCfsUpdatedAt: new Date().toISOString(),
            liveGaugeId: hit.id,
            liveGaugeName: hit.name,
            liveGaugeSource: hit.source,
            liveDistanceMiles: hit.distanceMiles,
            liveIceAffected: hit.iceAffected,
          };
        })
      );
      setWaypoints(updated);
      showToast(`Updated live flows for ${updated.length} spot ${updated.length === 1 ? 'pin' : 'pins'}.`, 'success');
    } catch {
      showToast('Could not update pin flows. Check signal.', 'warning');
    } finally {
      setRefreshingPinFlows(false);
    }
  }, [waypoints, gauges, showToast]);

  // Resolve target coordinate for currently selected feature
  const getSelectedCoords = useCallback(
    (feature: SelectedFeature | null): [number, number] | null => {
      if (!feature) return null;
      if (
        feature.type === 'river' ||
        feature.type === 'lake' ||
        feature.type === 'gold_medal' ||
        feature.type === 'public_land'
      ) {
        return feature.clickLatLng;
      }
      if (feature.type === 'gauge') {
        const reading = gauges[feature.id];
        if (reading) return [reading.lat, reading.lng];
        const meta = GAUGE_STATIONS.find((g) => g.siteId === feature.id);
        return meta ? [meta.lat, meta.lng] : null;
      }
      if (feature.type === 'waypoint') {
        const wp = waypoints.find((w) => w.id === feature.id);
        return wp ? [wp.lat, wp.lng] : null;
      }
      if (feature.type === 'custom_line') {
        const ln = customLines.find((l) => l.id === feature.id);
        return ln && ln.coordinates.length > 0 ? ln.coordinates[0] : null;
      }
      return null;
    },
    [gauges, waypoints, customLines]
  );

  // Fetch hyper-local Open-Meteo weather, elevation, and 20-mi statewide auto-gauge on selection
  useEffect(() => {
    const coords = getSelectedCoords(selectedFeature);
    if (!coords || !selectedFeature) {
      setWeather(null);
      setWeatherError(null);
      setWeatherLoading(false);
      setElevationFt(null);
      setNearbyGauge(null);
      setNearbyGaugeLoading(false);
      return;
    }

    const [lat, lng] = coords;
    let cancelled = false;

    const cachedW = getCachedWeather(lat, lng);
    setWeather(cachedW);
    setWeatherError(null);
    setWeatherLoading(true);

    fetchLocalWeather(lat, lng, weatherNonce > 0)
      .then((reading) => {
        if (!cancelled) setWeather(reading);
      })
      .catch((err) => {
        if (!cancelled) {
          setWeatherError(err instanceof Error ? err.message : 'Weather unavailable');
        }
      })
      .finally(() => {
        if (!cancelled) setWeatherLoading(false);
      });

    // Elevation lookup
    setElevationFt(getCachedElevationFt(lat, lng));
    fetchElevationFt(lat, lng).then((ft) => {
      if (!cancelled && ft !== null) setElevationFt(ft);
    });

    // Statewide 20-mile DWR + 0.25-deg USGS auto-gauge lookup
    const needsAutoGauge =
      selectedFeature.type === 'river' ||
      selectedFeature.type === 'lake' ||
      selectedFeature.type === 'gold_medal' ||
      selectedFeature.type === 'waypoint' ||
      selectedFeature.type === 'custom_line';

    if (needsAutoGauge) {
      setNearbyGauge(null);
      setNearbyGaugeLoading(true);
      findNearestLiveGaugeStatewide(lat, lng, gauges)
        .then((hit) => {
          if (!cancelled) setNearbyGauge(hit);
        })
        .finally(() => {
          if (!cancelled) setNearbyGaugeLoading(false);
        });
    } else {
      setNearbyGauge(null);
      setNearbyGaugeLoading(false);
    }

    return () => {
      cancelled = true;
    };
  }, [selectedFeature, weatherNonce, getSelectedCoords, gauges]);

  const handleWatershedChange = (watershedId: string) => {
    setActiveWatershed(watershedId);
    const opt = WATERSHED_OPTIONS.find((w) => w.id === watershedId);
    if (!opt) return;
    if (opt.center) {
      setFlyToRequest({ center: opt.center, zoom: opt.zoom ?? 13, nonce: Date.now() });
    } else if (opt.bounds) {
      setFlyToRequest({ bounds: opt.bounds, nonce: Date.now() });
    }
  };

  const handleSearchSelect = (item: SearchIndexItem) => {
    setFlyToRequest({ center: item.center, zoom: item.zoom, nonce: Date.now() });
    if (item.kind === 'gauge') {
      const id = item.id.replace('gauge:', '');
      setSelectedFeature({ type: 'gauge', id });
    } else if (item.kind === 'river') {
      setLayers((prev) => (prev.targetRivers ? prev : { ...prev, targetRivers: true }));
      setSelectedFeature({ type: 'river', riverName: item.name, clickLatLng: item.center });
    } else if (item.kind === 'lake') {
      setLayers((prev) => (prev.lakes ? prev : { ...prev, lakes: true }));
      setSelectedFeature({
        type: 'lake',
        properties: { lake_name: item.name },
        clickLatLng: item.center,
      });
    } else if (item.kind === 'gold_medal') {
      setLayers((prev) => (prev.goldMedal ? prev : { ...prev, goldMedal: true }));
      setSelectedFeature({
        type: 'gold_medal',
        id: item.id,
        properties: { WATERNAME: item.name, Gold_Medal: item.subtitle },
        clickLatLng: item.center,
      });
    }
  };

  const handleResetView = () => {
    setActiveWatershed('all');
    setFlyToRequest({ bounds: ALL_WATERSHEDS_BOUNDS, nonce: Date.now() });
  };

  const handleLocateMe = () => {
    if (!('geolocation' in navigator)) {
      showToast('Geolocation is not supported by this browser.', 'error');
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocating(false);
        const { latitude, longitude, accuracy } = pos.coords;
        setUserLocation({ lat: latitude, lng: longitude, accuracy });
        setFlyToRequest({ center: [latitude, longitude], zoom: 13, nonce: Date.now() });
        showToast('Centered on your current GPS location.', 'success');
      },
      (err) => {
        setLocating(false);
        if (err.code === err.PERMISSION_DENIED) {
          showToast('Location permission denied. Enable GPS in browser settings.', 'warning');
        } else {
          showToast('Could not determine GPS location right now.', 'warning');
        }
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 30000 }
    );
  };

  // Gaia-Style Polygon Offline Map Handlers
  const handleStartDrawOfflinePolygon = () => {
    setOfflineModalOpen(false);
    setLayersOpen(false);
    setSuggestionsOpen(false);
    setSelectedFeature(null);
    setDropPinMode(false);
    setDrawLineMode(false);
    setDraftLinePoints([]);
    setDraftOfflinePolygon([]);
    setStagedOfflinePolygon(null);
    setDrawOfflinePolyMode(true);
  };

  const handleAddOfflinePolyPoint = useCallback((pt: [number, number]) => {
    setDraftOfflinePolygon((prev) => [...prev, pt]);
  }, []);

  const handleFinishOfflinePolygon = () => {
    if (draftOfflinePolygon.length < 3) {
      showToast('Tap at least 3 corners on the map to enclose an area.', 'warning');
      return;
    }
    setDrawOfflinePolyMode(false);
    setStagedOfflinePolygon(draftOfflinePolygon);
    setOfflineModalOpen(true);
  };

  const handleUseCurrentScreenBox = () => {
    const box = viewportToPolygon(currentViewport);
    setDraftOfflinePolygon(box);
    setStagedOfflinePolygon(box);
  };

  const handleDownloadOfflinePack = async (name: string, minZoom: number, maxZoom: number) => {
    if (cachingOffline || !stagedOfflinePolygon || stagedOfflinePolygon.length < 3) return;
    setCachingOffline(true);
    setCacheProgress({ done: 0, total: 1 });
    try {
      const pack = await downloadOfflineAreaPack({
        name,
        polygon: stagedOfflinePolygon,
        basemap,
        minZoom,
        maxZoom,
        gauges,
        onProgress: (done, total) => setCacheProgress({ done, total }),
      });
      setSavedOfflinePacks((prev) => [pack, ...prev]);
      setStagedOfflinePolygon(null);
      setDraftOfflinePolygon([]);
      setShowOfflineOutlines(true);
      showToast(
        `Saved "${pack.name}" (${pack.tileCount} tiles, ~${pack.estimatedMb.toFixed(1)} MB) for offline use.`,
        'success'
      );
    } catch {
      showToast('Offline download interrupted. Try a smaller polygon or lower zoom.', 'warning');
    } finally {
      setCachingOffline(false);
      setCacheProgress(null);
    }
  };

  const handleDeleteOfflinePack = async (id: string) => {
    const next = await deleteOfflineAreaPack(id);
    setSavedOfflinePacks(next);
    showToast('Offline area deleted from cache.', 'neutral');
  };

  const handleJumpToOfflinePack = (pack: OfflineAreaPack) => {
    if (!pack.polygon || pack.polygon.length < 3) return;
    let s = Infinity;
    let n = -Infinity;
    let w = Infinity;
    let e = -Infinity;
    for (const [lat, lng] of pack.polygon) {
      if (lat < s) s = lat;
      if (lat > n) n = lat;
      if (lng < w) w = lng;
      if (lng > e) e = lng;
    }
    setShowOfflineOutlines(true);
    setOfflineModalOpen(false);
    setFlyToRequest({ bounds: [[s, w], [n, e]], nonce: Date.now() });
  };

  const handlePickSuggestedSpot = (spot: SuggestedSpotPick) => {
    setSuggestionsOpen(false);
    setLayers((prev) => (prev.targetRivers ? prev : { ...prev, targetRivers: true }));
    setFlyToRequest({ center: spot.center, zoom: spot.zoom, nonce: Date.now() });
    setSelectedFeature({
      type: 'river',
      riverName: spot.riverName,
      clickLatLng: spot.center,
    });
  };

  // Drop Pin Handlers
  const handleToggleDropPin = () => {
    setLayersOpen(false);
    setSuggestionsOpen(false);
    setDrawLineMode(false);
    setDraftLinePoints([]);
    setDrawOfflinePolyMode(false);
    setDraftOfflinePolygon([]);
    setDropPinMode((prev) => {
      const next = !prev;
      if (next) {
        setSelectedFeature(null);
        setPendingPinCoords(null);
      }
      return next;
    });
  };

  const handleMapClickForPin = useCallback((coords: { lat: number; lng: number }) => {
    setDropPinMode(false);
    setEditingWaypoint(null);
    setPendingPinCoords(coords);
  }, []);

  const handleSaveWaypoint = (data: {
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
  }) => {
    const now = new Date().toISOString();
    if (data.id) {
      setWaypoints((prev) =>
        prev.map((wp) =>
          wp.id === data.id
            ? { ...wp, title: data.title, category: data.category, notes: data.notes, updatedAt: now }
            : wp
        )
      );
      setEditingWaypoint(null);
      setPendingPinCoords(null);
      setSelectedFeature({ type: 'waypoint', id: data.id });
      showToast('Spot pin updated.', 'success');
    } else {
      const id = `wp_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      const created: PrivateWaypoint = {
        id,
        title: data.title,
        category: data.category,
        lat: data.lat,
        lng: data.lng,
        notes: data.notes,
        createdAt: now,
        updatedAt: now,
        snapshot: data.snapshot,
        liveCfs: data.liveMeta?.liveCfs ?? data.snapshot?.cfs ?? null,
        liveCfsUpdatedAt: data.liveMeta?.liveCfsUpdatedAt ?? now,
        liveGaugeId: data.liveMeta?.liveGaugeId ?? data.snapshot?.nearestSiteId ?? null,
        liveGaugeName: data.liveMeta?.liveGaugeName ?? data.snapshot?.nearestRiverName ?? null,
        liveGaugeSource: data.liveMeta?.liveGaugeSource ?? data.snapshot?.nearestSource ?? null,
        liveDistanceMiles: data.liveMeta?.liveDistanceMiles ?? data.snapshot?.distanceMiles ?? null,
        liveIceAffected: data.liveMeta?.liveIceAffected ?? false,
      };
      setWaypoints((prev) => [created, ...prev]);
      setLayers((prev) => (prev.privatePins ? prev : { ...prev, privatePins: true }));
      setPendingPinCoords(null);
      setSelectedFeature({ type: 'waypoint', id });
      showToast('Spot pin saved with live 25-mi flow & weather.', 'success');
    }
  };

  const handleDeleteWaypoint = (id: string) => {
    setWaypoints((prev) => prev.filter((wp) => wp.id !== id));
    if (selectedFeature?.type === 'waypoint' && selectedFeature.id === id) {
      setSelectedFeature(null);
    }
    showToast('Spot pin deleted.', 'neutral');
  };

  // Draw Line Handlers
  const handleToggleDrawLine = () => {
    setLayersOpen(false);
    setSuggestionsOpen(false);
    setDropPinMode(false);
    setDrawOfflinePolyMode(false);
    setDraftOfflinePolygon([]);
    setDrawLineMode((prev) => {
      const next = !prev;
      if (next) {
        setSelectedFeature(null);
        setDraftLinePoints([]);
      } else {
        setDraftLinePoints([]);
      }
      return next;
    });
  };

  const handleAddDraftLinePoint = useCallback((pt: [number, number]) => {
    setDraftLinePoints((prev) => [...prev, pt]);
  }, []);

  const handleUndoDraftPoint = () => {
    setDraftLinePoints((prev) => prev.slice(0, -1));
  };

  const handleFinishDraftLine = () => {
    if (draftLinePoints.length < 2) {
      showToast('Tap at least 2 points on the map to finish a line.', 'warning');
      return;
    }
    setDrawLineMode(false);
    setEditingLine(null);
    setPendingLineCoords(draftLinePoints);
  };

  const handleSaveCustomLine = (data: {
    id?: string;
    name: string;
    category: CustomLineCategory;
    color: string;
    notes: string;
    coordinates: [number, number][];
    lengthMiles: number;
  }) => {
    const now = new Date().toISOString();
    if (data.id) {
      setCustomLines((prev) =>
        prev.map((ln) =>
          ln.id === data.id
            ? {
                ...ln,
                name: data.name,
                category: data.category,
                color: data.color,
                notes: data.notes,
                updatedAt: now,
              }
            : ln
        )
      );
      setEditingLine(null);
      setPendingLineCoords(null);
      setDraftLinePoints([]);
      setSelectedFeature({ type: 'custom_line', id: data.id });
      showToast('Drawn line updated.', 'success');
    } else {
      const id = `ln_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      const created: CustomDrawnLine = {
        id,
        name: data.name,
        category: data.category,
        color: data.color,
        notes: data.notes,
        coordinates: data.coordinates,
        lengthMiles: data.lengthMiles,
        createdAt: now,
        updatedAt: now,
      };
      setCustomLines((prev) => [created, ...prev]);
      setLayers((prev) => (prev.customLines ? prev : { ...prev, customLines: true }));
      setPendingLineCoords(null);
      setDraftLinePoints([]);
      setSelectedFeature({ type: 'custom_line', id });
      showToast('Beat / access line saved locally.', 'success');
    }
  };

  const handleDeleteCustomLine = (id: string) => {
    setCustomLines((prev) => prev.filter((ln) => ln.id !== id));
    if (selectedFeature?.type === 'custom_line' && selectedFeature.id === id) {
      setSelectedFeature(null);
    }
    showToast('Drawn line deleted.', 'neutral');
  };

  // Unified Trip Pack Import (waypoints + custom lines)
  const handleImportTripPack = (
    incoming: { waypoints: PrivateWaypoint[]; customLines: CustomDrawnLine[] },
    mode: 'merge' | 'replace'
  ) => {
    if (mode === 'replace') {
      setWaypoints(incoming.waypoints);
      setCustomLines(incoming.customLines);
      showToast(
        `Replaced with ${incoming.waypoints.length} pins & ${incoming.customLines.length} lines.`,
        'success'
      );
    } else {
      setWaypoints((prev) => {
        const ids = new Set(prev.map((w) => w.id));
        const add = incoming.waypoints.filter((w) => !ids.has(w.id));
        return [...add, ...prev];
      });
      setCustomLines((prev) => {
        const ids = new Set(prev.map((l) => l.id));
        const add = incoming.customLines.filter((l) => !ids.has(l.id));
        return [...add, ...prev];
      });
      showToast(
        `Merged Trip Pack (${incoming.waypoints.length} pins, ${incoming.customLines.length} lines).`,
        'success'
      );
    }
    setLayers((prev) => ({ ...prev, privatePins: true, customLines: true }));
  };

  const handleSelectFeature = useCallback((feature: SelectedFeature) => {
    setLayersOpen(false);
    setSuggestionsOpen(false);
    setWeatherNonce(0);
    setSelectedFeature(feature);
    if (feature.type === 'waypoint') {
      setWaypoints((current) => {
        const wp = current.find((w) => w.id === feature.id);
        if (wp) setFlyToRequest({ center: [wp.lat, wp.lng], zoom: 14, nonce: Date.now() });
        return current;
      });
    } else if (feature.type === 'custom_line') {
      setCustomLines((current) => {
        const ln = current.find((l) => l.id === feature.id);
        if (ln && ln.coordinates.length > 0) {
          const mid = ln.coordinates[Math.floor(ln.coordinates.length / 2)];
          setFlyToRequest({ center: mid, zoom: 14, nonce: Date.now() });
        }
        return current;
      });
    }
  }, []);

  const toggleLayer = (key: keyof LayerVisibility) => {
    setLayers((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const draftMiles = useMemo(() => computePolylineMiles(draftLinePoints), [draftLinePoints]);

  const riversCountLabel = riversLoading
    ? '···'
    : (riversData ?? FALLBACK_RIVERS_FC).features.length.toLocaleString();
  const lakesCountLabel = lakesLoading
    ? '···'
    : lakesData
    ? lakesData.features.length.toLocaleString()
    : '0';
  const publicLandCountLabel = publicLandsLoading
    ? '···'
    : publicLandsData
    ? publicLandsData.features.length.toLocaleString()
    : '0';
  const gmCountLabel = String((goldMedalData ?? FALLBACK_GOLD_MEDAL_FC).features.length);

  return (
    <div className="relative h-dvh w-screen overflow-hidden bg-slate-100 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      {/* Full-Viewport Statewide Canvas GIS Map */}
      <RiverMap
        basemap={basemap}
        layers={layers}
        darkMode={darkMode}
        publicLandsData={publicLandsData}
        lakesData={lakesData}
        riversData={riversData}
        goldMedalData={goldMedalData}
        gauges={gauges}
        gaugesLoading={gaugesLoading}
        waypoints={waypoints}
        customLines={customLines}
        selectedFeature={selectedFeature}
        dropPinMode={dropPinMode}
        pendingPinCoords={pendingPinCoords}
        drawLineMode={drawLineMode}
        draftLinePoints={draftLinePoints}
        drawOfflinePolyMode={drawOfflinePolyMode}
        draftOfflinePolygon={draftOfflinePolygon}
        savedOfflinePacks={savedOfflinePacks}
        showOfflineOutlines={showOfflineOutlines}
        userLocation={userLocation}
        flyToRequest={flyToRequest}
        onSelectFeature={handleSelectFeature}
        onMapClickForPin={handleMapClickForPin}
        onAddDraftLinePoint={handleAddDraftLinePoint}
        onAddOfflinePolyPoint={handleAddOfflinePolyPoint}
        onViewportChange={setCurrentViewport}
      />

      {/* Compact Floating Top Control Bar */}
      <header className="fixed top-0 left-0 right-0 z-30 pt-safe pointer-events-none">
        <div className="p-2.5 md:p-3.5 flex flex-col gap-2 max-w-[1600px] mx-auto">
          <div className="flex items-center justify-between gap-2">
            {/* Brand + Quick Jump */}
            <div className="pointer-events-auto flex items-center gap-2 min-w-0 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border border-slate-300 dark:border-slate-700 rounded-2xl px-3 py-1.5 shadow-lg">
              <button
                type="button"
                onClick={handleResetView}
                className="text-sm md:text-base font-extrabold tracking-tight text-slate-900 dark:text-white whitespace-nowrap shrink-0 hover:text-teal-700 dark:hover:text-teal-400 transition-colors"
              >
                FrontRange Flow
              </button>
              <span
                className="h-5 w-px bg-slate-200 dark:bg-slate-700 shrink-0"
                aria-hidden="true"
              />
              <div className="relative min-w-0 flex items-center">
                <label htmlFor="watershed-jump" className="sr-only">
                  Jump to Colorado watershed
                </label>
                <select
                  id="watershed-jump"
                  value={activeWatershed}
                  onChange={(e) => handleWatershedChange(e.target.value)}
                  className="appearance-none bg-transparent pr-5 pl-1 py-1.5 text-xs md:text-sm font-semibold text-slate-800 dark:text-slate-100 focus:outline-none truncate max-w-[130px] sm:max-w-[200px] cursor-pointer"
                >
                  {WATERSHED_OPTIONS.map((w) => (
                    <option
                      key={w.id}
                      value={w.id}
                      className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                    >
                      {w.label}
                    </option>
                  ))}
                </select>
                <ChevronDown
                  className="w-3.5 h-3.5 text-slate-500 pointer-events-none absolute right-0"
                  aria-hidden="true"
                />
              </div>
            </div>

            {/* Desktop Statewide Search Bar */}
            <div className="hidden lg:block pointer-events-auto flex-1 max-w-[300px]">
              <SearchBar items={searchIndex} onSelect={handleSearchSelect} />
            </div>

            {/* Right Action Cluster */}
            <div className="pointer-events-auto flex items-center gap-1.5 shrink-0">
              {/* Scouting Suggestions ("Where to Fish Today") */}
              <button
                type="button"
                onClick={() => {
                  setLayersOpen(false);
                  setSelectedFeature(null);
                  setSuggestionsOpen((o) => !o);
                }}
                aria-expanded={suggestionsOpen}
                className={`min-h-[44px] px-3 inline-flex items-center gap-1.5 rounded-2xl border text-xs font-semibold shadow-lg transition-colors whitespace-nowrap shrink-0 ${
                  suggestionsOpen
                    ? 'bg-teal-600 text-white border-teal-500'
                    : 'bg-white/95 dark:bg-slate-900/95 backdrop-blur-md text-slate-800 dark:text-slate-100 border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
                title="Where to fish today — live ranked suggestions"
              >
                <Compass
                  className={`w-4 h-4 ${
                    suggestionsOpen ? 'text-white' : 'text-teal-600 dark:text-teal-400'
                  }`}
                />
                <span className="hidden sm:inline">Suggestions</span>
              </button>

              {/* Layers + Offline Canyon Cache Popover */}
              <div className="relative" ref={layersMenuRef}>
                <button
                  type="button"
                  onClick={() => setLayersOpen((o) => !o)}
                  aria-expanded={layersOpen}
                  aria-haspopup="true"
                  className={`min-h-[44px] px-3 inline-flex items-center gap-1.5 rounded-2xl border text-xs font-semibold shadow-lg transition-colors whitespace-nowrap shrink-0 ${
                    layersOpen
                      ? 'bg-slate-900 dark:bg-teal-600 text-white border-slate-900 dark:border-teal-600'
                      : 'bg-white/95 dark:bg-slate-900/95 backdrop-blur-md text-slate-800 dark:text-slate-100 border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                  title="Map layers, basemap & offline canyon cache"
                >
                  <Layers className="w-4 h-4" />
                  <span className="hidden md:inline">Layers</span>
                </button>

                {layersOpen && (
                  <div className="absolute right-0 mt-2 w-76 max-h-[80dvh] overflow-y-auto frflow-scroll rounded-2xl bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 shadow-2xl p-4 space-y-4">
                    {/* Basemap Switcher */}
                    <div>
                      <div className="text-xs font-semibold text-slate-600 dark:text-slate-300 mb-2">
                        Basemap Tiles
                      </div>
                      <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800">
                        <button
                          type="button"
                          onClick={() => setBasemap('topo')}
                          className={`min-h-[38px] rounded-lg text-xs font-semibold transition-colors ${
                            basemap === 'topo'
                              ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                          }`}
                        >
                          Topo / Terrain
                        </button>
                        <button
                          type="button"
                          onClick={() => setBasemap('street')}
                          className={`min-h-[38px] rounded-lg text-xs font-semibold transition-colors ${
                            basemap === 'street'
                              ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                          }`}
                        >
                          Street
                        </button>
                      </div>
                    </div>

                    {/* 7 Independent GIS Layer Toggles */}
                    <div className="pt-3 border-t border-slate-200 dark:border-slate-800">
                      <div className="text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
                        Statewide Layers
                      </div>
                      <div className="space-y-0.5">
                        {(
                          [
                            {
                              key: 'publicLands',
                              label: 'Public Lands',
                              count: publicLandCountLabel,
                              swatch: 'w-3.5 h-3 rounded-xs bg-green-600/35 border border-green-700',
                            },
                            {
                              key: 'targetRivers',
                              label: 'Rivers & Creeks',
                              count: riversCountLabel,
                              swatch: 'w-3.5 h-1.5 rounded-full bg-sky-600 dark:bg-sky-400',
                            },
                            {
                              key: 'lakes',
                              label: 'Lakes & Reservoirs',
                              count: lakesCountLabel,
                              swatch: 'w-3.5 h-3 rounded-xs bg-sky-500/45 border border-sky-600',
                            },
                            {
                              key: 'goldMedal',
                              label: 'Gold Medal Waters',
                              count: gmCountLabel,
                              swatch: 'w-3.5 h-1.5 rounded-full bg-amber-500',
                            },
                            {
                              key: 'gauges',
                              label: 'Flowmeter Pins',
                              count: String(GAUGE_STATIONS.length),
                              swatch: 'w-3.5 h-2.5 rounded-xs bg-slate-900 dark:bg-sky-400',
                            },
                            {
                              key: 'customLines',
                              label: 'My Custom Lines',
                              count: String(customLines.length),
                              swatch: 'w-3.5 h-1.5 rounded-full bg-purple-600',
                            },
                            {
                              key: 'privatePins',
                              label: 'My Spot Pins',
                              count: String(waypoints.length),
                              swatch: 'w-3 h-3 rounded-full bg-teal-600',
                            },
                          ] as Array<{
                            key: keyof LayerVisibility;
                            label: string;
                            count: string;
                            swatch: string;
                          }>
                        ).map((item) => (
                          <label
                            key={item.key}
                            className="min-h-[40px] px-2 -mx-2 rounded-lg flex items-center justify-between gap-2 cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/60"
                          >
                            <span className="flex items-center gap-2.5 text-xs sm:text-sm font-medium text-slate-800 dark:text-slate-100 min-w-0">
                              <input
                                type="checkbox"
                                checked={layers[item.key]}
                                onChange={() => toggleLayer(item.key)}
                                className="w-4 h-4 rounded accent-teal-600 cursor-pointer shrink-0"
                              />
                              <span className={`shrink-0 ${item.swatch}`} aria-hidden="true" />
                              <span className="truncate">{item.label}</span>
                            </span>
                            <span className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 shrink-0">
                              {item.count}
                            </span>
                          </label>
                        ))}
                      </div>
                      <p className="mt-2 text-[11px] text-slate-500 dark:text-slate-400 leading-snug">
                        Zoom {Math.round(currentViewport.zoom)} ·{' '}
                        {currentViewport.zoom >= 12
                          ? 'All local creeks visible'
                          : currentViewport.zoom >= 10
                          ? 'Major trout waters only (z12+ for all creeks)'
                          : 'Premier rivers only (z10+ major creeks, z12+ all)'}{' '}
                        ·{' '}
                        {currentViewport.zoom >= 11
                          ? 'Small ponds visible'
                          : 'z11+ for ponds'}
                      </p>
                    </div>

                    {/* Gaia-Style Polygon Offline Map Downloader */}
                    <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2">
                      <div className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                        Offline Canyon Maps
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setLayersOpen(false);
                          setOfflineModalOpen(true);
                        }}
                        className="w-full min-h-[42px] px-3 rounded-xl bg-slate-900 dark:bg-teal-600 text-white text-xs font-semibold inline-flex items-center justify-center gap-2 hover:bg-slate-800 dark:hover:bg-teal-500 transition-colors"
                      >
                        <CloudDownload className="w-4 h-4" />
                        Download Offline Area
                      </button>
                      {savedOfflinePacks.length > 0 && (
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug">
                          {savedOfflinePacks.length} saved{' '}
                          {savedOfflinePacks.length === 1 ? 'area' : 'areas'} · ~
                          {savedOfflinePacks
                            .reduce((sum, p) => sum + p.estimatedMb, 0)
                            .toFixed(1)}{' '}
                          MB cached
                        </p>
                      )}
                    </div>
                  </div>
                )}
              </div>

              {/* Quick Offline Area Downloader Button */}
              <button
                type="button"
                onClick={() => {
                  setLayersOpen(false);
                  setOfflineModalOpen(true);
                }}
                className="min-h-[44px] min-w-[44px] xl:px-3 inline-flex items-center justify-center gap-1.5 rounded-2xl bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-100 text-xs font-semibold shadow-lg hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
                aria-label="Download offline canyon map area"
                title="Download Offline Area"
              >
                <CloudDownload className="w-4 h-4" />
                <span className="hidden xl:inline">
                  Offline{savedOfflinePacks.length > 0 ? ` (${savedOfflinePacks.length})` : ''}
                </span>
              </button>

              {/* Refresh Live Flows */}
              <button
                type="button"
                onClick={() => void refreshFlows(true)}
                disabled={gaugesLoading}
                className="min-h-[44px] min-w-[44px] xl:px-3 inline-flex items-center justify-center gap-1.5 rounded-2xl bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-100 text-xs font-semibold shadow-lg hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors disabled:opacity-60 whitespace-nowrap shrink-0"
                aria-label="Refresh CO DWR and USGS river flows"
                title="Refresh Flows"
              >
                <RefreshCw className={`w-4 h-4 ${gaugesLoading ? 'animate-spin' : ''}`} />
                <span className="hidden xl:inline">Refresh Flows</span>
              </button>

              {/* Trip Pack Backup Modal */}
              <button
                type="button"
                onClick={() => {
                  setLayersOpen(false);
                  setBackupOpen(true);
                }}
                className="min-h-[44px] min-w-[44px] xl:px-3 inline-flex items-center justify-center gap-1.5 rounded-2xl bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-100 text-xs font-semibold shadow-lg hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
                aria-label="Export or import Trip Pack JSON"
                title="Trip Pack Backup"
              >
                <FolderDown className="w-4 h-4" />
                <span className="hidden xl:inline">Trip Pack</span>
              </button>

              {/* Theme Toggle */}
              <button
                type="button"
                onClick={toggleTheme}
                className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-2xl bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-100 shadow-lg hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors shrink-0"
                aria-label={darkMode ? 'Switch to daylight mode' : 'Switch to dark mode'}
                title={darkMode ? 'Daylight mode' : 'Dark mode'}
              >
                {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
              </button>

              <PWAInstallButton />
            </div>
          </div>

          {/* Mobile / Tablet Compact Search Bar row */}
          <div className="lg:hidden pointer-events-auto max-w-[360px]">
            <SearchBar items={searchIndex} onSelect={handleSearchSelect} />
          </div>
        </div>
      </header>

      {/* Drop-Pin Placement Mode Banner */}
      {dropPinMode && (
        <div className="fixed top-[120px] lg:top-[74px] left-1/2 -translate-x-1/2 z-30 w-[calc(100%-1.5rem)] max-w-md">
          <div className="flex items-center justify-between gap-3 px-4 py-2.5 rounded-2xl bg-slate-900 dark:bg-teal-600 text-white shadow-xl border border-slate-700 dark:border-teal-400">
            <span className="text-xs sm:text-sm font-semibold">
              Tap anywhere on the map to drop a smart spot pin
            </span>
            <button
              type="button"
              onClick={() => setDropPinMode(false)}
              className="min-h-[34px] px-2.5 inline-flex items-center gap-1 rounded-lg bg-white/15 hover:bg-white/25 text-xs font-semibold whitespace-nowrap shrink-0"
            >
              <X className="w-3.5 h-3.5" />
              Cancel
            </button>
          </div>
        </div>
      )}

      {/* Draw Line Mode Floating Controls (Undo Point, Finish Line, Cancel) */}
      {drawLineMode && (
        <div className="fixed top-[120px] lg:top-[74px] left-1/2 -translate-x-1/2 z-30 w-[calc(100%-1.5rem)] max-w-lg">
          <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 rounded-2xl bg-slate-900 text-white shadow-2xl border border-purple-400/60">
            <div className="text-xs font-semibold min-w-0">
              <span className="text-purple-300">Drawing Line</span> · {draftLinePoints.length}{' '}
              {draftLinePoints.length === 1 ? 'pt' : 'pts'}
              {draftMiles > 0 ? ` · ${draftMiles.toFixed(2)} mi` : ' (tap map)'}
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={handleUndoDraftPoint}
                disabled={draftLinePoints.length === 0}
                className="min-h-[34px] px-2.5 inline-flex items-center gap-1 rounded-lg bg-white/15 hover:bg-white/25 text-xs font-semibold disabled:opacity-40"
              >
                <Undo2 className="w-3.5 h-3.5" />
                Undo Point
              </button>
              <button
                type="button"
                onClick={handleFinishDraftLine}
                disabled={draftLinePoints.length < 2}
                className="min-h-[34px] px-3 inline-flex items-center gap-1 rounded-lg bg-purple-600 hover:bg-purple-500 text-xs font-bold disabled:opacity-40"
              >
                <Check className="w-3.5 h-3.5" />
                Finish Line
              </button>
              <button
                type="button"
                onClick={() => {
                  setDrawLineMode(false);
                  setDraftLinePoints([]);
                }}
                className="min-h-[34px] px-2 inline-flex items-center justify-center rounded-lg bg-white/10 hover:bg-red-600/80 text-xs font-semibold"
                aria-label="Cancel drawing"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Draw Offline Area Polygon Mode Floating Controls */}
      {drawOfflinePolyMode && (
        <div className="fixed top-[120px] lg:top-[74px] left-1/2 -translate-x-1/2 z-30 w-[calc(100%-1.5rem)] max-w-lg">
          <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 rounded-2xl bg-slate-900 text-white shadow-2xl border border-teal-400/70">
            <div className="text-xs font-semibold min-w-0">
              <span className="text-teal-300">Offline Polygon</span> · {draftOfflinePolygon.length}{' '}
              {draftOfflinePolygon.length === 1 ? 'corner' : 'corners'}
              {draftOfflinePolygon.length < 3 ? ' (tap 3+ pts)' : ' (ready)'}
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => setDraftOfflinePolygon((prev) => prev.slice(0, -1))}
                disabled={draftOfflinePolygon.length === 0}
                className="min-h-[34px] px-2.5 inline-flex items-center gap-1 rounded-lg bg-white/15 hover:bg-white/25 text-xs font-semibold disabled:opacity-40"
              >
                <Undo2 className="w-3.5 h-3.5" />
                Undo Point
              </button>
              <button
                type="button"
                onClick={handleFinishOfflinePolygon}
                disabled={draftOfflinePolygon.length < 3}
                className="min-h-[34px] px-3 inline-flex items-center gap-1 rounded-lg bg-teal-600 hover:bg-teal-500 text-xs font-bold disabled:opacity-40"
              >
                <Check className="w-3.5 h-3.5" />
                Finish Polygon
              </button>
              <button
                type="button"
                onClick={() => {
                  setDrawOfflinePolyMode(false);
                  setDraftOfflinePolygon([]);
                }}
                className="min-h-[34px] px-2 inline-flex items-center justify-center rounded-lg bg-white/10 hover:bg-red-600/80 text-xs font-semibold"
                aria-label="Cancel offline polygon drawing"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Offline Canyon Mode Indicator */}
      {!isOnline && (
        <div className="fixed bottom-20 left-3 z-20 flex items-center gap-2 rounded-xl bg-amber-600 text-white px-3 py-2 text-xs font-semibold shadow-lg">
          <WifiOff className="w-3.5 h-3.5 shrink-0" />
          <span>Offline Canyon Mode · Cached map &amp; flows</span>
        </div>
      )}

      {/* Floating Thumb-Zone Action Stack (bottom right) */}
      <div
        className={`fixed bottom-6 right-3 md:right-4 z-20 pb-safe flex flex-col items-end gap-2 transition-all duration-200 ${
          selectedFeature || suggestionsOpen ? 'hidden md:flex md:right-[458px]' : 'flex'
        }`}
      >
        <button
          type="button"
          onClick={handleResetView}
          className="min-h-[42px] min-w-[42px] inline-flex items-center justify-center rounded-2xl bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-100 shadow-lg hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
          aria-label="Fit core Colorado watersheds"
          title="Fit core watersheds"
        >
          <Maximize2 className="w-4 h-4" />
        </button>

        <button
          type="button"
          onClick={handleLocateMe}
          disabled={locating}
          className="min-h-[42px] min-w-[42px] inline-flex items-center justify-center rounded-2xl bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-100 shadow-lg hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors disabled:opacity-60"
          aria-label="Locate me using GPS"
          title="GPS Locate Me"
        >
          <LocateFixed className={`w-4 h-4 ${locating ? 'animate-spin text-teal-600' : ''}`} />
        </button>

        <button
          type="button"
          onClick={handleToggleDrawLine}
          className={`min-h-[44px] px-3.5 inline-flex items-center gap-1.5 rounded-2xl text-xs sm:text-sm font-bold shadow-xl transition-transform active:scale-[0.98] whitespace-nowrap border ${
            drawLineMode
              ? 'bg-purple-600 text-white border-purple-400 hover:bg-purple-700'
              : 'bg-white/95 dark:bg-slate-900/95 text-slate-900 dark:text-white border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'
          }`}
        >
          <Route className="w-4 h-4" />
          {drawLineMode ? 'Cancel Line' : 'Draw Line'}
        </button>

        <button
          type="button"
          onClick={handleToggleDropPin}
          className={`min-h-[46px] px-4 inline-flex items-center gap-1.5 rounded-2xl text-xs sm:text-sm font-bold shadow-xl transition-transform active:scale-[0.98] whitespace-nowrap ${
            dropPinMode
              ? 'bg-red-600 text-white hover:bg-red-700'
              : 'bg-slate-900 dark:bg-teal-600 text-white hover:bg-slate-800 dark:hover:bg-teal-500'
          }`}
        >
          {dropPinMode ? <X className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
          {dropPinMode ? 'Cancel Pin' : 'Drop Pin'}
        </button>
      </div>

      {/* Compact Desktop Legend Strip */}
      <div className="hidden md:flex fixed bottom-3 left-14 z-10 items-center gap-3.5 px-3.5 py-2 rounded-xl bg-white/92 dark:bg-slate-900/92 backdrop-blur-md border border-slate-300 dark:border-slate-700 shadow-md text-xs font-medium text-slate-700 dark:text-slate-200 pointer-events-none">
        <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
          <span
            className={`w-3.5 h-1.5 rounded-full ${LAYER_STYLE_META.targetRivers.swatchClass}`}
          />
          Rivers
        </span>
        <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
          <span className={`w-3 h-2.5 rounded-xs ${LAYER_STYLE_META.lakes.swatchClass}`} />
          Lakes
        </span>
        <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
          <span
            className={`w-3.5 h-1.5 rounded-full ${LAYER_STYLE_META.goldMedal.swatchClass}`}
          />
          Gold Medal
        </span>
        <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
          <span className={`w-3 h-2.5 rounded-xs ${LAYER_STYLE_META.publicLands.swatchClass}`} />
          Public Lands
        </span>
        <span className="text-slate-300 dark:text-slate-700">|</span>
        <span className="text-slate-500 dark:text-slate-400 whitespace-nowrap font-mono tabular-nums">
          z{Math.round(currentViewport.zoom)} · {basemap === 'topo' ? 'OpenTopoMap' : 'OSM'}
        </span>
      </div>

      {/* Responsive Detail Drawer */}
      <DetailDrawer
        selected={selectedFeature}
        gauges={gauges}
        gaugesLoading={gaugesLoading}
        gaugesError={gaugesError}
        nearbyGauge={nearbyGauge}
        nearbyGaugeLoading={nearbyGaugeLoading}
        elevationFt={elevationFt}
        weather={weather}
        weatherLoading={weatherLoading}
        weatherError={weatherError}
        waypoints={waypoints}
        customLines={customLines}
        refreshingPinFlows={refreshingPinFlows}
        onClose={() => setSelectedFeature(null)}
        onRefreshFlows={() => void refreshFlows(true)}
        onRefreshPinFlows={() => void handleRefreshPinFlows()}
        onRetryWeather={() => setWeatherNonce((n) => n + 1)}
        onSelectFeature={handleSelectFeature}
        onEditWaypoint={(wp) => {
          setEditingWaypoint(wp);
          setPendingPinCoords({ lat: wp.lat, lng: wp.lng });
        }}
        onDeleteWaypoint={handleDeleteWaypoint}
        onEditLine={(ln) => {
          setEditingLine(ln);
          setPendingLineCoords(ln.coordinates);
        }}
        onDeleteLine={handleDeleteCustomLine}
      />

      {/* Smart Spot Pin Editor Modal */}
      {pendingPinCoords && (
        <WaypointEditor
          coords={pendingPinCoords}
          existingWaypoint={editingWaypoint}
          gauges={gauges}
          onCancel={() => {
            setPendingPinCoords(null);
            setEditingWaypoint(null);
          }}
          onSave={handleSaveWaypoint}
        />
      )}

      {/* Custom Drawn Line Editor Modal */}
      {pendingLineCoords && (
        <LineEditorModal
          coordinates={pendingLineCoords}
          existingLine={editingLine}
          onCancel={() => {
            setPendingLineCoords(null);
            setEditingLine(null);
            setDraftLinePoints([]);
          }}
          onSave={handleSaveCustomLine}
        />
      )}

      {/* Scouting Suggestions Drawer ("Where to Fish Today") */}
      <SuggestionsDrawer
        open={suggestionsOpen}
        gauges={gauges}
        gaugesLoading={gaugesLoading}
        onClose={() => setSuggestionsOpen(false)}
        onPickSpot={handlePickSuggestedSpot}
      />

      {/* Gaia-Style Polygon Offline Areas Modal */}
      <OfflineAreasModal
        open={offlineModalOpen}
        isOnline={isOnline}
        basemap={basemap}
        stagedPolygon={stagedOfflinePolygon}
        savedPacks={savedOfflinePacks}
        showOutlines={showOfflineOutlines}
        downloading={cachingOffline}
        progress={cacheProgress}
        onClose={() => setOfflineModalOpen(false)}
        onStartDrawPolygon={handleStartDrawOfflinePolygon}
        onUseCurrentScreenBox={handleUseCurrentScreenBox}
        onClearStaged={() => {
          setStagedOfflinePolygon(null);
          setDraftOfflinePolygon([]);
        }}
        onToggleOutlines={() => setShowOfflineOutlines((v) => !v)}
        onDownloadPack={(name, minZ, maxZ) => void handleDownloadOfflinePack(name, minZ, maxZ)}
        onJumpToPack={handleJumpToOfflinePack}
        onDeletePack={(id) => void handleDeleteOfflinePack(id)}
      />

      {/* Unified Trip Pack Backup Modal */}
      {backupOpen && (
        <BackupModal
          waypoints={waypoints}
          customLines={customLines}
          refreshingPinFlows={refreshingPinFlows}
          onRefreshPinFlows={() => void handleRefreshPinFlows()}
          onClose={() => setBackupOpen(false)}
          onImport={handleImportTripPack}
          onJumpToWaypoint={(wp) => handleSelectFeature({ type: 'waypoint', id: wp.id })}
          onJumpToLine={(ln) => handleSelectFeature({ type: 'custom_line', id: ln.id })}
        />
      )}

      {/* Toast Notification */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className={`fixed bottom-6 left-1/2 -translate-x-1/2 z-50 px-4 py-2.5 rounded-xl text-xs sm:text-sm font-semibold shadow-xl border whitespace-nowrap max-w-[92vw] truncate ${
            toast.tone === 'success'
              ? 'bg-emerald-700 text-white border-emerald-600'
              : toast.tone === 'warning'
              ? 'bg-amber-600 text-white border-amber-500'
              : toast.tone === 'error'
              ? 'bg-red-700 text-white border-red-600'
              : 'bg-slate-900 dark:bg-slate-800 text-white border-slate-700'
          }`}
        >
          {toast.text}
        </div>
      )}
    </div>
  );
}
