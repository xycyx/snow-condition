import test from 'node:test';
import assert from 'node:assert/strict';
import { batches, parseJsonAnswer } from '../scripts/translate.mjs';

test('batches split by size', () => {
  const items = [1, 2, 3].map(i => ({ id: String(i), text: 'x'.repeat(100) }));
  assert.equal(batches(items, 250).length, 2);
});

test('parseJsonAnswer tolerates code fences', () => {
  assert.deepEqual(parseJsonAnswer('```json\n{"a":"甲"}\n```'), { a: '甲' });
});
