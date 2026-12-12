import { z } from 'zod';
import { forbidden, notFound, HttpError } from './errors.js';
import { loadSignedAuthors, assertGroupAccess } from './posts.js';
import { getMembership } from '../middleware/group.js';

export const teamupQuery = z.object({
  group_id: z.uuid().optional(),
  q: z.string().trim().max(200).default(''),
  status: z.enum(['open', 'filled', 'closed']).optional(),
  page: z.coerce.number().int().min(1).max(100000).default(1),
});

export async function teamupRpc(sb, name, params) {
  const { data, error } = await sb.rpc(name, params);
  if (error) {
    if (/^PT(400|403|404|409)$/.test(error.code)) {
      throw new HttpError(Number(error.code.slice(2)), error.message);
    }
    throw error;
  }
  return data;
}

export async function listTeamups(sb, actor, { group_id, q, status, page = 1, id }) {
  const rows = await teamupRpc(sb, 'list_teamups', {
    p_actor: actor, p_id: id ?? null, p_group: group_id ?? null,
    p_status: status ?? null, p_q: q ?? '', p_page: page,
  });
  const slice = rows.slice(0, 12);
  const authors = await loadSignedAuthors(sb, slice.map((t) => t.author_id));
  const items = slice.map((t) => ({ ...t, author: authors.get(t.author_id) ?? null }));
  return { items, page, has_more: rows.length > 12 };
}

export async function loadTeamup(sb, req, { owner = false, write = false } = {}) {
  const { data: post, error } = await sb.from('teamup_posts')
    .select('id, group_id, author_id, title').eq('id', req.params.id).maybeSingle();
  if (error) throw error;
  if (!post) throw notFound('Không tìm thấy bài tuyển');
  if (write) await requireCourseMember(sb, post.group_id, req.user.id);
  else await assertGroupAccess(sb, post.group_id, req.user.id, req.profile);
  if (owner && post.author_id !== req.user.id) throw forbidden('Chỉ chủ bài được thực hiện thao tác này');
  return post;
}

export async function requireCourseMember(sb, groupId, actor) {
  const { data, error } = await sb.from('groups').select('type').eq('id', groupId).maybeSingle();
  if (error) throw error;
  if (!data) throw notFound('Không tìm thấy học phần');
  if (data.type !== 'course' || (await getMembership(groupId, actor, () => sb))?.status !== 'approved') {
    throw forbidden('Chỉ thành viên đã duyệt của nhóm học phần mới được tham gia Team-up');
  }
}
