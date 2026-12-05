import { getCurrentSeason } from '../data/coloradoRivers';
import type { SeasonKey } from '../types';

export interface SegmentTacticalPlan {
  terrainLabel: string;
  terrainShort: 'Canyon' | 'Tailwater' | 'Meadow' | 'Valley';
  stretchNote: string;
  primeWindow: string;
  windowReason: string;
  whereToTarget: string;
  twoFlyRig: string;
  tippetAndDepth: string;
  seasonLabel: string;
}

const TAILWATER_RE =
  /south platte|dream stream|deckers|cheesman|blue river|taylor river|fryingpan|gunnison|south boulder/i;

export function buildSegmentTacticalPlan(params: {
  riverName: string;
  elevationFt: number | null;
  cfs: number | null;
  waterTempF: number | null;
  airTempF: number | null;
  windSpeedMph: number | null;
  optimalMinCfs?: number;
  optimalMaxCfs?: number;
  iceAffected?: boolean;
}): SegmentTacticalPlan {
  const { key: season, label: seasonLabel } = getCurrentSeason();
  const {
    riverName,
    elevationFt,
    cfs,
    waterTempF,
    airTempF,
    windSpeedMph,
    optimalMinCfs = 40,
    optimalMaxCfs = 220,
    iceAffected = false,
  } = params;

  const isTailwater = TAILWATER_RE.test(riverName);
  const elev = elevationFt ?? 7000;

  // 1. Classify terrain character for the exact clicked segment
  let terrainLabel: string;
  let terrainShort: SegmentTacticalPlan['terrainShort'];
  let stretchNote: string;

  if (isTailwater && elev >= 8200 && /south platte|dream stream|spinney/i.test(riverName)) {
    terrainLabel = 'High-Elevation Open Meadow Tailwater';
    terrainShort = 'Meadow';
    stretchNote = 'Broad, wind-exposed gravel flats with clear, steady bottom-release water.';
  } else if (isTailwater) {
    terrainLabel =
      elev >= 7600 ? 'High-Elevation Tailwater Corridor' : 'Canyon Tailwater Stretch';
    terrainShort = 'Tailwater';
    stretchNote = 'Consistent reservoir release moderates extreme cold and runoff turbidity.';
  } else if (elev >= 7800) {
    terrainLabel = 'High-Elevation / Steep Canyon Freestone';
    terrainShort = 'Canyon';
    stretchNote = 'Shaded granite pockets, cold snowmelt gradient, shorter direct-sun window.';
  } else if (elev >= 5750) {
    terrainLabel = 'Foothills Canyon Pocket Water';
    terrainShort = 'Canyon';
    stretchNote = 'Bouldery gradient mixing tight plunge pools and shaded canyon seams.';
  } else {
    terrainLabel = 'Lower Valley / Open Town Stretch';
    terrainShort = 'Valley';
    stretchNote = 'Flatter gradient with broader riffles, warmer afternoon temps, and longer sun.';
  }

  const isColdWater = (waterTempF != null && waterTempF <= 44) || season === 'winter';
  const isWarmWater =
    (waterTempF != null && waterTempF >= 64) ||
    (season === 'summer' && airTempF != null && airTempF >= 84 && elev < 6500);
  const isLowFlow = cfs != null && cfs < optimalMinCfs;
  const isHighFlow = cfs != null && cfs > optimalMaxCfs;
  const isWindy = windSpeedMph != null && windSpeedMph >= 15;

  // 2. Ideal Fishing / Sun Window
  let primeWindow: string;
  let windowReason: string;

  if (isWarmWater) {
    primeWindow = 'Dawn – 10:30 AM & Dusk';
    windowReason = 'Coolest water temps & active morning hatches; avoid afternoon thermal stress.';
  } else if (season === 'winter' || isColdWater) {
    if (terrainShort === 'Canyon') {
      primeWindow = '11:30 AM – 2:30 PM';
      windowReason = 'Peak midday canyon sun melts shelf ice & triggers midge emergence.';
    } else if (terrainShort === 'Meadow') {
      primeWindow = '10:30 AM – 3:00 PM';
      windowReason = isWindy
        ? 'Midday warmth drives winter midges; work sheltered banks out of the wind.'
        : 'Full meadow sun warms shallow edges for steady midday midge & BWO feeding.';
    } else {
      primeWindow = '11:00 AM – 3:00 PM';
      windowReason = 'Warmest solar window lifts water a few degrees and sparks afternoon midges.';
    }
  } else if (season === 'spring' || season === 'fall') {
    primeWindow = '12:00 PM – 4:00 PM';
    windowReason = 'Peak afternoon BWO (Baetis) emergence, strongest on overcast days.';
  } else if (season === 'runoff') {
    primeWindow = '7:00 AM – 11:30 AM';
    windowReason = 'Cooler overnight snowmelt keeps morning flows slightly lower and clearer.';
  } else {
    primeWindow = '6:30 AM – 11:00 AM & 5:30 PM – Dusk';
    windowReason = 'Active PMDs, Yellow Sallies, and evening caddis; fish hoppers midday.';
  }

  // 3. Tactical "Where to Target" advice
  let whereToTarget: string;
  if (season === 'winter' || iceAffected || isColdWater) {
    whereToTarget =
      terrainShort === 'Canyon'
        ? 'Target slow, deep walking-speed pools, soft inside seams, and dark boulder pockets catching midday sun. Skip fast shallow riffles.'
        : 'Focus on tailwater buckets, soft inside bends, and 3–5 ft drop-off shelves where trout conserve energy while sipping drifting midges.';
  } else if (isHighFlow || season === 'runoff') {
    whereToTarget =
      'Focus tight to bank eddies, submerged willow seams, behind mid-stream boulders, and soft shelf water within 4 feet of the bank.';
  } else if (isLowFlow) {
    whereToTarget =
      'Stay low and approach from downstream. Target oxygenated heads of pools, undercut banks, and shaded pocket water with delicate casts.';
  } else {
    whereToTarget =
      terrainShort === 'Tailwater' || terrainShort === 'Meadow'
        ? 'Work transition ledges from riffle corners into smooth glides, current seams, and subtle foam lines holding stacked feeders.'
        : 'Pick apart boulder pocket water, plunge-pool foam lines, and riffle drop-offs systematically from near bank to far.';
  }

  // 4. Suggested 2-Fly Rig & Depth
  const rigBySeason: Record<SeasonKey, { rig: string; tippet: string }> = {
    winter: isTailwater
      ? {
          rig: '#18–20 Mysis or Gray Scud / Egg lead fly → #22–24 Black Beauty or Top Secret Midge dropper',
          tippet: '5X–6X fluorocarbon · 14–18 in dropper · 1–2 tiny #6/#8 split shot (dead drift near bottom)',
        }
      : {
          rig: '#16–18 Little Black Stone or Beadhead Pheasant Tail → #20–22 Zebra Midge (black/silver)',
          tippet: '5X–6X fluorocarbon · 14 in dropper · Yarn/small bobber set 1.5× pool depth',
        },
    spring: {
      rig: '#18 Tungsten Juju Baetis or Pheasant Tail → #20–22 RS2 Gray or Barr’s BWO Emerger',
      tippet: '5X–6X fluorocarbon · 16 in dropper · Light split shot; swap to #20 Parachute BWO if noses appear',
    },
    runoff: {
      rig: '#10–12 Pat’s Rubber Legs (olive/black) or San Juan Worm → #14–16 Tungsten Perdigon',
      tippet: '3X–4X fluorocarbon · Heavy tungsten / #4 split shot to tick bottom along soft bank seams',
    },
    summer: {
      rig:
        terrainShort === 'Tailwater' || terrainShort === 'Meadow'
          ? '#16 Parachute Adams or Elk Hair Caddis → #18–20 Split Case PMD or WD-40'
          : '#12–14 Yellow Stimulator / Chubby Chernobyl → #16–18 Beadhead Hare’s Ear or Copper John',
      tippet: '4X–5X mono/fluoro · 18–24 in dry-dropper separation; add 6X for glassy flats',
    },
    fall: {
      rig: isTailwater
        ? '#16–18 Two-Bit Hooker or Chocolate Egg (off redds) → #20–22 Olive RS2 or Mercury Baetis'
        : '#14–16 Sparkle Dun BWO or Adams → #18–20 Juju Baetis / Pheasant Tail',
      tippet: '5X–6X fluorocarbon · Watch for spawning brown trout redds on clean shallow gravel',
    },
  };

  const chosen = rigBySeason[season];

  return {
    terrainLabel,
    terrainShort,
    stretchNote,
    primeWindow,
    windowReason,
    whereToTarget,
    twoFlyRig: chosen.rig,
    tippetAndDepth: chosen.tippet,
    seasonLabel,
  };
}
