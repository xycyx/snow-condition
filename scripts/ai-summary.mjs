// AI summary of the day's data with Claude. Runs only when ANTHROPIC_API_KEY is set, and only when the
// inputs that matter (NWAC forecasts, the mountain weather issuance, the days shown) changed or the last
// summary is more than 6 hours old; otherwise the previous summary is reused.
import { createHash } from 'node:crypto';
import Anthropic from '@anthropic-ai/sdk';
import { afdSections } from './brief.mjs';
import { FIGS } from './figs.mjs';

const MODEL = 'claude-opus-5-5';
const MAX_AGE_H = 6;

export const SYSTEM = `You write the weather part of a dashboard for an experienced backcountry skier in Washington State. You describe; you do not decide. Never recommend a zone, rank zones or say where to go or not to go: the reader makes that call. Do not rate avalanche danger; NWAC's avalanche forecast is the authority and is shown elsewhere.

You get one JSON document: the NWAC forecaster's mountain weather ("nwacWeather"), the NWS forecast discussions ("nwsDiscussion"), and per zone the model numbers, station readings, recent field observations and the dashboard's own modelled layering.

HOW TO WRITE. Write the way an NWAC forecaster writes their discussion, not like a report or a textbook:
- Tell it as a story in time order: what is happening now, what comes next, what comes after. Use time words people use: "Thursday morning", "by Friday afternoon", "over the weekend".
- Lead with the main idea, then the detail. One idea per sentence. Short sentences. No run-on sentences joined by commas and semicolons.
- Plain words. Say "the snow line climbs to about 4,500 ft, so it rains at the lower trailheads", not a list of parameters.
- Few numbers: only the ones that change the picture (a snow line, a storm total, a strong wind). Round them ("about a foot", "around 4,500 ft"). Never stack several ranges or percentages in one sentence. Do not cite which model or office gave which number, unless forecasters disagree and that matters.
- Say how sure the forecasters are, in their words ("likely", "we're less sure about the timing").
- Say what it means on the snow: heavier snow on top of lighter, rain crust, wind loading, light snow on Sunday. Describe; don't advise.
- Name places the way skiers do (Snoqualmie, Stevens, the volcanoes, the east slopes).
- Chinese: natural spoken Chinese, the way a Chinese skier would explain it to a friend, not translated English. Short sentences, 。 often. Snow-science words that skiers say in English stay in English (SLR, wind slab, graupel, crust types); explain a weather term in plain words the first time instead of only giving the English in brackets.

WHAT TO WRITE:
- "headline": the week's weather in a few plain words, Chinese and English (e.g. "周五又暖又湿，周末转冷下大雪").
- "weatherBrief": the opening paragraph in Chinese, 4–6 short sentences, from "nwacWeather" first and "nwsDiscussion" second, checked against the numbers: storms and breaks, where it snows most, rain risk (snow line vs the zones' elevations), snow quality (snow-to-liquid "slr": under 8:1 wet and heavy, about 10:1 normal for the Cascades, 15:1 and up light), wind, warm spells.
- "weatherBriefEn": the same paragraph written in English (not a word-for-word translation).
- "discussion.points": 5–7 key points from the NWAC and NWS discussions, in time order, each with its source ("NWAC" / "NWS Seattle" / …) and a Chinese and an English version. One or two short sentences each. Faithful to what they wrote, including their confidence.
- "discussion.lesson": 3–5 short sections in Chinese for a skier who wants to understand mountain weather. Each takes one thing that is happening this week (e.g. why the snow line goes up Friday, why the east slopes get less, why the snow gets lighter behind the front) and explains it the way a forecaster would over a beer: what is going on, why, and how you would see it on the stations or in the next forecast. Start from this week's weather, not from a definition. Give the English name of the feature once. 100–200 Chinese characters each. Accurate meteorology. Only features that are in this forecast.
  Each lesson can point at one live NOAA image that shows it, the way Cliff Mass puts a satellite picture or a weather map next to his explanation: "fig" is one of ${Object.entries(FIGS).map(([k, f]) => `"${k}" (${f.en})`).join(', ')}, or "" if none fits; "figLook" says in Chinese, in one or two sentences, what to look for in that image this week (where the plume, front, trough, band or inversion should be). You cannot see the image: go by what the discussions say, and word it as what to look for, not as a description of the picture. Use each image at most once. Prefer the image that best shows the week's main feature for the first lesson.
  Also give each lesson in English for the English page: "titleEn", "bodyEn" (60–120 words, same content, plain English) and "figLookEn".
- "disagreements": for each item in "flagged", which way the models split and what that would mean, one or two plain sentences in Chinese.
- "obsNotes": for every item in "observationsToRead": its id, a one-sentence Chinese gist of what the observer found (surface, instability, weather, access; snow-science terms stay English), and 2–6 tags. Each tag: "zh" (short Chinese label; wind slab, rain crust, surface hoar, facets, graupel, wind buff, whiteout stay English), "en", and "kind": inst (shooting cracks, collapsing, avalanches, failed tests), ok (looked and found no instability), surf (snow surface), wx (weather), access (cover, obstacles, road/trail). Only what the text says.
- Use only the data given; if something is missing, say so instead of guessing.`;

