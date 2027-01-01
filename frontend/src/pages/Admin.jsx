// Trang quản trị (FR-ADM-01..04) – phụ trách: Khang (doqin).
//
// Năm tab: Người dùng (khóa/mở khóa), Nhóm (gán/gỡ quyền quản lý), Tài liệu và Bài đăng
// (gỡ nội dung vi phạm), Báo cáo (hàng đợi báo cáo vi phạm). Dữ liệu lấy từ /api/admin/*; xóa nội dung dùng endpoint của module
// tương ứng (backend đã cho phép vai trò admin).
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Alert, Badge, Button, ButtonGroup, Card, Container, Form, Modal, Nav, Table } from 'react-bootstrap';
import AsyncState from '../components/AsyncState.jsx';
import EmptyState from '../components/EmptyState.jsx';
import LoadMore from '../components/LoadMore.jsx';
import LoadingSpinner from '../components/LoadingSpinner.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { api } from '../lib/api.js';
import { errorMessage } from '../lib/errors.js';
import usePagedList from '../hooks/usePagedList.js';
import '../styles/admin.css';

const TABS = [
  { key: 'users', label: 'Người dùng' },
  { key: 'groups', label: 'Nhóm' },
  { key: 'documents', label: 'Tài liệu' },
  { key: 'posts', label: 'Bài đăng' },
  { key: 'reports', label: 'Báo cáo' },
];

const REPORT_FILTERS = [
  { key: 'pending', label: 'Đang chờ' },
  { key: 'resolved', label: 'Đã xử lý' },
  { key: 'dismissed', label: 'Đã bỏ qua' },
];
// Khớp ràng buộc `reports.reason` ở migration 0008.
const REASON_LABELS = {
  copyright: 'Vi phạm bản quyền',
  inappropriate: 'Nội dung không phù hợp',
  spam: 'Spam',
  other: 'Lý do khác',
};
// `path`: trang xem nội dung; `api`: endpoint gỡ nội dung của module tương ứng.
const REPORT_TARGETS = {
  document: {
    label: 'Tài liệu',
    path: (r) => `/library/${r.target_id}`,
    api: (r) => `/documents/${r.target_id}`,
  },
  post: {
    label: 'Bài đăng',
    path: (r) => `/posts/${r.target_id}`,
    api: (r) => `/posts/${r.target_id}`,
  },
  comment: {
    label: 'Bình luận',
    path: (r) => `/posts/${r.target.post_id}`,
    api: (r) => `/posts/${r.target.post_id}/comments/${r.target_id}`,
  },
};

const TOAST_MS = 3000;

const fmtDate = (value) => (value ? new Date(value).toLocaleDateString('vi-VN') : '—');
const truncate = (text, max) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);

export default function Admin() {
  const { profile, loading } = useAuth();
  const [tab, setTab] = useState('users');

  if (loading) return <LoadingSpinner label="Đang kiểm tra quyền truy cập…" />;
  if (profile?.role !== 'admin') {
    return (
      <Container className="py-4">
        <EmptyState
          title="Chỉ quản trị viên mới vào được trang này"
          message="Tài khoản của bạn không có quyền quản trị."
        />
      </Container>
    );
  }

  return (
    <Container className="py-3 py-lg-4 admin-page">
      <header className="mb-3">
        <h1 className="h4 mb-1">Quản trị hệ thống</h1>
        <p className="text-body-secondary mb-0">Quản lý người dùng, nhóm, tài liệu, bài đăng và báo cáo vi phạm.</p>
      </header>

      <Nav variant="pills" activeKey={tab} onSelect={(k) => setTab(k ?? 'users')}
        className="admin-tabs mb-3" aria-label="Khu vực quản trị">
        {TABS.map((t) => (
          <Nav.Item key={t.key}>
            <Nav.Link eventKey={t.key} className="admin-tab">{t.label}</Nav.Link>
          </Nav.Item>
        ))}
      </Nav>

      {tab === 'users' && <UsersTab />}
      {tab === 'groups' && <GroupsTab />}
      {tab === 'documents' && <DocumentsTab />}
      {tab === 'posts' && <PostsTab />}
      {tab === 'reports' && <ReportsTab />}
    </Container>
  );
}

