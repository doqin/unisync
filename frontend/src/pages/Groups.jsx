// Danh sách nhóm học phần và nhóm ngành (FR-GRP-01, FR-GRP-02) – phụ trách: Quốc Hướng (thqhuong).
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Badge, Button, Card, Col, Container, Form, Row } from 'react-bootstrap';
import AsyncState from '../components/AsyncState.jsx';
import Icon from '../components/Icon.jsx';
import LoadMore from '../components/LoadMore.jsx';
import LoadingSpinner from '../components/LoadingSpinner.jsx';
import { api } from '../lib/api.js';
import { errorMessage } from '../lib/errors.js';
import GroupIcon, { IconLabel } from '../components/GroupIcon.jsx';
import { statusMeta, typeMeta } from '../lib/groupStatus.js';
import '../styles/groups.css';

const TOAST_MS = 2800;
const PAGE_SIZE = 24;

const TABS = [
  { key: 'all', label: 'Tất cả', icon: 'list' },
  { key: 'mine', label: 'Của tôi', icon: 'user' },
  { key: 'course', label: 'Học phần', icon: 'course' },
  { key: 'major', label: 'Ngành', icon: 'major' },
];

function activeTabKey(type, mine) {
  if (mine) return 'mine';
  if (type === 'course' || type === 'major') return type;
  return 'all';
}

