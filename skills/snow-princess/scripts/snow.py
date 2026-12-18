#!/usr/bin/env python3
"""Small read-only slices of xycyx/snow-condition. Python 3.9+, no keys."""
import argparse, datetime as dt, html, json, math, re, sys
from concurrent.futures import ThreadPoolExecutor
from urllib.request import Request, urlopen
from zoneinfo import ZoneInfo

SITE = 'https://xycyx.github.io/snow-condition/'
RAW = 'https://raw.githubusercontent.com/xycyx/snow-condition/data/latest.json'
API = 'https://api.avalanche.org/v2/public/'
PT = ZoneInfo('America/Los_Angeles')
UTC = dt.timezone.utc
H = dt.timedelta(hours=1)
CREDIT = 'WA backcountry snow by xycyx | https://github.com/xycyx/snow-condition | derived data CC BY 4.0'
MODES = 'board snow observed field layers models why access hazard outlook weather'.split()

def fetch(url):
    req = Request(url, headers={'User-Agent':'SnowPrincess/1.0', 'Accept':'application/json'})
    with urlopen(req,timeout=10) as f:
        raw = f.read(10_000_001)
    if len(raw)>10_000_000:
        raise ValueError('response too large')
    return json.loads(raw)

def instant(s):
    try:
        d=dt.datetime.fromisoformat(s.replace('Z','+00:00'))
        return d.astimezone(UTC) if d.tzinfo else None
    except (AttributeError,ValueError,TypeError):
        return None

def freshness(ts,now,limit=12):
    t=instant(ts)
    if not t: return 'unknown_time'
    if t>now+H/4: return 'future_timestamp'
    return 'old_snapshot' if now-t>limit*H else 'within_window'

def take(x,keys):
    return {k:x[k] for k in keys.split() if k in x and x[k] is not None}

def dated(rows,key):
    return next((x for x in rows or [] if x.get('date')==key),{})

def clean(x):
    return ' '.join(html.unescape(re.sub('<[^>]+>',' ',str(x or ''))).split())

def load_feed(name):
    urls=[SITE+'data/'+name+'.json']
    if name in ('brief','latest'): urls.append(RAW.replace('latest.json',name+'.json'))
    for url in urls:
        try:
            data=fetch(url)
            if not data.get('zones') or not instant(data.get('generated')): continue
            if not all(isinstance(z,dict) and z.get('id') for z in data['zones']): continue
            data['_url']=url
            return data
        except (OSError,ValueError,AttributeError,TypeError): pass
    return {}

def when(spec,now,tz):
    today=now.astimezone(tz).date()
    dates=[]
    for key in spec.split(','):
        if key in ('today','tomorrow'):
            dates.append(today+dt.timedelta(days=int(key=='tomorrow')))
        elif key=='weekend':
            sat=today+dt.timedelta(days=(5-today.weekday())%7 if today.weekday()!=6 else -1)
            dates.extend(x for x in [sat,sat+dt.timedelta(days=1)] if x>=today)
        elif key.startswith('+') and key[1:].isdigit():
            dates.append(today+dt.timedelta(days=int(key)))
        else:
            dates.append(dt.date.fromisoformat(key))
    return list(dict.fromkeys(x.isoformat() for x in dates))

def ratings(raw):
    return {k:raw[k] for k in ('atl','ntl','btl','level') if type((raw or {}).get(k)) is int and 1<=raw[k]<=5}

def validity(av,day,now):
    exp=instant(av.get('expires'))
    pub=instant(av.get('published'))
    if av.get('offSeason'): return 'off_season'
    if not exp or not pub or pub>now or exp<=pub: return 'unverified'
    if exp<=now: return 'expired'
    if day==(exp-12*H).astimezone(PT).date().isoformat(): return 'current'
    if day==(exp+12*H).astimezone(PT).date().isoformat(): return 'outlook_only'
    return 'no_bulletin_for_date'

