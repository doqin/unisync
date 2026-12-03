// Kiểm thử logic và nơi lưu đồng hồ Pomodoro (FR-STU-01..03). Thời gian truyền vào trực tiếp, không phải chờ thật.
import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  CATCH_UP_MS, DEFAULT_SETTINGS, advance, applySettings, createTimer, formatClock, getRemaining, normalizeSettings,
  parseTimer, pause, reset, selectPhase, skipBreak, start,
} from '../src/lib/pomodoro.js';
import { createPomodoroStore } from '../src/lib/pomodoroStore.js';

const MIN = 60_000;
const T0 = 1_800_000_000_000;
const SHORT = { focus: 1, short_break: 1, long_break: 2, long_break_every: 2 };

test('mặc định 25 phút tập trung, chưa chạy', () => {
  const s = createTimer();
  assert.deepEqual([s.phase, s.status, getRemaining(s, T0)], ['focus', 'idle', 25 * MIN]);
});

test('thời gian còn lại theo giờ thực dù không có nhịp nào chạy ở giữa', () => {
  const s = start(createTimer(), T0);
  assert.equal(getRemaining(s, T0 + 10 * MIN + 1234), 15 * MIN - 1234);
  assert.equal(advance(s, T0 + 25 * MIN - 1), s);
  assert.equal(getRemaining(s, T0 - MIN), 25 * MIN); // đồng hồ hệ thống bị chỉnh lùi
});

test('tạm dừng giữ thời gian còn lại, tiếp tục tính từ mốc mới; bấm bắt đầu hai lần không đổi', () => {
  const running = start(createTimer(), T0);
  assert.equal(start(running, T0 + MIN), running);
  const paused = pause(running, T0 + 5 * MIN);
  assert.equal(getRemaining(paused, T0 + 999 * MIN), 20 * MIN);
  assert.equal(advance(paused, T0 + 999 * MIN), paused);
  assert.equal(start(paused, T0 + 60 * MIN).endsAt, T0 + 80 * MIN);
});

test('tự chuyển đủ 4 phiên tập trung rồi nghỉ dài, không trôi khi mỗi lần xử lý trễ 1 phút', () => {
  let s = start(createTimer(), T0);
  let end = T0;
  const seen = [];
  for (let i = 0; i < 8; i++) {
    end += s.durationMs;
    s = advance(s, end + MIN);
    seen.push(s.phase);
    assert.equal(s.status, 'running');
    assert.equal(s.endsAt, end + s.durationMs);
  }
  assert.deepEqual(seen, ['short_break', 'focus', 'short_break', 'focus', 'short_break', 'focus', 'long_break', 'focus']);
  assert.equal(s.focusDone, 0);
});

test('trễ ít thì nối qua nhiều phiên ngắn, đúng mốc', () => {
  const s = advance(start(createTimer(SHORT), T0), T0 + 3.5 * MIN);
  assert.deepEqual([s.phase, s.focusDone, s.endsAt], ['long_break', 2, T0 + 5 * MIN]);
});

test('trễ quá lâu: chỉ hoàn thành phiên đang chạy rồi chờ, không tạo phiên ảo', () => {
  const running = start(createTimer(), T0);
  const end = T0 + 25 * MIN;
  assert.equal(advance(running, end + CATCH_UP_MS).status, 'running');
  const late = advance(running, end + 8 * 60 * MIN);
  assert.deepEqual([late.phase, late.status, late.focusDone, late.remainingMs], ['short_break', 'idle', 1, 5 * MIN]);
});

test('đặt lại phiên hiện tại, giữ số phiên đã xong', () => {
  const inBreak = advance(start(createTimer(), T0), T0 + 25 * MIN);
  const s = reset(inBreak, T0 + 27 * MIN);
  assert.deepEqual([s.phase, s.status, s.remainingMs, s.focusDone], ['short_break', 'idle', 5 * MIN, 1]);
});

test('bỏ qua giờ nghỉ thì tập trung ngay; không bỏ qua được phiên tập trung', () => {
  const focus = start(createTimer(), T0);
  assert.equal(skipBreak(focus, T0 + MIN), focus);
  const s = skipBreak(advance(focus, T0 + 25 * MIN), T0 + 26 * MIN);
  assert.deepEqual([s.phase, s.status, s.endsAt, s.focusDone], ['focus', 'running', T0 + 51 * MIN, 1]);
});

test('đổi cài đặt: phiên chưa chạy đổi ngay, phiên đang chạy / tạm dừng giữ nguyên đến phiên sau', () => {
  const custom = { ...DEFAULT_SETTINGS, focus: 50, short_break: 10 };
  assert.equal(applySettings(createTimer(), custom, T0).remainingMs, 50 * MIN);

  const running = applySettings(start(createTimer(), T0), custom, T0 + MIN);
  assert.equal(running.endsAt, T0 + 25 * MIN);
  assert.equal(advance(running, T0 + 25 * MIN).durationMs, 10 * MIN);

  const paused = applySettings(pause(start(createTimer(), T0), T0 + MIN), custom, T0 + 2 * MIN);
  assert.equal(paused.remainingMs, 24 * MIN);

  const same = createTimer(custom);
  assert.equal(applySettings(same, { ...custom }, T0), same);
});

