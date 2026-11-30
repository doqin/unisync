// Góc học tập (FR-STU-*) – phụ trách: Minh Trọng.
// Đồng hồ chạy hoàn toàn ở client; server chỉ lưu cài đặt. Client đọc cài đặt từ GET /api/me.
import { Router } from 'express';
import { supabaseAdmin } from '../lib/supabase.js';
import { pomodoroSettingsSchema } from '../lib/pomodoro.js';
import { validate } from '../middleware/validate.js';

/**
 * @param {object} [deps] thay thế khi test (Supabase giả).
 * @param {() => any} [deps.db] trả về client Supabase service_role.
 */
export function createStudyRouter({ db = supabaseAdmin } = {}) {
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

  return r;
}

export default createStudyRouter();
