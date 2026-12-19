// Language: ?lang=zh|en in the address (shareable; en/ and zh/ redirect here), else the stored choice,
// else the browser language. Switching reloads with the new ?lang so the address can be copied as is.
(() => {
  let lang;
  const q = new URLSearchParams(location.search).get('lang');
  if (q === 'zh' || q === 'en') { lang = q; try { localStorage.setItem('wa-lang', q); } catch {} }
  else try { lang = localStorage.getItem('wa-lang'); } catch {}
  if (lang !== 'zh' && lang !== 'en') lang = (navigator.language || '').toLowerCase().startsWith('zh') ? 'zh' : 'en';
  const EN = lang === 'en';
  window.LANG = lang;
  /** T('中文', 'English') */
  window.T = (zh, en) => (EN ? en : zh);
  /** Pick the English twin of a server field when there is one: tx(obj, 'label') → obj.labelEn or obj.label. */
  window.tx = (o, k) => (o == null ? '' : EN ? (o[k + 'En'] ?? o.en ?? o[k]) : o[k]);
  // Verdicts describe the snow only (safety is shown separately). Keys are the data values.
  window.VERDICT_ZH = { 推荐: '雪很好', 可以考虑: '雪不错', 谨慎: '一般', 不推荐: '差', 路不通: '路不通', 无预报: '无预报' };
  window.VERDICT_EN = { 推荐: 'Great snow', 可以考虑: 'Good snow', 谨慎: 'Fair', 不推荐: 'Poor', 路不通: 'Road closed', 无预报: 'No forecast' };
  window.verdict = v => (EN ? window.VERDICT_EN : window.VERDICT_ZH)[v] || v;
  document.documentElement.lang = EN ? 'en' : 'zh-CN';
  const withLang = l => { const u = new URL(location.href); u.searchParams.set('lang', l); return u.pathname + u.search + u.hash; };
  if (q !== lang) try { history.replaceState(history.state, '', withLang(lang)); } catch {}
  // Static text: elements carry the English version in data-en.
  const apply = () => {
    if (EN) for (const el of document.querySelectorAll('[data-en]')) el.innerHTML = el.dataset.en;
    for (const el of document.querySelectorAll('[data-en-aria]')) if (EN) el.setAttribute('aria-label', el.dataset.enAria);
    if (EN && document.title) document.title = document.querySelector('title')?.dataset.en || 'Washington snow, the big picture';
    const b = document.getElementById('lang');
    if (b) {
      b.textContent = EN ? '中文' : 'EN';
      b.title = EN ? '切换到中文' : 'Switch to English';
      b.onclick = () => { const l = EN ? 'zh' : 'en'; try { localStorage.setItem('wa-lang', l); } catch {} location.href = withLang(l); };
    }
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', apply); else apply();
})();
