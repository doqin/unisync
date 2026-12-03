// Kiểm thử GET /api/badges?ids=… (huy hiệu của nhiều người trong một lần gọi) với Supabase giả.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import express from 'express';
import { createBadgesRouter } from '../src/routes/badges.js';
import { errorHandler } from '../src/middleware/error.js';

const MIN = 60_000;
const NOW = Date.parse('2026-12-20T10:00:00+07:00');
const [A, B, C] = [randomUUID(), randomUUID(), randomUUID()];
const rows = [
  { user_id: A, id: randomUUID(), started_at: new Date(NOW - 120 * MIN).toISOString(), duration_minutes: 60 },
];
let queries = 0;

/** Supabase giả cho study_sessions: đủ select/in/gte/order/range. */
const fakeDb = () => ({
  from(table) {
    assert.equal(table, 'study_sessions');
    queries += 1;
    let ids = [];
    const q = {
      select: () => q,
      in: (_c, v) => { ids = v; return q; },
      gte: () => q,
      order: () => q,
      range: async (from, to) => ({ data: rows.filter((r) => ids.includes(r.user_id)).slice(from, to + 1), error: null }),
    };
    return q;
  },
});

let server, base;
before(async () => {
  const app = express();
  app.use('/api/badges', createBadgesRouter({ db: fakeDb, now: () => NOW }));
  app.use(errorHandler);
  await new Promise((resolve) => { server = app.listen(0, resolve); });
  base = `http://127.0.0.1:${server.address().port}/api/badges`;
});
after(() => server.close());

const get = async (qs) => {
  const res = await fetch(`${base}${qs}`);
  return { status: res.status, body: await res.json() };
};

test('badges: trả mảng huy hiệu cao nhất mỗi chuỗi của từng người; người không có phiên → []; một truy vấn cho cả lô', async () => {
  queries = 0;
  const { status, body } = await get(`?ids=${A},${B},${C}`);
  assert.equal(status, 200);
  assert.deepEqual(Object.keys(body.badges).sort(), [A, B, C].sort());
  assert.deepEqual(body.badges[A].map((b) => b.key), ['focus_60']);
  assert.deepEqual(body.badges[B], []);
  assert.deepEqual(body.badges[C], []);
  assert.equal(queries, 1);
});

test('badges: id trùng được gộp; thiếu ids, id sai dạng hoặc quá 50 id → 400', async () => {
  const dup = await get(`?ids=${A},${A}`);
  assert.deepEqual(Object.keys(dup.body.badges), [A]);
  assert.equal((await get('')).status, 400);
  assert.equal((await get('?ids=khong-phai-uuid')).status, 400);
  assert.equal((await get(`?ids=${Array.from({ length: 51 }, () => randomUUID()).join(',')}`)).status, 400);
});
