// Trang quản trị (FR-ADM-01..04) – phụ trách: Khang (doqin).
//
// Hợp đồng API (mọi route đều sau requireAuth + requireRole('admin'), mount tại /api/admin):
//   GET   /users?q=&page=&limit=                     Danh sách người dùng + email (đọc từ Auth)
//   PATCH /users/:id/lock        { is_locked }       Khóa / mở khóa tài khoản (FR-ADM-02)
//   GET   /groups?q=&page=&limit=                    Danh sách nhóm kèm số thành viên và quản lý
//   PATCH /groups/:id/managers/:userId { role }      Gán / gỡ quyền Quản lý nhóm (FR-ADM-03)
//   GET   /documents?q=&page=&limit=                 Danh sách tài liệu toàn hệ thống
//   GET   /posts?q=&page=&limit=                     Danh sách bài đăng toàn hệ thống
//   GET   /reports?status=&page=&limit=              Hàng đợi báo cáo vi phạm, kèm nội dung bị báo cáo (FR-ADM-04)
//   PATCH /reports/:id           { status }          'resolved' | 'dismissed'; đóng mọi báo cáo đang chờ
//                                                    của cùng nội dung
//
// Gỡ nội dung vi phạm (bài đăng, bình luận, tài liệu) dùng lại endpoint của module tương ứng:
// DELETE /api/posts/:id, DELETE /api/posts/:id/comments/:commentId, DELETE /api/documents/:id —
// cả ba đã cho phép vai trò admin, nên trang quản trị không cần thêm đường xóa riêng.
import { Router } from 'express';
import { z } from 'zod';
import { supabaseAdmin } from '../lib/supabase.js';
import { badRequest, HttpError, notFound } from '../lib/errors.js';
import { validate } from '../middleware/validate.js';

const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 50;

const listQuery = z.object({
  q: z.string().trim().max(200, 'Từ khóa tối đa 200 ký tự').optional(),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  limit: z.coerce.number().int().min(1).max(MAX_LIMIT).default(DEFAULT_LIMIT),
});

const idParam = z.object({ id: z.uuid('Mã không hợp lệ') });
const managerParams = z.object({
  id: z.uuid('Nhóm không hợp lệ'),
  userId: z.uuid('Người dùng không hợp lệ'),
});
const lockSchema = z.strictObject({ is_locked: z.boolean({ message: 'is_locked phải là true/false' }) });
const managerSchema = z.strictObject({
  role: z.enum(['manager', 'member'], { message: 'Vai trò phải là manager hoặc member' }),
});

const REPORT_STATUSES = ['pending', 'resolved', 'dismissed'];
const reportQuery = listQuery.omit({ q: true }).extend({
  status: z.enum(REPORT_STATUSES, { message: 'Trạng thái không hợp lệ' }).default('pending'),
});
const reportSchema = z.strictObject({
  status: z.enum(['resolved', 'dismissed'], { message: 'Trạng thái phải là resolved hoặc dismissed' }),
});

// Bảng chứa nội dung của từng `reports.target_type`. 'comment' là bình luận bài đăng (FR-SOC-08).
const REPORT_TARGETS = {
  document: { table: 'documents', columns: 'id, title, uploader_id', author: 'uploader_id', label: 'title' },
  post: { table: 'posts', columns: 'id, content, author_id', author: 'author_id', label: 'content' },
  comment: { table: 'comments', columns: 'id, content, author_id, post_id', author: 'author_id', label: 'content' },
};

const range = (page, limit) => {
  const from = (page - 1) * limit;
  return [from, from + limit - 1];
};

/** Trang kết quả chuẩn: { items, page, limit, total, has_more }. */
const pageResult = (items, page, limit, total) => ({
  items,
  page,
  limit,
  total,
  has_more: page * limit < total,
});

/**
 * Bảng id → email lấy từ Supabase Auth (bảng `profiles` không lưu email).
 * Lỗi Auth không được làm hỏng danh sách: chỉ bỏ trống cột email.
 */
async function emailMap(sb, ids) {
  if (!ids.length) return new Map();
  const found = new Map();
  for (let page = 1; page <= 50; page += 1) {
    const { data, error } = await sb.auth.admin.listUsers({ page, perPage: 200 });
    if (error || !data?.users?.length) break;
    for (const u of data.users) found.set(u.id, u.email ?? null);
    if (data.users.length < 200) break;
  }
  return new Map(ids.filter((id) => found.has(id)).map((id) => [id, found.get(id)]));
}

