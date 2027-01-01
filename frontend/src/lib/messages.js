// Tiện ích thuần định dạng, đồng bộ unread badge và typing cho nhắn tin trực tiếp 1-1 (FR-SOC-09).
export const MAX_MESSAGE_LENGTH = 2000;
export const MESSAGES_PAGE_LIMIT = 30;
export const RECALLED_TEXT = 'Tin nhắn đã được thu hồi';
export const UNAVAILABLE_REPLY_TEXT = 'Tin nhắn không còn khả dụng';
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

/**
 * Tìm ID tin nhắn cuối cùng do mình gửi mà đối phương đã xem.
 * Nếu đối phương đã nhắn tin mới hơn sau tin cuối cùng của mình → trả `null` (không hiện "Đã xem" cũ).
 */
export function findLastReadMessageId(messages, myUserId, peerLastReadAt, peerLastReadMessageId) {
  if (!myUserId || (!peerLastReadAt && !peerLastReadMessageId)) return null;
  const list = messages ?? [];
  const lastConfirmed = findLastConfirmedMessage(list);
  if (!lastConfirmed || lastConfirmed.sender_id !== myUserId) return null;

  const readMs = peerLastReadAt ? Date.parse(peerLastReadAt) : null;
  let lastSeenId = null;

  for (const msg of list) {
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

function findLastConfirmedMessage(messages) {
  for (let i = (messages?.length ?? 0) - 1; i >= 0; i -= 1) {
    const m = messages[i];
    if (m?.id && m.local_status !== 'sending' && m.local_status !== 'failed') {
      return m;
    }
  }
  return null;
}

/**
 * Tìm ID tin nhắn gần nhất của mình nếu tin đó vẫn là tin cuối cùng trong hội thoại.
 * Nếu đối phương đã nhắn lại sau mình → trả `null` (không hiện "Đã gửi" cũ).
 */
export function findLastOwnConfirmedId(messages, myUserId) {
  if (!myUserId) return null;
  const lastConfirmed = findLastConfirmedMessage(messages);
  return lastConfirmed?.sender_id === myUserId ? lastConfirmed.id : null;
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

// ───────── Quản lý danh sách khung Mini Chat & Bubble Stack (thuần, dùng chung cho Context và test) ─────────

export const MINI_CHAT_MIN_WIDTH = 576;
export const MAX_MINI_WINDOWS_COMPACT = 1;
export const MAX_MINI_WINDOWS_TABLET = 2;
export const MAX_MINI_WINDOWS_DESKTOP = 3;
export const MAX_VISIBLE_BUBBLES = 4;

/** Số khung Mini Chat tối đa theo chiều rộng viewport (`0` = ẩn trên điện thoại < 576px). */
export function getMaxMiniWindows(width) {
  const w = Number(width) || 0;
  if (w < MINI_CHAT_MIN_WIDTH) return 0;
  if (w < 992) return MAX_MINI_WINDOWS_COMPACT;
  if (w < 1200) return MAX_MINI_WINDOWS_TABLET;
  return MAX_MINI_WINDOWS_DESKTOP;
}

/** Chuẩn hóa 1 mục window cũ/mới để luôn có `lastActiveAt`. */
function normalizeWin(w, fallbackNow) {
  return {
    conversationId: w.conversationId,
    minimized: Boolean(w.minimized),
    lastActiveAt: typeof w.lastActiveAt === 'number' && Number.isFinite(w.lastActiveAt)
      ? w.lastActiveAt
      : fallbackNow,
  };
}

/** Thu gọn các khung đang mở cũ nhất (ít tương tác nhất theo LRU) thành Bubble Stack để còn đúng `maxExpanded`. */
function collapseOverflowExpanded(list, maxExpanded, excludeId = null) {
  const limit = Math.max(1, maxExpanded);
  let next = list;
  const countExpanded = (arr) => arr.filter((w) => !w.minimized).length;

  while (countExpanded(next) > limit) {
    let victimIdx = -1;
    let oldest = Infinity;
    for (let i = 0; i < next.length; i += 1) {
      const w = next[i];
      if (w.minimized || (excludeId && w.conversationId === excludeId)) continue;
      if (w.lastActiveAt < oldest) {
        oldest = w.lastActiveAt;
        victimIdx = i;
      }
    }
    if (victimIdx === -1) break;
    next = next.map((w, i) => (i === victimIdx ? { ...w, minimized: true } : w));
  }
  return next;
}

/**
 * Người dùng chủ động mở 1 khung Mini Chat:
 * - Đã có thì đặt `minimized: false` và cập nhật `lastActiveAt`.
 * - Chưa có thì thêm vào cuối; nếu vượt `maxExpanded` thì thu gọn khung ít tương tác nhất (LRU) thành bubble.
 * @param {Array<{ conversationId: string, minimized: boolean, lastActiveAt?: number }>} windows
 * @param {string} conversationId
 * @param {number} [maxExpanded]
 * @param {number} [now]
 */
export function openMiniWindow(windows, conversationId, maxExpanded = MAX_MINI_WINDOWS_DESKTOP, now = Date.now()) {
  if (!conversationId) return windows ?? [];
  const base = (Array.isArray(windows) ? windows : []).map((w) => normalizeWin(w, 0));
  const existingIdx = base.findIndex((w) => w.conversationId === conversationId);

  let next;
  if (existingIdx !== -1) {
    next = base.map((w, i) => (
      i === existingIdx ? { ...w, minimized: false, lastActiveAt: now } : w
    ));
  } else {
    next = [...base, { conversationId, minimized: false, lastActiveAt: now }];
  }
  return collapseOverflowExpanded(next, maxExpanded, conversationId);
}

/**
 * Khi có tin nhắn mới từ người khác ngoài trang /messages:
 * - Nếu hội thoại đang mở: chỉ cập nhật `lastActiveAt`.
 * - Nếu hội thoại đang thu gọn trong Bubble Stack: giữ `minimized: true`, đẩy `lastActiveAt` lên mới nhất.
 * - Nếu chưa có: nếu còn chỗ khung mở thì mở khung; nếu đã đầy thì KHÔNG spam popup, đưa thẳng vào Bubble Stack.
 */
export function receiveIncomingMiniWindow(
  windows,
  conversationId,
  maxExpanded = MAX_MINI_WINDOWS_DESKTOP,
  now = Date.now(),
) {
  if (!conversationId) return windows ?? [];
  const base = (Array.isArray(windows) ? windows : []).map((w) => normalizeWin(w, 0));
  const existingIdx = base.findIndex((w) => w.conversationId === conversationId);
  if (existingIdx !== -1) {
    return base.map((w, i) => (
      i === existingIdx ? { ...w, lastActiveAt: now } : w
    ));
  }

  const expandedCount = base.filter((w) => !w.minimized).length;
  const shouldMinimize = maxExpanded <= 0 || expandedCount >= maxExpanded;
  return [...base, { conversationId, minimized: shouldMinimize, lastActiveAt: now }];
}

/** Cập nhật mốc tương tác gần nhất (LRU) của 1 khung Mini Chat. */
export function touchMiniWindow(windows, conversationId, now = Date.now()) {
  const list = Array.isArray(windows) ? windows : [];
  let changed = false;
  const next = list.map((w) => {
    if (w.conversationId !== conversationId) return w;
    changed = true;
    return { ...w, lastActiveAt: now };
  });
  return changed ? next : list;
}

/** Thu gọn 1 khung Mini Chat thành avatar tròn trong Bubble Stack. */
export function minimizeMiniWindow(windows, conversationId, now = Date.now()) {
  const list = Array.isArray(windows) ? windows : [];
  return list.map((w) => (
    w.conversationId === conversationId ? { ...w, minimized: true, lastActiveAt: now } : w
  ));
}

/** Đảo trạng thái thu nhỏ của một khung Mini Chat. */
export function toggleMinimizeMiniWindow(windows, conversationId, now = Date.now()) {
  const list = Array.isArray(windows) ? windows : [];
  return list.map((w) => (
    w.conversationId === conversationId
      ? { ...w, minimized: !w.minimized, lastActiveAt: now }
      : w
  ));
}

/** Đóng hẳn một khung Mini Chat (gỡ khỏi cả khung mở lẫn Bubble Stack). */
export function closeMiniWindow(windows, conversationId) {
  const list = Array.isArray(windows) ? windows : [];
  return list.filter((w) => w.conversationId !== conversationId);
}

/** Khi thu hẹp viewport: chuyển các khung mở cũ nhất (LRU) về Bubble Stack thay vì xóa mất. */
export function clampMiniWindows(windows, maxExpanded) {
  const list = (Array.isArray(windows) ? windows : []).map((w) => normalizeWin(w, 0));
  return collapseOverflowExpanded(list, maxExpanded);
}

/**
 * Tách danh sách window thành:
 * - `expanded`: các khung đang mở (giữ nguyên thứ tự để khung không bị nhảy khi đang chat).
 * - `visibleBubbles`: tối đa `maxVisibleBubbles` avatar gần nhất (mới tương tác / mới có tin lên đầu).
 * - `overflowBubbles`: phần dư gom vào nút `+N`.
 */
export function partitionMiniWindows(windows, maxVisibleBubbles = MAX_VISIBLE_BUBBLES) {
  const list = (Array.isArray(windows) ? windows : []).map((w) => normalizeWin(w, 0));
  const expanded = list.filter((w) => !w.minimized);
  const minimizedSorted = list
    .filter((w) => w.minimized)
    .sort((a, b) => b.lastActiveAt - a.lastActiveAt);

  const cap = Math.max(0, maxVisibleBubbles);
  return {
    expanded,
    visibleBubbles: minimizedSorted.slice(0, cap),
    overflowBubbles: minimizedSorted.slice(cap),
  };
}

/**
 * Định dạng thông tin hiển thị của hội thoại (sẵn sàng cho cả 1-1 lẫn nhóm nhiều người):
 * - 1-1: 1 avatar đơn + tên người dùng.
 * - Nhóm (`is_group: true`): tối đa 2 avatar chồng nhau + tên nhóm (hoặc "Tên A, Tên B +N" nếu chưa có tên).
 */
export function getConversationDisplay(conv) {
  if (conv?.is_group) {
    const participants = Array.isArray(conv.participants) ? conv.participants : [];
    const customName = String(conv.name ?? '').trim();
    const shortName = (p) => {
      const full = String(p?.full_name ?? '').trim();
      if (!full) return 'Sinh viên';
      const parts = full.split(/\s+/);
      return parts[parts.length - 1];
    };
    let title = customName;
    if (!title) {
      if (participants.length === 0) title = 'Nhóm chat';
      else if (participants.length <= 2) title = participants.map(shortName).join(', ');
      else title = `${shortName(participants[0])}, ${shortName(participants[1])} +${participants.length - 2}`;
    }
    return {
      isGroup: true,
      title,
      avatars: participants.slice(0, 2),
    };
  }

  return {
    isGroup: false,
    title: conv?.peer?.full_name || 'Sinh viên',
    avatars: conv?.peer ? [conv.peer] : [],
  };
}

// ───────── Reaction & Reply helpers (thuần, dùng chung cho Context và test) ─────────

/** Cập nhật lạc quan (optimistic) số lượng cảm xúc, `my_reaction` và mảng `reactions` khi người dùng bấm toggle/đổi emoji. */
export function applyOptimisticReaction(msg, requestedReaction, myUserId = null) {
  if (!msg || msg.is_recalled) return msg;
  const current = msg.my_reaction ?? null;
  const next = requestedReaction === null || requestedReaction === current ? null : requestedReaction;
  const counts = { ...(msg.reaction_counts ?? {}) };

  if (current) {
    const dec = (counts[current] ?? 0) - 1;
    if (dec > 0) counts[current] = dec;
    else delete counts[current];
  }
  if (next) {
    counts[next] = (counts[next] ?? 0) + 1;
  }
  let reactions = Array.isArray(msg.reactions) ? [...msg.reactions] : [];
  if (myUserId) {
    reactions = reactions.filter((r) => r?.user_id !== myUserId);
    if (next) reactions.push({ user_id: myUserId, reaction: next });
  }
  const total = Object.values(counts).reduce((sum, n) => sum + (n > 0 ? n : 0), 0);
  return {
    ...msg,
    my_reaction: next,
    reaction_counts: counts,
    reaction_count: total,
    reactions,
  };
}

/** Đồng bộ sự kiện `INSERT` / `UPDATE` / `DELETE` từ Supabase Realtime bảng `message_reactions`. */
export function applyRealtimeReactionChange(msg, { eventType, newRow, oldRow, myUserId }) {
  if (!msg || msg.is_recalled) return msg;
  const counts = { ...(msg.reaction_counts ?? {}) };
  let myReaction = msg.my_reaction ?? null;
  const actorId = newRow?.user_id ?? oldRow?.user_id ?? null;
  let reactions = Array.isArray(msg.reactions) ? [...msg.reactions] : [];

  const syncReactionList = (type) => {
    if (!actorId) return;
    reactions = reactions.filter((r) => r?.user_id !== actorId);
    if (type) reactions.push({ user_id: actorId, reaction: type });
  };

  const dec = (type) => {
    if (!type) return;
    const val = (counts[type] ?? 0) - 1;
    if (val > 0) counts[type] = val;
    else delete counts[type];
  };
  const inc = (type) => {
    if (!type) return;
    counts[type] = (counts[type] ?? 0) + 1;
  };

  if (eventType === 'INSERT') {
    const added = newRow?.reaction;
    syncReactionList(added);
    // Nếu chính mình đã optimistic-update rồi thì tránh cộng đúp.
    if (actorId && actorId === myUserId && myReaction === added) {
      return { ...msg, reactions };
    }
    if (actorId && actorId === myUserId && myReaction && myReaction !== added) {
      dec(myReaction);
    }
    inc(added);
    if (actorId && actorId === myUserId) myReaction = added;
  } else if (eventType === 'UPDATE') {
    const prevType = oldRow?.reaction;
    const nextType = newRow?.reaction;
    syncReactionList(nextType);
    if (prevType === nextType) return { ...msg, reactions };
    if (actorId && actorId === myUserId && myReaction === nextType) {
      return { ...msg, reactions };
    }
    dec(prevType);
    inc(nextType);
    if (actorId && actorId === myUserId) myReaction = nextType;
  } else if (eventType === 'DELETE') {
    const removed = oldRow?.reaction;
    syncReactionList(null);
    if (actorId && actorId === myUserId && myReaction === null) {
      return { ...msg, reactions };
    }
    dec(removed);
    if (actorId && actorId === myUserId) myReaction = null;
  }

  const total = Object.values(counts).reduce((sum, n) => sum + (n > 0 ? n : 0), 0);
  return {
    ...msg,
    my_reaction: myReaction,
    reaction_counts: counts,
    reaction_count: total,
    reactions,
  };
}

/**
 * Tạo danh sách chi tiết "ai thả cảm xúc nào" cho tooltip khi di chuột vào pill reaction.
 * Ưu tiên mảng `msg.reactions`; nếu dữ liệu cache cũ chưa có thì fallback hợp lý cho chat 1-1.
 * @returns {Array<{ userId: string, name: string, reaction: string, isMe: boolean }>}
 */
export function formatReactionDetails(msg, { myUserId = null, peer = null, participants = null } = {}) {
  if (!msg || msg.is_recalled) return [];
  const resolveName = (uid) => {
    if (myUserId && uid === myUserId) return 'Bạn';
    if (peer && peer.id === uid && peer.full_name) return peer.full_name;
    if (Array.isArray(participants)) {
      const found = participants.find((p) => p?.id === uid);
      if (found?.full_name) return found.full_name;
    }
    return 'Sinh viên';
  };

  if (Array.isArray(msg.reactions) && msg.reactions.length > 0) {
    return msg.reactions
      .filter((r) => r?.user_id && r?.reaction)
      .map((r) => {
        const isMe = Boolean(myUserId && r.user_id === myUserId);
        return {
          userId: r.user_id,
          name: isMe ? 'Bạn' : resolveName(r.user_id),
          reaction: r.reaction,
          isMe,
        };
      })
      .sort((a, b) => Number(b.isMe) - Number(a.isMe));
  }

  // Fallback nếu tin nhắn cache cũ chưa có mảng `reactions`
  const counts = { ...(msg.reaction_counts ?? {}) };
  const details = [];
  if (msg.my_reaction) {
    details.push({
      userId: myUserId || 'me',
      name: 'Bạn',
      reaction: msg.my_reaction,
      isMe: true,
    });
    if (counts[msg.my_reaction]) {
      counts[msg.my_reaction] -= 1;
      if (counts[msg.my_reaction] <= 0) delete counts[msg.my_reaction];
    }
  }
  const peerLabel = peer?.full_name || 'Đối phương';
  let idx = 0;
  for (const [type, count] of Object.entries(counts)) {
    for (let i = 0; i < count; i += 1) {
      details.push({
        userId: peer?.id ? `${peer.id}-${idx}` : `peer-${idx}`,
        name: peerLabel,
        reaction: type,
        isMe: false,
      });
      idx += 1;
    }
  }
  return details;
}

/** Tạo tóm tắt metadata Reply phía client khi người dùng bấm Trả lời / gửi optimistic. */
export function buildLocalReplySummary(msg, senderName) {
  if (!msg?.id) return null;
  const text = String(msg.content ?? '').replace(/\s+/g, ' ').trim();
  const hasImage = Boolean(msg.has_image || msg.image_url);
  let excerpt = text;
  if (hasImage && !text) excerpt = '[Hình ảnh]';
  else if (hasImage && text) excerpt = `[Hình ảnh] ${text.length > 60 ? `${text.slice(0, 59).trimEnd()}…` : text}`;
  else if (text.length > 80) excerpt = `${text.slice(0, 79).trimEnd()}…`;
  return {
    id: msg.id,
    sender_id: msg.sender_id,
    sender_name: senderName || 'Sinh viên',
    content_excerpt: excerpt,
    type: hasImage ? 'image' : 'text',
    is_available: true,
  };
}
