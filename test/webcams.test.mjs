import test from 'node:test';
import assert from 'node:assert/strict';
import { pickCamImages } from '../scripts/webcams.mjs';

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
