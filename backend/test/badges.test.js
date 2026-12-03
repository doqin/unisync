// Kiểm thử huy hiệu cột mốc học tập: tính từ phiên gần đây, mất khi đứt streak (không lưu CSDL).
import test from 'node:test';
import assert from 'node:assert/strict';
import { BADGES, earnedKeys, featuredBadges, publicBadge, loadFeaturedBadges } from '../src/lib/badges.js';

const MIN = 60_000;
const vn = (s) => Date.parse(`${s}+07:00`);
/** Phiên hoàn thành lúc `end` (giờ VN). */
const done = (end, minutes = 25) => ({ started_at: new Date(vn(end) - minutes * MIN).toISOString(), duration_minutes: minutes });
const NOW = vn('2026-12-20T10:00:00');

test('danh mục: key duy nhất, bậc 1..4 mỗi track', () => {
  assert.equal(new Set(BADGES.map((b) => b.key)).size, BADGES.length);
  for (const track of ['focus', 'streak']) {
    assert.deepEqual(BADGES.filter((b) => b.track === track).map((b) => b.tier), [1, 2, 3, 4]);
  }
});

test('chưa có phiên → không có huy hiệu', () => {
  assert.deepEqual(earnedKeys([], NOW), []);
});

test('giờ tập trung: 59 phút chưa đủ, 60 đạt focus_60', () => {
  assert.deepEqual(earnedKeys([done('2026-12-20T09:00:00', 59)], NOW), []);
  assert.deepEqual(earnedKeys([done('2026-12-20T09:00:00', 60)], NOW), ['focus_60']);
});

test('giờ tập trung chỉ tính 30 ngày gần nhất: phiên 31 ngày trước thì huy hiệu mất', () => {
  assert.deepEqual(earnedKeys([done('2026-11-21T09:00:00', 60)], NOW), ['focus_60']); // ngày thứ 30
  assert.deepEqual(earnedKeys([done('2026-11-20T09:00:00', 60)], NOW), []); // ngày thứ 31
});

test('streak hiện tại: 3 ngày liền đến hôm nay đạt streak_3', () => {
  const s = ['2026-12-18', '2026-12-19', '2026-12-20'].map((d) => done(`${d}T08:00:00`, 1));
  assert.deepEqual(earnedKeys(s, NOW), ['streak_3']);
});

test('streak giữ nguyên khi hôm nay chưa học (còn đến hết hôm nay), mất khi bỏ lỡ cả một ngày', () => {
  const upToYesterday = ['2026-12-17', '2026-12-18', '2026-12-19'].map((d) => done(`${d}T08:00:00`, 1));
  assert.deepEqual(earnedKeys(upToYesterday, NOW), ['streak_3']);
  const missedADay = ['2026-12-16', '2026-12-17', '2026-12-18'].map((d) => done(`${d}T08:00:00`, 1));
  assert.deepEqual(earnedKeys(missedADay, NOW), []);
});

test('huy hiệu hiển thị: bậc cao nhất của MỖI chuỗi (tập trung rồi streak), ẩn các bậc thấp hơn', () => {
  assert.deepEqual(featuredBadges([]), []);
  assert.deepEqual(featuredBadges(['focus_60', 'focus_600', 'streak_3']).map((b) => b.key), ['focus_600', 'streak_3']);
  assert.deepEqual(featuredBadges(['streak_3', 'streak_7', 'focus_60']).map((b) => b.key), ['focus_60', 'streak_7']);
  assert.deepEqual(featuredBadges(['streak_7']).map((b) => b.key), ['streak_7']);
  assert.deepEqual(featuredBadges(['xyz']), []); // khóa lạ bị bỏ qua
  assert.deepEqual(publicBadge('focus_60'), {
    key: 'focus_60', track: 'focus', tier: 1, label: 'Khởi động', description: 'Tập trung 1 giờ trong 30 ngày gần nhất',
  });
});

/** Supabase giả cho study_sessions: đủ select/in/gte/order/range, ghi lại các lần phân trang. */
const fakeDb = (rows, calls = []) => ({
  from(table) {
    assert.equal(table, 'study_sessions');
    let ids = [];
    let since = '';
    const q = {
      select: () => q,
      in: (_col, v) => { ids = v; return q; },
      gte: (_col, v) => { since = v; return q; },
      order: () => q,
      range: async (from, to) => {
        calls.push([from, to]);
        return { data: rows.filter((r) => ids.includes(r.user_id) && r.started_at >= since).slice(from, to + 1), error: null };
      },
    };
    return q;
  },
});
const row = (user_id, end, minutes, i = 0) => ({ user_id, id: `${user_id}-${i}`, ...done(end, minutes) });

test('loadFeaturedBadges: một truy vấn cho nhiều người; người không có phiên → mảng rỗng', async () => {
  const rows = [
    row('u1', '2026-12-18T08:00:00', 1, 1), row('u1', '2026-12-19T08:00:00', 1, 2), row('u1', '2026-12-20T08:00:00', 1, 3),
    row('u2', '2026-12-20T08:00:00', 60),
    row('u9', '2026-01-01T08:00:00', 600), // quá 101 ngày: không đọc
  ];
  const map = await loadFeaturedBadges(fakeDb(rows), ['u1', 'u2', 'u3', 'u9'], NOW);
  assert.deepEqual(map.get('u1'), [publicBadge('streak_3')]);
  assert.deepEqual(map.get('u2'), [publicBadge('focus_60')]);
  assert.deepEqual(map.get('u3'), []);
  assert.deepEqual(map.get('u9'), []);
  assert.equal((await loadFeaturedBadges(fakeDb([]), [], NOW)).size, 0);
});

test('loadFeaturedBadges: đọc hết các trang (>1000 dòng)', async () => {
  const calls = [];
  // 1500 phiên 1 phút trong hôm nay → 1500 phút = focus_1500; thiếu trang 2 sẽ chỉ ra focus_600.
  const rows = Array.from({ length: 1500 }, (_, i) => ({
    user_id: 'u1', id: `s${i}`, started_at: new Date(NOW - 3_600_000 - i * 1000).toISOString(), duration_minutes: 1,
  }));
  const map = await loadFeaturedBadges(fakeDb(rows, calls), ['u1'], NOW);
  assert.equal(calls.length, 2);
  assert.deepEqual(map.get('u1'), [publicBadge('focus_1500')]);
});

test('loadFeaturedBadges: có cả hai chuỗi thì trả cả hai, mỗi chuỗi một huy hiệu cao nhất', async () => {
  const rows = [row('u1', '2026-12-18T08:00:00', 60, 1), row('u1', '2026-12-19T08:00:00', 60, 2), row('u1', '2026-12-20T08:00:00', 60, 3)];
  const map = await loadFeaturedBadges(fakeDb(rows), ['u1'], NOW);
  assert.deepEqual(map.get('u1').map((b) => b.key), ['focus_60', 'streak_3']);
});
