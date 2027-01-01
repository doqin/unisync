// Tiện ích thuần định dạng, đồng bộ unread badge và typing cho nhắn tin trực tiếp 1-1 (FR-SOC-09).
export const MAX_MESSAGE_LENGTH = 2000;
export const MESSAGES_PAGE_LIMIT = 30;
export const RECALLED_TEXT = 'Tin nhắn đã được thu hồi';
export const TYPING_THROTTLE_MS = 2000;
export const TYPING_TIMEOUT_MS = 3500;

const URL_RE = /(https?:\/\/[^\s<>()]+)/gi;

// ───────── Đồng bộ số hội thoại chưa đọc giữa Layout và trang /messages ─────────

let unreadConversations = 0;
const listeners = new Set();

function emitUnread() {
  for (const fn of listeners) fn(unreadConversations);
}

export function getMessageUnreadCount() {
  return unreadConversations;
}

export function setMessageUnreadCount(next) {
  const normalized = Math.max(0, Number(next) || 0);
  if (normalized === unreadConversations) return;
  unreadConversations = normalized;
  emitUnread();
}

export function subscribeMessageUnreadCount(listener) {
  listeners.add(listener);
  listener(unreadConversations);
  return () => listeners.delete(listener);
}

// ───────── Tách URL an toàn (không dùng chèn HTML thô) ─────────

/**
 * Tách nội dung tin nhắn thành danh sách đoạn văn bản thuần và liên kết https?:// an toàn.
 * @returns {Array<{ type: 'text', text: string } | { type: 'link', href: string, text: string }>}
 */
export function parseMessageSegments(raw) {
  const text = String(raw ?? '');
  if (!text) return [];

  const segments = [];
  let lastIdx = 0;
  for (const match of text.matchAll(URL_RE)) {
    const start = match.index ?? 0;
    const rawUrl = match[0];
    if (start > lastIdx) {
      segments.push({ type: 'text', text: text.slice(lastIdx, start) });
    }
    // Tách dấu câu cuối câu khỏi liên kết để gộp vào đoạn văn bản kế tiếp (vd: "https://example.com.").
    const cleaned = rawUrl.replace(/[.,;:!?]+$/, '');
    if (cleaned) {
      segments.push({ type: 'link', href: cleaned, text: cleaned });
    }
    lastIdx = start + cleaned.length;
  }
  if (lastIdx < text.length) {
    segments.push({ type: 'text', text: text.slice(lastIdx) });
  }
  return segments;
}

// ───────── Hợp nhất & sắp xếp tin nhắn, trạng thái Đã xem, preview ─────────

function compareMessages(a, b) {
  const ta = Date.parse(a.created_at ?? 0);
  const tb = Date.parse(b.created_at ?? 0);
  if (ta !== tb) return ta - tb;
  const sa = String(a.id ?? a.client_msg_id ?? '');
  const sb = String(b.id ?? b.client_msg_id ?? '');
  return sa.localeCompare(sb);
}

/**
 * Hợp nhất danh sách tin nhắn hiện có với tin nhắn mới/cập nhật:
 * - Khớp theo `id` thật hoặc `client_msg_id` (thay thế bong bóng optimistic).
 * - Giữ nguyên tin có `status: 'failed' | 'sending'` chưa được server xác nhận.
 * - Sắp xếp tăng dần theo `(created_at, id)`.
 */
export function mergeMessages(existing, incoming) {
  const byKey = new Map();
  const clientKeyToReal = new Map();

  for (const msg of existing ?? []) {
    const key = msg.id ? `id:${msg.id}` : `tmp:${msg.client_msg_id}`;
    byKey.set(key, msg);
    if (msg.client_msg_id) clientKeyToReal.set(msg.client_msg_id, key);
  }

  for (const msg of incoming ?? []) {
    if (!msg) continue;
    const nextKey = msg.id ? `id:${msg.id}` : `tmp:${msg.client_msg_id}`;
    const existingByClient = msg.client_msg_id ? clientKeyToReal.get(msg.client_msg_id) : null;
    if (existingByClient && existingByClient !== nextKey) {
      byKey.delete(existingByClient);
    }
    const prev = byKey.get(nextKey);
    // Không ghi đè tin đã có signed image_url bằng payload thô chưa có signed URL.
    const merged = prev
      ? {
          ...prev,
          ...msg,
          image_url: msg.is_recalled
            ? null
            : (msg.image_url !== undefined ? msg.image_url : prev.image_url),
        }
      : msg;
    byKey.set(nextKey, merged);
    if (merged.client_msg_id) clientKeyToReal.set(merged.client_msg_id, nextKey);
  }

  return [...byKey.values()].sort(compareMessages);
}

/** Tạo cursor `<iso>|<uuid>` khớp backend/src/lib/posts.js. */
export function encodeMessageCursor(msg) {
  if (!msg?.created_at || !msg?.id) return null;
  const iso = new Date(msg.created_at).toISOString();
  return `${iso}|${msg.id}`;
}

/** Tìm ID tin nhắn cuối cùng do mình gửi (đã gửi lên server) mà đối phương đã xem. */
export function findLastReadMessageId(messages, myUserId, peerLastReadAt, peerLastReadMessageId) {
  if (!myUserId || (!peerLastReadAt && !peerLastReadMessageId)) return null;
  const readMs = peerLastReadAt ? Date.parse(peerLastReadAt) : null;
  let lastSeenId = null;

  for (const msg of messages ?? []) {
    if (!msg?.id || msg.sender_id !== myUserId) continue;
    if (msg.local_status === 'sending' || msg.local_status === 'failed') continue;
    if (peerLastReadMessageId && msg.id === peerLastReadMessageId) {
      lastSeenId = msg.id;
      continue;
    }
    if (readMs !== null && Date.parse(msg.created_at) <= readMs) {
      lastSeenId = msg.id;
    }
  }
  return lastSeenId;
}

/** Tạo dòng preview cho danh sách hội thoại ở cột trái. */
export function conversationPreview(conv, myUserId) {
  const last = conv?.last_message;
  if (!last) return 'Chưa có tin nhắn';
  const prefix = last.sender_id === myUserId ? 'Bạn: ' : '';
  if (last.is_recalled) return `${prefix}${RECALLED_TEXT}`;
  if (last.preview) return `${prefix}${last.preview}`;
  const text = String(last.content ?? '').replace(/\s+/g, ' ').trim();
  const hasImage = Boolean(last.has_image || last.image_url);
  if (hasImage && !text) return `${prefix}[Hình ảnh]`;
  if (hasImage && text) return `${prefix}[Hình ảnh] ${text}`;
  return `${prefix}${text}`;
}

// ───────── Throttle & timeout cho chỉ báo Đang nhập (Typing Broadcast) ─────────

/** Trả hàm kiểm tra throttle gửi tín hiệu typing (mặc định tối đa 1 lần mỗi 2 giây). */
export function createTypingThrottle(intervalMs = TYPING_THROTTLE_MS, nowFn = () => Date.now()) {
  let lastSentAt = -Infinity;
  return {
    shouldSend() {
      const now = nowFn();
      if (now - lastSentAt < intervalMs) return false;
      lastSentAt = now;
      return true;
    },
    reset() {
      lastSentAt = -Infinity;
    },
  };
}

/** Kiểm tra tín hiệu typing gần nhất còn hiệu lực hay đã quá hạn tự ẩn. */
export function isTypingActive(lastTypedAt, now = Date.now(), timeoutMs = TYPING_TIMEOUT_MS) {
  if (!lastTypedAt) return false;
  return now - lastTypedAt < timeoutMs;
}
