// Huy hiệu cột mốc của Góc học tập – phụ trách: Minh Trọng. Danh mục là nguồn duy nhất cho nhãn và ngưỡng.
// Không lưu CSDL: huy hiệu là hàm của phiên gần đây, nên mất ngay khi streak đứt hoặc giờ học 30 ngày tụt xuống.
import { computeStats } from './study.js';

/** Chỉ cần phiên trong ngần này ngày để tính mọi chỉ số (streak 100 ngày cần 100 ngày + hôm nay). */
export const BADGE_WINDOW_DAYS = 101;
const DAY = 24 * 60 * 60_000;
const PAGE_SIZE = 1000; // giới hạn số dòng mỗi lần đọc của PostgREST

/** @type {{ key: string, track: 'focus' | 'streak', tier: 1|2|3|4, label: string, description: string, threshold: number }[]} */
export const BADGES = [
  { key: 'focus_60', track: 'focus', tier: 1, label: 'Khởi động', description: 'Tập trung 1 giờ trong 30 ngày gần nhất', threshold: 60 },
  { key: 'focus_600', track: 'focus', tier: 2, label: 'Chăm chỉ', description: 'Tập trung 10 giờ trong 30 ngày gần nhất', threshold: 600 },
  { key: 'focus_1500', track: 'focus', tier: 3, label: 'Bền bỉ', description: 'Tập trung 25 giờ trong 30 ngày gần nhất', threshold: 1500 },
  { key: 'focus_3000', track: 'focus', tier: 4, label: 'Bậc thầy tập trung', description: 'Tập trung 50 giờ trong 30 ngày gần nhất', threshold: 3000 },
  { key: 'streak_3', track: 'streak', tier: 1, label: 'Ba ngày liền', description: 'Streak hiện tại đạt 3 ngày', threshold: 3 },
  { key: 'streak_7', track: 'streak', tier: 2, label: 'Tuần lửa', description: 'Streak hiện tại đạt 7 ngày', threshold: 7 },
  { key: 'streak_30', track: 'streak', tier: 3, label: 'Tháng kiên trì', description: 'Streak hiện tại đạt 30 ngày', threshold: 30 },
  { key: 'streak_100', track: 'streak', tier: 4, label: 'Trăm ngày', description: 'Streak hiện tại đạt 100 ngày', threshold: 100 },
];

const BY_KEY = new Map(BADGES.map((b) => [b.key, b]));
const ORDER = new Map(BADGES.map((b, i) => [b.key, i]));
const METRIC = { focus: (p) => p.focus_minutes_30d, streak: (p) => p.current_streak };

/** Dạng công khai gắn vào tác giả / hồ sơ; null nếu khóa không có trong danh mục. */
export const publicBadge = (key) => {
  const b = BY_KEY.get(key);
  return b ? { key: b.key, track: b.track, tier: b.tier, label: b.label, description: b.description } : null;
};

/** Hai chỉ số quyết định huy hiệu. `sessions` chỉ cần phủ BADGE_WINDOW_DAYS ngày gần nhất. */
export function badgeProgress(sessions, now) {
  const { streak, daily } = computeStats(sessions, now);
  return { focus_minutes_30d: daily.reduce((sum, d) => sum + d.minutes, 0), current_streak: streak.current };
}

/** Mọi khóa huy hiệu đang đúng, theo thứ tự danh mục. */
export function earnedKeys(sessions, now) {
  const progress = badgeProgress(sessions, now);
  return BADGES.filter((b) => METRIC[b.track](progress) >= b.threshold).map((b) => b.key);
}

/** Huy hiệu hiện cạnh tên: bậc cao nhất, bằng bậc thì theo thứ tự danh mục; bỏ khóa lạ. */
export function featuredBadge(keys) {
  const [top] = keys.filter((k) => BY_KEY.has(k))
    .sort((a, b) => BY_KEY.get(b).tier - BY_KEY.get(a).tier || ORDER.get(a) - ORDER.get(b));
  return top ? publicBadge(top) : null;
}

/** Đọc phiên trong cửa sổ gần nhất của nhiều người: Map<userId, phiên[]>. Phân trang vì PostgREST cắt 1000 dòng. */
async function loadWindowSessions(sb, userIds, now) {
  const byUser = new Map();
  if (!userIds.length) return byUser;
  // Lùi thêm một ngày: `started_at` = lúc hoàn thành − thời lượng (xem lib/study.js).
  const since = new Date(now - (BADGE_WINDOW_DAYS + 1) * DAY).toISOString();
  for (let offset = 0; ; offset += PAGE_SIZE) {
    const { data, error } = await sb.from('study_sessions').select('user_id, started_at, duration_minutes')
      .in('user_id', userIds).gte('started_at', since).order('started_at').order('id').range(offset, offset + PAGE_SIZE - 1);
    if (error) throw error;
    const rows = data ?? [];
    for (const r of rows) {
      if (!byUser.has(r.user_id)) byUser.set(r.user_id, []);
      byUser.get(r.user_id).push(r);
    }
    if (rows.length < PAGE_SIZE) return byUser;
  }
}

/** Map<userId, huy hiệu cao nhất | null> cho một tập người dùng (1 truy vấn). */
export async function loadFeaturedBadges(sb, userIds, now = Date.now()) {
  const ids = [...new Set(userIds.filter(Boolean))];
  const sessions = await loadWindowSessions(sb, ids, now);
  return new Map(ids.map((id) => [id, featuredBadge(earnedKeys(sessions.get(id) ?? [], now))]));
}

/** Mọi huy hiệu đang giữ của một người (dạng công khai, thứ tự danh mục). */
export async function loadEarnedBadges(sb, userId, now = Date.now()) {
  const sessions = await loadWindowSessions(sb, [userId], now);
  return earnedKeys(sessions.get(userId) ?? [], now).map(publicBadge);
}
