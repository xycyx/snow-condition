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
  if (!d) return label + ' (no forecast)';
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
  return parts.join(', ');
}

export function handoff({ feed, zones, date, na, en, focus, now = Date.now() }) {
  if (!zones.length || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return '';
  const subject = en ? ['snow quality', 'visibility', 'first chair'] : ['雪质', '能见度', '第一趟'];
  const question = en
    ? 'Snow Princess · ' + date + ' local, focus on ' + subject[focus] + '. In 3 lines give the takeaway, evidence and uncertainty. No terrain safety judgments. For touring check the official avalanche bulletin.'
    : 'Snow Princess · 当地 ' + date + '，关注' + subject[focus] + '。中文三行说结论、依据和不确定性。勿判断坡面安全，场外需核对官方雪崩预报。';
  const link = site + 'data/' + (na ? 'na.json' : 'brief.md');
  const lines = [question, 'Source: WA backcountry snow by xycyx · ' + link];
  if (!fresh(feed.generated, now, 12)) {
    lines.push(zones.map(z => z.name).join(' / ') + ' — stale snapshot. Fetch current data or state unavailable.');
  } else {
    lines.push('Model estimates ' + feed.generated + ' (? = unknown)');
    for (const z of zones) lines.push(summary(z, date, na, now));
  }
  lines.push('Verify missing or stale data. Cite sources.');
  return lines.join('\n');
}

export function mount(box, { feed, index, na, en, fmtDay }) {
  const t = (zh, eng) => en ? eng : zh;
  const dates = na ? feed.zones.find(z => z.days?.length)?.days.map(d => d.date).slice(0, 7) : feed.days;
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
  const first = select('ask-first', t('区域', 'Area'), areas, last('ask-first') || (na ? 'whistler' : 'crystal'));
  const other = select('ask-other', t('对比', 'Compare'), [['', t('只看一个', 'None')], ...areas], last('ask-other') ?? '');
  const day = select('ask-date', t('当地日期', 'Local date'), dates.map(d => [d, fmtDay(d)]), dates[index]);
  const topics = [['0', t('雪质', 'Snow quality')]];
  if (!na) topics.push(['1', t('能见度', 'Visibility')], ['2', t('第一趟', 'First chair')]);
  const focus = select('ask-focus', t('优先看', 'Focus'), topics, last('ask-focus'));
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
    for (const opt of other.options) opt.disabled = opt.value === first.value;
    if (first.value === other.value) other.value = '';
    const zones = [first.value, other.value].filter(Boolean).map(id => feed.zones.find(z => z.id === id));
    text.value = handoff({ feed, zones, date: day.value, na, en, focus: +focus.value });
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
