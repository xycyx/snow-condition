// Language: Chinese (default for Chinese browsers) or English. Stored in localStorage; switching reloads.
(() => {
  let lang;
  try { lang = localStorage.getItem('wa-lang'); } catch {}
  if (lang !== 'zh' && lang !== 'en') lang = (navigator.language || '').toLowerCase().startsWith('zh') ? 'zh' : 'en';
  const EN = lang === 'en';
  window.LANG = lang;
  /** T('中文', 'English') */
  window.T = (zh, en) => (EN ? en : zh);
  /** Pick the English twin of a server field when there is one: tx(obj, 'label') → obj.labelEn or obj.label. */
  window.tx = (o, k) => (o == null ? '' : EN ? (o[k + 'En'] ?? o.en ?? o[k]) : o[k]);
  window.VERDICT_EN = { 推荐: 'Go', 可以考虑: 'Maybe', 谨慎: 'Caution', 不推荐: 'Avoid', 路不通: 'Road closed', 无雪崩预报: 'No avalanche rating', 无预报: 'No forecast' };
  window.verdict = v => (EN ? window.VERDICT_EN[v] || v : v);
  document.documentElement.lang = EN ? 'en' : 'zh-CN';
  // Static text: elements carry the English version in data-en.
  const apply = () => {
    if (EN) for (const el of document.querySelectorAll('[data-en]')) el.innerHTML = el.dataset.en;
    for (const el of document.querySelectorAll('[data-en-aria]')) if (EN) el.setAttribute('aria-label', el.dataset.enAria);
    if (EN && document.title) document.title = document.querySelector('title')?.dataset.en || 'Washington Backcountry';
    const b = document.getElementById('lang');
    if (b) {
      b.textContent = EN ? '中文' : 'EN';
      b.title = EN ? '切换到中文' : 'Switch to English';
      b.onclick = () => { try { localStorage.setItem('wa-lang', EN ? 'zh' : 'en'); } catch {} location.reload(); };
    }
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', apply); else apply();
})();
