#!/usr/bin/env node
// Ski-area and park webcams. Most of these pages build their camera images with scripts, so the image
// addresses aren't fixed: this opens each official webcam page (config/zones.json → camPages) in a
// headless browser, as a visitor would, and keeps the large camera images the page shows. Direct image
// addresses in extraCams are checked here too. Live-video players get an hourly screenshot (site/cams/) and,
// where the player allows other sites to embed it, a live button on the dashboard.
// Usage: node scripts/webcams.mjs out.json
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = process.argv[2] || 'cams.json';
// Screenshots of live players go into the site itself (deployed each run, not committed).
const shotDir = process.env.CAM_SHOT_DIR || join(root, 'site/cams');
const require = createRequire(import.meta.url);

// What a camera image looks like: big, and named or captioned like one; not a logo, banner or placeholder.
// Marketing photos often have scenic alt text ("view of the summit"), so only camera words count.
const CAMWORD = /cam|snapshot|roundshot|live|stake|current|latest/i;
const NOT = /logo|icon|sprite|avatar|banner|hero|social|facebook|instagram|twitter|badge|sponsor|map[-_]|trail-?map|ad[-_]|promo|placeholder|offline|inactive|blank|\.svg(\?|$)/i;
// Alt text that says nothing about which camera it is.
const GENERIC = /^(shared image|live camera snapshot|webcam|image|live cam|camera)$/i;

/** A short name for a camera: its alt text, else its file name without the site's own name. */
export function camTitle(i, pageUrl) {
  const alt = (i.alt || i.title || '').replace(/\s+/g, ' ').trim();
  if (alt && !GENERIC.test(alt)) return alt.slice(0, 60);
  const host = new URL(pageUrl).hostname.replace(/^www\./, '');
  const brand = host.split('.')[0].replace(/^ski/, '');
  let f = decodeURIComponent(new URL(i.src).pathname.split('/').filter(Boolean).pop() || '').replace(/\.\w+$/, '');
  if (/^(default|image|current|latest|snapshot)$/i.test(f)) f = /roundshot/.test(i.src) ? 'Roundshot 360°' : '';
  f = f.replace(new RegExp(brand, 'i'), '').replace(/[-_]+/g, ' ').trim();
  return f || alt || host;
}