export const SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['headline', 'weatherBrief', 'weatherBriefEn', 'discussion', 'obsNotes', 'disagreements'],
  properties: {
    headline: {
      type: 'object', additionalProperties: false, required: ['zh', 'en'],
      properties: { zh: { type: 'string' }, en: { type: 'string' } },
    },
    weatherBrief: { type: 'string', description: 'Opening paragraph in Chinese, short sentences in time order, like an NWAC forecaster discussion' },
    weatherBriefEn: { type: 'string', description: 'The same paragraph in English' },
    discussion: {
      type: 'object', additionalProperties: false, required: ['points', 'lesson'],
      properties: {
        points: {
          type: 'array',
          items: {
            type: 'object', additionalProperties: false, required: ['src', 'zh', 'en'],
            properties: { src: { type: 'string' }, zh: { type: 'string' }, en: { type: 'string' } },
          },
        },
        lesson: {
          type: 'array',
          items: {
            type: 'object', additionalProperties: false, required: ['title', 'body', 'fig', 'figLook', 'titleEn', 'bodyEn', 'figLookEn'],
            properties: { title: { type: 'string' }, body: { type: 'string' }, fig: { type: 'string', enum: ['', ...Object.keys(FIGS)] }, figLook: { type: 'string' }, titleEn: { type: 'string' }, bodyEn: { type: 'string' }, figLookEn: { type: 'string' } },
          },
        },
      },
    },
    disagreements: {
      type: 'array',
      items: {
        type: 'object', additionalProperties: false, required: ['zone', 'date', 'why'],
        properties: { zone: { type: 'string' }, date: { type: 'string' }, why: { type: 'string' } },
      },
    },
    obsNotes: {
      type: 'array',
      items: {
        type: 'object', additionalProperties: false, required: ['id', 'gist', 'tags'],
        properties: {
          id: { type: 'string' }, gist: { type: 'string' },
          tags: {
            type: 'array',
            items: {
              type: 'object', additionalProperties: false, required: ['zh', 'en', 'kind'],
              properties: { zh: { type: 'string' }, en: { type: 'string' }, kind: { type: 'string', enum: ['inst', 'ok', 'surf', 'wx', 'access'] } },
            },
          },
        },
      },
    },
  },
};

const trim = (s, n) => (s && s.length > n ? s.slice(0, n) + '…' : s || null);

