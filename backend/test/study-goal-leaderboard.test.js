// Kiểm thử mục tiêu học mỗi ngày (FR-STU-08) và bảng xếp hạng nhóm (FR-STU-09) với Supabase giả.
import test, { after, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import express from 'express';
import { createStudyRouter } from '../src/routes/study.js';
import { periodStart, rankLeaderboard } from '../src/lib/study.js';
import { errorHandler } from '../src/middleware/error.js';

const vn = (s) => Date.parse(`${s}+07:00`);

test('periodStart: tuần từ 00:00 thứ Hai, tháng từ ngày 1, theo giờ Việt Nam', () => {
  const now = vn('2026-12-09T10:00:00'); // thứ Tư
  assert.equal(periodStart('week', now), vn('2026-12-07T00:00:00'));
  assert.equal(periodStart('month', now), vn('2026-12-01T00:00:00'));
  // 00:30 thứ Hai giờ Việt Nam vẫn là Chủ nhật theo UTC
  assert.equal(periodStart('week', vn('2026-12-14T00:30:00')), vn('2026-12-14T00:00:00'));
  assert.equal(periodStart('week', vn('2026-12-13T23:59:00')), vn('2026-12-07T00:00:00'));
});

test('rankLeaderboard: nhiều phút trước, bằng phút cùng hạng và xếp theo tên', () => {
  const ranked = rankLeaderboard([
    { user_id: 'c', full_name: 'Chi', minutes: 30, sessions: 1 },
    { user_id: 'a', full_name: 'Bảo', minutes: 90, sessions: 3 },
    { user_id: 'b', full_name: 'An', minutes: 90, sessions: 2 },
    { user_id: 'd', full_name: 'Dũng', minutes: 10, sessions: 1 },
  ]);
  assert.deepEqual(ranked.map((r) => [r.user_id, r.rank]), [['b', 1], ['a', 1], ['c', 3], ['d', 4]]);
});

// ───── API ─────

const ME = randomUUID();
const PEER = randomUUID();
const GROUP = randomUUID();
const NOW = vn('2026-12-09T10:00:00');

let profile, members, leaderboardRows, rpcCalls, updates, server, base;

/** Supabase giả: đủ các bảng và hàm mà phần mục tiêu / bảng xếp hạng của routes/study.js dùng. */
const fakeDb = () => ({
  from(table) {
    const filters = {};
    let patch;
    const q = {
      select: () => q,
      update: (p) => ((patch = p), q),
      eq: (column, v) => ((filters[column] = v), q),
      in: async (column, ids) => {
        assert.equal(table, 'profiles');
        assert.equal(column, 'id');
        const names = { [ME]: 'Minh', [PEER]: 'Huy' };
        return { data: ids.map((id) => ({ id, full_name: names[id], avatar_url: null })), error: null };
      },
      maybeSingle: async () => {
        if (table === 'groups') return { data: filters.id === GROUP ? { id: GROUP } : null, error: null };
        assert.equal(table, 'group_members');
        return { data: members[filters.user_id] ?? null, error: null };
      },
      single: async () => {
        assert.equal(table, 'profiles');
        updates.push({ id: filters.id, patch });
        return { data: patch, error: null };
      },
    };
    return q;
  },
  rpc: async (name, args) => {
    assert.equal(name, 'study_leaderboard');
    rpcCalls.push(args);
    return leaderboardRows;
  },
  storage: { from: () => ({ createSignedUrls: async () => ({ data: [], error: null }) }) },
});

before(async () => {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => { req.user = { id: ME }; req.profile = profile; next(); }); // thay cho requireAuth
  app.use('/study', createStudyRouter({ db: fakeDb, now: () => NOW }));
  app.use(errorHandler);
  await new Promise((resolve) => { server = app.listen(0, resolve); });
  base = `http://127.0.0.1:${server.address().port}/study`;
});
after(() => server.close());
beforeEach(() => {
  profile = { id: ME, role: 'student', study_daily_goal: null };
  members = { [ME]: { status: 'approved', role: 'member' } };
  leaderboardRows = { data: [], error: null };
  rpcCalls = [];
  updates = [];
});

