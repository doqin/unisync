// Nhóm học phần và nhóm ngành (FR-GRP-*) – phụ trách: Quốc Hướng (thqhuong).
//
// Hợp đồng API nhóm (FR-GRP-01..06), sử dụng bảng `groups`, `group_members`, `posts`, `teamup_posts`:
//   - GET    /api/groups                        Danh sách nhóm (lọc `type`, `mine`, tìm `q`), kèm trạng thái thành viên
//   - GET    /api/groups/:id                    Chi tiết nhóm và trạng thái thành viên của tôi
//   - POST   /api/groups/:id/join               Gửi yêu cầu tham gia nhóm (alias: POST /api/groups/:id/requests)
//   - GET    /api/groups/:id/requests           Quản lý nhóm / Admin xem danh sách yêu cầu (?status=pending|approved|rejected)
//   - PATCH  /api/groups/:id/requests/:userId   Quản lý nhóm / Admin duyệt hoặc từ chối (alias: PATCH /api/groups/:id/members/:userId)
//   - GET    /api/groups/:id/members            Danh sách thành viên đã duyệt (quản lý xếp đầu)
//   - GET    /api/groups/:id/posts              Bảng tin nhóm phân trang cursor (đăng bài mới qua POST /api/posts kèm group_id)
//   - GET    /api/groups/:id/teamups            Danh sách bài tìm đồng đội trong nhóm
//   - DELETE /api/groups/:id/leave              Rời nhóm hoặc hủy yêu cầu đang pending (alias: DELETE /api/groups/:id/membership)
import { listTeamups, teamupQuery } from '../lib/teamups.js';
import { Router } from 'express';
import { z } from 'zod';
import { supabaseAdmin } from '../lib/supabase.js';
import { badRequest, forbidden, HttpError, notFound } from '../lib/errors.js';
import { canAccessGroup, canManageGroup, isAdmin } from '../lib/permissions.js';
import {
  DEFAULT_FEED_LIMIT,
  MAX_FEED_LIMIT,
  POST_SELECT,
  applyCursorFilter,
  assertGroupAccess,
  encodeCursor,
  hydratePosts,
  signAvatars,
} from '../lib/posts.js';
import { validate } from '../middleware/validate.js';
import { NOTIFICATION_TYPES, createNotification, createNotifications } from '../lib/notifications.js';

const groupIdParam = z.object({
  id: z.uuid('Nhóm không hợp lệ'),
});

const memberParams = z.object({
  id: z.uuid('Nhóm không hợp lệ'),
  userId: z.uuid('Người dùng không hợp lệ'),
});

const listQuerySchema = z.object({
  type: z.enum(['course', 'major'], { message: 'Loại nhóm không hợp lệ' }).optional(),
  q: z.string().trim().max(200, 'Từ khóa tối đa 200 ký tự').optional(),
  mine: z.enum(['0', '1', 'true', 'false']).optional(),
});

const requestsQuerySchema = z.object({
  status: z.enum(['pending', 'approved', 'rejected'], { message: 'Trạng thái không hợp lệ' }).optional(),
});

const reviewSchema = z.object({
  status: z.enum(['approved', 'rejected'], {
    message: 'Trạng thái duyệt phải là approved hoặc rejected',
  }),
});

const postsQuerySchema = z.object({
  cursor: z.string().max(120).optional(),
  limit: z.coerce.number().int().min(1).max(MAX_FEED_LIMIT).default(DEFAULT_FEED_LIMIT),
});

/** Chuẩn hóa chữ thường và bỏ dấu tiếng Việt để tìm kiếm không phân biệt dấu. */
function foldVi(str) {
  return (str ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[đĐ]/g, 'd')
    .toLowerCase();
}

/** Tải thông tin nhóm theo id; ném 404 nếu không tồn tại. */
async function loadGroup(sb, groupId) {
  const { data, error } = await sb
    .from('groups')
    .select('id, type, name, code, description, created_at')
    .eq('id', groupId)
    .maybeSingle();
  if (error) throw error;
  if (!data) throw notFound('Không tìm thấy nhóm');
  return data;
}