def official(zones):
    # No user strings or location history are sent to any endpoint.
    try:
        features=fetch(API+'products/map-layer/NWAC')['features']
        mapping={f['properties']['name']:f['id'] for f in features if not f['properties'].get('off_season')}
    except (OSError,ValueError,TypeError,KeyError,AttributeError): return {}
    def retrieve(zone):
        try:
            i=int(mapping[zone])
            url=API+'product?type=forecast&center_id=NWAC&zone_id='+str(i)
            p=fetch(url)
            if (p['avalanche_center']['id']!='NWAC' or p['product_type']!='forecast' or p['status']!='published'
                or not any(x['name']==zone and x['id']==i for x in p['forecast_zone'])): return None
            av=dict(zone=zone,source=url,published=p['published_time'],expires=p['expires_time'],
                    bottomLine=clean(p.get('bottom_line')),discussion=clean(p.get('hazard_discussion')),
                    problems=[{**take(x,'name location likelihood size'),'discussion':clean(x.get('discussion'))}
                              for x in p.get('forecast_avalanche_problems') or []])
            av['days']={x['valid_day']:dict(atl=x.get('upper'),ntl=x.get('middle'),btl=x.get('lower')) for x in p['danger']}
            return av
        except (OSError,KeyError,ValueError,TypeError,AttributeError): return None
    with ThreadPoolExecutor(max_workers=4) as pool:
        return {x['zone']:x for x in pool.map(retrieve,zones) if x}

def hazard(z,day,now,live,na=False,detail=False):
    cached=z.get('av' if na else 'nwac') or {}
    fresh=live.get(cached.get('zone'))
    if fresh and (instant(fresh.get('published')) or now)<(instant(cached.get('published')) or dt.datetime.min.replace(tzinfo=UTC)):
        fresh=None
    av=fresh or cached
    status=validity(av,day,now)
    r={**take(cached,'zone link center'),**take(av,'published expires source'),'period':status,
       'via':'NWAC live product' if fresh else 'board snapshot'}
    if status in ('expired','off_season','no_bulletin_for_date'): return r
    if fresh:
        raw=av['days'].get({'current':'current','outlook_only':'tomorrow'}.get(status))
    else: raw=dated(z.get('days'),day).get('danger')
    levels=ratings(raw)
    if levels: r['levels' if status in ('current','outlook_only') else 'unverifiedLevels']=levels
    else: r['missingRating']=True
    if status=='current' and detail:
        r.update(take(av,'bottomLine problems discussion'))
    return r

def board(z,day,now,mode,data,live,na=False):
    d=dated(z.get('days'),day)
    e=dated(z.get('ens'),day)
    w=d.get('wx') or {}
    r={'date':day}
    if not d and not e: return dict(r,error='date_unavailable')
    av=hazard(z,day,now,live,na,mode=='hazard')
    r['avalanche']=av if mode=='hazard' else take(av,'period levels unverifiedLevels missingRating via')
    if mode=='hazard': return r
    if d and not na:
        r.update(take(d,'blocked driveMin'))
        if d.get('blocked'):
            reasons=[q.get('en') or q.get('t') or '' for q in d.get('snowReasons',[]) if not q.get('good')]
            r['closureContext']=[x for x in reasons if re.search('clos|blocked|封闭|关闭',x,re.I)] or reasons
    if na or not d or mode=='outlook':
        r['calendarEnsemble']=e or None
        if na: r.update(take(d,'ski newIn'))
        if mode=='why': r['reasons']=d.get('reasons')
        return r
    bands=w.get('bands') or {}
    wind=w.get('wind') or {}
    wb=wind.get('bands') or {}
    vis=w.get('vis') or {}
    ski=bands.get('ski') or {}
    r['skiIndex']=d.get('snow')
    r['snowForecastIn']=w.get('snowRange') or w.get('snowIn')
    if w.get('snowSrc')=='NWAC':
        r['checkWindowAt']='https://nwac.us/weather/forecast/'
    r['snowSource']=w.get('snowSrc')
    r['slr']=ski.get('slr') or w.get('slr')
    r['visibility']=take(vis,'level index whiteout')
    r['ridgeMeanMph']=(wb.get('top') or {}).get('mph')
    r['agreement']=(w.get('agree') or {}).get('level')
    r['rainSignals']=w.get('rainModels')
    prior=(dt.date.fromisoformat(day)-dt.timedelta(days=1)).isoformat()
    if mode=='board':
        r['overnight18to06ModelIn']=(dated(z.get('halves'),prior).get('night') or {}).get('snow')
        r['day06to18ModelIn']=(dated(z.get('halves'),day).get('day') or {}).get('snow')
    if mode=='snow':
        r['overnight18to06Model']=dated(z.get('halves'),prior).get('night')
        r['day06to18Model']=dated(z.get('halves'),day).get('day')
        r['periods']=[p for p in z.get('today') or [] if instant(p.get('from')) and instant(p['from']).astimezone(PT).date().isoformat()==(prior if p.get('key') in ('night','eve') else day) and p.get('key') in ('night','eve','am','pm')]
        r['nwsPoint']=[p for p in (z.get('nws') or {}).get('periods') or [] if (p.get('start') or '')[:10]==(day if p.get('day') else prior)]
        r['skiWindow']=take(w,'bands vis wind fzlFt snowLevelMaxFt snowLevelSrc tourSnowIn nwacWind nwacText')
        r['estimatedDepthIn']=d.get('depthIn')
    if mode=='models':
        i=z['days'].index(d)
        r['modelWindows']={m['label']:m['days'][i] for m in z.get('models') or [] if len(m.get('days') or [])>i}
        r['consensus']=take(w,'modelMedianIn modelMinIn modelMaxIn modelCount nwsSnowIn agree slrRange fzlFt vis')
        r['calendarEnsemble']=e
    if mode=='layers':
        sp=d.get('snowpack') or (z.get('snowpack') if day==data['days'][0] else {}) or {}
        r['modelOnly']=take(sp,'asOf depthIn concerns stack layers')
        r['surface'] = take(d.get('surface') or {},'labelEn aspects evidence snow24In snow72In lastEvent')
        r['wind']=wind
    if mode=='why':
        r.update(take(d,'parts snowReasons windPen depthIn'))
        r['vis']=vis
    return r

