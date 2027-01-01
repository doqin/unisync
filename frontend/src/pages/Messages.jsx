// Trang nhắn tin trực tiếp 1-1 giữa Mutual (/messages, /messages/:conversationId) – FR-SOC-09.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Badge, Button, Container, Form, Modal } from 'react-bootstrap';
import AsyncState from '../components/AsyncState.jsx';
import Avatar from '../components/Avatar.jsx';
import EmptyState from '../components/EmptyState.jsx';
import ErrorAlert from '../components/ErrorAlert.jsx';
import Icon from '../components/Icon.jsx';
import LoadingSpinner from '../components/LoadingSpinner.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { api } from '../lib/api.js';
import {
  MAX_MESSAGE_LENGTH,
  MESSAGES_PAGE_LIMIT,
  RECALLED_TEXT,
  TYPING_THROTTLE_MS,
  TYPING_TIMEOUT_MS,
  conversationPreview,
  createTypingThrottle,
  encodeMessageCursor,
  findLastReadMessageId,
  mergeMessages,
  parseMessageSegments,
  setMessageUnreadCount,
} from '../lib/messages.js';
import { uploadMessageImage } from '../lib/messageImage.js';
import { POST_IMAGE_ACCEPT, checkPostImageFile } from '../lib/postImage.js';
import { supabase } from '../lib/supabase.js';
import { formatFullDateTime, formatRelativeTime } from '../lib/time.js';
import '../styles/messages.css';

const NEAR_BOTTOM_PX = 120;