test('cài đặt thiếu hoặc sai được thay bằng mặc định', () => {
  assert.deepEqual(normalizeSettings(null), DEFAULT_SETTINGS);
  assert.deepEqual(
    normalizeSettings({ focus: 50, short_break: 0, long_break: '15', long_break_every: 2.5 }),
    { ...DEFAULT_SETTINGS, focus: 50 },
  );
});

test('khôi phục trạng thái đã lưu; dữ liệu hỏng trả null', () => {
  const running = start(createTimer(SHORT), T0);
  for (const s of [createTimer(SHORT), running, pause(running, T0 + 1000)]) {
    assert.deepEqual(parseTimer(JSON.stringify(s)), s);
  }
  for (const bad of [
    null, '', '{', 'null', '1', '{}',
    JSON.stringify({ ...running, phase: 'toString' }), JSON.stringify({ ...running, status: 'x' }),
    JSON.stringify({ ...running, endsAt: null }), JSON.stringify({ ...running, durationMs: 0 }),
    JSON.stringify({ ...running, focusDone: -1 }),
  ]) assert.equal(parseTimer(bad), null, String(bad));
});

test('định dạng đồng hồ', () => {
  assert.deepEqual([25 * MIN, 180 * MIN, 59_001, 1, 0].map(formatClock), ['25:00', '180:00', '01:00', '00:01', '00:00']);
});

// ───── Nơi lưu (localStorage giả) ─────

const useStorage = (value) => Object.defineProperty(globalThis, 'localStorage', { value, configurable: true });

beforeEach(() => {
  const data = new Map();
  useStorage({ getItem: (k) => data.get(k) ?? null, setItem: (k, v) => { data.set(k, v); } });
});

test('nơi lưu: tải lại trang giữ nguyên phiên, mỗi người dùng một đồng hồ riêng', () => {
  const a = createPomodoroStore('a');
  a.update(start);
  assert.equal(a.getSnapshot().status, 'running');
  assert.deepEqual(createPomodoroStore('a').getSnapshot(), a.getSnapshot());
  assert.equal(createPomodoroStore('b').getSnapshot().status, 'idle');
});

test('nơi lưu: tab có trạng thái cũ không ghi đè thay đổi mới hơn của tab khác', () => {
  const tab1 = createPomodoroStore('a');
  tab1.update(start);
  const tab2 = createPomodoroStore('a');
  tab1.update(pause);
  tab2.update(advance); // chưa nhận sự kiện `storage`
  assert.equal(tab2.getSnapshot().status, 'paused');
  assert.equal(createPomodoroStore('a').getSnapshot().status, 'paused');
});

test('nơi lưu: không đổi gì thì giữ nguyên tham chiếu (tránh vẽ lại vô hạn)', () => {
  const s = createPomodoroStore('a');
  s.update(start);
  const before = s.getSnapshot();
  s.update(advance);
  assert.equal(s.getSnapshot(), before);
});

test('nơi lưu: localStorage bị chặn hoặc đầy thì đồng hồ vẫn chạy trong bộ nhớ', () => {
  const fail = () => { throw new Error('blocked'); };
  for (const broken of [
    { getItem: fail, setItem: fail },
    { getItem: () => JSON.stringify(createTimer()), setItem: fail },
  ]) {
    useStorage(broken);
    const s = createPomodoroStore('a');
    s.update(start);
    s.update(advance);
    assert.equal(s.getSnapshot().status, 'running');
  }
});

test('tự chọn loại phiên: chỉ khi chưa chạy, giữ số phiên tập trung đã xong', () => {
  const picked = selectPhase(createTimer(), 'short_break', T0);
  assert.deepEqual([picked.phase, picked.status, picked.remainingMs, picked.focusDone], ['short_break', 'idle', 5 * MIN, 0]);
  assert.equal(selectPhase(picked, 'nope', T0), picked);

  const running = start(createTimer(), T0);
  assert.equal(selectPhase(running, 'long_break', T0 + MIN), running);
  const paused = pause(running, T0 + MIN);
  assert.equal(selectPhase(paused, 'long_break', T0 + 2 * MIN), paused);

  // Hết nghỉ dài tự chọn: về tập trung, bắt đầu chu kỳ mới.
  const long = start(selectPhase(createTimer(), 'long_break', T0), T0);
  const after = advance(long, T0 + 15 * MIN);
  assert.deepEqual([after.phase, after.focusDone, after.pending.length], ['focus', 0, 0]);
});
