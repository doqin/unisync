// Kiểm thử lưu phiên tập trung và thống kê (FR-STU-04, FR-STU-05) với Supabase giả, không cần CSDL thật.
import test, { after, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import express from 'express';
import { createStudyRouter } from '../src/routes/study.js';
import { computeStats, sessionId } from '../src/lib/study.js';
import { errorHandler } from '../src/middleware/error.js';

const MIN = 60_000;
const DAY = 24 * 60 * MIN;
const vn = (s) => Date.parse(`${s}+07:00`);
/** Phiên hoàn thành vào thời điểm `end` (ms). */
const endingAt = (end, minutes = 25) => ({ started_at: new Date(end - minutes * MIN).toISOString(), duration_minutes: minutes });
/** Phiên hoàn thành vào lúc `end` (giờ Việt Nam). */
const done = (end, minutes) => endingAt(vn(end), minutes);

// ───── Thống kê ─────

test('thống kê: chưa có phiên nào thì tất cả bằng 0', () => {
  const zero = { minutes: 0, sessions: 0 };
  const { daily, ...summary } = computeStats([], vn('2026-12-09T10:00:00'));
  assert.equal(daily.length, 30);
  assert.ok(daily.every((d) => d.minutes === 0 && d.sessions === 0));
  assert.deepEqual(summary, {
    today: zero, week: zero, month: zero, streak: { current: 0, longest: 0, today_done: false },
  });
});

test('thống kê: ngày đổi lúc 00:00 giờ Việt Nam, tính theo lúc hoàn thành', () => {
  const s = computeStats([
    done('2026-12-08T23:59:59', 30),
    done('2026-12-09T00:00:00', 25), // bắt đầu 23:35 ngày 08 nhưng hoàn thành ngày 09
  ], vn('2026-12-09T00:30:00')); // theo UTC vẫn là ngày 08
  assert.deepEqual(s.today, { minutes: 25, sessions: 1 });
  assert.deepEqual(s.week, { minutes: 55, sessions: 2 });
  assert.deepEqual(s.streak, { current: 2, longest: 2, today_done: true });
});

test('thống kê: tuần bắt đầu thứ Hai, kể cả khi hôm nay là Chủ nhật hoặc thứ Hai', () => {
  const sessions = [
    done('2026-12-06T23:00:00', 10), // Chủ nhật tuần trước
    done('2026-12-07T01:00:00', 20), // thứ Hai
    done('2026-12-13T09:00:00', 40), // Chủ nhật
  ];
  assert.deepEqual(computeStats(sessions, vn('2026-12-13T23:59:00')).week, { minutes: 60, sessions: 2 });
  assert.deepEqual(computeStats(sessions.slice(0, 2), vn('2026-12-07T02:00:00')).week, { minutes: 20, sessions: 1 });
});

test('thống kê: tháng theo lịch; tuần có thể vắt qua hai tháng', () => {
  const s = computeStats([
    done('2026-11-30T23:30:00', 10), // thứ Hai, tháng trước
    done('2026-12-01T00:10:00', 20), // theo UTC vẫn là 30/11
  ], vn('2026-12-01T01:00:00'));
  assert.deepEqual(s.month, { minutes: 20, sessions: 1 });
  assert.deepEqual(s.week, { minutes: 30, sessions: 2 });
});

test('streak: nhiều phiên một ngày tính một; hôm nay chưa học vẫn giữ chuỗi đến hôm qua, bỏ lỡ một ngày thì về 0', () => {
  const sessions = ['2026-12-07T08:00:00', '2026-12-08T08:00:00', '2026-12-08T20:00:00'].map((d) => done(d));
  assert.deepEqual(computeStats(sessions, vn('2026-12-08T23:59:59')).streak, { current: 2, longest: 2, today_done: true });
  assert.deepEqual(computeStats(sessions, vn('2026-12-09T23:59:59')).streak, { current: 2, longest: 2, today_done: false });
  assert.deepEqual(computeStats(sessions, vn('2026-12-10T00:00:00')).streak, { current: 0, longest: 2, today_done: false });
});

test('streak: chuỗi dài nhất khác chuỗi hiện tại, qua năm mới, không phụ thuộc thứ tự', () => {
  const sessions = ['2027-01-04', '2026-12-31', '2026-12-30', '2027-01-01', '2027-01-03'].map((d) => done(`${d}T12:00:00`));
  assert.deepEqual(computeStats(sessions, vn('2027-01-04T13:00:00')).streak, { current: 2, longest: 3, today_done: true });
});

test('biểu đồ: đủ 30 ngày gần nhất theo giờ Việt Nam, cũ → mới, gộp phiên cùng ngày, bỏ ngày ngoài khoảng', () => {
  const { daily } = computeStats([
    done('2026-11-09T23:59:59', 99), // ngay trước khoảng 30 ngày
    done('2026-11-10T00:00:00', 10),
    done('2026-12-08T12:00:00', 20),
    done('2026-12-09T00:10:00', 25),
    done('2026-12-09T00:40:00', 30),
  ], vn('2026-12-09T01:00:00')); // theo UTC vẫn là ngày 08
  assert.equal(daily.length, 30);
  assert.deepEqual(daily[0], { date: '2026-11-10', minutes: 10, sessions: 1, labels: [] });
  assert.deepEqual(daily.slice(-3), [
    { date: '2026-12-07', minutes: 0, sessions: 0, labels: [] },
    { date: '2026-12-08', minutes: 20, sessions: 1, labels: [] },
    { date: '2026-12-09', minutes: 55, sessions: 2, labels: [] },
  ]);
  assert.equal(daily.reduce((sum, d) => sum + d.minutes, 0), 85);
});


test('biểu đồ: nhãn theo từng ngày, gộp không phân biệt hoa thường, nhiều phút trước, bỏ phiên không nhãn', () => {
  const at = (end, minutes, label) => ({ ...done(end, minutes), label });
  const { daily } = computeStats([
    at('2026-12-09T08:00:00', 25, 'Giải tích'),
    at('2026-12-09T09:00:00', 50, '  Lập trình Web '),
    at('2026-12-09T10:00:00', 25, 'giải tích'),
    at('2026-12-09T11:00:00', 25, null),
    at('2026-12-09T12:00:00', 25, '   '),
    at('2026-12-08T12:00:00', 30, 'Anh văn'),
  ], vn('2026-12-09T13:00:00'));
  assert.deepEqual(daily.at(-1).labels, [{ label: 'Giải tích', minutes: 50 }, { label: 'Lập trình Web', minutes: 50 }]);
  assert.deepEqual(daily.at(-2).labels, [{ label: 'Anh văn', minutes: 30 }]);
  assert.equal(daily.at(-1).sessions, 5);
});
test('sessionId: là UUID, cố định theo người dùng và thời điểm', () => {
  const [a, b] = [randomUUID(), randomUUID()];
  assert.match(sessionId(a, 1), /^[0-9a-f]{8}-[0-9a-f]{4}-8[0-9a-f]{3}-a[0-9a-f]{3}-[0-9a-f]{12}$/);
  assert.equal(sessionId(a, 1), sessionId(a, 1));
  assert.notEqual(sessionId(a, 1), sessionId(b, 1));
  assert.notEqual(sessionId(a, 1), sessionId(a, 2));
});

// ───── API ─────

const USER = randomUUID();
const OTHER = randomUUID();
const NOW = vn('2026-12-09T10:00:00');

let rows, ranges, user, server, base;

/** Supabase giả: đủ các hàm mà phần phiên của routes/study.js dùng. */
const fakeDb = () => ({
  from(table) {
    assert.equal(table, 'study_sessions');
    let userId;
    const q = {
      upsert: async (row, opts) => {
        assert.deepEqual(opts, { onConflict: 'id', ignoreDuplicates: true });
        if (!rows.some((x) => x.id === row.id)) rows.push(row);
        return { error: null };
      },
      select: () => q,
      eq: (column, v) => { assert.equal(column, 'user_id'); userId = v; return q; },
      order: () => q,
      range: async (from, to) => {
        ranges.push([from, to]);
        return { data: rows.filter((x) => x.user_id === userId).slice(from, to + 1), error: null };
      },
    };
    return q;
  },
});

before(async () => {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => { req.user = { id: user }; next(); }); // thay cho requireAuth
  app.use('/api/study', createStudyRouter({ db: fakeDb, now: () => NOW }));
  app.use(errorHandler);
  await new Promise((resolve) => { server = app.listen(0, resolve); });
  base = `http://127.0.0.1:${server.address().port}/api/study`;
});
after(() => server.close());
beforeEach(() => { rows = []; ranges = []; user = USER; });