/** Ô tìm kiếm có trễ 300 ms, dùng chung cho các tab danh sách. */
function SearchBox({ value, onChange, placeholder, label }) {
  return (
    <Form onSubmit={(e) => e.preventDefault()} role="search" className="mb-3">
      <Form.Label visuallyHidden>{label}</Form.Label>
      <Form.Control
        type="search"
        value={value}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
        aria-label={label}
      />
    </Form>
  );
}

function useDebounced(value, delay = 300) {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(t);
  }, [value, delay]);
  return debounced;
}

/** Thông báo ngắn sau thao tác (thành công hoặc lỗi). */
function useToast() {
  const [toast, setToast] = useState(null);
  const timer = useRef(null);
  useEffect(() => () => clearTimeout(timer.current), []);
  const show = useCallback((text, variant = 'success') => {
    clearTimeout(timer.current);
    setToast({ text, variant });
    timer.current = setTimeout(() => setToast(null), TOAST_MS);
  }, []);
  const node = toast ? (
    <div className="admin-toast" role="status" aria-live="polite">
      <Alert variant={toast.variant} className="mb-0 py-2">{toast.text}</Alert>
    </div>
  ) : null;
  return { show, node };
}

function ListCard({ children }) {
  return <Card className="admin-card"><Card.Body className="p-0">{children}</Card.Body></Card>;
}

