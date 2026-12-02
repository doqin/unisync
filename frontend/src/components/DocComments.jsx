// Thảo luận dưới tài liệu – phụ trách: Đức Trọng (ImDT06).
// Kiểu Facebook: bong bóng xám, dòng "thời gian · Trả lời" bên dưới, phản hồi một cấp nối bằng nhánh cây,
// thu gọn thành "Xem N phản hồi". Enter để gửi, Shift+Enter xuống dòng, Esc để hủy.
// Menu ⋯: chỉnh sửa (người viết), xóa (người viết hoặc Admin).
// Có bộ lọc/sắp xếp, tải từng đợt bình luận gốc (thứ tự do server trả về); phản hồi xếp cũ → mới.
// Gửi và sửa hiện ngay, lưu ở sau; lỗi thì trả lại như cũ và giữ nội dung đã nhập.
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Alert, Button, Card, Dropdown, Modal } from 'react-bootstrap';
import { api } from '../lib/api.js';
import { countRoots } from '../lib/comments.js';
import { formatFullDateTime, formatRelativeTime } from '../lib/time.js';
import { useAuth } from '../context/AuthContext.jsx';
import Avatar from './Avatar.jsx';
import FilterDropdown from './FilterDropdown.jsx';

const MAX = 1000;
const FIRST_PAGE = 3; // số bình luận gốc hiện lúc đầu
const MORE_PAGE = 10; // mỗi lần "Xem thêm bình luận"
const SORTS = [
  { value: 'newest', label: 'Mới nhất' },
  { value: 'oldest', label: 'Cũ nhất' },
  { value: 'replies', label: 'Nhiều phản hồi nhất' },
  { value: 'mine', label: 'Có tôi tham gia' },
];

/** Ô nhập bo tròn có nút gửi bên trong, tự cao theo số dòng (tối đa 6). */
function PillInput({ value, onChange, onSubmit, onCancel, disabled, sendLabel = 'Gửi', ...props }) {
  function onKeyDown(e) {
    if (e.nativeEvent.isComposing) return; // Enter đang chốt chữ của bộ gõ tiếng Việt
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      onSubmit();
    } else if (e.key === 'Escape' && onCancel) {
      e.preventDefault();
      onCancel();
    }
  }
  const rows = Math.min(value.split('\n').length, 6);
  const canSend = Boolean(value.trim()) && !disabled;
  return (
    <div className={`lib-pill ${disabled ? 'is-disabled' : ''}`}>
      <textarea rows={rows} maxLength={MAX} className="lib-pill-input" value={value} disabled={disabled}
        onChange={(e) => onChange(e.target.value)} onKeyDown={onKeyDown}
        // Mở ô có sẵn chữ (trả lời, sửa) thì đặt con trỏ ở cuối.
        onFocus={(e) => e.target.setSelectionRange(e.target.value.length, e.target.value.length)} {...props} />
      <button type="button" className="lib-pill-send" onClick={onSubmit} disabled={!canSend} aria-label={sendLabel}>
        <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
          <path d="M3.4 20.4 21 12 3.4 3.6 3.4 10l12.6 2-12.6 2z" />
        </svg>
      </button>
    </div>
  );
}

/** Tên được gắn ở đầu phản hồi ("@Tên …") hiện đậm như Facebook. */
function CommentText({ content, names }) {
  const hit = content.startsWith('@') && names.find((n) => content.startsWith(`@${n}`));
  if (!hit) return content;
  return <><strong>{hit}</strong>{content.slice(hit.length + 1)}</>;
}

