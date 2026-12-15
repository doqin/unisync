// Góc học tập (FR-STU-*) – phụ trách: Minh Trọng.
// Đồng hồ chạy hoàn toàn ở client; server lưu cài đặt (client đọc từ GET /api/me), phiên đã hoàn thành và tính thống kê.
import { Router } from 'express';
import { z } from 'zod';
import { supabaseAdmin } from '../lib/supabase.js';
import { HttpError, badRequest, forbidden, notFound } from '../lib/errors.js';
import { BADGES, badgeProgress, earnedKeys } from '../lib/badges.js';
import { canAccessGroup, isApprovedMember } from '../lib/permissions.js';
import { signAvatars } from '../lib/posts.js';
import { dailyGoalMinutes, focusMinutes, pomodoroSettingsSchema } from '../lib/pomodoro.js';
import {
  MAX_CLOCK_SKEW_MS, MAX_SESSION_AGE_MS, computeStats, periodStart, rankLeaderboard, sessionId,
} from '../lib/study.js';
import { validate } from '../middleware/validate.js';

const sessionSchema = z.strictObject({
  started_at: z.iso.datetime({ offset: true, error: 'Thời điểm bắt đầu không hợp lệ' }),
  duration_minutes: focusMinutes,
  label: z.string().trim().max(100, 'Nhãn tối đa 100 ký tự').nullish().transform((v) => v || null),
});

const goalSchema = z.strictObject({ minutes: dailyGoalMinutes.nullable() });

const leaderboardQuery = z.object({
  group_id: z.uuid('Nhóm không hợp lệ'),
  period: z.enum(['week', 'month']).default('week'),
});

const LEADERBOARD_LIMIT = 50;

/** CSDL chưa áp migration 0020 (thiếu cột hoặc hàm): báo tạm thời chưa dùng được thay cho lỗi 500. */
const isMissingSchema = (error) => ['PGRST202', 'PGRST204', '42883', '42703'].includes(error?.code);
const notReady = (what) => new HttpError(503, `${what} chưa sẵn sàng. Vui lòng thử lại sau.`);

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

  // FR-STU-08: đặt mục tiêu số phút học mỗi ngày; `minutes: null` để bỏ mục tiêu → 200 { minutes }.
  r.put('/goal', validate({ body: goalSchema }), async (req, res, next) => {
    try {
      const { data, error } = await db().from('profiles').update({ study_daily_goal: req.body.minutes })
        .eq('id', req.user.id).select('study_daily_goal').single();
      if (isMissingSchema(error)) throw notReady('Mục tiêu học');
      if (error) throw error;
      res.json({ minutes: data.study_daily_goal });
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

  // FR-STU-09: bảng xếp hạng thời gian học trong nhóm, kỳ hiện tại (tuần từ thứ Hai hoặc tháng, giờ Việt Nam).
  //   ?group_id=<uuid>&period=week|month → { period, since, items: [{ rank, user: { id, full_name, avatar_url },
  //   minutes, sessions }] (tối đa 50, chỉ người có học), me: { rank, minutes, sessions } | null, total }.
  //   Chỉ thành viên đã duyệt của nhóm (hoặc Admin) xem được; `me` là null với Admin không ở trong nhóm.
  r.get('/leaderboard', validate({ query: leaderboardQuery }), async (req, res, next) => {
    try {
      const { group_id: groupId, period } = leaderboardQuery.parse(req.query);
      const sb = db();
      const [{ data: group, error: gErr }, { data: membership, error: mErr }] = await Promise.all([
        sb.from('groups').select('id').eq('id', groupId).maybeSingle(),
        sb.from('group_members').select('status, role').eq('group_id', groupId).eq('user_id', req.user.id).maybeSingle(),
      ]);
      if (gErr) throw gErr;
      if (mErr) throw mErr;
      if (!group) throw notFound('Không tìm thấy nhóm');
      if (!canAccessGroup(req.profile, membership)) throw forbidden('Tham gia nhóm để xem bảng xếp hạng');

      const current = now();
      const since = periodStart(period, current);
      const { data: rows, error } = await sb.rpc('study_leaderboard', {
        p_group: groupId,
        p_since: new Date(since).toISOString(),
        p_until: new Date(current + MAX_CLOCK_SKEW_MS).toISOString(),
      });
      if (isMissingSchema(error)) throw notReady('Bảng xếp hạng');
      if (error) throw error;

      const totals = (rows ?? []).map((row) => ({
        user_id: row.user_id, minutes: Number(row.minutes), sessions: Number(row.sessions),
      }));
      let profiles = [];
      if (totals.length) {
        const { data, error: pErr } = await sb.from('profiles').select('id, full_name, avatar_url')
          .in('id', totals.map((t) => t.user_id));
        if (pErr) throw pErr;
        profiles = await signAvatars(sb, data ?? []);
      }
      const byId = new Map(profiles.map((p) => [p.id, p]));

      const ranked = rankLeaderboard(totals.map((t) => ({ ...t, full_name: byId.get(t.user_id)?.full_name })));
      const mine = ranked.find((row) => row.user_id === req.user.id);
      res.json({
        period,
        since: new Date(since).toISOString(),
        items: ranked.slice(0, LEADERBOARD_LIMIT).map((row) => ({
          rank: row.rank,
          user: {
            id: row.user_id,
            full_name: row.full_name ?? 'Người dùng',
            avatar_url: byId.get(row.user_id)?.avatar_url ?? null,
          },
          minutes: row.minutes,
          sessions: row.sessions,
        })),
        me: isApprovedMember(membership)
          ? { rank: mine?.rank ?? null, minutes: mine?.minutes ?? 0, sessions: mine?.sessions ?? 0 }
          : null,
        total: ranked.length,
      });
    } catch (e) {
      next(e);
    }
  });

  return r;
}

export default createStudyRouter();