/** Pick camera-like images from one page's images: [{src, w, h, alt, title}] → [{img, title, link}] */
export function pickCamImages(imgs, pageUrl, limit = 8) {
  const seen = new Set();
  return imgs
    .filter(i => i.src && /^https:\/\//.test(i.src) && i.w >= 480 && i.h >= 240 && i.w / i.h <= 8)
    .filter(i => !NOT.test(i.src) && !NOT.test(i.alt || ''))
    .filter(i => CAMWORD.test(i.src) || CAMWORD.test(i.alt || '') || CAMWORD.test(i.title || ''))
    .filter(i => { const k = i.src.split('?')[0]; if (seen.has(k)) return false; seen.add(k); return true; })
    .slice(0, limit)
    .map(i => ({ img: i.src, title: camTitle(i, pageUrl), link: pageUrl }));
}

// Live-camera players embedded on the official pages (video, no still image to link to).
const LIVE = /camstreamer\.com\/embed|player\.brownrice\.com\/embed|verkada\.com\/.*embed|youtube(-nocookie)?\.com\/embed|ipcamlive\.com|rtsp\.me\/embed|angelcam\.com|earthcam\.com\/.*embed|livestream|\/embed\/.*cam/i;
const ADS = /demdex|adsrvr|doubleclick|flashtalking|googletag|facebook|shim\.html|sitecontext|recaptcha|accessoticketing/i;
export const isLivePlayer = src => LIVE.test(src || '') && !ADS.test(src || '');

/** Can another site (github.io) put this player in an iframe? Reads X-Frame-Options / CSP frame-ancestors. */
export function embeddable(headers) {
  const xfo = (headers['x-frame-options'] || '').toLowerCase();
  if (/deny|sameorigin/.test(xfo)) return false;
  const fa = /frame-ancestors([^;]*)/i.exec(headers['content-security-policy'] || '');
  if (!fa) return true;
  const v = fa[1].trim();
  return v === '*' || /(^|\s)(\*|https:|https:\/\/\*\.github\.io|https:\/\/xycyx\.github\.io)(\s|$)/.test(v);
}

/** Screenshot a live player; returns {file, std} or null. Shrinks to ≤ 960 px wide JPEG via a canvas. */
async function shootPlayer(browser, page, sel, file) {
  const el = page.locator('iframe').nth(sel);
  await el.scrollIntoViewIfNeeded().catch(() => {});
  // Let the stream start: wait for a playing <video> inside the player (up to 15 s), then a moment more.
  const frame = await (await el.elementHandle())?.contentFrame();
  if (frame) {
    await frame.evaluate(() => { const v = document.querySelector('video'); if (v) { v.muted = true; v.play?.().catch(() => {}); } }).catch(() => {});
    let ready = await frame.waitForFunction(() => { const v = document.querySelector('video'); return !v || v.readyState >= 2; }, null, { timeout: 15000 }).then(() => true).catch(() => false);
    // Some players wait for a click on their play overlay.
    if (!ready) {
      await el.click({ timeout: 5000 }).catch(() => {});
      ready = await frame.waitForFunction(() => { const v = document.querySelector('video'); return !v || v.readyState >= 2; }, null, { timeout: 20000 }).then(() => true).catch(() => false);
    }
  }
  const video = frame ? await frame.evaluate(() => { const v = document.querySelector('video'); return v ? `video rs${v.readyState} ns${v.networkState} err${v.error?.code || 0} ${v.paused ? 'paused' : 'playing'} t${v.currentTime.toFixed(1)} ${v.videoWidth}x${v.videoHeight} src ${(v.currentSrc || v.src || '').slice(0, 70)} poster ${(v.poster || '').slice(0, 90)} | ${document.body?.innerText?.replace(/\s+/g, ' ').slice(0, 60)}` : `no video; ${document.body?.innerText?.replace(/\s+/g, ' ').slice(0, 60)}`; }).catch(e => 'eval ' + e.message.slice(0, 40)) : 'no frame';
  // A player whose video never started shows a play screen, an error or a bot check (YouTube asks data-centre
  // visitors to sign in): that is not the camera's picture, so no still. The ▶ button still works for a real visitor.
  if (frame && await frame.evaluate(() => { const v = document.querySelector('video'); return !!v && v.readyState < 2; }).catch(() => false))
    return { file: null, std: 0, video, hash: '-' };
  await page.waitForTimeout(2500);
  const png = await el.screenshot({ type: 'png', timeout: 15000 }).catch(() => null);
  if (!png) return null;
  const conv = await browser.newPage();
  try {
    const r = await conv.evaluate(async b64 => {
      const im = new Image(); im.src = 'data:image/png;base64,' + b64; await im.decode();
      const k = Math.min(1, 960 / im.width), c = document.createElement('canvas');
      c.width = Math.round(im.width * k); c.height = Math.round(im.height * k);
      const g = c.getContext('2d'); g.drawImage(im, 0, 0, c.width, c.height);
      const d = g.getImageData(0, 0, c.width, c.height).data; let m = 0, m2 = 0, n = 0;
      for (let i = 0; i < d.length; i += 16) { const y = (d[i] + d[i + 1] + d[i + 2]) / 3; m += y; m2 += y * y; n++; }
      m /= n;
      // 8×8 average hash, to tell apart stills that are really the same play-button screen.
      const t = document.createElement('canvas'); t.width = 8; t.height = 8; const tg = t.getContext('2d'); tg.drawImage(c, 0, 0, 8, 8);
      const td = tg.getImageData(0, 0, 8, 8).data, ys = []; for (let i = 0; i < td.length; i += 4) ys.push((td[i] + td[i + 1] + td[i + 2]) / 3);
      const avg = ys.reduce((a, b) => a + b) / 64, hash = BigInt('0b' + ys.map(y => (y > avg ? 1 : 0)).join('')).toString(16);
      return { hash, jpg: c.toDataURL('image/jpeg', 0.75).split(',')[1], std: Math.sqrt(Math.max(0, m2 / n - m * m)), w: c.width, h: c.height };
    }, png.toString('base64'));
    // Near-uniform frame = black player, spinner or error screen: not worth showing.
    if (r.std < 12) return { file: null, std: r.std, video, hash: r.hash };
    await writeFile(file, Buffer.from(r.jpg, 'base64'));
    return { file, std: r.std, w: r.w, h: r.h, video, hash: r.hash };
  } finally { await conv.close(); }
}

async function scan(page, url) {
  await page.goto(url, { waitUntil: 'networkidle', timeout: 45000 }).catch(() => page.waitForTimeout(5000));
  // Lazy-loaded images: scroll through the page once.
  for (let y = 0; y < 6; y++) { await page.mouse.wheel(0, 1500); await page.waitForTimeout(700); }
  const imgs = [], iframes = [], links = [], live = [];
  for (const f of page.frames()) {
    const r = await f.evaluate(() => ({
      imgs: [
        ...[...document.images].map(i => ({ src: i.currentSrc || i.src, w: i.naturalWidth, h: i.naturalHeight, alt: i.alt,
          title: i.title || i.closest('figure,li,div')?.querySelector('h2,h3,h4,figcaption,.title')?.textContent || '' })),
        // Video players: the poster is usually the latest still.
        ...[...document.querySelectorAll('video[poster]')].map(v => ({ src: new URL(v.poster, location.href).href, w: v.clientWidth, h: v.clientHeight, alt: v.title || v.getAttribute('aria-label') || '', title: 'live' })),
      ],
      iframes: [...document.querySelectorAll('iframe')].map(f => f.src).filter(Boolean),
      live: [...document.querySelectorAll('iframe')].map((f, k) => {
        const r = f.getBoundingClientRect();
        const box = f.closest('figure,li,article,section,div');
        let title = f.title || '';
        // Headings right around the player, else the first line of the smallest block of text around it.
        for (let el = f.parentElement, up = 0; el && up < 3 && !title; el = el.parentElement, up++)
          title = el.querySelector('h2,h3,h4,h5,h6,figcaption')?.textContent?.trim() || '';
        for (let el = f.parentElement, up = 0; el && up < 7 && !title; el = el.parentElement, up++) {
          const lines = (el.innerText || '').split('\n').map(x => x.trim()).filter(Boolean);
          if (lines.length && lines.join(' ').length < 400) title = lines[0];
        }
        if (!title) { const hs = [...document.querySelectorAll('h1,h2,h3,h4,h5,h6')].filter(h => h.compareDocumentPosition(f) & Node.DOCUMENT_POSITION_FOLLOWING); title = hs.pop()?.textContent?.trim() || ''; }
        const ctx = (f.closest('div')?.parentElement?.parentElement?.innerText || '').replace(/\s+/g, ' ').slice(0, 80);
        return { src: f.src, k, w: Math.round(r.width), h: Math.round(r.height), title: title.replace(/\s+/g, ' ').slice(0, 60), ctx };
      }),
      links: [...document.querySelectorAll('a[href]')].map(a => ({ href: a.href, text: a.textContent.trim().slice(0, 60) })),
    })).catch(() => ({ imgs: [], iframes: [], links: [], live: [] }));
    imgs.push(...r.imgs); iframes.push(...r.iframes); links.push(...r.links);
    if (f === page.mainFrame()) live.push(...(r.live || []));
  }
  return { imgs, iframes, links, live };
}

function logPage(id, url, cams, imgs, iframes) {
  console.log(`${id}: ${url} → ${cams.length} cameras (of ${imgs.length} images)`);
  for (const c of cams) console.log(`   + ${c.title} | ${c.img}`);
  const kept = new Set(cams.map(c => c.img));
  for (const i of imgs.filter(i => i.w >= 300 && !kept.has(i.src)).slice(0, 10)) console.log(`   - ${i.w}x${i.h} ${(i.alt || '').slice(0, 40)} | ${String(i.src).slice(0, 140)}`);
  for (const f of [...new Set(iframes)].slice(0, 8)) console.log(`   iframe ${f.slice(0, 140)}`);
}

/**
 * Lines from an NPS road / alerts page that mention the zone's road (words): table rows, list items, paragraphs and
 * alert boxes, de-duplicated, at most 8. → [string]
 */
export function roadLines(blocks, words) {
  const re = new RegExp(words.map(w => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'), 'i');
  const out = [];
  for (const b of blocks) {
    // NPS alert boxes repeat their labels ("Alert, Severity, closure,") and the title: drop both.
    let t = b.replace(/\s+/g, ' ').replace(/\bAlert,\s*Severity,\s*[\w -]+?,\s*/gi, '').trim();
    const half = t.match(/^(.{12,120}?) \1\b/);
    if (half) t = t.slice(half[1].length + 1);
    if (t.length < 12 || t.length > 600 || !re.test(t)) continue;
    if (out.some(o => o.includes(t) || t.includes(o))) { const k = out.findIndex(o => t.includes(o)); if (k >= 0 && t.length < 400) out[k] = t; continue; }
    out.push(t);
  }
  return out.slice(0, 8);
}

async function main() {
  const cfg = JSON.parse(await readFile(join(root, 'config/zones.json'), 'utf8'));
  const { chromium } = require('playwright');
  // Google Chrome (preinstalled on GitHub's Ubuntu runners) plays H.264 live streams; Playwright's Chromium can't.
  const browser = await chromium.launch({ channel: 'chrome' }).catch(() => chromium.launch());
  await mkdir(shotDir, { recursive: true });
  const result = {}, checked = {}, roads = {};
  for (const z of cfg.zones) {
    // NPS road status / alerts: the lines about this zone's road, read as a visitor's browser shows them.
    for (const rp of z.roadPages || []) {
      if (!/^https:\/\//.test(rp.url)) continue;
      const page = await browser.newPage();
      try {
        // NPS pages keep loading widgets: don't wait for the network to go quiet, give the alerts a few seconds.
        const res = await page.goto(rp.url, { waitUntil: 'domcontentloaded', timeout: 45000 });
        await page.waitForTimeout(5000);
        const blocks = await page.$$eval('main tr, main li, main p, main h2, main h3, [class*="alert" i], [id*="alert" i], table tr',
          els => els.map(e => e.innerText || '').filter(Boolean));
        const lines = roadLines(blocks, rp.words || []);
        roads[z.id] = [...(roads[z.id] || []), { url: rp.url, label: rp.label, labelEn: rp.labelEn, status: res?.status(), lines }];
        console.log(`${z.id}: road page ${rp.url} → HTTP ${res?.status()}, ${blocks.length} blocks, ${lines.length} lines`);
        for (const l of lines) console.log(`   · ${l.slice(0, 200)}`);
      } catch (e) { console.log(`${z.id}: road page ${rp.url} failed: ${e.message.split('\n')[0]}`); }
      await page.close();
    }
    for (const url of z.camPages || []) {
      const page = await browser.newPage({ viewport: { width: 1400, height: 1800 } });
      try {
        const { imgs, iframes, links, live } = await scan(page, url);
        let cams = pickCamImages(imgs, url);
        logPage(z.id, url, cams, imgs, iframes);
        // Nothing on the page itself: follow a few of its own links that look like camera pages.
        if (!cams.length) {
          const host = new URL(url).hostname;
          const next = [...new Set(links.filter(l => { try { return new URL(l.href).hostname === host; } catch { return false; } })
            .filter(l => /webcam|[-_/]cams?\b|camera/i.test(l.href + ' ' + l.text)).map(l => l.href.split('#')[0]))].filter(h => h !== url).slice(0, 4);
          console.log(`   follow: ${next.join(' ') || '(no camera links)'}`);
          for (const n of next) {
            const r = await scan(page, n);
            const c = pickCamImages(r.imgs, n);
            logPage(z.id, n, c, r.imgs, r.iframes);
            cams.push(...c);
          }
        }
        // Live players: attach to a still of the same camera if there is one, else screenshot the player.
        const players = live.filter(l => isLivePlayer(l.src) && l.w >= 240 && l.h >= 135);
        for (const [n, l] of players.entries()) {
          if (cams.length >= 8) break;
          let embed = false;
          try { embed = embeddable((await page.request.get(l.src, { timeout: 15000 })).headers()); } catch {}
          const slug = (new URL(l.src).pathname.split('/').filter(Boolean).pop() || '').toLowerCase();
          const still = slug.length > 4 && cams.find(c => (c.img || '').toLowerCase().includes(slug));
          if (still) { Object.assign(still, { live: l.src, embed }); console.log(`   live ${slug} → still, embed ${embed}`); continue; }
          const file = join(shotDir, `${z.id}-${n + 1}.jpg`);
          const shot = await shootPlayer(browser, page, l.k, file).catch(e => (console.log(`   shot failed: ${e.message}`), null));
          console.log(`   live ${l.src.slice(0, 90)} "${l.title}" [${l.ctx}] → shot ${shot?.file ? 'ok' : 'blank/none'} (std ${shot?.std?.toFixed(1) ?? '-'}, hash ${shot?.hash}, ${shot?.video}), embed ${embed}`);
          if (shot?.file || embed) cams.push({ img: shot?.file ? `cams/${z.id}-${n + 1}.jpg` : null, shot: !!shot?.file,
            title: l.title || `${new URL(url).hostname.replace(/^www\./, '')} ${n + 1}`, link: url, live: l.src, embed });
        }
        (result[z.id] ||= []).push(...cams);
      } catch (e) {
        console.log(`${z.id}: ${url} failed: ${e.message}`);
      }
      await page.close();
    }
    // Direct links from extraCams: open each as a browser would; some sites refuse plain scripted requests.
    for (const c of z.extraCams || []) {
      if (!/^https:\/\//.test(c.img || '')) continue;
      const page = await browser.newPage();
      try {
        const res = await page.goto(c.img, { timeout: 20000 });
        const type = res?.headers()['content-type'] || '';
        checked[c.img] = res?.ok() && /^image\//.test(type) ? true : `${res?.status()} ${type}`.trim();
      } catch (e) { checked[c.img] = e.message.split('\n')[0]; }
      console.log(`${z.id}: direct ${c.img} → ${checked[c.img]}`);
      await page.close();
    }
  }
  await browser.close();
  await writeFile(out, JSON.stringify({ fetched: new Date().toISOString(), zones: result, checked, roads }));
}

if (import.meta.url === `file://${process.argv[1]}`) main();
