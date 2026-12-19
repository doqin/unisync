// Quản lý yêu cầu tham gia nhóm (FR-GRP-02, FR-GRP-03) – phụ trách: Quốc Hướng (thqhuong).
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { Badge, Button, Card, Container, ListGroup } from 'react-bootstrap';
import AsyncState from '../components/AsyncState.jsx';
import Avatar from '../components/Avatar.jsx';
import BackButton from '../components/BackButton.jsx';
import ErrorAlert from '../components/ErrorAlert.jsx';
import Icon from '../components/Icon.jsx';
import LoadingSpinner from '../components/LoadingSpinner.jsx';
import { api } from '../lib/api.js';
import { errorMessage } from '../lib/errors.js';
import GroupIcon, { IconLabel } from '../components/GroupIcon.jsx';
import { formatFullDateTime, formatRelativeTime } from '../lib/time.js';
import '../styles/groups.css';

const TOAST_MS = 2800;

const STATUS_TABS = [
  { key: 'pending', label: 'Chờ duyệt', icon: 'clock' },
  { key: 'approved', label: 'Đã duyệt', icon: 'check' },
  { key: 'rejected', label: 'Đã từ chối', icon: 'ban' },
];

function profileSubtitle(u) {
  if (!u) return '';
  return [u.major, u.school, u.year ? `Năm ${u.year}` : null].filter(Boolean).join(' · ');
}

