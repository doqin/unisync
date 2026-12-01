// Kiểm thử hàng chờ phiên tập trung và việc gửi lên server (FR-STU-04).
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  advance, createTimer, parseTimer, pause, removePending, reset, setLabel, skipBreak, start, toSessionBody,
} from '../src/lib/pomodoro.js';
import { createStudySync } from '../src/lib/studySync.js';
import { formatMinutes } from '../src/lib/time.js';

const MIN = 60_000;
const T0 = 1_800_000_000_000;
const SHORT = { focus: 1, short_break: 1, long_break: 2, long_break_every: 2 };

// ───── Hàng chờ ─────

test('xong phiên tập trung thì vào hàng chờ với mốc kết thúc thật, dù xử lý trễ', () => {
  const s = advance(start(setLabel(createTimer(), '  Giải tích '), T0), T0 + 26 * MIN);
  assert.deepEqual(s.pending, [{ endedAt: T0 + 25 * MIN, minutes: 25, label: 'Giải tích' }]);
  assert.equal(s.label, '  Giải tích '); // giữ nguyên ô nhập cho phiên sau
});

test('tạm dừng không làm đổi thời lượng; mốc kết thúc tính cả lúc dừng', () => {
  const paused = pause(start(createTimer(), T0), T0 + 10 * MIN);
  const s = advance(start(paused, T0 + 60 * MIN), T0 + 75 * MIN);
  assert.deepEqual(s.pending, [{ endedAt: T0 + 75 * MIN, minutes: 25, label: '' }]);
});

test('trễ quá lâu chỉ ghi một phiên; nối nhiều phiên ngắn thì ghi đủ, không ghi giờ nghỉ', () => {
  assert.equal(advance(start(createTimer(), T0), T0 + 600 * MIN).pending.length, 1);
  const chained = advance(start(createTimer(SHORT), T0), T0 + 3.5 * MIN);
  assert.deepEqual(chained.pending.map((p) => p.endedAt), [T0 + MIN, T0 + 3 * MIN]);
});

test('đặt lại giữa phiên hoặc bỏ qua giờ nghỉ không ghi thêm phiên', () => {
  assert.deepEqual(reset(start(createTimer(), T0), T0 + 20 * MIN).pending, []);
  const inBreak = advance(start(createTimer(), T0), T0 + 25 * MIN);
  assert.equal(skipBreak(inBreak, T0 + 26 * MIN).pending.length, 1);
});

test('hàng chờ và nhãn còn nguyên sau khi tải lại; đọc được bản lưu cũ, bỏ mục hỏng', () => {
  const s = advance(start(setLabel(createTimer(), 'Web '), T0), T0 + 25 * MIN);
  assert.deepEqual(parseTimer(JSON.stringify(s)), s);

  const { label: _label, pending: _pending, ...old } = s;
  const restored = parseTimer(JSON.stringify(old));
  assert.deepEqual([restored.label, restored.pending, restored.endsAt], ['', [], s.endsAt]);

  const [good] = s.pending;
  const broken = { ...s, pending: [null, {}, { ...good, endedAt: 1e17 }, { ...good, minutes: 0 }, { ...good, label: 1 }, good] };
  assert.deepEqual(parseTimer(JSON.stringify(broken)).pending, [good]);
});

test('nội dung gửi đi: started_at = lúc kết thúc − thời lượng; nhãn rỗng thành null', () => {
  assert.deepEqual(toSessionBody({ endedAt: T0, minutes: 25, label: '' }), {
    started_at: new Date(T0 - 25 * MIN).toISOString(), duration_minutes: 25, label: null,
  });
});

// ───── Gửi ─────

const item = (endedAt) => ({ endedAt, minutes: 25, label: '' });
const httpError = (status) => Object.assign(new Error(`HTTP ${status}`), { status });

function setup(ids, send) {
  let state = { ...createTimer(), pending: ids.map(item) };
  const sent = [];
  const results = [];
  const store = { getSnapshot: () => state, update: (change) => { state = change(state, T0); } };
  const flush = createStudySync({
    store,
    send: async (session) => { sent.push(session.endedAt); await send?.(session.endedAt); },
    onDone: (result) => results.push(result),
  });
  return { flush, sent, results, store, left: () => state.pending.map((p) => p.endedAt) };
}

test('gửi lần lượt và xóa khỏi hàng chờ', async () => {
  const s = setup([1, 2]);
  await s.flush();
  assert.deepEqual([s.sent, s.left(), s.results], [[1, 2], [], [{ saved: 2, error: null }]]);
});

test('mất mạng: dừng lượt gửi, giữ nguyên hàng chờ; lần sau gửi lại được', async () => {
  let offline = true;
  const s = setup([1, 2], () => { if (offline) throw new TypeError('Failed to fetch'); });
  await s.flush();
  assert.deepEqual([s.sent, s.left(), s.results[0].saved], [[1], [1, 2], 0]);
  offline = false;
  await s.flush();
  assert.deepEqual([s.left(), s.results[1]], [[], { saved: 2, error: null }]);
});

test('400 thì bỏ phiên; lỗi khác giữ lại; phiên lỗi không chặn phiên sau', async () => {
  const codes = { 1: 400, 2: 500, 3: 409, 4: 401 };
  const s = setup([1, 2, 3, 4, 5], (id) => { if (codes[id]) throw httpError(codes[id]); });
  await s.flush();
  assert.deepEqual(s.left(), [2, 3, 4]);
  assert.equal(s.results[0].saved, 1);
  assert.equal(s.results[0].error.status, 401);
});

test('gọi chồng nhau chỉ gửi một lần; phiên mới thêm trong lúc gửi vẫn được gửi', async () => {
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  const s = setup([1], () => gate);
  const first = s.flush();
  await s.flush();
  s.store.update((state) => ({ ...state, pending: [...state.pending, item(2)] }));
  release();
  await first;
  assert.deepEqual([s.sent, s.left(), s.results.length], [[1, 2], [], 1]);
});

test('removePending: không có gì để xóa thì giữ nguyên tham chiếu', () => {
  const s = createTimer();
  assert.equal(removePending(s, 1), s);
});

test('định dạng số phút', () => {
  assert.deepEqual([0, 45, 60, 85, 1500].map(formatMinutes), ['0 phút', '45 phút', '1 giờ', '1 giờ 25 phút', '25 giờ']);
});
