// Kiểm thử cài đặt Pomodoro (FR-STU-02) với Supabase giả, không cần CSDL thật.
import test, { after, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import express from 'express';
import { createStudyRouter } from '../src/routes/study.js';
import { errorHandler } from '../src/middleware/error.js';

const USER = randomUUID();
const VALID = { focus: 50, short_break: 10, long_break: 30, long_break_every: 3 };

let updates, server, base;

const fakeDb = () => ({
  from(table) {
    assert.equal(table, 'profiles');
    let patch, id;
    const q = {
      update: (p) => ((patch = p), q),
      eq: (column, v) => { assert.equal(column, 'id'); id = v; return q; },
      select: () => q,
      single: async () => { updates.push({ id, patch }); return { data: patch, error: null }; },
    };
    return q;
  },
});

before(async () => {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => { req.user = { id: USER }; next(); }); // thay cho requireAuth
  app.use('/api/study', createStudyRouter({ db: fakeDb }));
  app.use(errorHandler);
  await new Promise((resolve) => { server = app.listen(0, resolve); });
  base = `http://127.0.0.1:${server.address().port}/api/study`;
});
after(() => server.close());
beforeEach(() => { updates = []; });

const put = async (body) => {
  const res = await fetch(`${base}/settings`, {
    method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
  });
  return { status: res.status, body: await res.json() };
};

test('cài đặt Pomodoro: chỉ ghi pomodoro_settings vào hồ sơ của chính mình', async () => {
  const { status, body } = await put(VALID);
  assert.equal(status, 200);
  assert.deepEqual(body, VALID);
  assert.deepEqual(updates, [{ id: USER, patch: { pomodoro_settings: VALID } }]);
});

test('cài đặt Pomodoro: nhận giá trị ở hai đầu giới hạn', async () => {
  for (const ok of [
    { focus: 1, short_break: 1, long_break: 1, long_break_every: 1 },
    { focus: 180, short_break: 60, long_break: 120, long_break_every: 12 },
  ]) assert.equal((await put(ok)).status, 200, JSON.stringify(ok));
});

test('cài đặt Pomodoro: giá trị ngoài giới hạn, sai kiểu, thiếu hoặc lạ bị từ chối', async () => {
  const { focus: _focus, ...missing } = VALID;
  for (const bad of [
    {}, missing,
    { ...VALID, focus: 0 }, { ...VALID, focus: 181 }, { ...VALID, focus: 25.5 }, { ...VALID, focus: '25' }, { ...VALID, focus: null },
    { ...VALID, short_break: 61 }, { ...VALID, long_break: 121 }, { ...VALID, long_break_every: 13 },
    { ...VALID, role: 'admin' },
  ]) assert.equal((await put(bad)).status, 400, JSON.stringify(bad));
  assert.deepEqual(updates, []);
});
