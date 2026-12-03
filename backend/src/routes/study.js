// Góc học tập (FR-STU-*) – phụ trách: Minh Trọng.
// Đồng hồ chạy hoàn toàn ở client; server lưu cài đặt (client đọc từ GET /api/me), phiên đã hoàn thành và tính thống kê.
import { Router } from 'express';
import { z } from 'zod';
import { supabaseAdmin } from '../lib/supabase.js';
import { HttpError, badRequest } from '../lib/errors.js';
import { BADGES, badgeProgress, earnedKeys } from '../lib/badges.js';
import { focusMinutes, pomodoroSettingsSchema } from '../lib/pomodoro.js';
import { MAX_CLOCK_SKEW_MS, MAX_SESSION_AGE_MS, computeStats, sessionId } from '../lib/study.js';
import { validate } from '../middleware/validate.js';

const sessionSchema = z.strictObject({
  started_at: z.iso.datetime({ offset: true, error: 'Thời điểm bắt đầu không hợp lệ' }),
  duration_minutes: focusMinutes,
  label: z.string().trim().max(100, 'Nhãn tối đa 100 ký tự').nullish().transform((v) => v || null),
});

/** Đọc mọi phiên của một người. Xếp cũ → mới để phiên vừa thêm không làm lệch các trang đã đọc. */
async function loadSessions(sb, userId) {
  const PAGE_SIZE = 1000; // giới hạn số dòng mỗi lần đọc của PostgREST
  const sessions = [];
  for (let offset = 0; ; offset += PAGE_SIZE) {
    const { data, error } = await sb.from('study_sessions').select('started_at, duration_minutes, label')
      .eq('user_id', userId).order('started_at').order('id').range(offset, offset + PAGE_SIZE - 1);
    if (error) throw error;
    const rows = data ?? [];
    sessions.push(...rows);
    if (rows.length < PAGE_SIZE) return sessions;
  }
}

/**
 * @param {object} [deps] thay thế khi test.
 * @param {() => any} [deps.db] trả về client Supabase service_role.
 * @param {() => number} [deps.now]
 */
export function createStudyRouter({ db = supabaseAdmin, now = Date.now } = {}) {
  const r = Router();

  // FR-STU-02: lưu cài đặt Pomodoro của chính mình → 200 { focus, short_break, long_break, long_break_every }.
  r.put('/settings', validate({ body: pomodoroSettingsSchema }), async (req, res, next) => {
    try {
      const { data, error } = await db().from('profiles').update({ pomodoro_settings: req.body })
        .eq('id', req.user.id).select('pomodoro_settings').single();
      if (error) throw error;
      res.json(data.pomodoro_settings);
    } catch (e) {
      next(e);
    }
  });

  // FR-STU-04: lưu một phiên tập trung đã hoàn thành → 201 { id }. Gửi lại cùng phiên không tạo thêm dòng.
  // Client bỏ phiên khi nhận 400 (không bao giờ hợp lệ) và giữ lại để gửi lại sau với mọi lỗi khác.
  r.post('/sessions', validate({ body: sessionSchema }), async (req, res, next) => {
    try {
      const { started_at, duration_minutes, label } = req.body;
      const current = now();
      const startedAt = Date.parse(started_at);
      const durationMs = duration_minutes * 60_000;
      const age = current - (startedAt + durationMs);
      if (age > MAX_SESSION_AGE_MS) {
        throw badRequest('Phiên đã kết thúc quá 7 ngày nên không lưu được. Hãy kiểm tra ngày giờ trên thiết bị.');
      }
      if (age < -MAX_CLOCK_SKEW_MS) {
        throw new HttpError(409, 'Đồng hồ trên thiết bị đang chạy nhanh. Hãy chỉnh lại ngày giờ rồi thử lại.');
      }

      const id = sessionId(req.user.id, startedAt);
      const { error } = await db().from('study_sessions').upsert({
        id,
        user_id: req.user.id,
        // Đồng hồ client nhanh vài phút: không để phiên hoàn thành ở tương lai (có thể rơi sang ngày mai).
        started_at: new Date(Math.min(startedAt, current - durationMs)).toISOString(),
        duration_minutes,
        label,
      }, { onConflict: 'id', ignoreDuplicates: true });
      if (error) throw error;
      res.status(201).json({ id });
    } catch (e) {
      next(e);
    }
  });

  // FR-STU-05, FR-STU-06 → { today, week, month: { minutes, sessions }, streak: { current, longest, today_done },
  //   daily: [{ date: "YYYY-MM-DD", minutes, sessions, labels: [{ label, minutes }] }] (30 ngày gần nhất, cũ → mới),
  //   badge_progress: { focus_minutes_30d, current_streak },
  //   badges: [{ key, track, tier, label, description, threshold, earned }] } – huy hiệu tính tại chỗ, không lưu.
  r.get('/stats', async (req, res, next) => {
    try {
      const sessions = await loadSessions(db(), req.user.id);
      const current = now();
      const have = new Set(earnedKeys(sessions, current));
      res.json({
        ...computeStats(sessions, current),
        badge_progress: badgeProgress(sessions, current),
        badges: BADGES.map((b) => ({
          key: b.key, track: b.track, tier: b.tier, label: b.label, description: b.description, threshold: b.threshold, earned: have.has(b.key),
        })),
      });
    } catch (e) {
      next(e);
    }
  });

  return r;
}

export default createStudyRouter();
