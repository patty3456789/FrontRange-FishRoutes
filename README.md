# FrontRange Flow

A mobile-first, offline-capable fly-fishing scouting Progressive Web App (PWA) built for Colorado waters—combining statewide USGS hydrography, public land ownership, live dual-agency river telemetry, tactical segment intelligence, and custom offline map caching into a fast, glare-resistant interface.

Designed for iPhone Safari ("Add to Home Screen") and desktop browsers, this project replaces fragmented subscription mapping tools, hydrograph tables, and paper notes with a unified, privacy-first field tool with zero recurring server or API costs.

---

## Core Features

### 1. Statewide Colorado GIS Layers & Zoom-Tiered Rendering
* **5,103 Named Rivers & Creeks:** Processed from USGS `NHDFlowline` shapefiles (stripping out 1.2M+ irrigation canals and seasonal gullies via Mapshaper), rendered with **zoom-tiered decluttering** and **viewport bounding-box culling** (`preferCanvas: true`) so regional views stay clean and canyon-level zooms reveal full tributary detail at 60fps.
* **Lakes & Reservoirs:** Statewide `NHDWaterbody` polygons covering tailwater reservoirs and high-country lakes (Barker, Gross, Dillon, Spinney Mountain, Eleven Mile, Taylor Park, Blue Mesa, and alpine lakes).
* **Public vs. Private Land Boundaries:** Dissolved ownership polygons from CSU's **COMaP (Colorado Ownership, Management and Protection)** dataset highlighting USFS, BLM, State Wildlife Areas, and local open space.
* **CPW Gold Medal Waters Overlay:** Highlighted Gold Medal stream reaches layered cleanly above base waterways.

### 2. Dual-Agency Live Telemetry & Segment Intelligence
* **Year-Round Real-Time Streamflows:** Queries both the **USGS Instantaneous Values REST API** and the **Colorado Division of Water Resources (CDSS) Telemetry API** (`PLACHECO`, `PLASPIOC`, `BOCOROCO`, `BOCELDCO`, `SVCLYOCO`) to provide live CFS, gage height, and water temperatures—including year-round winter tailwater gauges and graceful handling of winter ice codes (`-999999`).
* **Interactive Flowmeter Pins:** Clickable physical gauge markers across key Front Range, South Park, and Western Slope stations showing live discharge and 48-hour flow trends (`Rising`, `Steady`, `Dropping`).
* **Localized Segment Cards & Tactical Gameplans:** Tapping any point along a river runs a spatial radius gauge lookup (`20–25 miles`), fetches hyper-local **Open-Meteo** weather and elevation data, compares upstream vs. downstream conditions, estimates peak canyon sun windows, and generates seasonal holding-water and fly-rig recommendations.

### 3. "Where to Fish Today" Scouting Dashboard
* Dynamically scores and ranks active Colorado rivers and winter tailwaters using live flow stability, wind speed, and midday temperatures, paired with curated multi-water trip zones (Front Range Canyons, Dream Stream / South Park, Blue River, and Crested Butte / Gunnison) with one-tap `flyTo` navigation.

### 4. Custom Drawn Beats, Smart Spot Pins & Crew Trip Packs
* **Custom Line Drawing Tool:** Trace personal river beats, walk-in canyon trails, or private property boundaries directly on the map and save them to `localStorage`.
* **Auto-CFS Spot Pins:** Dropping a waypoint automatically attaches the nearest active gauge's live CFS badge directly onto the map marker, stores fly/rig notes, and provides one-tap **Apple/Google Maps** turn-by-turn directions to pullouts and trailheads.
* **Zero-Backend `.json` Trip Packs:** Export and import custom lines and waypoints in a single `.json` file to back up data or share spots with fishing buddies without public geotagging.

### 5. Gaia GPS-Style Polygon Offline Downloader
* Draw a custom polygon over any target canyon or camping zone, preview estimated tile count and storage size across zoom levels `11–15`, and cache map tiles, GeoJSON layers, and timestamped CFS/weather snapshots into **Service Worker / Cache Storage** for zero-signal canyon navigation.

---

## Tech Stack & Data Sources

* **Frontend:** React, TypeScript, Vite, Tailwind CSS, Leaflet (`preferCanvas`)
* **GIS Pipeline:** Mapshaper CLI (spatial clipping, attribute dissolving, geometry simplification, WGS84 projection)
* **GIS Datasets:** USGS National Hydrography Dataset (NHD), Colorado Parks & Wildlife (CPW) Open Data, CSU COMaP
* **Live APIs (Zero Keys Required):** USGS Water Services (`waterservices.usgs.gov`), Colorado DWR CDSS Telemetry (`dwr.state.co.us`), Open-Meteo Weather & Elevation (`https://open-meteo.com`)
* **Deployment & PWA:** GitHub + Vercel CI/CD, Web App Manifest + Service Worker

---

## Local Development

```bash
# 1. Clone the repository
git clone https://github.com
cd FrontRange-FishRoutes

# 2. Install dependencies
npm install

# 3. Start the local Vite development server
npm run dev
```

*(Note: Place pre-processed GeoJSON files—`colorado_rivers.json`, `colorado_lakes.json`, `public_lands.json`, and `gold_medal_streams.json`—inside `public/data/` for full statewide layer rendering.)*

---

*Developed by Tiarnan Stokes · 2026*
