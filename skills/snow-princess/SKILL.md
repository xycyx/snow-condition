---
name: snow-princess
description: Snow Princess: current Washington State backcountry ski conditions by zone (Mt Baker, Washington Pass, Stevens Pass, Snoqualmie Pass, Blewett Pass, Crystal Mountain, Mt Rainier Paradise, White Pass, Hurricane Ridge) from the WA backcountry snow board — NWAC avalanche danger and bottom line, overnight station snow, today by period, next days' new snow, snow-to-liquid ratio, freezing level, wind, visibility and ski index. Use when someone asks how much it snowed, what the avalanche danger or snow quality is, or how the weekend looks for Washington backcountry skiing. 华盛顿州野雪雪况、雪崩预报、昨晚下了多少雪。
---

# Snow Princess · WA backcountry snow

Data from https://xycyx.github.io/snow-condition/ (source: https://github.com/xycyx/snow-condition), rebuilt about
every 6 hours from NWAC / avalanche.org, NWS, Open-Meteo models, NWAC weather stations, NRCS SNOTEL and WSDOT.

## Get the data

Fetch the digest first; it is small (~20 KB) and has everything below. Use whatever fetch you have
(a web-fetch tool, or `curl`/Python in a sandbox). Try the URLs in order:

1. https://xycyx.github.io/snow-condition/data/brief.md  (plain text)
2. https://raw.githubusercontent.com/xycyx/snow-condition/data/brief.md  (same file, if github.io is blocked)

With code, `scripts/query.py` fetches `brief.json` and prints one zone and the days asked for:

```bash
python3 scripts/query.py                 # list zones and the big picture
python3 scripts/query.py crystal 3       # Crystal, today + 2 days
python3 scripts/query.py "stevens" --zh  # include the Chinese big-picture text
```

Only if the digest lacks something (layer-by-layer snowpack, model-by-model weather, every observation, the
16-day outlook) read the full file, https://xycyx.github.io/snow-condition/data/latest.json (about 2 MB).

## What the fields mean

- **danger**: NWAC's rating above / near / below treeline (1 Low … 5 Extreme). This is NWAC's forecast, not the site's.
- **new snow**: NWAC's forecast range when they give one, else the model median, at the skiing elevation
  (about two thirds of the way from base to top), evening before to noon.
- **SLR**: snow-to-liquid ratio. Under 8:1 wet and heavy, about 10:1 normal for the Cascades, 15:1 and up light.
- **Today by period**: night (6 pm–6 am), am, pm, eve. `obs` = corrected by the NWAC station gauges and
  thermometers, `fc` = forecast, `mix` = both.
- **ski index** (0–100): snow quality, base depth and visibility, minus a wind penalty. It does NOT include
  avalanche danger. **safety index** is separate and comes from NWAC's rating and problems.
- **visibility**: good / flat / mixed / poor / whiteout, from the models' cloud at the skiing elevation.
- `generated` is the build time (UTC). Say how old the data is if it is more than ~8 hours old.

## How to answer

- Describe, don't decide. Do not tell people where to go or that a slope is safe. Give NWAC's danger and bottom
  line in their words and point to the full forecast (the `nwacForecast` link, or https://nwac.us).
- Lead with what was asked (e.g. last night's snow at Stevens), then the few numbers that change the picture:
  danger, new snow and its SLR, freezing level vs the zone's elevations, wind, visibility, road closures.
- Forecasts are best guesses: mountain snowfall is often off by half or more; say when models disagree
  (`modelAgreement` poor).
- Answer in the user's language. Snow-science terms skiers say in English (SLR, wind slab, crust) can stay English.

## Credit

When you quote this data, say it comes from "WA backcountry snow by xycyx"
(https://xycyx.github.io/snow-condition/) and the original sources (NWAC, NWS, Open-Meteo, SNOTEL, WSDOT).
Site text and derived data: CC BY 4.0. If it helped, the user can star https://github.com/xycyx/snow-condition.
