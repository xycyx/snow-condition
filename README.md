# PNW snow, the big picture

**English** · [中文](README.zh-CN.md) · Site: https://xycyx.github.io/snow-condition/

> ⭐ If it helps, star the repo so other skiers (and their AIs) can find it. When you copy, fork or let an AI quote it, credit **xycyx / snow-condition** with a link to https://github.com/xycyx/snow-condition.

A personal web page for backcountry skiing in Washington State. You can add it to your phone's home screen, and it still shows the last data when you're offline. Every 6 hours it gathers the sources below and works out two separate indices for each backcountry zone, **safety** and **ski index**, then ranks the zones by the ski index.

> The page puts measurements and forecasts side by side to help you narrow down where to go. It does not decide for you: read the NWAC forecast before you go and make the call in the field.

## Data sources

- **NWAC avalanche forecast** (avalanche.org API): the danger rating in three elevation bands, the avalanche problems and the bottom line.
- **NWAC mountain weather forecast**: the forecaster's own numbers, namely new-snow ranges by station, snow level, ridge wind and a synopsis. NWAC has no public API for this, so the tables are parsed from nwac.us/weather/forecast. If NWAC changes the page, `scripts/nwac-weather.mjs` may need updating.
- **Numerical models, day by day for 7 days**:
  - ECMWF IFS, ECMWF AIFS, GFS, ICON, HRDPS, HRRR and NBM, from Open-Meteo (free for non-commercial use).
  - Optionally Windy Point Forecast API models, listed in `windyModels` in `config/zones.json`, e.g. `["gfs", "hrrrConus"]`. They are off by default because a trial key returns scrambled data. Windy's `namConus` kept returning HTTP 500 in 2026-12 testing.
- **NWS** (api.weather.gov): new snow, snow level, gusts, cloud cover, 72-hour snowfall and the forecast discussions.
- **WSDOT**: mountain pass conditions and highway cameras. Needs a free access code.
- **NWAC weather stations**: 23 stations with 7 days of hourly data, parsed from nwac.us/weather/stations/<station>?period=7d. The 24-hour numbers use only the last 24 hours.
  - What they give: new snow, 24-hour water (SWE), SLR (new snow ÷ SWE; higher is lighter), rain, temperature, gusts and the depth trend.
  - Today's score uses them: more new snow and lighter snow score higher; dense snow or rain scores lower.
  - The station list is `nwacStationPages` in `config/zones.json`; the stations each zone uses are in `nwacStationSlugs`.
- **Ensembles** (Open-Meteo Ensemble API: 51 ECMWF members and 31 GEFS members, 16 days): daily new snow p10/p50/p90, the chance of 6″ or more, and the chance of rain. They show whether the models agree, and they drive the 8–16 day outlook.
- **SLR and freezing level**:
  - **SLR** (snow-to-liquid ratio) is how many inches of snow one inch of water makes. At 10:1, 1″ of water makes 10″ of snow. Higher is lighter: 15:1 and up is light powder, the Cascades average about 10:1, and under 8:1 is wet and heavy.
  - Open-Meteo converts precipitation to snow at a fixed 7:1. This site converts it back to water and estimates SLR hour by hour from the wet-bulb temperature and gusts: about 7:1 near 0 °C, 10:1 at −2 °C, 16:1 at −6 °C, lightest near −10 °C, and wind packs it denser.
  - New snow = precipitation × SLR. Deterministic models, ensembles and the past 7 days are all handled the same way.
  - Freezing level is worked out the same way for every model (ECMWF AIFS, GFS, ICON, HRDPS, HRRR) from its temperature profile: 2 m at the skiing elevation, 850 hPa and 700 hPa.
  - Open-Meteo's `freezing_level_height` is not used, because each model defines it differently: with an inversion GFS reports the lower 0 °C and ICON the upper one, and GFS reports 0 when the ground is frozen.
  - Each day shows the median across models, the spread between models and the peak hour. A single model more than 2,000 ft away from all the others is left out.
  - GFS uses `gfs_global`, because in the US `gfs_seamless` is really HRRR for the first two days and would count HRRR twice.
- **Snow surface model**: 14 days of hourly temperature, precipitation, sun and gusts (Open-Meteo) decide whether the surface is new snow, settled snow, rain crust, melt-freeze crust or wind-affected. NWAC stations, NWAC forecast text and nearby observations then correct it when they mention crust, breakable crust, wind slab and the like.
- **Map**:
  - The first tab shows the overall score: NWAC avalanche zones coloured by danger, and each zone's score with its safety index and ski index.
  - A "conditions" tab overlays NOAA layers with legends (NOHRSC snow depth; RFC 24-hour, 3-day and 7-day precipitation), station values, current wind and the last 7 days of field observations.
  - A Windy tab embeds model maps (ECMWF, GFS, ICON, NAM, HRRR: accumulated snow, precipitation type, wind, gusts, temperature) for when point forecasts are unreliable and the pattern is easier to see on a map.
