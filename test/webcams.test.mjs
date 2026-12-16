import test from 'node:test';
import assert from 'node:assert/strict';
import { pickCamImages, camTitle } from '../scripts/webcams.mjs';

test('pickCamImages keeps large camera images, drops logos, thumbnails and duplicates', () => {
  const got = pickCamImages([
    { src: 'https://x.com/cams/summit.jpg', w: 1280, h: 720, alt: '' },
    { src: 'https://x.com/img/logo.png', w: 800, h: 300, alt: 'webcam logo' },
    { src: 'https://x.com/a.jpg', w: 1200, h: 600, alt: 'Base area live cam' },
    { src: 'https://x.com/a.jpg?x=1', w: 1200, h: 600, alt: 'dup' },
    { src: 'https://x.com/thumb_cam.jpg', w: 200, h: 100, alt: 'cam' },
    { src: 'http://x.com/cam.jpg', w: 1200, h: 600, alt: 'cam' },
    { src: 'https://x.com/photo.jpg', w: 1200, h: 600, alt: 'Happy skiers' },
  ], 'https://x.com/webcams');
  assert.deepEqual(got.map(c => c.img), ['https://x.com/cams/summit.jpg', 'https://x.com/a.jpg']);
  assert.equal(got[1].title, 'Base area live cam');
  assert.equal(got[0].link, 'https://x.com/webcams');
});

test('camTitle names cameras from alt text or the file name', () => {
  const u = 'https://skiwhitepass.com/mountain-cams';
  assert.equal(camTitle({ src: 'https://skiwhitepass.com/webcam-posters/whitepasshighcamp.jpg?v=1', alt: 'Live camera snapshot' }, u), 'highcamp');
  assert.equal(camTitle({ src: 'https://streamer8.brownrice.com/cam-images/stevenspasssnowstake.jpg', alt: '' }, 'https://www.stevenspass.com/x'), 'snowstake');
  assert.equal(camTitle({ src: 'https://backend.roundshot.com/cams/abc/default', alt: 'Shared image' }, u), 'Roundshot 360°');
  assert.equal(camTitle({ src: 'https://www.nps.gov/webcams-mora/gh.jpg', alt: 'Visitor Center' }, u), 'Visitor Center');
});

test('pickCamImages drops placeholders and scenic marketing photos', () => {
  const got = pickCamImages([
    { src: 'https://www.stevenspass.com/Assets/images/components/webcam/webcam-offline.jpg', w: 1280, h: 720, alt: '' },
    { src: 'https://live4.brownrice.com/images/live.svg', w: 1280, h: 720, alt: '' },
    { src: 'https://cdn.sanity.io/images/x/summit/a.jpg', w: 1536, h: 768, alt: 'view of alpental lower mountain' },
  ], 'https://x.com/');
  assert.equal(got.length, 0);
});

test('live players and embedding headers', async () => {
  const { isLivePlayer, embeddable } = await import('../scripts/webcams.mjs');
  assert.ok(isLivePlayer('https://camstreamer.com/embed/abc?x=1'));
  assert.ok(isLivePlayer('https://player.brownrice.com/embed/stevenspasssnowstake'));
  assert.ok(!isLivePlayer('https://vailresorts.demdex.net/dest5.html'));
  assert.equal(embeddable({}), true);
  assert.equal(embeddable({ 'x-frame-options': 'SAMEORIGIN' }), false);
  assert.equal(embeddable({ 'content-security-policy': "default-src 'self'; frame-ancestors 'self'" }), false);
  assert.equal(embeddable({ 'content-security-policy': 'frame-ancestors *' }), true);
});