def observations(z,data,now):
    def station(s):
        a=take(s,'name url time hours tempF tempElev windMph windDirDeg gustMph snow24In snowDerived snowElev depthIn swe24In gustMax24Mph windElev rainIn densityPct slrSrc slrRange storm')
        a['timeCheck']=freshness(s.get('time'),now,6)
        return a
    lat,lon=z['point']
    def km(s): return 111.2*math.hypot(s['lat']-lat,(s['lon']-lon)*math.cos(math.radians(lat)))
    nearby=sorted((s for s in data.get('snotel') or [] if s.get('lat') and s.get('lon') and km(s)<=30),key=km)
    return dict(stations=[station(s) for s in z.get('nwacStations') or []],
                nearbySnotel=[dict(station(s),km=round(km(s),1)) for s in nearby[:2]],
                periods=z.get('today'),recentReanalysis=(z.get('recap') or [])[:7])

def area(z,days,now,mode,data,live,na=False):
    av=z.get('av' if na else 'nwac') or {}
    o={'id':z['id'],'name':z['name'],'bulletin':av.get('link'),'zone':av.get('zone')}
    if na:
        o.update(take(z,'region tz skiFt topFt ensAt'))
        o['ensembleTimeCheck']=freshness(z.get('ensAt'),now,24)
        if mode not in ['board','outlook','why','models','snow','hazard']:
            return dict(o,error='NA_has_ensemble_and_regional_outlook_only')
    else:
        o.update(page=SITE+'#'+z['id'],bandsFt=z.get('bands'))
        p=z.get('pass') or {}
        if p: o['passNow']=take(p,'name closed chains traction updated')
        if mode in ('snow','weather','models','access'):
            o['point']=take(z.get('nws') or {},'gridElevFt updated office')
            o['links']=z.get('links')
        if mode=='observed': return dict(o,**observations(z,data,now))
        if mode=='field':
            return dict(o,observationFeed=take(data.get('observations') or {},'reused fetched'),
                        reports=[take(x,'date place km elevFt observer flags avs text') for x in (z.get('observations') or [])[:5]],
                        photos=(z.get('photos') or [])[:3])
        if mode=='access':
            o.update(road=p or None,notes=z.get('roadNotes'),roadPages=z.get('roadPages'),
                     cams=z.get('camPages'),cameraSources=[take(x,'titleEn link') for x in (z.get('cams') or [])[:6]])
        if mode=='weather':
            office=(z.get('nws') or {}).get('office')
            o['forecastDiscussion']=(data.get('afd') or {}).get(office)
            o['nwacWeather']=data.get('mwf')
        if mode=='layers': o['currentNWAC']=hazard(z,now.astimezone(PT).date().isoformat(),now,live,False,True)
    if mode=='outlook': o['weeks']=z.get('weeks')
    o['days']=[board(z,x,now,mode,data,live,na) for x in days]
    return o