- **Claude-written weather text** (optional; see "Claude summary" below):
  - Claude writes only about the weather. It never recommends or ranks zones.
  - It writes the big-picture paragraph, the forecast-discussion points, an explainer of this week's weather systems (each section can carry a live NOAA image, Cliff Mass-style: water-vapour or GeoColor satellite, radar, OPC surface and 500 hPa maps, WPC fronts and 3-day precipitation, the Quillayute sounding; see `scripts/figs.mjs`. Every build checks the links and shows only images that load right then), notes on where models disagree, and a one-line gist plus tags for each observation.
  - The style follows an NWAC forecaster discussion: time order, short sentences, few numbers, and a clear statement of confidence.
- **NWAC field observations**:
  - avalanche.org's observation API only answers requests coming from nwac.us pages. So the Actions run opens nwac.us/observations in a headless browser (Playwright) like an ordinary visitor, clicks through the first pages, and records the observation lists the page receives (`scripts/nwac-obs.mjs`).
  - If this fails, the last run's observations are reused, photos and full text included.
  - Observations carry no elevation, so it is estimated from the coordinates with Open-Meteo's terrain model. Avalanche records show their own aspect, elevation, size and trigger.
  - Photos and captions load straight from avalanche.org's image host. Each zone highlights photos that are recent, close, near the skiing elevation, show avalanches, cracking or collapsing, or come from professionals. Photos attached to the NWAC forecast appear in the avalanche section.
- **Synoptic weather stations** (optional): other stations through Synoptic Data. Needs a Synoptic API token (new accounts get a 14-day trial, then a paid plan); without one the step is skipped.

Zones, north to south: Mt Baker, Washington Pass, Stevens Pass, Snoqualmie Pass, Blewett Pass, Crystal, Mt Rainier Paradise, White Pass and Hurricane Ridge. Drive times are from Mercer Island.