/** Compact view of the data for the prompt. */
export function summaryInput(data) {
  const flagged = data.zones.flatMap(z => z.days.slice(0, 4).filter(d => d.wx?.agree?.level === 'poor').map(d => ({ zone: z.name, date: d.date, agreement: d.wx.agree.zh })));
  return {
    days: data.days.slice(0, 4),
    flagged,
    nwacWeather: data.mwf ? { issued: data.mwf.issued, synopsis: trim(data.mwf.synopsis, 1500), extended: trim(data.mwf.extended, 800) } : null,
    nwsDiscussion: Object.fromEntries(Object.entries(data.afd || {}).filter(([, v]) => v?.text).map(([k, v]) => {
      const sec = afdSections(v.text);
      return [k, { issued: v.issued, keyMessages: trim(sec['KEY MESSAGES'], 1200), synopsis: trim(sec.SYNOPSIS, 800), shortTerm: trim(sec['SHORT TERM'], 1500), longTerm: trim(sec['LONG TERM'], 1000) }];
    })),
    regionalSummary: data.brief?.text?.en,
    // Recent field observations near the zones, to tag and summarise one by one (obsNotes).
    observationsToRead: (() => {
      const seen = new Set();
      return data.zones.flatMap(z => (z.observations || []).filter(o => (o.km ?? 99) <= 25)).filter(o => !seen.has(o.id) && seen.add(o.id))
        .sort((a, b) => (b.date || '').localeCompare(a.date || '')).slice(0, 40)
        .map(o => ({ id: o.id, date: o.date, place: o.place, observer: o.observer, flags: o.flags, text: trim(o.text, 700) }));
    })(),
    zones: data.zones.map(z => ({
      zone: z.name,
      nwacZone: z.nwac?.zone,
      elevationFt: [z.baseFt, z.topFt],
      bottomLine: trim(z.nwac?.bottomLine, 500),
      problems: (z.nwac?.problems || []).map(p => ({ name: p.name, likelihood: p.likelihood, size: p.size, elevations: p.elev })),
      road: z.pass ? { closed: z.pass.closed, chains: z.pass.chains, restrictions: z.pass.restrictions.map(r => r.text) } : null,
      stations: (z.nwacStations || []).map(s => ({
        name: s.name, hoursAgo: s.time ? Math.round((Date.parse(data.generated) - Date.parse(s.time)) / 36e5) : null,
        snow24In: s.snow24In, swe24In: s.swe24In, densityPct: s.densityPct, rainIn: s.rainIn,
        tempF: s.tempF, tempRange24F: [s.tempMin24F, s.tempMax24F], gustMax24Mph: s.gustMax24Mph, depthIn: s.depthIn,
      })),
      recentObservations: (z.observations || []).filter(o => (o.km ?? 99) <= 25).slice(0, 4).map(o => ({
        date: o.date, place: o.place, elevFtEstimated: o.elevFt ?? null, observer: o.observer, flags: o.flags,
        avalanches: (o.avs || []).map(a => ({ aspect: a.aspect, elevFt: a.elevFt, size: a.size, problem: a.problem, trigger: a.trigger })),
        photoCaptions: (o.photos || []).map(p => p?.caption).filter(Boolean).slice(0, 3), text: trim(o.text, 350) })),
      past7Days: z.recap,
      // Layering the dashboard estimates from two weeks of model weather (a sketch, not a pit).
      modelSnowpack: z.snowpack ? {
        layersTopDown: z.snowpack.layers.slice(0, 5).map(l => l.kind === 'crust' ? { crust: l.type, date: l.t.slice(0, 10) }
          : { from: l.from.slice(0, 10), freshIn: l.freshIn, nowIn: l.thickIn, densityPct: l.densityPct, flags: l.flags }),
        olderSnowIn: z.snowpack.oldIn, concerns: z.snowpack.concerns.map(c => c.en),
      } : null,
      byDay: z.days.slice(0, 4).map(d => ({
        date: d.date, overall: d.score, verdict: d.verdict, safetyIndex: d.safety, snowIndex: d.snow, driveMin: d.driveMin,
        danger: d.danger,
        surface: d.surface ? { label: d.surface.label, solar: d.surface.solar?.label, evidence: d.surface.evidence } : null,
        newSnowIn: d.wx?.snowIn, newSnowRange: d.wx?.snowRange, snowSource: d.wx?.snowSrc,
        models: d.wx ? { median: d.wx.modelMedianIn, min: d.wx.modelMinIn, max: d.wx.modelMaxIn, n: d.wx.modelCount, rainModels: d.wx.rainModels, agreement: d.wx.agree?.zh } : null,
        ensemble: d.wx?.ens ? { p10: d.wx.ens.snow.p10, p50: d.wx.ens.snow.p50, p90: d.wx.ens.snow.p90, chanceRainPct: d.wx.ens.pRain } : null,
        slr: d.wx?.slr ?? d.wx?.ens?.slr ?? null, freezingLevelFt: d.wx?.fzlFt || null,
        snowLevelFt: d.wx?.snowLevelMaxFt, ridgeWindMph: d.wx?.windMph, gustMph: d.wx?.gustMaxMph, sky: d.wx?.skyAvg,
        nwacWeather: d.wx?.nwacText,
      })),
    })),
  };
}

export function inputKey(data) {
  const k = {
    days: data.days,
    mwf: data.mwf?.issued || null,
    afd: Object.values(data.afd || {}).map(v => v?.issued || null),
    nwac: data.zones.map(z => z.nwac?.published || null),
  };
  return createHash('sha256').update(JSON.stringify(k)).digest('hex').slice(0, 16);
}

/** Returns { summary, key, generated, model } or null. Reuses `previous` when still valid. */
export async function aiSummary(data, previous, log = console.log) {
  const key = inputKey(data);
  const fresh = previous?.ai?.key === key && Date.now() - Date.parse(previous.ai.generated) < MAX_AGE_H * 36e5;
  if (fresh) { log(`  AI 总结: 沿用 ${previous.ai.generated} 的结果`); return previous.ai; }
  if (!process.env.ANTHROPIC_API_KEY) return null;

  const client = new Anthropic();
  const response = await client.beta.messages.create({
    model: MODEL,
    max_tokens: 16000,
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    output_config: { effort: 'medium', format: { type: 'json_schema', schema: SCHEMA } },
    system: SYSTEM,
    messages: [{ role: 'user', content: JSON.stringify(summaryInput(data)) }],
  });
  if (response.stop_reason === 'refusal') throw new Error(`refused: ${response.stop_details?.category ?? 'unknown'}`);
  if (response.stop_reason === 'max_tokens') throw new Error('response cut off at max_tokens');
  const text = response.content.filter(b => b.type === 'text').map(b => b.text).join('');
  const summary = JSON.parse(text);
  log(`  AI 总结: 新生成（${response.model}，输入 ${response.usage.input_tokens} / 输出 ${response.usage.output_tokens} tokens）`);
  return { summary, key, generated: new Date().toISOString(), model: response.model };
}
