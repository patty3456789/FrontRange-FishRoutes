import type {
  CustomLineCategory,
  GaugeStationMeta,
  RiverProfile,
  SeasonKey,
  WatershedOption,
  WaypointCategory,
} from '../types';

export const USGS_SITE_IDS = [
  '06727000', // Boulder Creek near Orodell
  '06730200', // Boulder Creek at 75th St
  '06729500', // South Boulder Creek near Eldorado Springs
  '06724000', // St. Vrain Creek at Lyons
  '06696000', // South Platte near Lake George
  '06695000', // South Platte above Eleven Mile / Hartsel
  '06701500', // South Platte below Cheesman
  '09050700', // Blue River below Dillon Reservoir
  '06719505', // Clear Creek at Golden
  '09112500', // East River at Almont (Crested Butte)
  '09109000', // Taylor River below Taylor Park Reservoir
] as const;

// Colorado DWR (CDSS) telemetry station abbreviations.
// Includes requested aliases (PLASPIOC, BOCELDCO) alongside active CDSS codes
// (PLAHARCO = Dream Stream / USGS 06695000, PLAGEOCO = Lake George / USGS 06696000,
// BOCELSCO = South Boulder Creek near Eldorado Springs).
export const DWR_STATION_ABBREVS = [
  'PLACHECO',
  'PLASPIOC',
  'PLAHARCO',
  'PLAGEOCO',
  'BOCOROCO',
  'BOCELDCO',
  'BOCELSCO',
  'SVCLYOCO',
] as const;

export const LAYER_STYLE_META = {
  targetRivers: {
    label: 'Rivers & Creeks',
    shortLabel: 'Rivers',
    stroke: '#0284c7',
    strokeDark: '#38bdf8',
    swatchClass: 'bg-sky-600 dark:bg-sky-400',
  },
  lakes: {
    label: 'Lakes & Reservoirs',
    shortLabel: 'Lakes',
    fill: '#0ea5e9',
    border: '#0284c7',
    swatchClass: 'bg-sky-500/45 border border-sky-600',
  },
  goldMedal: {
    label: 'Gold Medal Waters',
    shortLabel: 'Gold Medal',
    stroke: '#f59e0b',
    strokeDark: '#fbbf24',
    swatchClass: 'bg-amber-500',
  },
  publicLands: {
    label: 'Public Lands',
    shortLabel: 'Public Lands',
    fill: '#16a34a',
    border: '#15803d',
    swatchClass: 'bg-green-600/35 border border-green-700',
  },
} as const;

export const CUSTOM_LINE_META: Record<
  CustomLineCategory,
  { color: string; shortLabel: string; description: string; dashArray?: string }
> = {
  'Favorite Beat': {
    color: '#9333ea',
    shortLabel: 'Favorite Beat',
    description: 'Productive stretch, nymphing lane, or drift',
  },
  'Hike-In Trail': {
    color: '#ea580c',
    shortLabel: 'Hike-In Trail',
    description: 'Walk-in path, canyon rim drop, or portage',
    dashArray: '8 6',
  },
  'Private / No-Trespass Boundary': {
    color: '#dc2626',
    shortLabel: 'No-Trespass',
    description: 'Fence line, private water, or closure marker',
    dashArray: '4 6',
  },
};

export const WAYPOINT_CATEGORY_META: Record<
  WaypointCategory,
  { bg: string; glyph: string }
> = {
  'Parking Pullout': { bg: '#0f172a', glyph: 'P' },
  'Honey Hole': { bg: '#0d9488', glyph: '★' },
  'Wade Access': { bg: '#0284c7', glyph: 'W' },
  'Camp Spot': { bg: '#15803d', glyph: 'C' },
  Hazard: { bg: '#dc2626', glyph: '!' },
};

export const WAYPOINT_CATEGORIES: WaypointCategory[] = [
  'Parking Pullout',
  'Honey Hole',
  'Wade Access',
  'Camp Spot',
  'Hazard',
];

export function normalizeWaypointCategory(raw: unknown): WaypointCategory {
  if (typeof raw !== 'string') return 'Honey Hole';
  const trimmed = raw.trim();
  if (trimmed === 'Parking' || trimmed === 'Parking Pullout') return 'Parking Pullout';
  if (trimmed === 'Good Run' || trimmed === 'Honey Hole') return 'Honey Hole';
  if (trimmed === 'Wade Access') return 'Wade Access';
  if (trimmed === 'Camp Spot') return 'Camp Spot';
  if (trimmed === 'Hazard') return 'Hazard';
  return 'Honey Hole';
}

