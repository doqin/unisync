// Chi tiết nhóm: thông tin nhóm, 4 tab (bảng tin, tài liệu, team-up, thành viên) và đăng bài nhóm
// (FR-GRP-04, FR-GRP-05) – phụ trách: Quốc Hướng (thqhuong).
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { Badge, Button, Card, Col, Container, ListGroup, Modal, Row } from 'react-bootstrap';
import AsyncState from '../components/AsyncState.jsx';
import Avatar from '../components/Avatar.jsx';
import BackButton from '../components/BackButton.jsx';
import DocCard from '../components/DocCard.jsx';
import EmptyState from '../components/EmptyState.jsx';
import Icon from '../components/Icon.jsx';
import LoadMore from '../components/LoadMore.jsx';
import LoadingSpinner from '../components/LoadingSpinner.jsx';
import PostCard from '../components/PostCard.jsx';
import PostComposer from '../components/PostComposer.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import usePagedList from '../hooks/usePagedList.js';
import { api } from '../lib/api.js';
import { errorMessage } from '../lib/errors.js';
import { statusMeta, typeMeta } from '../lib/groupStatus.js';
import GroupIcon, { IconLabel } from '../components/GroupIcon.jsx';
import { formatFullDateTime, formatRelativeTime } from '../lib/time.js';
import '../styles/groups.css';
import '../styles/library.css';
import '../styles/social.css';

const TOAST_MS = 2800;
const FEED_LIMIT = 10;

const DETAIL_TABS = [
  { key: 'feed', label: 'Bảng tin', icon: 'newspaper' },
  { key: 'documents', label: 'Tài liệu', icon: 'file' },
  { key: 'teamups', label: 'Team-up', icon: 'puzzle' },
  { key: 'members', label: 'Thành viên', icon: 'members' },
];

const TEAMUP_STATUS = {
  open: { label: 'Đang mở', icon: 'check', bg: 'success-subtle', text: 'success-emphasis' },
  filled: { label: 'Đã đủ', icon: 'members', bg: 'warning-subtle', text: 'warning-emphasis' },
  closed: { label: 'Đã đóng', icon: 'lock', bg: 'secondary-subtle', text: 'secondary-emphasis' },
};

function memberSubtitle(u) {
  if (!u) return '';
  return [u.major, u.school, u.year ? `Năm ${u.year}` : null].filter(Boolean).join(' · ');
}

