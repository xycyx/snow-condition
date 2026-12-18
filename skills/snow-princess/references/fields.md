# Reading the board

## Which snow number answers the question?

Use mountain local time, with explicit overnight endpoints if needed. WA uses America/Los_Angeles. Name the source, interval, and elevation where they materially affect the answer.

| Question | Preferred evidence | Common trap |
|---|---|---|
| How much is on the ground now? | Station depthIn with site, elevation and time. Distinguish the resort's own report. | estimatedDepthIn represents simulated coverage at ski elevation, not the base lodge or every run. |
| How much fell last night? | Official overnight report if available. Otherwise use the completed local 18–06 night period, labeling the estimate. | NWAC snow24In is a station new-snow board reading subject to resets. snowDerived means inferred from depth changes. Neither necessarily spans that night. |
| First chair tomorrow? | Compare overnight18to06ModelIn across areas at bandsFt.ski. Inspect snow mode periods, overnight18to06Model and nwsPoint. For an exact opening time seek a matching hourly forecast and official hours. | The overnight model covers 18 the previous evening to 06. Additional morning snow, wind redistribution, grooming and access remain uncertain. Never prorate a full day. |
| How much more while skiing? | day06to18Model covers 06–18. skiWindow.tourSnowIn uses the narrower 07–16 window when available. | Do not add overlapping windows. A day figure cannot establish the morning split. |
| Why does NWAC differ? | Check the [mountain forecast](https://nwac.us/weather/forecast/) header, issue time, location and reference elevation. Show its separate Night and Day cells when available. | snowForecastIn with snowSource NWAC can combine prior Night and target Day, or use only available cells. Never impose the site's model cutoff on NWAC. The usual WA model accumulation spans previous 16 to target noon. NWS point text uses its own periods and grid elevation. |

The four periods use night (previous 18–06), am (06–12), pm (12–18), eve (next 18–06). obs is a station-corrected reconstruction at ski elevation, mix blends past and future, fc is forecast. Distinguish these from direct measurements. Wind, temperature and snow sensors can be at different elevations. Keep hours, time and sensor height. Nearby NRCS SNOTEL is context. Water equivalent and snow depth differ. Treat recentReanalysis, simulated snowpack layers and aspect temperatures as estimates. Field reports are dated, local and unverified. Do not extrapolate an absence of red flags.

## Comparing without overwhelming

- Prefer fewer whiteout hours for “怕白茫”. visibility.whiteout is the median across models of the percentage of 07–16 hours at ski elevation with modeled whiteout conditions. It is neither the chance of an event nor a clock schedule. The categories can overlap. Higher visibility.index is better. A better relative reading can still mean poor visibility. Avoid claiming that morning is better without hourly evidence.
- For light snow, consider SLR (snow depth per water depth), wind, temperatures, rain, old crust and coverage. The site's rough flags are around 15:1 or higher for light snow and below 8:1 for wet heavy snow. Fresh snow may hide a crust. Check the relevant elevation band. Freezing level is distinct from snow line. Separate sustained ridge wind from observed gusts and grid gusts. Do not infer a lift hold from a wind value.
- WA skiIndex weights weather from 30% to 45% as conditions worsen, with the rest from the snow surface, then adjusts for coverage, scaling and wind. The visibility penalty depends on tree cover. Use why for underlying reasons. Do not use it as avalanche evidence. Compare named options by a user criterion and explain tradeoffs. Don't rank touring terrain by safety.
- Inspect models for forecast disagreement. rainSignals is a model tally. calendarEnsemble p10/p50/p90 are local calendar-day snow quantiles in inches. pSnow6 and pRain are ensemble percentages for ≥6 inches of snow and ≥0.1 inch of rain respectively, not calibrated personal odds. Use weeks for multi-day distributions. Never sum daily percentiles. Beyond supported dates say unavailable.
- NA newIn approximates noon-to-noon from neighboring daily medians. The lighter NA index cannot be ranked against the WA score. Use matched calendar ensembles across both, labeling time zone and elevation. For unsupported details consult the resort, local center or weather service.

## Access and avalanche checks

For a drive shortlist exclude blocked approaches. passNow is a time-stamped snapshot. A missing pass object means unknown. driveMin assumes normal travel from Mercer Island. Only use that estimate for that origin, never as live traffic. Check [WSDOT](https://wsdot.com/travel/real-time/mountainpasses/), park gates via NPS and resort operations or uphill policies directly when relevant. A camera image needs its own timestamp.

For WA hazard mode, verify the returned zone against the trip location. The helper requests NWAC's published product via avalanche.org and uses the board's Pacific-time expiry convention for current versus next-day outlook. Verify conflicts against the full bulletin, which controls. Check via, published, expires, period and missingRating. If only a board snapshot is available, disclose that and check the bulletin. For NA verify with the named regional center, including Avalanche Canada where applicable. Never promote unverifiedLevels.

- current applies to the target forecast day. Give available ratings in order above / near / below treeline (atl / ntl / btl). Levels 1–5 are Low, Moderate, Considerable, High, Extreme. For an explicit hazard question retain problem types, affected aspects/elevations, likelihood, size and timing when supported. Attribute to the center.
- outlook_only gives preliminary ratings only. No problem or terrain advice carries forward. no_bulletin_for_date, expired, off_season, missing or unverified ratings require an explicit gap. A blank band is unknown. In layers, currentNWAC refers to today even if the simulated layers are for later.
- For future trips, flag the next official update if known or recommend rechecking before departure. Do not turn an outlook into clearance. Link the full bulletin.

## Recovery

Read [the digest](https://xycyx.github.io/snow-condition/data/brief.json) first, then [WA](https://xycyx.github.io/snow-condition/data/latest.json) or [North America](https://xycyx.github.io/snow-condition/data/na.json). The script handles this, including the [WA mirror](https://raw.githubusercontent.com/xycyx/snow-condition/data/latest.json). For schema changes consult the [field guide](https://github.com/xycyx/snow-condition#readme). Do not splice different builds. Read only the relevant zone and dates.

Updates are typically six-hourly. The helper suppresses builds over 12 hours old or over 15 minutes ahead of its clock, and flags stations over 6 hours old or NA ensembles over 24 hours old. These are conservative display cutoffs, not provider validity rules. Inputs can be reused across builds. Check observations, model run times, official issue and expiry separately. If a check fails, use current official sources with their own attribution or identify the specific missing evidence. A digest alone cannot verify sensor provenance or a first-chair total.
