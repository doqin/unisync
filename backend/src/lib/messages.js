// Tiện ích nghiệp vụ cho nhắn tin trực tiếp 1-1 giữa Mutual (FR-SOC-09) – phụ trách: Đức Huy (dhuyy-06).
import { decodeCursor, encodeCursor } from './posts.js';

export const CONVERSATION_SELECT = 'id, user_low_id, user_high_id, last_message_at, created_at';
export const PARTICIPANT_SELECT = 'conversation_id, user_id, last_read_message_id, last_read_at, updated_at';
export const MESSAGE_SELECT = 'id, conversation_id, sender_id, client_msg_id, content, image_path, recalled_at, created_at';
export const PEER_PROFILE_SELECT = 'id, full_name, avatar_url, major, school, year, is_locked';

export const DEFAULT_MESSAGE_LIMIT = 30;
export const MAX_MESSAGE_LIMIT = 100;
export const MAX_CONVERSATIONS_LIMIT = 100;
export const RECALLED_PLACEHOLDER = 'Tin nhắn đã được thu hồi';

export { decodeCursor, encodeCursor };

/** Chuẩn hóa cặp UUID thành `[low, high]` theo thứ tự từ điển để đảm bảo duy nhất 1 hội thoại/cặp. */
export function canonicalPair(a, b) {
  return a < b ? [a, b] : [b, a];
}

/** Lấy ID người dùng còn lại trong hội thoại 1-1. */
export function getPeerId(conversation, userId) {
  return conversation.user_low_id === userId ? conversation.user_high_id : conversation.user_low_id;
}