export const GAUGE_STATIONS: GaugeStationMeta[] = [
  {
    siteId: 'BOCOROCO',
    primarySource: 'DWR',
    dwrAbbrev: 'BOCOROCO',
    usgsCompanionId: '06727000',
    shortName: 'Boulder Creek at Orodell',
    fullName: 'Boulder Creek near Orodell, CO',
    riverName: 'Boulder Creek',
    labelTag: 'Orodell',
    lat: 40.006534,
    lng: -105.330525,
    elevationFt: 5820,
    optimalMinCfs: 35,
    optimalMaxCfs: 160,
  },
  {
    siteId: '06730200',
    primarySource: 'USGS',
    usgsCompanionId: '06730200',
    shortName: 'Boulder Creek at 75th St',
    fullName: 'Boulder Creek at North 75th St. near Boulder, CO',
    riverName: 'Boulder Creek',
    labelTag: '75th St',
    lat: 40.051667,
    lng: -105.178333,
    elevationFt: 5115,
    optimalMinCfs: 30,
    optimalMaxCfs: 180,
  },
  {
    siteId: 'BOCELSCO',
    primarySource: 'DWR',
    dwrAbbrev: 'BOCELSCO',
    dwrAliasAbbrevs: ['BOCELDCO'],
    usgsCompanionId: '06729500',
    shortName: 'South Boulder Creek near Eldorado',
    fullName: 'South Boulder Creek near Eldorado Springs, CO',
    riverName: 'South Boulder Creek',
    labelTag: 'Eldorado',
    lat: 39.931597,
    lng: -105.30499,
    elevationFt: 6080,
    optimalMinCfs: 30,
    optimalMaxCfs: 140,
  },
  {
    siteId: 'SVCLYOCO',
    primarySource: 'DWR',
    dwrAbbrev: 'SVCLYOCO',
    usgsCompanionId: '06724000',
    shortName: 'St. Vrain Creek at Lyons',
    fullName: 'Saint Vrain Creek at Lyons, CO',
    riverName: 'Saint Vrain Creek',
    labelTag: 'Lyons',
    lat: 40.218043,
    lng: -105.260001,
    elevationFt: 5292,
    optimalMinCfs: 45,
    optimalMaxCfs: 220,
  },
  {
    siteId: '06719505',
    primarySource: 'USGS',
    usgsCompanionId: '06719505',
    shortName: 'Clear Creek at Golden',
    fullName: 'Clear Creek at Golden, CO',
    riverName: 'Clear Creek',
    labelTag: 'Golden',
    lat: 39.753056,
    lng: -105.234722,
    elevationFt: 5695,
    optimalMinCfs: 45,
    optimalMaxCfs: 250,
  },
  {
    siteId: 'PLAHARCO',
    primarySource: 'DWR',
    dwrAbbrev: 'PLAHARCO',
    dwrAliasAbbrevs: ['PLASPIOC'],
    usgsCompanionId: '06695000',
    shortName: 'Dream Stream (Below Spinney)',
    fullName: 'South Platte River above Eleven Mile Reservoir (Hartsel), CO',
    riverName: 'South Platte River',
    labelTag: 'Dream Stream',
    lat: 38.967805,
    lng: -105.581544,
    elevationFt: 8598,
    optimalMinCfs: 80,
    optimalMaxCfs: 260,
  },
  {
    siteId: 'PLAGEOCO',
    primarySource: 'DWR',
    dwrAbbrev: 'PLAGEOCO',
    usgsCompanionId: '06696000',
    shortName: 'Eleven Mile Canyon / Lake George',
    fullName: 'South Platte River near Lake George, CO',
    riverName: 'South Platte River',
    labelTag: 'Lake George',
    lat: 38.905278,
    lng: -105.473338,
    elevationFt: 8425,
    optimalMinCfs: 80,
    optimalMaxCfs: 260,
  },
  {
    siteId: 'PLACHECO',
    primarySource: 'DWR',
    dwrAbbrev: 'PLACHECO',
    usgsCompanionId: '06701500',
    shortName: 'Below Cheesman / Deckers',
    fullName: 'South Platte River below Cheesman Reservoir, CO',
    riverName: 'South Platte River',
    labelTag: 'Cheesman',
    lat: 39.209275,
    lng: -105.268136,
    elevationFt: 6600,
    optimalMinCfs: 100,
    optimalMaxCfs: 360,
  },
  {
    siteId: '09050700',
    primarySource: 'USGS',
    usgsCompanionId: '09050700',
    shortName: 'Blue River below Dillon Reservoir',
    fullName: 'Blue River below Dillon, CO',
    riverName: 'Blue River',
    labelTag: 'Below Dillon',
    lat: 39.625556,
    lng: -106.065833,
    elevationFt: 8760,
    optimalMinCfs: 60,
    optimalMaxCfs: 300,
  },
  {
    siteId: '09112500',
    primarySource: 'USGS',
    usgsCompanionId: '09112500',
    shortName: 'East River at Almont',
    fullName: 'East River at Almont, CO',
    riverName: 'East River',
    labelTag: 'East R.',
    lat: 38.664444,
    lng: -106.8475,
    elevationFt: 8006,
    optimalMinCfs: 70,
    optimalMaxCfs: 420,
  },
  {
    siteId: '09109000',
    primarySource: 'USGS',
    usgsCompanionId: '09109000',
    shortName: 'Taylor River below Taylor Park',
    fullName: 'Taylor River below Taylor Park Reservoir, CO',
    riverName: 'Taylor River',
    labelTag: 'Taylor R.',
    lat: 38.818333,
    lng: -106.608889,
    elevationFt: 9170,
    optimalMinCfs: 90,
    optimalMaxCfs: 350,
  },
];

