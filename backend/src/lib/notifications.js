// Tiện ích tạo và nạp thông báo trong ứng dụng (FR-SOC-07, FR-TEAM-08) – phụ trách: Đức Huy (dhuyy-06).
import { loadSignedAuthors } from './posts.js';

export const NOTIFICATION_TYPES = Object.freeze({
  FOLLOW: 'follow',
  POST_LIKE: 'post_like',
  POST_COMMENT: 'post_comment',
  COMMENT_REPLY: 'comment_reply',
  COMMENT_REACTION: 'comment_reaction',
  MENTION: 'mention',
  GROUP_JOIN_REQUEST: 'group_join_request',
  GROUP_APPROVED: 'group_approved',
  GROUP_REJECTED: 'group_rejected',
  TEAMUP_REQUEST: 'teamup_request',
  TEAMUP_ACCEPTED: 'teamup_accepted',
  TEAMUP_DECLINED: 'teamup_declined',
});

const MENTION_TOKEN_RE = /@\[([^\]\n]+)\]\(([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\)/gi;

/** Rút gọn nội dung bài đăng/bình luận để hiển thị trong thông báo (giải mã @mention thành @Tên). */
export function cleanExcerpt(content, maxLen = 90) {
  const plain = String(content ?? '')
    .replace(MENTION_TOKEN_RE, '@$1')
    .replace(/\s+/g, ' ')
    .trim();
  if (!plain) return '';
  if (plain.length <= maxLen) return plain;
  return `${plain.slice(0, maxLen - 1).trimEnd()}…`;
}

/** Tách danh sách UUID người dùng được @mention trong nội dung (không trùng lặp). */
export function extractMentionIds(content) {
  const source = String(content ?? '');
  if (!source) return [];
  const ids = new Set();
  for (const m of source.matchAll(MENTION_TOKEN_RE)) {
    ids.add(m[2].toLowerCase());
  }
  return [...ids];
}

/**
 * Ghi một hoặc nhiều thông báo vào bảng `notifications`.
 * Không bao giờ ném lỗi ra ngoài để tránh làm hỏng thao tác chính (theo dõi, thích, bình luận, duyệt nhóm, team-up).
 */
export async function createNotifications(sb, items) {
  try {
    if (!sb || typeof sb.from !== 'function') return [];
    const seen = new Set();
    const rows = [];
    for (const item of items ?? []) {
      const userId = item?.userId;
      const type = item?.type;
      const payload = item?.payload ?? {};
      if (!userId || !type) continue;
      if (payload.actor_id && payload.actor_id === userId) continue;
      const key = `${userId}:${type}`;
      if (seen.has(key)) continue;
      seen.add(key);
      rows.push({ user_id: userId, type, payload });
    }
    if (!rows.length) return [];

    const query = sb.from('notifications');
    if (!query || typeof query.insert !== 'function') return [];
    const { data, error } = await query.insert(rows).select('id, user_id, type, payload, is_read, created_at');
    if (error) {
      console.warn('Không ghi được thông báo:', error.message ?? error);
      return [];
    }
    return data ?? [];
  } catch (err) {
    console.warn('Lỗi tạo thông báo:', err?.message ?? err);
    return [];
  }
}

/** Ghi 1 thông báo đơn lẻ (bỏ qua nếu tự thông báo cho chính mình). */
export async function createNotification(sb, item) {
  const created = await createNotifications(sb, [item]);
  return created[0] ?? null;
}

/**
 * Thông báo cho các người dùng được @mention trong bài đăng/bình luận.
 * Với bài trong nhóm kín, chỉ thông báo cho thành viên đã duyệt của nhóm hoặc Admin để tránh lộ thông tin nhóm.
 */
export async function notifyMentionedUsers(
  sb,
  { actorId, content, groupId = null, postId, commentId = null, excludeIds = [] },
) {
  try {
    const excluded = new Set([actorId, ...(excludeIds ?? [])].filter(Boolean).map((x) => String(x).toLowerCase()));
    const candidateIds = extractMentionIds(content).filter((id) => !excluded.has(id));
    if (!candidateIds.length) return [];

    const { data: profiles, error: pErr } = await sb
      .from('profiles')
      .select('id, role')
      .in('id', candidateIds);
    if (pErr || !profiles?.length) return [];

    let allowedIds = profiles.map((p) => p.id);
    if (groupId) {
      const adminIds = new Set(profiles.filter((p) => p.role === 'admin').map((p) => p.id));
      const { data: members, error: mErr } = await sb
        .from('group_members')
        .select('user_id')
        .eq('group_id', groupId)
        .eq('status', 'approved')
        .in('user_id', allowedIds);
      if (mErr) return [];
      const memberSet = new Set((members ?? []).map((m) => m.user_id));
      allowedIds = allowedIds.filter((id) => adminIds.has(id) || memberSet.has(id));
    }
    if (!allowedIds.length) return [];

    const excerpt = cleanExcerpt(content);
    return createNotifications(
      sb,
      allowedIds.map((userId) => ({
        userId,
        type: NOTIFICATION_TYPES.MENTION,
        payload: {
          actor_id: actorId,
          post_id: postId,
          ...(commentId ? { comment_id: commentId } : {}),
          excerpt,
        },
      })),
    );
  } catch (err) {
    console.warn('Lỗi tạo thông báo mention:', err?.message ?? err);
    return [];
  }
}

/** Tạo thông báo trong ứng dụng cho các sự kiện Team-up (FR-TEAM-08). */
export async function notifyTeamupInApp(sb, { post, request, actor }) {
  if (!post || !request || !['pending', 'accepted', 'declined'].includes(request.status)) return null;
  const actorId = actor?.id ?? null;
  const isNewRequest = request.status === 'pending';
  const recipientId = isNewRequest ? post.author_id : request.user_id;
  if (!recipientId || (actorId && recipientId === actorId)) return null;

  const type = isNewRequest
    ? NOTIFICATION_TYPES.TEAMUP_REQUEST
    : request.status === 'accepted'
      ? NOTIFICATION_TYPES.TEAMUP_ACCEPTED
      : NOTIFICATION_TYPES.TEAMUP_DECLINED;

  return createNotification(sb, {
    userId: recipientId,
    type,
    payload: {
      actor_id: actorId,
      teamup_id: post.id,
      teamup_title: post.title,
      request_id: request.id,
      status: request.status,
    },
  });
}

/** Gắn thông tin người thực hiện (`actor`: id, full_name, avatar_url đã ký) vào danh sách thông báo. */
export async function hydrateNotifications(sb, rows) {
  if (!rows?.length) return [];
  const actorIds = rows.map((r) => r.payload?.actor_id).filter(Boolean);
  const actorMap = await loadSignedAuthors(sb, actorIds);
  return rows.map((r) => ({
    ...r,
    actor: r.payload?.actor_id ? (actorMap.get(r.payload.actor_id) ?? null) : null,
  }));
}