const putGoal = (body) => fetch(`${base}/goal`, {
  method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
});
const board = (query) => fetch(`${base}/leaderboard?${new URLSearchParams(query)}`);

test('PUT /goal: lưu số phút hoặc bỏ mục tiêu bằng null', async () => {
  let res = await putGoal({ minutes: 90 });
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { minutes: 90 });
  res = await putGoal({ minutes: null });
  assert.deepEqual(await res.json(), { minutes: null });
  assert.deepEqual(updates, [{ id: ME, patch: { study_daily_goal: 90 } }, { id: ME, patch: { study_daily_goal: null } }]);
});

test('PUT /goal: từ chối ngoài khoảng 5–720, số lẻ, thiếu trường hoặc trường lạ', async () => {
  for (const body of [{ minutes: 4 }, { minutes: 721 }, { minutes: 30.5 }, { minutes: '30' }, {}, { minutes: 30, x: 1 }]) {
    assert.equal((await putGoal(body)).status, 400, JSON.stringify(body));
  }
  assert.equal(updates.length, 0);
});

test('GET /leaderboard: xếp hạng, kèm hạng của mình và kỳ tính từ thứ Hai', async () => {
  leaderboardRows = { data: [{ user_id: ME, minutes: '50', sessions: '2' }, { user_id: PEER, minutes: '120', sessions: '4' }], error: null };
  const res = await board({ group_id: GROUP });
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.period, 'week');
  assert.equal(body.since, new Date(vn('2026-12-07T00:00:00')).toISOString());
  assert.deepEqual(body.items.map((i) => [i.rank, i.user.full_name, i.minutes, i.sessions]), [[1, 'Huy', 120, 4], [2, 'Minh', 50, 2]]);
  assert.deepEqual(body.me, { rank: 2, minutes: 50, sessions: 2 });
  assert.equal(body.total, 2);
  assert.equal(rpcCalls[0].p_group, GROUP);
  assert.equal(rpcCalls[0].p_since, body.since);
});

test('GET /leaderboard: chưa học tuần này thì không có hạng; kỳ tháng tính từ ngày 1', async () => {
  leaderboardRows = { data: [{ user_id: PEER, minutes: 30, sessions: 1 }], error: null };
  const body = await (await board({ group_id: GROUP, period: 'month' })).json();
  assert.equal(body.since, new Date(vn('2026-12-01T00:00:00')).toISOString());
  assert.deepEqual(body.me, { rank: null, minutes: 0, sessions: 0 });
});

test('GET /leaderboard: chỉ thành viên đã duyệt hoặc Admin xem được', async () => {
  members = { [ME]: { status: 'pending', role: 'member' } };
  assert.equal((await board({ group_id: GROUP })).status, 403);
  members = {};
  assert.equal((await board({ group_id: GROUP })).status, 403);
  profile = { ...profile, role: 'admin' };
  const res = await board({ group_id: GROUP });
  assert.equal(res.status, 200);
  assert.equal((await res.json()).me, null);
  assert.equal(rpcCalls.length, 1);
});

test('GET /leaderboard: nhóm không tồn tại → 404; tham số sai → 400', async () => {
  assert.equal((await board({ group_id: randomUUID() })).status, 404);
  assert.equal((await board({ group_id: 'abc' })).status, 400);
  assert.equal((await board({ group_id: GROUP, period: 'year' })).status, 400);
});

test('GET /leaderboard: CSDL chưa có hàm xếp hạng → 503 thay vì 500', async () => {
  leaderboardRows = { data: null, error: { code: 'PGRST202', message: 'not found' } };
  const res = await board({ group_id: GROUP });
  assert.equal(res.status, 503);
});