Pacific Northwest zones outside Washington (`region` `OR` / `BC` in `config/zones.json`) sit folded under the Washington list and are not ranked with it: Mt Hood (NWAC zone and stations), Mt Bachelor / Central Oregon (COAA, Central Oregon Avalanche Center, via avalanche.org), Whistler / Sea to Sky and Coquihalla Pass (Avalanche Canada, `api.avalanche.ca`, matched to the zone's point). A zone's `avy` field names a centre other than NWAC. BC zones have no NWS forecast (US only) and use the models alone. Snowpack depth for zones without an NWAC depth station: the sites named in the zone's `snotel` (Mt Bachelor uses Irish Taylor on the Cascade crest, because the nearer Three Creeks Meadow lies in the rain shadow), else the highest active SNOTEL site within 25 km (Oregon sites are fetched near the Oregon zones), and in BC the BC River Forecast Centre automated snow stations listed in the zone's `bcSnow` (`www.env.gov.bc.ca/wsd/data_searches/snow/asws/data/SnowAll/<id>.csv`; a depth sensor reading less than the snow-water pillow allows is ignored).

**Second row of the 16-day ensemble table** (can be switched to "compact"): SLR, snow level and ridge wind, laid out like NWAC's table.
- Snow level and ridge wind come only from the ECMWF ensemble: GEFS has no upper levels on Open-Meteo, and `freezing_level_height` is empty for both.
- Snow level = the 0 °C height of the profile (2 m at the skiing elevation, 850 hPa, 700 hPa) minus 1,000 ft.
- Ridge wind = the free-air wind at the zone's top × 0.8 (same as `scripts/wind.mjs`), averaged over the day, member median. It is a heavy request, refreshed every 6 hours.
- Snow level is drawn as a curve. Each row has its own scale, the shading is the members' 25–75% range, and the dashed line is the skiing elevation.
- In the snow cells, ❄ means mostly snow and 🌧.3 is the median rain (water). The ± in brackets is half the members' 25–75% range; hover to see the range itself.
- Week 1 and week 2 totals add up each member's week first, then take the median and 25–75%. Adding up daily percentiles would exaggerate the range.

## How it runs

- No server. GitHub Actions runs `scripts/build-data.mjs` every 6 hours, writes `site/data/latest.json`, and publishes `site/` to GitHub Pages.
- The browser loads camera images directly, not through Actions.

### First-time setup

1. In the repository, go to **Settings → Pages → Build and deployment → Source** and choose **GitHub Actions**.
2. (Optional but recommended) Add these under **Settings → Secrets and variables → Actions**:
   - `WSDOT_ACCESS_CODE`: free, by email, at <https://wsdot.wa.gov/traffic/api/>.
   - `SYNOPTIC_TOKEN`: a Synoptic Data API token (trial or paid).
   - `ANTHROPIC_API_KEY`: for the Claude summary in Actions. Create it in the Claude Console (console.anthropic.com).
     - It uses Claude Opus 5.5, about 4–6 calls a day, with server-side fallback (another model retries if one declines).
     - Without it, the summary can still come from a local Claude Code run (below).
   - `WINDY_API_KEY`: a Windy Point Forecast API key (api.windy.com/keys). A trial key returns scrambled data, good only for testing. Windy's point API has no ECMWF, so ECMWF comes from Open-Meteo.
3. Run **Actions → Update data and deploy → Run workflow** once. The site is then at `https://<your user>.github.io/<repository>/`.
4. On your phone, open the address in Safari or Chrome and choose "Add to Home Screen".

GitHub disables scheduled workflows in a public repository after 60 days without a commit. Click Enable on the Actions page to turn them back on.

### Run locally

```bash
npm ci                               # installs the Claude SDK and Leaflet
node --test test/*.test.mjs          # unit tests
node scripts/build-data.mjs          # writes site/data/latest.json (WSDOT_ACCESS_CODE / SYNOPTIC_TOKEN / WINDY_API_KEY optional)
cd site && python3 -m http.server    # open http://localhost:8000
```

### Claude summary and translation (no API key)

`scripts/local-summary.mjs` uses a logged-in Claude Code (`claude -p`, Opus) to write the weather text and Chinese translations and pushes them. The next site build shows the summary for 16 hours. It uses your Claude subscription; each run sends a few tens of thousands of tokens.

```bash
cd snow-condition && git pull
node scripts/local-summary.mjs               # latest site data → claude -p → ai/summary.json + ai/translations.json → commit + push
node scripts/local-summary.mjs --no-push     # generate only
node scripts/local-summary.mjs --force       # regenerate even if the inputs did not change
node scripts/local-summary.mjs --no-summary  # translation only (--no-translate: summary only)
CLAUDE_MODEL=sonnet node scripts/local-summary.mjs   # another model
```

Where the data comes from, in order: `DATA_FILE`, then `DATA_URL`, then the `data` branch each build pushes (`raw.githubusercontent.com/<owner>/<repo>/data/latest.json`), then the deployed site.

**Translation**:
- The same script translates the English paragraphs of the NWAC avalanche forecast (bottom line, travel advice, forecaster discussion, each avalanche problem) and of the NWAC mountain weather into Chinese, in `ai/translations.json`.
- Paragraphs are keyed by a hash, so each is translated only once. The Chinese page shows the translation with an EN button for the original; untranslated paragraphs stay in English.
- Snow-science terms stay in English: problem names (wind slab, storm slab, persistent slab…), layers and crystals (surface hoar, facets, crust, graupel…), danger level names, SLR, SWE and place names. The page's own Chinese text follows the same rule and labels avalanche danger as Avy.
- Existing translations are merged from `ai/translations.json` (first), the deployed page's `data.tr`, and the Actions cache `.station-hist/translations.json`.

To use another command-line tool, put the command in `AI_CMD`. It must read the prompt from stdin and print a single JSON object, e.g. `AI_CMD='copilot -p "$(cat)"' AI_LABEL='Copilot' node scripts/local-summary.mjs` (not tested).

**Scheduling.** Either a cloud scheduled task in Claude Code that runs the script twice a day, or cron on your own computer (it must be awake and online, and `claude` must have logged in once):

```bash
crontab -e
40 6,18 * * * cd $HOME/snow-condition && PATH=/usr/local/bin:/opt/homebrew/bin:$PATH node scripts/local-summary.mjs >> $HOME/wa-ai.log 2>&1
```

Without a Claude summary less than 16 hours old, the big picture falls back to a keyword-based version built from the model numbers and the NWAC / NWS discussions.

### Test builds don't refetch the weather

- The 6-hourly schedule and manual runs refetch everything and keep the API responses and camera stills in the Actions cache.
- Builds triggered by a push are for testing the page and the pipeline. They re-parse and re-score the cached responses (up to 18 hours old), and skip the NWAC observation and camera scraping.
- To force a refresh on a push, put `[refresh]` in the commit message. A manual run with "refresh" unticked also uses the cache.

## North America tab

The switch at the top right opens "North America": 43 popular backcountry zones plus 10 resort destinations (Jackson Hole, Big Sky, Palisades Tahoe, Park City, Vail, Aspen Snowmass, Telluride, Steamboat, Revelstoke, Stowe) in the US (incl. Alaska) and Canada, built by `scripts/build-na.mjs` into `site/data/na.json`.

- Avalanche forecasts: every US forecast area from avalanche.org (`map-layer` gives all centers' polygons and today's rating in one call; the areas holding a configured point also get the elevation bands for today and tomorrow), Canada from Avalanche Canada (api.avalanche.ca). Each point's forecast area is found from the polygons.
- Weather: ECMWF / GEFS ensembles (Open-Meteo, six points per request). A full pull of every zone weighs ~7,200 of Open-Meteo's weighted calls (limit 5,000 per hour), so each run refreshes the zones whose ensemble is 11 h old or more, oldest first, within 2,000 weighted calls (`NA_OM_BUDGET`; the Washington + OR/BC step spends ~2,200), paced under 600 per minute; runs in between reuse the deployed na.json, and on the hourly limit the run stops and keeps the previous data for the zones it missed.
- The indices are simpler than Washington's: no snowpack depth, surface history, aspect model or observations. The rules are in the page's ⓘ.
- Zones live in `config/na-zones.json`: `lat/lon` must fall inside a forecast area, `skiFt` is the skiing elevation (weather is computed there), `topFt` the ridgetops (ridge wind). The elevations are first-draft estimates: edit freely. A zone with `pnw` (a zone id in `zones.json`) takes the PNW tab's ski and safety scores for the days that tab covers, so a zone on both tabs shows one number.

## Configuration

All zones are in `config/zones.json`:

| Field | Meaning |
|---|---|
| `nwacZone` | The NWAC forecast zone name |
| `nwacStation` | The station in NWAC's mountain weather table used for the new-snow forecast |
| `point` | Coordinates for the NWS grid forecast (pick the elevation you actually ski) |
| `baseFt` / `topFt` | The zone's skiing elevation range, used to tell whether the snow level means rain |
| `driveMin` | Normal drive time from Mercer Island (minutes) |
| `pass` | Keyword matching the WSDOT pass name |
| `winterClosure` | Winter closure `{from:'MM-DD', to:'MM-DD'}`. The zone shows "road closed" in between. Used for Washington Pass / SR 20; the dates are estimates, so update them from WSDOT each year |
| `roadSchedule` | Weekly open days `{openDays:[0,6], holidays:true}`; other days show "road closed". No zone uses it now: Paradise is open daily again from winter 2025–26, with the gate opened each morning depending on the road |
| `roadPages` | NPS pages read every 6 hours (Mount Rainier road status and conditions, Olympic alerts). Lines that mention the road appear under "Roads" with a link. A notice such as "NOT projected to open … 12-17-2026", or "Gate closed at Longmire" on the day it was read, marks Paradise as closed that day |
| `subEn` / `accessNoteEn` / `links[].labelEn` | Text for the English page |
| `camCenter` / `camRadiusKm` | Centre and radius for picking nearby WSDOT cameras |
| `extraCams` | Direct camera image links (ski areas, NPS…), shown before WSDOT: `[{"title": "Paradise", "titleEn": "Paradise", "img": "https://…jpg", "link": "https://…"}]`. See below |
| `camPages` | Official webcam pages. See below |
| `stations` | Optional fixed Synoptic station IDs; empty means stations within 12 miles |
| `links` | Extra links, such as ski areas |

How the camera fields work:
- `extraCams`: each build requests every image once and shows only the ones that return a picture. The page refreshes them every 5 minutes with `?t=`; set `"noBust": true` for signed URLs.
- `camPages`: `scripts/webcams.mjs` opens these pages in a headless browser like a normal visitor.
  - Camera images on the page are linked directly.
  - Live-video-only cameras get a still saved to `site/cams/`, which is deployed with the site but not committed.
  - Players that allow embedding get a ▶ button that plays the stream in place; the others link to the official page.
  - Videos that don't start (for example YouTube asking data-centre IPs to sign in) get no still, only ▶.
  - If the step fails, the last image addresses are reused.

## Scoring

Both indices run from 0 to 100.

**Safety index** comes only from NWAC.
- The three bands are weighted: above treeline 45%, near treeline 40%, below treeline 15%.
- Each band is converted by danger level: low 100, moderate 72, considerable 35, high 5, extreme 0. Zones without an alpine rating use near treeline.
- Avalanche problems then take off up to 10 points (`problemPoints`): (1.2 × likelihood 0–4 + 1.6 × size, where D1→0, D2→1, D3+→2) × the elevation weight of the bands they cover × an aspect factor (a few aspects are easier to avoid) × the type (persistent slab 1.5, loose 0.6).
- 10 points is less than one danger step above or near treeline, so problems only order days within a danger level.
- NWAC usually forecasts 2 days. Later days have no safety index and are marked "no avalanche forecast".

**Ski index** = (snow conditions 70% + visibility/weather 30%) × (0.4 + 0.6 × depth factor) − wind penalty.
- Snow conditions can reach 110 in a big storm, so scores above 70 are scaled linearly (70–110 → 70–100) instead of cut at 100. Great days stay apart.
- New snow over 3 days has diminishing returns: 6″ 68, 12″ 81, 18″ 88, 24″ 91, 36″ 95.
- New snow at 15:1 or lighter adds 5; under 9:1 takes 8.

The parts of the ski index:

- **Skiing elevation.** Everything is computed at the skiing elevation, 65% of the way from base to top. Models are also pulled at the base and top, and the page shows new snow, SLR and rain at all three.
- **Snow conditions.** Hourly temperature, rain and snow, wind and sun over the last 7 days decide rain crust, melt-freeze crust, wind effect and new-snow depth.
  - An aspect sun model (after a friend's Ullr's Secret) works out direct, diffuse and night-time longwave radiation for 8 aspects on 35° slopes, giving each aspect an effective temperature.
  - Once an aspect gathers 15 °F-hours above freezing after the last snowfall, it is no longer powder.
  - Surface score = 0.6 × the best aspect + 0.4 × the average of all aspects.
- **Visibility** is judged hour by hour in each model at the skiing elevation.
  - Inside cloud: 850/700 hPa relative humidity interpolated to the skiing elevation ≥ 90%, or model visibility under 1 km, or precipitating (≥ 0.3 mm/h) under 80%+ low cloud (model grid cells rarely reach 95%: on 2026-12-18 Crystal snowed in cloud all day at 86–94% RH).
  - Whiteout: inside cloud with snowfall ≥ 0.3″/h or blowing snow (gusts ≥ 30 mph, ≥ 2″ new snow in 24 h, ≤ 30 °F), or visibility under 400 m.
  - Poor: inside cloud with snowfall ≥ 0.5″/h or blowing snow.
  - Flat light: cloud cover ≥ 85%.
  - The share of touring hours (7–16) in each class is taken as the model median. Index = 100 − 0.5 × poor − 0.35 × whiteout − 0.15 × flat light only.
  - Snowy days take 70% off this, because trees give contrast.
  - Models with upper-air humidity: GFS, ICON, AIFS, HRDPS, HRRR. Models with visibility: ECMWF, GFS, HRRR, NBM.
- **Depth.** Depth comes from the zone's highest NWAC station, plus 10″ per 1,000 ft up to the skiing elevation (at most 40% per 1,000 ft for a thin pack).
  - Under 30″ (`DEPTH_THIN`) is too thin, 0.6× or less. It recovers between 30″ and 60″, and from 60″ (`DEPTH_OK`) it no longer matters.
  - Future days' depth = today's measurement − further settling and melt of the recent snow + the forecast snow, settled by the layer model.
- **Weather.** Cloud and precipitation. Snowy days (4″ or more, no rain) are not penalised for cloud or precipitation, since powder days are grey anyway.
- **Wind** (`scripts/wind.mjs`). Sustained wind over touring hours (7–16) at three levels:
  - Base: the models' 10 m wind (in the trees).
  - Ridge: the 850 hPa (≈ 4,800 ft) and 700 hPa (≈ 9,900 ft) free-air wind interpolated to the top × 0.8, or NWAC's ridge wind on days it gives one.
  - Skiing elevation: the average of the two (ECMWF IFS and GFS averaged).
  - Penalty steps: skiing elevation < 10 / 10–17 / 17–25 / 25–32 / 32–40 / 40+ mph → 0 / 5 / 12 / 22 / 32 / 45 points; ridge (you can stay off it, so lighter) < 20 / 20–30 / 30–40 / 40–50 / 50+ → 0 / 5 / 10 / 18 / 26. The larger of the two counts, not the sum.
  - Why 17 mph: dry snow starts to drift at a 10 m wind of about 7.7 m/s (Li & Pomeroy 1997, *Probability of occurrence of blowing snow*, JGR). Above that the surface is rebuilt into wind slab, wind crust or sastrugi, so the steps climb fast.
  - Wandering wind adds 8 points when the speed-weighted mean resultant length of the 850/700 hPa winds through the snowfall and the day is under 0.5, and 4 points under 0.7 or when low and upper winds oppose. It counts only when the wind is strong enough to move snow, since there is no steady lee to hide in.
  - Storm days take 40% off the penalty (the trees still ski), but not with 25+ mph at the skiing elevation. Base wind is shown, not scored.
  - The detail page shows the wind direction and flow type: east/offshore flow (pass winds, loading on west slopes), west/southwest onshore flow (more snow on the west slopes, wind slab on NE–SE aspects), south (warm and wet ahead of a front), northwest (post-frontal showers, convergence zone). North wind at Baker is marked as a Fraser outflow. Opposed low and upper winds flag pass winds and inversions, and the lee aspects for the ridge wind are listed.
- **Not scored.** Drive time is shown but not scored; how far to go is your call. Chain requirements are only noted. Closed roads and gates show grey with 🚧.

**Ranking.** Zones are ranked by the ski index. Safety is shown beside it, not mixed in; avalanche danger is shown as numbers above/near/below treeline, e.g. 3/2/2. Labels: 80+ "great snow", 65–79 "good", 50–64 "fair", lower "poor". The chart at top right is always safety × ski index.

**7-day bars on the front page.** Each day has a day bar (6 am–6 pm) and a night bar (6 pm–6 am), with the total on top. The orange line is the median freezing level across zones, two points a day. 🌧 means rain is possible at the skiing elevation somewhere.

**NWAC station snow.**
- 24-hour and overnight new snow are read off the ski area's own new-snow board (24Sno; `boards` in `config/zones.json`, first usable one): highest reading less the reading at the start, split where the board was cleared (about once a day). `cleanBoard` drops sensor faults such as 46–47″ or hours stuck at 23–26″. The 7-day chart, 3-day new snow, snowpack layers and score use the same board's hourly gains (`boardHours`, in 6-hour blocks; blocks above 33 °F at the board keep the model; the snow-to-liquid ratio comes from the wet bulb and wind, not from board inches over another station's gauge). Without a usable board, overnight snow comes from the gauge-corrected model.
- Storm totals and snow since the last crust add up the board's hourly gains. Board clears are not counted as losses, and one-hour jumps are filtered with a 3-hour median.
- Gains over 3″/h count only if a precipitation gauge or depth sensor backs them up, up to 10″/h. Stations without a board use the depth change.
- `?period=7d` gives 7 days at once. History of up to 14 days is kept in the Actions cache and in the deployed `station-hist.json`.

**Sky.** The model table has a sky column per day (clear / few clouds / mostly cloudy / overcast): the median across models of touring-hours cloud cover (Open-Meteo `cloud_cover`), or NWS cloud cover when that's missing.

**Uncertainty of station SLR.** SLR = new snow ÷ SWE, which is very uncertain for small amounts.
- SNOTEL depth is about ±1″ and the snow pillow reads to 0.1″, so 4″ / 0.2″ gives 20:1 when the readings only say 10–50:1.
- The NWAC board is about ±0.5″, and the gauge reads to 0.01″ but catches less snow in wind.
- So the reading error gives a possible SLR range first. A narrow range (a big snowfall) uses the measurement. A wide range uses the SLR for the temperature while it snowed, within that range (the same relation the models use); the page then puts ≈ before the number and notes the range. Storm SLR works the same way.

**Station storm totals.** Each run takes 7 days from the NWAC station pages (`?period=24h|48h|72h|7d|30d`) and merges them into `site/data/station-hist.json` (deployed, 14 days kept).
- From that come the current storm's new snow, SWE and SLR (a storm ends after 12 dry hours), and the new snow above the last rain or melt-freeze crust.
- If it has snowed through the whole 7 days, so the storm began outside the window, the number is marked ≥.

**SNOTEL.** The map's conditions tab adds NRCS SNOTEL stations (square labels), only those reporting within 36 hours and not within 6 km of an NWAC station. Scoring still uses only NWAC stations. The data comes from USDA AWDB, no key needed.

**Today box.** The ski index opens with the station readings (snow board, temperature, wind) and a table for the skiing elevation by time of day: last night 18–6, morning 6–12, afternoon 12–18, tonight 18–6, each with new snow, SWE, SLR, the hours it snowed, rain, temperature, gusts and sunshine hours (direct normal irradiance ≥ 120 W/m², the WMO definition). Hours already past are corrected by the NWAC gauges and thermometers (`blendStations`); later hours are the forecast. Today's reason list then leaves out what the box already says (forecast snow, visibility) and what the meters and table show (base depth, rain at the base).

**Estimated layering** (`scripts/layers.mjs`). Two weeks of past and forecast hourly model weather (skiing elevation, sheltered slope) are replayed: one layer per snowfall, with its starting density from the SLR. For future days, the forecast hours are first scaled day by day to the consensus new snow, because the hourly feed is a single deterministic model. Every hour, each layer settles by the CLM5 compaction scheme (Lawrence et al. 2019; van Kampenhout et al. 2017):
  - Destructive metamorphism (Anderson 1976; SNTHERM, Jordan 1991): CR₁ = −2.777×10⁻⁶ s⁻¹ · c₁ · c₂ · e^(−0.04·(0 °C − T)), with c₁ = e^(−0.046(ρ−175)) above 175 kg/m³ and c₂ = 2 with liquid water.
  - Viscous compaction under the overlying weight (Vionnet et al. 2012, Crocus): CR₂ = −P/η, η = f₁·4·7.62×10⁶ Pa·s·(ρ/450)·e^(0.1·(0 °C − T) + 0.023ρ). P = the weight above plus half the layer itself; f₁ is smaller for wet snow, so it compacts more easily.
  - Melt: above 0 °C, 0.15 mm of water per degree per hour (about 3.6 mm/°C/day), thinning from the top.
  - Layer temperature: the 24-hour mean air temperature (at most 0 °C) decays to 0 °C with depth over 0.4 m.

  **Validation** (`node tools/settlement-validation.mjs`). The model is driven with Washington SNOTEL stations' own hourly SWE (as precipitation) and temperature, starting from measured depth and SWE, and compared with the ultrasonic depth every 6 hours.
  - Over 21 days at 13 stations in 2026-12, the scheme's mean error is 3.3″ (RMSE 5.2″), against 5.7″ and 7.1″ for the earlier empirical formula.
  - Crocus's original c_η = 250 made little difference and Crocus's new-snow density was slightly worse, so CLM5's parameters and SLR-based new-snow density stay.
  - Most of the remaining error comes from the precipitation itself (pillow measurement, wind), not from settling. On the site, the layering is driven by model weather, so the precipitation error is larger.

  Station correction (`blendStations` in `scripts/snowpack.mjs`). The model can miss a whole warm, wet day: on 12/14/2026 it had Stevens Pass dry at 29–33 °F while the NWAC stations read 32–38 °F with 0.2–0.3″ of water, NWAC's "Monday's rain crust". So for past hours:
  - Temperature comes from the NWAC station nearest the skiing elevation, moved there at 3.3 °F per 1000 ft.
  - Precipitation, in 6-hour blocks, is the mean of the zone's gauges, spread over the hours as the model timed it. Snow is then raised by 1.3 for gauge undercatch (heated gauges in wind catch about 60–85 % of falling snow, per the WMO solid-precipitation intercomparison).
  - Stations more than 2000 ft from the skiing elevation are not used. Rain or snow and the SLR are then worked out again.

  Layers by the density they fell at. Each layer keeps the SLR it fell at, and a storm that turns 35 % denser or lighter for 3 hours starts a new layer.
  - Upside down: in the top 24″, a layer from the last 3 days that fell at least 20 % denser than the layer below it (which fell at 10:1 or lighter), at least 1.5″ thick.
  - Right side up: the newest layer (3″ or more) fell at least 20 % lighter than the one below.
  - Ski index: upside down within 12″ of the surface −8 on the surface score; right side up +5. The reason gives both SLRs. For today and tomorrow, NWAC's own "upside-down" or "right-side-up" in its discussion wins (on 12/18 NWAC called West Slopes South right-side-up while the replay read Crystal as upside down).

  Checked against NWAC (151 forecast discussions, 12/05–12/18/2026; Stevens, Crystal, Snoqualmie and Baker replayed to 7 AM each day; station data from 12/10):

  | Date / zone | NWAC (paraphrased) | Before | After |
  |---|---|---|---|
  | 12/11–12 West Slopes Central | soft rain crust buried Thursday 12/11 as it cooled, about 1.5 ft above it | crust on 12/10, 9.6″ above | crust on 12/11, 13.7″ above |
  | 12/12 West Slopes South | about 15″ of cold dry snow on the 12/10 crust at Crystal | 5.2″ | 11.6″ |
  | 12/13 West Slopes North | 12/10 crust about a foot down at mid elevations; buried surface hoar near Baker | no 12/10 crust, no hoar | crust at 10.9″, buried hoar (clear nights around 12/07) |
  | 12/13–14 Stevens, Snoqualmie, Baker | heavier snow on lighter (upside down) | never flagged | flagged at all three |
  | 12/11 West Slopes Central | cooling, right side up | — | right side up at Crystal and Baker; at Stevens the new snow sits on the crust |
  | 12/15 West Slopes Central | about 2 ft above last week's crust by Sunday | about 18″ | 23″ |
  | 12/15–17 Stevens, Snoqualmie | the 12/15 rain crust (Stevens); a new crust (Snoqualmie) | both missed | melt-freeze crust 12/15 at Stevens, rain crust 12/14 at Snoqualmie |
  | 12/16 West Slopes South | crust only below 5500–6000 ft, much heavier snow above | — | Crystal (6100 ft): no new crust, upside down |
  | 12/17 West Slopes Central | about 4″ of new snow on a breakable crust | 3.8″, no crust below | 3.5″ new, crust at 10.8″ (the 12/15 snow in between) |

  Still off: surface hoar around Stevens (the model had those nights overcast); the extra layer between the 12/17 snow and the crust; the crust type (rain or melt-freeze) is sometimes swapped.

  Layer marks and how they are shown:
  - Crusts: rain, or 4 hours at 34 °F or warmer, followed by refreezing.
  - Possible weak layers, once buried by the next snowfall: surface hoar after clear (3-hour mean cloud ≤ 40 %), calm nights with the air within 12 °F of its dew point (the surface radiates 5–10 °F below the air), and near-surface facets after runs of clear cold nights.
  - Wind-affected: 3 windy hours during or within a day after snowfall: ridge wind (0.8 × free-air wind at the zone top) ≥ 20 mph, or a model or NWAC station gust ≥ 40 mph. The 10 m model gust alone misses most ridge-top wind.
  - The detail page draws the layers like a pit profile, with each layer's snow:water ratio as it fell and now (15→9:1). It is a sketch: a pit and NWAC win.

**Aspect charts.** Two colour scales: each aspect's highest "effective surface temperature" in 24 hours (wet bulb + slope sun + night-sky longwave, as a temperature), and the sun each aspect has absorbed since the last snowfall (kWh/m²). On a cold grey day every aspect is still dry snow but the values still differ; aspects already wet or crusted get a heavy black outline.

**Field observation tags.** Each NWAC observation shows the boxes ticked in NWAC's form (cracking, collapsing, avalanches seen…), plus tags from the text in five groups:
- instability (red)
- no instability seen (green)
- surface (blue: deep powder, wind buff, rain crust, breakable crust, graupel…)
- weather (orange: strong wind, rain, poor visibility)
- access and coverage (grey)

The Claude job reads the 40 most recent nearby observations one by one and gives tags and a one-line Chinese gist (`obsNotes`). Without it, the keyword rules in `scripts/obs-tags.mjs` are used.

**Model agreement.** For two days, the min/max of the deterministic models; after that, the ensembles' p10–p90. The classes are agree, some disagreement, large disagreement, and rain/snow split. Only large disagreements are passed to Claude to explain.

**Languages.** Chinese and English, switched with the button at top right and remembered by the browser.

The page shows 7 days (one tab each), then a 16-day ensemble heat map and two weeks of accumulated snow. After 3 pm it opens on tomorrow.

Scoring lives in `scoreZone()` in `scripts/lib.mjs`; change the weights to suit yourself.

## Using the data from your own AI

**Give your AI this first**: `https://xycyx.github.io/snow-condition/data/brief.md`, a plain-text digest (~20 KB: the big picture, then per zone the NWAC bottom line, stations, today by period and the next 4 days; JSON: `brief.json`). The full file below is about 2 MB, more than most AI fetch tools read.

All the data the site shows is one public JSON file, refreshed on every build (about 1.5 MB):
`https://raw.githubusercontent.com/xycyx/snow-condition/data/latest.json`

The same file is served with the site at `https://xycyx.github.io/snow-condition/data/latest.json`; the North America tab is `https://xycyx.github.io/snow-condition/data/na.json`. `https://xycyx.github.io/snow-condition/llms.txt` and a copyable prompt at the bottom of the page tell other AIs where the data is, and each JSON's `about` field carries the credit line and the safety note.


## Snow Princess · ChatGPT, Codex and Claude

[Ask Snow Princess](https://xycyx.github.io/snow-condition/#snow-princess) without installing anything. Select a date and one or two areas, then open ChatGPT. If your app drops the question, copy it and paste into a chat. The link includes your selection and a few public forecast values. ChatGPT usage follows your own account. The button makes no paid API calls. Separately, the scheduled site summary can use the owner's existing Claude configuration.

- **ChatGPT** · No install needed: the site's "Ask ChatGPT" button tells ChatGPT to read the workflow at https://xycyx.github.io/snow-condition/snow-princess/SKILL.md and the data in brief.md. Custom skill uploads are only on some ChatGPT plans; if yours supports them, download the [skill](https://xycyx.github.io/snow-condition/snow-princess-skill.zip), review its files, then use Plugins → Skills → Add → Upload on the web.
- **Codex** · Paste this into a conversation to install the [same skill](skills/snow-princess). The detailed helper uses Python 3.9+ and public data. No API key is required.

```text
$skill-installer install https://github.com/xycyx/snow-condition/tree/main/skills/snow-princess
```

### Claude

`skills/snow-princess/` is a [Claude skill](https://docs.claude.com/en/docs/agents-and-tools/agent-skills/overview): with it, Claude fetches the digest itself when you ask things like "how much did it snow at Stevens last night?" or "how does Crystal look this weekend?", and answers with NWAC's danger, the station numbers and the forecast, credited.

- **Claude apps**: download [snow-princess-skill.zip](https://xycyx.github.io/snow-condition/snow-princess-skill.zip) and upload it under Settings → Capabilities → Skills (code execution or web fetch needs to be on).
- **Claude Code**: copy the folder to `~/.claude/skills/snow-princess/` (or `.claude/skills/` in a project).
- Without the skill, give any AI `https://xycyx.github.io/snow-condition/data/brief.md`.

## Credit and license

- Code: MIT (see `LICENSE`); keep the copyright notice when you copy or fork it.
- Site text, this README and the derived data (scores, reasons, snowpack layers): CC BY 4.0. People and AIs that copy, fork or republish it should credit **xycyx / snow-condition** with a link to https://github.com/xycyx/snow-condition.
- Upstream data (NWAC / avalanche.org, NWS, NOAA, Open-Meteo, NRCS, WSDOT, Avalanche Canada and others) stays under its providers' terms.

If it helps you, a coffee to share the token bill is welcome (QR code at the bottom of the site).
