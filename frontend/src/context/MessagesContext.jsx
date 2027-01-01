// Kho trạng thái toàn cục & quản lý duy nhất 1 kết nối Supabase Realtime cho nhắn tin 1-1 (FR-SOC-09).
// Dùng chung cho cả trang /messages lẫn các khung MiniChatWindow nổi ở góc dưới phải (không duplicate listener).
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from './AuthContext.jsx';
import { api } from '../lib/api.js';
import {
  MESSAGES_PAGE_LIMIT,
  TYPING_THROTTLE_MS,
  TYPING_TIMEOUT_MS,
  UNAVAILABLE_REPLY_TEXT,
  applyOptimisticReaction,
  applyRealtimeReactionChange,
  buildLocalReplySummary,
  clampMiniWindows,
  closeMiniWindow,
  createTypingThrottle,
  encodeMessageCursor,
  getMaxMiniWindows,
  mergeMessages,
  minimizeMiniWindow,
  openMiniWindow,
  receiveIncomingMiniWindow,
  setMessageUnreadCount,
  toggleMinimizeMiniWindow,
  touchMiniWindow,
} from '../lib/messages.js';
import { playMessageChime, unlockSound } from '../lib/chime.js';
import { uploadMessageImage } from '../lib/messageImage.js';
import { supabase } from '../lib/supabase.js';

const MessagesContext = createContext(null);

const EMPTY_THREAD = Object.freeze({
  conversation: null,
  items: [],
  loading: false,
  error: null,
  hasMoreOlder: false,
  beforeCursor: null,
  loadingOlder: false,
  uploadStage: '',
});

const windowsStorageKey = (uid) => `unisync:dm-windows:${uid}`;

function readSavedWindows(uid) {
  if (!uid) return [];
  try {
    const raw = sessionStorage.getItem(windowsStorageKey(uid));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((w) => w && typeof w.conversationId === 'string' && w.conversationId.length > 0)
      .map((w) => ({
        conversationId: w.conversationId,
        minimized: Boolean(w.minimized),
        lastActiveAt: typeof w.lastActiveAt === 'number' && Number.isFinite(w.lastActiveAt)
          ? w.lastActiveAt
          : Date.now(),
      }));
  } catch {
    return [];
  }
}

function saveWindows(uid, windows) {
  if (!uid) return;
  try {
    sessionStorage.setItem(windowsStorageKey(uid), JSON.stringify(windows));
  } catch {
    // Bỏ qua nếu trình duyệt chặn sessionStorage.
  }
}

const SOUND_STORAGE_KEY = 'unisync:dm-sound';
const SOUND_THROTTLE_MS = 1200;

function readSoundEnabled() {
  try {
    return localStorage.getItem(SOUND_STORAGE_KEY) !== '0';
  } catch {
    return true;
  }
}

function saveSoundEnabled(enabled) {
  try {
    localStorage.setItem(SOUND_STORAGE_KEY, enabled ? '1' : '0');
  } catch {
    // Bỏ qua nếu trình duyệt chặn localStorage.
  }
}

function currentMaxWindows() {
  if (typeof window === 'undefined') return 3;
  return getMaxMiniWindows(window.innerWidth);
}

function makeClientId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = Math.floor(Math.random() * 16);
    return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
  });
}

