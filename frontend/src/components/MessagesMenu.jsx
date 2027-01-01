// Nút Tin nhắn trên thanh điều hướng trên:
// - Điện thoại (< 576px) hoặc khi đang ở /messages: đi thẳng sang /messages.
// - Màn hình >= 576px (kể cả khi chia đôi cửa sổ) ngoài /messages: mở menu chọn nhanh hội thoại để bật Mini Chat.
import { useEffect, useState } from 'react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import { Dropdown, Nav } from 'react-bootstrap';
import Avatar from './Avatar.jsx';
import Icon from './Icon.jsx';
import LoadingSpinner from './LoadingSpinner.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { useMessages } from '../context/MessagesContext.jsx';
import { conversationPreview } from '../lib/messages.js';
import { formatRelativeTime } from '../lib/time.js';
import '../styles/messages.css';
import '../styles/mini-chat.css';

function useCanMiniChat() {
  const [ok, setOk] = useState(() => (
    typeof window !== 'undefined' ? window.matchMedia('(min-width: 576px)').matches : true
  ));
  useEffect(() => {
    const mq = window.matchMedia('(min-width: 576px)');
    const onChange = () => setOk(mq.matches);
    onChange();
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);
  return ok;
}

export default function MessagesMenu() {
  const { user } = useAuth();
  const { pathname } = useLocation();
  const canMiniChat = useCanMiniChat();
  const {
    conversations,
    convLoading,
    unreadConversations,
    soundEnabled,
    toggleSound,
    openMiniChat,
    loadConversations,
  } = useMessages();
  const [open, setOpen] = useState(false);

  const label = unreadConversations > 0
    ? `Tin nhắn (${unreadConversations} hội thoại chưa đọc)`
    : 'Tin nhắn';

  const iconContent = (
    <>
      <span className="nav-icon-wrap">
        <Icon name="message" />
        {unreadConversations > 0 && (
          <span className="nav-icon-badge" aria-hidden="true">
            {unreadConversations > 99 ? '99+' : unreadConversations}
          </span>
        )}
      </span>
      <span className="nav-label">{label}</span>
    </>
  );

  // Điện thoại nhỏ (< 576px) hoặc đang ở chính trang /messages → link điều hướng thông thường.
  if (!canMiniChat || pathname.startsWith('/messages')) {
    return (
      <Nav.Link as={NavLink} to="/messages" className="nav-icon-link">
        {iconContent}
      </Nav.Link>
    );
  }

  return (
    <Dropdown
      align="end"
      show={open}
      onToggle={(next) => {
        setOpen(next);
        if (next) loadConversations('', { silent: conversations.length > 0 });
      }}
    >
      <Dropdown.Toggle
        as="button"
        type="button"
        bsPrefix="nav-link nav-icon-link border-0 bg-transparent"
        id="nav-messages-menu"
        aria-label={label}
        title="Tin nhắn"
      >
        {iconContent}
      </Dropdown.Toggle>

      <Dropdown.Menu className="mini-chat-menu">
        <div className="mini-chat-menu-head">
          <span className="fw-bold">Tin nhắn</span>
          <div className="d-flex align-items-center gap-2">
            <button
              type="button"
              className="mini-chat-head-btn"
              onClick={toggleSound}
              aria-label={soundEnabled ? 'Tắt âm báo tin nhắn' : 'Bật âm báo tin nhắn'}
              aria-pressed={soundEnabled}
              title={soundEnabled ? 'Đang bật âm báo (bấm để tắt)' : 'Đang tắt âm báo (bấm để bật)'}
            >
              <Icon name={soundEnabled ? 'volume' : 'volumeOff'} size={16} />
            </button>
            <Link to="/messages" className="small text-decoration-none" onClick={() => setOpen(false)}>
              Xem tất cả
            </Link>
          </div>
        </div>

        <div className="mini-chat-menu-list">
          {convLoading && conversations.length === 0 ? (
            <div className="text-center py-3">
              <LoadingSpinner inline label="Đang tải…" />
            </div>
          ) : conversations.length === 0 ? (
            <p className="small text-body-secondary text-center py-3 px-3 mb-0">
              Chưa có cuộc trò chuyện nào.
            </p>
          ) : (
            conversations.slice(0, 6).map((conv) => {
              const name = conv.peer?.full_name || 'Sinh viên';
              const isUnread = (conv.unread_count ?? 0) > 0;
              return (
                <button
                  key={conv.id}
                  type="button"
                  className={`mini-chat-menu-item${isUnread ? ' is-unread' : ''}`}
                  onClick={() => {
                    setOpen(false);
                    openMiniChat(conv.id);
                  }}
                >
                  <Avatar src={conv.peer?.avatar_url} name={name} size={38} decorative />
                  <div className="mini-chat-menu-body">
                    <div className="d-flex justify-content-between align-items-baseline gap-2">
                      <span className="mini-chat-menu-name">{name}</span>
                      {conv.last_message_at && (
                        <time className="mini-chat-menu-time" dateTime={conv.last_message_at}>
                          {formatRelativeTime(conv.last_message_at)}
                        </time>
                      )}
                    </div>
                    <div className="d-flex justify-content-between align-items-center gap-2">
                      <span className="mini-chat-menu-preview">
                        {conversationPreview(conv, user?.id)}
                      </span>
                      {isUnread && (
                        <span className="dm-unread-pill" aria-label={`${conv.unread_count} tin chưa đọc`}>
                          {conv.unread_count > 99 ? '99+' : conv.unread_count}
                        </span>
                      )}
                    </div>
                  </div>
                </button>
              );
            })
          )}
        </div>

        <div className="mini-chat-menu-foot">
          <Link to="/messages" className="btn btn-sm btn-outline-primary w-100" onClick={() => setOpen(false)}>
            Mở trang Tin nhắn
          </Link>
        </div>
      </Dropdown.Menu>
    </Dropdown>
  );
}
