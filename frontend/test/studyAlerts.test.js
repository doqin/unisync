// Kiểm thử báo hết phiên (FR-STU-07) và phần tính toán của biểu đồ (FR-STU-06).
import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { CATCH_UP_MS, advance, createTimer, parseTimer, reset, skipBreak, start } from '../src/lib/pomodoro.js';
import {
  alertMessage, getAlertPrefs, oncePerSession, setAlertPrefs, shouldAlert, showNotification,
} from '../src/lib/studyAlerts.js';
import { formatDay, formatFullDay, minutesAxis } from '../src/lib/studyChart.js';
import { wakeAfter } from '../src/lib/wakeTimer.js';

const MIN = 60_000;
const T0 = 1_800_000_000_000;

const define = (name, value) => Object.defineProperty(globalThis, name, { value, configurable: true });
const fail = () => { throw new Error('blocked'); };

let data;
beforeEach(() => {
  data = new Map();
  define('localStorage', { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => { data.set(k, v); } });
  define('navigator', {});
});

// ───── Phiên vừa hết ─────

test('lastEnd: chỉ ghi khi phiên tự hết giờ, theo mốc thật; còn nguyên sau khi tải lại', () => {
  const running = start(createTimer(), T0);
  assert.equal(reset(running, T0 + MIN).lastEnd, null);

  const inBreak = advance(running, T0 + 26 * MIN);
  const lastEnd = { phase: 'focus', endedAt: T0 + 25 * MIN };
  assert.deepEqual(inBreak.lastEnd, lastEnd);
  assert.deepEqual(skipBreak(inBreak, T0 + 27 * MIN).lastEnd, lastEnd); // bỏ qua giờ nghỉ: không phải hết giờ
  assert.deepEqual(parseTimer(JSON.stringify(inBreak)), inBreak);
  assert.equal(parseTimer(JSON.stringify({ ...inBreak, lastEnd: { phase: 'x', endedAt: 1 } })).lastEnd, null);
});

test('chỉ báo khi phiên vừa hết gần đây', () => {
  const lastEnd = { phase: 'focus', endedAt: T0 };
  assert.equal(shouldAlert(null, T0), false);
  assert.equal(shouldAlert(lastEnd, T0 + CATCH_UP_MS), true);
  assert.equal(shouldAlert(lastEnd, T0 + CATCH_UP_MS + 1), false);
});

test('nội dung báo nêu phiên vừa hết và phiên đang tới', () => {
  const inBreak = advance(start(createTimer(), T0), T0 + 25 * MIN);
  assert.deepEqual(alertMessage(inBreak), { title: 'Hết giờ tập trung!', body: 'Tiếp theo: Nghỉ ngắn (5 phút).' });
  const focus = advance(inBreak, T0 + 30 * MIN);
  assert.deepEqual(alertMessage(focus), { title: 'Hết giờ nghỉ!', body: 'Tiếp theo: Tập trung (25 phút).' });
});

// ───── Tùy chọn và thông báo ─────

test('tùy chọn: mặc định bật âm báo, tắt thông báo; lưu lại được; dữ liệu hỏng dùng mặc định', () => {
  const defaults = { sound: true, notify: false };
  assert.deepEqual(getAlertPrefs(), defaults);
  assert.deepEqual(setAlertPrefs({ sound: false }), { sound: false, notify: false });
  assert.deepEqual(getAlertPrefs(), { sound: false, notify: false });
  for (const bad of ['{', 'null', '{"sound":"yes"}']) {
    data.set('study-alerts', bad);
    assert.deepEqual(getAlertPrefs(), defaults, bad);
  }
});

test('tùy chọn: localStorage bị chặn thì giữ trong bộ nhớ', () => {
  define('localStorage', { getItem: fail, setItem: fail });
  setAlertPrefs({ notify: true });
  assert.deepEqual(getAlertPrefs(), { sound: true, notify: true });
  define('localStorage', { getItem: () => null, setItem: () => {} });
  setAlertPrefs({ notify: false }); // ghi lại được thì thôi dùng bộ nhớ
  assert.deepEqual(getAlertPrefs(), { sound: true, notify: false });
});

test('thông báo: trình duyệt không cho tạo thì trả false thay vì lỗi', () => {
  define('Notification', class { constructor() { throw new TypeError('Illegal constructor'); } });
  assert.equal(showNotification({ title: 'a', body: 'b' }), false);
  define('Notification', class {});
  assert.equal(showNotification({ title: 'a', body: 'b' }), true);
});

// ───── Nhiều tab ─────

test('mỗi phiên chỉ báo một lần khi không có Web Locks (dựa vào dấu đã lưu)', async () => {
  let count = 0;
  const action = () => { count += 1; };
  await oncePerSession('k', 1, action);
  await oncePerSession('k', 1, action);
  assert.equal(count, 1);
  await oncePerSession('k', 2, action);
  assert.equal(count, 2);
});

test('hai tab báo cùng lúc khi localStorage chưa kịp đồng bộ: khóa chặn tab thứ hai', async () => {
  const held = new Set();
  define('navigator', {
    locks: {
      request: async (name, _options, callback) => {
        if (held.has(name)) return callback(null);
        held.add(name);
        try { return await callback({ name }); } finally { held.delete(name); }
      },
    },
  });
  define('localStorage', { getItem: () => null, setItem: () => {} }); // mỗi tab chưa thấy dấu của tab kia
  let count = 0;
  const action = () => { count += 1; };
  await Promise.all([oncePerSession('k', 1, action, 20), oncePerSession('k', 1, action, 20)]);
  assert.equal(count, 1);
});

test('localStorage bị chặn vẫn báo được', async () => {
  define('localStorage', { getItem: fail, setItem: fail });
  let count = 0;
  await oncePerSession('k', 1, () => { count += 1; });
  assert.equal(count, 1);
});

// ───── Hẹn giờ ─────

test('wakeAfter: không có Worker vẫn chạy bằng setTimeout, đúng một lần; hủy được', async () => {
  let count = 0;
  wakeAfter(() => { count += 1; }, 5);
  const cancel = wakeAfter(() => { count += 10; }, 5);
  cancel();
  cancel();
  await new Promise((resolve) => { setTimeout(resolve, 40); });
  assert.equal(count, 1);
});

// ───── Biểu đồ ─────

test('định dạng ngày không phụ thuộc múi giờ thiết bị', () => {
  assert.equal(formatDay('2026-12-09'), '09/12');
  assert.match(formatFullDay('2026-12-09'), /Thứ Tư.*09\/12\/2026/i);
});

test('trục tung: vạch tròn số, tối đa 5 khoảng, đổi sang giờ từ 120 phút', () => {
  for (const value of [1, 5, 26, 119, 120, 301, 1440, 1600, 5000]) {
    const { max, step } = minutesAxis(value);
    assert.ok(max >= value && max % step === 0 && max / step <= 5, `${value} → ${max}/${step}`);
  }
  assert.equal(minutesAxis(119).format(30), '30 phút');
  assert.equal(minutesAxis(120).format(60), '1 giờ');
  assert.ok(minutesAxis(0).max > 0);
});
