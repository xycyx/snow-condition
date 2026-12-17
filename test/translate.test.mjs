import test from 'node:test';
import assert from 'node:assert/strict';
import { batches, parseJsonAnswer, translateGithubModels, trId } from '../scripts/translate.mjs';

test('batches split by size', () => {
  const items = [1, 2, 3].map(i => ({ id: String(i), text: 'x'.repeat(100) }));
  assert.equal(batches(items, 250).length, 2);
});

test('parseJsonAnswer tolerates code fences', () => {
  assert.deepEqual(parseJsonAnswer('```json\n{"a":"甲"}\n```'), { a: '甲' });
});

test('translateGithubModels stops at rate limit and keeps what it got', async () => {
  const items = [{ id: trId('a'.repeat(40)), text: 'a'.repeat(40) }, { id: trId('b'.repeat(40)), text: 'b'.repeat(40) }];
  let n = 0;
  const fetchImpl = async (url, opt) => {
    n++;
    if (n === 1) {
      const ids = Object.keys(JSON.parse(JSON.parse(opt.body).messages[1].content));
      return { ok: true, status: 200, text: async () => JSON.stringify({ choices: [{ message: { content: JSON.stringify({ [ids[0]]: '中文' }) } }] }) };
    }
    return { ok: false, status: 429, text: async () => 'rate limited' };
  };
  const r = await translateGithubModels(items, { token: 't', maxChars: 40, fetchImpl });
  assert.equal(r.done, 1);
  assert.equal(r.left, 1);
  assert.match(r.errors[0], /429/);
});
