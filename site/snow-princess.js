// Build a short, inspectable handoff locally. Never include arbitrary page text,
// observation narratives, the page URL, credentials or personal coordinates.
const site = 'https://xycyx.github.io/snow-condition/';
const hour = 3600000;
const fresh = (s, now, hours) => {
  const age = now - Date.parse(s);
  return age >= -hour / 4 && age <= hours * hour;
};
const find = (rows, date) => rows?.find(r => r.date === date);
const previous = date => new Date(Date.parse(date + 'T00:00:00Z') - 24 * hour).toISOString().slice(0, 10);
const num = n => Number.isFinite(n) ? n : '?';

function summary(z, date, na, now) {
  const label = z.name + ' ' + num(na ? z.skiFt : z.bands?.ski) + 'ft';
  if (na) {
    const e = find(z.ens, date);
    if (!e || !fresh(z.ensAt, now, 24)) return label + ' (no current ensemble)';
    return label + ' calendar day P10/50/90 ' + [e.p10, e.p50, e.p90].map(num).join('/') + 'in, SLR ' + num(e.slr);
  }
  const d = find(z.days, date);
  if (!d) {
    // Today after 3 pm: the board has moved on to tomorrow, so give what was measured instead.
    const r = find(z.recap, date);
    if (!r) return label + ' (no forecast)';
    const parts = [label + ' ' + date + ' so far (model hours corrected to station snow)', 'snow ' + num(r.snowIn) + 'in',
      'SLR ' + num(r.slr), num(r.tMinF) + '-' + num(r.tMaxF) + 'F', 'max gust ' + num(r.gustMax) + 'mph'];
    if (r.rainIn) parts.push('rain ' + r.rainIn + 'in');
    const st = (z.nwacStations || []).filter(x => Number.isFinite(x.snow24In)).slice(0, 2)
      .map(x => x.name + ' ' + x.snow24In + 'in/24h at ' + num(x.snowElev) + 'ft, ' + (x.time || '?'));
    if (st.length) parts.push('stations ' + st.join('; '));
    return parts.join(', ');
  }
  const w = d.wx;
  const night = find(z.halves, previous(date))?.night;
  const day = find(z.halves, date)?.day;
  const parts = [label];
  if (d.blocked || z.pass?.closed) parts.push('access flagged CLOSED');
  if (Number.isFinite(night?.snow)) parts.push('prior 18-06 ' + night.snow + 'in');
  if (Number.isFinite(day?.snow)) parts.push('06-18 ' + day.snow + 'in');
  parts.push('SLR ' + num(w?.bands?.ski?.slr ?? w?.slr),
    '07-16 whiteout ' + num(w?.vis?.whiteout) + '% of hours',
    'ridge mean ' + num(w?.wind?.bands?.top?.mph) + 'mph');
  if (w?.agree?.level === 'poor') parts.push('large model spread');
  const r = find(z.recap, date);
  if (r && !r.fc && Number.isFinite(r.snowIn)) parts.push('station-corrected local-day total so far ' + r.snowIn + 'in');
  return parts.join(', ');
}

const DANGER = ['no rating', '1 Low', '2 Moderate', '3 Considerable', '4 High', '5 Extreme'];
function avy(z, date, na) {
  if (na) return z.name + ' avalanche: read the local center\'s forecast (see na.json links)';
  const d = find(z.days, date)?.danger, n = z.nwac;
  const parts = [z.name + ' NWAC ' + (n?.zone || '?') + ' ' + date + ': ' + (d ? 'danger above/near/below treeline ' + [d.atl, d.ntl, d.btl].map(v => DANGER[v] || '?').join(' / ') : 'no rating for this date')];
  // The problems belong to the current bulletin only; say which day it covers.
  // Bulletins run 6 pm to 6 pm, so the local date an hour before expiry is the day they are for.
  const covers = n?.expires && new Date(Date.parse(n.expires) - hour).toLocaleDateString('en-CA', { timeZone: 'America/Los_Angeles' }) === date;
  if (n?.problems?.length && !covers) parts.push('avalanche problems for this date: not in this snapshot, read the bulletin');
  if (n?.problems?.length && covers) parts.push('problems (bulletin until ' + n.expires + '): ' + n.problems.map(p =>
    p.name + ' (' + [p.likelihood, p.size?.length ? 'size ' + p.size.join('-') : '', p.elev?.join('/'), (p.aspects?.length ?? 0) + ' of 24 aspect-elevation cells'].filter(Boolean).join(', ') + ')').join('; '));
  if (n?.link) parts.push(n.link);
  return parts.join(', ');
}

