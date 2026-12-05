import type { WeatherReading } from '../types';

const WEATHER_CACHE_KEY = 'frflow_weather_cache_v1';
const ELEVATION_CACHE_KEY = 'frflow_elevation_cache_v1';
const FRESH_MS = 10 * 60 * 1000; // 10 minutes

interface OpenMeteoResponse {
  current?: {
    temperature_2m?: number;
    wind_speed_10m?: number;
    wind_direction_10m?: number;
    surface_pressure?: number;
    weather_code?: number;
  };
}

interface OpenMeteoElevationResponse {
  elevation?: number[];
}

export function degreesToCardinal(deg: number): string {
  const dirs = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
  const idx = Math.round((((deg % 360) + 360) % 360) / 22.5) % 16;
  return dirs[idx];
}

export function decodeWeatherCode(code: number): string {
  if (code === 0) return 'Clear Sky';
  if (code === 1) return 'Mostly Clear';
  if (code === 2) return 'Partly Cloudy';
  if (code === 3) return 'Overcast';
  if (code === 45 || code === 48) return 'Canyon Fog';
  if (code >= 51 && code <= 55) return 'Light Drizzle';
  if (code >= 56 && code <= 57) return 'Freezing Drizzle';
  if (code >= 61 && code <= 65) return 'Rain';
  if (code >= 66 && code <= 67) return 'Freezing Rain';
  if (code >= 71 && code <= 75) return 'Snowfall';
  if (code === 77) return 'Snow Grains';
  if (code >= 80 && code <= 82) return 'Rain Showers';
  if (code >= 85 && code <= 86) return 'Snow Showers';
  if (code === 95) return 'Thunderstorm';
  if (code === 96 || code === 99) return 'Storm / Hail';
  return 'Variable Conditions';
}

function coordKey(lat: number, lng: number): string {
  return `${lat.toFixed(2)},${lng.toFixed(2)}`;
}

function readCache(): Record<string, WeatherReading> {
  try {
    const raw = localStorage.getItem(WEATHER_CACHE_KEY);
    return raw ? (JSON.parse(raw) as Record<string, WeatherReading>) : {};
  } catch {
    return {};
  }
}

function writeCache(cache: Record<string, WeatherReading>) {
  try {
    const entries = Object.entries(cache)
      .sort((a, b) => b[1].fetchedAt.localeCompare(a[1].fetchedAt))
      .slice(0, 40);
    localStorage.setItem(WEATHER_CACHE_KEY, JSON.stringify(Object.fromEntries(entries)));
  } catch {
    // Ignore storage quota errors
  }
}

export function getAllCachedWeather(): Record<string, WeatherReading> {
  return readCache();
}

export function getCachedWeather(lat: number, lng: number): WeatherReading | null {
  const cache = readCache();
  const hit = cache[coordKey(lat, lng)];
  return hit ? { ...hit, isCached: true } : null;
}

export async function fetchLocalWeather(
  lat: number,
  lng: number,
  forceRefresh = false
): Promise<WeatherReading> {
  const key = coordKey(lat, lng);
  const cache = readCache();
  const existing = cache[key];

  if (!forceRefresh && existing) {
    const age = Date.now() - new Date(existing.fetchedAt).getTime();
    if (age < FRESH_MS) {
      return { ...existing, isCached: false };
    }
  }

  const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat.toFixed(4)}&longitude=${lng.toFixed(4)}&current=temperature_2m,wind_speed_10m,wind_direction_10m,surface_pressure,weather_code&temperature_unit=fahrenheit&wind_speed_unit=mph`;

  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 10000);

  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) {
      throw new Error(`Open-Meteo returned status ${res.status}`);
    }
    const json = (await res.json()) as OpenMeteoResponse;
    const c = json.current;
    if (!c || c.temperature_2m == null) {
      throw new Error('Incomplete weather data from Open-Meteo');
    }

    const pressureHpa = Math.round((c.surface_pressure ?? 0) * 10) / 10;
    const pressureInHg = Math.round(pressureHpa * 0.02952998 * 100) / 100;
    const windDeg = Math.round(c.wind_direction_10m ?? 0);
    const code = c.weather_code ?? 0;

    const reading: WeatherReading = {
      lat,
      lng,
      tempF: Math.round(c.temperature_2m),
      windSpeedMph: Math.round((c.wind_speed_10m ?? 0) * 10) / 10,
      windDirectionDeg: windDeg,
      windCardinal: degreesToCardinal(windDeg),
      pressureHpa,
      pressureInHg,
      weatherCode: code,
      conditionLabel: decodeWeatherCode(code),
      fetchedAt: new Date().toISOString(),
      isCached: false,
    };

    cache[key] = reading;
    writeCache(cache);
    return reading;
  } catch (err) {
    if (existing) {
      return { ...existing, isCached: true };
    }
    throw err;
  } finally {
    window.clearTimeout(timeout);
  }
}

export function getCachedElevationFt(lat: number, lng: number): number | null {
  try {
    const raw = localStorage.getItem(ELEVATION_CACHE_KEY);
    if (!raw) return null;
    const map = JSON.parse(raw) as Record<string, number>;
    const val = map[`${lat.toFixed(3)},${lng.toFixed(3)}`];
    return typeof val === 'number' && Number.isFinite(val) ? val : null;
  } catch {
    return null;
  }
}

export async function fetchElevationFt(lat: number, lng: number): Promise<number | null> {
  const key = `${lat.toFixed(3)},${lng.toFixed(3)}`;
  const cached = getCachedElevationFt(lat, lng);
  if (cached !== null) return cached;

  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 8000);
  try {
    const url = `https://api.open-meteo.com/v1/elevation?latitude=${lat.toFixed(4)}&longitude=${lng.toFixed(4)}`;
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) return null;
    const json = (await res.json()) as OpenMeteoElevationResponse;
    const meters = json.elevation?.[0];
    if (typeof meters !== 'number' || !Number.isFinite(meters)) return null;
    const feet = Math.round(meters * 3.28084);
    try {
      const raw = localStorage.getItem(ELEVATION_CACHE_KEY);
      const map = raw ? (JSON.parse(raw) as Record<string, number>) : {};
      map[key] = feet;
      const keys = Object.keys(map);
      if (keys.length > 80) {
        delete map[keys[0]];
      }
      localStorage.setItem(ELEVATION_CACHE_KEY, JSON.stringify(map));
    } catch {
      // Ignore storage errors
    }
    return feet;
  } catch {
    return null;
  } finally {
    window.clearTimeout(timeout);
  }
}
