// Phần tính toán của biểu đồ thời gian học (FR-STU-06) – phụ trách: Minh Trọng. Hàm thuần.

// Server đã quy ngày về giờ Việt Nam ("YYYY-MM-DD"): đọc và in cùng ở UTC để múi giờ của thiết bị không làm lệch ngày.
const full = new Intl.DateTimeFormat('vi-VN', {
  weekday: 'long', day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'UTC',
});

/** "2026-12-09" → "09/12" */
export function formatDay(date) {
  const [, month, day] = date.split('-');
  return `${day}/${month}`;
}

const SHORT_WEEKDAYS = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7']; // theo getUTCDay()

/** "2026-12-09" → "T4, 09/12" */
export const formatShortDay = (date) =>
  `${SHORT_WEEKDAYS[new Date(`${date}T00:00:00Z`).getUTCDay()]}, ${formatDay(date)}`;

/** "2026-12-09" → "Thứ Tư, 09/12/2026" */
export const formatFullDay = (date) => full.format(new Date(`${date}T00:00:00Z`));

/**
 * Vạch chia trục tung tròn số, tối đa 5 khoảng: theo phút khi dưới 2 giờ, từ 2 giờ trở lên theo giờ.
 * @param {number} maxMinutes giá trị lớn nhất trên biểu đồ
 * @returns {{ max: number, step: number, format: (minutes: number) => string }}
 */
export function minutesAxis(maxMinutes) {
  const inHours = maxMinutes >= 120;
  const steps = inHours ? [60, 120, 180, 240, 300] : [5, 10, 15, 30];
  const step = steps.find((s) => maxMinutes <= s * 5) ?? Math.ceil(maxMinutes / 300) * 60;
  return {
    max: Math.max(1, Math.ceil(maxMinutes / step)) * step,
    step,
    format: (minutes) => (inHours ? `${minutes / 60} giờ` : `${minutes} phút`),
  };
}