export default function GroupRequests() {
  const { id } = useParams();
  const [params, setParams] = useSearchParams();
  const rawStatus = params.get('status') ?? 'pending';
  const statusTab = STATUS_TABS.some((t) => t.key === rawStatus) ? rawStatus : 'pending';

  const [group, setGroup] = useState(null);
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [busyUserId, setBusyUserId] = useState(null);
  const [toast, setToast] = useState(null);

  const reqRef = useRef(0);
  const toastTimerRef = useRef(null);

  useEffect(() => () => clearTimeout(toastTimerRef.current), []);

  const showToast = useCallback((text, isError = false) => {
    clearTimeout(toastTimerRef.current);
    setToast({ id: Date.now(), text, error: isError });
    toastTimerRef.current = setTimeout(() => setToast(null), TOAST_MS);
  }, []);

  useEffect(() => {
    let alive = true;
    const reqId = ++reqRef.current;
    setLoading(true);
    setError(null);

    Promise.all([
      api(`/groups/${id}`),
      api(`/groups/${id}/requests?status=${statusTab}`),
    ])
      .then(([gRes, rRes]) => {
        if (!alive || reqRef.current !== reqId) return;
        setGroup(gRes);
        setItems(Array.isArray(rRes?.items) ? rRes.items : []);
      })
      .catch((ex) => {
        if (!alive || reqRef.current !== reqId) return;
        setError(ex);
      })
      .finally(() => {
        if (alive && reqRef.current === reqId) setLoading(false);
      });

    return () => {
      alive = false;
    };
  }, [id, statusTab, reloadKey]);

  function selectStatus(key) {
    setParams((prev) => {
      const next = new URLSearchParams(prev);
      if (key === 'pending') next.delete('status');
      else next.set('status', key);
      return next;
    });
  }

  async function handleReview(item, nextStatus) {
    setBusyUserId(item.user_id);
    try {
      await api(`/groups/${id}/requests/${item.user_id}`, {
        method: 'PATCH',
        body: { status: nextStatus },
      });
      setItems((cur) => cur.filter((x) => x.user_id !== item.user_id));
      setGroup((cur) => {
        if (!cur) return cur;
        const deltaPending = statusTab === 'pending' ? -1 : 0;
        const deltaMembers = nextStatus === 'approved' ? 1 : 0;
        return {
          ...cur,
          member_count: (cur.member_count ?? 0) + deltaMembers,
          pending_count: Math.max(0, (cur.pending_count ?? 0) + deltaPending),
        };
      });
      const name = item.user?.full_name || 'thành viên';
      showToast(nextStatus === 'approved' ? `Đã duyệt ${name} vào nhóm` : `Đã từ chối yêu cầu của ${name}`);
    } catch (ex) {
      showToast(errorMessage(ex), true);
    } finally {
      setBusyUserId(null);
    }
  }

  const isBlockedError = error?.status === 403 || error?.status === 404;

  const emptyTitles = {
    pending: 'Không có yêu cầu chờ duyệt',
    approved: 'Chưa có thành viên nào được duyệt',
    rejected: 'Không có yêu cầu bị từ chối',
  };
  const emptyMessages = {
    pending: 'Các yêu cầu tham gia nhóm mới sẽ hiển thị tại đây.',
    approved: 'Danh sách thành viên đã duyệt sẽ hiển thị tại đây.',
    rejected: 'Các yêu cầu bị từ chối sẽ hiển thị tại đây để bạn có thể xem lại nếu cần.',
  };

  return (
    <Container className="page-narrow py-4">
      <div className="mb-3">
        <BackButton fallback={`/groups/${id}`}>Quay lại nhóm</BackButton>
      </div>

      {isBlockedError ? (
        <Card body className="grp-hero-card">
          <h1 className="visually-hidden">Yêu cầu tham gia</h1>
          <ErrorAlert
            error={error}
            title={error.status === 403 ? 'Bạn không có quyền quản lý yêu cầu nhóm này' : 'Không tìm thấy nhóm'}
          />
          <div className="d-flex flex-wrap gap-2 mt-2">
            {error.status === 403 && (
              <Button as={Link} to={`/groups/${id}`} variant="primary" size="sm">
                Về trang nhóm
              </Button>
            )}
            <Button as={Link} to="/groups" variant="outline-secondary" size="sm">
              Danh sách nhóm
            </Button>
          </div>
        </Card>
      ) : (
        <>
          <Card body className="grp-hero-card mb-4">
            <div className="d-flex flex-column flex-sm-row justify-content-between align-items-sm-center gap-2">
              <div>
                <div className="d-flex align-items-center gap-2 flex-wrap mb-1">
                  <h1 className="h4 mb-0">Yêu cầu tham gia</h1>
                  {group?.code && <Badge className="grp-code-badge">{group.code}</Badge>}
                </div>
                <p className="text-body-secondary small mb-0">
                  <GroupIcon name="members" size={14} className="me-1" />
                  {group ? <>{group.name} · {group.member_count ?? 0}<span className="visually-hidden"> thành viên</span></> : 'Đang tải thông tin nhóm…'}
                </p>
              </div>
              <Button as={Link} to={`/groups/${id}`} variant="outline-primary" size="sm" className="align-self-start">
                <IconLabel name="arrowRight">Trang nhóm</IconLabel>
              </Button>
            </div>
          </Card>

          <div className="ui-tabs mb-3" role="tablist" aria-label="Trạng thái yêu cầu tham gia">
            {STATUS_TABS.map((t) => (
              <button
                key={t.key}
                type="button"
                role="tab"
                aria-selected={statusTab === t.key}
                className={`ui-tab${statusTab === t.key ? ' active' : ''}`}
                onClick={() => selectStatus(t.key)}
              >
                <IconLabel name={t.icon} size={16} className="gap-2">
                  {t.label}
                </IconLabel>
                {t.key === 'pending' && group?.pending_count > 0 && (
                  <Badge bg="primary" pill className="ms-2">
                    {group.pending_count}
                  </Badge>
                )}
              </button>
            ))}
          </div>

          <AsyncState
            loading={loading}
            error={error}
            empty={!loading && !error && items.length === 0}
            onRetry={() => setReloadKey((k) => k + 1)}
            errorTitle="Không tải được danh sách yêu cầu"
            emptyTitle={emptyTitles[statusTab]}
            emptyMessage={emptyMessages[statusTab]}
          >
            <ListGroup>
              {items.map((item, idx) => {
                const u = item.user;
                const name = u?.full_name || 'Sinh viên';
                const sub = profileSubtitle(u);
                const busy = busyUserId === item.user_id;
                return (
                  <ListGroup.Item
                    key={item.user_id}
                    className="ui-fade-up py-3"
                    style={{ animationDelay: `${Math.min(idx, 10) * 35}ms` }}
                  >
                    <div className="d-flex flex-column flex-sm-row align-items-sm-center justify-content-between gap-3">
                      <div className="d-flex align-items-center gap-3" style={{ minWidth: 0 }}>
                        <Avatar src={u?.avatar_url} name={name} size={44} decorative />
                        <div style={{ minWidth: 0 }}>
                          <div className="d-flex align-items-center gap-2 flex-wrap">
                            <Link to={`/u/${item.user_id}`} className="fw-semibold text-reset text-decoration-none text-truncate">
                              {name}
                            </Link>
                            {item.role === 'manager' && (
                              <Badge bg="primary-subtle" text="primary-emphasis">
                                Quản lý
                              </Badge>
                            )}
                          </div>
                          {sub && <div className="small text-body-secondary text-truncate">{sub}</div>}
                          {item.joined_at && (
                            <div className="small text-body-secondary">
                              <time dateTime={item.joined_at} title={formatFullDateTime(item.joined_at)}>
                                {statusTab === 'approved' ? 'Tham gia ' : 'Gửi '}
                                {formatRelativeTime(item.joined_at)}
                              </time>
                            </div>
                          )}
                        </div>
                      </div>

                      {statusTab === 'pending' && (
                        <div className="d-flex align-items-center gap-2 flex-shrink-0">
                          <Button
                            size="sm"
                            variant="primary"
                            disabled={busy}
                            aria-busy={busy}
                            onClick={() => handleReview(item, 'approved')}
                          >
                            {busy ? <LoadingSpinner inline label="Đang xử lý…" /> : <IconLabel name="check">Duyệt</IconLabel>}
                          </Button>
                          <Button
                            size="sm"
                            variant="outline-danger"
                            disabled={busy}
                            onClick={() => handleReview(item, 'rejected')}
                          >
                            <IconLabel name="x">Từ chối</IconLabel>
                          </Button>
                        </div>
                      )}

                      {statusTab === 'rejected' && (
                        <div className="d-flex align-items-center gap-2 flex-shrink-0">
                          <Button
                            size="sm"
                            variant="outline-primary"
                            disabled={busy}
                            aria-busy={busy}
                            onClick={() => handleReview(item, 'approved')}
                          >
                            {busy ? <LoadingSpinner inline label="Đang xử lý…" /> : 'Duyệt lại'}
                          </Button>
                        </div>
                      )}
                    </div>
                  </ListGroup.Item>
                );
              })}
            </ListGroup>
          </AsyncState>
        </>
      )}

      <div className="ui-toast-layer" role="status" aria-live="polite">
        {toast && (
          <div key={toast.id} className={`ui-toast${toast.error ? ' ui-toast-error' : ''}`}>
            <Icon name={toast.error ? 'alert' : 'check'} size={18} />
            <span>{toast.text}</span>
          </div>
        )}
      </div>
    </Container>
  );
}