/** Nạp tên hiển thị cho một tập id (dùng chung cho tài liệu, bài đăng, quản lý nhóm). */
async function profileMap(sb, ids) {
  const unique = [...new Set(ids.filter(Boolean))];
  if (!unique.length) return new Map();
  const { data, error } = await sb.from('profiles').select('id, full_name').in('id', unique);
  if (error) throw error;
  return new Map((data ?? []).map((p) => [p.id, p.full_name]));
}

/** Nạp nội dung bị báo cáo, khóa theo `loại:id`. Nội dung đã bị xóa thì không có trong bảng kết quả. */
async function targetMap(sb, reports) {
  const found = new Map();
  for (const [type, cfg] of Object.entries(REPORT_TARGETS)) {
    const ids = [...new Set(reports.filter((x) => x.target_type === type).map((x) => x.target_id))];
    if (!ids.length) continue;
    const { data, error } = await sb.from(cfg.table).select(cfg.columns).in('id', ids);
    if (error) throw error;
    for (const row of data ?? []) {
      found.set(`${type}:${row.id}`, {
        label: row[cfg.label],
        author_id: row[cfg.author],
        post_id: row.post_id ?? null,
      });
    }
  }
  return found;
}

export function createAdminRouter({ db = supabaseAdmin } = {}) {
  const r = Router();

  // FR-ADM-01: danh sách người dùng, tìm theo họ tên; kèm email để phân biệt người trùng tên.
  r.get('/users', validate({ query: listQuery }), async (req, res, next) => {
    try {
      const sb = db();
      // validate({ query }) không ghi kết quả đã parse trở lại req.query, nên parse lại ở đây để
      // page/limit là number thật (cùng cách làm ở các router khác).
      const { q, page, limit } = listQuery.parse(req.query);
      let query = sb.from('profiles')
        .select('id, full_name, major, school, year, role, is_locked, created_at', { count: 'exact' });
      if (q) query = query.ilike('full_name', `%${q}%`);
      const { data, error, count } = await query
        .order('created_at', { ascending: false })
        .range(...range(page, limit));
      if (error) throw error;

      const items = data ?? [];
      const emails = await emailMap(sb, items.map((p) => p.id));
      res.json(pageResult(items.map((p) => ({ ...p, email: emails.get(p.id) ?? null })), page, limit, count ?? items.length));
    } catch (e) {
      next(e);
    }
  });

  // FR-ADM-02: khóa / mở khóa tài khoản. Không tự khóa mình và không khóa quản trị viên khác,
  // để một lần bấm nhầm không làm mất đường vào trang quản trị.
  r.patch('/users/:id/lock', validate({ params: idParam, body: lockSchema }), async (req, res, next) => {
    try {
      const sb = db();
      const { id } = req.params;
      if (id === req.user.id) throw badRequest('Không thể tự khóa tài khoản của mình');

      const { data: target, error: findErr } = await sb.from('profiles')
        .select('id, full_name, role, is_locked').eq('id', id).maybeSingle();
      if (findErr) throw findErr;
      if (!target) throw notFound('Không tìm thấy người dùng');
      if (target.role === 'admin' && req.body.is_locked) throw badRequest('Không thể khóa tài khoản quản trị khác');

      const { data, error } = await sb.from('profiles')
        .update({ is_locked: req.body.is_locked }).eq('id', id)
        .select('id, full_name, major, school, year, role, is_locked, created_at').single();
      if (error) throw error;
      res.json({ ...data, email: null });
    } catch (e) {
      next(e);
    }
  });

  // FR-ADM-01: danh sách nhóm kèm số thành viên đã duyệt và danh sách quản lý.
  r.get('/groups', validate({ query: listQuery }), async (req, res, next) => {
    try {
      const sb = db();
      // validate({ query }) không ghi kết quả đã parse trở lại req.query, nên parse lại ở đây để
      // page/limit là number thật (cùng cách làm ở các router khác).
      const { q, page, limit } = listQuery.parse(req.query);
      let query = sb.from('groups')
        .select('id, type, code, name, description, created_at', { count: 'exact' });
      if (q) query = query.or(`name.ilike.%${q}%,code.ilike.%${q}%`);
      const { data, error, count } = await query
        .order('name', { ascending: true })
        .range(...range(page, limit));
      if (error) throw error;

      const groups = data ?? [];
      if (!groups.length) return res.json(pageResult([], page, limit, count ?? 0));

      const ids = groups.map((g) => g.id);
      const { data: members, error: mErr } = await sb.from('group_members')
        .select('group_id, user_id, status, role').in('group_id', ids);
      if (mErr) throw mErr;

      const rows = members ?? [];
      const managers = rows.filter((m) => m.status === 'approved' && m.role === 'manager');
      const names = await profileMap(sb, managers.map((m) => m.user_id));

      const items = groups.map((g) => {
        const own = rows.filter((m) => m.group_id === g.id);
        return {
          ...g,
          member_count: own.filter((m) => m.status === 'approved').length,
          pending_count: own.filter((m) => m.status === 'pending').length,
          managers: managers.filter((m) => m.group_id === g.id)
            .map((m) => ({ id: m.user_id, full_name: names.get(m.user_id) ?? null })),
        };
      });
      res.json(pageResult(items, page, limit, count ?? items.length));
    } catch (e) {
      next(e);
    }
  });

  // FR-ADM-03: gán / gỡ quyền Quản lý nhóm. Gán cho người chưa là thành viên thì tạo luôn
  // membership đã duyệt (quyết định của admin) thay vì từ chối.
  r.patch('/groups/:id/managers/:userId', validate({ params: managerParams, body: managerSchema }), async (req, res, next) => {
    try {
      const sb = db();
      const { id, userId } = req.params;
      const { role } = req.body;

      const { data: group, error: gErr } = await sb.from('groups').select('id').eq('id', id).maybeSingle();
      if (gErr) throw gErr;
      if (!group) throw notFound('Không tìm thấy nhóm');

      const { data: user, error: uErr } = await sb.from('profiles').select('id, full_name').eq('id', userId).maybeSingle();
      if (uErr) throw uErr;
      if (!user) throw notFound('Không tìm thấy người dùng');

      const { data, error } = await sb.from('group_members')
        .upsert({ group_id: id, user_id: userId, role, status: 'approved' }, { onConflict: 'group_id,user_id' })
        .select('group_id, user_id, status, role').single();
      if (error) throw error;
      res.json({ ...data, user: { id: user.id, full_name: user.full_name } });
    } catch (e) {
      next(e);
    }
  });

  // FR-ADM-01: danh sách tài liệu toàn hệ thống (xóa vi phạm qua DELETE /api/documents/:id).
  r.get('/documents', validate({ query: listQuery }), async (req, res, next) => {
    try {
      const sb = db();
      // validate({ query }) không ghi kết quả đã parse trở lại req.query, nên parse lại ở đây để
      // page/limit là number thật (cùng cách làm ở các router khác).
      const { q, page, limit } = listQuery.parse(req.query);
      let query = sb.from('documents')
        .select('id, title, file_type, file_size, download_count, created_at, uploader_id, group_id', { count: 'exact' });
      if (q) query = query.ilike('title', `%${q}%`);
      const { data, error, count } = await query
        .order('created_at', { ascending: false })
        .range(...range(page, limit));
      if (error) throw error;

      const docs = data ?? [];
      const names = await profileMap(sb, docs.map((d) => d.uploader_id));
      const groupIds = [...new Set(docs.map((d) => d.group_id).filter(Boolean))];
      let groupNames = new Map();
      if (groupIds.length) {
        const { data: groups } = await sb.from('groups').select('id, name').in('id', groupIds);
        groupNames = new Map((groups ?? []).map((g) => [g.id, g.name]));
      }

      const items = docs.map((d) => ({
        ...d,
        uploader: { id: d.uploader_id, full_name: names.get(d.uploader_id) ?? null },
        group: d.group_id ? { id: d.group_id, name: groupNames.get(d.group_id) ?? null } : null,
      }));
      res.json(pageResult(items, page, limit, count ?? docs.length));
    } catch (e) {
      next(e);
    }
  });

  // FR-ADM-01: danh sách bài đăng toàn hệ thống (xóa vi phạm qua DELETE /api/posts/:id).
  r.get('/posts', validate({ query: listQuery }), async (req, res, next) => {
    try {
      const sb = db();
      // validate({ query }) không ghi kết quả đã parse trở lại req.query, nên parse lại ở đây để
      // page/limit là number thật (cùng cách làm ở các router khác).
      const { q, page, limit } = listQuery.parse(req.query);
      let query = sb.from('posts')
        .select('id, author_id, group_id, content, image_urls, created_at', { count: 'exact' });
      if (q) query = query.ilike('content', `%${q}%`);
      const { data, error, count } = await query
        .order('created_at', { ascending: false })
        .range(...range(page, limit));
      if (error) throw error;

      const posts = data ?? [];
      const names = await profileMap(sb, posts.map((p) => p.author_id));
      const groupIds = [...new Set(posts.map((p) => p.group_id).filter(Boolean))];
      let groupNames = new Map();
      if (groupIds.length) {
        const { data: groups } = await sb.from('groups').select('id, name').in('id', groupIds);
        groupNames = new Map((groups ?? []).map((g) => [g.id, g.name]));
      }

      const items = posts.map((p) => ({
        ...p,
        author: { id: p.author_id, full_name: names.get(p.author_id) ?? null },
        group: p.group_id ? { id: p.group_id, name: groupNames.get(p.group_id) ?? null } : null,
      }));
      res.json(pageResult(items, page, limit, count ?? posts.length));
    } catch (e) {
      next(e);
    }
  });

  // FR-ADM-04: hàng đợi báo cáo vi phạm. Admin kiêm vai trò điều hành viên (SRS 4).
  r.get('/reports', validate({ query: reportQuery }), async (req, res, next) => {
    try {
      const sb = db();
      const { status, page, limit } = reportQuery.parse(req.query);
      const { data, error, count } = await sb.from('reports')
        .select('id, target_type, target_id, reporter_id, reason, detail, status, resolved_by, resolved_at, created_at', { count: 'exact' })
        .eq('status', status)
        .order('created_at', { ascending: false })
        .range(...range(page, limit));
      if (error) throw error;

      const reports = data ?? [];
      const targets = await targetMap(sb, reports);
      const names = await profileMap(sb, [
        ...reports.flatMap((x) => [x.reporter_id, x.resolved_by]),
        ...[...targets.values()].map((x) => x.author_id),
      ]);
      const person = (id) => (id ? { id, full_name: names.get(id) ?? null } : null);

      const items = reports.map(({ reporter_id, resolved_by, ...x }) => {
        const target = targets.get(`${x.target_type}:${x.target_id}`);
        return {
          ...x,
          reporter: person(reporter_id),
          resolved_by: person(resolved_by),
          target: target ? { label: target.label, post_id: target.post_id, author: person(target.author_id) } : null,
        };
      });
      res.json(pageResult(items, page, limit, count ?? items.length));
    } catch (e) {
      next(e);
    }
  });

  // FR-ADM-04: xử lý / bỏ qua. Quyết định là cho nội dung, nên các báo cáo đang chờ khác của cùng
  // nội dung được đóng theo, không để lại trong hàng đợi.
  r.patch('/reports/:id', validate({ params: idParam, body: reportSchema }), async (req, res, next) => {
    try {
      const sb = db();
      const { data: report, error: findErr } = await sb.from('reports')
        .select('id, target_type, target_id, status').eq('id', req.params.id).maybeSingle();
      if (findErr) throw findErr;
      if (!report) throw notFound('Không tìm thấy báo cáo');
      if (report.status !== 'pending') throw new HttpError(409, 'Báo cáo này đã được xử lý');

      const { data, error } = await sb.from('reports')
        .update({ status: req.body.status, resolved_by: req.user.id, resolved_at: new Date().toISOString() })
        .eq('target_type', report.target_type)
        .eq('target_id', report.target_id)
        .eq('status', 'pending')
        .select('id');
      if (error) throw error;
      res.json({ id: report.id, status: req.body.status, closed_ids: (data ?? []).map((x) => x.id) });
    } catch (e) {
      next(e);
    }
  });

  return r;
}

export default createAdminRouter();