function GroupFeedTab({ group, onToast }) {
  const [items, setItems] = useState([]);
  const [nextCursor, setNextCursor] = useState(null);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState(null);
  const [reloadKey, setReloadKey] = useState(0);
  const reqRef = useRef(0);

  useEffect(() => {
    let alive = true;
    const reqId = ++reqRef.current;
    setLoading(true);
    setError(null);

    api(`/groups/${group.id}/posts?limit=${FEED_LIMIT}`)
      .then((res) => {
        if (!alive || reqRef.current !== reqId) return;
        setItems(Array.isArray(res?.items) ? res.items : []);
        setNextCursor(res?.next_cursor ?? null);
        setHasMore(Boolean(res?.has_more));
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
  }, [group.id, reloadKey]);

  async function loadMore() {
    if (loading || loadingMore || !hasMore || !nextCursor) return;
    setLoadingMore(true);
    setError(null);
    try {
      const res = await api(
        `/groups/${group.id}/posts?limit=${FEED_LIMIT}&cursor=${encodeURIComponent(nextCursor)}`,
      );
      const extra = Array.isArray(res?.items) ? res.items : [];
      setItems((cur) => {
        const seen = new Set(cur.map((x) => x.id));
        return [...cur, ...extra.filter((x) => !seen.has(x.id))];
      });
      setNextCursor(res?.next_cursor ?? null);
      setHasMore(Boolean(res?.has_more));
    } catch (ex) {
      setError(ex);
    } finally {
      setLoadingMore(false);
    }
  }

  function handleCreated(created) {
    setItems((cur) => [created, ...cur.filter((x) => x.id !== created.id)]);
    onToast('Đã đăng bài viết vào nhóm');
  }

  function handleUpdated(updated, source) {
    setItems((cur) => cur.map((x) => (x.id === updated.id ? updated : x)));
    if (source === 'edit') onToast('Đã cập nhật bài viết');
  }

  function handleDeleted(postId) {
    setItems((cur) => cur.filter((x) => x.id !== postId));
    onToast('Đã xóa bài viết');
  }

  return (
    <div className="grp-feed-col mx-auto">
      <PostComposer
        groupId={group.id}
        placeholder={`Chia sẻ thảo luận trong ${group.name}…`}
        onCreated={handleCreated}
      />

      <AsyncState
        loading={loading}
        error={error}
        empty={!loading && items.length === 0}
        onRetry={items.length > 0 ? loadMore : () => setReloadKey((k) => k + 1)}
        errorTitle="Không tải được bảng tin nhóm"
        emptyTitle="Chưa có bài đăng nào trong nhóm"
        emptyMessage="Hãy là người đầu tiên đặt câu hỏi hoặc chia sẻ tài liệu học tập."
      >
        {items.map((post) => (
          <PostCard
            key={post.id}
            post={post}
            onUpdated={handleUpdated}
            onDeleted={handleDeleted}
          />
        ))}
        <LoadMore hasMore={hasMore} loading={loadingMore} onLoadMore={loadMore} />
      </AsyncState>
    </div>
  );
}

function GroupDocumentsTab({ group }) {
  const isCourse = group.type === 'course';
  const subjectLabel = group.code ? `${group.code} – ${group.name}` : group.name;

  const list = usePagedList(
    (page) => {
      if (!isCourse) return Promise.resolve({ items: [], has_more: false });
      return api(`/documents?group_id=${group.id}&page=${page}`);
    },
    [group.id, isCourse],
  );

  if (!isCourse) {
    return (
      <EmptyState
        title="Thư viện gắn theo nhóm học phần"
        message="Tài liệu học tập được chia sẻ theo từng môn học cụ thể."
        action={
          <Button as={Link} to="/library" variant="outline-primary" size="sm">
            Mở Thư viện tài liệu
          </Button>
        }
      />
    );
  }

  return (
    <>
      <div className="d-flex justify-content-between align-items-center flex-wrap gap-2 mb-3">
        <p className="text-body-secondary small mb-0">
          Tài liệu được chia sẻ trong học phần {subjectLabel}.
        </p>
        <Button as={Link} to={`/library/new?group=${group.id}`} size="sm" variant="primary">
          Tải lên tài liệu
        </Button>
      </div>

      <AsyncState
        loading={list.loading}
        error={list.error}
        empty={!list.loading && list.items.length === 0}
        onRetry={list.retry}
        errorTitle="Không tải được danh sách tài liệu"
        emptyTitle="Chưa có tài liệu nào"
        emptyMessage="Nhóm học phần này chưa có tài liệu được chia sẻ."
        emptyAction={
          <Button as={Link} to={`/library/new?group=${group.id}`} size="sm" variant="outline-primary">
            Tải lên tài liệu đầu tiên
          </Button>
        }
      >
        <Row xs={1} md={2} className="g-3">
          {list.items.map((doc, i) => (
            <Col key={doc.id}>
              <DocCard doc={doc} subject={subjectLabel} view="list" index={i} compact />
            </Col>
          ))}
        </Row>
        <LoadMore hasMore={list.hasMore} loading={list.loadingMore} onLoadMore={list.loadMore} />
      </AsyncState>
    </>
  );
}

function GroupTeamupsTab({ group }) {
  const isCourse = group.type === 'course';
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(isCourse);
  const [error, setError] = useState(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    if (!isCourse) {
      setItems([]);
      setLoading(false);
      setError(null);
      return undefined;
    }
    let alive = true;
    setLoading(true);
    setError(null);
    api(`/groups/${group.id}/teamups`)
      .then((res) => {
        if (alive) setItems(Array.isArray(res?.items) ? res.items : []);
      })
      .catch((ex) => {
        if (alive) setError(ex);
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [group.id, isCourse, reloadKey]);

  if (!isCourse) {
    return (
      <EmptyState
        title="Team-up gắn theo nhóm học phần"
        message="Các bài tìm đồng đội làm bài tập lớn/đồ án được tạo trong từng nhóm học phần."
        action={
          <Button as={Link} to="/teamups" variant="outline-primary" size="sm">
            Xem bảng Team-up
          </Button>
        }
      />
    );
  }

  return (
    <>
      <div className="d-flex justify-content-between align-items-center flex-wrap gap-2 mb-3">
        <p className="text-body-secondary small mb-0">
          Bài tìm đồng đội trong nhóm {group.code ? `${group.code} – ${group.name}` : group.name}.
        </p>
        <Button as={Link} to={`/teamups?group_id=${group.id}`} size="sm" variant="outline-primary">
          Mở bảng Team-up
        </Button>
      </div>

      <AsyncState
        loading={loading}
        error={error}
        empty={!loading && !error && items.length === 0}
        onRetry={() => setReloadKey((k) => k + 1)}
        errorTitle="Không tải được danh sách Team-up"
        emptyTitle="Chưa có bài tìm đồng đội"
        emptyMessage="Hiện chưa có tin tuyển thành viên nào trong nhóm học phần này."
        emptyAction={
          <Button as={Link} to="/teamups" size="sm" variant="outline-primary">
            Đi tới trang Team-up
          </Button>
        }
      >
        <ListGroup>
          {items.map((t, idx) => {
            const st = TEAMUP_STATUS[t.status] ?? TEAMUP_STATUS.open;
            const authorName = t.author?.full_name || 'Sinh viên';
            return (
              <ListGroup.Item
                key={t.id}
                className="ui-fade-up py-3"
                style={{ animationDelay: `${Math.min(idx, 10) * 35}ms` }}
              >
                <div className="d-flex justify-content-between align-items-start gap-2 flex-wrap mb-1">
                  <Link to={`/teamups/${t.id}`} className="fw-semibold text-reset text-decoration-none">
                    {t.title}
                  </Link>
                  <Badge bg={st.bg} text={st.text}>
                    <IconLabel name={st.icon}>{st.label}</IconLabel>
                  </Badge>
                </div>
                {t.description && (
                  <p className="small text-body-secondary grp-desc-clamp mb-2">{t.description}</p>
                )}
                <div className="d-flex align-items-center flex-wrap gap-2 small text-body-secondary">
                  <span>{authorName}</span>
                  <span>·</span>
                  <span className="d-inline-flex align-items-center gap-1">
                    <GroupIcon name="members" size={14} />
                    <span>
                      {t.slots}
                      <span className="visually-hidden"> bạn cần tìm</span>
                    </span>
                  </span>
                  {t.deadline && (
                    <>
                      <span aria-hidden="true">·</span>
                      <IconLabel name="calendar">
                        <span className="visually-hidden">Hạn </span>
                        {new Date(t.deadline).toLocaleDateString('vi-VN')}
                      </IconLabel>
                    </>
                  )}
                  {(t.roles_needed ?? []).map((role) => (
                    <Badge key={role} bg="light" text="dark" className="border">
                      {role}
                    </Badge>
                  ))}
                </div>
              </ListGroup.Item>
            );
          })}
        </ListGroup>
      </AsyncState>
    </>
  );
}

function GroupMembersTab({ group }) {
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError(null);
    api(`/groups/${group.id}/members`)
      .then((res) => {
        if (alive) setItems(Array.isArray(res?.items) ? res.items : []);
      })
      .catch((ex) => {
        if (alive) setError(ex);
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [group.id, reloadKey]);

  return (
    <AsyncState
      loading={loading}
      error={error}
      empty={!loading && !error && items.length === 0}
      onRetry={() => setReloadKey((k) => k + 1)}
      errorTitle="Không tải được danh sách thành viên"
      emptyTitle="Chưa có thành viên nào"
      emptyMessage="Nhóm hiện chưa có thành viên được duyệt."
    >
      <ListGroup>
        {items.map((m, idx) => {
          const u = m.user;
          const name = u?.full_name || 'Sinh viên';
          const sub = memberSubtitle(u);
          return (
            <ListGroup.Item
              key={m.user_id}
              className="ui-fade-up py-3"
              style={{ animationDelay: `${Math.min(idx, 12) * 30}ms` }}
            >
              <div className="d-flex align-items-center justify-content-between grp-member-row flex-wrap">
                <Link
                  to={`/u/${m.user_id}`}
                  className="d-flex align-items-center gap-3 text-reset text-decoration-none flex-grow-1"
                  style={{ minWidth: 0 }}
                >
                  <Avatar src={u?.avatar_url} name={name} size={44} decorative />
                  <div style={{ minWidth: 0 }}>
                    <div className="d-flex align-items-center gap-2 flex-wrap">
                      <span className="fw-semibold text-truncate">{name}</span>
                      {m.role === 'manager' && (
                        <Badge bg="primary-subtle" text="primary-emphasis">
                          Quản lý
                        </Badge>
                      )}
                    </div>
                    {sub && <div className="small text-body-secondary text-truncate">{sub}</div>}
                  </div>
                </Link>
                {m.joined_at && (
                  <span className="small text-body-secondary flex-shrink-0">
                    <time dateTime={m.joined_at} title={formatFullDateTime(m.joined_at)}>
                      Tham gia {formatRelativeTime(m.joined_at)}
                    </time>
                  </span>
                )}
              </div>
            </ListGroup.Item>
          );
        })}
      </ListGroup>
    </AsyncState>
  );
}

export default function GroupDetail() {
  const { id } = useParams();
  const { profile } = useAuth();
  const [params, setParams] = useSearchParams();
  const rawTab = params.get('tab') ?? 'feed';
  const activeTab = DETAIL_TABS.some((t) => t.key === rawTab) ? rawTab : 'feed';

  const [group, setGroup] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [joinBusy, setJoinBusy] = useState(false);
  const [showLeaveModal, setShowLeaveModal] = useState(false);
  const [leaveBusy, setLeaveBusy] = useState(false);
  const [toast, setToast] = useState(null);

  const toastTimerRef = useRef(null);

  useEffect(() => () => clearTimeout(toastTimerRef.current), []);

  const showToast = useCallback((text, isError = false) => {
    clearTimeout(toastTimerRef.current);
    setToast({ id: Date.now(), text, error: isError });
    toastTimerRef.current = setTimeout(() => setToast(null), TOAST_MS);
  }, []);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError(null);
    api(`/groups/${id}`)
      .then((res) => {
        if (alive) setGroup(res);
      })
      .catch((ex) => {
        if (alive) setError(ex);
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [id, reloadKey]);

  function selectTab(key) {
    setParams((prev) => {
      const next = new URLSearchParams(prev);
      if (key === 'feed') next.delete('tab');
      else next.set('tab', key);
      return next;
    });
  }

  async function handleJoin() {
    if (!group) return;
    setJoinBusy(true);
    try {
      const member = await api(`/groups/${group.id}/join`, { method: 'POST' });
      setGroup((cur) =>
        cur
          ? {
              ...cur,
              my_status: member.status ?? 'pending',
              my_role: member.role ?? 'member',
            }
          : cur,
      );
      showToast(`Đã gửi yêu cầu tham gia nhóm ${group.name}`);
    } catch (ex) {
      showToast(errorMessage(ex), true);
    } finally {
      setJoinBusy(false);
    }
  }

  async function handleLeaveOrCancel(isCancel = false) {
    if (!group) return;
    setLeaveBusy(true);
    try {
      await api(`/groups/${group.id}/leave`, { method: 'DELETE' });
      const isAdminUser = profile?.role === 'admin';
      setGroup((cur) => {
        if (!cur) return cur;
        const wasApproved = cur.my_status === 'approved';
        return {
          ...cur,
          member_count: wasApproved ? Math.max(0, (cur.member_count ?? 1) - 1) : cur.member_count,
          my_status: null,
          my_role: null,
          can_access: isAdminUser,
          can_manage: isAdminUser,
          ...(isAdminUser ? {} : { pending_count: undefined }),
        };
      });
      setShowLeaveModal(false);
      showToast(
        isCancel
          ? `Đã hủy yêu cầu tham gia nhóm ${group.name}`
          : `Đã rời khỏi nhóm ${group.name}`,
      );
    } catch (ex) {
      showToast(errorMessage(ex), true);
    } finally {
      setLeaveBusy(false);
    }
  }

  const myStatus = statusMeta(group);
  const tp = typeMeta(group?.type);
  const isSoleManager =
    group?.my_status === 'approved' &&
    group?.my_role === 'manager' &&
    profile?.role !== 'admin' &&
    (group?.manager_count ?? 0) <= 1;

  return (
    <Container className="page-wide py-4">
      <div className="mb-3">
        <BackButton fallback="/groups">Danh sách nhóm</BackButton>
      </div>

      <AsyncState
        loading={loading}
        error={error}
        onRetry={() => setReloadKey((k) => k + 1)}
        errorTitle="Không tải được thông tin nhóm"
      >
        {group && (
          <>
            <Card body className="grp-hero-card mb-4">
              <div className="d-flex flex-column flex-md-row justify-content-between align-items-md-start gap-3">
                <div style={{ minWidth: 0 }}>
                  <div className="d-flex align-items-center gap-2 flex-wrap mb-2">
                    <Badge bg={tp.bg} text={tp.text}>
                      <IconLabel name={tp.icon}>{tp.label}</IconLabel>
                    </Badge>
                    {group.code && <Badge className="grp-code-badge">{group.code}</Badge>}
                    {myStatus && (
                      <Badge bg={myStatus.bg} text={myStatus.text}>
                        <IconLabel name={myStatus.icon}>{myStatus.label}</IconLabel>
                      </Badge>
                    )}
                  </div>

                  <h1 className="h4 mb-1 text-break">{group.name}</h1>
                  {group.description && (
                    <p className="text-body-secondary mb-2 text-break">{group.description}</p>
                  )}
                  <div className="small text-body-secondary d-inline-flex align-items-center gap-1" title="Thành viên đã được duyệt">
                    <GroupIcon name="members" size={16} />
                    {group.member_count ?? 0}
                    <span className="visually-hidden"> thành viên</span>
                  </div>
                </div>

                <div className="d-flex align-items-center flex-wrap gap-2 flex-shrink-0">
                  {group.can_manage && (
                    <Button as={Link} to={`/groups/${group.id}/requests`} variant="outline-primary" size="sm">
                      <IconLabel name="inbox">
                        Yêu cầu
                        {group.pending_count > 0 && (
                          <Badge bg="primary" pill className="ms-1">
                            {group.pending_count}
                          </Badge>
                        )}
                      </IconLabel>
                    </Button>
                  )}

                  {group.my_status === 'approved' ? (
                    <Button
                      variant="outline-danger"
                      size="sm"
                      disabled={leaveBusy}
                      onClick={() => setShowLeaveModal(true)}
                    >
                      <IconLabel name="logOut">Rời nhóm</IconLabel>
                    </Button>
                  ) : group.my_status === 'pending' ? (
                    <Button
                      variant="outline-secondary"
                      size="sm"
                      disabled={leaveBusy}
                      aria-busy={leaveBusy}
                      aria-label="Hủy yêu cầu tham gia"
                      onClick={() => handleLeaveOrCancel(true)}
                    >
                      {leaveBusy ? (
                        <LoadingSpinner inline label="Đang hủy…" />
                      ) : (
                        <IconLabel name="x">Hủy</IconLabel>
                      )}
                    </Button>
                  ) : (
                    <Button
                      variant={group.my_status === 'rejected' ? 'outline-primary' : 'primary'}
                      size="sm"
                      disabled={joinBusy}
                      aria-busy={joinBusy}
                      onClick={handleJoin}
                    >
                      {joinBusy ? (
                        <LoadingSpinner inline label="Đang gửi…" />
                      ) : group.my_status === 'rejected' ? (
                        <IconLabel name="userPlus">Gửi lại</IconLabel>
                      ) : (
                        <IconLabel name="userPlus">Tham gia</IconLabel>
                      )}
                    </Button>
                  )}
                </div>
              </div>
            </Card>

            {!group.can_access ? (
              <Card body className="grp-hero-card text-center py-5">
                <h2 className="h5 mb-2">Nội dung dành riêng cho thành viên nhóm</h2>
                <p className="text-body-secondary mb-3 mx-auto" style={{ maxWidth: 480 }}>
                  {group.my_status === 'pending'
                    ? 'Yêu cầu tham gia của bạn đang chờ Quản lý nhóm hoặc Quản trị viên xét duyệt.'
                    : group.my_status === 'rejected'
                      ? 'Yêu cầu tham gia trước đó của bạn chưa được chấp nhận. Bạn có thể gửi lại yêu cầu nếu muốn thử lại.'
                      : 'Chỉ thành viên đã được duyệt mới xem và đăng bài trong bảng tin, tài liệu, team-up và danh sách thành viên của nhóm này.'}
                </p>
                {group.my_status !== 'pending' && (
                  <div>
                    <Button
                      variant="primary"
                      disabled={joinBusy}
                      aria-busy={joinBusy}
                      onClick={handleJoin}
                    >
                      {joinBusy ? (
                        <LoadingSpinner inline label="Đang gửi…" />
                      ) : group.my_status === 'rejected' ? (
                        'Gửi lại yêu cầu tham gia'
                      ) : (
                        'Xin vào nhóm'
                      )}
                    </Button>
                  </div>
                )}
              </Card>
            ) : (
              <>
                <div className="ui-tabs mb-4" role="tablist" aria-label="Nội dung trong nhóm">
                  {DETAIL_TABS.map((t) => (
                    <button
                      key={t.key}
                      type="button"
                      role="tab"
                      aria-selected={activeTab === t.key}
                      className={`ui-tab${activeTab === t.key ? ' active' : ''}`}
                      onClick={() => selectTab(t.key)}
                    >
                      <IconLabel name={t.icon} size={16} className="gap-2">
                        {t.label}
                      </IconLabel>
                    </button>
                  ))}
                </div>

                {activeTab === 'feed' && <GroupFeedTab group={group} onToast={showToast} />}
                {activeTab === 'documents' && <GroupDocumentsTab group={group} />}
                {activeTab === 'teamups' && <GroupTeamupsTab group={group} />}
                {activeTab === 'members' && <GroupMembersTab group={group} />}
              </>
            )}
          </>
        )}
      </AsyncState>

      <Modal show={showLeaveModal} onHide={() => !leaveBusy && setShowLeaveModal(false)} centered>
        <Modal.Header closeButton={!leaveBusy}>
          <Modal.Title className="h6 mb-0">
            {isSoleManager ? 'Không thể rời nhóm' : 'Rời khỏi nhóm?'}
          </Modal.Title>
        </Modal.Header>
        <Modal.Body>
          {isSoleManager ? (
            <p className="mb-0 text-danger">
              Bạn là Quản lý nhóm duy nhất nên hiện không thể rời nhóm. Hãy liên hệ Quản trị viên để chuyển quyền quản lý cho thành viên khác trước khi rời.
            </p>
          ) : (
            <>
              <p className="mb-0">
                Bạn có chắc muốn rời khỏi nhóm <strong>{group?.name}</strong>? Sau khi rời nhóm, bạn sẽ không xem được bảng tin và các nội dung riêng tư của nhóm cho tới khi được duyệt lại.
              </p>
              {group?.my_role === 'manager' && (
                <p className="small text-danger mt-2 mb-0">
                  Lưu ý: Bạn đang là Quản lý nhóm này. Nếu rời nhóm, bạn cũng sẽ mất quyền quản lý nhóm.
                </p>
              )}
            </>
          )}
        </Modal.Body>
        <Modal.Footer>
          <Button variant="outline-secondary" size="sm" disabled={leaveBusy} onClick={() => setShowLeaveModal(false)}>
            {isSoleManager ? 'Đóng' : 'Ở lại'}
          </Button>
          <Button
            variant="danger"
            size="sm"
            disabled={leaveBusy || isSoleManager}
            aria-busy={leaveBusy}
            onClick={() => handleLeaveOrCancel(false)}
          >
            {leaveBusy ? <LoadingSpinner inline label="Đang rời…" /> : 'Xác nhận rời nhóm'}
          </Button>
        </Modal.Footer>
      </Modal>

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
