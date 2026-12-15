// Kiểm thử phần tính toán của trang thống kê học tập (FR-STU-05, FR-STU-08).
import test from 'node:test';
import assert from 'node:assert/strict';
import { formatFullDay, formatShortDay } from '../src/lib/studyChart.js';
import {
  busiestDay, currentWeek, goalProgress, isValidGoal, weekComparison, weekGoalDays,
} from '../src/lib/studyStats.js';

const DAY = 24 * 60 * 60_000;

/** 30 ngày kết thúc ở `today`; `minutes` ghi số phút theo ngày, ngày không ghi bằng 0. */
function makeDaily(today, minutes = {}) {
  const end = Date.parse(`${today}T00:00:00Z`);
  return Array.from({ length: 30 }, (_, i) => {
    const date = new Date(end - (29 - i) * DAY).toISOString().slice(0, 10);
    return { date, minutes: minutes[date] ?? 0, sessions: minutes[date] ? 1 : 0 };
  });
}

// 09/12/2026 là thứ Tư, 07/12 là thứ Hai, 13/12 là Chủ nhật.
test('tuần này: đã học, bỏ lỡ, hôm nay chưa học, chưa tới', () => {
  const week = currentWeek(makeDaily('2026-12-09', { '2026-12-07': 25 }));
  assert.deepEqual(week.map((d) => d.label), ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN']);
  assert.deepEqual(week.map((d) => d.state), ['done', 'missed', 'pending', 'upcoming', 'upcoming', 'upcoming', 'upcoming']);
  assert.deepEqual([week[0].date, week[6].date], ['2026-12-07', '2026-12-13']);
  assert.deepEqual(week.filter((d) => d.isToday).map((d) => d.date), ['2026-12-09']);
});

test('thứ Hai là ngày đầu, Chủ nhật là ngày cuối của tuần', () => {
  const monday = currentWeek(makeDaily('2026-12-07', { '2026-12-06': 25, '2026-12-07': 25 }));
  assert.deepEqual(monday.map((d) => d.state), ['done', ...Array(6).fill('upcoming')]);
  const sunday = currentWeek(makeDaily('2026-12-13', { '2026-12-07': 25, '2026-12-13': 25 }));
  assert.equal(sunday[0].date, '2026-12-07');
  assert.deepEqual(sunday.map((d) => d.state), ['done', 'missed', 'missed', 'missed', 'missed', 'missed', 'done']);
});

test('tuần nằm giữa hai năm', () => {
  const week = currentWeek(makeDaily('2026-12-31'));
  assert.deepEqual([week[0].date, week[6].date], ['2026-12-28', '2027-01-03']);
});

test('so sánh chỉ tính cùng kỳ tuần trước', () => {
  const daily = makeDaily('2026-12-09', {
    '2026-11-29': 500, // Chủ nhật của tuần trước nữa
    '2026-11-30': 30, '2026-12-02': 20, // thứ Hai, thứ Tư tuần trước
    '2026-12-03': 400, '2026-12-06': 400, // sau cùng kỳ
    '2026-12-07': 60, '2026-12-09': 25,
  });
  assert.deepEqual(weekComparison(daily), { current: 85, previous: 50 });
});

test('so sánh vào Chủ nhật tính trọn cả hai tuần', () => {
  const daily = makeDaily('2026-12-13', {
    '2026-11-29': 500, '2026-11-30': 10, '2026-12-06': 20, '2026-12-07': 40, '2026-12-13': 50,
  });
  assert.deepEqual(weekComparison(daily), { current: 90, previous: 30 });
});

test('ngày học nhiều nhất: bằng nhau lấy ngày gần nhất, không học thì null', () => {
  const daily = makeDaily('2026-12-09', { '2026-12-01': 50, '2026-12-05': 50, '2026-12-08': 25 });
  assert.equal(busiestDay(daily).date, '2026-12-05');
  assert.equal(busiestDay(makeDaily('2026-12-09')), null);
});

test('ngày rút gọn: đúng thứ cả tuần, khớp với ngày đầy đủ', () => {
  const dates = ['2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11', '2026-12-12', '2026-12-13'];
  assert.deepEqual(dates.map(formatShortDay),
    ['T2, 07/12', 'T3, 08/12', 'T4, 09/12', 'T5, 10/12', 'T6, 11/12', 'T7, 12/12', 'CN, 13/12']);
  assert.match(formatFullDay('2026-12-09'), /^Thứ Tư/);
  assert.equal(formatShortDay('2027-01-01'), 'T6, 01/01');
});

test('mục tiêu: chỉ nhận số nguyên từ 5 đến 720 phút', () => {
  for (const ok of [5, 60, 720]) assert.ok(isValidGoal(ok), String(ok));
  for (const bad of [4, 721, 30.5, NaN, '60', null]) assert.ok(!isValidGoal(bad), String(bad));
});

test('mục tiêu: tiến độ hôm nay không vượt 100%, còn thiếu không âm', () => {
  assert.deepEqual(goalProgress(0, 60), { percent: 0, left: 60, done: false });
  assert.deepEqual(goalProgress(25, 60), { percent: 42, left: 35, done: false });
  assert.deepEqual(goalProgress(90, 60), { percent: 100, left: 0, done: true });
});

test('mục tiêu: số ngày đạt trong tuần này, không tính tuần trước', () => {
  const daily = makeDaily('2026-12-09', { '2026-12-06': 120, '2026-12-07': 60, '2026-12-08': 59, '2026-12-09': 75 });
  assert.deepEqual(weekGoalDays(daily, 60), { met: 2, elapsed: 3 });
});
