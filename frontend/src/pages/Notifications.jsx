// Trang Thông báo trong ứng dụng /notifications (FR-SOC-07, FR-TEAM-08) – phụ trách: Đức Huy (dhuyy-06).
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Button, Card, Container, ListGroup } from 'react-bootstrap';
import Avatar from '../components/Avatar.jsx';
import EmptyState from '../components/EmptyState.jsx';
import ErrorAlert from '../components/ErrorAlert.jsx';
import Icon from '../components/Icon.jsx';
import LoadMore from '../components/LoadMore.jsx';
import LoadingSpinner from '../components/LoadingSpinner.jsx';
import { api } from '../lib/api.js';
import { errorMessage } from '../lib/errors.js';
import {
  describeNotification,
  notificationBadgeMeta,
  notificationTarget,
  setUnreadCount as syncUnreadCount,
} from '../lib/notifications.js';
import { formatFullDateTime, formatRelativeTime } from '../lib/time.js';
import '../styles/social.css';

const PAGE_SIZE = 20;
const SKELETON_ROWS = 5;
const TOAST_MS = 2800;

function NotificationsSkeleton() {
  return (
    <div role="status">
      <span className="visually-hidden">Đang tải thông báo…</span>
      <Card className="soc-notif-card" aria-hidden="true">
        <ListGroup variant="flush">
          {Array.from({ length: SKELETON_ROWS }, (_, i) => (
            <ListGroup.Item key={i} className="soc-notif-item">
              <span className="ui-skeleton ui-skeleton-circle flex-shrink-0" style={{ width: 44, height: 44 }} />
              <div className="flex-grow-1">
                <span className="ui-skeleton mb-2" style={{ height: 14, width: `${72 - (i % 3) * 12}%` }} />
                <span className="ui-skeleton" style={{ height: 12, width: '32%' }} />
              </div>
            </ListGroup.Item>
          ))}
        </ListGroup>
      </Card>
    </div>
  );
}

function NotificationRow({ item, index, busy, onOpen, onMarkRead, onDelete }) {
  const target = notificationTarget(item);
  const badge = notificationBadgeMeta(item);
  const desc = describeNotification(item);
  const delay = Math.min(index % PAGE_SIZE, 10) * 35;

  const content = (
    <>
      <span className="soc-notif-avatar-wrap">
        <Avatar src={item.actor?.avatar_url} name={desc.actorName || 'UniSync'} size={44} decorative />
        <span className={`soc-notif-type-badge tone-${badge.tone}`} aria-hidden="true">
          {badge.emoji ? <span>{badge.emoji}</span> : <Icon name={badge.icon} size={11} />}
        </span>
      </span>

      <div className="flex-grow-1" style={{ minWidth: 0 }}>
        <div className="soc-notif-text">
          {desc.actorName && <strong className="fw-semibold">{desc.actorName}</strong>}
          <span>{desc.actionText}</span>
          {desc.targetName && <strong className="fw-semibold">{desc.targetName}</strong>}
          {desc.suffixText && <span>{desc.suffixText}</span>}
        </div>
        {desc.quote && <div className="soc-notif-quote">“{desc.quote}”</div>}
        <div className="soc-notif-meta">
          {!item.is_read && <span className="soc-notif-unread-dot" aria-label="Chưa đọc" />}
          <time dateTime={item.created_at} title={formatFullDateTime(item.created_at)}>
            {formatRelativeTime(item.created_at)}
          </time>
        </div>
      </div>
    </>
  );

  return (
    <ListGroup.Item
      className={`soc-notif-item ui-fade-up${item.is_read ? '' : ' is-unread'}`}
      style={{ animationDelay: `${delay}ms` }}
    >
      {target ? (
        <Link to={target} className="soc-notif-link" onClick={() => onOpen(item)}>
          {content}
        </Link>
      ) : (
        <button type="button" className="soc-notif-link" onClick={() => onOpen(item)}>
          {content}
        </button>
      )}

      <div className="soc-notif-actions">
        {!item.is_read && (
          <button
            type="button"
            className="soc-notif-action-btn"
            disabled={busy}
            onClick={() => onMarkRead(item)}
            aria-label="Đánh dấu đã đọc"
            title="Đánh dấu đã đọc"
          >
            <Icon name="tick" size={16} />
          </button>
        )}
        <button
          type="button"
          className="soc-notif-action-btn is-delete"
          disabled={busy}
          onClick={() => onDelete(item)}
          aria-label="Xóa thông báo"
          title="Xóa thông báo"
        >
          <Icon name="trash" size={15} />
        </button>
      </div>
    </ListGroup.Item>
  );
}