export default function DocComments({ documentId }) {
  const { user, profile } = useAuth();
  const [items, setItems] = useState(null); // null: đang tải
  const [total, setTotal] = useState(0);
  const [loadErr, setLoadErr] = useState('');
  const [sort, setSort] = useState('newest');
  const [fetched, setFetched] = useState(0); // số bình luận gốc đã nhận từ server (mốc cho đợt sau)
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [err, setErr] = useState('');
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [reply, setReply] = useState(null); // { parentId, key, to, text }: ô trả lời đang mở
  const [expanded, setExpanded] = useState({}); // bình luận gốc đang mở phản hồi
  const [editing, setEditing] = useState(null); // { id, text }
  const [target, setTarget] = useState(null); // bình luận đang chờ xác nhận xóa
  const [deleting, setDeleting] = useState(false);
  const [, setTick] = useState(0);

  // Vẽ lại mỗi phút để "1 phút" tự cập nhật.
  useEffect(() => {
    const t = setInterval(() => setTick((n) => n + 1), 60000);
    return () => clearInterval(t);
  }, []);

  // Tăng mỗi lần tải lại danh sách (đổi bộ lọc, thử lại): kết quả của yêu cầu cũ không được trộn vào danh sách mới.
  const generation = useRef(0);

  const load = useCallback(() => {
    generation.current += 1;
    let alive = true;
    setItems(null); setLoadErr('');
    setReply(null); setEditing(null); setHasMore(false);
    api(`/documents/${documentId}/comments?limit=${FIRST_PAGE}&sort=${sort}`)
      .then((r) => {
        if (!alive) return;
        setItems(r.items); setTotal(r.total); setHasMore(Boolean(r.has_more));
        setFetched(countRoots(r.items));
      })
      .catch((e) => alive && setLoadErr(e.message));
    return () => { alive = false; };
  }, [documentId, sort]);
  useEffect(load, [load]);

  async function loadMore() {
    const gen = generation.current;
    setLoadingMore(true); setErr('');
    try {
      const r = await api(`/documents/${documentId}/comments?limit=${MORE_PAGE}&sort=${sort}&offset=${fetched}`);
      if (gen !== generation.current) return;
      setItems((list) => {
        const have = new Set(list.map((c) => c.id));
        return [...list, ...r.items.filter((c) => !have.has(c.id))];
      });
      setTotal(r.total);
      setHasMore(Boolean(r.has_more));
      setFetched((n) => n + countRoots(r.items));
    } catch (e) {
      if (gen === generation.current) setErr(`Chưa tải được thêm bình luận: ${e.message}`);
    } finally {
      setLoadingMore(false);
    }
  }

  /** Hiện bình luận ngay rồi lưu; trả false nếu lỗi (đã gỡ ra) để nơi gọi trả nội dung về ô nhập. */
  async function post(content, parentId) {
    const temp = {
      id: `temp-${Date.now()}`, author_id: user.id, content, parent_id: parentId, created_at: new Date().toISOString(),
      author: { full_name: profile?.full_name, avatar_url: profile?.avatar_url }, pending: true,
    };
    const gen = generation.current;
    setErr(''); setSending(true);
    setItems((list) => (parentId || sort === 'oldest' ? [...list, temp] : [temp, ...list]));
    setTotal((n) => n + 1);
    try {
      const body = parentId ? { content, parent_id: parentId } : { content };
      const saved = await api(`/documents/${documentId}/comments`, { method: 'POST', body });
      setItems((list) => list && list.map((c) => (c.id === temp.id ? saved : c)));
      return true;
    } catch (e) {
      setItems((list) => list && list.filter((c) => c.id !== temp.id));
      if (gen === generation.current) setTotal((n) => n - 1);
      setErr(`Chưa gửi được bình luận: ${e.message}`);
      return false;
    } finally {
      setSending(false);
    }
  }

  async function send() {
    const content = text.trim();
    if (!content || sending || !items) return;
    setText('');
    if (!(await post(content))) setText((cur) => cur || content);
  }

  function openReply(c, rootId) {
    const to = c.author?.full_name ?? 'Người dùng';
    setExpanded((x) => ({ ...x, [rootId]: true }));
    // Trả lời chính bình luận gốc thì không cần gắn tên; trả lời một phản hồi thì gắn tên người đó.
    setReply({ parentId: rootId, key: c.id, to, text: c.id === rootId ? '' : `@${to} ` });
  }

  async function sendReply() {
    const content = reply.text.trim();
    if (!content || content === `@${reply.to}` || sending) return;
    const current = reply;
    setReply(null);
    if (!(await post(content, current.parentId))) setReply((cur) => cur ?? current);
  }

  async function saveEdit() {
    const content = editing.text.trim();
    const before = items.find((c) => c.id === editing.id);
    if (!content || !before) return;
    setEditing(null); setErr('');
    if (content === before.content) return;
    const patch = (changes) => setItems((list) => list && list.map((c) => (c.id === before.id ? { ...c, ...changes } : c)));
    patch({ content, pending: true });
    try {
      await api(`/documents/${documentId}/comments/${before.id}`, { method: 'PATCH', body: { content } });
      patch({ pending: false });
    } catch (e) {
      patch({ content: before.content, pending: false });
      setEditing({ id: before.id, text: content });
      setErr(`Chưa sửa được bình luận: ${e.message}`);
    }
  }

  // Xóa không hoàn tác được nên chờ server xác nhận rồi mới gỡ khỏi danh sách.
  async function remove() {
    setDeleting(true); setErr('');
    try {
      await api(`/documents/${documentId}/comments/${target.id}`, { method: 'DELETE' });
      // Xóa bình luận gốc thì các phản hồi cũng bị xóa (khóa ngoại cascade).
      const gone = (c) => c.id === target.id || c.parent_id === target.id;
      const removed = items.filter(gone).length;
      setItems((list) => list.filter((c) => !gone(c)));
      if (!target.parent_id || !items.some((c) => c.id === target.parent_id)) setFetched((n) => Math.max(0, n - 1));
      setTotal((n) => n - removed);
      if (reply?.parentId === target.id) setReply(null);
    } catch (e) {
      setErr(`Chưa xóa được bình luận: ${e.message}`);
    } finally {
      setDeleting(false);
      setTarget(null);
    }
  }

  // Phản hồi mà bình luận gốc không nằm trong danh sách (quá 100 mới nhất) thì hiện như bình luận gốc.
  const list = items ?? [];
  const ids = new Set(list.map((c) => c.id));
  const roots = list.filter((c) => !c.parent_id || !ids.has(c.parent_id));
  const repliesOf = (id) => list.filter((c) => c.parent_id === id);
  // Tên dài trước để "@Nguyễn Văn An" không bị khớp nhầm thành "@Nguyễn Văn".
  const names = [...new Set(list.map((c) => c.author?.full_name).filter(Boolean))].sort((a, b) => b.length - a.length);

  function renderComment(c, rootId) {
    const mine = c.author_id === user?.id;
    const canDelete = mine || profile?.role === 'admin';
    const isReply = c.id !== rootId;
    const name = c.author?.full_name ?? 'Người dùng';
    return (
      <div className={`lib-cmt ${c.pending ? 'is-pending' : ''}`}>
        <Link to={`/u/${c.author_id}`} className="lib-cmt-avatar" aria-hidden="true" tabIndex={-1}>
          <Avatar src={c.author?.avatar_url} name={name} size={isReply ? 28 : 36} decorative />
        </Link>
        <div className="lib-cmt-main">
          {editing?.id === c.id ? (
            <>
              <PillInput value={editing.text} autoFocus aria-label="Sửa bình luận" sendLabel="Lưu"
                onChange={(v) => setEditing({ id: c.id, text: v })}
                onSubmit={saveEdit} onCancel={() => setEditing(null)} />
              <div className="lib-cmt-meta">
                <span>Nhấn Esc để <button type="button" className="lib-cmt-link" onClick={() => setEditing(null)}>hủy</button></span>
              </div>
            </>
          ) : (
            <>
              <div className="lib-cmt-line">
                <div className="lib-cmt-bubble">
                  <Link to={`/u/${c.author_id}`} className="lib-cmt-name">{name}</Link>
                  <div className="lib-cmt-text"><CommentText content={c.content} names={names} /></div>
                </div>
                {!c.pending && canDelete && (
                  <Dropdown align="end" className="lib-cmt-menu">
                    <Dropdown.Toggle as="button" type="button" bsPrefix="lib-cmt-more" aria-label={`Tùy chọn bình luận của ${name}`}>
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                        <circle cx="5" cy="12" r="2" /><circle cx="12" cy="12" r="2" /><circle cx="19" cy="12" r="2" />
                      </svg>
                    </Dropdown.Toggle>
                    <Dropdown.Menu className="lib-cmt-dropdown">
                      {mine && <Dropdown.Item as="button" onClick={() => setEditing({ id: c.id, text: c.content })}>Chỉnh sửa</Dropdown.Item>}
                      <Dropdown.Item as="button" className="text-danger" onClick={() => setTarget(c)}>Xóa</Dropdown.Item>
                    </Dropdown.Menu>
                  </Dropdown>
                )}
              </div>
              <div className="lib-cmt-meta">
                {c.pending ? <span>Đang gửi…</span> : (
                  <>
                    <time dateTime={c.created_at} title={formatFullDateTime(c.created_at)}>
                      {formatRelativeTime(c.created_at).replace(' trước', '')}
                    </time>
                    <button type="button" className="lib-cmt-action" onClick={() => openReply(c, rootId)}>Trả lời</button>
                  </>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    );
  }

  return (
    <Card as="section" className="lib-panel mt-3" aria-labelledby="doc-comments-title">
      <Card.Body className="p-3 p-sm-4">
        <div className="d-flex align-items-center justify-content-between gap-2 mb-3">
          <h2 id="doc-comments-title" className="h6 fw-bold mb-0">Thảo luận{items ? ` (${total})` : ''}</h2>
          {total > 0 && (
            <FilterDropdown id="doc-comment-sort" label="Lọc bình luận" value={sort} options={SORTS}
              onChange={setSort} className="lib-cmt-sort" />
          )}
        </div>

        <div className="lib-cmt lib-cmt-composer">
          <span className="lib-cmt-avatar"><Avatar src={profile?.avatar_url} name={profile?.full_name} size={36} decorative /></span>
          <div className="lib-cmt-main">
            <PillInput value={text} onChange={setText} onSubmit={send} disabled={!items || sending} sendLabel="Gửi bình luận"
              placeholder="Viết bình luận hoặc câu hỏi…" aria-label="Viết bình luận" />
            {text.length > MAX - 100 && <div className="lib-cmt-meta">{text.length}/{MAX}</div>}
          </div>
        </div>

        {err && (
          <div className="lib-notice-pill lib-notice-error lib-cmt-error" role="alert">
            <span className="lib-notice-icon" aria-hidden="true">
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round">
                <path d="M12 7v6M12 17h.01" />
              </svg>
            </span>
            <span className="flex-grow-1">{err}</span>
            <button type="button" className="lib-notice-close" onClick={() => setErr('')} aria-label="Đóng thông báo lỗi">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" aria-hidden="true">
                <path d="M6 6l12 12M18 6L6 18" />
              </svg>
            </button>
          </div>
        )}
        {loadErr && (
          <Alert variant="danger" className="d-flex align-items-center justify-content-between gap-2 py-2">
            <span>Không tải được thảo luận: {loadErr}</span>
            <Button size="sm" variant="outline-danger" onClick={load}>Thử lại</Button>
          </Alert>
        )}
        {!items && !loadErr && <div className="lib-skeleton" style={{ height: 56 }} aria-label="Đang tải thảo luận" />}
        {items?.length === 0 && (
          <p className="text-muted small mb-0">
            {sort === 'mine' && total > 0 ? 'Bạn chưa tham gia bình luận nào.' : 'Chưa có bình luận. Hãy đặt câu hỏi đầu tiên.'}
          </p>
        )}

        {roots.map((root) => {
          const replies = repliesOf(root.id);
          const replying = reply?.parentId === root.id;
          const open = expanded[root.id] || replying;
          const showTree = replies.length > 0 || replying;
          return (
            <div key={root.id} className={`lib-thread ${showTree ? 'has-children' : ''}`}>
              {renderComment(root, root.id)}
              {showTree && (
                <div className="lib-thread-children">
                  {!open && (
                    <div className="lib-thread-child">
                      <button type="button" className="lib-thread-toggle" onClick={() => setExpanded((x) => ({ ...x, [root.id]: true }))}>
                        {replies.length > 1 ? `Xem tất cả ${replies.length} phản hồi` : 'Xem 1 phản hồi'}
                      </button>
                    </div>
                  )}
                  {open && replies.map((c) => <div key={c.id} className="lib-thread-child">{renderComment(c, root.id)}</div>)}
                  {replying && (
                    <div className="lib-thread-child">
                      <div className="lib-cmt">
                        <span className="lib-cmt-avatar"><Avatar src={profile?.avatar_url} name={profile?.full_name} size={28} decorative /></span>
                        <div className="lib-cmt-main">
                          <PillInput key={reply.key} value={reply.text} autoFocus disabled={sending} sendLabel="Gửi phản hồi"
                            placeholder={`Trả lời ${reply.to}…`} aria-label={`Trả lời ${reply.to}`}
                            onChange={(v) => setReply((r) => ({ ...r, text: v }))}
                            onSubmit={sendReply} onCancel={() => setReply(null)} />
                          <div className="lib-cmt-meta">
                            <span>Nhấn Esc để <button type="button" className="lib-cmt-link" onClick={() => setReply(null)}>hủy</button></span>
                          </div>
                        </div>
                      </div>
                    </div>
                  )}
                  {open && !replying && replies.length > 0 && (
                    <div className="lib-thread-child">
                      <button type="button" className="lib-thread-toggle" onClick={() => setExpanded((x) => ({ ...x, [root.id]: false }))}>
                        Ẩn phản hồi
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })}
        {hasMore && (
          <button type="button" className="lib-thread-toggle" onClick={loadMore} disabled={loadingMore}>
            {loadingMore ? 'Đang tải…' : 'Xem thêm bình luận'}
          </button>
        )}
      </Card.Body>

      <Modal show={Boolean(target)} onHide={() => !deleting && setTarget(null)} centered>
        <Modal.Header closeButton={!deleting}>
          <Modal.Title as="h2" className="h5">Xóa bình luận này?</Modal.Title>
        </Modal.Header>
        <Modal.Body>
          <div className="text-break" style={{ whiteSpace: 'pre-wrap' }}>{target?.content}</div>
          {target && repliesOf(target.id).length > 0 && (
            <p className="small text-danger mt-2 mb-0">{repliesOf(target.id).length} phản hồi của bình luận này cũng bị xóa.</p>
          )}
        </Modal.Body>
        <Modal.Footer>
          <Button variant="outline-secondary" onClick={() => setTarget(null)} disabled={deleting}>Hủy</Button>
          <Button variant="danger" onClick={remove} disabled={deleting}>{deleting ? 'Đang xóa…' : 'Xóa'}</Button>
        </Modal.Footer>
      </Modal>
    </Card>
  );
}