def digest(z,days):
    results=[]
    for date in days:
        row=dated(z.get('days'),date)
        if not row:
            results.append({'date':date,'error':'date_unavailable'})
            continue
        results.append(take(row,'date roadBlocked skiIndex newSnowIn newSnowSource slr visibility modelAgreement freezingLevelFt'))
    return dict(id=z['id'],name=z['zone'],page=z.get('link'),bulletin=z.get('nwacForecast'),
                note='digest only: no verified bulletin or sensor provenance',road=z.get('road'),days=results)

def resolve(q,zones):
    key=q.casefold().strip()
    for z in zones:
        if key in [z['id'],(z.get('name') or z.get('zone','')).casefold()]: return z
    return None

def report(args,now):
    na=args.na
    short={} if na else load_feed('brief')
    full=load_feed('na' if na else 'latest')
    if not na and (not full or freshness(full.get('generated'),now)!='within_window') and freshness(short.get('generated'),now)=='within_window':
        full={}
    src=full or short
    if not src: raise ValueError('data_unavailable: check official sources')
    age=freshness(src.get('generated'),now)
    out=dict(generated=src['generated'],asOf=now.isoformat(timespec='minutes'),timeCheck=age,
             feed=src['_url'],credit=CREDIT,site=SITE,region='NA' if na else 'WA')
    if args.list:
        return dict(out,zones=[take(z,'id name region zone') for z in src['zones']])
    if age!='within_window':
        return dict(out,error='do_not_use_as_current_forecast')
    if not full: out['degraded']='brief only, verify ALL time windows and official sources'
    if full and not na:
        out['nwacWeatherIssued']=(full.get('mwf') or {}).get('issued')
        out['feedFailures']=[k for k,v in (full.get('status') or {}).items() if v.get('fail')]
        if short.get('generated')!=full.get('generated'): out['notice']='digest missing or build differs, used full only'
    if args.zones==['all']: chosen=src['zones']
    else:
        chosen=[]
        for q in args.zones:
            z=resolve(q,src['zones'])
            if z is None: raise ValueError('unknown zone '+q+'; use --list or --na --list')
            if z not in chosen: chosen.append(z)
    live={}
    if full and not na and (args.mode in ('hazard','layers') or args.verify):
        live=official(sorted({z['nwac']['zone'] for z in chosen if (z.get('nwac') or {}).get('zone')}))
        out['verifiedZones']=list(live)
    out['areas']=[]
    for z in chosen:
        tz=ZoneInfo(z['tz']) if na and z.get('tz') else PT
        dates=when(args.date,now,tz)
        out['areas'].append(area(z,dates,now,args.mode,src,live,na) if full else digest(z,dates))
    return out

if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('zones',nargs='*',default=['all'],help='zone IDs, or all')
    p.add_argument('--list',action='store_true')
    p.add_argument('--na',action='store_true')
    p.add_argument('--verify',action='store_true',help='check NWAC data directly')
    p.add_argument('--date',default='tomorrow',help='today, tomorrow, weekend, +N or local YYYY-MM-DD, comma-separated')
    p.add_argument('--mode',choices=MODES,default='board')
    args=p.parse_args()
    try:
        print(json.dumps(report(args,dt.datetime.now(UTC)),ensure_ascii=False,allow_nan=False,separators=(',',':')))
    except (OSError,ValueError,KeyError,TypeError,AttributeError,IndexError,OverflowError) as e:
        print(json.dumps({'error':str(e)[:160],'fallback':SITE+'data/brief.md'}))
        sys.exit(2)