function UsersTab() {
  const [draft, setDraft] = useState('');
  const q = useDebounced(draft);
  const toast = useToast();
  const [busyId, setBusyId] = useState(null);
  const list = usePagedList(
    (page) => api(`/admin/users?page=${page}&q=${encodeURIComponent(q)}`),
    [q],
  );

  const toggleLock = async (user) => {
    setBusyId(user.id);
    try {
      const updated = await api(`/admin/users/${user.id}/lock`, {
        method: 'PATCH',
        body: { is_locked: !user.is_locked },
      });
      list.setItems((items) => items.map((u) => (u.id === updated.id ? { ...u, is_locked: updated.is_locked } : u)));
      toast.show(updated.is_locked ? `Đã khóa tài khoản ${user.full_name}.` : `Đã mở khóa tài khoản ${user.full_name}.`);
    } catch (e) {
      toast.show(errorMessage(e), 'danger');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <>
      <SearchBox value={draft} onChange={setDraft} label="Tìm người dùng theo họ tên"
        placeholder="Tìm theo họ tên…" />
      <AsyncState
        loading={list.loading}
        error={list.error}
        empty={list.items.length === 0}
        onRetry={list.retry}
        loadingLabel="Đang tải danh sách người dùng…"
        emptyTitle="Không có người dùng nào"
        emptyMessage={q ? 'Thử từ khóa khác.' : 'Chưa có ai đăng ký.'}
      >
        <ListCard>
          <Table responsive hover className="admin-table mb-0">
            <thead>
              <tr>
                <th scope="col">Họ tên</th>
                <th scope="col" className="d-none d-md-table-cell">Ngành</th>
                <th scope="col" className="d-none d-lg-table-cell">Tham gia</th>
                <th scope="col">Vai trò</th>
                <th scope="col"><span className="visually-hidden">Thao tác</span></th>
              </tr>
            </thead>
            <tbody>
              {list.items.map((u) => (
                <tr key={u.id}>
                  <td>
                    <div className="fw-semibold">{u.full_name}</div>
                    <div className="small text-body-secondary text-break">{u.email ?? '—'}</div>
                  </td>
                  <td className="d-none d-md-table-cell">
                    {u.major || '—'}{u.year ? <span className="text-body-secondary"> · năm {u.year}</span> : null}
                  </td>
                  <td className="d-none d-lg-table-cell">{fmtDate(u.created_at)}</td>
                  <td>
                    {u.role === 'admin' ? <Badge bg="primary">Quản trị</Badge> : <Badge bg="secondary">Sinh viên</Badge>}
                    {u.is_locked && <Badge bg="danger" className="ms-1">Đã khóa</Badge>}
                  </td>
                  <td className="text-end">
                    <Button
                      size="sm"
                      variant={u.is_locked ? 'outline-success' : 'outline-danger'}
                      disabled={busyId === u.id || u.role === 'admin'}
                      title={u.role === 'admin' ? 'Không khóa tài khoản quản trị' : undefined}
                      onClick={() => toggleLock(u)}
                    >
                      {u.is_locked ? 'Mở khóa' : 'Khóa'}
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </Table>
        </ListCard>
        <LoadMore hasMore={list.hasMore} loading={list.loadingMore} onLoadMore={list.loadMore} endLabel="Đã hết danh sách" />
      </AsyncState>
      {toast.node}
    </>
  );
}

function GroupsTab() {
  const [draft, setDraft] = useState('');
  const q = useDebounced(draft);
  const toast = useToast();
  const [openId, setOpenId] = useState(null);
  const list = usePagedList(
    (page) => api(`/admin/groups?page=${page}&q=${encodeURIComponent(q)}`),
    [q],
  );

  return (
    <>
      <SearchBox value={draft} onChange={setDraft} label="Tìm nhóm theo tên hoặc mã"
        placeholder="Tìm theo tên hoặc mã nhóm…" />
      <AsyncState
        loading={list.loading}
        error={list.error}
        empty={list.items.length === 0}
        onRetry={list.retry}
        loadingLabel="Đang tải danh sách nhóm…"
        emptyTitle="Không có nhóm nào"
        emptyMessage={q ? 'Thử từ khóa khác.' : 'Chạy npm run seed để tạo nhóm học phần.'}
      >
        <div className="d-flex flex-column gap-2">
          {list.items.map((g) => (
            <Card key={g.id} className="admin-card">
              <Card.Body>
                <div className="d-flex flex-wrap align-items-start gap-2">
                  <div className="flex-grow-1">
                    <div className="fw-semibold">{g.name}</div>
                    <div className="small text-body-secondary">
                      {g.code ?? '—'} · {g.type === 'course' ? 'Học phần' : 'Ngành'} · {g.member_count} thành viên
                      {g.pending_count > 0 && ` · ${g.pending_count} chờ duyệt`}
                    </div>
                    <div className="small mt-1">
                      Quản lý:{' '}
                      {g.managers.length === 0
                        ? <span className="text-body-secondary">chưa có</span>
                        : g.managers.map((m) => m.full_name ?? 'Không rõ').join(', ')}
                    </div>
                  </div>
                  <Button size="sm" variant="outline-primary"
                    aria-expanded={openId === g.id}
                    onClick={() => setOpenId(openId === g.id ? null : g.id)}>
                    {openId === g.id ? 'Đóng' : 'Gán quản lý'}
                  </Button>
                </div>
                {openId === g.id && (
                  <MembersEditor groupId={g.id} onChanged={list.reload} toast={toast} />
                )}
              </Card.Body>
            </Card>
          ))}
        </div>
        <LoadMore hasMore={list.hasMore} loading={list.loadingMore} onLoadMore={list.loadMore} endLabel="Đã hết danh sách" />
      </AsyncState>
      {toast.node}
    </>
  );
}

/** Danh sách thành viên đã duyệt của một nhóm, kèm nút gán/gỡ quyền quản lý (FR-ADM-03). */
function MembersEditor({ groupId, onChanged, toast }) {
  const [state, setState] = useState({ loading: true, error: null, items: [] });
  const [busyId, setBusyId] = useState(null);

  const load = useCallback(() => {
    setState({ loading: true, error: null, items: [] });
    api(`/groups/${groupId}/members`)
      .then((res) => setState({ loading: false, error: null, items: res.items ?? [] }))
      .catch((error) => setState({ loading: false, error, items: [] }));
  }, [groupId]);

  useEffect(() => { load(); }, [load]);

  const setRole = async (member, role) => {
    setBusyId(member.user_id);
    try {
      await api(`/admin/groups/${groupId}/managers/${member.user_id}`, { method: 'PATCH', body: { role } });
      setState((s) => ({
        ...s,
        items: s.items.map((m) => (m.user_id === member.user_id ? { ...m, role } : m)),
      }));
      toast.show(role === 'manager' ? 'Đã gán quyền quản lý nhóm.' : 'Đã gỡ quyền quản lý nhóm.');
      onChanged?.();
    } catch (e) {
      toast.show(errorMessage(e), 'danger');
    } finally {
      setBusyId(null);
    }
  };

  if (state.loading) return <div className="mt-3"><LoadingSpinner inline label="Đang tải thành viên…" /></div>;
  if (state.error) {
    return (
      <Alert variant="danger" className="mt-3 mb-0 py-2">
        {errorMessage(state.error)}{' '}
        <Button size="sm" variant="link" className="p-0 align-baseline" onClick={load}>Thử lại</Button>
      </Alert>
    );
  }
  if (state.items.length === 0) {
    return <p className="small text-body-secondary mt-3 mb-0">Nhóm chưa có thành viên đã duyệt.</p>;
  }

  return (
    <div className="mt-3 border-top pt-2">
      <div className="small text-body-secondary mb-2">Thành viên đã duyệt — bấm để gán hoặc gỡ quyền quản lý.</div>
      <ul className="list-unstyled mb-0 admin-members">
        {state.items.map((m) => {
          const name = m.user?.full_name ?? 'Không rõ';
          const isManager = m.role === 'manager';
          return (
            <li key={m.user_id} className="d-flex align-items-center justify-content-between gap-2 py-1">
              <span className="text-truncate">
                {name}
                {isManager && <Badge bg="success" className="ms-2">Quản lý</Badge>}
              </span>
              <Button size="sm" variant={isManager ? 'outline-secondary' : 'outline-primary'}
                disabled={busyId === m.user_id}
                aria-label={`${isManager ? 'Gỡ quyền quản lý của' : 'Gán quyền quản lý cho'} ${name}`}
                onClick={() => setRole(m, isManager ? 'member' : 'manager')}>
                {isManager ? 'Gỡ quyền' : 'Gán quản lý'}
              </Button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** Khung xác nhận cho thao tác gỡ nội dung (không thể hoàn tác). */
function ConfirmDelete({ target, onCancel, onConfirm, busy }) {
  return (
    <Modal show={Boolean(target)} onHide={onCancel} centered>
      <Modal.Header closeButton>
        <Modal.Title as="h2" className="h6 mb-0">Gỡ nội dung vi phạm?</Modal.Title>
      </Modal.Header>
      <Modal.Body>
        {target && <p className="mb-0">Bạn sắp gỡ: <strong>{target.label}</strong>. Thao tác này không hoàn tác được.</p>}
      </Modal.Body>
      <Modal.Footer>
        <Button variant="outline-secondary" onClick={onCancel} disabled={busy}>Hủy</Button>
        <Button variant="danger" onClick={onConfirm} disabled={busy}>Gỡ nội dung</Button>
      </Modal.Footer>
    </Modal>
  );
}

function DocumentsTab() {
  const [draft, setDraft] = useState('');
  const q = useDebounced(draft);
  const toast = useToast();
  const [target, setTarget] = useState(null);
  const [busy, setBusy] = useState(false);
  const list = usePagedList(
    (page) => api(`/admin/documents?page=${page}&q=${encodeURIComponent(q)}`),
    [q],
  );

  const remove = async () => {
    setBusy(true);
    try {
      await api(`/documents/${target.id}`, { method: 'DELETE' });
      list.setItems((items) => items.filter((d) => d.id !== target.id));
      toast.show('Đã gỡ tài liệu.');
      setTarget(null);
    } catch (e) {
      toast.show(errorMessage(e), 'danger');
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <SearchBox value={draft} onChange={setDraft} label="Tìm tài liệu theo tiêu đề"
        placeholder="Tìm theo tiêu đề tài liệu…" />
      <AsyncState
        loading={list.loading}
        error={list.error}
        empty={list.items.length === 0}
        onRetry={list.retry}
        loadingLabel="Đang tải danh sách tài liệu…"
        emptyTitle="Không có tài liệu nào"
        emptyMessage={q ? 'Thử từ khóa khác.' : 'Thư viện đang trống.'}
      >
        <ListCard>
          <Table responsive hover className="admin-table mb-0">
            <thead>
              <tr>
                <th scope="col">Tiêu đề</th>
                <th scope="col" className="d-none d-md-table-cell">Người tải</th>
                <th scope="col" className="d-none d-md-table-cell">Nhóm</th>
                <th scope="col" className="d-none d-lg-table-cell">Lượt tải</th>
                <th scope="col"><span className="visually-hidden">Thao tác</span></th>
              </tr>
            </thead>
            <tbody>
              {list.items.map((d) => (
                <tr key={d.id}>
                  <td>
                    <div className="fw-semibold">{d.title}</div>
                    <div className="small text-body-secondary">{d.file_type?.toUpperCase()} · {fmtDate(d.created_at)}</div>
                  </td>
                  <td className="d-none d-md-table-cell">{d.uploader?.full_name ?? '—'}</td>
                  <td className="d-none d-md-table-cell">{d.group?.name ?? '—'}</td>
                  <td className="d-none d-lg-table-cell">{d.download_count}</td>
                  <td className="text-end">
                    <Button size="sm" variant="outline-danger"
                      onClick={() => setTarget({ id: d.id, label: d.title })}>Gỡ</Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </Table>
        </ListCard>
        <LoadMore hasMore={list.hasMore} loading={list.loadingMore} onLoadMore={list.loadMore} endLabel="Đã hết danh sách" />
      </AsyncState>
      <ConfirmDelete target={target} busy={busy} onCancel={() => setTarget(null)} onConfirm={remove} />
      {toast.node}
    </>
  );
}

function PostsTab() {
  const [draft, setDraft] = useState('');
  const q = useDebounced(draft);
  const toast = useToast();
  const [target, setTarget] = useState(null);
  const [busy, setBusy] = useState(false);
  const list = usePagedList(
    (page) => api(`/admin/posts?page=${page}&q=${encodeURIComponent(q)}`),
    [q],
  );

  const remove = async () => {
    setBusy(true);
    try {
      await api(`/posts/${target.id}`, { method: 'DELETE' });
      list.setItems((items) => items.filter((p) => p.id !== target.id));
      toast.show('Đã gỡ bài đăng.');
      setTarget(null);
    } catch (e) {
      toast.show(errorMessage(e), 'danger');
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <SearchBox value={draft} onChange={setDraft} label="Tìm bài đăng theo nội dung"
        placeholder="Tìm theo nội dung bài đăng…" />
      <AsyncState
        loading={list.loading}
        error={list.error}
        empty={list.items.length === 0}
        onRetry={list.retry}
        loadingLabel="Đang tải danh sách bài đăng…"
        emptyTitle="Không có bài đăng nào"
        emptyMessage={q ? 'Thử từ khóa khác.' : 'Bảng tin đang trống.'}
      >
        <ListCard>
          <Table responsive hover className="admin-table mb-0">
            <thead>
              <tr>
                <th scope="col">Nội dung</th>
                <th scope="col" className="d-none d-md-table-cell">Tác giả</th>
                <th scope="col" className="d-none d-lg-table-cell">Đăng lúc</th>
                <th scope="col"><span className="visually-hidden">Thao tác</span></th>
              </tr>
            </thead>
            <tbody>
              {list.items.map((p) => (
                <tr key={p.id}>
                  <td>
                    <div className="admin-post-content">{p.content}</div>
                    <div className="small text-body-secondary">
                      {p.group ? `Nhóm: ${p.group.name}` : 'Bài cá nhân'}
                      {p.image_urls?.length ? ` · ${p.image_urls.length} ảnh` : ''}
                    </div>
                  </td>
                  <td className="d-none d-md-table-cell">{p.author?.full_name ?? '—'}</td>
                  <td className="d-none d-lg-table-cell">{fmtDate(p.created_at)}</td>
                  <td className="text-end">
                    <Button size="sm" variant="outline-danger"
                      onClick={() => setTarget({ id: p.id, label: truncate(p.content, 80) })}>Gỡ</Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </Table>
        </ListCard>
        <LoadMore hasMore={list.hasMore} loading={list.loadingMore} onLoadMore={list.loadMore} endLabel="Đã hết danh sách" />
      </AsyncState>
      <ConfirmDelete target={target} busy={busy} onCancel={() => setTarget(null)} onConfirm={remove} />
      {toast.node}
    </>
  );
}

/** Hàng đợi báo cáo vi phạm (FR-ADM-04). */
function ReportsTab() {
  const [status, setStatus] = useState('pending');
  const toast = useToast();
  const [target, setTarget] = useState(null);
  const [busyId, setBusyId] = useState(null);
  const list = usePagedList(
    (page) => api(`/admin/reports?status=${status}&page=${page}`),
    [status],
  );

  // `remove`: gỡ nội dung trước rồi mới đóng báo cáo. Nếu bước đóng lỗi, báo cáo vẫn nằm trong
  // hàng đợi với ghi chú "nội dung đã bị xóa" để đóng lại.
  const handle = async (report, next, { remove = false } = {}) => {
    setBusyId(report.id);
    try {
      if (remove) await api(REPORT_TARGETS[report.target_type].api(report), { method: 'DELETE' });
      await api(`/admin/reports/${report.id}`, { method: 'PATCH', body: { status: next } });
      if (remove) toast.show('Đã gỡ nội dung và đóng báo cáo.');
      else toast.show(next === 'resolved' ? 'Đã đánh dấu là đã xử lý.' : 'Đã bỏ qua báo cáo.');
    } catch (e) {
      toast.show(errorMessage(e), 'danger');
    } finally {
      setTarget(null);
      setBusyId(null);
      // Tải lại từ đầu: một lần xử lý có thể đóng nhiều báo cáo và làm lệch phân trang.
      list.reload();
    }
  };

  return (
    <>
      <ButtonGroup size="sm" className="admin-filter mb-3" aria-label="Lọc theo trạng thái">
        {REPORT_FILTERS.map((f) => (
          <Button key={f.key} variant={status === f.key ? 'primary' : 'outline-primary'}
            aria-pressed={status === f.key} onClick={() => setStatus(f.key)}>
            {f.label}
          </Button>
        ))}
      </ButtonGroup>
      <AsyncState
        loading={list.loading}
        error={list.error}
        empty={list.items.length === 0}
        onRetry={list.retry}
        loadingLabel="Đang tải danh sách báo cáo…"
        emptyTitle="Không có báo cáo nào"
        emptyMessage={status === 'pending' ? 'Hàng đợi đang trống.' : 'Chưa có báo cáo ở trạng thái này.'}
      >
        <div className="d-flex flex-column gap-2">
          {list.items.map((r) => {
            const type = REPORT_TARGETS[r.target_type];
            return (
              <Card key={r.id} className="admin-card">
                <Card.Body>
                  <div className="d-flex flex-wrap align-items-center gap-2 mb-2">
                    <Badge bg="secondary">{type.label}</Badge>
                    <Badge bg="warning" text="dark">{REASON_LABELS[r.reason] ?? r.reason}</Badge>
                    <span className="small text-body-secondary">
                      {r.reporter?.full_name ?? 'Không rõ'} báo cáo ngày {fmtDate(r.created_at)}
                    </span>
                  </div>
                  {r.target ? (
                    <>
                      <div className="admin-post-content fw-semibold">{r.target.label}</div>
                      <div className="small text-body-secondary">
                        Của {r.target.author?.full_name ?? 'Không rõ'} · <Link to={type.path(r)}>Xem nội dung</Link>
                      </div>
                    </>
                  ) : (
                    <div className="text-body-secondary">Nội dung đã bị xóa.</div>
                  )}
                  {r.detail && <p className="small mt-2 mb-0 text-break">Mô tả: {r.detail}</p>}
                  {r.status !== 'pending' ? (
                    <div className="small text-body-secondary mt-2">
                      {r.status === 'resolved' ? 'Xử lý' : 'Bỏ qua'} bởi {r.resolved_by?.full_name ?? 'Không rõ'}
                      {' '}ngày {fmtDate(r.resolved_at)}
                    </div>
                  ) : (
                    <div className="d-flex flex-wrap justify-content-end gap-2 mt-2">
                      <Button size="sm" variant="outline-secondary" disabled={busyId !== null}
                        onClick={() => handle(r, 'dismissed')}>Bỏ qua</Button>
                      <Button size="sm" variant="outline-success" disabled={busyId !== null}
                        onClick={() => handle(r, 'resolved')}>Đã xử lý</Button>
                      {r.target && (
                        <Button size="sm" variant="outline-danger" disabled={busyId !== null}
                          onClick={() => setTarget({ report: r, label: truncate(r.target.label, 80) })}>
                          Gỡ nội dung
                        </Button>
                      )}
                    </div>
                  )}
                </Card.Body>
              </Card>
            );
          })}
        </div>
        <LoadMore hasMore={list.hasMore} loading={list.loadingMore} onLoadMore={list.loadMore} endLabel="Đã hết danh sách" />
      </AsyncState>
      <ConfirmDelete target={target} busy={busyId !== null} onCancel={() => setTarget(null)}
        onConfirm={() => handle(target.report, 'resolved', { remove: true })} />
      {toast.node}
    </>
  );
}
