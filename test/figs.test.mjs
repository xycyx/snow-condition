import test from 'node:test';
import assert from 'node:assert/strict';
import { pickFigs, FIGS } from '../scripts/figs.mjs';

test('pickFigs follows what the discussions talk about', () => {
  const d = { mwf: { synopsis: 'A strong atmospheric river arrives Friday with a warm front, then a cold front and a Puget Sound convergence zone Saturday.' }, afd: {}, brief: { strip: [] } };
  const ids = pickFigs(d, 4).map(x => x.id);
  assert.deepEqual(ids.slice(0, 3), ['wvp', 'radar', 'sfc']);
  assert.ok(ids.every(id => FIGS[id]));
});

test('pickFigs: inversion week leads with the sounding; quiet week still gets a picture', () => {
  assert.equal(pickFigs({ mwf: { synopsis: 'High pressure ridge with a strong inversion and valley fog.' }, afd: {} })[0].id, 'ua500');
  assert.ok(pickFigs({ mwf: { synopsis: 'Strong inversion and valley fog.' }, afd: {} }).some(x => x.id === 'sounding'));
  assert.equal(pickFigs({}, 2).length, 2);
});
