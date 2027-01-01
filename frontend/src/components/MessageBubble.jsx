// Component bong bóng tin nhắn dùng chung cho trang /messages và MiniChatWindow (FR-SOC-09).
// Tái sử dụng nguyên bộ ReactionPicker & REACTIONS từ bài viết/bình luận.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import Avatar from './Avatar.jsx';
import Icon from './Icon.jsx';
import ReactionPicker, { REACTION_MAP, sortedReactionEntries } from './ReactionPicker.jsx';
import {
  RECALLED_TEXT,
  UNAVAILABLE_REPLY_TEXT,
  formatReactionDetails,
  parseMessageSegments,
} from '../lib/messages.js';
import { formatFullDateTime, formatRelativeTime } from '../lib/time.js';
import '../styles/social.css';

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

/**
 * @param {object} props
 * @param {object} props.msg
 * @param {boolean} props.isMine
 * @param {boolean} [props.isLastRead]
 * @param {boolean} [props.isLastOwnConfirmed]
 * @param {boolean} [props.isLatest] chỉ tin nhắn gần nhất mới hiện thời gian mặc định
 * @param {string} [props.uploadStage]
 * @param {boolean} [props.compact] thu gọn kích thước khi đặt trong MiniChatWindow
 * @param {boolean} [props.showSender] bật hiển thị avatar/tên người gửi (dùng cho chat nhóm)
 * @param {{ full_name?: string, avatar_url?: string } | null} [props.sender]
 * @param {string | null} [props.myUserId]
 * @param {{ id?: string, full_name?: string } | null} [props.peer]
 * @param {Array<{ id?: string, full_name?: string }> | null} [props.participants]
 * @param {boolean} [props.canInteract] cho phép thả cảm xúc / trả lời (chỉ khi hội thoại không bị khóa)
 * @param {boolean} [props.highlighted] làm sáng nhẹ khi nhảy từ trích dẫn Reply
 * @param {(msg: object) => void} [props.onReply]
 * @param {(msg: object, reactionType: string | null) => void} [props.onReact]
 * @param {(targetId: string) => void} [props.onJumpToMessage]
 * @param {(msg: object) => void} [props.onRecall]
 * @param {(msg: object) => void} [props.onRetry]
 * @param {(msg: object) => void} [props.onRemoveFailed]
 * @param {(url: string) => void} [props.onPreviewImage]
 */