export default function Notifications() {
  const [filter, setFilter] = useState('all'); // 'all' | 'unread'
  const [items, setItems] = useState([]);
  const [page, setPage] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState(null);
  const [markingAll, setMarkingAll] = useState(false);
  const [busyIds, setBusyIds] = useState(() => new Set());
  const [toast, setToast] = useState(null);

  const reqRef = useRef(0);
  const toastTimer = useRef(null);

  useEffect(() => () => clearTimeout(toastTimer.current), []);

  const showToast = useCallback((text, variant = 'ok') => {
    clearTimeout(toastTimer.current);
    setToast({ id: Date.now(), text, variant });
    toastTimer.current = setTimeout(() => setToast(null), TOAST_MS);
  }, []);

  const updateUnread = useCallback((next) => {
    const val = Math.max(0, Number(next) || 0);
    setUnreadCount(val);
    syncUnreadCount(val);
  }, []);

  const fetchPage = useCallback(async (targetPage, targetFilter) => {
    const reqId = ++reqRef.current;
    const append = targetPage > 1;
    if (append) {
      setLoadingMore(true);
      setError(null);
    } else {
      setLoading(true);
      setError(null);
    }

    try {
      const qs = new URLSearchParams({ page: String(targetPage), limit: String(PAGE_SIZE) });
      if (targetFilter === 'unread') qs.set('unread', '1');
      const res = await api(`/notifications?${qs.toString()}`);
      if (reqId !== reqRef.current) return;

      const rows = Array.isArray(res?.items) ? res.items : [];
      setItems((prev) => {
        if (!append) return rows;
        const seen = new Set(prev.map((x) => x.id));
        return [...prev, ...rows.filter((x) => !seen.has(x.id))];
      });
      setPage(targetPage);
      setHasMore(Boolean(res?.has_more));
      if (typeof res?.unread_count === 'number') updateUnread(res.unread_count);
    } catch (err) {
      if (reqId !== reqRef.current) return;
      setError(err);
    } finally {
      if (reqId === reqRef.current) {
        setLoading(false);
        setLoadingMore(false);
      }
    }
  }, [updateUnread]);

  useEffect(() => {
    fetchPage(1, filter);
    return () => { reqRef.current += 1; };
  }, [filter, fetchPage]);

  const setItemBusy = (id, on) => {
    setBusyIds((prev) => {
      const next = new Set(prev);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
  };

  const handleOpen = (item) => {
    if (item.is_read) return;
    setItems((prev) => (
      filter === 'unread'
        ? prev.filter((x) => x.id !== item.id)
        : prev.map((x) => (x.id === item.id ? { ...x, is_read: true } : x))
    ));
    updateUnread(unreadCount - 1);
    api(`/notifications/${item.id}/read`, { method: 'PATCH', body: { is_read: true } })
      .then((res) => {
        if (typeof res?.unread_count === 'number') updateUnread(res.unread_count);
      })
      .catch(() => {});
  };

  const handleMarkRead = async (item) => {
    if (item.is_read || busyIds.has(item.id)) return;
    setItemBusy(item.id, true);
    try {
      const res = await api(`/notifications/${item.id}/read`, {
        method: 'PATCH',
        body: { is_read: true },
      });
      setItems((prev) => (
        filter === 'unread'
          ? prev.filter((x) => x.id !== item.id)
          : prev.map((x) => (x.id === item.id ? { ...x, is_read: true } : x))
      ));
      updateUnread(typeof res?.unread_count === 'number' ? res.unread_count : unreadCount - 1);
    } catch (err) {
      showToast(errorMessage(err), 'error');
    } finally {
      setItemBusy(item.id, false);
    }
  };

  const handleMarkAllRead = async () => {
    if (unreadCount === 0 || markingAll) return;
    setMarkingAll(true);
    try {
      await api('/notifications/read-all', { method: 'PATCH' });
      setItems((prev) => (filter === 'unread' ? [] : prev.map((x) => ({ ...x, is_read: true }))));
      if (filter === 'unread') setHasMore(false);
      updateUnread(0);
      showToast('Đã đánh dấu tất cả thông báo là đã đọc');
    } catch (err) {
      showToast(errorMessage(err), 'error');
    } finally {
      setMarkingAll(false);
    }
  };

  const handleDelete = async (item) => {
    if (busyIds.has(item.id)) return;
    setItemBusy(item.id, true);
    try {
      await api(`/notifications/${item.id}`, { method: 'DELETE' });
      setItems((prev) => prev.filter((x) => x.id !== item.id));
      if (!item.is_read) updateUnread(unreadCount - 1);
    } catch (err) {
      showToast(errorMessage(err), 'error');
    } finally {
      setItemBusy(item.id, false);
    }
  };

  const handleRetry = () => {
    fetchPage(page === 0 ? 1 : page + 1, filter);
  };

  return (
    <Container className="page-narrow py-4">
      <div className="d-flex flex-wrap align-items-center justify-content-between gap-2 mb-3">
        <div>
          <h1 className="h4 fw-bold mb-1">Thông báo</h1>
          <p className="text-body-secondary small mb-0">
            {unreadCount > 0 ? `Bạn có ${unreadCount} thông báo chưa đọc` : 'Tất cả thông báo đã được đọc'}
          </p>
        </div>

        <Button
          variant="outline-primary"
          size="sm"
          disabled={unreadCount === 0 || markingAll || loading}
          aria-busy={markingAll}
          onClick={handleMarkAllRead}
        >
          {markingAll ? <LoadingSpinner inline /> : 'Đánh dấu tất cả đã đọc'}
        </Button>
      </div>

      <div className="ui-tabs mb-3" role="tablist" aria-label="Lọc thông báo">
        <button
          type="button"
          role="tab"
          aria-selected={filter === 'all'}
          className={`ui-tab${filter === 'all' ? ' active' : ''}`}
          onClick={() => setFilter('all')}
        >
          Tất cả
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={filter === 'unread'}
          className={`ui-tab${filter === 'unread' ? ' active' : ''}`}
          onClick={() => setFilter('unread')}
        >
          Chưa đọc
          {unreadCount > 0 && (
            <span className="soc-notif-tab-count">{unreadCount > 99 ? '99+' : unreadCount}</span>
          )}
        </button>
      </div>

      {loading ? (
        <NotificationsSkeleton />
      ) : error && items.length === 0 ? (
        <ErrorAlert error={error} title="Không tải được thông báo" onRetry={handleRetry} />
      ) : items.length === 0 ? (
        <EmptyState
          icon={<Icon name="bell" size={38} />}
          title={filter === 'unread' ? 'Không có thông báo chưa đọc' : 'Chưa có thông báo nào'}
          message={
            filter === 'unread'
              ? 'Bạn đã xem hết mọi cập nhật mới nhất.'
              : 'Khi có người theo dõi, thích, bình luận, duyệt nhóm hoặc yêu cầu team-up, thông báo sẽ hiện tại đây.'
          }
          action={
            filter === 'unread' ? (
              <Button variant="outline-primary" size="sm" onClick={() => setFilter('all')}>
                Xem tất cả thông báo
              </Button>
            ) : (
              <Button as={Link} to="/home" variant="outline-primary" size="sm">
                Về bảng tin
              </Button>
            )
          }
        />
      ) : (
        <>
          <Card className="soc-notif-card">
            <ListGroup variant="flush">
              {items.map((item, idx) => (
                <NotificationRow
                  key={item.id}
                  item={item}
                  index={idx}
                  busy={busyIds.has(item.id)}
                  onOpen={handleOpen}
                  onMarkRead={handleMarkRead}
                  onDelete={handleDelete}
                />
              ))}
            </ListGroup>
          </Card>

          {error && <ErrorAlert error={error} onRetry={handleRetry} className="mt-3" />}
          <LoadMore
            hasMore={hasMore}
            loading={loadingMore}
            onLoadMore={() => fetchPage(page + 1, filter)}
          />
        </>
      )}

      {toast && (
        <div className="ui-toast-layer" role="status" aria-live="polite">
          <div className={`ui-toast${toast.variant === 'error' ? ' ui-toast-error' : ''}`}>
            <span>{toast.text}</span>
          </div>
        </div>
      )}
    </Container>
  );
}
