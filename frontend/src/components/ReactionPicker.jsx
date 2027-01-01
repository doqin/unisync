// Bộ chọn 6 cảm xúc cho bài đăng và bình luận (hover/click) — phụ trách: Đức Huy (dhuyy-06).
import { useEffect, useLayoutEffect, useRef, useState } from 'react';

export const REACTIONS = [
  { type: 'like', emoji: '👍', label: 'Thích', colorClass: 'is-like', barColor: '#3b82f6' },
  { type: 'love', emoji: '❤️', label: 'Yêu thích', colorClass: 'is-love', barColor: '#f43f5e' },
  { type: 'haha', emoji: '😂', label: 'Haha', colorClass: 'is-haha', barColor: '#f59e0b' },
  { type: 'wow', emoji: '😮', label: 'Wow', colorClass: 'is-wow', barColor: '#eab308' },
  { type: 'sad', emoji: '😢', label: 'Buồn', colorClass: 'is-sad', barColor: '#06b6d4' },
  { type: 'angry', emoji: '😡', label: 'Phẫn nộ', colorClass: 'is-angry', barColor: '#ef4444' },
];

export const REACTION_MAP = Object.fromEntries(REACTIONS.map((r) => [r.type, r]));

/** Sắp xếp các loại cảm xúc có số lượng > 0 theo thứ tự phổ biến giảm dần. */
export function sortedReactionEntries(reactionCounts = {}) {
  return Object.entries(reactionCounts ?? {})
    .filter(([, count]) => count > 0)
    .sort((a, b) => b[1] - a[1])
    .map(([type, count]) => (REACTION_MAP[type] ? { ...REACTION_MAP[type], count } : null))
    .filter(Boolean);
}

/** Lấy tối đa 3 emoji phổ biến nhất để hiện tóm tắt. */
export function topReactionEmojis(reactionCounts = {}) {
  return sortedReactionEntries(reactionCounts).slice(0, 3).map((r) => r.emoji);
}

/**
 * Nút chọn 6 cảm xúc kèm thanh nổi khi rê chuột / mở.
 * - `variant="comment"`: icon nhỏ gọn ở bình luận.
 * - `variant="post"`: nút hành động của bài đăng (bấm nhanh thả `'love'`, hover chọn 6 cảm xúc).
 * - `variant="message"`: icon nhỏ gọn trong chat/Mini Chat; hỗ trợ `align="left" | "right"` để không tràn viền.
 */
