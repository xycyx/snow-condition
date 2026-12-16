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

// What a camera image looks like: big, and named or captioned like one; not a logo or a banner.
const CAMWORD = /cam|webcam|snapshot|roundshot|live|stake|current|latest|summit|base|peak|ridge|paradise|view/i;
const NOT = /logo|icon|sprite|avatar|banner|hero|social|facebook|instagram|twitter|badge|sponsor|map[-_]|trail-?map|ad[-_]|promo|placeholder/i;

/** Pick camera-like images from one page's images: [{src, w, h, alt, title}] → [{img, title}] */
export function pickCamImages(imgs, pageUrl, limit = 6) {
  const seen = new Set();
  return imgs
    .filter(i => i.src && /^https:\/\//.test(i.src) && i.w >= 480 && i.h >= 240 && i.w / i.h <= 8)
    .filter(i => !NOT.test(i.src) && !NOT.test(i.alt || ''))
    .filter(i => CAMWORD.test(i.src) || CAMWORD.test(i.alt || '') || CAMWORD.test(i.title || ''))
    .filter(i => { const k = i.src.split('?')[0]; if (seen.has(k)) return false; seen.add(k); return true; })
    .slice(0, limit)
    .map(i => ({ img: i.src, title: (i.alt || i.title || '').trim().slice(0, 60) || new URL(pageUrl).hostname.replace(/^www\./, ''), link: pageUrl }));
}

async function main() {
  const cfg = JSON.parse(await readFile(join(root, 'config/zones.json'), 'utf8'));
  const { chromium } = require('playwright');
  const browser = await chromium.launch();
  const result = {};
  for (const z of cfg.zones) {
    for (const url of z.camPages || []) {
      const page = await browser.newPage({ viewport: { width: 1400, height: 1800 } });
      try {
        await page.goto(url, { waitUntil: 'networkidle', timeout: 45000 }).catch(() => page.waitForTimeout(5000));
        // Lazy-loaded images: scroll through the page once.
        for (let y = 0; y < 6; y++) { await page.mouse.wheel(0, 1500); await page.waitForTimeout(700); }
        const frames = page.frames();
        const imgs = [];
        for (const f of frames) {
          const list = await f.evaluate(() => [...document.images].map(i => ({ src: i.currentSrc || i.src, w: i.naturalWidth, h: i.naturalHeight, alt: i.alt, title: i.title || i.closest('figure,li,div')?.querySelector('h2,h3,h4,figcaption,.title')?.textContent || '' }))).catch(() => []);
          imgs.push(...list);
        }
        const cams = pickCamImages(imgs, url);
        (result[z.id] ||= []).push(...cams);
        console.log(`${z.id}: ${url} → ${cams.length} cameras (of ${imgs.length} images)`);
        for (const c of cams) console.log(`   + ${c.title} | ${c.img}`);
        const kept = new Set(cams.map(c => c.img));
        for (const i of imgs.filter(i => i.w >= 300 && !kept.has(i.src)).slice(0, 12)) console.log(`   - ${i.w}x${i.h} ${(i.alt || '').slice(0, 40)} | ${String(i.src).slice(0, 140)}`);
      } catch (e) {
        console.log(`${z.id}: ${url} failed: ${e.message}`);
      }
      await page.close();
    }
  }
  await browser.close();
  await writeFile(out, JSON.stringify({ fetched: new Date().toISOString(), zones: result }));
}

if (import.meta.url === `file://${process.argv[1]}`) main();
