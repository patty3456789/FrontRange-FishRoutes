export type BasemapType = 'topo' | 'street';

export type SeasonKey = 'winter' | 'spring' | 'runoff' | 'summer' | 'fall';

export type WaypointCategory =
  | 'Parking Pullout'
  | 'Honey Hole'
  | 'Wade Access'
  | 'Camp Spot'
  | 'Hazard';

export type CustomLineCategory =
  | 'Favorite Beat'
  | 'Hike-In Trail'
  | 'Private / No-Trespass Boundary';

export type FlowTrend = 'Rising' | 'Steady' | 'Dropping' | null;

export interface HatchEntry {
  insect: string;
  timeWindow: string;
  patterns: string[];
  sizes: string;
}

export interface RiverProfile {
  riverName: string;
  shortLabel: string;
  gaugeSiteIds: string[];
  elevationRangeFt: string;
  accessSummary: string;
  regulationsSummary: string;
  species: string[];
  wadingNotes: string;
  hatches: Record<SeasonKey, HatchEntry[]>;
}

export type GaugeDataSource = 'USGS' | 'DWR';

export type GaugeReadingStatus = 'live' | 'ice_seasonal' | 'not_reported';

export interface GaugeStationMeta {
  siteId: string;
  primarySource: GaugeDataSource;
  dwrAbbrev?: string;
  dwrAliasAbbrevs?: string[];
  usgsCompanionId?: string;
  shortName: string;
  fullName: string;
  riverName: string;
  labelTag: string;
  lat: number;
  lng: number;
  elevationFt: number;
  optimalMinCfs: number;
  optimalMaxCfs: number;
}

export interface WatershedOption {
  id: string;
  label: string;
  subtitle: string;
  /** [[south, west], [north, east]] for overview fitBounds */
  bounds?: [[number, number], [number, number]];
  /** [lat, lng] for smooth flyTo */
  center?: [number, number];
  zoom?: number;
}

export interface FlowPoint {
  time: string;
  cfs: number;
}

export interface UsgsGaugeReading {
  siteId: string;
  siteName: string;
  source: GaugeDataSource;
  sourceLabel: string;
  moreInfoUrl: string;
  lat: number;
  lng: number;
  cfs: number | null;
  cfsStatus: GaugeReadingStatus;
  iceAffected: boolean;
  flagNote?: string | null;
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
  fetchedAt: string;
  isCached: boolean;
}

export interface NearbyGaugeResult {
  id: string;
  name: string;
  source: GaugeDataSource;
  sourceLabel: string;
  cfs: number | null;
  cfsStatus: GaugeReadingStatus;
  iceAffected: boolean;
  gageHeightFt: number | null;
  waterTempF: number | null;
  timestamp: string | null;
  distanceMiles: number;
  lat: number;
  lng: number;
  moreInfoUrl: string;
  trend48h: FlowTrend;
}

export interface WeatherReading {
  lat: number;
  lng: number;
  tempF: number;
  windSpeedMph: number;
  windDirectionDeg: number;
  windCardinal: string;
  pressureHpa: number;
  pressureInHg: number;
  weatherCode: number;
  conditionLabel: string;
  fetchedAt: string;
  isCached: boolean;
}

export interface WaypointSnapshot {
  nearestSiteId: string;
  nearestRiverName: string;
  nearestSource?: GaugeDataSource;
  distanceMiles: number;
  cfs: number | null;
  gageHeightFt: number | null;
  waterTempF: number | null;
  airTempF: number | null;
  windSpeedMph: number | null;
  windCardinal: string | null;
  pressureInHg: number | null;
  conditionLabel: string | null;
  capturedAt: string;
}

export interface PrivateWaypoint {
  id: string;
  title: string;
  category: WaypointCategory;
  lat: number;
  lng: number;
  notes: string;
  createdAt: string;
  updatedAt: string;
  snapshot: WaypointSnapshot | null;
  liveCfs?: number | null;
  liveCfsUpdatedAt?: string | null;
  liveGaugeId?: string | null;
  liveGaugeName?: string | null;
  liveGaugeSource?: GaugeDataSource | null;
  liveDistanceMiles?: number | null;
  liveIceAffected?: boolean;
}

export interface CustomDrawnLine {
  id: string;
  name: string;
  category: CustomLineCategory;
  color: string;
  notes: string;
  /** Array of [lat, lng] coordinates */
  coordinates: [number, number][];
  lengthMiles: number;
  createdAt: string;
  updatedAt: string;
}

export interface GoldMedalProperties {
  WATERNAME?: string;
  Gold_Medal?: string;
  INPUT_DATE?: string | number | null;
  EDIT_DATE?: string | number | null;
  Shape__Length?: number;
  GlobalID?: string;
  [key: string]: unknown;
}

export interface PublicLandProperties {
  NAME?: string;
  MGMT_DESCR?: string;
  MANAGER?: string;
  MANAGER_DE?: string;
  PUBLIC_ACC?: string;
  [key: string]: unknown;
}

export interface LakeProperties {
  lake_name?: string;
  areasqkm?: number | null;
  elevation?: number | null;
  [key: string]: unknown;
}

export interface LayerVisibility {
  publicLands: boolean;
  targetRivers: boolean;
  lakes: boolean;
  goldMedal: boolean;
  gauges: boolean;
  customLines: boolean;
  privatePins: boolean;
}

export type SelectedFeature =
  | {
      type: 'river';
      riverName: string;
      segment?: string;
      properties?: Record<string, unknown>;
      clickLatLng: [number, number];
    }
  | {
      type: 'lake';
      properties: LakeProperties;
      clickLatLng: [number, number];
    }
  | {
      type: 'gold_medal';
      id: string | number;
      properties: GoldMedalProperties;
      clickLatLng: [number, number];
    }
  | {
      type: 'public_land';
      properties: PublicLandProperties;
      clickLatLng: [number, number];
    }
  | { type: 'gauge'; id: string }
  | { type: 'waypoint'; id: string }
  | { type: 'custom_line'; id: string };

export interface SearchIndexItem {
  id: string;
  name: string;
  kind: 'river' | 'lake' | 'gold_medal' | 'gauge';
  center: [number, number];
  zoom: number;
  subtitle?: string;
}

export interface MapViewportInfo {
  south: number;
  west: number;
  north: number;
  east: number;
  zoom: number;
}

export interface OfflineSnapshotMeta {
  savedAt: string;
  tileCount: number;
  failedTileCount: number;
  zoomRange: string;
  basemap: BasemapType;
  gaugeCount: number;
  dataLayersCached: number;
}

export interface OfflineAreaPack {
  id: string;
  name: string;
  /** Polygon vertices as [lat, lng] */
  polygon: [number, number][];
  basemap: BasemapType;
  minZoom: number;
  maxZoom: number;
  tileCount: number;
  failedTileCount: number;
  estimatedMb: number;
  savedAt: string;
  gaugeCount: number;
  dataLayersCached: number;
  tileUrls: string[];
}

export interface ToastMessage {
  id: string;
  text: string;
  tone: 'neutral' | 'success' | 'warning' | 'error';
}