// Preset questions: [Chinese label, English label, Chinese question, English question]. {d} = the chosen date.
// Indices 0–2 keep their meaning (old links and tests use them); 'week' questions add the 7-day day/night snow.
export const QUESTIONS = [
  ['雪质', 'Snow quality', '{d} 雪质怎么样？新雪多少、轻还是重（SLR）、雪面会是什么样？', 'How is the snow on {d}? How much new snow, light or heavy (SLR), and what will the surface be like?'],
  ['能见度', 'Visibility', '{d} 能见度怎么样？会不会 whiteout 或平光，什么时候、哪里会好一点？', 'How is visibility on {d}? Whiteout or flat light, and when or where might it be better?'],
  ['第一趟', 'First chair', '{d} 早上第一趟会是什么样？前一晚下了多少、早上的风和气温？', 'What will first chair be like on {d}? Overnight snow, morning wind and temperature?'],
  ['昨晚下了多少', 'Overnight snow', '{d} 之前的那一晚下了多少雪？气象站实测和预报各是多少？', 'How much snow fell the night before {d}? Station measurements versus the forecast?'],
  ['这周哪天雪最好', 'Best day this week', '这周哪几天雪最好？按白天/夜间的降雪、雪质和能见度比较一下。', 'Which days this week have the best snow? Compare day and night snowfall, snow quality and visibility.', 'week'],
  ['会不会下雨', 'Rain or snow?', '{d} 雪线 / 冻结高度在哪？停车场和滑雪海拔会不会下雨？', 'Where are the snow line and freezing level on {d}? Will it rain at the trailhead or at skiing elevation?'],
  ['风', 'Wind', '{d} 风有多大？会把雪吹硬、吹走还是堆积，哪些坡向受影响？', 'How windy is it on {d}? Will the wind pack, strip or load the snow, and on which aspects?'],
  ['发雪友群', 'Message for my ski group', '帮我写一段发雪友群的话，讲 {d} 的雪况：结论、关键数字、注意事项和来源链接。', 'Write a short message for my ski group about {d}: the takeaway, key numbers, caveats and source links.'],
  ['雪崩', 'Avalanche', '{d} 的雪崩预报怎么说？各海拔的危险等级、主要雪崩问题（类型、坡向、海拔、可能性和规模）、NWAC 的要点，以及和前几天比有什么变化？', 'What does the avalanche forecast say for {d}? Danger by elevation, the main avalanche problems (type, aspects, elevations, likelihood and size), NWAC\'s key points, and what changed from the days before?', 'avy'],
];

