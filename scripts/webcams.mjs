#!/usr/bin/env node
// Ski-area and park webcams. Most of these pages build their camera images with scripts, so the image
// addresses aren't fixed: this opens each official webcam page (config/zones.json → camPages) in a
// headless browser, as a visitor would, and keeps the large camera images the page shows. Direct image
// addresses in extraCams are checked separately by build-data.mjs.
// Usage: node scripts/webcams.mjs out.json
import { readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = process.argv[2] || 'cams.json';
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

async function scan(page, url) {
  await page.goto(url, { waitUntil: 'networkidle', timeout: 45000 }).catch(() => page.waitForTimeout(5000));
  // Lazy-loaded images: scroll through the page once.
  for (let y = 0; y < 6; y++) { await page.mouse.wheel(0, 1500); await page.waitForTimeout(700); }
  const imgs = [], iframes = [], links = [];
  for (const f of page.frames()) {
    const r = await f.evaluate(() => ({
      imgs: [
        ...[...document.images].map(i => ({ src: i.currentSrc || i.src, w: i.naturalWidth, h: i.naturalHeight, alt: i.alt,
          title: i.title || i.closest('figure,li,div')?.querySelector('h2,h3,h4,figcaption,.title')?.textContent || '' })),
        // Video players: the poster is usually the latest still.
        ...[...document.querySelectorAll('video[poster]')].map(v => ({ src: new URL(v.poster, location.href).href, w: v.clientWidth, h: v.clientHeight, alt: v.title || v.getAttribute('aria-label') || '', title: 'live' })),
      ],
      iframes: [...document.querySelectorAll('iframe')].map(f => f.src).filter(Boolean),
      links: [...document.querySelectorAll('a[href]')].map(a => ({ href: a.href, text: a.textContent.trim().slice(0, 60) })),
    })).catch(() => ({ imgs: [], iframes: [], links: [] }));
    imgs.push(...r.imgs); iframes.push(...r.iframes); links.push(...r.links);
  }
  return { imgs, iframes, links };
}

function logPage(id, url, cams, imgs, iframes) {
  console.log(`${id}: ${url} → ${cams.length} cameras (of ${imgs.length} images)`);
  for (const c of cams) console.log(`   + ${c.title} | ${c.img}`);
  const kept = new Set(cams.map(c => c.img));
  for (const i of imgs.filter(i => i.w >= 300 && !kept.has(i.src)).slice(0, 10)) console.log(`   - ${i.w}x${i.h} ${(i.alt || '').slice(0, 40)} | ${String(i.src).slice(0, 140)}`);
  for (const f of [...new Set(iframes)].slice(0, 8)) console.log(`   iframe ${f.slice(0, 140)}`);
}

async function main() {
  const cfg = JSON.parse(await readFile(join(root, 'config/zones.json'), 'utf8'));
  const { chromium } = require('playwright');
  const browser = await chromium.launch();
  const result = {}, checked = {};
  for (const z of cfg.zones) {
    for (const url of z.camPages || []) {
      const page = await browser.newPage({ viewport: { width: 1400, height: 1800 } });
      try {
        const { imgs, iframes, links } = await scan(page, url);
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
  await writeFile(out, JSON.stringify({ fetched: new Date().toISOString(), zones: result, checked }));
}

if (import.meta.url === `file://${process.argv[1]}`) main();