export const ALL_WATERSHEDS_BOUNDS: [[number, number], [number, number]] = [
  [38.55, -107.05],
  [40.32, -105.08],
];

export const STATEWIDE_COLORADO_BOUNDS: [[number, number], [number, number]] = [
  [36.98, -109.05],
  [41.0, -102.05],
];

export const WATERSHED_OPTIONS: WatershedOption[] = [
  {
    id: 'all',
    label: 'Front Range to Gunnison',
    subtitle: 'Core watersheds · 11 live gauges',
    bounds: ALL_WATERSHEDS_BOUNDS,
  },
  {
    id: 'statewide',
    label: 'All Colorado (Statewide)',
    subtitle: '5,095 rivers · 7,390 lakes',
    bounds: STATEWIDE_COLORADO_BOUNDS,
  },
  {
    id: 'boulder-creek',
    label: 'Boulder Creek',
    subtitle: 'DWR BOCOROCO · USGS 06730200',
    center: [40.015, -105.27],
    zoom: 12,
  },
  {
    id: 'south-boulder-creek',
    label: 'South Boulder Creek',
    subtitle: 'Eldorado · DWR BOCELSCO',
    center: [39.932, -105.295],
    zoom: 13,
  },
  {
    id: 'saint-vrain-creek',
    label: 'St. Vrain Creek',
    subtitle: 'Lyons · DWR SVCLYOCO',
    center: [40.218, -105.265],
    zoom: 13,
  },
  {
    id: 'barker-reservoir',
    label: 'Barker Reservoir',
    subtitle: 'Nederland · 8,186 ft',
    center: [39.9655, -105.489],
    zoom: 14,
  },
  {
    id: 'dream-stream',
    label: 'Dream Stream',
    subtitle: 'Spinney–Eleven Mile · DWR PLAHARCO',
    center: [38.969, -105.605],
    zoom: 13,
  },
  {
    id: 'deckers',
    label: 'South Platte (Deckers)',
    subtitle: 'Gold Medal · DWR PLACHECO',
    center: [39.255, -105.227],
    zoom: 13,
  },
  {
    id: 'blue-river',
    label: 'Blue River (Silverthorne)',
    subtitle: 'Gold Medal · USGS 09050700',
    center: [39.635, -106.075],
    zoom: 13,
  },
  {
    id: 'crested-butte',
    label: 'Crested Butte (East River)',
    subtitle: 'USGS 09112500 · Almont',
    center: [38.79, -106.89],
    zoom: 11,
  },
  {
    id: 'taylor-river',
    label: 'Taylor River (Almont)',
    subtitle: 'Tailwater · USGS 09109000',
    center: [38.76, -106.71],
    zoom: 11,
  },
];

