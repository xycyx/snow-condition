#!/usr/bin/env python3
"""Print the WA backcountry snow digest for one zone (or list the zones).

  python3 query.py                # big picture + zone list
  python3 query.py crystal [N]    # one zone, today + N-1 days (default 4)
  add --zh for the Chinese big-picture text

Standard library only. Data: WA backcountry snow by xycyx (https://xycyx.github.io/snow-condition/), CC BY 4.0,
from NWAC / avalanche.org, NWS, Open-Meteo, NRCS SNOTEL, WSDOT.
"""
import json
import sys
import urllib.request

URLS = [
    "https://xycyx.github.io/snow-condition/data/brief.json",
    "https://raw.githubusercontent.com/xycyx/snow-condition/data/brief.json",
]


def v(x):
    """None → '—', lists → 'a–b' / 'a, b'."""
    if x is None:
        return "—"
    if isinstance(x, list):
        return "–".join(map(str, x)) if len(x) == 2 and all(str(i).replace('.', '').isdigit() for i in x) else ", ".join(map(str, x))
    return x


def load():
    err = None
    for u in URLS:
        try:
            req = urllib.request.Request(u, headers={"User-Agent": "snow-princess-skill"})
            with urllib.request.urlopen(req, timeout=20) as r:
                return json.load(r)
        except Exception as e:  # try the next mirror
            err = e
    sys.exit(f"Could not load the digest ({err}). Try {URLS[0].replace('.json', '.md')} with a web-fetch tool.")


def main(argv):
    zh = "--zh" in argv
    args = [a for a in argv if not a.startswith("--")]
    b = load()
    print(f"Data built {b['generated']} (UTC). {b['about']['credit']}")
    print(f"Safety: {b['about']['safety']}\n")
    if not args:
        bp = b["bigPicture"]
        print(f"Big picture: {bp.get('headline') or ''}\n{(bp.get('zh') if zh else bp.get('text')) or ''}\n")
        print("Zones: " + ", ".join(f"{z['zone']} ({z['id']})" for z in b["zones"]))
        return
    q = args[0].lower()
    n = int(args[1]) if len(args) > 1 else 4
    z = next((z for z in b["zones"] if q in (z["id"].lower(), z["zone"].lower())), None)
    if not z:
        matches = [z for z in b["zones"] if q in z["id"].lower() or q in z["zone"].lower()]
        if len(matches) > 1:
            sys.exit("More than one match. Specify a zone ID: " + ", ".join(z["id"] for z in matches))
        z = matches[0] if matches else None
    if not z:
        sys.exit(f"No zone matches '{args[0]}'. Zones: " + ", ".join(z["id"] for z in b["zones"]))
    print(f"## {z['zone']}  (NWAC {v(z.get('nwacZone'))}, skiing elevation {v(z.get('skiingElevationFt'))} ft, base ~{v(z.get('baseDepthIn'))}\")")
    print(f"Page: {z['link']}   NWAC forecast: {v(z.get('nwacForecast'))}")
    if z.get("road", {}) and z["road"].get("closed"):
        print("ROAD CLOSED")
    if z.get("nwacBottomLine"):
        print(f"NWAC bottom line: {z['nwacBottomLine']}")
    for p in z.get("avalancheProblems", []):
        print(f"  problem: {v(p.get('name'))} · likelihood {v(p.get('likelihood'))} · size {v(p.get('size'))} · {v(p.get('elevations'))}")
    for s in z.get("stationsNow", []):
        if s.get("snow24In") is not None or s.get("tempF") is not None:
            print(f"  station {s['name']}: 24h snow {v(s.get('snow24In'))}\", {v(s.get('tempF'))}°F, max gust {v(s.get('gustMax24Mph'))} mph ({v(s.get('time'))})")
    if z.get("recentDays"):
        print("Recent local days (station-corrected): " + "; ".join(
            f"{r['date']} {v(r.get('snowIn'))}\"" + (f" {round(r['slr'])}:1" if r.get('slr') else '') for r in z["recentDays"]))
    if z.get("todayAtSkiingElevation"):
        print(f"By period for {z.get('periodsDate') or 'the first day'} (night = 6 pm the evening before to 6 am): " + ", ".join(
            f"{p['period']} {v(p.get('snowIn'))}\" ({p['source']}{', %d:1' % round(p['slr']) if p.get('slr') else ''})" for p in z["todayAtSkiingElevation"]))
    for d in z["days"][:n]:
        dg = d.get("danger")
        dgt = f"danger {dg['aboveTreeline']} / {dg['nearTreeline']} / {dg['belowTreeline']}" if dg else "no NWAC rating"
        print(f"- {d['date']}: ski index {v(d.get('skiIndex'))}, safety {v(d.get('safetyIndex'))}, {dgt}; new snow {v(d.get('newSnowIn'))}\" ({v(d.get('newSnowSource'))})"
              f"{', SLR %d:1' % round(d['slr']) if d.get('slr') else ''}, freezing level {v(d.get('freezingLevelFt'))} ft, ridge wind {v(d.get('ridgeWindMph'))} mph, visibility {v(d.get('visibility'))}"
              f"{', models disagree' if d.get('modelAgreement') == 'poor' else ''}{', road closed' if d.get('roadBlocked') else ''}")
        for r in d.get("reasons", [])[:5]:
            print(f"    · {r}")


if __name__ == "__main__":
    main(sys.argv[1:])