function MessageText({ text }) {
  const segments = useMemo(() => parseMessageSegments(text), [text]);
  return (
    <span className="dm-bubble-text">
      {segments.map((seg, idx) => (
        seg.type === 'link' ? (
          <a key={idx} href={seg.href} target="_blank" rel="noopener noreferrer">
            {seg.text}
          </a>
        ) : (
          seg.text
        )
      ))}
    </span>
  );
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

export default function Messages() {
  const { user } = useAuth();
  const myId = user?.id ?? null;
  const navigate = useNavigate();
  const { conversationId: routeConvId } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  const peerUserParam = searchParams.get('user');

  // Danh sách hội thoại (cột trái)
  const [conversations, setConversations] = useState([]);
  const [convLoading, setConvLoading] = useState(true);
  const [convError, setConvError] = useState(null);
  const [searchText, setSearchText] = useState('');

  // Hội thoại đang chọn & tin nhắn (cột phải)
  const [activeConv, setActiveConv] = useState(null);
  const [messages, setMessages] = useState([]);
  const [msgLoading, setMsgLoading] = useState(false);
  const [msgError, setMsgError] = useState(null);
  const [hasMoreOlder, setHasMoreOlder] = useState(false);
  const [beforeCursor, setBeforeCursor] = useState(null);
  const [loadingOlder, setLoadingOlder] = useState(false);

  // Soạn tin nhắn
  const [draft, setDraft] = useState('');
  const [selectedFile, setSelectedFile] = useState(null); // { file, previewUrl }
  const [sendError, setSendError] = useState('');
  const [uploadStage, setUploadStage] = useState('');

  // Thu hồi & lightbox ảnh
  const [recallTarget, setRecallTarget] = useState(null);
  const [recalling, setRecalling] = useState(false);
  const [recallError, setRecallError] = useState('');
  const [lightboxUrl, setLightboxUrl] = useState('');

  // Modal Tin nhắn mới (chọn Mutual)
  const [showNewModal, setShowNewModal] = useState(false);
  const [mutuals, setMutuals] = useState([]);
  const [mutualQuery, setMutualQuery] = useState('');
  const [mutualLoading, setMutualLoading] = useState(false);
  const [mutualError, setMutualError] = useState(null);
  const [startingPeerId, setStartingPeerId] = useState(null);

  // Cuộn & Typing indicator
  const [showNewMsgBtn, setShowNewMsgBtn] = useState(false);
  const [peerTyping, setPeerTyping] = useState(false);

  const activeConvId = routeConvId ?? activeConv?.id ?? null;
  const activeConvIdRef = useRef(activeConvId);
  const messagesRef = useRef(messages);
  const scrollRef = useRef(null);
  const fileInputRef = useRef(null);
  const selectedFileRef = useRef(selectedFile);
  const nearBottomRef = useRef(true);
  const typingTimerRef = useRef(null);
  const typingChannelRef = useRef(null);
  const typingThrottleRef = useRef(createTypingThrottle(TYPING_THROTTLE_MS));
  const convSearchSeqRef = useRef(0);

  useEffect(() => { activeConvIdRef.current = activeConvId; }, [activeConvId]);
  useEffect(() => { messagesRef.current = messages; }, [messages]);
  useEffect(() => { selectedFileRef.current = selectedFile; }, [selectedFile]);
  useEffect(() => () => {
    if (selectedFileRef.current?.previewUrl) URL.revokeObjectURL(selectedFileRef.current.previewUrl);
    clearTimeout(typingTimerRef.current);
  }, []);

  const isNearBottom = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return true;
    return el.scrollHeight - el.scrollTop - el.clientHeight <= NEAR_BOTTOM_PX;
  }, []);

  const scrollToBottom = useCallback((behavior = 'auto') => {
    const el = scrollRef.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior });
    nearBottomRef.current = true;
    setShowNewMsgBtn(false);
  }, []);

  // Tải danh sách hội thoại có tin nhắn
  const loadConversations = useCallback(async (q = '', { silent = false } = {}) => {
    const seq = ++convSearchSeqRef.current;
    if (!silent) {
      setConvLoading(true);
      setConvError(null);
    }
    try {
      const qs = q.trim() ? `?q=${encodeURIComponent(q.trim())}` : '';
      const res = await api(`/messages/conversations${qs}`);
      if (seq !== convSearchSeqRef.current) return;
      setConversations(res?.items ?? []);
      if (typeof res?.unread_conversations === 'number') {
        setMessageUnreadCount(res.unread_conversations);
      }
    } catch (err) {
      if (seq !== convSearchSeqRef.current) return;
      if (!silent) setConvError(err);
    } finally {
      if (!silent && seq === convSearchSeqRef.current) setConvLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      loadConversations(searchText, { silent: conversations.length > 0 && Boolean(searchText) });
    }, searchText ? 220 : 0);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchText, loadConversations]);

  // Đánh dấu đã đọc một hội thoại (chỉ gọi khi tab đang hiển thị)
  const markConversationRead = useCallback(async (convId, lastReadMessageId = null) => {
    if (!convId || document.visibilityState !== 'visible') return;
    try {
      const body = lastReadMessageId ? { last_read_message_id: lastReadMessageId } : {};
      const res = await api(`/messages/conversations/${convId}/read`, { method: 'PATCH', body });
      if (typeof res?.unread_conversations === 'number') {
        setMessageUnreadCount(res.unread_conversations);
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
      setActiveConv((cur) => (cur && cur.id === convId
        ? {
            ...cur,
            my_last_read_message_id: res.last_read_message_id ?? cur.my_last_read_message_id,
            my_last_read_at: res.last_read_at ?? cur.my_last_read_at,
          }
        : cur));
    } catch {
      // Bỏ qua lỗi mạng nhẹ khi đánh dấu đã đọc; lần focus/reconnect tiếp theo sẽ đồng bộ lại.
    }
  }, []);

  // Mở hoặc tạo hội thoại theo ?user=<peerId> (từ nút Nhắn tin trên trang hồ sơ)
  const openWithPeer = useCallback(async (peerId) => {
    if (!peerId) return;
    setMsgLoading(true);
    setMsgError(null);
    try {
      const conv = await api('/messages/conversations', {
        method: 'POST',
        body: { peer_id: peerId },
      });
      setActiveConv(conv);
      const nextParams = new URLSearchParams(searchParams);
      nextParams.delete('user');
      setSearchParams(nextParams, { replace: true });
      navigate(`/messages/${conv.id}`, { replace: true });
    } catch (err) {
      setMsgError(err);
      setMsgLoading(false);
    }
  }, [navigate, searchParams, setSearchParams]);

  useEffect(() => {
    if (peerUserParam) openWithPeer(peerUserParam);
  }, [peerUserParam, openWithPeer]);

  // Tải 30 tin mới nhất khi chuyển hội thoại
  const loadThread = useCallback(async (convId) => {
    if (!convId) {
      setActiveConv(null);
      setMessages([]);
      setHasMoreOlder(false);
      setBeforeCursor(null);
      return;
    }
    setMsgLoading(true);
    setMsgError(null);
    setSendError('');
    setPeerTyping(false);
    setShowNewMsgBtn(false);
    clearTimeout(typingTimerRef.current);

    try {
      const res = await api(`/messages/conversations/${convId}/messages?limit=${MESSAGES_PAGE_LIMIT}`);
      if (activeConvIdRef.current !== convId) return;
      setActiveConv(res.conversation);
      const items = res.items ?? [];
      setMessages(items);
      setHasMoreOlder(Boolean(res.has_more));
      setBeforeCursor(res.next_before_cursor ?? null);
      requestAnimationFrame(() => scrollToBottom('auto'));

      const latest = items[items.length - 1];
      if (latest) markConversationRead(convId, latest.id);
    } catch (err) {
      if (activeConvIdRef.current !== convId) return;
      setMsgError(err);
    } finally {
      if (activeConvIdRef.current === convId) setMsgLoading(false);
    }
  }, [markConversationRead, scrollToBottom]);

  useEffect(() => {
    if (routeConvId) loadThread(routeConvId);
    else if (!peerUserParam) {
      setActiveConv(null);
      setMessages([]);
      setHasMoreOlder(false);
      setBeforeCursor(null);
    }
  }, [routeConvId, peerUserParam, loadThread]);

  // Resync tin nhắn mới hơn mốc cuối hiện có (dùng khi reconnect, focus tab, hoặc nhận tin có ảnh qua Realtime)
  const resyncLatestMessages = useCallback(async (convId) => {
    if (!convId || activeConvIdRef.current !== convId) return;
    const confirmed = messagesRef.current.filter((m) => m.id && m.local_status !== 'sending' && m.local_status !== 'failed');
    const last = confirmed[confirmed.length - 1];
    const afterCursor = last ? encodeMessageCursor(last) : null;
    try {
      const qs = afterCursor
        ? `after=${encodeURIComponent(afterCursor)}&limit=100`
        : `limit=${MESSAGES_PAGE_LIMIT}`;
      const res = await api(`/messages/conversations/${convId}/messages?${qs}`);
      if (activeConvIdRef.current !== convId) return;
      setActiveConv(res.conversation);
      const incoming = res.items ?? [];
      if (incoming.length) {
        const shouldAutoScroll = nearBottomRef.current || incoming.some((m) => m.sender_id === myId);
        setMessages((prev) => mergeMessages(prev, incoming));
        if (shouldAutoScroll) {
          requestAnimationFrame(() => scrollToBottom('smooth'));
        } else {
          setShowNewMsgBtn(true);
        }
        const newest = incoming[incoming.length - 1];
        if (newest?.sender_id !== myId && document.visibilityState === 'visible') {
          markConversationRead(convId, newest.id);
        }
      }
    } catch {
      // Im lặng để không làm gián đoạn phiên chat khi mạng chập chờn.
    }
  }, [markConversationRead, myId, scrollToBottom]);

  // Tải tin nhắn cũ hơn và giữ nguyên vị trí cuộn
  const loadOlderMessages = useCallback(async () => {
    if (!activeConvId || !hasMoreOlder || !beforeCursor || loadingOlder) return;
    const el = scrollRef.current;
    const prevHeight = el?.scrollHeight ?? 0;
    const prevTop = el?.scrollTop ?? 0;

    setLoadingOlder(true);
    try {
      const res = await api(
        `/messages/conversations/${activeConvId}/messages?before=${encodeURIComponent(beforeCursor)}&limit=${MESSAGES_PAGE_LIMIT}`,
      );
      if (activeConvIdRef.current !== activeConvId) return;
      setMessages((prev) => mergeMessages(res.items ?? [], prev));
      setHasMoreOlder(Boolean(res.has_more));
      setBeforeCursor(res.next_before_cursor ?? null);
      requestAnimationFrame(() => {
        if (scrollRef.current) {
          scrollRef.current.scrollTop = scrollRef.current.scrollHeight - prevHeight + prevTop;
        }
      });
    } catch {
      // Cho phép người dùng bấm tải lại.
    } finally {
      setLoadingOlder(false);
    }
  }, [activeConvId, beforeCursor, hasMoreOlder, loadingOlder]);

  const handleScroll = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    const near = isNearBottom();
    nearBottomRef.current = near;
    if (near) setShowNewMsgBtn(false);
    if (el.scrollTop < 60 && hasMoreOlder && !loadingOlder && !msgLoading) {
      loadOlderMessages();
    }
  }, [hasMoreOlder, isNearBottom, loadOlderMessages, loadingOlder, msgLoading]);

  // ───────── Supabase Realtime: postgres_changes (tin mới, thu hồi, đã xem) ─────────
  useEffect(() => {
    if (!myId) return undefined;

    const channel = supabase
      .channel(`dm-sync:${myId}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages' }, (payload) => {
        const row = payload?.new;
        if (!row?.conversation_id) return;

        // Cập nhật danh sách hội thoại & unread badge từ server (đảm bảo đúng quyền & preview)
        loadConversations(searchText, { silent: true });

        if (row.conversation_id === activeConvIdRef.current) {
          setPeerTyping(false);
          clearTimeout(typingTimerRef.current);

          // Payload Realtime chứa image_path (chưa có signed URL) → resync REST để lấy signed URL ảnh hợp lệ.
          if (row.image_path) {
            resyncLatestMessages(row.conversation_id);
            return;
          }

          const shouldScroll = nearBottomRef.current || row.sender_id === myId;
          setMessages((prev) => mergeMessages(prev, [{
            ...row,
            image_url: null,
            has_image: Boolean(row.image_path),
            is_recalled: Boolean(row.recalled_at),
          }]));
          if (shouldScroll) {
            requestAnimationFrame(() => scrollToBottom('smooth'));
          } else {
            setShowNewMsgBtn(true);
          }

          if (row.sender_id !== myId && document.visibilityState === 'visible') {
            markConversationRead(row.conversation_id, row.id);
          }
        }
      })
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'messages' }, (payload) => {
        const row = payload?.new;
        if (!row?.conversation_id) return;
        loadConversations(searchText, { silent: true });

        if (row.conversation_id === activeConvIdRef.current) {
          const isRecalled = Boolean(row.recalled_at);
          setMessages((prev) => prev.map((m) => (
            m.id === row.id
              ? {
                  ...m,
                  content: isRecalled ? null : row.content,
                  image_url: isRecalled ? null : m.image_url,
                  has_image: !isRecalled && Boolean(row.image_path),
                  is_recalled: isRecalled,
                  recalled_at: row.recalled_at,
                }
              : m
          )));
        }
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'conversation_participants' }, (payload) => {
        const row = payload?.new;
        if (!row?.conversation_id) return;

        if (row.user_id === myId) {
          // Đồng bộ đa tab khi tài khoản này đọc tin ở tab khác
          loadConversations(searchText, { silent: true });
        } else if (row.conversation_id === activeConvIdRef.current) {
          setActiveConv((cur) => (cur && cur.id === row.conversation_id
            ? {
                ...cur,
                peer_last_read_message_id: row.last_read_message_id ?? cur.peer_last_read_message_id,
                peer_last_read_at: row.last_read_at ?? cur.peer_last_read_at,
              }
            : cur));
        }
      })
      .subscribe((status) => {
        if (status === 'SUBSCRIBED' && activeConvIdRef.current) {
          resyncLatestMessages(activeConvIdRef.current);
          loadConversations(searchText, { silent: true });
        }
      });

    return () => {
      supabase.removeChannel(channel);
    };
  }, [myId, searchText, loadConversations, markConversationRead, resyncLatestMessages, scrollToBottom]);

  // ───────── Supabase Realtime Broadcast: chỉ báo Đang nhập (không ghi DB) ─────────
  useEffect(() => {
    typingThrottleRef.current.reset();
    setPeerTyping(false);
    clearTimeout(typingTimerRef.current);

    if (!activeConvId || !myId) {
      typingChannelRef.current = null;
      return undefined;
    }

    const ch = supabase
      .channel(`dm-typing:${activeConvId}`, { config: { broadcast: { self: false } } })
      .on('broadcast', { event: 'typing' }, ({ payload }) => {
        if (!payload || payload.user_id === myId) return;
        setPeerTyping(true);
        clearTimeout(typingTimerRef.current);
        typingTimerRef.current = setTimeout(() => setPeerTyping(false), TYPING_TIMEOUT_MS);
      })
      .subscribe();

    typingChannelRef.current = ch;
    return () => {
      typingChannelRef.current = null;
      supabase.removeChannel(ch);
    };
  }, [activeConvId, myId]);

  const emitTyping = useCallback(() => {
    if (!typingChannelRef.current || !myId || !activeConv?.can_send) return;
    if (!typingThrottleRef.current.shouldSend()) return;
    typingChannelRef.current.send({
      type: 'broadcast',
      event: 'typing',
      payload: { user_id: myId, at: Date.now() },
    }).catch(() => {});
  }, [activeConv?.can_send, myId]);

  // Tự resync khi có mạng trở lại hoặc quay lại tab
  useEffect(() => {
    const syncAll = () => {
      if (document.visibilityState !== 'visible') return;
      loadConversations(searchText, { silent: true });
      if (activeConvIdRef.current) resyncLatestMessages(activeConvIdRef.current);
    };
    window.addEventListener('online', syncAll);
    window.addEventListener('focus', syncAll);
    document.addEventListener('visibilitychange', syncAll);
    return () => {
      window.removeEventListener('online', syncAll);
      window.removeEventListener('focus', syncAll);
      document.removeEventListener('visibilitychange', syncAll);
    };
  }, [loadConversations, resyncLatestMessages, searchText]);

  // ───────── Chọn ảnh & gửi tin nhắn (optimistic + idempotency client_msg_id) ─────────
  const clearSelectedFile = useCallback(() => {
    if (selectedFileRef.current?.previewUrl) URL.revokeObjectURL(selectedFileRef.current.previewUrl);
    setSelectedFile(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
  }, []);

  const handlePickFile = (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const err = checkPostImageFile(file);
    if (err) {
      setSendError(err);
      return;
    }
    setSendError('');
    if (selectedFile?.previewUrl) URL.revokeObjectURL(selectedFile.previewUrl);
    setSelectedFile({ file, previewUrl: URL.createObjectURL(file) });
  };

  const performSend = useCallback(async ({ convId, clientMsgId, content, fileObj, previewUrl }) => {
    try {
      let imagePath = null;
      if (fileObj) {
        imagePath = await uploadMessageImage(convId, fileObj, (stage) => {
          if (stage === 'compress') setUploadStage('Đang nén ảnh…');
          else if (stage === 'url') setUploadStage('Đang chuẩn bị…');
          else setUploadStage('Đang tải ảnh…');
        });
      }
      setUploadStage('');
      const saved = await api(`/messages/conversations/${convId}/messages`, {
        method: 'POST',
        body: {
          content: content || null,
          image_path: imagePath,
          client_msg_id: clientMsgId,
        },
      });
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      setMessages((prev) => mergeMessages(prev, [{ ...saved, local_status: 'sent', _retry: undefined }]));
      loadConversations(searchText, { silent: true });
    } catch (err) {
      setUploadStage('');
      if (err?.status === 403) {
        setActiveConv((cur) => (cur && cur.id === convId
          ? {
              ...cur,
              can_send: false,
              block_message: err.message || 'Bạn không thể gửi tin nhắn trong hội thoại này',
            }
          : cur));
        setSendError(err.message || 'Bạn không thể gửi tin nhắn trong hội thoại này');
        setMessages((prev) => prev.filter((m) => m.client_msg_id !== clientMsgId));
        if (previewUrl) URL.revokeObjectURL(previewUrl);
        return;
      }
      setMessages((prev) => prev.map((m) => (
        m.client_msg_id === clientMsgId
          ? {
              ...m,
              local_status: 'failed',
              error_message: err?.message || 'Gửi thất bại',
            }
          : m
      )));
    }
  }, [loadConversations, searchText]);

  const handleSend = async (e) => {
    e?.preventDefault?.();
    if (!activeConvId || !activeConv?.can_send) return;
    const text = draft.trim();
    const picked = selectedFile;
    if (!text && !picked) return;
    if (text.length > MAX_MESSAGE_LENGTH) {
      setSendError(`Tin nhắn tối đa ${MAX_MESSAGE_LENGTH} ký tự.`);
      return;
    }

    setSendError('');
    const clientMsgId = makeClientId();
    const optimistic = {
      id: null,
      conversation_id: activeConvId,
      sender_id: myId,
      client_msg_id: clientMsgId,
      content: text || null,
      image_url: picked?.previewUrl ?? null,
      has_image: Boolean(picked),
      is_recalled: false,
      created_at: new Date().toISOString(),
      local_status: 'sending',
      _retry: { convId: activeConvId, content: text, fileObj: picked?.file ?? null, previewUrl: picked?.previewUrl ?? null },
    };

    setDraft('');
    // Giữ previewUrl sống tới khi gửi xong hoặc xóa tin thất bại.
    setSelectedFile(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
    typingThrottleRef.current.reset();

    setMessages((prev) => mergeMessages(prev, [optimistic]));
    requestAnimationFrame(() => scrollToBottom('smooth'));

    await performSend({
      convId: activeConvId,
      clientMsgId,
      content: text,
      fileObj: picked?.file ?? null,
      previewUrl: picked?.previewUrl ?? null,
    });
  };

  const handleRetryFailed = (msg) => {
    if (!msg?._retry) return;
    setMessages((prev) => prev.map((m) => (
      m.client_msg_id === msg.client_msg_id
        ? { ...m, local_status: 'sending', error_message: '' }
        : m
    )));
    performSend({
      convId: msg._retry.convId,
      clientMsgId: msg.client_msg_id,
      content: msg._retry.content,
      fileObj: msg._retry.fileObj,
      previewUrl: msg._retry.previewUrl,
    });
  };

  const handleRemoveFailed = (msg) => {
    if (msg?._retry?.previewUrl) URL.revokeObjectURL(msg._retry.previewUrl);
    setMessages((prev) => prev.filter((m) => m.client_msg_id !== msg.client_msg_id));
  };

  // ───────── Thu hồi tin nhắn ─────────
  const confirmRecall = async () => {
    if (!recallTarget || !activeConvId || recalling) return;
    setRecalling(true);
    setRecallError('');
    try {
      const updated = await api(`/messages/conversations/${activeConvId}/messages/${recallTarget.id}`, {
        method: 'DELETE',
      });
      setMessages((prev) => prev.map((m) => (m.id === updated.id ? { ...updated, local_status: 'sent' } : m)));
      setRecallTarget(null);
      loadConversations(searchText, { silent: true });
    } catch (err) {
      setRecallError(err?.message || 'Chưa thu hồi được tin nhắn');
    } finally {
      setRecalling(false);
    }
  };

  // ───────── Modal Tin nhắn mới (chọn từ Mutual) ─────────
  const loadMutuals = useCallback(async (q = '') => {
    setMutualLoading(true);
    setMutualError(null);
    try {
      const qs = q.trim() ? `?q=${encodeURIComponent(q.trim())}` : '';
      const res = await api(`/follows/mutuals${qs}`);
      setMutuals(res?.items ?? []);
    } catch (err) {
      setMutualError(err);
    } finally {
      setMutualLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!showNewModal) return undefined;
    const timer = setTimeout(() => loadMutuals(mutualQuery), mutualQuery ? 200 : 0);
    return () => clearTimeout(timer);
  }, [showNewModal, mutualQuery, loadMutuals]);

  const handleStartWithMutual = async (peerId) => {
    setStartingPeerId(peerId);
    setMutualError(null);
    try {
      const conv = await api('/messages/conversations', {
        method: 'POST',
        body: { peer_id: peerId },
      });
      setShowNewModal(false);
      setMutualQuery('');
      setActiveConv(conv);
      navigate(`/messages/${conv.id}`);
    } catch (err) {
      setMutualError(err);
    } finally {
      setStartingPeerId(null);
    }
  };

  const lastReadMessageId = useMemo(
    () => findLastReadMessageId(
      messages,
      myId,
      activeConv?.peer_last_read_at,
      activeConv?.peer_last_read_message_id,
    ),
    [messages, myId, activeConv?.peer_last_read_at, activeConv?.peer_last_read_message_id],
  );

  const lastOwnConfirmedId = useMemo(() => {
    for (let i = messages.length - 1; i >= 0; i -= 1) {
      const m = messages[i];
      if (m.sender_id === myId && m.id && m.local_status !== 'sending' && m.local_status !== 'failed') {
        return m.id;
      }
    }
    return null;
  }, [messages, myId]);

  const peerName = activeConv?.peer?.full_name || 'Sinh viên';
  const showComposer = Boolean(activeConv && activeConv.can_send);

  return (
    <Container className="page-wide dm-page">
      <div className={`dm-shell${activeConvId ? ' has-active' : ''}`}>
        {/* Cột trái: Danh sách hội thoại */}
        <aside className="dm-sidebar" aria-label="Danh sách hội thoại">
          <div className="dm-sidebar-head">
            <h1 className="dm-sidebar-title">Tin nhắn</h1>
            <Button
              type="button"
              size="sm"
              variant="primary"
              className="dm-new-btn"
              onClick={() => { setMutualQuery(''); setShowNewModal(true); }}
            >
              <Icon name="plus" size={16} />
              <span>Mới</span>
            </Button>
          </div>

          <div className="dm-search-wrap">
            <span className="dm-search-icon" aria-hidden="true">
              <Icon name="search" size={16} />
            </span>
            <Form.Control
              type="search"
              className="dm-search-input"
              placeholder="Tìm cuộc trò chuyện…"
              aria-label="Tìm kiếm hội thoại theo tên"
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
            />
          </div>

          <div className="dm-conv-list">
            <AsyncState
              loading={convLoading}
              error={convError}
              empty={conversations.length === 0}
              onRetry={() => loadConversations(searchText)}
              errorTitle="Không tải được tin nhắn"
              emptyTitle={searchText.trim() ? 'Không tìm thấy hội thoại' : 'Chưa có cuộc trò chuyện nào'}
              emptyMessage={
                searchText.trim()
                  ? 'Thử tìm với tên khác.'
                  : 'Chọn một bạn Mutual để bắt đầu nhắn tin trực tiếp.'
              }
              emptyAction={
                !searchText.trim() && (
                  <Button size="sm" onClick={() => setShowNewModal(true)}>
                    Nhắn tin mới
                  </Button>
                )
              }
            >
              {conversations.map((conv) => {
                const isActive = conv.id === activeConvId;
                const isUnread = (conv.unread_count ?? 0) > 0;
                const name = conv.peer?.full_name || 'Sinh viên';
                return (
                  <button
                    key={conv.id}
                    type="button"
                    className={`dm-conv-item${isActive ? ' is-active' : ''}${isUnread ? ' is-unread' : ''}`}
                    onClick={() => navigate(`/messages/${conv.id}`)}
                    aria-current={isActive ? 'true' : undefined}
                  >
                    <Avatar src={conv.peer?.avatar_url} name={name} size={44} decorative />
                    <div className="dm-conv-body">
                      <div className="dm-conv-top">
                        <span className="dm-conv-name">{name}</span>
                        {conv.last_message_at && (
                          <time className="dm-conv-time" dateTime={conv.last_message_at}>
                            {formatRelativeTime(conv.last_message_at)}
                          </time>
                        )}
                      </div>
                      <div className="dm-conv-bottom">
                        <span className="dm-conv-preview">{conversationPreview(conv, myId)}</span>
                        {isUnread && (
                          <span className="dm-unread-pill" aria-label={`${conv.unread_count} tin chưa đọc`}>
                            {conv.unread_count > 99 ? '99+' : conv.unread_count}
                          </span>
                        )}
                      </div>
                    </div>
                  </button>
                );
              })}
            </AsyncState>
          </div>
        </aside>

        {/* Cột phải: Khung chat */}
        <section className="dm-thread" aria-label="Khung trò chuyện">
          {!activeConvId ? (
            <div className="dm-empty-thread">
              <EmptyState
                title="Chọn một cuộc trò chuyện"
                message="Nhắn tin trực tiếp với những bạn đang theo dõi lẫn nhau (Mutual)."
                action={
                  <Button variant="primary" onClick={() => setShowNewModal(true)}>
                    Bắt đầu trò chuyện mới
                  </Button>
                }
              />
            </div>
          ) : (
            <>
              <div className="dm-thread-head">
                <div className="d-flex align-items-center gap-2" style={{ minWidth: 0 }}>
                  <button
                    type="button"
                    className="dm-back-btn"
                    aria-label="Quay lại danh sách hội thoại"
                    onClick={() => navigate('/messages')}
                  >
                    <Icon name="arrowLeft" size={20} />
                  </button>
                  {activeConv?.peer ? (
                    <Link to={`/u/${activeConv.peer.id}`} className="dm-peer-link">
                      <Avatar src={activeConv.peer.avatar_url} name={peerName} size={38} decorative />
                      <span className="dm-peer-name">{peerName}</span>
                    </Link>
                  ) : (
                    <span className="dm-peer-name">Đang tải…</span>
                  )}
                </div>

                {activeConv && (
                  activeConv.can_send ? (
                    <Badge bg="primary-subtle" text="primary-emphasis">Mutual</Badge>
                  ) : (
                    <Badge bg="secondary-subtle" text="secondary-emphasis">Chỉ đọc</Badge>
                  )
                )}
              </div>

              <div
                ref={scrollRef}
                className="dm-messages-scroll"
                onScroll={handleScroll}
                role="log"
                aria-live="polite"
                aria-relevant="additions"
              >
                <AsyncState
                  loading={msgLoading}
                  error={msgError}
                  empty={false}
                  onRetry={() => (peerUserParam ? openWithPeer(peerUserParam) : loadThread(activeConvId))}
                  errorTitle="Không tải được cuộc trò chuyện"
                >
                  {hasMoreOlder && (
                    <div className="dm-load-older">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline-secondary"
                        disabled={loadingOlder}
                        onClick={loadOlderMessages}
                      >
                        {loadingOlder ? <LoadingSpinner inline label="Đang tải…" /> : 'Tải tin nhắn cũ hơn'}
                      </Button>
                    </div>
                  )}

                  {messages.length === 0 && !msgLoading && (
                    <div className="dm-empty-thread">
                      <p className="text-body-secondary small mb-0 text-center">
                        {activeConv?.can_send
                          ? `Hãy gửi lời chào tới ${peerName} để bắt đầu cuộc trò chuyện.`
                          : 'Chưa có tin nhắn nào trong cuộc trò chuyện này.'}
                      </p>
                    </div>
                  )}

                  {messages.map((msg) => {
                    const isMine = msg.sender_id === myId;
                    const key = msg.id || msg.client_msg_id;
                    const isFailed = msg.local_status === 'failed';
                    const isSending = msg.local_status === 'sending';
                    const showSeen = isMine && msg.id && msg.id === lastReadMessageId;
                    const showSent = isMine && !showSeen && !isFailed && !isSending && msg.id === lastOwnConfirmedId;

                    return (
                      <div key={key} className={`dm-msg-row${isMine ? ' is-mine' : ' is-peer'}`}>
                        <div className="dm-msg-line">
                          <div
                            className={`dm-bubble${msg.is_recalled ? ' is-recalled' : ''}${isFailed ? ' is-failed' : ''}`}
                            title={formatFullDateTime(msg.created_at)}
                          >
                            {msg.is_recalled ? (
                              RECALLED_TEXT
                            ) : (
                              <>
                                {msg.image_url && (
                                  <button
                                    type="button"
                                    className="dm-bubble-image-btn"
                                    onClick={() => setLightboxUrl(msg.image_url)}
                                    aria-label="Phóng to ảnh đính kèm"
                                  >
                                    <img
                                      src={msg.image_url}
                                      alt="Ảnh đính kèm trong tin nhắn"
                                      className="dm-bubble-img"
                                      loading="lazy"
                                    />
                                  </button>
                                )}
                                {msg.content && <MessageText text={msg.content} />}
                              </>
                            )}
                          </div>

                          {isMine && msg.id && !msg.is_recalled && !isSending && !isFailed && (
                            <button
                              type="button"
                              className="dm-recall-btn"
                              title="Thu hồi tin nhắn"
                              aria-label="Thu hồi tin nhắn"
                              onClick={() => { setRecallError(''); setRecallTarget(msg); }}
                            >
                              <Icon name="undo" size={15} />
                            </button>
                          )}
                        </div>

                        <div className="dm-msg-meta">
                          <time dateTime={msg.created_at}>{formatRelativeTime(msg.created_at)}</time>
                          {isSending && <span>· {uploadStage || 'Đang gửi…'}</span>}
                          {isFailed && (
                            <>
                              <span className="dm-status-failed">· Gửi thất bại</span>
                              <button
                                type="button"
                                className="dm-inline-action"
                                onClick={() => handleRetryFailed(msg)}
                              >
                                Thử lại
                              </button>
                              <button
                                type="button"
                                className="dm-inline-action is-danger"
                                onClick={() => handleRemoveFailed(msg)}
                              >
                                Xóa
                              </button>
                            </>
                          )}
                          {showSent && <span>· Đã gửi</span>}
                          {showSeen && <span className="dm-status-seen">· Đã xem</span>}
                        </div>
                      </div>
                    );
                  })}

                  {peerTyping && (
                    <div className="dm-typing-row" role="status" aria-live="polite">
                      <span className="dm-typing-dots" aria-hidden="true">
                        <span /><span /><span />
                      </span>
                      <span>{peerName} đang nhập…</span>
                    </div>
                  )}
                </AsyncState>
              </div>

              {showNewMsgBtn && (
                <button
                  type="button"
                  className="dm-new-msg-btn"
                  onClick={() => scrollToBottom('smooth')}
                >
                  <span>Tin nhắn mới</span>
                  <Icon name="arrowDown" size={14} />
                </button>
              )}

              {activeConv && !activeConv.can_send ? (
                <div className="dm-readonly-banner" role="status">
                  <Icon name="lock" size={16} />
                  <span>{activeConv.block_message || 'Bạn không thể gửi tin nhắn mới trong cuộc trò chuyện này.'}</span>
                </div>
              ) : (
                <Form className="dm-composer" onSubmit={handleSend} noValidate>
                  <ErrorAlert error={sendError} onClose={() => setSendError('')} className="mb-2 py-2" />

                  {selectedFile && (
                    <div className="dm-preview-wrap">
                      <img src={selectedFile.previewUrl} alt="Ảnh sắp gửi" className="dm-preview-img" />
                      <button
                        type="button"
                        className="dm-preview-remove"
                        aria-label="Bỏ ảnh đã chọn"
                        onClick={clearSelectedFile}
                      >
                        <Icon name="close" size={13} />
                      </button>
                    </div>
                  )}

                  <div className="dm-composer-row">
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept={POST_IMAGE_ACCEPT}
                      className="visually-hidden"
                      aria-label="Chọn ảnh đính kèm"
                      onChange={handlePickFile}
                    />
                    <Button
                      type="button"
                      variant="outline-secondary"
                      className="dm-icon-btn"
                      aria-label="Đính kèm ảnh"
                      title="Đính kèm ảnh (PNG, JPG, WEBP ≤ 1 MB)"
                      disabled={!showComposer}
                      onClick={() => fileInputRef.current?.click()}
                    >
                      <Icon name="image" size={19} />
                    </Button>

                    <Form.Control
                      as="textarea"
                      rows={1}
                      className="dm-input"
                      placeholder="Nhập tin nhắn…"
                      aria-label="Nội dung tin nhắn"
                      maxLength={MAX_MESSAGE_LENGTH}
                      disabled={!showComposer}
                      value={draft}
                      onChange={(e) => {
                        setDraft(e.target.value);
                        if (sendError) setSendError('');
                        if (e.target.value.trim()) emitTyping();
                      }}
                      onKeyDown={(e) => {
                        if (
                          e.key === 'Enter'
                          && !e.shiftKey
                          && !e.ctrlKey
                          && !e.metaKey
                          && !e.nativeEvent?.isComposing
                        ) {
                          e.preventDefault();
                          handleSend();
                        }
                      }}
                    />

                    <Button
                      type="submit"
                      variant="primary"
                      className="dm-icon-btn"
                      aria-label="Gửi tin nhắn"
                      title="Gửi"
                      disabled={!showComposer || (!draft.trim() && !selectedFile)}
                    >
                      <Icon name="send" size={18} />
                    </Button>
                  </div>
                </Form>
              )}
            </>
          )}
        </section>
      </div>

      {/* Modal chọn Mutual để bắt đầu nhắn tin mới */}
      <Modal show={showNewModal} onHide={() => !startingPeerId && setShowNewModal(false)} centered>
        <Modal.Header closeButton={!startingPeerId} closeLabel="Đóng">
          <Modal.Title className="h5">Tin nhắn mới</Modal.Title>
        </Modal.Header>
        <Modal.Body>
          <Form.Control
            type="search"
            className="mb-3"
            placeholder="Tìm bạn Mutual theo tên…"
            aria-label="Tìm bạn Mutual"
            value={mutualQuery}
            onChange={(e) => setMutualQuery(e.target.value)}
          />
          <AsyncState
            loading={mutualLoading}
            error={mutualError}
            empty={mutuals.length === 0}
            onRetry={() => loadMutuals(mutualQuery)}
            errorTitle="Không tải được danh sách Mutual"
            emptyTitle="Chưa có bạn Mutual phù hợp"
            emptyMessage="Hai bạn cần theo dõi lẫn nhau để có thể nhắn tin trực tiếp."
          >
            <div className="dm-mutual-list">
              {mutuals.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  className="dm-mutual-item"
                  disabled={Boolean(startingPeerId)}
                  onClick={() => handleStartWithMutual(m.id)}
                >
                  <Avatar src={m.avatar_url} name={m.full_name} size={40} decorative />
                  <div style={{ minWidth: 0 }} className="flex-grow-1">
                    <div className="fw-semibold text-truncate">{m.full_name}</div>
                    {(m.major || m.school) && (
                      <div className="small text-body-secondary text-truncate">
                        {[m.major, m.school].filter(Boolean).join(' · ')}
                      </div>
                    )}
                  </div>
                  {startingPeerId === m.id && <LoadingSpinner inline label="" />}
                </button>
              ))}
            </div>
          </AsyncState>
        </Modal.Body>
      </Modal>

      {/* Modal xác nhận thu hồi tin nhắn */}
      <Modal show={Boolean(recallTarget)} onHide={() => !recalling && setRecallTarget(null)} centered>
        <Modal.Header closeButton={!recalling} closeLabel="Đóng">
          <Modal.Title className="h5">Thu hồi tin nhắn?</Modal.Title>
        </Modal.Header>
        <Modal.Body>
          <p className="mb-2">Tin nhắn này sẽ bị ẩn khỏi cả hai phía và ảnh đính kèm (nếu có) sẽ bị xóa.</p>
          <ErrorAlert error={recallError} onClose={() => setRecallError('')} className="mb-0" />
        </Modal.Body>
        <Modal.Footer>
          <Button type="button" variant="outline-secondary" disabled={recalling} onClick={() => setRecallTarget(null)}>
            Hủy
          </Button>
          <Button type="button" variant="danger" disabled={recalling} onClick={confirmRecall}>
            {recalling ? <LoadingSpinner inline label="Đang thu hồi…" /> : 'Thu hồi'}
          </Button>
        </Modal.Footer>
      </Modal>

      {/* Lightbox xem ảnh tin nhắn */}
      <Modal show={Boolean(lightboxUrl)} onHide={() => setLightboxUrl('')} size="lg" centered>
        <Modal.Header closeButton closeLabel="Đóng">
          <Modal.Title className="h6">Ảnh trong cuộc trò chuyện</Modal.Title>
        </Modal.Header>
        <Modal.Body className="text-center bg-body-tertiary">
          {lightboxUrl && (
            <img src={lightboxUrl} alt="Ảnh đính kèm phóng to" className="soc-lightbox-img rounded" />
          )}
        </Modal.Body>
      </Modal>
    </Container>
  );
}
