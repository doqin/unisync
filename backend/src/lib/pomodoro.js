// Cài đặt Pomodoro (FR-STU-02) lưu ở `profiles.pomodoro_settings` – phụ trách: Minh Trọng.
// Giới hạn phải khớp với LIMITS trong frontend/src/lib/pomodoro.js.
import { z } from 'zod';

const int = (label, min, max) => {
  const message = `${label} phải là số nguyên từ ${min} đến ${max}`;
  return z.number({ error: message }).int(message).min(min, message).max(max, message);
};

/** Thời lượng một phiên tập trung: dùng cho cả cài đặt và phiên đã hoàn thành (FR-STU-04). */
export const focusMinutes = int('Thời gian tập trung', 1, 180);

/** Mục tiêu học mỗi ngày (FR-STU-08), cột `profiles.study_daily_goal`; khớp GOAL_LIMITS ở frontend/src/lib/studyStats.js. */
export const dailyGoalMinutes = int('Mục tiêu mỗi ngày (phút)', 5, 720);

// Ghi đè cả cột jsonb nên bắt buộc đủ 4 trường; trường lạ bị từ chối.
export const pomodoroSettingsSchema = z.strictObject({
  focus: focusMinutes,
  short_break: int('Thời gian nghỉ ngắn', 1, 60),
  long_break: int('Thời gian nghỉ dài', 1, 120),
  long_break_every: int('Số phiên trước khi nghỉ dài', 1, 12),
});