export function MessagesProvider({ children }) {
  const { user } = useAuth();
  const myId = user?.id ?? null;

  const [conversations, setConversations] = useState([]);
  const [convLoading, setConvLoading] = useState(false);
  const [convError, setConvError] = useState(null);
  const [unreadConversations, setUnreadConversations] = useState(0);
  const [threads, setThreads] = useState({});
  const [openWindows, setOpenWindows] = useState([]);
  const [typingByConv, setTypingByConv] = useState({});
  const [replyingByConv, setReplyingByConv] = useState({});
  const [activeFullPageConvId, setActiveFullPageConvId] = useState(null);
  const [soundEnabled, setSoundEnabled] = useState(readSoundEnabled);

  // Ref để callback Realtime luôn thấy state mới nhất mà không phải tạo lại channel.
  const myIdRef = useRef(myId);
  const threadsRef = useRef(threads);
  const openWindowsRef = useRef(openWindows);
  const activeFullRef = useRef(activeFullPageConvId);
  const soundEnabledRef = useRef(soundEnabled);
  const lastSoundAtRef = useRef(0);
  const lastBroadcastReactionAtRef = useRef(new Map()); // messageId -> timestamp (tránh WAL backup ghi đè/cộng đúp)
  const lastConvQueryRef = useRef('');
  const convSeqRef = useRef(0);
  const convInFlightRef = useRef(null); // { query, seq, promise }
  const typingChannelsRef = useRef(new Map()); // convId -> { channel, refs, throttle, timer }
  const msgListenersRef = useRef(new Set()); // thông báo khi có tin mới cho UI cuộn (Messages / MiniChatWindow)

  useEffect(() => { myIdRef.current = myId; }, [myId]);
  useEffect(() => { threadsRef.current = threads; }, [threads]);
  useEffect(() => { openWindowsRef.current = openWindows; }, [openWindows]);
  useEffect(() => { activeFullRef.current = activeFullPageConvId; }, [activeFullPageConvId]);
  useEffect(() => { soundEnabledRef.current = soundEnabled; }, [soundEnabled]);

  const toggleSound = useCallback(() => {
    setSoundEnabled((prev) => {
      const next = !prev;
      saveSoundEnabled(next);
      if (next) {
        unlockSound().then((ok) => {
          if (ok) playMessageChime();
        });
      }
      return next;
    });
  }, []);

  // Mở khóa AudioContext sau tương tác đầu tiên của người dùng (chính sách autoplay của trình duyệt).
  useEffect(() => {
    if (!myId) return undefined;
    let active = true;
    const handleUnlock = async () => {
      const ok = await unlockSound();
      if (ok && active) {
        window.removeEventListener('pointerdown', handleUnlock);
        window.removeEventListener('keydown', handleUnlock);
        window.removeEventListener('click', handleUnlock);
      }
    };
    window.addEventListener('pointerdown', handleUnlock, { passive: true });
    window.addEventListener('keydown', handleUnlock, { passive: true });
    window.addEventListener('click', handleUnlock, { passive: true });
    return () => {
      active = false;
      window.removeEventListener('pointerdown', handleUnlock);
      window.removeEventListener('keydown', handleUnlock);
      window.removeEventListener('click', handleUnlock);
    };
  }, [myId]);

  const applyUnread = useCallback((count) => {
    const normalized = Math.max(0, Number(count) || 0);
    setUnreadConversations(normalized);
    setMessageUnreadCount(normalized);
  }, []);

  const updateThread = useCallback((convId, updater) => {
    if (!convId) return;
    setThreads((prev) => {
      const current = prev[convId] ?? EMPTY_THREAD;
      const next = typeof updater === 'function' ? updater(current) : { ...current, ...updater };
      return { ...prev, [convId]: next };
    });
  }, []);

  const emitIncomingNotice = useCallback((event) => {
    for (const fn of msgListenersRef.current) fn(event);
  }, []);

  const subscribeIncomingMessage = useCallback((listener) => {
    msgListenersRef.current.add(listener);
    return () => msgListenersRef.current.delete(listener);
  }, []);

  // Khôi phục hoặc xóa state khi đổi tài khoản đăng nhập.
  useEffect(() => {
    if (!myId) {
      convInFlightRef.current = null;
      setConversations([]);
      setConvLoading(false);
      setConvError(null);
      applyUnread(0);
      setThreads({});
      setOpenWindows([]);
      setTypingByConv({});
      setReplyingByConv({});
      setActiveFullPageConvId(null);
      for (const entry of typingChannelsRef.current.values()) {
        clearTimeout(entry.timer);
        supabase.removeChannel(entry.channel);
      }
      typingChannelsRef.current.clear();
      return;
    }
    setOpenWindows(clampMiniWindows(readSavedWindows(myId), Math.max(1, currentMaxWindows())));
  }, [myId, applyUnread]);

  useEffect(() => {
    if (myId) saveWindows(myId, openWindows);
  }, [myId, openWindows]);

  // ───────── REST API actions (tái sử dụng 100% /api/messages/*) ─────────

  const loadConversations = useCallback(async (q = lastConvQueryRef.current, { silent = false, force = false } = {}) => {
    if (!myIdRef.current) return undefined;
    const query = String(q ?? '');
    if (!force && convInFlightRef.current && convInFlightRef.current.query === query) {
      return convInFlightRef.current.promise;
    }
    const seq = ++convSeqRef.current;
    lastConvQueryRef.current = query;
    if (!silent) {
      setConvLoading(true);
      setConvError(null);
    }
    const promise = (async () => {
      try {
        const qs = query.trim() ? `?q=${encodeURIComponent(query.trim())}` : '';
        const res = await api(`/messages/conversations${qs}`);
        if (seq !== convSeqRef.current) return;
        setConversations(res?.items ?? []);
        if (typeof res?.unread_conversations === 'number') {
          applyUnread(res.unread_conversations);
        }
      } catch (err) {
        if (seq !== convSeqRef.current) return;
        if (!silent) setConvError(err);
      } finally {
        if (convInFlightRef.current?.seq === seq) convInFlightRef.current = null;
        if (seq === convSeqRef.current) setConvLoading(false);
      }
    })();
    convInFlightRef.current = { query, seq, promise };
    return promise;
  }, [applyUnread]);

  const markConversationRead = useCallback(async (convId, lastReadMessageId = null) => {
    if (!convId || !myIdRef.current || document.visibilityState !== 'visible') return;
    try {
      const body = lastReadMessageId ? { last_read_message_id: lastReadMessageId } : {};
      const res = await api(`/messages/conversations/${convId}/read`, { method: 'PATCH', body });
      if (typeof res?.unread_conversations === 'number') {
        applyUnread(res.unread_conversations);
      }
      setConversations((prev) => prev.map((c) => (
        c.id === convId
          ? {
              ...c,
              unread_count: 0,
              my_last_read_message_id: res.last_read_message_id ?? c.my_last_read_message_id,
              my_last_read_at: res.last_read_at ?? c.my_last_read_at,
            }
          : c
      )));
      updateThread(convId, (cur) => (
        cur.conversation
          ? {
              ...cur,
              conversation: {
                ...cur.conversation,
                my_last_read_message_id: res.last_read_message_id ?? cur.conversation.my_last_read_message_id,
                my_last_read_at: res.last_read_at ?? cur.conversation.my_last_read_at,
              },
            }
          : cur
      ));
    } catch {
      // Lần focus/reconnect kế tiếp sẽ đồng bộ lại mốc đã đọc.
    }
  }, [applyUnread, updateThread]);

  const loadThread = useCallback(async (convId, { silent = false } = {}) => {
    if (!convId || !myIdRef.current) return null;
    if (!silent) {
      updateThread(convId, (cur) => ({ ...cur, loading: true, error: null }));
    }
    try {
      const res = await api(`/messages/conversations/${convId}/messages?limit=${MESSAGES_PAGE_LIMIT}`);
      const items = res.items ?? [];
      updateThread(convId, (cur) => ({
        ...cur,
        conversation: res.conversation,
        items: silent ? mergeMessages(cur.items, items) : items,
        hasMoreOlder: Boolean(res.has_more),
        beforeCursor: res.next_before_cursor ?? null,
        loading: false,
        error: null,
      }));
      const latest = items[items.length - 1];
      if (latest && document.visibilityState === 'visible') {
        const isOpenFull = activeFullRef.current === convId;
        const isOpenMini = openWindowsRef.current.some((w) => w.conversationId === convId && !w.minimized);
        if (isOpenFull || isOpenMini) {
          markConversationRead(convId, latest.id);
        }
      }
      return res;
    } catch (err) {
      updateThread(convId, (cur) => ({ ...cur, loading: false, error: err }));
      throw err;
    }
  }, [markConversationRead, updateThread]);

  const resyncThread = useCallback(async (convId) => {
    if (!convId || !myIdRef.current) return;
    const curThread = threadsRef.current[convId];
    const confirmed = (curThread?.items ?? []).filter(
      (m) => m.id && m.local_status !== 'sending' && m.local_status !== 'failed',
    );
    const last = confirmed[confirmed.length - 1];
    const afterCursor = last ? encodeMessageCursor(last) : null;
    try {
      const qs = afterCursor
        ? `after=${encodeURIComponent(afterCursor)}&limit=100`
        : `limit=${MESSAGES_PAGE_LIMIT}`;
      const res = await api(`/messages/conversations/${convId}/messages?${qs}`);
      const incoming = res.items ?? [];
      updateThread(convId, (cur) => ({
        ...cur,
        conversation: res.conversation ?? cur.conversation,
        items: incoming.length ? mergeMessages(cur.items, incoming) : cur.items,
      }));
      if (incoming.length) {
        const hasOwn = incoming.some((m) => m.sender_id === myIdRef.current);
        emitIncomingNotice({ conversationId: convId, fromMe: hasOwn, count: incoming.length });
        const newest = incoming[incoming.length - 1];
        if (newest?.sender_id !== myIdRef.current && document.visibilityState === 'visible') {
          const isOpenFull = activeFullRef.current === convId;
          const isOpenMini = openWindowsRef.current.some((w) => w.conversationId === convId && !w.minimized);
          if (isOpenFull || isOpenMini) {
            markConversationRead(convId, newest.id);
          }
        }
      }
    } catch {
      // Im lặng khi mạng chập chờn.
    }
  }, [emitIncomingNotice, markConversationRead, updateThread]);

  const loadOlderMessages = useCallback(async (convId) => {
    const curThread = threadsRef.current[convId];
    if (!convId || !curThread?.hasMoreOlder || !curThread?.beforeCursor || curThread?.loadingOlder) {
      return { loaded: false };
    }
    updateThread(convId, (cur) => ({ ...cur, loadingOlder: true }));
    try {
      const res = await api(
        `/messages/conversations/${convId}/messages?before=${encodeURIComponent(curThread.beforeCursor)}&limit=${MESSAGES_PAGE_LIMIT}`,
      );
      updateThread(convId, (cur) => ({
        ...cur,
        items: mergeMessages(res.items ?? [], cur.items),
        hasMoreOlder: Boolean(res.has_more),
        beforeCursor: res.next_before_cursor ?? null,
        loadingOlder: false,
      }));
      return { loaded: true };
    } catch {
      updateThread(convId, (cur) => ({ ...cur, loadingOlder: false }));
      return { loaded: false };
    }
  }, [updateThread]);

  const ensureConversationWithPeer = useCallback(async (peerId) => {
    const conv = await api('/messages/conversations', {
      method: 'POST',
      body: { peer_id: peerId },
    });
    updateThread(conv.id, (cur) => ({
      ...cur,
      conversation: conv,
    }));
    return conv;
  }, [updateThread]);

  const performSend = useCallback(async ({ convId, clientMsgId, content, fileObj, previewUrl, replyTo }) => {
    try {
      let imagePath = null;
      if (fileObj) {
        imagePath = await uploadMessageImage(convId, fileObj, (stage) => {
          const label = stage === 'compress'
            ? 'Đang nén ảnh…'
            : stage === 'url'
              ? 'Đang chuẩn bị…'
              : 'Đang tải ảnh…';
          updateThread(convId, (cur) => ({ ...cur, uploadStage: label }));
        });
      }
      updateThread(convId, (cur) => ({ ...cur, uploadStage: '' }));
      const saved = await api(`/messages/conversations/${convId}/messages`, {
        method: 'POST',
        body: {
          content: content || null,
          image_path: imagePath,
          client_msg_id: clientMsgId,
          reply_to_message_id: replyTo?.id ?? null,
        },
      });
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      updateThread(convId, (cur) => ({
        ...cur,
        items: mergeMessages(cur.items, [{ ...saved, local_status: 'sent', _retry: undefined }]),
      }));
      loadConversations(lastConvQueryRef.current, { silent: true, force: true });
      return { ok: true, message: saved };
    } catch (err) {
      updateThread(convId, (cur) => ({ ...cur, uploadStage: '' }));
      if (err?.status === 403) {
        updateThread(convId, (cur) => ({
          ...cur,
          conversation: cur.conversation
            ? {
                ...cur.conversation,
                can_send: false,
                block_message: err.message || 'Bạn không thể gửi tin nhắn trong hội thoại này',
              }
            : cur.conversation,
          items: cur.items.filter((m) => m.client_msg_id !== clientMsgId),
        }));
        if (previewUrl) URL.revokeObjectURL(previewUrl);
        return { ok: false, forbidden: true, error: err };
      }
      updateThread(convId, (cur) => ({
        ...cur,
        items: cur.items.map((m) => (
          m.client_msg_id === clientMsgId
            ? { ...m, local_status: 'failed', error_message: err?.message || 'Gửi thất bại' }
            : m
        )),
      }));
      return { ok: false, error: err };
    }
  }, [loadConversations, updateThread]);

  const setReplyingTo = useCallback((convId, msg, senderName) => {
    if (!convId || !msg?.id || msg.is_recalled) return;
    const summary = buildLocalReplySummary(msg, senderName);
    setReplyingByConv((prev) => ({ ...prev, [convId]: summary }));
  }, []);

  const clearReplyingTo = useCallback((convId) => {
    if (!convId) return;
    setReplyingByConv((prev) => {
      if (!prev[convId]) return prev;
      const next = { ...prev };
      delete next[convId];
      return next;
    });
  }, []);

  const reactToMessage = useCallback(async (convId, messageId, reactionType) => {
    if (!convId || !messageId) return;
    const curThread = threadsRef.current[convId];
    const target = curThread?.items?.find((m) => m.id === messageId);
    if (!target || target.is_recalled) return;

    const prevSnapshot = {
      my_reaction: target.my_reaction ?? null,
      reaction_counts: { ...(target.reaction_counts ?? {}) },
      reaction_count: target.reaction_count ?? 0,
      reactions: Array.isArray(target.reactions) ? target.reactions : [],
    };
    const nextReaction = reactionType === null || reactionType === prevSnapshot.my_reaction
      ? null
      : reactionType;

    // Cập nhật lạc quan để phản hồi tức thì ở cả /messages và Mini Chat.
    updateThread(convId, (cur) => ({
      ...cur,
      items: cur.items.map((m) => (m.id === messageId ? applyOptimisticReaction(m, reactionType, myIdRef.current) : m)),
    }));

    try {
      const res = nextReaction
        ? await api(`/messages/conversations/${convId}/messages/${messageId}/reaction`, {
            method: 'PUT',
            body: { reaction: nextReaction },
          })
        : await api(`/messages/conversations/${convId}/messages/${messageId}/reaction`, {
            method: 'DELETE',
          });
      updateThread(convId, (cur) => ({
        ...cur,
        items: cur.items.map((m) => (
          m.id === messageId
            ? {
                ...m,
                my_reaction: res.my_reaction ?? null,
                reaction_counts: res.reaction_counts ?? {},
                reaction_count: res.reaction_count ?? 0,
                reactions: Array.isArray(res.reactions) ? res.reactions : (m.reactions ?? []),
              }
            : m
        )),
      }));

      // Phát ngay qua Broadcast trên kênh sẵn có của hội thoại (không tạo thêm WebSocket)
      // để người nhận & tab khác thấy Reaction tức thì mà không phụ thuộc độ trễ WAL/RLS.
      lastBroadcastReactionAtRef.current.set(messageId, Date.now());
      const entry = typingChannelsRef.current.get(convId);
      if (entry?.channel) {
        entry.channel.send({
          type: 'broadcast',
          event: 'reaction',
          payload: {
            message_id: messageId,
            reaction_counts: res.reaction_counts ?? {},
            reaction_count: res.reaction_count ?? 0,
            reactions: res.reactions ?? [],
            actor_id: myIdRef.current,
            reaction: res.my_reaction ?? null,
          },
        }).catch(() => {});
      }
    } catch {
      // Hoàn tác nếu server lỗi.
      updateThread(convId, (cur) => ({
        ...cur,
        items: cur.items.map((m) => (m.id === messageId ? { ...m, ...prevSnapshot } : m)),
      }));
    }
  }, [updateThread]);

  const sendMessage = useCallback(async ({ convId, content, fileObj = null, previewUrl = null, replyTo = null }) => {
    const uid = myIdRef.current;
    if (!convId || !uid) return { ok: false };
    const text = String(content ?? '').trim();
    if (!text && !fileObj) return { ok: false };

    const clientMsgId = makeClientId();
    const optimistic = {
      id: null,
      conversation_id: convId,
      sender_id: uid,
      client_msg_id: clientMsgId,
      reply_to_message_id: replyTo?.id ?? null,
      reply_to: replyTo ?? null,
      content: text || null,
      image_url: previewUrl ?? null,
      has_image: Boolean(fileObj),
      is_recalled: false,
      reaction_count: 0,
      reaction_counts: {},
      my_reaction: null,
      reactions: [],
      created_at: new Date().toISOString(),
      local_status: 'sending',
      _retry: { convId, content: text, fileObj, previewUrl, replyTo },
    };

    const entry = typingChannelsRef.current.get(convId);
    entry?.throttle?.reset();
    if (replyTo) clearReplyingTo(convId);

    updateThread(convId, (cur) => ({
      ...cur,
      items: mergeMessages(cur.items, [optimistic]),
    }));
    emitIncomingNotice({ conversationId: convId, fromMe: true, count: 1 });

    return performSend({ convId, clientMsgId, content: text, fileObj, previewUrl, replyTo });
  }, [clearReplyingTo, emitIncomingNotice, performSend, updateThread]);

  const retryFailedMessage = useCallback((convId, msg) => {
    if (!msg?._retry) return;
    updateThread(convId, (cur) => ({
      ...cur,
      items: cur.items.map((m) => (
        m.client_msg_id === msg.client_msg_id
          ? { ...m, local_status: 'sending', error_message: '' }
          : m
      )),
    }));
    performSend({
      convId: msg._retry.convId,
      clientMsgId: msg.client_msg_id,
      content: msg._retry.content,
      fileObj: msg._retry.fileObj,
      previewUrl: msg._retry.previewUrl,
      replyTo: msg._retry.replyTo ?? null,
    });
  }, [performSend, updateThread]);

  const removeFailedMessage = useCallback((convId, msg) => {
    if (msg?._retry?.previewUrl) URL.revokeObjectURL(msg._retry.previewUrl);
    updateThread(convId, (cur) => ({
      ...cur,
      items: cur.items.filter((m) => m.client_msg_id !== msg.client_msg_id),
    }));
  }, [updateThread]);

  const recallMessage = useCallback(async (convId, messageId) => {
    const updated = await api(`/messages/conversations/${convId}/messages/${messageId}`, {
      method: 'DELETE',
    });
    updateThread(convId, (cur) => ({
      ...cur,
      items: cur.items.map((m) => (m.id === updated.id ? { ...updated, local_status: 'sent' } : m)),
    }));
    loadConversations(lastConvQueryRef.current, { silent: true, force: true });
    return updated;
  }, [loadConversations, updateThread]);

  // ───────── Quản lý khung Mini Chat ─────────

  const openMiniChat = useCallback((convId) => {
    if (!convId) return;
    setOpenWindows((prev) => openMiniWindow(prev, convId, Math.max(1, currentMaxWindows())));
  }, []);

  const openMiniChatWithPeer = useCallback(async (peerId) => {
    const conv = await ensureConversationWithPeer(peerId);
    openMiniChat(conv.id);
    return conv;
  }, [ensureConversationWithPeer, openMiniChat]);

  const minimizeMiniChat = useCallback((convId) => {
    setOpenWindows((prev) => minimizeMiniWindow(prev, convId));
  }, []);

  const toggleMinimizeMiniChat = useCallback((convId) => {
    setOpenWindows((prev) => toggleMinimizeMiniWindow(prev, convId));
  }, []);

  const touchMiniChat = useCallback((convId) => {
    setOpenWindows((prev) => touchMiniWindow(prev, convId));
  }, []);

  const closeMiniChat = useCallback((convId) => {
    setOpenWindows((prev) => closeMiniWindow(prev, convId));
  }, []);

  const clampWindowsToViewport = useCallback((maxWindows) => {
    setOpenWindows((prev) => clampMiniWindows(prev, maxWindows));
  }, []);

  // ───────── Quản lý Broadcast Typing có đếm tham chiếu (không bao giờ duplicate channel) ─────────

  const acquireTyping = useCallback((convId) => {
    const uid = myIdRef.current;
    if (!convId || !uid) return;
    const map = typingChannelsRef.current;
    const existing = map.get(convId);
    if (existing) {
      existing.refs += 1;
      return;
    }
    const channel = supabase
      .channel(`dm-typing:${convId}`, { config: { broadcast: { self: false } } })
      .on('broadcast', { event: 'typing' }, ({ payload }) => {
        if (!payload || payload.user_id === myIdRef.current) return;
        setTypingByConv((prev) => (prev[convId] ? prev : { ...prev, [convId]: true }));
        const entry = map.get(convId);
        if (entry) {
          clearTimeout(entry.timer);
          entry.timer = setTimeout(() => {
            setTypingByConv((prev) => (prev[convId] ? { ...prev, [convId]: false } : prev));
          }, TYPING_TIMEOUT_MS);
        }
      })
      .on('broadcast', { event: 'reaction' }, ({ payload }) => {
        if (!payload?.message_id) return;
        lastBroadcastReactionAtRef.current.set(payload.message_id, Date.now());
        updateThread(convId, (cur) => ({
          ...cur,
          items: cur.items.map((m) => (
            m.id === payload.message_id
              ? {
                  ...m,
                  reaction_counts: payload.reaction_counts ?? {},
                  reaction_count: payload.reaction_count ?? 0,
                  ...(Array.isArray(payload.reactions) ? { reactions: payload.reactions } : {}),
                  ...(payload.actor_id === myIdRef.current
                    ? { my_reaction: payload.reaction ?? null }
                    : {}),
                }
              : m
          )),
        }));
      })
      .subscribe();

    map.set(convId, {
      channel,
      refs: 1,
      throttle: createTypingThrottle(TYPING_THROTTLE_MS),
      timer: null,
    });
  }, [updateThread]);

  const releaseTyping = useCallback((convId) => {
    if (!convId) return;
    const map = typingChannelsRef.current;
    const entry = map.get(convId);
    if (!entry) return;
    entry.refs -= 1;
    if (entry.refs <= 0) {
      clearTimeout(entry.timer);
      supabase.removeChannel(entry.channel);
      map.delete(convId);
      setTypingByConv((prev) => (prev[convId] ? { ...prev, [convId]: false } : prev));
    }
  }, []);

  const emitTyping = useCallback((convId) => {
    const uid = myIdRef.current;
    const entry = typingChannelsRef.current.get(convId);
    const conv = threadsRef.current[convId]?.conversation;
    if (!entry || !uid || !conv?.can_send) return;
    if (!entry.throttle.shouldSend()) return;
    entry.channel.send({
      type: 'broadcast',
      event: 'typing',
      payload: { user_id: uid, at: Date.now() },
    }).catch(() => {});
  }, []);

  // ───────── 1 kênh Supabase Realtime `postgres_changes` DUY NHẤT cho toàn app ─────────
  useEffect(() => {
    if (!myId) return undefined;

    loadConversations('', { silent: false });
    let subscribedOnce = false;

    const channel = supabase
      .channel(`dm-sync:${myId}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages' }, (payload) => {
        const row = payload?.new;
        if (!row?.conversation_id) return;
        const cid = row.conversation_id;
        const fromMe = row.sender_id === myId;

        loadConversations(lastConvQueryRef.current, { silent: true, force: true });

        // Tắt chỉ báo đang nhập ngay khi đối phương vừa gửi tin
        const typingEntry = typingChannelsRef.current.get(cid);
        if (typingEntry) {
          clearTimeout(typingEntry.timer);
        }
        setTypingByConv((prev) => (prev[cid] ? { ...prev, [cid]: false } : prev));

        const hasLoadedThread = Boolean(threadsRef.current[cid]);
        const isFullPage = activeFullRef.current === cid;
        const onMessagesRoute = window.location.pathname.startsWith('/messages');

        if (hasLoadedThread) {
          let localReplyTo = null;
          let needsReplyResync = false;

          if (row.reply_to_message_id) {
            const curThread = threadsRef.current[cid];
            const origin = curThread?.items?.find((m) => m.id === row.reply_to_message_id);
            if (origin) {
              if (origin.is_recalled) {
                localReplyTo = {
                  id: row.reply_to_message_id,
                  is_available: false,
                  fallback: UNAVAILABLE_REPLY_TEXT,
                };
              } else {
                const peerName = curThread?.conversation?.peer?.full_name || 'Sinh viên';
                const originSenderName = origin.sender_id === myId ? 'Bạn' : peerName;
                localReplyTo = buildLocalReplySummary(origin, originSenderName);
              }
            } else {
              // Tin gốc quá cũ chưa nằm trong bộ nhớ → resync nền để lấy metadata reply_to.
              needsReplyResync = true;
              localReplyTo = {
                id: row.reply_to_message_id,
                is_available: true,
                sender_name: 'Đang tải…',
                content_excerpt: '',
                type: 'text',
              };
            }
          }

          // Luôn hiển thị ngay lập tức (0ms) để tin nhắn Reply không bị trễ!
          updateThread(cid, (cur) => ({
            ...cur,
            items: mergeMessages(cur.items, [{
              ...row,
              reply_to: localReplyTo,
              image_url: null,
              has_image: Boolean(row.image_path),
              is_recalled: Boolean(row.recalled_at),
              reaction_count: 0,
              reaction_counts: {},
              my_reaction: null,
              reactions: [],
            }]),
          }));
          emitIncomingNotice({ conversationId: cid, fromMe, count: 1 });

          // Chỉ resync nền khi cần signed URL ảnh hoặc khi tin gốc của Reply chưa có trong cache.
          if (row.image_path || needsReplyResync) {
            resyncThread(cid);
          }
        }

        if (!fromMe) {
          const miniWin = openWindowsRef.current.find((w) => w.conversationId === cid);
          const isVisible = document.visibilityState === 'visible';
          const isReading = isVisible && (
            isFullPage || (!onMessagesRoute && miniWin && !miniWin.minimized)
          );

          // Phát âm báo cho mọi tin nhắn mới từ đối phương khi đang bật loa (throttle 1,2s chống dồn tiếng).
          if (soundEnabledRef.current) {
            const now = Date.now();
            if (now - lastSoundAtRef.current >= SOUND_THROTTLE_MS) {
              lastSoundAtRef.current = now;
              playMessageChime();
            }
          }

          if (isReading) {
            markConversationRead(cid, row.id);
          } else if (!onMessagesRoute && currentMaxWindows() > 0) {
            // Còn chỗ khung mở thì tự mở; đã đầy thì KHÔNG spam popup, chỉ đưa vào Bubble Stack.
            setOpenWindows((prev) => receiveIncomingMiniWindow(prev, cid, currentMaxWindows()));
          }
        }
      })
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'messages' }, (payload) => {
        const row = payload?.new;
        if (!row?.conversation_id) return;
        const cid = row.conversation_id;
        loadConversations(lastConvQueryRef.current, { silent: true, force: true });

        if (threadsRef.current[cid]) {
          const isRecalled = Boolean(row.recalled_at);
          updateThread(cid, (cur) => ({
            ...cur,
            items: cur.items.map((m) => {
              if (m.id === row.id) {
                return {
                  ...m,
                  content: isRecalled ? null : row.content,
                  image_url: isRecalled ? null : m.image_url,
                  has_image: !isRecalled && Boolean(row.image_path),
                  is_recalled: isRecalled,
                  recalled_at: row.recalled_at,
                  ...(isRecalled ? { reaction_count: 0, reaction_counts: {}, my_reaction: null, reactions: [] } : {}),
                };
              }
              if (isRecalled && m.reply_to?.id === row.id) {
                return {
                  ...m,
                  reply_to: {
                    id: row.id,
                    is_available: false,
                    fallback: UNAVAILABLE_REPLY_TEXT,
                  },
                };
              }
              return m;
            }),
          }));
        }
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'message_reactions' }, (payload) => {
        const msgId = payload?.new?.message_id ?? payload?.old?.message_id;
        if (!msgId) return;
        // Bỏ qua nếu vừa nhận cập nhật chuẩn qua Broadcast trong 3 giây gần nhất.
        const lastBc = lastBroadcastReactionAtRef.current.get(msgId) ?? 0;
        if (Date.now() - lastBc < 3000) return;
        for (const [cid, t] of Object.entries(threadsRef.current)) {
          if (t?.items?.some((m) => m.id === msgId)) {
            updateThread(cid, (cur) => ({
              ...cur,
              items: cur.items.map((m) => (
                m.id === msgId
                  ? applyRealtimeReactionChange(m, {
                      eventType: payload.eventType,
                      newRow: payload.new,
                      oldRow: payload.old,
                      myUserId: myId,
                    })
                  : m
              )),
            }));
          }
        }
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'conversation_participants' }, (payload) => {
        const row = payload?.new;
        if (!row?.conversation_id) return;
        const cid = row.conversation_id;

        if (row.user_id === myId) {
          // Đồng bộ đa tab khi tài khoản này đọc tin ở tab khác
          loadConversations(lastConvQueryRef.current, { silent: true, force: true });
        } else if (threadsRef.current[cid]) {
          updateThread(cid, (cur) => (
            cur.conversation
              ? {
                  ...cur,
                  conversation: {
                    ...cur.conversation,
                    peer_last_read_message_id: row.last_read_message_id ?? cur.conversation.peer_last_read_message_id,
                    peer_last_read_at: row.last_read_at ?? cur.conversation.peer_last_read_at,
                  },
                }
              : cur
          ));
        }
      })
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') {
          if (!subscribedOnce) {
            subscribedOnce = true;
            return;
          }
          loadConversations(lastConvQueryRef.current, { silent: true, force: true });
          if (activeFullRef.current) resyncThread(activeFullRef.current);
          for (const w of openWindowsRef.current) {
            if (!w.minimized && threadsRef.current[w.conversationId]) {
              resyncThread(w.conversationId);
            }
          }
        }
      });

    const syncAll = () => {
      if (document.visibilityState !== 'visible') return;
      loadConversations(lastConvQueryRef.current, { silent: true, force: true });
      // Dùng loadThread silent để đồng bộ luôn cả reaction trên 30 tin gần nhất khi quay lại tab.
      if (activeFullRef.current) loadThread(activeFullRef.current, { silent: true }).catch(() => {});
      for (const w of openWindowsRef.current) {
        if (!w.minimized && threadsRef.current[w.conversationId]) {
          loadThread(w.conversationId, { silent: true }).catch(() => {});
        }
      }
    };

    window.addEventListener('online', syncAll);
    window.addEventListener('focus', syncAll);
    document.addEventListener('visibilitychange', syncAll);

    return () => {
      window.removeEventListener('online', syncAll);
      window.removeEventListener('focus', syncAll);
      document.removeEventListener('visibilitychange', syncAll);
      supabase.removeChannel(channel);
    };
  }, [myId, emitIncomingNotice, loadConversations, loadThread, markConversationRead, resyncThread, updateThread]);

  const value = useMemo(() => ({
    conversations,
    convLoading,
    convError,
    unreadConversations,
    threads,
    openWindows,
    typingByConv,
    replyingByConv,
    soundEnabled,
    toggleSound,
    activeFullPageConvId,
    setActiveFullPageConvId,
    setReplyingTo,
    clearReplyingTo,
    reactToMessage,
    loadConversations,
    ensureConversationWithPeer,
    loadThread,
    resyncThread,
    loadOlderMessages,
    sendMessage,
    retryFailedMessage,
    removeFailedMessage,
    recallMessage,
    markConversationRead,
    openMiniChat,
    openMiniChatWithPeer,
    minimizeMiniChat,
    toggleMinimizeMiniChat,
    touchMiniChat,
    closeMiniChat,
    clampWindowsToViewport,
    acquireTyping,
    releaseTyping,
    emitTyping,
    subscribeIncomingMessage,
  }), [
    conversations,
    convLoading,
    convError,
    unreadConversations,
    threads,
    openWindows,
    typingByConv,
    replyingByConv,
    soundEnabled,
    toggleSound,
    activeFullPageConvId,
    setReplyingTo,
    clearReplyingTo,
    reactToMessage,
    loadConversations,
    ensureConversationWithPeer,
    loadThread,
    resyncThread,
    loadOlderMessages,
    sendMessage,
    retryFailedMessage,
    removeFailedMessage,
    recallMessage,
    markConversationRead,
    openMiniChat,
    openMiniChatWithPeer,
    minimizeMiniChat,
    toggleMinimizeMiniChat,
    touchMiniChat,
    closeMiniChat,
    clampWindowsToViewport,
    acquireTyping,
    releaseTyping,
    emitTyping,
    subscribeIncomingMessage,
  ]);

  return (
    <MessagesContext.Provider value={value}>
      {children}
    </MessagesContext.Provider>
  );
}

export function useMessages() {
  const ctx = useContext(MessagesContext);
  if (!ctx) {
    throw new Error('useMessages phải được dùng bên trong <MessagesProvider>');
  }
  return ctx;
}

export { EMPTY_THREAD };
