// Dock chứa các khung Mini Chat đang mở & cột Bubble Stack (avatar tròn xếp dọc) ở mép phải (FR-SOC-09).
// Luôn gắn trong Layout khi đã đăng nhập; ẩn trên điện thoại nhỏ (< 576px) và trang /messages nhưng giữ nguyên state.
import { useEffect, useMemo, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { Dropdown, OverlayTrigger, Tooltip } from 'react-bootstrap';
import ConversationAvatar from './ConversationAvatar.jsx';
import Icon from './Icon.jsx';
import MiniChatWindow from './MiniChatWindow.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { useMessages } from '../context/MessagesContext.jsx';
import {
  MAX_VISIBLE_BUBBLES,
  conversationPreview,
  getConversationDisplay,
  getMaxMiniWindows,
  partitionMiniWindows,
} from '../lib/messages.js';
import '../styles/mini-chat.css';

function useMedia(query) {
  const [matches, setMatches] = useState(() => (
    typeof window !== 'undefined' ? window.matchMedia(query).matches : false
  ));
  useEffect(() => {
    const mq = window.matchMedia(query);
    const onChange = () => setMatches(mq.matches);
    onChange();
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, [query]);
  return matches;
}

export default function MiniChatDock() {
  const { user } = useAuth();
  const { pathname } = useLocation();
  const {
    conversations,
    threads,
    openWindows,
    openMiniChat,
    closeMiniChat,
    clampWindowsToViewport,
  } = useMessages();
  const [overflowOpen, setOverflowOpen] = useState(false);

  const canShow = useMedia('(min-width: 576px)');
  const isLg = useMedia('(min-width: 992px)');
  const isXl = useMedia('(min-width: 1200px)');

  const maxExpanded = isXl ? 3 : isLg ? 2 : canShow ? 1 : getMaxMiniWindows(0);

  useEffect(() => {
    if (maxExpanded <= 0) return;
    clampWindowsToViewport(maxExpanded);
  }, [maxExpanded, clampWindowsToViewport]);

  const convLookup = useMemo(() => {
    const map = new Map();
    for (const c of conversations) map.set(c.id, c);
    return map;
  }, [conversations]);

  const getConv = (conversationId) => (
    threads[conversationId]?.conversation ?? convLookup.get(conversationId) ?? null
  );

  const getUnread = (conversationId) => convLookup.get(conversationId)?.unread_count ?? 0;

  const { expanded, visibleBubbles, overflowBubbles } = useMemo(
    () => partitionMiniWindows(openWindows, MAX_VISIBLE_BUBBLES),
    [openWindows],
  );

  const overflowUnreadTotal = useMemo(
    () => overflowBubbles.reduce((sum, w) => sum + getUnread(w.conversationId), 0),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [overflowBubbles, convLookup],
  );

  // Ẩn trên trang Chat chính hoặc điện thoại (< 576px); state openWindows vẫn giữ nguyên trong MessagesContext.
  if (maxExpanded <= 0 || pathname.startsWith('/messages') || openWindows.length === 0) {
    return null;
  }

  return (
    <>
      {expanded.length > 0 && (
        <div className="mini-chat-dock" aria-label="Cửa sổ trò chuyện nhanh">
          {expanded.slice(-maxExpanded).map((win) => (
            <MiniChatWindow key={win.conversationId} conversationId={win.conversationId} />
          ))}
        </div>
      )}

      {(visibleBubbles.length > 0 || overflowBubbles.length > 0) && (
        <div className="mini-chat-bubbles" aria-label="Bong bóng trò chuyện thu gọn">
          {overflowBubbles.length > 0 && (
            <Dropdown
              drop="start"
              align="end"
              show={overflowOpen}
              onToggle={setOverflowOpen}
            >
              <Dropdown.Toggle
                as="button"
                type="button"
                bsPrefix="mini-chat-overflow-btn"
                id="mini-chat-overflow-toggle"
                aria-label={`Xem thêm ${overflowBubbles.length} cuộc trò chuyện đã thu gọn`}
                title={`${overflowBubbles.length} cuộc trò chuyện khác`}
              >
                <span>+{overflowBubbles.length}</span>
                {overflowUnreadTotal > 0 && (
                  <span className="mini-chat-bubble-unread" aria-hidden="true">
                    {overflowUnreadTotal > 99 ? '99+' : overflowUnreadTotal}
                  </span>
                )}
              </Dropdown.Toggle>

              <Dropdown.Menu className="mini-chat-overflow-menu">
                <div className="mini-chat-menu-head">
                  <span className="fw-bold small">Đang thu gọn ({overflowBubbles.length})</span>
                </div>
                <div className="mini-chat-menu-list">
                  {overflowBubbles.map((win) => {
                    const conv = getConv(win.conversationId);
                    const { title } = getConversationDisplay(conv);
                    const unread = getUnread(win.conversationId);
                    const summary = convLookup.get(win.conversationId);
                    return (
                      <div key={win.conversationId} className="mini-chat-overflow-row">
                        <button
                          type="button"
                          className={`mini-chat-menu-item${unread > 0 ? ' is-unread' : ''}`}
                          onClick={() => {
                            setOverflowOpen(false);
                            openMiniChat(win.conversationId);
                          }}
                        >
                          <ConversationAvatar conversation={conv} size={34} />
                          <div className="mini-chat-menu-body">
                            <div className="mini-chat-menu-name">{title}</div>
                            <div className="mini-chat-menu-preview">
                              {conversationPreview(summary, user?.id)}
                            </div>
                          </div>
                          {unread > 0 && (
                            <span className="dm-unread-pill" aria-label={`${unread} tin chưa đọc`}>
                              {unread > 99 ? '99+' : unread}
                            </span>
                          )}
                        </button>
                        <button
                          type="button"
                          className="mini-chat-head-btn"
                          aria-label={`Đóng hẳn cuộc trò chuyện ${title}`}
                          title="Tắt"
                          onClick={() => closeMiniChat(win.conversationId)}
                        >
                          <Icon name="close" size={14} />
                        </button>
                      </div>
                    );
                  })}
                </div>
              </Dropdown.Menu>
            </Dropdown>
          )}

          {visibleBubbles.map((win) => {
            const conv = getConv(win.conversationId);
            const { title } = getConversationDisplay(conv);
            const unread = getUnread(win.conversationId);
            const summary = convLookup.get(win.conversationId);
            const preview = summary ? conversationPreview(summary, user?.id) : '';
            return (
              <div key={win.conversationId} className="mini-chat-bubble-wrap">
                <OverlayTrigger
                  placement="left"
                  delay={{ show: 120, hide: 0 }}
                  overlay={(
                    <Tooltip id={`dm-bubble-tip-${win.conversationId}`}>
                      <div className="fw-semibold">{title}</div>
                      {preview && <div className="small opacity-75 text-truncate" style={{ maxWidth: 180 }}>{preview}</div>}
                    </Tooltip>
                  )}
                >
                  <button
                    type="button"
                    className="mini-chat-bubble-btn"
                    onClick={() => openMiniChat(win.conversationId)}
                    aria-label={unread > 0
                      ? `Mở trò chuyện với ${title} (${unread} tin chưa đọc)`
                      : `Mở trò chuyện với ${title}`}
                  >
                    <ConversationAvatar conversation={conv} size={44} />
                    {unread > 0 && (
                      <span className="mini-chat-bubble-unread" aria-hidden="true">
                        {unread > 99 ? '99+' : unread}
                      </span>
                    )}
                  </button>
                </OverlayTrigger>

                <button
                  type="button"
                  className="mini-chat-bubble-close"
                  aria-label={`Tắt bong bóng chat ${title}`}
                  title="Tắt"
                  onClick={() => closeMiniChat(win.conversationId)}
                >
                  <Icon name="close" size={11} />
                </button>
              </div>
            );
          })}
        </div>
      )}
    </>
  );
}