const post = async (body) => {
  const res = await fetch(`${base}/sessions`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
  });
  return { status: res.status, body: await res.json() };
};
const stats = async () => (await fetch(`${base}/stats`)).json();

test('lưu phiên: ghi đúng người dùng, nhãn được cắt khoảng trắng', async () => {
  const body = { ...done('2026-12-09T09:59:00'), label: '  Giải tích  ' };
  const { status, body: out } = await post(body);
  assert.equal(status, 201);
  assert.deepEqual(rows, [{ ...body, id: out.id, user_id: USER, label: 'Giải tích' }]);
});

test('lưu phiên: nhãn không bắt buộc, rỗng thành null', async () => {
  await post(done('2026-12-09T08:00:00'));
  await post({ ...done('2026-12-09T09:00:00'), label: '   ' });
  assert.deepEqual(rows.map((x) => x.label), [null, null]);
});

test('lưu phiên: gửi lại không tạo trùng; người khác cùng thời điểm vẫn lưu riêng', async () => {
  const body = done('2026-12-09T09:00:00');
  assert.equal((await post(body)).status, 201);
  assert.equal((await post(body)).status, 201);
  assert.equal(rows.length, 1);
  user = OTHER;
  assert.equal((await post(body)).status, 201);
  assert.deepEqual(rows.map((x) => x.user_id), [USER, OTHER]);
});