/** Đảm bảo nhóm tồn tại và người gọi là Quản lý nhóm hoặc Admin (FR-GRP-03). */
async function assertGroupManagerOrAdmin(sb, groupId, user, profile) {
  const group = await loadGroup(sb, groupId);
  if (canManageGroup(profile, null)) return group;
  const { data: member, error } = await sb
    .from('group_members')
    .select('status, role')
    .eq('group_id', groupId)
    .eq('user_id', user.id)
    .maybeSingle();
  if (error) throw error;
  if (!canManageGroup(profile, member)) {
    throw forbidden('Chỉ quản lý nhóm hoặc quản trị viên mới có quyền thực hiện');
  }
  return group;
}

/** Gửi thông báo cho quản lý nhóm khi có yêu cầu tham gia nhóm mới. */
async function notifyGroupJoinManagers(sb, group, requesterId) {
  try {
    const { data: managers, error } = await sb
      .from('group_members')
      .select('user_id')
      .eq('group_id', group.id)
      .eq('status', 'approved')
      .eq('role', 'manager')
      .limit(20);
    if (error || !managers?.length) return;
    await createNotifications(
      sb,
      managers.map((m) => ({
        userId: m.user_id,
        type: NOTIFICATION_TYPES.GROUP_JOIN_REQUEST,
        payload: {
          actor_id: requesterId,
          group_id: group.id,
          group_name: group.name,
          group_code: group.code,
        },
      })),
    );
  } catch {
    // Không làm gián đoạn luồng xin tham gia nhóm.
  }
}

/** Đếm thành viên đã duyệt theo từng nhóm bằng phân trang `.range()` để tránh giới hạn 1000 dòng của PostgREST. */
async function loadApprovedMemberCounts(sb, groupIds) {
  const PAGE_SIZE = 1000;
  const counts = new Map();
  if (groupIds && groupIds.length === 0) return counts;

  for (let offset = 0; ; offset += PAGE_SIZE) {
    let query = sb
      .from('group_members')
      .select('group_id')
      .eq('status', 'approved');
    if (groupIds && groupIds.length <= 50) {
      query = query.in('group_id', groupIds);
    }
    const { data, error } = await query
      .order('group_id')
      .order('user_id')
      .range(offset, offset + PAGE_SIZE - 1);
    if (error) throw error;
    const rows = data ?? [];
    for (const row of rows) {
      counts.set(row.group_id, (counts.get(row.group_id) ?? 0) + 1);
    }
    if (rows.length < PAGE_SIZE) break;
  }
  return counts;
}

/**
 * @param {object} [deps] thay thế khi test (Supabase giả).
 * @param {() => any} [deps.db] trả về client Supabase service_role.
 */
