// Phiên tập trung và thống kê học tập (FR-STU-04, FR-STU-05) – phụ trách: Minh Trọng. Hàm thuần, không gọi mạng.
//
// Một phiên thuộc về ngày nó HOÀN THÀNH (SRS 3.6) theo Asia/Ho_Chi_Minh. Bảng chỉ có `started_at` và
// `duration_minutes`, nên quy ước `started_at` = lúc hoàn thành − thời lượng (không tính thời gian tạm dừng).
import { createHash } from 'node:crypto';

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const VN_OFFSET = 7 * 60 * MINUTE; // UTC+7, không có giờ mùa hè

/** Số ngày gần nhất (tính cả hôm nay) trả về cho biểu đồ (FR-STU-06). */
export const DAILY_DAYS = 30;

export const MAX_CLOCK_SKEW_MS = 5 * MINUTE;
export const MAX_SESSION_AGE_MS = 7 * DAY; // đủ cho phiên chờ gửi lại khi mất mạng, hạn chế khai lùi ngày để nối streak

/**
 * `id` cố định theo người dùng + thời điểm: client gửi lại (mất phản hồi, nhiều tab) vẫn chỉ tạo một dòng.
 * Có `userId` trong chuỗi băm nên không trùng với phiên của người khác.
 */
export function sessionId(userId, startedAtMs) {
  const h = createHash('sha256').update(`${userId}:${startedAtMs}`).digest('hex');
  // UUID phiên bản 8 (tự định nghĩa, RFC 9562).
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-8${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

/** Số thứ tự ngày theo giờ Việt Nam (0 = 01/01/1970, thứ Năm). */
export const vnDay = (ms) => Math.floor((ms + VN_OFFSET) / DAY);

/** Hôm nay chưa học thì streak tính đến hôm qua vẫn còn: ngày hôm nay chưa bị bỏ lỡ. */
function computeStreak(days, today) {
  let longest = 0;
  for (const day of days.keys()) {
    if (days.has(day - 1)) continue; // chỉ đếm từ ngày đầu của mỗi chuỗi
    let length = 1;
    while (days.has(day + length)) length += 1;
    longest = Math.max(longest, length);
  }

  const todayDone = days.has(today);
  const last = todayDone ? today : today - 1;
  let current = 0;
  while (days.has(last - current)) current += 1;
  return { current, longest, today_done: todayDone };
}

/**
 * Tuần bắt đầu từ thứ Hai; tháng theo lịch. Cả hai là kỳ hiện tại, không phải 7/30 ngày gần nhất.
 * `daily`: đủ DAILY_DAYS ngày gần nhất, cũ → mới, ngày không học bằng 0.
 * @param {{ started_at: string, duration_minutes: number }[]} sessions
 * @param {number} now
 */
export function computeStats(sessions, now) {
  const today = vnDay(now);
  const firstDay = {
    today,
    week: today - ((today + 3) % 7),
    month: today - (new Date(now + VN_OFFSET).getUTCDate() - 1),
  };
  const totals = Object.fromEntries(Object.keys(firstDay).map((period) => [period, { minutes: 0, sessions: 0 }]));
  const days = new Map(); // ngày → { minutes, sessions }

  for (const s of sessions) {
    const day = vnDay(Date.parse(s.started_at) + s.duration_minutes * MINUTE);
    const total = days.get(day) ?? { minutes: 0, sessions: 0 };
    total.minutes += s.duration_minutes;
    total.sessions += 1;
    days.set(day, total);
    for (const period of Object.keys(firstDay)) {
      if (day < firstDay[period] || day > today) continue;
      totals[period].minutes += s.duration_minutes;
      totals[period].sessions += 1;
    }
  }

  const daily = Array.from({ length: DAILY_DAYS }, (_, i) => {
    const day = today - DAILY_DAYS + 1 + i;
    return { date: new Date(day * DAY).toISOString().slice(0, 10), ...(days.get(day) ?? { minutes: 0, sessions: 0 }) };
  });
  return { ...totals, streak: computeStreak(days, today), daily };
}
