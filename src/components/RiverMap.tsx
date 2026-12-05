import { useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import type { Feature, FeatureCollection, GeoJsonObject, Geometry } from 'geojson';
import {
  ALL_WATERSHEDS_BOUNDS,
  CUSTOM_LINE_META,
  GAUGE_STATIONS,
  LAYER_STYLE_META,
  WAYPOINT_CATEGORY_META,
  normalizeWaypointCategory,
} from '../data/coloradoRivers';
import goldMedalFallbackRaw from '../data/gold_medal_streams.json';
import targetRiversFallbackRaw from '../data/target_rivers.json';
import type {
  BasemapType,
  CustomDrawnLine,
  GoldMedalProperties,
  LakeProperties,
  LayerVisibility,
  MapViewportInfo,
  OfflineAreaPack,
  PrivateWaypoint,
  PublicLandProperties,
  SelectedFeature,
  UsgsGaugeReading,
} from '../types';
import { type BBox4, bboxIntersects, computeGeometryBBox, formatCfs } from '../utils/geo';

export interface FlyToRequest {
  bounds?: [[number, number], [number, number]];
  center?: [number, number];
  zoom?: number;
  nonce: number;
}

interface IndexedFeature {
  feature: Feature<Geometry>;
  bbox: BBox4;
  isMajor: boolean;
  tier?: 1 | 2 | 3;
  name: string;
}

interface RiverMapProps {
  basemap: BasemapType;
  layers: LayerVisibility;
  darkMode: boolean;
  publicLandsData: FeatureCollection | null;
  lakesData: FeatureCollection | null;
  riversData: FeatureCollection | null;
  goldMedalData: FeatureCollection | null;
  gauges: Record<string, UsgsGaugeReading>;
  gaugesLoading: boolean;
  waypoints: PrivateWaypoint[];
  customLines: CustomDrawnLine[];
  selectedFeature: SelectedFeature | null;
  dropPinMode: boolean;
  pendingPinCoords: { lat: number; lng: number } | null;
  drawLineMode: boolean;
  draftLinePoints: [number, number][];
  drawOfflinePolyMode: boolean;
  draftOfflinePolygon: [number, number][];
  savedOfflinePacks: OfflineAreaPack[];
  showOfflineOutlines: boolean;
  userLocation: { lat: number; lng: number; accuracy: number } | null;
  flyToRequest: FlyToRequest | null;
  onSelectFeature: (feature: SelectedFeature) => void;
  onMapClickForPin: (coords: { lat: number; lng: number }) => void;
  onAddDraftLinePoint: (point: [number, number]) => void;
  onAddOfflinePolyPoint: (point: [number, number]) => void;
  onViewportChange?: (vp: MapViewportInfo) => void;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function hasValidGeometry(feature: Feature<Geometry | null>): feature is Feature<Geometry> {
  const geom = feature.geometry;
  if (!geom) return false;
  if (geom.type === 'GeometryCollection') {
    return Array.isArray(geom.geometries) && geom.geometries.length > 0;
  }
  return Array.isArray(geom.coordinates) && geom.coordinates.length > 0;
}

function normalizeGeoJsonCollection(raw: unknown): FeatureCollection {
  if (
    raw &&
    typeof raw === 'object' &&
    (raw as { type?: string }).type === 'FeatureCollection' &&
    Array.isArray((raw as { features?: unknown[] }).features)
  ) {
    const fc = raw as FeatureCollection;
    return {
      type: 'FeatureCollection',
      features: fc.features.filter((f) => hasValidGeometry(f as Feature<Geometry | null>)),
    };
  }
  return { type: 'FeatureCollection', features: [] };
}

export const FALLBACK_RIVERS_FC = normalizeGeoJsonCollection(targetRiversFallbackRaw);
export const FALLBACK_GOLD_MEDAL_FC = normalizeGeoJsonCollection(goldMedalFallbackRaw);

const ICONIC_RESERVOIR_RE =
  /barker|dillon|spinney|eleven\s*mile|taylor\s*park|blue\s*mesa|cheesman|gross|button\s*rock|horsetooth|granby|green\s*mountain|antero|ruedi|stagecoach|twin\s*lakes|turquoise|chatfield|cherry\s*creek|boyd|carter|vallecito|mc\s*phee|navajo|pueblo|wolford|williams\s*fork/i;

const MAJOR_RIVERS = [
  'South Platte River',
  'North Fork South Platte River',
  'Middle Fork South Platte River',
  'South Fork South Platte River',
  'Blue River',
  'Colorado River',
  'Eagle River',
  'Roaring Fork River',
  'Fryingpan River',
  'Crystal River',
  'Arkansas River',
  'Gunnison River',
  'East River',
  'Taylor River',
  'Slate River',
  'Rio Grande',
  'Conejos River',
  'Yampa River',
  'White River',
  'Cache la Poudre River',
  'Big Thompson River',
  'Saint Vrain Creek',
  'North Saint Vrain Creek',
  'South Saint Vrain Creek',
  'Boulder Creek',
  'Middle Boulder Creek',
  'South Boulder Creek',
  'Clear Creek',
  'Bear Creek',
] as const;

const MAJOR_RIVERS_SET = new Set<string>(MAJOR_RIVERS.map((n) => n.toLowerCase()));

const LOW_ZOOM_KEY_CREEKS_SET = new Set<string>([
  'boulder creek',
  'south boulder creek',
  'saint vrain creek',
  'clear creek',
]);

const TOPO_URL = 'https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png';
const TOPO_ATTR =
  'Map data: &copy; <a href="https://openstreetmap.org/copyright">OpenStreetMap</a>, SRTM | Style: &copy; <a href="https://opentopomap.org">OpenTopoMap</a>';

const STREET_URL = 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png';
const STREET_ATTR =
  '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';

const VIEWPORT_PAD_RATIO = 0.2;
const SMALL_LAKE_MIN_SQKM = 0.2;
const MAX_LAKES_PER_VIEWPORT = 900;

export function RiverMap({
  basemap,
  layers,
  darkMode,
  publicLandsData,
  lakesData,
  riversData,
  goldMedalData,
  gauges,
  gaugesLoading,
  waypoints,
  customLines,
  selectedFeature,
  dropPinMode,
  pendingPinCoords,
  drawLineMode,
  draftLinePoints,
  drawOfflinePolyMode,
  draftOfflinePolygon,
  savedOfflinePacks,
  showOfflineOutlines,
  userLocation,
  flyToRequest,
  onSelectFeature,
  onMapClickForPin,
  onAddDraftLinePoint,
  onAddOfflinePolyPoint,
  onViewportChange,
}: RiverMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const tileLayerRef = useRef<L.TileLayer | null>(null);

  const publicLandsRendererRef = useRef<L.Canvas | null>(null);
  const lakesRendererRef = useRef<L.Canvas | null>(null);
  const riversRendererRef = useRef<L.Canvas | null>(null);
  const goldMedalRendererRef = useRef<L.Canvas | null>(null);
  const customLinesRendererRef = useRef<L.Canvas | null>(null);

  const publicLandsGroupRef = useRef<L.LayerGroup | null>(null);
  const lakesGroupRef = useRef<L.LayerGroup | null>(null);
  const targetRiversGroupRef = useRef<L.LayerGroup | null>(null);
  const goldMedalGroupRef = useRef<L.LayerGroup | null>(null);
  const customLinesGroupRef = useRef<L.LayerGroup | null>(null);
  const draftLineGroupRef = useRef<L.LayerGroup | null>(null);
  const offlinePolyGroupRef = useRef<L.LayerGroup | null>(null);
  const gaugeGroupRef = useRef<L.LayerGroup | null>(null);
  const waypointGroupRef = useRef<L.LayerGroup | null>(null);
  const userLocGroupRef = useRef<L.LayerGroup | null>(null);
  const pendingGroupRef = useRef<L.LayerGroup | null>(null);

  const [viewport, setViewport] = useState<MapViewportInfo>({
    south: ALL_WATERSHEDS_BOUNDS[0][0],
    west: ALL_WATERSHEDS_BOUNDS[0][1],
    north: ALL_WATERSHEDS_BOUNDS[1][0],
    east: ALL_WATERSHEDS_BOUNDS[1][1],
    zoom: 9,
  });

  const dropPinModeRef = useRef(dropPinMode);
  const drawLineModeRef = useRef(drawLineMode);
  const drawOfflinePolyModeRef = useRef(drawOfflinePolyMode);
  const onSelectRef = useRef(onSelectFeature);
  const onDropClickRef = useRef(onMapClickForPin);
  const onAddDraftPointRef = useRef(onAddDraftLinePoint);
  const onAddOfflinePolyPointRef = useRef(onAddOfflinePolyPoint);
  const onViewportChangeRef = useRef(onViewportChange);

  useEffect(() => {
    dropPinModeRef.current = dropPinMode;
  }, [dropPinMode]);

  useEffect(() => {
    drawLineModeRef.current = drawLineMode;
  }, [drawLineMode]);

  useEffect(() => {
    drawOfflinePolyModeRef.current = drawOfflinePolyMode;
  }, [drawOfflinePolyMode]);

  useEffect(() => {
    onSelectRef.current = onSelectFeature;
  }, [onSelectFeature]);

  useEffect(() => {
    onDropClickRef.current = onMapClickForPin;
  }, [onMapClickForPin]);

  useEffect(() => {
    onAddDraftPointRef.current = onAddDraftLinePoint;
  }, [onAddDraftLinePoint]);

  useEffect(() => {
    onAddOfflinePolyPointRef.current = onAddOfflinePolyPoint;
  }, [onAddOfflinePolyPoint]);

  useEffect(() => {
    onViewportChangeRef.current = onViewportChange;
  }, [onViewportChange]);

  // Precompute spatial bounding boxes & strict MAJOR_RIVERS zoom buckets ONCE on load
  const indexedRivers = useMemo<{
    tier1: IndexedFeature[];
    tier2: IndexedFeature[];
    tier3: IndexedFeature[];
  }>(() => {
    const fc = riversData && riversData.features.length > 0 ? riversData : FALLBACK_RIVERS_FC;
    const tier1: IndexedFeature[] = [];
    const tier2: IndexedFeature[] = [];
    const tier3: IndexedFeature[] = [];
    for (const f of fc.features) {
      if (!hasValidGeometry(f as Feature<Geometry | null>)) continue;
      const valid = f as Feature<Geometry>;
      const bbox = computeGeometryBBox(valid.geometry);
      if (!bbox) continue;
      const name = String(valid.properties?.river_name ?? valid.properties?.NAME ?? '').trim();
      const lower = name.toLowerCase();
      const inMajor = MAJOR_RIVERS_SET.has(lower);
      const isTier1 = inMajor && (/\briver$/i.test(lower) || LOW_ZOOM_KEY_CREEKS_SET.has(lower));
      if (isTier1) {
        tier1.push({ feature: valid, bbox, isMajor: true, tier: 1, name });
      } else if (inMajor) {
        tier2.push({ feature: valid, bbox, isMajor: true, tier: 2, name });
      } else {
        tier3.push({ feature: valid, bbox, isMajor: false, tier: 3, name });
      }
    }
    return { tier1, tier2, tier3 };
  }, [riversData]);

  // Precompute bounding boxes for public lands ONCE for fast viewport culling
  const indexedPublicLands = useMemo<IndexedFeature[]>(() => {
    if (!publicLandsData || publicLandsData.features.length === 0) return [];
    const out: IndexedFeature[] = [];
    for (const f of publicLandsData.features) {
      if (!hasValidGeometry(f as Feature<Geometry | null>)) continue;
      const valid = f as Feature<Geometry>;
      const bbox = computeGeometryBBox(valid.geometry);
      if (!bbox) continue;
      const name = String(valid.properties?.NAME ?? valid.properties?.MGMT_DESCR ?? '').trim();
      out.push({ feature: valid, bbox, isMajor: true, name });
    }
    return out;
  }, [publicLandsData]);

  const indexedLakes = useMemo<{
    major: IndexedFeature[];
    small: IndexedFeature[];
  }>(() => {
    if (!lakesData || lakesData.features.length === 0) return { major: [], small: [] };
    const major: IndexedFeature[] = [];
    const small: IndexedFeature[] = [];
    for (const f of lakesData.features) {
      if (!hasValidGeometry(f as Feature<Geometry | null>)) continue;
      const valid = f as Feature<Geometry>;
      const bbox = computeGeometryBBox(valid.geometry);
      if (!bbox) continue;
      const props = (valid.properties ?? {}) as LakeProperties;
      const name = String(props.lake_name ?? '').trim();
      const area = typeof props.areasqkm === 'number' ? props.areasqkm : 0;
      const isMajor = area >= SMALL_LAKE_MIN_SQKM || ICONIC_RESERVOIR_RE.test(name);
      if (isMajor) {
        major.push({ feature: valid, bbox, isMajor: true, name });
      } else {
        small.push({ feature: valid, bbox, isMajor: false, name });
      }
    }
    return { major, small };
  }, [lakesData]);

  const selectedLakeName =
    selectedFeature?.type === 'lake'
      ? String(selectedFeature.properties.lake_name ?? '').toLowerCase()
      : null;

  const selectedRiverName =
    selectedFeature?.type === 'river' ? selectedFeature.riverName.toLowerCase() : null;

  const activeGoldMedalFc = useMemo<FeatureCollection>(() => {
    if (goldMedalData && goldMedalData.features.length > 0) return goldMedalData;
    return FALLBACK_GOLD_MEDAL_FC;
  }, [goldMedalData]);

  // Initialize Leaflet map once with preferCanvas: true and explicit z-ordered panes
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = L.map(containerRef.current, {
      preferCanvas: true,
      zoomControl: false,
      attributionControl: true,
      minZoom: 6,
      maxZoom: 18,
    });

    // Dedicated z-ordered panes so Public Lands < Lakes < Rivers < Gold Medal < Custom Lines
    const plPane = map.createPane('publicLandsPane');
    plPane.style.zIndex = '340';

    const lakesPane = map.createPane('lakesPane');
    lakesPane.style.zIndex = '360';

    const riversPane = map.createPane('targetRiversPane');
    riversPane.style.zIndex = '420';

    const gmPane = map.createPane('goldMedalPane');
    gmPane.style.zIndex = '440';

    const clPane = map.createPane('customLinesPane');
    clPane.style.zIndex = '460';

    publicLandsRendererRef.current = L.canvas({ padding: 0.4, pane: 'publicLandsPane' });
    lakesRendererRef.current = L.canvas({ padding: 0.4, pane: 'lakesPane', tolerance: 6 });
    // tolerance: 14 gives every river a wide 28px invisible mobile tap buffer at 60fps
    riversRendererRef.current = L.canvas({ padding: 0.5, pane: 'targetRiversPane', tolerance: 14 });
    goldMedalRendererRef.current = L.canvas({ padding: 0.5, pane: 'goldMedalPane', tolerance: 14 });
    customLinesRendererRef.current = L.canvas({ padding: 0.5, pane: 'customLinesPane', tolerance: 16 });

    L.control.zoom({ position: 'bottomleft' }).addTo(map);

    map.fitBounds(ALL_WATERSHEDS_BOUNDS, {
      paddingTopLeft: [28, 76],
      paddingBottomRight: [28, 86],
    });

    publicLandsGroupRef.current = L.layerGroup().addTo(map);
    lakesGroupRef.current = L.layerGroup().addTo(map);
    targetRiversGroupRef.current = L.layerGroup().addTo(map);
    goldMedalGroupRef.current = L.layerGroup().addTo(map);
    customLinesGroupRef.current = L.layerGroup().addTo(map);
    draftLineGroupRef.current = L.layerGroup().addTo(map);
    offlinePolyGroupRef.current = L.layerGroup().addTo(map);
    gaugeGroupRef.current = L.layerGroup().addTo(map);
    waypointGroupRef.current = L.layerGroup().addTo(map);
    userLocGroupRef.current = L.layerGroup().addTo(map);
    pendingGroupRef.current = L.layerGroup().addTo(map);

    const emitViewport = () => {
      const b = map.getBounds();
      const next: MapViewportInfo = {
        south: b.getSouth(),
        west: b.getWest(),
        north: b.getNorth(),
        east: b.getEast(),
        zoom: map.getZoom(),
      };
      setViewport(next);
      onViewportChangeRef.current?.(next);
    };

    emitViewport();
    map.on('moveend zoomend', emitViewport);

    map.on('click', (e: L.LeafletMouseEvent) => {
      if (drawOfflinePolyModeRef.current) {
        onAddOfflinePolyPointRef.current([e.latlng.lat, e.latlng.lng]);
        return;
      }
      if (drawLineModeRef.current) {
        onAddDraftPointRef.current([e.latlng.lat, e.latlng.lng]);
        return;
      }
      if (dropPinModeRef.current) {
        onDropClickRef.current({ lat: e.latlng.lat, lng: e.latlng.lng });
      }
    });

    mapRef.current = map;

    const handleResize = () => map.invalidateSize();
    window.addEventListener('resize', handleResize);

    return () => {
      window.removeEventListener('resize', handleResize);
      map.remove();
      mapRef.current = null;
    };
  }, []);

  // Swap basemap raster tiles cleanly
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (tileLayerRef.current) {
      map.removeLayer(tileLayerRef.current);
    }

    const isTopo = basemap === 'topo';
    const tileLayer = L.tileLayer(isTopo ? TOPO_URL : STREET_URL, {
      attribution: isTopo ? TOPO_ATTR : STREET_ATTR,
      maxZoom: isTopo ? 17 : 19,
      className: 'frflow-tile-layer',
    });

    tileLayer.addTo(map);
    tileLayer.bringToBack();
    tileLayerRef.current = tileLayer;
  }, [basemap]);

  // Toggle crosshair cursor styling during Drop Pin, Draw Line, or Offline Polygon mode
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    if (dropPinMode || drawLineMode || drawOfflinePolyMode) {
      el.classList.add('frflow-drop-mode');
    } else {
      el.classList.remove('frflow-drop-mode');
    }
  }, [dropPinMode, drawLineMode, drawOfflinePolyMode]);

  // Handle imperative flyTo / fitBounds requests
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !flyToRequest) return;

    const prefersReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (flyToRequest.bounds) {
      map.flyToBounds(flyToRequest.bounds, {
        paddingTopLeft: [32, 82],
        paddingBottomRight: [32, 92],
        duration: prefersReduced ? 0 : 0.7,
        maxZoom: 13,
      });
    } else if (flyToRequest.center) {
      map.flyTo(flyToRequest.center, flyToRequest.zoom ?? 13, {
        duration: prefersReduced ? 0 : 0.65,
      });
    }
  }, [flyToRequest]);

  // Helper to route feature clicks during pin/line/polygon drawing modes
  const handleInteractiveClick = (e: L.LeafletMouseEvent, selectAction: () => void) => {
    if (drawOfflinePolyModeRef.current) {
      L.DomEvent.stopPropagation(e);
      onAddOfflinePolyPointRef.current([e.latlng.lat, e.latlng.lng]);
      return;
    }
    if (drawLineModeRef.current) {
      L.DomEvent.stopPropagation(e);
      onAddDraftPointRef.current([e.latlng.lat, e.latlng.lng]);
      return;
    }
    if (dropPinModeRef.current) {
      L.DomEvent.stopPropagation(e);
      onDropClickRef.current({ lat: e.latlng.lat, lng: e.latlng.lng });
      return;
    }
    L.DomEvent.stopPropagation(e);
    selectAction();
  };

  // 1. PUBLIC LANDS LAYER (Canvas renderer + pad(0.2) viewport culling, underneath streams)
  useEffect(() => {
    const group = publicLandsGroupRef.current;
    const renderer = publicLandsRendererRef.current;
    const map = mapRef.current;
    if (!group || !renderer || !map) return;
    group.clearLayers();
    if (!layers.publicLands || indexedPublicLands.length === 0) return;

    const padded = map.getBounds().pad(VIEWPORT_PAD_RATIO);
    const s = padded.getSouth();
    const w = padded.getWest();
    const n = padded.getNorth();
    const e = padded.getEast();

    const visibleFeatures: Feature<Geometry>[] = [];
    for (const item of indexedPublicLands) {
      if (!bboxIntersects(item.bbox, s, w, n, e)) continue;
      visibleFeatures.push(item.feature);
    }

    if (visibleFeatures.length === 0) return;

    const fc: FeatureCollection = { type: 'FeatureCollection', features: visibleFeatures };
    const geoLayer = L.geoJSON(fc as GeoJsonObject, {
      pane: 'publicLandsPane',
      style: () => ({
        fillColor: LAYER_STYLE_META.publicLands.fill,
        fillOpacity: 0.16,
        color: LAYER_STYLE_META.publicLands.border,
        weight: 1,
        opacity: 0.72,
        renderer,
      }),
      onEachFeature: (feature, layer) => {
        const props = (feature.properties ?? {}) as PublicLandProperties;
        layer.on('click', (ev: L.LeafletMouseEvent) => {
          handleInteractiveClick(ev, () =>
            onSelectRef.current({
              type: 'public_land',
              properties: props,
              clickLatLng: [ev.latlng.lat, ev.latlng.lng],
            })
          );
        });
      },
    });

    geoLayer.addTo(group);
    geoLayer.bringToBack();
  }, [layers.publicLands, indexedPublicLands, viewport]);

  // 2. STATEWIDE LAKES & RESERVOIRS (pad(0.2) viewport culling; ponds < 0.2 sqkm hidden until zoom >= 11)
  useEffect(() => {
    const group = lakesGroupRef.current;
    const renderer = lakesRendererRef.current;
    const map = mapRef.current;
    if (!group || !renderer || !map) return;
    group.clearLayers();
    if (!layers.lakes || (indexedLakes.major.length === 0 && indexedLakes.small.length === 0)) {
      return;
    }

    const showSmallLakes = viewport.zoom >= 11;
    const padded = map.getBounds().pad(VIEWPORT_PAD_RATIO);
    const s = padded.getSouth();
    const w = padded.getWest();
    const n = padded.getNorth();
    const e = padded.getEast();

    const visibleFeatures: Feature<Geometry>[] = [];
    for (const item of indexedLakes.major) {
      if (!bboxIntersects(item.bbox, s, w, n, e)) continue;
      visibleFeatures.push(item.feature);
      if (visibleFeatures.length >= MAX_LAKES_PER_VIEWPORT) break;
    }
    if (showSmallLakes && visibleFeatures.length < MAX_LAKES_PER_VIEWPORT) {
      for (const item of indexedLakes.small) {
        if (!bboxIntersects(item.bbox, s, w, n, e)) continue;
        visibleFeatures.push(item.feature);
        if (visibleFeatures.length >= MAX_LAKES_PER_VIEWPORT) break;
      }
    }

    if (visibleFeatures.length === 0) return;

    const fc: FeatureCollection = { type: 'FeatureCollection', features: visibleFeatures };
    L.geoJSON(fc as GeoJsonObject, {
      pane: 'lakesPane',
      style: (feature) => {
        const name = String(feature?.properties?.lake_name ?? '').toLowerCase();
        const isSelected = selectedLakeName !== null && name !== '' && name === selectedLakeName;
        return {
          fillColor: LAYER_STYLE_META.lakes.fill,
          fillOpacity: isSelected ? 0.55 : 0.35,
          color: isSelected ? (darkMode ? '#ffffff' : '#0f172a') : LAYER_STYLE_META.lakes.border,
          weight: isSelected ? 2.5 : 1.5,
          opacity: 0.9,
          renderer,
        };
      },
      onEachFeature: (feature, layer) => {
        const props = (feature.properties ?? {}) as LakeProperties;
        const label = props.lake_name?.trim() || 'Alpine Lake / Pond';
        if (viewport.zoom >= 10) {
          layer.bindTooltip(escapeHtml(label), {
            sticky: true,
            direction: 'top',
            offset: [0, -6],
            className: 'frflow-tooltip',
          });
        }
        layer.on('click', (ev: L.LeafletMouseEvent) => {
          handleInteractiveClick(ev, () =>
            onSelectRef.current({
              type: 'lake',
              properties: props,
              clickLatLng: [ev.latlng.lat, ev.latlng.lng],
            })
          );
        });
      },
    }).addTo(group);
  }, [layers.lakes, indexedLakes, viewport, darkMode, selectedLakeName]);

  // 3. STATEWIDE RIVERS & CREEKS (Strict MAJOR_RIVERS whitelist below z12 + pad(0.2) viewport culling)
  useEffect(() => {
    const group = targetRiversGroupRef.current;
    const renderer = riversRendererRef.current;
    const map = mapRef.current;
    if (!group || !renderer || !map) return;
    group.clearLayers();
    if (!layers.targetRivers) return;

    const zoom = viewport.zoom;
    const showTier2 = zoom >= 10;
    const showTier3 = zoom >= 12;

    const padded = map.getBounds().pad(VIEWPORT_PAD_RATIO);
    const s = padded.getSouth();
    const w = padded.getWest();
    const n = padded.getNorth();
    const e = padded.getEast();

    const tier1Visible: Feature<Geometry>[] = [];
    const tier2Visible: Feature<Geometry>[] = [];
    const tier3Visible: Feature<Geometry>[] = [];
    const tierByFeature = new WeakMap<object, 1 | 2 | 3>();

    for (const item of indexedRivers.tier1) {
      if (!bboxIntersects(item.bbox, s, w, n, e)) continue;
      tier1Visible.push(item.feature);
      tierByFeature.set(item.feature, 1);
    }

    if (showTier2) {
      for (const item of indexedRivers.tier2) {
        if (!bboxIntersects(item.bbox, s, w, n, e)) continue;
        tier2Visible.push(item.feature);
        tierByFeature.set(item.feature, 2);
      }
    }

    if (showTier3) {
      for (const item of indexedRivers.tier3) {
        if (!bboxIntersects(item.bbox, s, w, n, e)) continue;
        tier3Visible.push(item.feature);
        tierByFeature.set(item.feature, 3);
      }
    }

    const visibleFeatures = [...tier3Visible, ...tier2Visible, ...tier1Visible];
    if (visibleFeatures.length === 0) return;

    const fc: FeatureCollection = { type: 'FeatureCollection', features: visibleFeatures };

    // Single high-speed Canvas layer with tolerance: 14 invisible tap buffer
    L.geoJSON(fc as GeoJsonObject, {
      pane: 'targetRiversPane',
      style: (feature) => {
        const rawName = String(feature?.properties?.river_name ?? '').trim();
        const isSelected = selectedRiverName !== null && rawName.toLowerCase() === selectedRiverName;
        const tier = feature ? tierByFeature.get(feature) ?? 3 : 3;
        return {
          color: isSelected
            ? darkMode
              ? '#7dd3fc'
              : '#0369a1'
            : darkMode
            ? LAYER_STYLE_META.targetRivers.strokeDark
            : LAYER_STYLE_META.targetRivers.stroke,
          weight: isSelected ? 6 : tier === 1 ? 3.5 : tier === 2 ? 3 : 2.25,
          opacity: isSelected ? 1 : tier === 1 ? 0.96 : tier === 2 ? 0.92 : 0.8,
          lineCap: 'round',
          lineJoin: 'round',
          renderer,
        };
      },
      onEachFeature: (feature, layer) => {
        const props = (feature.properties ?? {}) as Record<string, unknown>;
        const riverName = String(props.river_name ?? props.NAME ?? 'Colorado Stream').trim();
        const segment = typeof props.segment === 'string' ? props.segment : undefined;

        if (showTier2) {
          layer.bindTooltip(escapeHtml(riverName), {
            sticky: true,
            direction: 'top',
            offset: [0, -6],
            className: 'frflow-tooltip',
          });
        }

        layer.on('click', (ev: L.LeafletMouseEvent) => {
          handleInteractiveClick(ev, () =>
            onSelectRef.current({
              type: 'river',
              riverName,
              segment,
              properties: props,
              clickLatLng: [ev.latlng.lat, ev.latlng.lng],
            })
          );
        });
      },
    }).addTo(group);
  }, [layers.targetRivers, indexedRivers, viewport, darkMode, selectedRiverName]);

  // 4. GOLD MEDAL WATERS OVERLAY (Always on top of rivers in amber/gold #f59e0b, weight: 4.5)
  useEffect(() => {
    const group = goldMedalGroupRef.current;
    const renderer = goldMedalRendererRef.current;
    if (!group || !renderer) return;
    group.clearLayers();
    if (!layers.goldMedal || activeGoldMedalFc.features.length === 0) return;

    const selectedGmId =
      selectedFeature?.type === 'gold_medal' ? String(selectedFeature.id) : null;

    // Subtle high-contrast casing
    L.geoJSON(activeGoldMedalFc as GeoJsonObject, {
      pane: 'goldMedalPane',
      interactive: false,
      style: (feature) => {
        const fid = String(feature?.id ?? feature?.properties?.GlobalID ?? '');
        const isSelected = selectedGmId !== null && fid === selectedGmId;
        return {
          color: darkMode ? '#020617' : '#ffffff',
          weight: isSelected ? 11 : 7.5,
          opacity: 0.85,
          lineCap: 'round',
          lineJoin: 'round',
          renderer,
        };
      },
    }).addTo(group);

    // Highlighted amber/gold line (#f59e0b, weight: 4.5) with 14px Canvas tap tolerance
    L.geoJSON(activeGoldMedalFc as GeoJsonObject, {
      pane: 'goldMedalPane',
      style: (feature) => {
        const fid = String(feature?.id ?? feature?.properties?.GlobalID ?? '');
        const isSelected = selectedGmId !== null && fid === selectedGmId;
        return {
          color: darkMode ? LAYER_STYLE_META.goldMedal.strokeDark : LAYER_STYLE_META.goldMedal.stroke,
          weight: isSelected ? 7 : 4.5,
          opacity: 1,
          lineCap: 'round',
          lineJoin: 'round',
          renderer,
        };
      },
      onEachFeature: (feature, layer) => {
        const props = (feature.properties ?? {}) as GoldMedalProperties;
        const fid = feature.id ?? props.GlobalID ?? `${props.WATERNAME}-${props.Gold_Medal}`;
        const label = props.WATERNAME?.trim()
          ? `★ ${props.WATERNAME.trim()} (Gold Medal)`
          : 'Gold Medal Water';
        layer.bindTooltip(escapeHtml(label), {
          sticky: true,
          direction: 'top',
          offset: [0, -6],
          className: 'frflow-tooltip',
        });

        layer.on('click', (ev: L.LeafletMouseEvent) => {
          handleInteractiveClick(ev, () =>
            onSelectRef.current({
              type: 'gold_medal',
              id: fid,
              properties: props,
              clickLatLng: [ev.latlng.lat, ev.latlng.lng],
            })
          );
        });
      },
    }).addTo(group);
  }, [layers.goldMedal, activeGoldMedalFc, darkMode, selectedFeature]);

  // 5. CUSTOM DRAWN LINES ("MY BEATS & ACCESS LINES")
  useEffect(() => {
    const group = customLinesGroupRef.current;
    const renderer = customLinesRendererRef.current;
    if (!group || !renderer) return;
    group.clearLayers();
    if (!layers.customLines || customLines.length === 0) return;

    for (const line of customLines) {
      if (line.coordinates.length < 2) continue;
      const isSelected = selectedFeature?.type === 'custom_line' && selectedFeature.id === line.id;
      const meta = CUSTOM_LINE_META[line.category];
      const strokeColor = line.color || meta?.color || '#9333ea';

      // White/dark halo for daylight glare legibility
      L.polyline(line.coordinates, {
        pane: 'customLinesPane',
        interactive: false,
        color: darkMode ? '#020617' : '#ffffff',
        weight: isSelected ? 10 : 7.5,
        opacity: 0.9,
        lineCap: 'round',
        lineJoin: 'round',
        renderer,
      }).addTo(group);

      const poly = L.polyline(line.coordinates, {
        pane: 'customLinesPane',
        color: strokeColor,
        weight: isSelected ? 6 : 4,
        opacity: 1,
        dashArray: meta?.dashArray,
        lineCap: 'round',
        lineJoin: 'round',
        renderer,
      });

      poly.bindTooltip(
        escapeHtml(`${line.name} · ${line.lengthMiles.toFixed(2)} mi`),
        { sticky: true, direction: 'top', offset: [0, -6], className: 'frflow-tooltip' }
      );

      poly.on('click', (ev: L.LeafletMouseEvent) => {
        handleInteractiveClick(ev, () =>
          onSelectRef.current({ type: 'custom_line', id: line.id })
        );
      });

      poly.addTo(group);

      // Endpoints
      const start = line.coordinates[0];
      const end = line.coordinates[line.coordinates.length - 1];
      for (const pt of [start, end]) {
        L.circleMarker(pt, {
          pane: 'customLinesPane',
          radius: isSelected ? 6 : 4.5,
          color: '#ffffff',
          weight: 2,
          fillColor: strokeColor,
          fillOpacity: 1,
          interactive: false,
          renderer,
        }).addTo(group);
      }
    }
  }, [layers.customLines, customLines, darkMode, selectedFeature]);

  // Live Draft Line Preview while Drawing
  useEffect(() => {
    const group = draftLineGroupRef.current;
    if (!group) return;
    group.clearLayers();
    if (draftLinePoints.length === 0) return;

    if (draftLinePoints.length >= 2) {
      L.polyline(draftLinePoints, {
        pane: 'customLinesPane',
        color: '#ffffff',
        weight: 7,
        opacity: 0.9,
        interactive: false,
      }).addTo(group);

      L.polyline(draftLinePoints, {
        pane: 'customLinesPane',
        color: '#9333ea',
        weight: 4,
        dashArray: '8 6',
        opacity: 1,
        interactive: false,
      }).addTo(group);
    }

    draftLinePoints.forEach((pt, idx) => {
      L.circleMarker(pt, {
        pane: 'customLinesPane',
        radius: idx === draftLinePoints.length - 1 ? 7 : 5,
        color: '#ffffff',
        weight: 2.5,
        fillColor: '#9333ea',
        fillOpacity: 1,
        interactive: false,
      }).addTo(group);
    });
  }, [draftLinePoints]);

  // Gaia-style Offline Area Polygon Preview & Saved Pack Outlines
  useEffect(() => {
    const group = offlinePolyGroupRef.current;
    if (!group) return;
    group.clearLayers();

    if (showOfflineOutlines && savedOfflinePacks.length > 0) {
      for (const pack of savedOfflinePacks) {
        if (!pack.polygon || pack.polygon.length < 3) continue;
        L.polygon(pack.polygon, {
          pane: 'customLinesPane',
          color: darkMode ? '#2dd4bf' : '#0f766e',
          weight: 2,
          dashArray: '6 5',
          fillColor: '#0d9488',
          fillOpacity: 0.08,
          interactive: false,
        }).addTo(group);
      }
    }

    if (draftOfflinePolygon.length >= 3) {
      L.polygon(draftOfflinePolygon, {
        pane: 'customLinesPane',
        color: '#0d9488',
        weight: 3,
        dashArray: '8 6',
        fillColor: '#14b8a6',
        fillOpacity: 0.18,
        interactive: false,
      }).addTo(group);
    } else if (draftOfflinePolygon.length === 2) {
      L.polyline(draftOfflinePolygon, {
        pane: 'customLinesPane',
        color: '#0d9488',
        weight: 3,
        dashArray: '8 6',
        interactive: false,
      }).addTo(group);
    }

    draftOfflinePolygon.forEach((pt, idx) => {
      L.circleMarker(pt, {
        pane: 'customLinesPane',
        radius: idx === 0 ? 7 : 5.5,
        color: '#ffffff',
        weight: 2.5,
        fillColor: idx === 0 ? '#0f766e' : '#14b8a6',
        fillOpacity: 1,
        interactive: false,
      }).addTo(group);
    });
  }, [draftOfflinePolygon, savedOfflinePacks, showOfflineOutlines, darkMode]);

  // 6. INTERACTIVE PHYSICAL FLOWMETER PINS (11 live CO DWR + USGS sensors)
  useEffect(() => {
    const group = gaugeGroupRef.current;
    if (!group) return;
    group.clearLayers();
    if (!layers.gauges) return;

    for (const st of GAUGE_STATIONS) {
      const reading = gauges[st.siteId];
      const lat = reading?.lat ?? st.lat;
      const lng = reading?.lng ?? st.lng;
      const isSelected = selectedFeature?.type === 'gauge' && selectedFeature.id === st.siteId;

      const cfsLabel =
        reading?.cfs != null
          ? `${formatCfs(reading.cfs)} CFS`
          : gaugesLoading
          ? '··· CFS'
          : 'Ice / Seasonal';

      const subParts: string[] = [st.labelTag];
      if (reading?.waterTempF != null) subParts.push(`${reading.waterTempF.toFixed(0)}°F`);
      else if (reading?.cfs != null && reading.iceAffected) subParts.push('Ice');
      const subText = subParts.join(' · ');

      const trendGlyph =
        reading?.trend48h === 'Rising'
          ? '↗'
          : reading?.trend48h === 'Dropping'
          ? '↘'
          : '';
      const trendColor =
        reading?.trend48h === 'Rising'
          ? '#10b981'
          : reading?.trend48h === 'Dropping'
          ? '#f59e0b'
          : 'inherit';

      const sourcePrefix = (reading?.source ?? st.primarySource) === 'DWR' ? 'CO DWR' : 'USGS';
      const accentDot = (reading?.source ?? st.primarySource) === 'DWR' ? '#0284c7' : '#0d9488';

      const bg = isSelected ? '#0d9488' : darkMode ? '#0f172a' : '#ffffff';
      const fg = isSelected ? '#ffffff' : darkMode ? '#f8fafc' : '#0f172a';
      const subFg = isSelected ? 'rgba(255,255,255,0.88)' : darkMode ? '#94a3b8' : '#475569';
      const border = isSelected ? '#ffffff' : darkMode ? '#38bdf8' : '#0f172a';
      const shadow = isSelected
        ? '0 0 0 4px rgba(13,148,136,0.4), 0 4px 12px rgba(0,0,0,0.4)'
        : '0 3px 10px rgba(15,23,42,0.34)';

      const icon = L.divIcon({
        className: 'frflow-div-icon',
        iconSize: [130, 42],
        iconAnchor: [65, 21],
        html: `<div role="button" aria-label="${sourcePrefix} Flowmeter ${escapeHtml(st.shortName)}: ${escapeHtml(cfsLabel)}" style="display:flex;flex-direction:column;align-items:center;justify-content:center;width:130px;height:42px;">
          <div style="display:inline-flex;flex-direction:column;align-items:center;padding:3px 8px;border-radius:9px;background:${bg};color:${fg};border:2px solid ${border};font-family:'IBM Plex Mono',monospace;font-variant-numeric:tabular-nums;white-space:nowrap;box-shadow:${shadow};line-height:1.15;transition:transform 150ms ease;${isSelected ? 'transform:scale(1.08);' : ''}">
            <span style="display:inline-flex;align-items:center;gap:4px;font-size:11px;font-weight:700;">
              <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="${isSelected ? '#ffffff' : accentDot}" stroke-width="2.7" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink:0;"><path d="M2 12c2-2 4-2 6 0s4 2 6 0 4-2 6 0"/><path d="M2 17c2-2 4-2 6 0s4 2 6 0 4-2 6 0"/></svg>
              ${escapeHtml(cfsLabel)}${trendGlyph ? `<span style="color:${isSelected ? '#fff' : trendColor};font-size:10px;margin-left:1px;">${trendGlyph}</span>` : ''}
            </span>
            <span style="font-size:9px;font-weight:600;color:${subFg};">${escapeHtml(subText)}</span>
          </div>
        </div>`,
      });

      const marker = L.marker([lat, lng], { icon, zIndexOffset: isSelected ? 520 : 260 });
      marker.on('click', (ev) => {
        handleInteractiveClick(ev, () =>
          onSelectRef.current({ type: 'gauge', id: st.siteId })
        );
      });
      marker.addTo(group);
    }
  }, [layers.gauges, gauges, gaugesLoading, darkMode, selectedFeature]);

  // 7. SMART SPOT PINS WITH COMPACT LIVE ESTIMATED CFS PILL LABELS
  useEffect(() => {
    const group = waypointGroupRef.current;
    if (!group) return;
    group.clearLayers();
    if (!layers.privatePins) return;

    for (const wp of waypoints) {
      const cat = normalizeWaypointCategory(wp.category);
      const style = WAYPOINT_CATEGORY_META[cat] ?? WAYPOINT_CATEGORY_META['Honey Hole'];
      const isSelected = selectedFeature?.type === 'waypoint' && selectedFeature.id === wp.id;

      const displayCfs = wp.liveCfs ?? wp.snapshot?.cfs ?? null;
      const cfsPillHtml =
        displayCfs != null
          ? `<div style="margin-top:2px;padding:1px 6px;border-radius:9999px;background:${darkMode ? 'rgba(15,23,42,0.95)' : 'rgba(255,255,255,0.96)'};color:${darkMode ? '#f8fafc' : '#0f172a'};border:1.5px solid ${style.bg};font-family:'IBM Plex Mono',monospace;font-size:9px;font-weight:700;font-variant-numeric:tabular-nums;white-space:nowrap;box-shadow:0 2px 5px rgba(0,0,0,0.28);">~${escapeHtml(formatCfs(displayCfs))} CFS</div>`
          : '';

      const icon = L.divIcon({
        className: 'frflow-div-icon',
        iconSize: [86, 56],
        iconAnchor: [43, 35],
        html: `<div role="button" aria-label="Spot pin: ${escapeHtml(wp.title)}" style="display:flex;flex-direction:column;align-items:center;width:86px;height:56px;${isSelected ? 'transform:scale(1.12);' : ''}transition:transform 150ms ease;">
          <div style="position:relative;width:30px;height:36px;display:flex;align-items:flex-start;justify-content:center;">
            <div style="width:27px;height:27px;border-radius:9999px;background:${style.bg};border:2.5px solid #ffffff;color:#ffffff;font-weight:800;font-size:12px;display:flex;align-items:center;justify-content:center;box-shadow:${isSelected ? '0 0 0 4px rgba(13,148,136,0.45), 0 4px 10px rgba(0,0,0,0.45)' : '0 3px 8px rgba(0,0,0,0.4)'};">${escapeHtml(style.glyph)}</div>
            <div style="position:absolute;bottom:1px;left:50%;transform:translateX(-50%);width:0;height:0;border-left:5.5px solid transparent;border-right:5.5px solid transparent;border-top:9px solid ${style.bg};filter:drop-shadow(0 2px 2px rgba(0,0,0,0.3));"></div>
          </div>
          ${cfsPillHtml}
        </div>`,
      });

      const marker = L.marker([wp.lat, wp.lng], { icon, zIndexOffset: isSelected ? 580 : 340 });
      marker.on('click', (ev) => {
        handleInteractiveClick(ev, () =>
          onSelectRef.current({ type: 'waypoint', id: wp.id })
        );
      });
      marker.addTo(group);
    }
  }, [layers.privatePins, waypoints, darkMode, selectedFeature]);

  // Pending Pin Marker while editing new waypoint
  useEffect(() => {
    const group = pendingGroupRef.current;
    if (!group) return;
    group.clearLayers();
    if (!pendingPinCoords) return;

    const icon = L.divIcon({
      className: 'frflow-div-icon',
      iconSize: [36, 36],
      iconAnchor: [18, 18],
      html: `<div style="width:36px;height:36px;border-radius:9999px;background:rgba(13,148,136,0.22);border:2.5px dashed #0d9488;display:flex;align-items:center;justify-content:center;">
        <div style="width:12px;height:12px;border-radius:9999px;background:#0d9488;border:2px solid #ffffff;"></div>
      </div>`,
    });

    L.marker([pendingPinCoords.lat, pendingPinCoords.lng], {
      icon,
      interactive: false,
      zIndexOffset: 600,
    }).addTo(group);
  }, [pendingPinCoords]);

  // GPS User Location indicator
  useEffect(() => {
    const group = userLocGroupRef.current;
    if (!group) return;
    group.clearLayers();
    if (!userLocation) return;

    L.circle([userLocation.lat, userLocation.lng], {
      radius: Math.min(Math.max(userLocation.accuracy, 25), 1200),
      color: '#2563eb',
      fillColor: '#3b82f6',
      fillOpacity: 0.14,
      weight: 1.5,
      interactive: false,
    }).addTo(group);

    L.circleMarker([userLocation.lat, userLocation.lng], {
      radius: 8,
      color: '#ffffff',
      weight: 3,
      fillColor: '#2563eb',
      fillOpacity: 1,
      interactive: false,
    }).addTo(group);
  }, [userLocation]);

  return (
    <div
      ref={containerRef}
      className="h-full w-full z-0"
      aria-label="Interactive statewide Colorado fly fishing GIS map"
    />
  );
}
