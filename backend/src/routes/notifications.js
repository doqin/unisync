// Thông báo trong ứng dụng (FR-SOC-07, FR-TEAM-08) – phụ trách: Đức Huy (dhuyy-06).
//
// Hợp đồng API:
//   - GET    /api/notifications                Danh sách thông báo của tôi (?page=1&limit=20&unread=0|1)
//   - GET    /api/notifications/unread-count   Số lượng thông báo chưa đọc
//   - PATCH  /api/notifications/read-all       Đánh dấu tất cả thông báo đã đọc
//   - PATCH  /api/notifications/:id/read       Đánh dấu 1 thông báo đã đọc (hoặc chưa đọc nếu truyền { is_read: false })
//   - DELETE /api/notifications/:id            Xóa 1 thông báo của mình
import { Router } from 'express';
import { z } from 'zod';
import { supabaseAdmin } from '../lib/supabase.js';
import { forbidden, notFound } from '../lib/errors.js';
import { hydrateNotifications } from '../lib/notifications.js';
import { validate } from '../middleware/validate.js';

const NOTIFICATION_SELECT = 'id, user_id, type, payload, is_read, created_at';

const idParam = z.object({
  id: z.uuid('Thông báo không hợp lệ'),
});

const listQuerySchema = z.object({
  page: z.coerce.number().int().min(1).max(1000).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(20),
  unread: z.enum(['0', '1', 'true', 'false']).optional(),
});

const readBodySchema = z.strictObject({
  is_read: z.boolean().default(true),
});

/** Đếm số thông báo chưa đọc của một người dùng. */
async function countUnread(sb, userId) {
  const { count, error } = await sb
    .from('notifications')
    .select('*', { count: 'exact', head: true })
    .eq('user_id', userId)
    .eq('is_read', false);
  if (error) throw error;
  return count ?? 0;
}

/** Tải 1 thông báo và kiểm tra quyền sở hữu (404 nếu không tồn tại, 403 nếu của người khác). */
async function loadOwnedNotification(sb, id, userId) {
  const { data, error } = await sb
    .from('notifications')
    .select(NOTIFICATION_SELECT)
    .eq('id', id)
    .maybeSingle();
  if (error) throw error;
  if (!data) throw notFound('Không tìm thấy thông báo');
  if (data.user_id !== userId) throw forbidden('Bạn không có quyền thao tác thông báo này');
  return data;
}

/**
 * @param {object} [deps] thay thế khi test (Supabase giả).
 * @param {() => any} [deps.db] trả về client Supabase service_role.
 */
export function createNotificationsRouter({ db = supabaseAdmin } = {}) {
  const r = Router();

  // FR-SOC-07: Số thông báo chưa đọc cho huy hiệu ở thanh điều hướng.
  r.get('/unread-count', async (req, res, next) => {
    try {
      const unread_count = await countUnread(db(), req.user.id);
      res.json({ unread_count });
    } catch (e) {
      next(e);
    }
  });

  // FR-SOC-07: Danh sách thông báo của người gọi, mới nhất lên đầu.
  r.get('/', validate({ query: listQuerySchema }), async (req, res, next) => {
    try {
      const sb = db();
      const { page, limit, unread } = listQuerySchema.parse(req.query);
      const unreadOnly = unread === '1' || unread === 'true';
      const from = (page - 1) * limit;

      let query = sb
        .from('notifications')
        .select(NOTIFICATION_SELECT)
        .eq('user_id', req.user.id);
      if (unreadOnly) query = query.eq('is_read', false);

      const [{ data: rows, error }, unread_count] = await Promise.all([
        query
          .order('created_at', { ascending: false })
          .order('id', { ascending: false })
          .range(from, from + limit),
        countUnread(sb, req.user.id),
      ]);
      if (error) throw error;

      const list = rows ?? [];
      const hasMore = list.length > limit;
      const slice = list.slice(0, limit);
      const items = await hydrateNotifications(sb, slice);

      res.json({
        items,
        page,
        limit,
        has_more: hasMore,
        unread_count,
      });
    } catch (e) {
      next(e);
    }
  });

  // FR-SOC-07: Đánh dấu tất cả thông báo của tôi là đã đọc (phải đặt trước /:id/read).
  r.patch('/read-all', async (req, res, next) => {
    try {
      const sb = db();
      const { error } = await sb
        .from('notifications')
        .update({ is_read: true })
        .eq('user_id', req.user.id)
        .eq('is_read', false);
      if (error) throw error;

      res.json({ ok: true, unread_count: 0 });
    } catch (e) {
      next(e);
    }
  });

  // FR-SOC-07: Đánh dấu 1 thông báo đã đọc (hoặc chưa đọc).
  r.patch('/:id/read', validate({ params: idParam, body: readBodySchema }), async (req, res, next) => {
    try {
      const sb = db();
      const existing = await loadOwnedNotification(sb, req.params.id, req.user.id);
      const targetRead = req.body.is_read ?? true;

      let row = existing;
      if (existing.is_read !== targetRead) {
        const { data: updated, error } = await sb
          .from('notifications')
          .update({ is_read: targetRead })
          .eq('id', existing.id)
          .eq('user_id', req.user.id)
          .select(NOTIFICATION_SELECT)
          .single();
        if (error) throw error;
        row = updated;
      }

      const [[hydrated], unread_count] = await Promise.all([
        hydrateNotifications(sb, [row]),
        countUnread(sb, req.user.id),
      ]);
      res.json({ ...hydrated, unread_count });
    } catch (e) {
      next(e);
    }
  });

  // Xóa 1 thông báo của tôi.
  r.delete('/:id', validate({ params: idParam }), async (req, res, next) => {
    try {
      const sb = db();
      const existing = await loadOwnedNotification(sb, req.params.id, req.user.id);
      const { error } = await sb
        .from('notifications')
        .delete()
        .eq('id', existing.id)
        .eq('user_id', req.user.id);
      if (error) throw error;
      res.status(204).end();
    } catch (e) {
      next(e);
    }
  });

  return r;
}

export default createNotificationsRouter();