/** Chuẩn hóa tiếng Việt không dấu để tìm kiếm hội thoại theo tên. */
export function normalizeVi(s) {
  return String(s ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .trim();
}

/** Kiểm tra hàng loạt tập `peerId` đang có quan hệ Mutual với `viewerId`. */
export async function getMutualSet(sb, viewerId, peerIds) {
  const uniqueIds = [...new Set((peerIds ?? []).filter((id) => id && id !== viewerId))];
  if (!uniqueIds.length) return new Set();

  const [followingRes, followersRes] = await Promise.all([
    sb.from('follows').select('followee_id').eq('follower_id', viewerId).in('followee_id', uniqueIds),
    sb.from('follows').select('follower_id').eq('followee_id', viewerId).in('follower_id', uniqueIds),
  ]);
  if (followingRes.error) throw followingRes.error;
  if (followersRes.error) throw followersRes.error;

  const following = new Set((followingRes.data ?? []).map((r) => r.followee_id));
  const mutual = new Set();
  for (const r of followersRes.data ?? []) {
    if (following.has(r.follower_id)) mutual.add(r.follower_id);
  }
  return mutual;
}

/** Đánh giá quyền gửi tin nhắn mới tới đối phương. */
export function evaluateMessagingAccess(peerProfile, isMutual) {
  if (!peerProfile) {
    return {
      can_send: false,
      block_reason: 'peer_missing',
      block_message: 'Tài khoản này không còn tồn tại',
    };
  }
  if (peerProfile.is_locked) {
    return {
      can_send: false,
      block_reason: 'peer_locked',
      block_message: 'Tài khoản này đã bị khóa',
    };
  }
  if (!isMutual) {
    return {
      can_send: false,
      block_reason: 'not_mutual',
      block_message: 'Hai bạn không còn theo dõi lẫn nhau',
    };
  }
  return {
    can_send: true,
    block_reason: null,
    block_message: null,
  };
}

/** So sánh 2 mốc `(created_at, id)` theo thứ tự thời gian. */
export function compareMessageOrder(a, b) {
  const ta = Date.parse(a.created_at);
  const tb = Date.parse(b.created_at);
  if (ta !== tb) return ta - tb;
  if (a.created_at < b.created_at) return -1;
  if (a.created_at > b.created_at) return 1;
  if (a.id < b.id) return -1;
  if (a.id > b.id) return 1;
  return 0;
}

/** Chuyển dòng tin nhắn thô thành dữ liệu trả client (ẩn nội dung nếu đã thu hồi). */
export function formatMessage(row, signedImageMap = new Map()) {
  const isRecalled = Boolean(row.recalled_at);
  return {
    id: row.id,
    conversation_id: row.conversation_id,
    sender_id: row.sender_id,
    client_msg_id: row.client_msg_id ?? null,
    content: isRecalled ? null : (row.content ?? null),
    image_url: isRecalled || !row.image_path ? null : (signedImageMap.get(row.image_path) ?? null),
    has_image: Boolean(!isRecalled && row.image_path),
    is_recalled: isRecalled,
    recalled_at: row.recalled_at ?? null,
    created_at: row.created_at,
  };
}

/** Tạo chuỗi preview ngắn gọn cho danh sách hội thoại bên trái. */
export function buildMessagePreview(row) {
  if (!row) return '';
  if (row.recalled_at || row.is_recalled) return RECALLED_PLACEHOLDER;
  const text = String(row.content ?? '').replace(/\s+/g, ' ').trim();
  const hasImage = Boolean(row.image_path || row.has_image || row.image_url);
  if (hasImage && !text) return '[Hình ảnh]';
  if (hasImage && text) {
    const short = text.length > 60 ? `${text.slice(0, 59).trimEnd()}…` : text;
    return `[Hình ảnh] ${short}`;
  }
  if (text.length > 80) return `${text.slice(0, 79).trimEnd()}…`;
  return text;
}

/** Tải danh sách hội thoại mà `userId` tham gia và đã có ít nhất 1 tin nhắn. */
export async function loadActiveConversations(sb, userId, limit = MAX_CONVERSATIONS_LIMIT) {
  const [lowRes, highRes] = await Promise.all([
    sb
      .from('conversations')
      .select(CONVERSATION_SELECT)
      .eq('user_low_id', userId)
      .not('last_message_at', 'is', null)
      .order('last_message_at', { ascending: false })
      .limit(limit),
    sb
      .from('conversations')
      .select(CONVERSATION_SELECT)
      .eq('user_high_id', userId)
      .not('last_message_at', 'is', null)
      .order('last_message_at', { ascending: false })
      .limit(limit),
  ]);
  if (lowRes.error) throw lowRes.error;
  if (highRes.error) throw highRes.error;

  const byId = new Map();
  for (const c of [...(lowRes.data ?? []), ...(highRes.data ?? [])]) {
    if (c.last_message_at) byId.set(c.id, c);
  }
  return [...byId.values()]
    .sort((a, b) => {
      const ta = Date.parse(a.last_message_at ?? 0);
      const tb = Date.parse(b.last_message_at ?? 0);
      if (ta !== tb) return tb - ta;
      return a.id < b.id ? 1 : -1;
    })
    .slice(0, limit);
}

/** Tính số tin nhắn chưa đọc của từng hội thoại trong `conversations` cho `userId`. */
export async function countUnreadByConversation(sb, conversations, userId, participantMap) {
  const unreadMap = new Map();
  if (!conversations.length) return unreadMap;

  const convIds = conversations.map((c) => c.id);
  const { data: rows, error } = await sb
    .from('messages')
    .select('id, conversation_id, sender_id, created_at')
    .in('conversation_id', convIds)
    .neq('sender_id', userId);
  if (error) throw error;

  for (const row of rows ?? []) {
    const myRead = participantMap.get(row.conversation_id);
    const readMs = myRead?.last_read_at ? Date.parse(myRead.last_read_at) : null;
    if (readMs === null || Date.parse(row.created_at) > readMs) {
      unreadMap.set(row.conversation_id, (unreadMap.get(row.conversation_id) ?? 0) + 1);
    }
  }
  return unreadMap;
}

/** Đếm số hội thoại đang có tin chưa đọc từ đối phương (dùng cho huy hiệu trên Navbar). */
export async function countUnreadConversations(sb, userId) {
  const conversations = await loadActiveConversations(sb, userId, MAX_CONVERSATIONS_LIMIT);
  if (!conversations.length) return 0;

  const convIds = conversations.map((c) => c.id);
  const { data: parts, error } = await sb
    .from('conversation_participants')
    .select(PARTICIPANT_SELECT)
    .eq('user_id', userId)
    .in('conversation_id', convIds);
  if (error) throw error;

  const myPartMap = new Map((parts ?? []).map((p) => [p.conversation_id, p]));
  const unreadMap = await countUnreadByConversation(sb, conversations, userId, myPartMap);
  return unreadMap.size;
}
