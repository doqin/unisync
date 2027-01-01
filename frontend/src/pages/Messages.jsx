// Trang nhắn tin trực tiếp 1-1 giữa Mutual (/messages, /messages/:conversationId) – FR-SOC-09.
// Toàn bộ dữ liệu hội thoại, tin nhắn, thao tác gửi/thu hồi/đã đọc và 1 kênh Realtime duy nhất
// được quản lý tập trung tại MessagesContext để tái sử dụng với Mini Chat Widget.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Badge, Button, Container, Form, Modal } from 'react-bootstrap';
import AsyncState from '../components/AsyncState.jsx';
import Avatar from '../components/Avatar.jsx';
import EmptyState from '../components/EmptyState.jsx';
import ErrorAlert from '../components/ErrorAlert.jsx';
import Icon from '../components/Icon.jsx';
import LoadingSpinner from '../components/LoadingSpinner.jsx';
import MessageBubble from '../components/MessageBubble.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { EMPTY_THREAD, useMessages } from '../context/MessagesContext.jsx';
import { api } from '../lib/api.js';
import {
  MAX_MESSAGE_LENGTH,
  conversationPreview,
  findLastOwnConfirmedId,
  findLastReadMessageId,
} from '../lib/messages.js';
import { POST_IMAGE_ACCEPT, checkPostImageFile } from '../lib/postImage.js';
import { formatRelativeTime } from '../lib/time.js';
import '../styles/messages.css';

const NEAR_BOTTOM_PX = 120;