export const RIVER_PROFILES: RiverProfile[] = [
  {
    riverName: 'Boulder Creek',
    shortLabel: 'Boulder Creek',
    gaugeSiteIds: ['BOCOROCO', '06730200'],
    elevationRangeFt: '5,100 – 8,200 ft',
    accessSummary:
      'Public corridor via CO-119 canyon pullouts, Boulder Canyon Trail, and City of Boulder Open Space from Eben G. Fine Park eastward. Respect private residential parcels near Fourmile Canyon.',
    regulationsSummary:
      'Artificial flies and lures only with mandatory catch-and-release from the upper end of Eisele / Boulder Falls to the west boundary of Boulder (check posted CPW signs for exact mileposts).',
    species: ['Brown Trout', 'Rainbow Trout'],
    wadingNotes:
      'High-gradient granite pocket water in the canyon shifting to gentler park riffles in town. Felt or studded rubber recommended; wet wading viable mid-July through August.',
    hatches: {
      winter: [
        { insect: 'Midges', timeWindow: '11:00 AM – 2:30 PM', patterns: ['Zebra Midge', 'Black Beauty', 'Griffith’s Gnat'], sizes: '#20–24' },
        { insect: 'Winter Stones', timeWindow: '12:00 PM – 3:00 PM', patterns: ['Little Black Stone', 'Pat’s Rubber Legs (olive/black)'], sizes: '#16–18' },
      ],
      spring: [
        { insect: 'Blue-Winged Olives (BWO)', timeWindow: '12:30 PM – 3:30 PM', patterns: ['Barr’s Emerger', 'RS2 Gray', 'Parachute BWO'], sizes: '#18–22' },
        { insect: 'Midges', timeWindow: '10:00 AM – 1:00 PM', patterns: ['Top Secret Midge', 'Matt’s Midge'], sizes: '#20–22' },
      ],
      runoff: [
        { insect: 'Attractor & Worms', timeWindow: 'All day (soft edges)', patterns: ['San Juan Worm', 'Tungsten Perdigon', 'Mini Leech'], sizes: '#12–16' },
        { insect: 'Golden Stoneflies', timeWindow: 'Late June mornings', patterns: ['Twenty Incher', 'Chubby Chernobyl (gold)'], sizes: '#10–14' },
      ],
      summer: [
        { insect: 'Yellow Sallies & Caddis', timeWindow: '9:00 AM – 12:00 PM / Dusk', patterns: ['Elk Hair Caddis', 'Stimulator (yellow)', 'X-Caddis'], sizes: '#14–18' },
        { insect: 'PMDs & Terrestrials', timeWindow: '11:00 AM – 4:00 PM', patterns: ['Parachute Adams', 'Foam Ant', 'Hopper (tan)'], sizes: '#12–18' },
      ],
      fall: [
        { insect: 'Blue-Winged Olives (BWO)', timeWindow: '1:00 PM – 4:00 PM (overcast)', patterns: ['Sparkle Dun BWO', 'Juju Baetis', 'Pheasant Tail'], sizes: '#18–22' },
        { insect: 'Midges & Streamers', timeWindow: 'Morning / Late afternoon', patterns: ['Zebra Midge', 'Thin Mint', 'Sculpzilla'], sizes: '#8–10 / #20' },
      ],
    },
  },
  {
    riverName: 'South Boulder Creek',
    shortLabel: 'South Boulder Creek',
    gaugeSiteIds: ['BOCELSCO'],
    elevationRangeFt: '5,400 – 7,300 ft',
    accessSummary:
      'Public access via Gross Reservoir tailwater (USFS/Denver Water), Walker Ranch Open Space (steep hike-in), Eldorado Canyon State Park (parks pass required), and Boulder OSMP trails downstream.',
    regulationsSummary:
      'Artificial flies and lures only; all trout must be returned to the water immediately from Gross Reservoir dam downstream to South Boulder Road (verify seasonal closures at trailheads).',
    species: ['Rainbow Trout', 'Brown Trout', 'Brook Trout (upper)'],
    wadingNotes:
      'Technical tailwater glides below Gross Dam transitioning to steep boulder plunge pools through Walker Ranch and Eldorado Canyon. Watch for abrupt trans-basin diversion flow changes.',
    hatches: {
      winter: [{ insect: 'Midges', timeWindow: '11:00 AM – 2:30 PM', patterns: ['Black Beauty', 'Top Secret Midge', 'Zebra Midge'], sizes: '#20–24' }],
      spring: [{ insect: 'Blue-Winged Olives (BWO)', timeWindow: '12:00 PM – 3:30 PM', patterns: ['RS2 Gray', 'Juju Baetis', 'Parachute BWO'], sizes: '#18–22' }],
      runoff: [{ insect: 'Stoneflies & Worms', timeWindow: 'Soft pocket seams', patterns: ['Pat’s Rubber Legs', 'San Juan Worm', 'Frenchie'], sizes: '#12–16' }],
      summer: [
        { insect: 'PMDs, Caddis & Green Drakes', timeWindow: '9:00 AM – 2:00 PM', patterns: ['Split Case PMD', 'Elk Hair Caddis', 'Parachute Adams'], sizes: '#14–18' },
        { insect: 'Terrestrials', timeWindow: 'Afternoon banks', patterns: ['Foam Beetle', 'Cinnamon Ant', 'Mini Hopper'], sizes: '#14–18' },
      ],
      fall: [{ insect: 'Fall Baetis & Midges', timeWindow: '12:30 PM – 3:30 PM', patterns: ['Barr’s Emerger', 'WD-40', 'Sparkle Dun BWO'], sizes: '#18–22' }],
    },
  },
  {
    riverName: 'Saint Vrain Creek',
    shortLabel: 'St. Vrain Creek',
    gaugeSiteIds: ['SVCLYOCO'],
    elevationRangeFt: '5,100 – 7,600 ft',
    accessSummary:
      'Public access via Hall Ranch / Button Rock Preserve (North St. Vrain), US-36 & CO-7 canyon pullouts (South St. Vrain), LaVern M. Johnson & Bohn Parks in Lyons, and Boulder County open space.',
    regulationsSummary:
      'North St. Vrain from Horse Creek downstream to Button Rock / Lyons carries artificial flies and lures only on designated segments. Check Lyons town park kiosks for current CPW limits.',
    species: ['Brown Trout', 'Rainbow Trout', 'Cutthroat (upper forks)'],
    wadingNotes:
      'Classic freestone pocket water and riffles. Compact 7’6”–8’6” 3–4wt excels under canyon willows; dry-dropper rigs shine after runoff settles in early July.',
    hatches: {
      winter: [{ insect: 'Midges', timeWindow: '11:30 AM – 2:30 PM', patterns: ['Zebra Midge', 'Mercury Midge', 'Griffith’s Gnat'], sizes: '#20–24' }],
      spring: [{ insect: 'BWO & Early Caddis', timeWindow: '12:30 PM – 4:00 PM', patterns: ['Barr’s BWO', 'Elk Hair Caddis (dark)', 'Pheasant Tail'], sizes: '#16–20' }],
      runoff: [{ insect: 'High-Water Nymphs', timeWindow: 'Bank eddies only', patterns: ['Pat’s Rubber Legs', 'Tungsten Perdigon', 'San Juan Worm'], sizes: '#10–14' }],
      summer: [{ insect: 'Yellow Sallies, Caddis & PMDs', timeWindow: '8:00 AM – 11:30 AM / Dusk', patterns: ['Yellow Stimulator', 'X-Caddis', 'Hippie Stomper'], sizes: '#12–18' }],
      fall: [{ insect: 'Blue-Winged Olives (BWO)', timeWindow: '1:00 PM – 4:00 PM', patterns: ['Parachute BWO', 'Two-Bit Hooker', 'RS2'], sizes: '#18–22' }],
    },
  },
  {
    riverName: 'Clear Creek',
    shortLabel: 'Clear Creek',
    gaugeSiteIds: ['06719505'],
    elevationRangeFt: '5,600 – 9,000 ft',
    accessSummary:
      'Extensive public canyon access along US-6 pullouts between Golden and Idaho Springs, plus the Peaks to Plains paved canyon trail.',
    regulationsSummary:
      'Artificial flies and lures only on designated canyon stretches above Golden; verify posted Jefferson & Clear Creek County signage.',
    species: ['Brown Trout', 'Rainbow Trout'],
    wadingNotes:
      'Fast, bouldery pocket water right off US-6. Short Euro-nymph or high-stick dry-dropper drifts dominate; exercise caution near highway pullouts.',
    hatches: {
      winter: [{ insect: 'Midges', timeWindow: '11:00 AM – 2:30 PM', patterns: ['Zebra Midge', 'Black Beauty', 'Perdigon'], sizes: '#18–22' }],
      spring: [{ insect: 'BWO & Midges', timeWindow: '12:00 PM – 3:30 PM', patterns: ['RS2', 'Juju Baetis', 'Pheasant Tail'], sizes: '#18–20' }],
      runoff: [{ insect: 'Worms & Stoneflies', timeWindow: 'Tight bank pockets', patterns: ['San Juan Worm', 'Pat’s Rubber Legs'], sizes: '#10–14' }],
      summer: [{ insect: 'Caddis & Yellow Sallies', timeWindow: 'Morning / Dusk', patterns: ['Elk Hair Caddis', 'Royal Wulff', 'Copper John'], sizes: '#14–18' }],
      fall: [{ insect: 'Fall Baetis', timeWindow: '1:00 PM – 4:00 PM', patterns: ['Parachute BWO', 'Barr’s Emerger'], sizes: '#18–22' }],
    },
  },
  {
    riverName: 'South Platte River',
    shortLabel: 'South Platte River',
    gaugeSiteIds: ['PLAHARCO', 'PLACHECO', 'PLAGEOCO'],
    elevationRangeFt: '6,100 – 8,700 ft',
    accessSummary:
      'Premier Gold Medal tailwater corridors including Charlie Meyers SWA (Dream Stream between Spinney and Eleven Mile — CO fishing license required), Eleven Mile Canyon, Cheesman Canyon (Gill Trail), and Pike National Forest along CO-67 through Deckers to Scraggy View.',
    regulationsSummary:
      'Gold Medal Water on multiple stretches. Artificial flies and lures only. Strict catch-and-release in Dream Stream & Cheesman Canyon; Deckers (Wigwam to Scraggy View) allows 2 trout 16"+ (overwhelmingly practiced catch-and-release).',
    species: ['Rainbow Trout', 'Brown Trout', 'Cutbow', 'Kokanee (Fall)'],
    wadingNotes:
      'Technical, crystal-clear tailwater glides and broad gravel flats. Use 5X–6X fluorocarbon, stay low, and avoid stepping on brown trout redds (Oct–Nov) and rainbow redds (Apr–May).',
    hatches: {
      winter: [
        { insect: 'Winter Midges', timeWindow: '10:30 AM – 3:00 PM', patterns: ['Black Beauty', 'Top Secret Midge', 'Mercury Blood Midge'], sizes: '#22–26' },
        { insect: 'Eggs, Worms & Scuds', timeWindow: 'Deep seams all day', patterns: ['San Juan Worm (tan/red)', 'Gray Scud', 'Chocolate Foam Egg'], sizes: '#14–18' },
      ],
      spring: [
        { insect: 'Blue-Winged Olives (BWO)', timeWindow: '12:30 PM – 3:30 PM', patterns: ['Barr’s Emerger', 'RS2 Gray', 'Juju Baetis', 'Sparkle Dun'], sizes: '#18–24' },
        { insect: 'Midges & Leeches', timeWindow: '9:00 AM – 12:00 PM', patterns: ['Manhattan Midge', 'Balanced Leech (olive)'], sizes: '#12 / #20–24' },
      ],
      runoff: [{ insect: 'Scuds, Worms & BWO', timeWindow: 'Tailwaters stay clear', patterns: ['San Juan Worm', 'Pine Squirrel Leech', 'Split Case PMD'], sizes: '#10–20' }],
      summer: [
        { insect: 'Tricos & Pale Morning Duns', timeWindow: '7:00 AM – 1:00 PM', patterns: ['Trico Spinner', 'Split Case PMD', 'CDC Comparadun'], sizes: '#16–22' },
        { insect: 'Caddis & Hoppers', timeWindow: 'Afternoon banks & dusk', patterns: ['Graphic Caddis', 'Morrish Hopper', 'Chubby Chernobyl'], sizes: '#10–16' },
      ],
      fall: [
        { insect: 'Fall BWO & Pseudocloeon', timeWindow: '12:30 PM – 4:00 PM', patterns: ['RS2 Olive', 'Mercury Baetis', 'Two-Bit Hooker'], sizes: '#20–24' },
        { insect: 'Streamers (Respect Redds)', timeWindow: 'Early morning / Dusk', patterns: ['Thin Mint', 'Sculpzilla', 'Mini Dungeon'], sizes: '#6–10' },
      ],
    },
  },
  {
    riverName: 'Blue River',
    shortLabel: 'Blue River',
    gaugeSiteIds: ['09050700'],
    elevationRangeFt: '7,400 – 8,760 ft',
    accessSummary:
      'Public Gold Medal tailwater through Silverthorne (Dillon Dam to Hamilton Creek Rd via Blue River Trail & town parks) plus extensive BLM / USFS / CPW access below Green Mountain Reservoir to the Colorado River confluence near Kremmling.',
    regulationsSummary:
      'Gold Medal Water (Dillon Dam to Hamilton Creek Rd & Green Mountain Dam to Colorado River). Artificial flies and lures only; all trout must be returned to the water immediately below Dillon.',
    species: ['Rainbow Trout', 'Brown Trout', 'Brook Trout', 'Kokanee (Fall)'],
    wadingNotes:
      'Cold bottom-release tailwater loaded with Mysis shrimp directly below Dillon Dam. Large educated trout cruise slow clear channels through Silverthorne; lighter 5X–6X tippet and drag-free drifts are key.',
    hatches: {
      winter: [{ insect: 'Mysis Shrimp & Midges', timeWindow: '10:30 AM – 3:00 PM', patterns: ['Will’s Epoxy Mysis', 'Tim’s Mysis', 'Black Beauty', 'Zebra Midge'], sizes: '#16–24' }],
      spring: [{ insect: 'Mysis & Blue-Winged Olives', timeWindow: '12:00 PM – 3:30 PM', patterns: ['Mysis Shrimp', 'RS2 Gray', 'Barr’s Emerger'], sizes: '#16–22' }],
      runoff: [{ insect: 'Mysis, Eggs & Worms', timeWindow: 'Dillon tailwater stays fishable', patterns: ['Epoxy Mysis', 'San Juan Worm', 'Pat’s Rubber Legs'], sizes: '#12–18' }],
      summer: [
        { insect: 'PMDs, Caddis & Yellow Sallies', timeWindow: '10:00 AM – 3:00 PM', patterns: ['Split Case PMD', 'Elk Hair Caddis', 'Parachute Adams'], sizes: '#14–18' },
        { insect: 'Green Drakes (Lower Blue)', timeWindow: 'Late June – July afternoons', patterns: ['Green Drake Cripple', 'Hare’s Ear'], sizes: '#10–12' },
      ],
      fall: [{ insect: 'Fall BWO, Mysis & Eggs', timeWindow: '12:00 PM – 4:00 PM', patterns: ['Juju Baetis', 'Epoxy Mysis', 'Pegged Egg', 'Thin Mint'], sizes: '#14–22' }],
    },
  },
  {
    riverName: 'East River',
    shortLabel: 'East River',
    gaugeSiteIds: ['09112500'],
    elevationRangeFt: '8,000 – 9,500 ft',
    accessSummary:
      'Public access at Roaring Judy Hatchery SWA (check seasonal Kokanee closures), Almont confluence, and USFS land above Gothic / Crested Butte. Much of the mid-valley is private — verify boundary signs.',
    regulationsSummary:
      'Artificial flies and lures only on designated stretches including Roaring Judy downstream to Almont (verify annual CPW Kokanee snagging/spawning closures).',
    species: ['Brown Trout', 'Rainbow Trout', 'Brook Trout', 'Kokanee (Fall)'],
    wadingNotes:
      'Classic Gunnison Basin freestone with sweeping gravel bends and deep cutbanks. Prime dry-fly water post-runoff from July through October.',
    hatches: {
      winter: [{ insect: 'Midges', timeWindow: '11:30 AM – 2:30 PM', patterns: ['Zebra Midge', 'Black Beauty', 'Beadhead Pheasant Tail'], sizes: '#18–22' }],
      spring: [{ insect: 'BWO & Skwala Stones', timeWindow: '12:30 PM – 4:00 PM', patterns: ['Parachute BWO', 'Barr’s Emerger', 'Pat’s Rubber Legs'], sizes: '#14–20' }],
      runoff: [{ insect: 'Stoneflies & Streamers', timeWindow: 'Soft bank seams', patterns: ['San Juan Worm', 'Sculpzilla', 'Twenty Incher'], sizes: '#8–14' }],
      summer: [{ insect: 'Green Drakes, PMDs & Caddis', timeWindow: '10:00 AM – 4:00 PM', patterns: ['Green Drake Cripple', 'Parachute Adams', 'Elk Hair Caddis'], sizes: '#10–18' }],
      fall: [{ insect: 'Fall BWO & Kokanee Eggs', timeWindow: '11:00 AM – 4:00 PM', patterns: ['Pegged Egg', 'Juju Baetis', 'Thin Mint'], sizes: '#12–20' }],
    },
  },
  {
    riverName: 'Taylor River',
    shortLabel: 'Taylor River',
    gaugeSiteIds: ['09109000'],
    elevationRangeFt: '8,000 – 9,170 ft',
    accessSummary:
      'Iconic catch-and-release tailwater directly below Taylor Park Dam (0.4 mi Gunnison NF) plus miles of public Gunnison National Forest canyon water along County Road 742 down to Almont.',
    regulationsSummary:
      'Artificial flies and lures only, catch-and-release below Taylor Park Dam to the USFS boundary bridge. Verify posted regulations in lower canyon reaches.',
    species: ['Rainbow Trout', 'Brown Trout', 'Lake Trout (rare)', 'Northern Pike (reservoir)'],
    wadingNotes:
      'Bottom-release tailwater rich in Mysis shrimp near the dam; technical clear water harboring trophy rainbows. Lower canyon offers lively pocket water and runs.',
    hatches: {
      winter: [{ insect: 'Mysis Shrimp & Midges', timeWindow: '11:00 AM – 3:00 PM', patterns: ['Tim’s Mysis', 'Epoxy Mysis', 'Black Beauty', 'RS2'], sizes: '#16–24' }],
      spring: [{ insect: 'Mysis & BWO', timeWindow: '12:00 PM – 3:30 PM', patterns: ['Epoxy Mysis', 'Juju Baetis', 'WD-40'], sizes: '#16–22' }],
      runoff: [{ insect: 'Mysis, Worms & Stones', timeWindow: 'All day', patterns: ['Mysis Shrimp', 'San Juan Worm', 'Golden Stone'], sizes: '#12–18' }],
      summer: [{ insect: 'Green Drakes, PMDs & Caddis', timeWindow: '9:30 AM – 3:30 PM', patterns: ['Green Drake', 'Split Case PMD', 'Elk Hair Caddis'], sizes: '#10–18' }],
      fall: [{ insect: 'Fall Baetis & Mysis', timeWindow: '12:00 PM – 4:00 PM', patterns: ['Sparkle Dun BWO', 'Epoxy Mysis', 'Two-Bit Hooker'], sizes: '#16–22' }],
    },
  },
];