export default function Groups() {
  const [params, setParams] = useSearchParams();
  const typeParam = params.get('type') ?? '';
  const type = typeParam === 'course' || typeParam === 'major' ? typeParam : '';
  const mine = params.get('mine') === '1';
  const q = params.get('q') ?? '';
  const currentTab = activeTabKey(type, mine);

  const [draftQ, setDraftQ] = useState(q);
  const [items, setItems] = useState([]);
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [busyGroupId, setBusyGroupId] = useState(null);
  const [toast, setToast] = useState(null);

  const reqRef = useRef(0);
  const toastTimerRef = useRef(null);
  const searchInputRef = useRef(null);

  useEffect(() => {
    setDraftQ(q);
  }, [q]);

  useEffect(() => () => clearTimeout(toastTimerRef.current), []);

  const showToast = useCallback((text, isError = false) => {
    clearTimeout(toastTimerRef.current);
    setToast({ id: Date.now(), text, error: isError });
    toastTimerRef.current = setTimeout(() => setToast(null), TOAST_MS);
  }, []);

  // Tìm kiếm khi ngừng gõ 300ms; Enter vẫn gửi ngay.
  useEffect(() => {
    const trimmed = draftQ.trim();
    if (trimmed === q) return undefined;
    const timer = setTimeout(() => {
      setParams((prev) => {
        const next = new URLSearchParams(prev);
        if (trimmed) next.set('q', trimmed);
        else next.delete('q');
        return next;
      });
    }, 300);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draftQ]);

  useEffect(() => {
    let alive = true;
    const reqId = ++reqRef.current;
    setLoading(true);
    setError(null);

    const qs = new URLSearchParams();
    if (mine) qs.set('mine', '1');
    else if (type) qs.set('type', type);
    if (q) qs.set('q', q);
    const query = qs.toString();

    api(`/groups${query ? `?${query}` : ''}`)
      .then((res) => {
        if (!alive || reqRef.current !== reqId) return;
        setItems(Array.isArray(res?.items) ? res.items : []);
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
  }, [type, mine, q, reloadKey]);

  function selectTab(key) {
    setParams((prev) => {
      const next = new URLSearchParams(prev);
      next.delete('type');
      next.delete('mine');
      if (key === 'mine') next.set('mine', '1');
      else if (key === 'course' || key === 'major') next.set('type', key);
      return next;
    });
  }

  function handleSearchSubmit(e) {
    e.preventDefault();
    const trimmed = draftQ.trim();
    setParams((prev) => {
      const next = new URLSearchParams(prev);
      if (trimmed) next.set('q', trimmed);
      else next.delete('q');
      return next;
    });
  }

  function clearSearch() {
    setDraftQ('');
    setParams((prev) => {
      const next = new URLSearchParams(prev);
      next.delete('q');
      return next;
    });
    searchInputRef.current?.focus();
  }

  async function handleJoin(group) {
    setBusyGroupId(group.id);
    try {
      const member = await api(`/groups/${group.id}/join`, { method: 'POST' });
      setItems((cur) =>
        cur.map((item) =>
          item.id === group.id
            ? { ...item, my_status: member.status ?? 'pending', my_role: member.role ?? 'member' }
            : item,
        ),
      );
      showToast(`Đã gửi yêu cầu tham gia nhóm ${group.name}`);
    } catch (ex) {
      showToast(errorMessage(ex), true);
    } finally {
      setBusyGroupId(null);
    }
  }

  useEffect(() => {
    setVisibleCount(PAGE_SIZE);
  }, [type, mine, q]);

  async function handleCancelJoin(group) {
    setBusyGroupId(group.id);
    try {
      await api(`/groups/${group.id}/leave`, { method: 'DELETE' });
      setItems((cur) =>
        cur.map((item) =>
          item.id === group.id ? { ...item, my_status: null, my_role: null } : item,
        ),
      );
      showToast(`Đã hủy yêu cầu tham gia nhóm ${group.name}`);
    } catch (ex) {
      showToast(errorMessage(ex), true);
    } finally {
      setBusyGroupId(null);
    }
  }

  const visibleItems = mine
    ? items.filter((g) => g.my_status === 'approved' || g.my_status === 'pending')
    : items;
  const pagedItems = visibleItems.slice(0, visibleCount);
  const hasMore = visibleCount < visibleItems.length;

  const emptyTitle = mine
    ? 'Bạn chưa tham gia nhóm nào'
    : q
      ? 'Không tìm thấy nhóm phù hợp'
      : 'Chưa có nhóm nào';
  const emptyMessage = mine
    ? 'Chọn tab Tất cả hoặc Học phần để tìm và gửi yêu cầu tham gia nhóm.'
    : q
      ? 'Thử từ khóa khác hoặc gõ không dấu (ví dụ: SE347, cong nghe web).'
      : 'Danh sách nhóm sẽ hiển thị tại đây.';

  return (
    <Container className="page-wide py-4">
      <div className="d-flex flex-column flex-md-row justify-content-between align-items-md-center gap-3 mb-3">
        <div>
          <h1 className="h4 mb-1 d-flex align-items-center gap-2">
            <Icon name="groups" size={22} className="text-primary" />
            <span>Nhóm</span>
          </h1>
          <p className="text-body-secondary small mb-0">Thảo luận, chia sẻ tài liệu, tìm đồng đội.</p>
        </div>
      </div>

      <div className="d-flex flex-column flex-lg-row justify-content-between align-items-stretch align-items-lg-center gap-3 mb-4">
        <div className="ui-tabs" role="tablist" aria-label="Lọc danh sách nhóm">
          {TABS.map((t) => (
            <button
              key={t.key}
              type="button"
              role="tab"
              aria-selected={currentTab === t.key}
              className={`ui-tab${currentTab === t.key ? ' active' : ''}`}
              onClick={() => selectTab(t.key)}
            >
              <IconLabel name={t.icon} size={16} className="gap-2">
                {t.label}
              </IconLabel>
            </button>
          ))}
        </div>

        <Form onSubmit={handleSearchSubmit} className="grp-search-wrap" style={{ minWidth: 'min(100%, 320px)' }}>
          <Form.Label htmlFor="groups-search" className="visually-hidden">
            Tìm kiếm nhóm theo tên hoặc mã
          </Form.Label>
          <Icon name="search" size={16} className="grp-search-icon" />
          <Form.Control
            id="groups-search"
            ref={searchInputRef}
            type="search"
            value={draftQ}
            onChange={(e) => setDraftQ(e.target.value)}
            placeholder="Tìm tên hoặc mã môn…"
            maxLength={200}
          />
          {draftQ && (
            <button
              type="button"
              className="grp-search-clear"
              onClick={clearSearch}
              aria-label="Xóa từ khóa"
            >
              <Icon name="close" size={16} />
            </button>
          )}
        </Form>
      </div>

      <AsyncState
        loading={loading}
        error={error}
        empty={!loading && !error && visibleItems.length === 0}
        onRetry={() => setReloadKey((k) => k + 1)}
        errorTitle="Không tải được danh sách nhóm"
        emptyTitle={emptyTitle}
        emptyMessage={emptyMessage}
        emptyAction={
          mine || q || type ? (
            <Button
              variant="outline-primary"
              size="sm"
              onClick={() => {
                setDraftQ('');
                setParams({});
              }}
            >
              Xem tất cả nhóm
            </Button>
          ) : null
        }
      >
        <p className="small text-body-secondary mb-3">
          {visibleItems.length} nhóm{q ? ` khớp “${q}”` : ''}
        </p>
        <Row xs={1} md={2} lg={3} className="g-3">
          {pagedItems.map((g, idx) => {
            const st = statusMeta(g);
            const tp = typeMeta(g.type);
            const isBusy = busyGroupId === g.id;
            const delay = `${Math.min(idx % PAGE_SIZE, 12) * 35}ms`;
            return (
              <Col key={g.id}>
                <Card className="grp-card h-100 ui-fade-up" style={{ animationDelay: delay }}>
                  <Card.Body className="d-flex flex-column">
                    <div className="d-flex align-items-center justify-content-between gap-2 flex-wrap mb-2">
                      <div className="d-flex align-items-center gap-2 flex-wrap">
                        <Badge bg={tp.bg} text={tp.text}>
                          <IconLabel name={tp.icon}>{tp.label}</IconLabel>
                        </Badge>
                        {g.code && <Badge className="grp-code-badge">{g.code}</Badge>}
                      </div>
                      {st && (
                        <Badge bg={st.bg} text={st.text}>
                          <IconLabel name={st.icon}>{st.label}</IconLabel>
                        </Badge>
                      )}
                    </div>

                    <h2 className="h6 fw-bold mb-1 text-break">
                      <Link to={`/groups/${g.id}`} className="text-reset text-decoration-none stretched-link">
                        {g.name}
                      </Link>
                    </h2>

                    <p className="small text-body-secondary grp-desc-clamp mb-3">
                      {g.description || 'Chưa có mô tả cho nhóm này.'}
                    </p>

                    <div className="mt-auto pt-2 border-top d-flex align-items-center justify-content-between gap-2 flex-wrap position-relative" style={{ zIndex: 2 }}>
                      <span
                        className="small text-body-secondary d-inline-flex align-items-center gap-1"
                        title={`${g.member_count ?? 0} thành viên`}
                      >
                        <GroupIcon name="members" size={16} />
                        <span aria-hidden="true">{g.member_count ?? 0}</span>
                        <span className="visually-hidden">{g.member_count ?? 0} thành viên</span>
                      </span>

                      <div className="d-flex align-items-center gap-2">
                        {g.can_manage && (
                          <Button
                            as={Link}
                            to={`/groups/${g.id}/requests`}
                            size="sm"
                            variant="outline-secondary"
                          >
                            <IconLabel name="inbox">Yêu cầu</IconLabel>
                          </Button>
                        )}
                        {g.my_status === 'approved' ? (
                          <Button as={Link} to={`/groups/${g.id}`} size="sm" variant="outline-primary">
                            <IconLabel name="arrowRight">Vào nhóm</IconLabel>
                          </Button>
                        ) : g.my_status === 'pending' ? (
                          <Button
                            size="sm"
                            variant="outline-secondary"
                            disabled={isBusy}
                            aria-busy={isBusy}
                            aria-label="Hủy yêu cầu tham gia"
                            onClick={() => handleCancelJoin(g)}
                          >
                            {isBusy ? <LoadingSpinner inline label="Đang hủy…" /> : <IconLabel name="x">Hủy</IconLabel>}
                          </Button>
                        ) : (
                          <Button
                            size="sm"
                            variant={g.my_status === 'rejected' ? 'outline-primary' : 'primary'}
                            disabled={isBusy}
                            aria-busy={isBusy}
                            onClick={() => handleJoin(g)}
                          >
                            {isBusy ? (
                              <LoadingSpinner inline label="Đang gửi…" />
                            ) : g.my_status === 'rejected' ? (
                              <IconLabel name="userPlus">Gửi lại</IconLabel>
                            ) : (
                              <IconLabel name="userPlus">Tham gia</IconLabel>
                            )}
                          </Button>
                        )}
                      </div>
                    </div>
                  </Card.Body>
                </Card>
              </Col>
            );
          })}
        </Row>
        <LoadMore
          hasMore={hasMore}
          onLoadMore={() => setVisibleCount((c) => c + PAGE_SIZE)}
          label={`Tải thêm nhóm (${visibleItems.length - pagedItems.length} còn lại)`}
        />
      </AsyncState>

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