export default function Messages() {
  const { user } = useAuth();
  const myId = user?.id ?? null;
  const navigate = useNavigate();
  const { conversationId: routeConvId } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  const peerUserParam = searchParams.get('user');

  const {
    conversations,
    convLoading,
    convError,
    threads,
    typingByConv,
    replyingByConv,
    soundEnabled,
    toggleSound,
    setActiveFullPageConvId,
    setReplyingTo,
    clearReplyingTo,
    reactToMessage,
    loadConversations,
    ensureConversationWithPeer,
    loadThread,
    loadOlderMessages,
    sendMessage,
    retryFailedMessage,
    removeFailedMessage,
    recallMessage,
    acquireTyping,
    releaseTyping,
    emitTyping,
    subscribeIncomingMessage,
  } = useMessages();

  const [searchText, setSearchText] = useState('');
  const [openingPeerError, setOpeningPeerError] = useState(null);
  const [openingPeer, setOpeningPeer] = useState(false);

  // Soạn tin nhắn
  const [draft, setDraft] = useState('');
  const [selectedFile, setSelectedFile] = useState(null); // { file, previewUrl }
  const [sendError, setSendError] = useState('');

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

  const [showNewMsgBtn, setShowNewMsgBtn] = useState(false);
  const [highlightedMsgId, setHighlightedMsgId] = useState(null);
  const highlightTimerRef = useRef(null);

  const activeConvId = routeConvId ?? null;
  const replyingTo = activeConvId ? (replyingByConv[activeConvId] ?? null) : null;
  const thread = activeConvId ? (threads[activeConvId] ?? EMPTY_THREAD) : EMPTY_THREAD;
  const activeConv = thread.conversation
    ?? (activeConvId ? conversations.find((c) => c.id === activeConvId) ?? null : null);
  const messages = thread.items ?? [];
  const msgLoading = openingPeer || (Boolean(activeConvId) && thread.loading && messages.length === 0);
  const msgError = openingPeerError ?? thread.error;
  const peerTyping = activeConvId ? Boolean(typingByConv[activeConvId]) : false;

  const scrollRef = useRef(null);
  const fileInputRef = useRef(null);
  const selectedFileRef = useRef(selectedFile);
  const nearBottomRef = useRef(true);
  const searchTextRef = useRef(searchText);

  useEffect(() => { searchTextRef.current = searchText; }, [searchText]);
  useEffect(() => { selectedFileRef.current = selectedFile; }, [selectedFile]);
  useEffect(() => () => {
    if (selectedFileRef.current?.previewUrl) URL.revokeObjectURL(selectedFileRef.current.previewUrl);
    clearTimeout(highlightTimerRef.current);
  }, []);

  const jumpToMessage = useCallback((targetId) => {
    if (!targetId || !scrollRef.current) return;
    const el = scrollRef.current.querySelector(`[data-msg-id="${targetId}"]`);
    if (!el) return;
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    setHighlightedMsgId(null);
    clearTimeout(highlightTimerRef.current);
    requestAnimationFrame(() => {
      setHighlightedMsgId(targetId);
      highlightTimerRef.current = setTimeout(() => setHighlightedMsgId(null), 1650);
    });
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

  // Tìm kiếm hội thoại ở cột trái (dùng chung loadConversations từ Context)
  useEffect(() => {
    const timer = setTimeout(() => {
      loadConversations(searchText, { silent: conversations.length > 0 });
    }, searchText ? 220 : 0);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchText, loadConversations]);

  // Khi rời trang /messages, xóa bộ lọc tìm kiếm (nếu đang lọc) để badge & menu nhanh luôn thấy đủ hội thoại.
  useEffect(() => () => {
    if (searchTextRef.current.trim()) {
      loadConversations('', { silent: true });
    }
  }, [loadConversations]);

  // Thông báo cho MessagesContext biết đang xem hội thoại nào trên trang chính (và đăng ký typing không trùng lặp)
  useEffect(() => {
    setActiveFullPageConvId(activeConvId);
    if (!activeConvId) return () => setActiveFullPageConvId(null);
    acquireTyping(activeConvId);
    return () => {
      releaseTyping(activeConvId);
      setActiveFullPageConvId(null);
    };
  }, [activeConvId, setActiveFullPageConvId, acquireTyping, releaseTyping]);

  // Mở hoặc tạo hội thoại theo ?user=<peerId> (từ nút Nhắn tin trên trang hồ sơ mobile)
  const openWithPeer = useCallback(async (peerId) => {
    if (!peerId) return;
    setOpeningPeer(true);
    setOpeningPeerError(null);
    try {
      const conv = await ensureConversationWithPeer(peerId);
      const nextParams = new URLSearchParams(searchParams);
      nextParams.delete('user');
      setSearchParams(nextParams, { replace: true });
      navigate(`/messages/${conv.id}`, { replace: true });
    } catch (err) {
      setOpeningPeerError(err);
    } finally {
      setOpeningPeer(false);
    }
  }, [ensureConversationWithPeer, navigate, searchParams, setSearchParams]);

  useEffect(() => {
    if (peerUserParam) openWithPeer(peerUserParam);
  }, [peerUserParam, openWithPeer]);

  // Tải 30 tin mới nhất khi chuyển hội thoại
  useEffect(() => {
    if (!activeConvId) return;
    setSendError('');
    setShowNewMsgBtn(false);
    setOpeningPeerError(null);
    loadThread(activeConvId)
      .then(() => requestAnimationFrame(() => scrollToBottom('auto')))
      .catch(() => {});
  }, [activeConvId, loadThread, scrollToBottom]);

  // Tự cuộn hoặc hiện nút "Tin nhắn mới ↓" khi có tin đến từ MessagesContext
  useEffect(() => {
    if (!activeConvId) return undefined;
    return subscribeIncomingMessage((ev) => {
      if (ev.conversationId !== activeConvId) return;
      if (nearBottomRef.current || ev.fromMe) {
        requestAnimationFrame(() => scrollToBottom('smooth'));
      } else {
        setShowNewMsgBtn(true);
      }
    });
  }, [activeConvId, subscribeIncomingMessage, scrollToBottom]);

  // Tải tin nhắn cũ hơn và giữ nguyên vị trí cuộn
  const handleLoadOlder = useCallback(async () => {
    if (!activeConvId || !thread.hasMoreOlder || thread.loadingOlder) return;
    const el = scrollRef.current;
    const prevHeight = el?.scrollHeight ?? 0;
    const prevTop = el?.scrollTop ?? 0;
    const res = await loadOlderMessages(activeConvId);
    if (res?.loaded) {
      requestAnimationFrame(() => {
        if (scrollRef.current) {
          scrollRef.current.scrollTop = scrollRef.current.scrollHeight - prevHeight + prevTop;
        }
      });
    }
  }, [activeConvId, loadOlderMessages, thread.hasMoreOlder, thread.loadingOlder]);

  const handleScroll = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    const near = isNearBottom();
    nearBottomRef.current = near;
    if (near) setShowNewMsgBtn(false);
    if (el.scrollTop < 60 && thread.hasMoreOlder && !thread.loadingOlder && !msgLoading) {
      handleLoadOlder();
    }
  }, [handleLoadOlder, isNearBottom, msgLoading, thread.hasMoreOlder, thread.loadingOlder]);

  // ───────── Chọn ảnh & gửi tin nhắn ─────────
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
    setDraft('');
    setSelectedFile(null);
    if (fileInputRef.current) fileInputRef.current.value = '';

    const result = await sendMessage({
      convId: activeConvId,
      content: text,
      fileObj: picked?.file ?? null,
      previewUrl: picked?.previewUrl ?? null,
      replyTo: replyingTo,
    });
    if (result?.forbidden) {
      setSendError(result.error?.message || 'Bạn không thể gửi tin nhắn trong hội thoại này');
    }
  };

  // ───────── Thu hồi tin nhắn ─────────
  const confirmRecall = async () => {
    if (!recallTarget || !activeConvId || recalling) return;
    setRecalling(true);
    setRecallError('');
    try {
      await recallMessage(activeConvId, recallTarget.id);
      setRecallTarget(null);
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
      const conv = await ensureConversationWithPeer(peerId);
      setShowNewModal(false);
      setMutualQuery('');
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

  const lastOwnConfirmedId = useMemo(
    () => findLastOwnConfirmedId(messages, myId),
    [messages, myId],
  );

  const peerName = activeConv?.peer?.full_name || 'Sinh viên';
  const showComposer = Boolean(activeConv && activeConv.can_send);

  return (
    <Container className="page-wide dm-page">
      <div className={`dm-shell${activeConvId ? ' has-active' : ''}`}>
        {/* Cột trái: Danh sách hội thoại */}
        <aside className="dm-sidebar" aria-label="Danh sách hội thoại">
          <div className="dm-sidebar-head">
            <h1 className="dm-sidebar-title">Tin nhắn</h1>
            <div className="d-flex align-items-center gap-2">
              <button
                type="button"
                className="btn btn-sm btn-outline-secondary d-inline-flex align-items-center justify-content-center"
                style={{ width: 32, height: 32, padding: 0, borderRadius: '999px' }}
                onClick={toggleSound}
                aria-label={soundEnabled ? 'Tắt âm báo tin nhắn' : 'Bật âm báo tin nhắn'}
                aria-pressed={soundEnabled}
                title={soundEnabled ? 'Đang bật âm báo (bấm để tắt)' : 'Đang tắt âm báo (bấm để bật)'}
              >
                <Icon name={soundEnabled ? 'volume' : 'volumeOff'} size={16} />
              </button>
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
              loading={convLoading && conversations.length === 0}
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
                  {thread.hasMoreOlder && (
                    <div className="dm-load-older">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline-secondary"
                        disabled={thread.loadingOlder}
                        onClick={handleLoadOlder}
                      >
                        {thread.loadingOlder ? <LoadingSpinner inline label="Đang tải…" /> : 'Tải tin nhắn cũ hơn'}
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

                  {messages.map((msg, idx) => (
                    <MessageBubble
                      key={msg.id || msg.client_msg_id}
                      msg={msg}
                      isMine={msg.sender_id === myId}
                      myUserId={myId}
                      peer={activeConv?.peer ?? null}
                      isLastRead={Boolean(msg.id && msg.id === lastReadMessageId)}
                      isLastOwnConfirmed={Boolean(msg.id && msg.id === lastOwnConfirmedId)}
                      isLatest={idx === messages.length - 1}
                      uploadStage={thread.uploadStage}
                      canInteract={showComposer}
                      highlighted={Boolean(msg.id && msg.id === highlightedMsgId)}
                      onReply={(m) => setReplyingTo(
                        activeConvId,
                        m,
                        m.sender_id === myId ? 'Bạn' : peerName,
                      )}
                      onReact={(m, reactionType) => reactToMessage(activeConvId, m.id, reactionType)}
                      onJumpToMessage={jumpToMessage}
                      onRecall={(m) => { setRecallError(''); setRecallTarget(m); }}
                      onRetry={(m) => retryFailedMessage(activeConvId, m)}
                      onRemoveFailed={(m) => removeFailedMessage(activeConvId, m)}
                      onPreviewImage={setLightboxUrl}
                    />
                  ))}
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

              {activeConv && activeConv.can_send && peerTyping && (
                <div className="dm-typing-row" role="status" aria-live="polite">
                  <span className="dm-typing-dots" aria-hidden="true">
                    <span /><span /><span />
                  </span>
                  <span>{peerName} đang nhập…</span>
                </div>
              )}

              {activeConv && activeConv.can_send && replyingTo && (
                <div className="dm-reply-bar" role="status">
                  <div className="dm-reply-bar-content">
                    <span className="dm-reply-bar-title">
                      Đang trả lời <strong>{replyingTo.sender_name}</strong>
                    </span>
                    <span className="dm-reply-bar-text">
                      {replyingTo.content_excerpt || (replyingTo.type === 'image' ? '[Hình ảnh]' : '')}
                    </span>
                  </div>
                  <button
                    type="button"
                    className="dm-reply-bar-close"
                    aria-label="Hủy trả lời"
                    title="Hủy trả lời"
                    onClick={() => clearReplyingTo(activeConvId)}
                  >
                    <Icon name="close" size={16} />
                  </button>
                </div>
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
                        if (e.target.value.trim()) emitTyping(activeConvId);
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