export function handoff({ feed, zones, date, na, en, focus, all = false, now = Date.now() }) {
  if (!zones.length || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return '';
  const q = QUESTIONS[focus] || QUESTIONS[0];
  let ask = (en ? q[3] : q[2]).replace('{d}', en ? date : '当地 ' + date);
  if (all) ask += en ? (na ? ' Across all North American zones in the data.' : ' Across all Washington zones.') : (na ? '（北美所有区域）' : '（华盛顿州所有区域）');
  const link = site + 'data/' + (na ? 'na.json' : 'brief.md');
  const lines = [
    'Snow Princess · ' + ask,
    en ? 'Answer in English. Conclusion first, then the evidence (numbers with time, elevation and source) and what could change it. Describe the tradeoffs; do not decide where I should ski.'
      : '用中文回答。先给结论，再给依据（数字带时间、海拔和来源）和可能让结论变的因素。讲清取舍，但不要替我决定去哪。',
    en ? 'Before answering, read the Snow Princess workflow (plain text, nothing to install): ' + site + 'snow-princess/SKILL.md. Then read the latest data: ' + link + (na ? '' : ' (full data: ' + site + 'data/latest.json)') + '. Separate measured from forecast, and give the data time, elevation, source and uncertainty. If a read fails, say so and do not guess missing numbers.'
      : '回答前先读 Snow Princess 的工作流说明（纯文本，不用安装）：' + site + 'snow-princess/SKILL.md。再读最新数据：' + link + (na ? '' : '（完整数据：' + site + 'data/latest.json）') + '。区分实测和预报，注明数据时间、海拔、来源和不确定性。读取失败就直说，不要猜缺的数字。',
    'Source: WA backcountry snow by xycyx · ' + link,
  ];
  if (all && na) {
    lines.push('All ' + zones.length + ' zones: read ' + link + ' (too many to list here).');
  } else if (!fresh(feed.generated, now, 12)) {
    lines.push((all ? 'All zones' : zones.map(z => z.name).join(' / ')) + ' — stale snapshot. Fetch current data or state unavailable.');
  } else {
    lines.push('Model estimates ' + feed.generated + ' (? = unknown)');
    for (const z of zones) {
      if (!(all && q[4] === 'avy')) lines.push(summary(z, date, na, now));
      if (q[4] === 'avy') lines.push(avy(z, date, na));
      if (q[4] === 'week' && !na && z.halves?.length) lines.push(z.name + ' week, model median day 06-18 / night 18-06: ' + z.halves.slice(0, 7).map(h => h.date.slice(5) + ' ' + num(h.day?.snow) + '/' + num(h.night?.snow) + 'in').join(', '));
    }
  }
  lines.push('Verify missing or stale data. Cite sources.');
  return lines.join('\n');
}

export function mount(box, { feed, index, na, en, fmtDay }) {
  const t = (zh, eng) => en ? eng : zh;
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Los_Angeles' });
  let dates = na ? feed.zones.find(z => z.days?.length)?.days.map(d => d.date).slice(0, 7) : feed.days;
  // After 3 pm the board starts at tomorrow; today can still be asked about (what was measured).
  const addToday = !na && dates?.length && today < dates[0] && feed.zones.some(z => find(z.recap, today));
  if (addToday) dates = [today, ...dates];
  if (!dates?.length || !feed.zones?.length) {
    box.textContent = t('没有预报数据，请联网刷新。', 'Forecast unavailable. Refresh online.');
    return;
  }
  const same = box.dataset.region === (na ? 'na' : 'wa');
  const last = id => same ? box.querySelector('#' + id)?.value : null;
  const fields = document.createElement('div');
  fields.className = 'ask-fields';
  function select(id, title, pairs, value) {
    const label = document.createElement('label');
    label.textContent = title;
    const s = document.createElement('select');
    s.id = id;
    for (const [v, name] of pairs) s.add(new Option(name, v));
    if (pairs.some(([v]) => v === value)) s.value = value;
    label.append(s);
    fields.append(label);
    return s;
  }
  const areas = feed.zones.map(z => [z.id, z.name]);
  const ALL = '*';
  const first = select('ask-first', t('区域', 'Area'), [[ALL, na ? t('全北美', 'All of North America') : t('全州', 'All of Washington')], ...areas], last('ask-first') || (na ? 'whistler' : 'crystal'));
  const other = select('ask-other', t('对比', 'Compare'), [['', t('只看一个', 'None')], ...areas], last('ask-other') ?? '');
  const tomorrow = new Date(Date.parse(today + 'T12:00:00Z') + 24 * hour).toISOString().slice(0, 10);
  const tag = d => d === today ? t(' · 今天', ' · today') + (addToday ? t('（实测）', ' (measured)') : '') : d === tomorrow ? t(' · 明天', ' · tomorrow') : '';
  const day = select('ask-date', t('当地日期', 'Local date'), dates.map(d => [d, fmtDay(d) + tag(d)]), dates[index + (addToday ? 1 : 0)]);
  // North America has ensemble snow only, so only the snow questions make sense there.
  const topics = QUESTIONS.map((q, i) => [String(i), en ? q[1] : q[0]]).filter(([i]) => !na || i === '0' || i === '7' || i === '8');
  const focus = select('ask-focus', t('问题', 'Question'), topics, last('ask-focus'));
  const actions = document.createElement('div');
  actions.className = 'ask-actions';
  const open = document.createElement('a');
  open.target = '_blank';
  open.rel = 'noopener noreferrer';
  open.className = 'btn';
  open.textContent = t('打开 ChatGPT ↗', 'Open ChatGPT ↗');
  const copy = document.createElement('button');
  copy.type = 'button';
  copy.className = 'btn';
  copy.textContent = t('复制问题', 'Copy question');
  const hint = document.createElement('div');
  hint.className = 'fine';
  hint.textContent = t('链接含所选区域和公开预报。若未带入问题，请复制后粘贴到 ChatGPT。', 'The link includes your selection and public forecast. If the chat opens empty, copy and paste the question.');
  const preview = document.createElement('details');
  const title = document.createElement('summary');
  title.textContent = t('预览问题', 'Preview question');
  const text = document.createElement('textarea');
  text.readOnly = true;
  text.rows = 6;
  text.setAttribute('aria-label', title.textContent);
  preview.append(title, text);
  const status = document.createElement('span');
  status.setAttribute('role', 'status');
  actions.append(open, copy, status);
  box.replaceChildren(fields, actions, hint, preview);
  box.dataset.region = na ? 'na' : 'wa';
  delete box.dataset.loading;
  function refresh() {
    const all = first.value === ALL;
    other.disabled = all;
    for (const opt of other.options) opt.disabled = opt.value === first.value;
    if (first.value === other.value || all) other.value = '';
    const zones = all ? feed.zones : [first.value, other.value].filter(Boolean).map(id => feed.zones.find(z => z.id === id));
    text.value = handoff({ feed, zones, date: day.value, na, en, focus: +focus.value, all });
    open.href = 'https://chatgpt.com/?q=' + encodeURIComponent(text.value);
    status.textContent = '';
  }
  fields.onchange = refresh;
  open.onclick = refresh;
  copy.onclick = async () => {
    refresh();
    try {
      await navigator.clipboard.writeText(text.value);
      status.textContent = t('已复制', 'Copied');
    } catch {
      preview.open = true;
      text.focus();
      text.select();
      status.textContent = t('请手动复制', 'Copy the selected text');
    }
  };
  refresh();
}
