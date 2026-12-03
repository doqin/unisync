// Huy hiệu học tập của nhiều người trong một lần gọi (Góc học tập) – phụ trách: Minh Trọng.
// Tách khỏi payload bài đăng để frontend cache theo người dùng và chỉ hỏi những người chưa có (xem frontend/src/lib/badgeCache.js).
import { Router } from 'express';
import { z } from 'zod';
import { supabaseAdmin } from '../lib/supabase.js';
import { loadFeaturedBadges } from '../lib/badges.js';
import { validate } from '../middleware/validate.js';

export const MAX_BADGE_IDS = 50;

const query = z.object({
  ids: z.string().refine((raw) => {
    const ids = raw.split(',');
    return ids.length <= MAX_BADGE_IDS && ids.every((id) => z.uuid().safeParse(id).success);
  }, `Cần 1–${MAX_BADGE_IDS} id người dùng hợp lệ, cách nhau bằng dấu phẩy`),
});

/**
 * @param {object} [deps] thay thế khi test.
 * @param {() => any} [deps.db] trả về client Supabase service_role.
 * @param {() => number} [deps.now]
 */
export function createBadgesRouter({ db = supabaseAdmin, now = Date.now } = {}) {
  const r = Router();

  // GET /api/badges?ids=<uuid>,<uuid> → 200 { badges: { <id>: [{ key, track, tier, label, description }] } } (mỗi chuỗi một huy hiệu cao nhất; [] nếu không có)
  r.get('/', validate({ query }), async (req, res, next) => {
    try {
      const ids = [...new Set(req.query.ids.split(','))];
      const featured = await loadFeaturedBadges(db(), ids, now());
      res.json({ badges: Object.fromEntries(ids.map((id) => [id, featured.get(id) ?? []])) });
    } catch (e) {
      next(e);
    }
  });

  return r;
}

export default createBadgesRouter();
