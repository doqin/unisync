// Một khung Mini Chat đang mở nổi ở góc dưới phải (tương tự Messenger) – dùng chung MessagesContext & MessageBubble.
// Khi bấm nút Thu gọn (–), khung được chuyển thành avatar tròn trong cột Bubble Stack ở MiniChatDock.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Button, Form, Modal } from 'react-bootstrap';
import ConversationAvatar from './ConversationAvatar.jsx';
import ErrorAlert from './ErrorAlert.jsx';
import Icon from './Icon.jsx';
import LoadingSpinner from './LoadingSpinner.jsx';
import MessageBubble from './MessageBubble.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { EMPTY_THREAD, useMessages } from '../context/MessagesContext.jsx';
import {
  MAX_MESSAGE_LENGTH,
  findLastOwnConfirmedId,
  findLastReadMessageId,
  getConversationDisplay,
} from '../lib/messages.js';
import { POST_IMAGE_ACCEPT, checkPostImageFile } from '../lib/postImage.js';
import '../styles/messages.css';

const NEAR_BOTTOM_PX = 96;

/**
 * @param {object} props
 * @param {string} props.conversationId
 */
export default function MiniChatWindow({ conversationId }) {
  const { user } = useAuth();
  const myId = user?.id ?? null;
  const {
    conversations,
    threads,
    typingByConv,
    replyingByConv,
    setReplyingTo,
    clearReplyingTo,
    reactToMessage,
    loadThread,
    loadOlderMessages,
    sendMessage,
    retryFailedMessage,
    removeFailedMessage,
    recallMessage,
    markConversationRead,
    minimizeMiniChat,
    touchMiniChat,
    closeMiniChat,
    acquireTyping,
    releaseTyping,
    emitTyping,
    subscribeIncomingMessage,
  } = useMessages();

  const thread = threads[conversationId] ?? EMPTY_THREAD;
  const summaryConv = useMemo(
    () => conversations.find((c) => c.id === conversationId) ?? null,
    [conversations, conversationId],
  );
  const conv = thread.conversation ?? summaryConv;
  const items = thread.items ?? [];
  const { isGroup, title: displayTitle } = getConversationDisplay(conv);
  const peer = conv?.peer ?? null;
  const unreadCount = summaryConv?.unread_count ?? 0;
  const peerTyping = Boolean(typingByConv[conversationId]);
  const replyingTo = replyingByConv[conversationId] ?? null;
  const canSend = Boolean(conv?.can_send);

  const [draft, setDraft] = useState('');
  const [selectedFile, setSelectedFile] = useState(null);
  const [sendError, setSendError] = useState('');
  const [showNewMsgBtn, setShowNewMsgBtn] = useState(false);
  const [highlightedMsgId, setHighlightedMsgId] = useState(null);
  const highlightTimerRef = useRef(null);

  const [recallTarget, setRecallTarget] = useState(null);
  const [recalling, setRecalling] = useState(false);
  const [recallError, setRecallError] = useState('');
  const [lightboxUrl, setLightboxUrl] = useState('');

  const scrollRef = useRef(null);
  const fileInputRef = useRef(null);
  const selectedFileRef = useRef(selectedFile);
  const nearBottomRef = useRef(true);
  const initialLoadedRef = useRef(false);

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

  // Tải tin nhắn khi khung mở lần đầu.
  useEffect(() => {
    if (!thread.conversation && !thread.loading && !initialLoadedRef.current) {
      initialLoadedRef.current = true;
      loadThread(conversationId).then(() => {
        requestAnimationFrame(() => scrollToBottom('auto'));
      }).catch(() => {});
      return;
    }
    if (!initialLoadedRef.current && thread.conversation) {
      initialLoadedRef.current = true;
      loadThread(conversationId, { silent: true }).catch(() => {});
    }
    const latest = items[items.length - 1];
    if (latest && unreadCount > 0) {
      markConversationRead(conversationId, latest.id);
    }
    requestAnimationFrame(() => scrollToBottom('auto'));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [conversationId]);

  // Chỉ đăng ký Broadcast typing khi khung đang mở.
  useEffect(() => {
    acquireTyping(conversationId);
    return () => releaseTyping(conversationId);
  }, [conversationId, acquireTyping, releaseTyping]);

  // Tự cuộn hoặc hiện nút "Tin nhắn mới ↓" khi có tin đến từ Context.
  useEffect(() => subscribeIncomingMessage((ev) => {
    if (ev.conversationId !== conversationId) return;
    if (nearBottomRef.current || ev.fromMe) {
      requestAnimationFrame(() => scrollToBottom('smooth'));
    } else {
      setShowNewMsgBtn(true);
    }
  }), [conversationId, subscribeIncomingMessage, scrollToBottom]);

  const handleLoadOlder = useCallback(async () => {
    const el = scrollRef.current;
    const prevHeight = el?.scrollHeight ?? 0;
    const prevTop = el?.scrollTop ?? 0;
    const res = await loadOlderMessages(conversationId);
    if (res?.loaded) {
      requestAnimationFrame(() => {
        if (scrollRef.current) {
          scrollRef.current.scrollTop = scrollRef.current.scrollHeight - prevHeight + prevTop;
        }
      });
    }
  }, [conversationId, loadOlderMessages]);

  const handleScroll = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    const near = isNearBottom();
    nearBottomRef.current = near;
    if (near) setShowNewMsgBtn(false);
    if (el.scrollTop < 48 && thread.hasMoreOlder && !thread.loadingOlder && !thread.loading) {
      handleLoadOlder();
    }
  }, [handleLoadOlder, isNearBottom, thread.hasMoreOlder, thread.loading, thread.loadingOlder]);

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
    if (!canSend) return;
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
    touchMiniChat(conversationId);

    const result = await sendMessage({
      convId: conversationId,
      content: text,
      fileObj: picked?.file ?? null,
      previewUrl: picked?.previewUrl ?? null,
      replyTo: replyingTo,
    });
    if (result?.forbidden) {
      setSendError(result.error?.message || 'Bạn không thể gửi tin nhắn trong hội thoại này');
    }
  };

  const handleConfirmRecall = async () => {
    if (!recallTarget || recalling) return;
    setRecalling(true);
    setRecallError('');
    try {
      await recallMessage(conversationId, recallTarget.id);
      setRecallTarget(null);
    } catch (err) {
      setRecallError(err?.message || 'Chưa thu hồi được tin nhắn');
    } finally {
      setRecalling(false);
    }
  };

  const lastReadMessageId = useMemo(
    () => findLastReadMessageId(
      items,
      myId,
      conv?.peer_last_read_at,
      conv?.peer_last_read_message_id,
    ),
    [items, myId, conv?.peer_last_read_at, conv?.peer_last_read_message_id],
  );

  const lastOwnConfirmedId = useMemo(
    () => findLastOwnConfirmedId(items, myId),
    [items, myId],
  );

  const participantMap = useMemo(() => {
    if (!isGroup || !Array.isArray(conv?.participants)) return null;
    return new Map(conv.participants.map((p) => [p.id, p]));
  }, [isGroup, conv?.participants]);

  return (
    <section
      className="mini-chat-win"
      aria-label={`Trò chuyện với ${displayTitle}`}
      onPointerDown={() => touchMiniChat(conversationId)}
      onFocus={() => {
        touchMiniChat(conversationId);
        const latest = items[items.length - 1];
        if (latest && unreadCount > 0) markConversationRead(conversationId, latest.id);
      }}
    >
      <header className="mini-chat-head">
        <Link
          to={!isGroup && peer ? `/u/${peer.id}` : `/messages/${conversationId}`}
          className="mini-chat-peer"
          title={!isGroup ? `Xem hồ sơ ${displayTitle}` : displayTitle}
        >
          <ConversationAvatar conversation={conv} size={30} />
          <span className="mini-chat-title-text">{displayTitle}</span>
        </Link>

        <div className="mini-chat-head-actions">
          <Link
            to={`/messages/${conversationId}`}
            className="mini-chat-head-btn"
            aria-label={`Mở rộng cuộc trò chuyện với ${displayTitle}`}
            title="Mở trang Tin nhắn"
          >
            <Icon name="expand" size={15} />
          </Link>
          <button
            type="button"
            className="mini-chat-head-btn"
            aria-label={`Thu gọn khung chat ${displayTitle} thành bong bóng`}
            title="Thu gọn (–)"
            onClick={() => minimizeMiniChat(conversationId)}
          >
            <Icon name="minimize" size={17} />
          </button>
          <button
            type="button"
            className="mini-chat-head-btn"
            aria-label={`Tắt hẳn khung chat ${displayTitle}`}
            title="Tắt (×)"
            onClick={() => closeMiniChat(conversationId)}
          >
            <Icon name="close" size={16} />
          </button>
        </div>
      </header>

      <div
        ref={scrollRef}
        className="mini-chat-body"
        onScroll={handleScroll}
        role="log"
        aria-live="polite"
        aria-relevant="additions"
      >
        {thread.loading && items.length === 0 ? (
          <div className="mini-chat-state">
            <LoadingSpinner inline label="Đang tải…" />
          </div>
        ) : thread.error && items.length === 0 ? (
          <div className="mini-chat-state">
            <ErrorAlert error={thread.error} className="mb-2 py-2 small" />
            <Button size="sm" variant="outline-primary" onClick={() => loadThread(conversationId)}>
              Thử lại
            </Button>
          </div>
        ) : (
          <>
            {thread.hasMoreOlder && (
              <div className="text-center mb-1">
                <Button
                  type="button"
                  size="sm"
                  variant="link"
                  className="p-0 small text-decoration-none"
                  disabled={thread.loadingOlder}
                  onClick={handleLoadOlder}
                >
                  {thread.loadingOlder ? 'Đang tải…' : 'Xem tin cũ hơn'}
                </Button>
              </div>
            )}

            {items.length === 0 && (
              <p className="text-body-secondary small text-center my-auto px-2">
                {canSend ? `Gửi lời chào tới ${displayTitle}.` : 'Chưa có tin nhắn nào.'}
              </p>
            )}

            {items.map((msg, idx) => (
              <MessageBubble
                key={msg.id || msg.client_msg_id}
                msg={msg}
                isMine={msg.sender_id === myId}
                myUserId={myId}
                peer={peer}
                participants={conv?.participants ?? null}
                isLastRead={Boolean(msg.id && msg.id === lastReadMessageId)}
                isLastOwnConfirmed={Boolean(msg.id && msg.id === lastOwnConfirmedId)}
                isLatest={idx === items.length - 1}
                uploadStage={thread.uploadStage}
                compact
                showSender={isGroup}
                sender={participantMap?.get(msg.sender_id) ?? msg.sender ?? null}
                canInteract={canSend}
                highlighted={Boolean(msg.id && msg.id === highlightedMsgId)}
                onReply={(m) => setReplyingTo(
                  conversationId,
                  m,
                  m.sender_id === myId
                    ? 'Bạn'
                    : (participantMap?.get(m.sender_id)?.full_name ?? displayTitle),
                )}
                onReact={(m, reactionType) => reactToMessage(conversationId, m.id, reactionType)}
                onJumpToMessage={jumpToMessage}
                onRecall={(m) => { setRecallError(''); setRecallTarget(m); }}
                onRetry={(m) => retryFailedMessage(conversationId, m)}
                onRemoveFailed={(m) => removeFailedMessage(conversationId, m)}
                onPreviewImage={setLightboxUrl}
              />
            ))}
          </>
        )}
      </div>

      {showNewMsgBtn && (
        <button
          type="button"
          className="mini-chat-new-btn"
          onClick={() => scrollToBottom('smooth')}
        >
          <span>Tin nhắn mới</span>
          <Icon name="arrowDown" size={13} />
        </button>
      )}

      {canSend && peerTyping && (
        <div className="dm-typing-row mini-chat-typing" role="status" aria-live="polite">
          <span className="dm-typing-dots" aria-hidden="true">
            <span /><span /><span />
          </span>
          <span>{displayTitle} đang nhập…</span>
        </div>
      )}

      {canSend && replyingTo && (
        <div className="dm-reply-bar is-compact" role="status">
          <div className="dm-reply-bar-content">
            <span className="dm-reply-bar-title">
              Trả lời <strong>{replyingTo.sender_name}</strong>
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
            onClick={() => clearReplyingTo(conversationId)}
          >
            <Icon name="close" size={14} />
          </button>
        </div>
      )}

      {conv && !canSend ? (
        <div className="mini-chat-readonly" role="status">
          <Icon name="lock" size={14} />
          <span>{conv.block_message || 'Hội thoại chỉ đọc'}</span>
        </div>
      ) : (
        <Form className="mini-chat-composer" onSubmit={handleSend} noValidate>
          {sendError && (
            <div className="small text-danger mb-1">{sendError}</div>
          )}

          {selectedFile && (
            <div className="dm-preview-wrap mb-1">
              <img src={selectedFile.previewUrl} alt="Ảnh sắp gửi" className="mini-chat-preview-img" />
              <button
                type="button"
                className="dm-preview-remove"
                aria-label="Bỏ ảnh đã chọn"
                onClick={clearSelectedFile}
              >
                <Icon name="close" size={12} />
              </button>
            </div>
          )}

          <div className="mini-chat-input-row">
            <input
              ref={fileInputRef}
              type="file"
              accept={POST_IMAGE_ACCEPT}
              className="visually-hidden"
              aria-label="Chọn ảnh đính kèm"
              onChange={handlePickFile}
            />
            <button
              type="button"
              className="mini-chat-tool-btn"
              aria-label="Đính kèm ảnh"
              title="Đính kèm ảnh (≤ 1 MB)"
              disabled={!canSend}
              onClick={() => fileInputRef.current?.click()}
            >
              <Icon name="image" size={18} />
            </button>

            <Form.Control
              as="textarea"
              rows={1}
              className="mini-chat-input"
              placeholder="Nhắn tin…"
              aria-label={`Nhập tin nhắn gửi ${displayTitle}`}
              maxLength={MAX_MESSAGE_LENGTH}
              disabled={!canSend}
              value={draft}
              onChange={(e) => {
                setDraft(e.target.value);
                if (sendError) setSendError('');
                if (e.target.value.trim()) emitTyping(conversationId);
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

            <button
              type="submit"
              className="mini-chat-tool-btn is-send"
              aria-label="Gửi tin nhắn"
              title="Gửi"
              disabled={!canSend || (!draft.trim() && !selectedFile)}
            >
              <Icon name="send" size={17} />
            </button>
          </div>
        </Form>
      )}

      <Modal show={Boolean(recallTarget)} onHide={() => !recalling && setRecallTarget(null)} centered>
        <Modal.Header closeButton={!recalling} closeLabel="Đóng">
          <Modal.Title className="h6">Thu hồi tin nhắn?</Modal.Title>
        </Modal.Header>
        <Modal.Body>
          <p className="small mb-2">Tin nhắn sẽ bị ẩn khỏi cả hai phía và ảnh đính kèm (nếu có) sẽ bị xóa.</p>
          <ErrorAlert error={recallError} onClose={() => setRecallError('')} className="mb-0" />
        </Modal.Body>
        <Modal.Footer>
          <Button type="button" size="sm" variant="outline-secondary" disabled={recalling} onClick={() => setRecallTarget(null)}>
            Hủy
          </Button>
          <Button type="button" size="sm" variant="danger" disabled={recalling} onClick={handleConfirmRecall}>
            {recalling ? <LoadingSpinner inline label="Đang thu hồi…" /> : 'Thu hồi'}
          </Button>
        </Modal.Footer>
      </Modal>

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
    </section>
  );
}