test('lưu phiên: đồng hồ client nhanh vài phút thì kéo về hiện tại và vẫn chống trùng; nhanh nhiều → 409', async () => {
  const body = done('2026-12-09T10:05:00');
  assert.equal((await post(body)).status, 201);
  assert.equal((await post(body)).status, 201);
  assert.deepEqual(rows.map((x) => x.started_at), [endingAt(NOW).started_at]);
  assert.equal((await post(done('2026-12-09T10:05:01'))).status, 409);
});

test('lưu phiên: kết thúc quá 7 ngày → 400', async () => {
  assert.equal((await post(endingAt(NOW - 7 * DAY))).status, 201);
  assert.equal((await post(endingAt(NOW - 7 * DAY - 1000))).status, 400);
});

test('lưu phiên: dữ liệu sai hoặc trường lạ bị từ chối', async () => {
  const ok = done('2026-12-09T09:00:00');
  for (const bad of [
    {}, { ...ok, started_at: 'hôm nay' }, { ...ok, started_at: 123 }, { ...ok, duration_minutes: 0 },
    { ...ok, duration_minutes: 181 }, { ...ok, duration_minutes: 2.5 }, { ...ok, duration_minutes: '25' },
    { ...ok, label: 'x'.repeat(101) }, { ...ok, user_id: OTHER }, { ...ok, id: randomUUID() },
  ]) assert.equal((await post(bad)).status, 400, JSON.stringify(bad));
  assert.deepEqual(rows, []);
});

test('GET /stats: chỉ tính phiên của chính mình', async () => {
  await post(done('2026-12-09T09:00:00', 50));
  user = OTHER;
  assert.equal((await stats()).today.sessions, 0);
  user = USER;
  const once = { minutes: 50, sessions: 1 };
  const { daily, badges, badge_progress: progress, ...summary } = await stats(); // huy hiệu có test riêng bên dưới
  assert.ok(badges && progress);
  assert.deepEqual(daily.at(-1), { date: '2026-12-09', ...once, labels: [] });
  assert.deepEqual(summary, {
    today: once, week: once, month: once, streak: { current: 1, longest: 1, today_done: true },
  });
});

test('GET /stats: đọc hết khi có hơn 1000 phiên', async () => {
  rows = Array.from({ length: 1001 }, () => ({ ...done('2026-12-09T09:00:00', 1), user_id: USER }));
  assert.equal((await stats()).today.sessions, 1001);
  assert.deepEqual(ranges, [[0, 999], [1000, 1999]]);
});

test('huy hiệu: /stats trả danh mục có trạng thái và tiến độ; không ghi thêm dòng nào', async () => {
  await post(done('2026-12-09T09:00:00', 60));
  const before = rows.length;
  const s = await stats();
  assert.equal(rows.length, before);
  assert.deepEqual(s.badge_progress, { focus_minutes_30d: 60, current_streak: 1 });
  assert.equal(s.badges.length, 8);
  assert.deepEqual(s.badges.filter((b) => b.earned).map((b) => b.key), ['focus_60']);
  assert.deepEqual(Object.keys(s.badges[0]).sort(), ['description', 'earned', 'key', 'label', 'threshold', 'tier', 'track']);
});