export default function MessageBubble({
  msg,
  isMine,
  isLastRead = false,
  isLastOwnConfirmed = false,
  isLatest = false,
  uploadStage = '',
  compact = false,
  showSender = false,
  sender = null,
  myUserId = null,
  peer = null,
  participants = null,
  canInteract = true,
  highlighted = false,
  onReply,
  onReact,
  onJumpToMessage,
  onRecall,
  onRetry,
  onRemoveFailed,
  onPreviewImage,
}) {
  const isFailed = msg.local_status === 'failed';
  const isSending = msg.local_status === 'sending';
  const isConfirmedActive = Boolean(msg.id && !msg.is_recalled && !isSending && !isFailed);
  const showSeen = isMine && msg.id && isLastRead;
  const showSent = isMine && !showSeen && !isFailed && !isSending && isLastOwnConfirmed;
  const showMetaRow = isLatest || isSending || isFailed || showSent || showSeen;
  const fullTime = formatFullDateTime(msg.created_at);

  const reactionEntries = useMemo(
    () => (msg.is_recalled ? [] : sortedReactionEntries(msg.reaction_counts)),
    [msg.is_recalled, msg.reaction_counts],
  );
  const reactionDetails = useMemo(
    () => (msg.is_recalled ? [] : formatReactionDetails(msg, { myUserId, peer, participants })),
    [msg, myUserId, peer, participants],
  );
  const totalReactions = msg.reaction_count ?? reactionEntries.reduce((s, r) => s + r.count, 0);

  const [rxHover, setRxHover] = useState(false);
  const [rxPinned, setRxPinned] = useState(false);
  const [rxTooltipStyle, setRxTooltipStyle] = useState(null);
  const rxBtnRef = useRef(null);
  const rxWrapRef = useRef(null);
  const showRxPopover = rxHover || rxPinned;

  useLayoutEffect(() => {
    if (!showRxPopover || !rxBtnRef.current || reactionDetails.length === 0) {
      setRxTooltipStyle(null);
      return undefined;
    }

    const TOOLTIP_EST_WIDTH = 180;
    const TOOLTIP_EST_HEIGHT = 28 + reactionDetails.length * 22;
    const PAD = 6;

    const updatePos = () => {
      const btn = rxBtnRef.current;
      if (!btn) return;
      const rect = btn.getBoundingClientRect();
      const scroller = btn.closest('.mini-chat-body, .dm-messages-scroll');
      const bounds = scroller
        ? scroller.getBoundingClientRect()
        : { left: 0, right: window.innerWidth, top: 0, bottom: window.innerHeight };

      const desiredLeft = isMine
        ? rect.right - TOOLTIP_EST_WIDTH
        : rect.left;
      const minLeft = bounds.left + PAD;
      const maxLeft = Math.max(minLeft, bounds.right - TOOLTIP_EST_WIDTH - PAD);
      const clampedLeft = Math.min(Math.max(desiredLeft, minLeft), maxLeft);

      const shouldFlip = rect.top - TOOLTIP_EST_HEIGHT - 6 < bounds.top + PAD;
      setRxTooltipStyle(
        shouldFlip
          ? { position: 'fixed', left: `${Math.round(clampedLeft)}px`, top: `${Math.round(rect.bottom + 6)}px`, bottom: 'auto' }
          : { position: 'fixed', left: `${Math.round(clampedLeft)}px`, bottom: `${Math.round(window.innerHeight - rect.top + 6)}px`, top: 'auto' },
      );
    };

    updatePos();
    const scroller = rxBtnRef.current.closest('.mini-chat-body, .dm-messages-scroll');
    const hide = () => {
      setRxHover(false);
      setRxPinned(false);
    };
    scroller?.addEventListener('scroll', hide, { passive: true });
    window.addEventListener('resize', hide);
    return () => {
      scroller?.removeEventListener('scroll', hide);
      window.removeEventListener('resize', hide);
    };
  }, [showRxPopover, reactionDetails.length, isMine]);

  useEffect(() => {
    if (!rxPinned) return undefined;
    const onPointerDown = (e) => {
      if (rxWrapRef.current && !rxWrapRef.current.contains(e.target)) {
        setRxPinned(false);
        setRxHover(false);
      }
    };
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        setRxPinned(false);
        setRxHover(false);
      }
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [rxPinned]);

  const reactionSummaryLabel = useMemo(() => {
    if (totalReactions <= 0) return '';
    const detailText = reactionDetails
      .map((item) => `${item.name} (${REACTION_MAP[item.reaction]?.label || item.reaction})`)
      .join(', ');
    return detailText ? `${totalReactions} cảm xúc: ${detailText}` : `${totalReactions} cảm xúc`;
  }, [totalReactions, reactionDetails]);

  const replyTo = !msg.is_recalled ? msg.reply_to : null;

  return (
    <div
      data-msg-id={msg.id || undefined}
      className={[
        'dm-msg-row',
        isMine ? 'is-mine' : 'is-peer',
        compact ? 'is-compact' : '',
        highlighted ? 'is-highlighted' : '',
      ].filter(Boolean).join(' ')}
    >
      {showSender && !isMine && sender && (
        <div className="dm-msg-sender">
          <Avatar src={sender.avatar_url} name={sender.full_name || 'Thành viên'} size={18} decorative />
          <span className="dm-msg-sender-name">{sender.full_name || 'Sinh viên'}</span>
        </div>
      )}

      {replyTo && (
        replyTo.is_available ? (
          <button
            type="button"
            className="dm-reply-quote"
            onClick={() => onJumpToMessage?.(replyTo.id)}
            title="Nhấn để xem tin nhắn gốc"
          >
            <span className="dm-reply-quote-author">{replyTo.sender_name || 'Sinh viên'}</span>
            <span className="dm-reply-quote-text">{replyTo.content_excerpt || (replyTo.type === 'image' ? '[Hình ảnh]' : '')}</span>
          </button>
        ) : (
          <div className="dm-reply-quote is-unavailable" aria-label={UNAVAILABLE_REPLY_TEXT}>
            <span className="dm-reply-quote-text">{replyTo.fallback || UNAVAILABLE_REPLY_TEXT}</span>
          </div>
        )
      )}

      <div className="dm-msg-line">
        <div
          className={`dm-bubble${msg.is_recalled ? ' is-recalled' : ''}${isFailed ? ' is-failed' : ''}`}
          title={fullTime}
        >
          {msg.is_recalled ? (
            RECALLED_TEXT
          ) : (
            <>
              {msg.image_url && (
                <button
                  type="button"
                  className="dm-bubble-image-btn"
                  onClick={() => onPreviewImage?.(msg.image_url)}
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

        {isConfirmedActive && (
          <div className="dm-msg-actions">
            {canInteract && onReact && (
              <ReactionPicker
                variant="message"
                align={isMine ? 'right' : 'left'}
                myReaction={msg.my_reaction ?? null}
                onSelect={(type) => onReact(msg, type)}
              />
            )}

            {canInteract && onReply && (
              <button
                type="button"
                className="dm-action-icon-btn"
                title="Trả lời tin nhắn"
                aria-label="Trả lời tin nhắn"
                onClick={() => onReply(msg)}
              >
                <Icon name="reply" size={14} />
              </button>
            )}

            {isMine && onRecall && (
              <button
                type="button"
                className="dm-action-icon-btn is-danger"
                title="Thu hồi tin nhắn"
                aria-label="Thu hồi tin nhắn"
                onClick={() => onRecall(msg)}
              >
                <Icon name="undo" size={14} />
              </button>
            )}
          </div>
        )}

        <time className="dm-hover-time" dateTime={msg.created_at} aria-hidden="true">
          {fullTime}
        </time>
      </div>

      {reactionEntries.length > 0 && (
        <div className="dm-reactions-bar" role="group" aria-label="Cảm xúc tin nhắn">
          <div
            ref={rxWrapRef}
            className="dm-reaction-summary-wrap"
            onMouseEnter={() => setRxHover(true)}
            onMouseLeave={() => setRxHover(false)}
            onFocus={() => setRxHover(true)}
            onBlur={(e) => {
              if (!rxWrapRef.current?.contains(e.relatedTarget)) {
                setRxHover(false);
              }
            }}
          >
            <button
              ref={rxBtnRef}
              type="button"
              className={`dm-reaction-summary-pill${msg.my_reaction ? ' is-mine' : ''}`}
              aria-expanded={rxPinned}
              aria-label={reactionSummaryLabel}
              onClick={() => setRxPinned((v) => !v)}
            >
              <span className="dm-reaction-emoji-stack" aria-hidden="true">
                {reactionEntries.slice(0, 3).map((r) => (
                  <span key={r.type}>{r.emoji}</span>
                ))}
              </span>
              {totalReactions > 1 && (
                <span className="dm-reaction-pill-count">{totalReactions}</span>
              )}
            </button>

            {showRxPopover && reactionDetails.length > 0 && rxTooltipStyle && (
              <div
                className={`dm-reaction-tooltip${rxPinned ? ' is-interactive' : ''}`}
                role={rxPinned ? 'dialog' : 'tooltip'}
                aria-label="Chi tiết cảm xúc"
                style={rxTooltipStyle}
              >
                {reactionDetails.map((item) => {
                  const emoji = REACTION_MAP[item.reaction]?.emoji || '';
                  if (item.isMe && canInteract && onReact && rxPinned) {
                    return (
                      <button
                        key={`${item.userId}-${item.reaction}`}
                        type="button"
                        className="dm-reaction-tooltip-row is-removable"
                        onClick={() => {
                          setRxPinned(false);
                          setRxHover(false);
                          onReact(msg, null);
                        }}
                      >
                        <span className="dm-reaction-tooltip-emoji" aria-hidden="true">{emoji}</span>
                        <span className="dm-reaction-tooltip-name">{item.name}</span>
                        <span className="dm-reaction-tooltip-remove">Gỡ</span>
                      </button>
                    );
                  }
                  return (
                    <div key={`${item.userId}-${item.reaction}`} className="dm-reaction-tooltip-row">
                      <span className="dm-reaction-tooltip-emoji" aria-hidden="true">{emoji}</span>
                      <span className="dm-reaction-tooltip-name">{item.name}</span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {showMetaRow && (
        <div className="dm-msg-meta">
          {isLatest && (
            <time dateTime={msg.created_at} title={fullTime}>
              {formatRelativeTime(msg.created_at)}
            </time>
          )}
          {isSending && <span>{isLatest ? '· ' : ''}{uploadStage || 'Đang gửi…'}</span>}
          {isFailed && (
            <>
              <span className="dm-status-failed">{isLatest ? '· ' : ''}Gửi thất bại</span>
              {onRetry && (
                <button type="button" className="dm-inline-action" onClick={() => onRetry(msg)}>
                  Thử lại
                </button>
              )}
              {onRemoveFailed && (
                <button type="button" className="dm-inline-action is-danger" onClick={() => onRemoveFailed(msg)}>
                  Xóa
                </button>
              )}
            </>
          )}
          {showSent && <span>{isLatest ? '· ' : ''}Đã gửi</span>}
          {showSeen && <span className="dm-status-seen">{isLatest ? '· ' : ''}Đã xem</span>}
        </div>
      )}
    </div>
  );
}