export default function ReactionPicker({
  variant = 'comment',
  align = 'left',
  myReaction,
  busy = false,
  isOpen: controlledOpen,
  onOpen,
  onClose,
  onToggleOpen,
  onSelect,
}) {
  const [internalOpen, setInternalOpen] = useState(false);
  const [fixedStyle, setFixedStyle] = useState(null);
  const [flipDown, setFlipDown] = useState(false);
  const closeTimerRef = useRef(null);
  const triggerRef = useRef(null);
  const isControlled = controlledOpen !== undefined;
  const isOpen = isControlled ? controlledOpen : internalOpen;

  useEffect(() => () => clearTimeout(closeTimerRef.current), []);

  const isPost = variant === 'post';
  const isMessage = variant === 'message';

  const openTray = () => {
    clearTimeout(closeTimerRef.current);
    if (isControlled) onOpen?.();
    else setInternalOpen(true);
  };

  const closeTray = () => {
    clearTimeout(closeTimerRef.current);
    if (isControlled) onClose?.();
    else setInternalOpen(false);
  };

  const scheduleClose = () => {
    clearTimeout(closeTimerRef.current);
    closeTimerRef.current = setTimeout(closeTray, 120);
  };

  // Riêng trong Chat / Mini Chat: định vị fixed và kẹp trong khung chat để không bị cắt bởi overflow.
  useLayoutEffect(() => {
    if (!isMessage || !isOpen || !triggerRef.current) {
      setFixedStyle(null);
      setFlipDown(false);
      return undefined;
    }

    const TRAY_WIDTH = 176;
    const TRAY_HEIGHT = 44;
    const PAD = 6;

    const updatePos = () => {
      const btn = triggerRef.current;
      if (!btn) return;
      const rect = btn.getBoundingClientRect();
      const scroller = btn.closest('.mini-chat-body, .dm-messages-scroll');
      const bounds = scroller
        ? scroller.getBoundingClientRect()
        : { left: 0, right: window.innerWidth, top: 0, bottom: window.innerHeight };

      const desiredLeft = align === 'right'
        ? rect.right - TRAY_WIDTH
        : rect.left;
      const minLeft = bounds.left + PAD;
      const maxLeft = Math.max(minLeft, bounds.right - TRAY_WIDTH - PAD);
      const clampedLeft = Math.min(Math.max(desiredLeft, minLeft), maxLeft);

      const shouldFlip = rect.top - TRAY_HEIGHT < bounds.top + PAD;
      setFlipDown(shouldFlip);
      setFixedStyle(
        shouldFlip
          ? { position: 'fixed', left: `${Math.round(clampedLeft)}px`, top: `${Math.round(rect.bottom)}px`, bottom: 'auto', right: 'auto' }
          : { position: 'fixed', left: `${Math.round(clampedLeft)}px`, bottom: `${Math.round(window.innerHeight - rect.top)}px`, top: 'auto', right: 'auto' },
      );
    };

    updatePos();
    const scroller = triggerRef.current.closest('.mini-chat-body, .dm-messages-scroll');
    const onScrollOrResize = () => closeTray();
    scroller?.addEventListener('scroll', onScrollOrResize, { passive: true });
    window.addEventListener('resize', onScrollOrResize);
    return () => {
      scroller?.removeEventListener('scroll', onScrollOrResize);
      window.removeEventListener('resize', onScrollOrResize);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isMessage, isOpen, align]);

  const handleMainClick = () => {
    if (variant === 'post') {
      closeTray();
      onSelect(myReaction ? null : 'love');
      return;
    }
    if (myReaction) {
      closeTray();
      onSelect(null);
    } else if (isControlled) {
      onToggleOpen?.();
    } else {
      setInternalOpen((v) => !v);
    }
  };

  const active = myReaction ? REACTION_MAP[myReaction] : null;
  const wrapClass = [
    'soc-react-wrap',
    isMessage ? 'soc-react-wrap--message' : '',
    align === 'right' ? 'soc-react-align-right' : '',
    isOpen ? 'is-open' : '',
  ].filter(Boolean).join(' ');

  return (
    <div
      className={wrapClass}
      onMouseEnter={openTray}
      onMouseLeave={scheduleClose}
    >
      {isOpen && (
        <div
          className={`soc-react-tray-bridge${isMessage && fixedStyle ? ' is-fixed' : ''}${flipDown ? ' is-flip-down' : ''}`}
          style={isMessage && fixedStyle ? fixedStyle : undefined}
        >
          <div
            className="soc-react-tray"
            role="group"
            aria-label={
              isPost
                ? 'Chọn cảm xúc cho bài đăng'
                : isMessage
                  ? 'Chọn cảm xúc cho tin nhắn'
                  : 'Chọn cảm xúc cho bình luận'
            }
          >
            {REACTIONS.map((r) => (
              <button
                key={r.type}
                type="button"
                className={`soc-react-choice${myReaction === r.type ? ' is-selected' : ''}`}
                onClick={() => {
                  closeTray();
                  onSelect(isMessage && myReaction === r.type ? null : r.type);
                }}
                aria-label={r.label}
                title={r.label}
              >
                {r.emoji}
              </button>
            ))}
          </div>
        </div>
      )}

      {isPost ? (
        <button
          type="button"
          className={`soc-action-btn soc-post-react-btn${active ? ` is-reacted ${active.colorClass}` : ''}`}
          disabled={busy}
          aria-pressed={Boolean(active)}
          aria-expanded={isOpen}
          aria-label={active ? `Đã thả ${active.label} (bấm để bỏ)` : 'Thích bài đăng'}
          title={active ? `${active.label} (bấm để bỏ)` : 'Thích'}
          onClick={handleMainClick}
        >
          {active ? (
            <>
              <span className="soc-react-active-emoji" aria-hidden="true">{active.emoji}</span>
              <span>{active.label}</span>
            </>
          ) : (
            <>
              <svg
                width="20"
                height="20"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
                focusable="false"
                className="soc-action-heart"
              >
                <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z" />
              </svg>
              <span>Thích</span>
            </>
          )}
        </button>
      ) : (
        <button
          ref={triggerRef}
          type="button"
          className={`soc-react-icon-btn${isMessage ? ' soc-react-icon-btn--message' : ''}${active ? ` is-reacted ${active.colorClass}` : ''}`}
          disabled={busy}
          aria-label={
            active
              ? `Đã thả ${active.label} (bấm để bỏ)`
              : isMessage
                ? 'Thả cảm xúc cho tin nhắn'
                : 'Thả cảm xúc cho bình luận'
          }
          aria-expanded={isOpen}
          title={active ? `${active.label} (bấm để bỏ)` : 'Thả cảm xúc'}
          onClick={handleMainClick}
        >
          {active ? (
            <span className="soc-react-active-emoji" aria-hidden="true">{active.emoji}</span>
          ) : (
            <svg
              width="15"
              height="15"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
              focusable="false"
            >
              <circle cx="12" cy="12" r="10" />
              <path d="M8 14s1.5 2 4 2 4-2 4-2" />
              <line x1="9" y1="9" x2="9.01" y2="9" />
              <line x1="15" y1="9" x2="15.01" y2="9" />
            </svg>
          )}
        </button>
      )}
    </div>
  );
}
