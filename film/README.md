# The README film

A 25-second silent loop at the top of the repository README: `pictures/aegis-film.webp` (autoplays inline) linking to `pictures/aegis-film.mp4`.

It tells one story instead of touring features. A structure fire opens at 4500 Stringfellow Rd and pulls E415, T415 and R415 out of Station 15, with BC-3 coming from Burke. The film turns away from the fire to the quiet exception across the county: ambulance A444 at Station 44, one crew member short. The duty officer assigns a qualified crew member, the roster reads 2 / 2, the change appears in the deployment history, and the station goes from amber to green.

## Rules it is held to

- **Every fact comes from the running app.** `data/export_story.py` reads stations, units, the fire and the open alerts from a seeded API. The gap it picks is the nearest understaffed unit that the API would actually let a duty officer fix: the unit is in service, and an available person holds every credential it requires.
- **Real interface only.** After the match cut, every frame is a screenshot of the running dashboard. The crew assignment is made through the app's own dialog against a throwaway database.
- **The clock shows recorded times**: when the fire was opened, then when the crew was assigned. Where the film skips the time between, the digits roll forward on screen instead of hiding the jump.
- **Motion carries meaning.** Columns are assigned units (GeoMap's own sizes: 620 m radius, 650 m per unit). Arcs are real assignments. A company that leaves quarters goes dark in its station's stack, and the stack keeps its height because the unit is still assigned. The hatched area is the station's nearest-station area, the same one the app draws.
- **No fake chrome**: no cursor, ripples, scan lines, HUD brackets or progress bar. Four sentences of copy, in `remotion/src/timeline.ts`.

## How it is built

| Step | Tool | Output |
|---|---|---|
| `data/export_story.py` | Python, against the seeded API | `data/story.json` |
| `capture/capture-panels.mjs` | Playwright, against the running dashboard | `stage/ui/*.png` (2×), `data/camera.json`, `data/capture.json` |
| `blender/build_scene.py` | Blender 5 (Eevee), headless | `stage/plates/f####.png` |
| `remotion/` | Remotion (React) | `out/aegis-film-master.mp4` |
| `encode.py` | ffmpeg + Pillow | `pictures/aegis-film.{webp,mp4}`, `pictures/aegis-film-poster.jpg` |

**The match cut.** The capture puts the live map at the camera in `data/match.json` (zoom 11, pitch 55, bearing −18, centred near the gap station), then records the map's camera, its canvas rectangle and where every station lands on screen. Blender works in Web Mercator kilometres, the same space MapLibre uses. It rebuilds that camera exactly: MapLibre's 36.87° vertical field of view, its 1.5 × canvas-height camera distance, and a lens shift that puts the principal point at the canvas centre. On the cut frame every station is within a pixel of the live map; `stage/plates/match_projection.json` holds the check.

**Size limits are hard gates.** `encode.py` exits non-zero rather than write an oversized file:

| File | Limit | Why |
|---|---|---|
| `aegis-film.webp` | 9.5 MB | GitHub stops rendering README images inline at 10 MB |
| `aegis-film.mp4` | 10 MB | the free-plan cap on uploaded video |
| `aegis-film-poster.jpg` | 500 KB | preview still |

## Rebuilding

Tools: Blender 5 (`brew install --cask blender`), ffmpeg (`brew install ffmpeg`), Node, and python3 with Pillow.

1. **A throwaway seeded API with demo writes, trusting a local token issuer.** The issuer is `capture/dev_issuer.py`: a fresh in-memory key on 127.0.0.1:8099, and a short-lived test token for a synthetic duty officer. Run it with the backend's Python, then start the API against a scratch database:

   ```bash
   backend/venv/bin/python film/capture/dev_issuer.py /tmp/film-token.txt
   ```

   ```bash
   cd backend && AUTH_REQUIRED=false PUBLIC_DEMO_WRITE_ENABLED=true OIDC_ISSUER=http://127.0.0.1:8099 OIDC_JWKS_URL=http://127.0.0.1:8099/jwks.json DATABASE_URL=sqlite+pysqlite:////tmp/film.db STATE_DATABASE_PATH=/tmp/film-legacy.db CORS_ORIGINS=http://127.0.0.1:3010 SNOWFLAKE_ACCOUNT=placeholder SNOWFLAKE_USER=placeholder SNOWFLAKE_PASSWORD=placeholder ./venv/bin/python -m uvicorn app.main:app --host 127.0.0.1 --port 8011
   ```

2. **The dashboard pointed at it:**

   ```bash
   cd dashboard && NEXT_PUBLIC_OIDC_AUTHORITY= NEXT_PUBLIC_API_BASE_URL=http://127.0.0.1:8011 npx next dev --hostname 127.0.0.1 --port 3010
   ```

3. **Capture, render and encode:**

   ```bash
   FILM_TOKEN=/tmp/film-token.txt make film-capture
   ```

   ```bash
   (cd film/remotion && npm install) && make film
   ```

   The capture refuses to run twice against the same database, because the "before" shots must really come before the assignment. Delete `/tmp/film.db` and restart the API for a fresh seed.

`cd film/remotion && npm run studio` opens the composition for scrubbing. `make film-render` re-renders and re-encodes from the existing plates and captures.

Source attribution for the county geometry: Fairfax County, Virginia (DTA/iCare GIS); see `dashboard/public/maps/README.md`. Data in the film is synthetic.