export function resolveRiverProfile(rawName: string | undefined | null): RiverProfile | null {
  if (!rawName) return null;
  const n = rawName.toLowerCase().trim();
  if (n.includes('south boulder')) {
    return RIVER_PROFILES.find((r) => r.riverName === 'South Boulder Creek') ?? null;
  }
  if (n.includes('boulder')) {
    return RIVER_PROFILES.find((r) => r.riverName === 'Boulder Creek') ?? null;
  }
  if (n.includes('vrain')) {
    return RIVER_PROFILES.find((r) => r.riverName === 'Saint Vrain Creek') ?? null;
  }
  if (n.includes('clear creek')) {
    return RIVER_PROFILES.find((r) => r.riverName === 'Clear Creek') ?? null;
  }
  if (n.includes('south platte') || n.includes('dream stream') || n.includes('deckers')) {
    return RIVER_PROFILES.find((r) => r.riverName === 'South Platte River') ?? null;
  }
  if (n.includes('blue river') || n === 'blue') {
    return RIVER_PROFILES.find((r) => r.riverName === 'Blue River') ?? null;
  }
  if (n.includes('east river')) {
    return RIVER_PROFILES.find((r) => r.riverName === 'East River') ?? null;
  }
  if (n.includes('taylor river')) {
    return RIVER_PROFILES.find((r) => r.riverName === 'Taylor River') ?? null;
  }
  return null;
}

export function getGaugeStationsForRiver(rawName: string | undefined | null): GaugeStationMeta[] {
  const profile = resolveRiverProfile(rawName);
  if (!profile) return [];
  return profile.gaugeSiteIds
    .map((id) => GAUGE_STATIONS.find((g) => g.siteId === id))
    .filter((g): g is GaugeStationMeta => Boolean(g));
}

export function getCurrentSeason(date: Date = new Date()): { key: SeasonKey; label: string } {
  const month = date.getMonth() + 1;
  if (month === 12 || month <= 2) return { key: 'winter', label: 'Winter' };
  if (month >= 3 && month <= 4) return { key: 'spring', label: 'Spring' };
  if (month === 5 || month === 6) return { key: 'runoff', label: 'Runoff / Early Summer' };
  if (month >= 7 && month <= 8) return { key: 'summer', label: 'Summer' };
  return { key: 'fall', label: 'Fall' };
}
