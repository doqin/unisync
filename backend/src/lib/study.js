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

/** Ngày đầu kỳ hiện tại theo giờ Việt Nam: tuần bắt đầu từ thứ Hai, tháng theo lịch. */
function firstDayOf(period, now) {
  const today = vnDay(now);
  if (period === 'week') return today - ((today + 3) % 7);
  if (period === 'month') return today - (new Date(now + VN_OFFSET).getUTCDate() - 1);
  return today;
}

/** Thời điểm (ms) bắt đầu kỳ hiện tại: 00:00 giờ Việt Nam của ngày đầu kỳ. */
export const periodStart = (period, now) => firstDayOf(period, now) * DAY - VN_OFFSET;

/**
 * Xếp hạng theo số phút, nhiều trước. Bằng phút thì cùng hạng (1, 1, 3) và xếp theo tên cho ổn định.
 * @param {{ user_id: string, minutes: number, sessions: number, full_name?: string }[]} rows
 */
export function rankLeaderboard(rows) {
  const sorted = [...rows].sort((a, b) => b.minutes - a.minutes
    || (a.full_name ?? '').localeCompare(b.full_name ?? '', 'vi') || a.user_id.localeCompare(b.user_id));
  let rank = 0;
  return sorted.map((row, i) => {
    if (i === 0 || row.minutes !== sorted[i - 1].minutes) rank = i + 1;
    return { ...row, rank };
  });
}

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
 * Nhãn / môn học trong một ngày, nhiều phút nhất trước. Gộp không phân biệt hoa thường, giữ cách viết gặp đầu tiên;
 * phiên không đặt nhãn thì bỏ qua.
 * @param {Map<string, { label: string, minutes: number }>} byKey
 */
function sortLabels(byKey) {
  return [...byKey.values()].sort((a, b) => b.minutes - a.minutes || a.label.localeCompare(b.label, 'vi'));
}

/**
 * Tuần bắt đầu từ thứ Hai; tháng theo lịch. Cả hai là kỳ hiện tại, không phải 7/30 ngày gần nhất.
 * `daily`: đủ DAILY_DAYS ngày gần nhất, cũ → mới, ngày không học bằng 0; `labels` là các nhãn đã học trong ngày.
 * @param {{ started_at: string, duration_minutes: number, label?: string | null }[]} sessions
 * @param {number} now
 */
export function computeStats(sessions, now) {
  const today = vnDay(now);
  const firstDay = { today, week: firstDayOf('week', now), month: firstDayOf('month', now) };
  const totals = Object.fromEntries(Object.keys(firstDay).map((period) => [period, { minutes: 0, sessions: 0 }]));
  const days = new Map(); // ngày → { minutes, sessions, labels: Map<khóa, { label, minutes }> }

  for (const s of sessions) {
    const day = vnDay(Date.parse(s.started_at) + s.duration_minutes * MINUTE);
    const total = days.get(day) ?? { minutes: 0, sessions: 0, labels: new Map() };
    total.minutes += s.duration_minutes;
    total.sessions += 1;
    const label = typeof s.label === 'string' ? s.label.trim() : '';
    if (label) {
      const key = label.toLocaleLowerCase('vi');
      const entry = total.labels.get(key) ?? { label, minutes: 0 };
      entry.minutes += s.duration_minutes;
      total.labels.set(key, entry);
    }
    days.set(day, total);
    for (const period of Object.keys(firstDay)) {
      if (day < firstDay[period] || day > today) continue;
      totals[period].minutes += s.duration_minutes;
      totals[period].sessions += 1;
    }
  }

  const daily = Array.from({ length: DAILY_DAYS }, (_, i) => {
    const day = today - DAILY_DAYS + 1 + i;
    const d = days.get(day);
    return {
      date: new Date(day * DAY).toISOString().slice(0, 10),
      minutes: d?.minutes ?? 0,
      sessions: d?.sessions ?? 0,
      labels: d ? sortLabels(d.labels) : [],
    };
  });
  return { ...totals, streak: computeStreak(days, today), daily };
}
