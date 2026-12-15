// Phần tính toán của trang thống kê học tập (FR-STU-05) – phụ trách: Minh Trọng. Hàm thuần.
// Mọi hàm nhận `daily` của GET /api/study/stats: 30 ngày liên tục, cũ → mới, phần tử cuối là hôm nay (giờ Việt Nam).
// Lấy "hôm nay" từ server chứ không từ đồng hồ thiết bị, nên múi giờ của thiết bị không làm lệch ngày.

const DAY = 24 * 60 * 60_000;
const WEEKDAYS = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];

const parse = (date) => Date.parse(`${date}T00:00:00Z`);
const sumMinutes = (days) => days.reduce((sum, d) => sum + d.minutes, 0);

/** Số ngày đã qua của tuần này, tính cả hôm nay: thứ Hai = 1 … Chủ nhật = 7. */
const daysIntoWeek = (daily) => ((new Date(parse(daily.at(-1).date)).getUTCDay() + 6) % 7) + 1;

/**
 * Bảy ngày của tuần này, từ thứ Hai.
 * `state`: done (đã học) | missed (đã qua, không học) | pending (hôm nay, chưa học) | upcoming (chưa tới).
 * @returns {{ date: string, label: string, isToday: boolean, state: 'done' | 'missed' | 'pending' | 'upcoming' }[]}
 */
export function currentWeek(daily) {
  const elapsed = daysIntoWeek(daily);
  const past = daily.slice(-elapsed);
  const monday = parse(past[0].date);
  return WEEKDAYS.map((label, i) => {
    const isToday = i === elapsed - 1;
    let state = 'upcoming';
    if (i < elapsed) {
      if (past[i].sessions > 0) state = 'done';
      else state = isToday ? 'pending' : 'missed';
    }
    return { date: new Date(monday + i * DAY).toISOString().slice(0, 10), label, isToday, state };
  });
}

/**
 * Số phút của tuần này và của cùng kỳ tuần trước (từ thứ Hai đến cùng thứ với hôm nay).
 * So với cả tuần trước thì đầu tuần gần như luôn bị giảm.
 */
export function weekComparison(daily) {
  const elapsed = daysIntoWeek(daily);
  return {
    current: sumMinutes(daily.slice(-elapsed)),
    previous: sumMinutes(daily.slice(-elapsed - 7, -7)),
  };
}

/** Mục tiêu học mỗi ngày (FR-STU-08), tính bằng phút; khớp với backend/src/lib/pomodoro.js. */
export const GOAL_LIMITS = [5, 720];
export const GOAL_PRESETS = [30, 60, 90, 120];

export const isValidGoal = (value) => Number.isInteger(value) && value >= GOAL_LIMITS[0] && value <= GOAL_LIMITS[1];

/** Tiến độ hôm nay: `percent` từ 0 đến 100 (vượt mục tiêu vẫn là 100), `left` là số phút còn thiếu. */
export function goalProgress(minutes, goal) {
  return { percent: Math.min(100, Math.round((minutes / goal) * 100)), left: Math.max(0, goal - minutes), done: minutes >= goal };
}

/** Số ngày đạt mục tiêu trong tuần này (tính cả hôm nay) và số ngày đã qua của tuần. */
export function weekGoalDays(daily, goal) {
  const elapsed = daysIntoWeek(daily);
  return { met: daily.slice(-elapsed).filter((d) => d.minutes >= goal).length, elapsed };
}

/** Ngày học nhiều nhất (bằng nhau thì lấy ngày gần nhất); null nếu không có ngày nào học. */
export function busiestDay(days) {
  return days.reduce((top, d) => (d.minutes >= (top?.minutes ?? 1) ? d : top), null);
}