export function createGroupsRouter({ db = supabaseAdmin } = {}) {
  const r = Router();

  // FR-GRP-01: Danh sách nhóm (lọc theo loại: course/major, mine=1, tìm kiếm theo tên/mã/mô tả).
  r.get('/', validate({ query: listQuerySchema }), async (req, res, next) => {
    try {
      const sb = db();
      const type = req.query.type;
      const mineOnly = req.query.mine === '1' || req.query.mine === 'true';
      const keyword = foldVi(typeof req.query.q === 'string' ? req.query.q.trim() : '');

      let query = sb.from('groups').select('id, type, name, code, description, created_at');
      if (type) query = query.eq('type', type);
      const { data: groups, error } = await query.order('name');
      if (error) throw error;

      const { data: memberships, error: mErr } = await sb
        .from('group_members')
        .select('group_id, status, role, joined_at')
        .eq('user_id', req.user.id);
      if (mErr) throw mErr;

      const byGroup = new Map((memberships ?? []).map((m) => [m.group_id, m]));
      const filtered = (groups ?? []).filter((g) => {
        if (
          keyword &&
          !foldVi(g.name).includes(keyword) &&
          !foldVi(g.code).includes(keyword) &&
          !foldVi(g.description).includes(keyword)
        ) {
          return false;
        }
        if (mineOnly) {
          const st = byGroup.get(g.id)?.status;
          return st === 'approved' || st === 'pending';
        }
        return true;
      });

      const memberCounts =
        filtered.length > 0
          ? await loadApprovedMemberCounts(
              sb,
              filtered.map((g) => g.id),
            )
          : new Map();

      const items = filtered.map((g) => {
        const m = byGroup.get(g.id);
        return {
          ...g,
          member_count: memberCounts.get(g.id) ?? 0,
          my_status: m?.status ?? null,
          my_role: m?.role ?? null,
          can_manage: canManageGroup(req.profile, m),
        };
      });

      res.json({ items });
    } catch (e) {
      next(e);
    }
  });

  // FR-GRP-01: Chi tiết một nhóm kèm trạng thái thành viên và số lượng thành viên.
  r.get('/:id', validate({ params: groupIdParam }), async (req, res, next) => {
    try {
      const sb = db();
      const group = await loadGroup(sb, req.params.id);
      const [memberRes, approvedRes] = await Promise.all([
        sb
          .from('group_members')
          .select('status, role')
          .eq('group_id', req.params.id)
          .eq('user_id', req.user.id)
          .maybeSingle(),
        sb
          .from('group_members')
          .select('*', { count: 'exact', head: true })
          .eq('group_id', req.params.id)
          .eq('status', 'approved'),
      ]);
      if (memberRes.error) throw memberRes.error;
      if (approvedRes.error) throw approvedRes.error;

      const member = memberRes.data;
      const canAccess = canAccessGroup(req.profile, member);
      const canManage = canManageGroup(req.profile, member);
      const payload = {
        ...group,
        member_count: approvedRes.count ?? 0,
        my_status: member?.status ?? null,
        my_role: member?.role ?? null,
        can_access: canAccess,
        can_manage: canManage,
      };

      if (canManage) {
        const [pendingRes, managerRes] = await Promise.all([
          sb
            .from('group_members')
            .select('*', { count: 'exact', head: true })
            .eq('group_id', req.params.id)
            .eq('status', 'pending'),
          sb
            .from('group_members')
            .select('*', { count: 'exact', head: true })
            .eq('group_id', req.params.id)
            .eq('status', 'approved')
            .eq('role', 'manager'),
        ]);
        if (pendingRes.error) throw pendingRes.error;
        if (managerRes.error) throw managerRes.error;
        payload.pending_count = pendingRes.count ?? 0;
        payload.manager_count = managerRes.count ?? 0;
      }

      res.json(payload);
    } catch (e) {
      next(e);
    }
  });

  // FR-GRP-02: Gửi yêu cầu tham gia nhóm (hoặc gửi lại nếu trước đó bị từ chối).
  const handleJoin = async (req, res, next) => {
    try {
      const sb = db();
      const groupId = req.params.id;
      const group = await loadGroup(sb, groupId);

      const { data: existing, error: exErr } = await sb
        .from('group_members')
        .select('group_id, user_id, status, role, joined_at')
        .eq('group_id', groupId)
        .eq('user_id', req.user.id)
        .maybeSingle();
      if (exErr) throw exErr;

      if (existing?.status === 'approved') {
        throw new HttpError(409, 'Bạn đã là thành viên của nhóm này');
      }
      if (existing?.status === 'pending') {
        throw new HttpError(409, 'Yêu cầu tham gia nhóm đang chờ duyệt');
      }

      if (existing?.status === 'rejected') {
        const { data: updated, error: upErr } = await sb
          .from('group_members')
          .update({ status: 'pending', role: 'member', joined_at: new Date().toISOString() })
          .eq('group_id', groupId)
          .eq('user_id', req.user.id)
          .select()
          .single();
        if (upErr) throw upErr;
        await notifyGroupJoinManagers(sb, group, req.user.id);
        return res.status(200).json(updated);
      }

      const { data: created, error: insErr } = await sb
        .from('group_members')
        .insert({ group_id: groupId, user_id: req.user.id, status: 'pending', role: 'member' })
        .select()
        .single();
      if (insErr?.code === '23505') {
        throw new HttpError(409, 'Yêu cầu tham gia nhóm đang chờ duyệt');
      }
      if (insErr) throw insErr;
      await notifyGroupJoinManagers(sb, group, req.user.id);
      res.status(201).json(created);
    } catch (e) {
      next(e);
    }
  };

  r.post('/:id/join', validate({ params: groupIdParam }), handleJoin);
  r.post('/:id/requests', validate({ params: groupIdParam }), handleJoin);

  // FR-GRP-03: Quản lý nhóm / Admin xem danh sách yêu cầu tham gia (mặc định: pending).
  r.get(
    '/:id/requests',
    validate({ params: groupIdParam, query: requestsQuerySchema }),
    async (req, res, next) => {
      try {
        const sb = db();
        const groupId = req.params.id;
        const statusFilter = req.query.status || 'pending';

        await assertGroupManagerOrAdmin(sb, groupId, req.user, req.profile);

        const { data: members, error: mErr } = await sb
          .from('group_members')
          .select('group_id, user_id, status, role, joined_at')
          .eq('group_id', groupId)
          .eq('status', statusFilter)
          .order('joined_at');
        if (mErr) throw mErr;

        const list = members ?? [];
        if (list.length === 0) return res.json({ items: [] });

        const userIds = list.map((m) => m.user_id);
        const { data: profiles, error: pErr } = await sb
          .from('profiles')
          .select('id, full_name, avatar_url, major, school, year')
          .in('id', userIds);
        if (pErr) throw pErr;

        const signedProfiles = await signAvatars(sb, profiles ?? []);
        const profileMap = new Map(signedProfiles.map((p) => [p.id, p]));
        const items = list.map((m) => ({
          ...m,
          user: profileMap.get(m.user_id) ?? null,
        }));

        res.json({ items });
      } catch (e) {
        next(e);
      }
    },
  );

  // FR-GRP-03: Quản lý nhóm / Admin duyệt hoặc từ chối yêu cầu tham gia nhóm.
  const handleReview = async (req, res, next) => {
    try {
      const sb = db();
      const { id: groupId, userId } = req.params;
      const group = await assertGroupManagerOrAdmin(sb, groupId, req.user, req.profile);

      const { data: existing, error: exErr } = await sb
        .from('group_members')
        .select('group_id, user_id, status, role')
        .eq('group_id', groupId)
        .eq('user_id', userId)
        .maybeSingle();
      if (exErr) throw exErr;
      if (!existing) throw notFound('Không tìm thấy yêu cầu tham gia nhóm');
      if (existing.status === 'approved') {
        throw new HttpError(409, 'Thành viên này đã được duyệt, không thể thay đổi trạng thái qua mục duyệt yêu cầu');
      }
      if (existing.status === 'rejected' && req.body.status === 'rejected') {
        throw new HttpError(409, 'Yêu cầu này đã bị từ chối trước đó');
      }
      if (req.body.status === 'rejected' && existing.user_id === req.user.id) {
        throw forbidden('Không thể tự từ chối chính mình');
      }

      const patch = { status: req.body.status };
      if (req.body.status === 'approved') patch.joined_at = new Date().toISOString();

      const { data: updated, error: upErr } = await sb
        .from('group_members')
        .update(patch)
        .eq('group_id', groupId)
        .eq('user_id', userId)
        .select()
        .single();
      if (upErr) throw upErr;

      if (userId !== req.user.id) {
        await createNotification(sb, {
          userId,
          type: req.body.status === 'approved'
            ? NOTIFICATION_TYPES.GROUP_APPROVED
            : NOTIFICATION_TYPES.GROUP_REJECTED,
          payload: {
            actor_id: req.user.id,
            group_id: group.id,
            group_name: group.name,
            group_code: group.code,
            status: req.body.status,
          },
        });
      }

      res.json(updated);
    } catch (e) {
      next(e);
    }
  };

  r.patch('/:id/requests/:userId', validate({ params: memberParams, body: reviewSchema }), handleReview);
  r.patch('/:id/members/:userId', validate({ params: memberParams, body: reviewSchema }), handleReview);

  // FR-GRP-04: Danh sách thành viên đã duyệt của nhóm (chỉ thành viên đã duyệt hoặc Admin).
  r.get('/:id/members', validate({ params: groupIdParam }), async (req, res, next) => {
    try {
      const sb = db();
      await assertGroupAccess(
        sb,
        req.params.id,
        req.user.id,
        req.profile,
        'Chỉ thành viên đã được duyệt mới xem được danh sách thành viên',
      );

      const { data: members, error: mErr } = await sb
        .from('group_members')
        .select('group_id, user_id, status, role, joined_at')
        .eq('group_id', req.params.id)
        .eq('status', 'approved')
        .order('joined_at');
      if (mErr) throw mErr;

      const list = members ?? [];
      if (list.length === 0) return res.json({ items: [] });

      const userIds = list.map((m) => m.user_id);
      const { data: profiles, error: pErr } = await sb
        .from('profiles')
        .select('id, full_name, avatar_url, major, school, year')
        .in('id', userIds);
      if (pErr) throw pErr;

      const signed = await signAvatars(sb, profiles ?? []);
      const profileMap = new Map(signed.map((p) => [p.id, p]));
      const items = list
        .map((m) => ({
          ...m,
          user: profileMap.get(m.user_id) ?? null,
        }))
        .sort((a, b) => {
          const mgrDiff = (b.role === 'manager' ? 1 : 0) - (a.role === 'manager' ? 1 : 0);
          if (mgrDiff !== 0) return mgrDiff;
          return String(a.joined_at ?? '').localeCompare(String(b.joined_at ?? ''));
        });

      res.json({ items });
    } catch (e) {
      next(e);
    }
  });

  // FR-GRP-04, FR-GRP-05: Bảng tin nhóm (chỉ thành viên đã duyệt hoặc Admin).
  r.get(
    '/:id/posts',
    validate({ params: groupIdParam, query: postsQuerySchema }),
    async (req, res, next) => {
      try {
        const sb = db();
        await assertGroupAccess(
          sb,
          req.params.id,
          req.user.id,
          req.profile,
          'Chỉ thành viên đã được duyệt của nhóm mới xem được bảng tin nhóm',
        );

        const limit = Number(req.query.limit ?? DEFAULT_FEED_LIMIT);
        let q = sb.from('posts').select(POST_SELECT).eq('group_id', req.params.id);
        q = applyCursorFilter(q, req.query.cursor);

        const { data: rows, error } = await q
          .order('created_at', { ascending: false })
          .order('id', { ascending: false })
          .limit(limit + 1);
        if (error) throw error;

        const list = rows ?? [];
        const hasMore = list.length > limit;
        const slice = list.slice(0, limit);
        const items = slice.length ? await hydratePosts(sb, slice, req.user.id) : [];

        res.json({
          items,
          next_cursor: hasMore ? encodeCursor(slice[slice.length - 1]) : null,
          has_more: hasMore,
        });
      } catch (e) {
        next(e);
      }
    },
  );

  // FR-GRP-04: Danh sách bài team-up trong nhóm (chỉ thành viên đã duyệt hoặc Admin).
  r.get('/:id/teamups', validate({ params: groupIdParam, query: teamupQuery }), async (req, res, next) => {
    try {
      const sb = db();
      await assertGroupAccess(
        sb,
        req.params.id,
        req.user.id,
        req.profile,
        'Chỉ thành viên đã được duyệt mới xem được bài tìm đồng đội của nhóm',
      );

      res.json(await listTeamups(sb, req.user.id, {
        ...teamupQuery.parse(req.query), group_id: req.params.id,
      }));
    } catch (e) {
      next(e);
    }
  });

  // FR-GRP-06: Thành viên rời nhóm hoặc hủy yêu cầu tham gia đang chờ duyệt.
  const handleLeave = async (req, res, next) => {
    try {
      const sb = db();
      const groupId = req.params.id;
      const group = await loadGroup(sb, groupId);

      const { data: existing, error: exErr } = await sb
        .from('group_members')
        .select('group_id, user_id, status, role')
        .eq('group_id', groupId)
        .eq('user_id', req.user.id)
        .maybeSingle();
      if (exErr) throw exErr;
      if (!existing) throw notFound('Bạn chưa tham gia nhóm này');
      if (existing.status !== 'approved' && existing.status !== 'pending') {
        throw badRequest('Bạn không phải thành viên của nhóm này');
      }

      if (existing.status === 'approved' && existing.role === 'manager' && !isAdmin(req.profile)) {
        const { count: managerCount, error: mcErr } = await sb
          .from('group_members')
          .select('*', { count: 'exact', head: true })
          .eq('group_id', groupId)
          .eq('status', 'approved')
          .eq('role', 'manager');
        if (mcErr) throw mcErr;
        if ((managerCount ?? 0) <= 1) {
          throw new HttpError(
            409,
            'Nhóm cần ít nhất một Quản lý nhóm. Hãy chuyển quyền quản lý cho người khác trước khi rời.',
          );
        }
      }

      const { error: delErr } = await sb
        .from('group_members')
        .delete()
        .eq('group_id', groupId)
        .eq('user_id', req.user.id);
      if (delErr) throw delErr;

      res.status(204).end();
    } catch (e) {
      next(e);
    }
  };

  r.delete('/:id/leave', validate({ params: groupIdParam }), handleLeave);
  r.delete('/:id/membership', validate({ params: groupIdParam }), handleLeave);

  return r;
}

export default createGroupsRouter();
