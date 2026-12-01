// Thảo luận dưới tài liệu – phụ trách: Đức Trọng (ImDT06).
// Enter để gửi, Shift+Enter xuống dòng. Trả lời một cấp dưới bình luận gốc. Menu ⋯: chỉnh sửa (người viết), xóa (người viết hoặc Admin).
// Gửi và sửa hiện ngay, lưu ở sau; lỗi thì trả lại như cũ và giữ nội dung đã nhập.
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Alert, Button, Card, Dropdown, Form, Modal } from 'react-bootstrap';
import { api } from '../lib/api.js';
import { formatFullDateTime, formatRelativeTime } from '../lib/time.js';
import { useAuth } from '../context/AuthContext.jsx';
import Avatar from './Avatar.jsx';

/** Ô nhập tự cao theo số dòng. `isComposing`: Enter đang chốt chữ của bộ gõ thì không gửi. */
function CommentInput({ value, onChange, onSubmit, onCancel, ...props }) {
  function onKeyDown(e) {
    if (e.nativeEvent.isComposing) return;
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      onSubmit();
    } else if (e.key === 'Escape' && onCancel) {
      e.preventDefault();
      onCancel();
    }
  }
  const rows = Math.min(value.split('\n').length, 6);
  return (
    <Form.Control as="textarea" rows={rows} maxLength={1000} className="lib-comment-input"
      value={value} onChange={(e) => onChange(e.target.value)} onKeyDown={onKeyDown} {...props} />
  );
}

export default function DocComments({ documentId }) {
  const { user, profile } = useAuth();
  const [items, setItems] = useState(null); // null: đang tải
  const [total, setTotal] = useState(0);
  const [loadErr, setLoadErr] = useState('');
  const [err, setErr] = useState('');
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [reply, setReply] = useState(null); // { parentId, to, text }: ô trả lời đang mở
  const [editing, setEditing] = useState(null); // { id, text }
  const [target, setTarget] = useState(null); // bình luận đang chờ xác nhận xóa
  const [deleting, setDeleting] = useState(false);
  const [, setTick] = useState(0);

  // Vẽ lại mỗi phút để "1 phút trước" tự cập nhật.
  useEffect(() => {
    const t = setInterval(() => setTick((n) => n + 1), 60000);
    return () => clearInterval(t);
  }, []);

  const load = useCallback(() => {
    let alive = true;
    setItems(null); setLoadErr('');
    api(`/documents/${documentId}/comments`)
      .then((r) => { if (alive) { setItems(r.items); setTotal(r.total); } })
      .catch((e) => alive && setLoadErr(e.message));
    return () => { alive = false; };
  }, [documentId]);
  useEffect(load, [load]);

  /** Hiện bình luận ngay rồi lưu; trả false nếu lỗi (đã gỡ ra) để nơi gọi trả nội dung về ô nhập. */
  async function post(content, parentId) {
    const temp = {
      id: `temp-${Date.now()}`, author_id: user.id, content, parent_id: parentId, created_at: new Date().toISOString(),
      author: { full_name: profile?.full_name, avatar_url: profile?.avatar_url }, pending: true,
    };
    setErr(''); setSending(true);
    setItems((list) => [...list, temp]);
    setTotal((n) => n + 1);
    try {
      const body = parentId ? { content, parent_id: parentId } : { content };
      const saved = await api(`/documents/${documentId}/comments`, { method: 'POST', body });
      setItems((list) => list.map((c) => (c.id === temp.id ? saved : c)));
      return true;
    } catch (e) {
      setItems((list) => list.filter((c) => c.id !== temp.id));
      setTotal((n) => n - 1);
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

  async function sendReply() {
    const content = reply.text.trim();
    if (!content || sending) return;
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
    const patch = (changes) => setItems((list) => list.map((c) => (c.id === before.id ? { ...c, ...changes } : c)));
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
      const gone = (c) => c.id === target.id || c.parent_id === target.id;
      const removed = items.filter(gone).length;
      setItems((list) => list.filter((c) => !gone(c)));
      setTotal((n) => n - removed);
      if (reply?.parentId === target.id) setReply(null);
    } catch (e) {
      setErr(`Chưa xóa được bình luận: ${e.message}`);
    } finally {
      setDeleting(false);
      setTarget(null);
    }
  }

  // Bình luận mà bình luận gốc không nằm trong danh sách (quá 100 mới nhất) thì hiện như bình luận gốc.
  const ids = new Set((items ?? []).map((c) => c.id));
  const roots = (items ?? []).filter((c) => !c.parent_id || !ids.has(c.parent_id));
  const repliesOf = (id) => (items ?? []).filter((c) => c.parent_id === id);

  function renderComment(c, rootId) {
    const mine = c.author_id === user?.id;
    const canDelete = mine || profile?.role === 'admin';
    const isEditing = editing?.id === c.id;
    return (
      <div className={`lib-fb-comment ${c.pending ? 'opacity-50' : ''}`}>
        <Link to={`/u/${c.author_id}`} aria-hidden="true" tabIndex={-1}>
          <Avatar src={c.author?.avatar_url} name={c.author?.full_name} size={c.parent_id ? 28 : 36} decorative />
        </Link>
        <div className={`lib-min-w-0 ${isEditing ? 'flex-grow-1' : ''}`}>
          {isEditing ? (
            <>
              <CommentInput value={editing.text} autoFocus aria-label="Sửa bình luận"
                onChange={(v) => setEditing({ id: c.id, text: v })}
                onSubmit={saveEdit} onCancel={() => setEditing(null)} />
              <div className="lib-comment-meta">
                Nhấn Enter để lưu, Esc để{' '}
                <button type="button" className="lib-comment-link" onClick={() => setEditing(null)}>hủy</button>
              </div>
            </>
          ) : (
            <>
              <div className="d-flex align-items-center gap-1">
                <div className="lib-bubble">
                  <Link to={`/u/${c.author_id}`} className="lib-bubble-name">
                    {c.author?.full_name ?? 'Người dùng'}
                  </Link>
                  <div className="text-break" style={{ whiteSpace: 'pre-wrap' }}>{c.content}</div>
                </div>
                {!c.pending && canDelete && (
                  <Dropdown className="lib-comment-menu">
                    <Dropdown.Toggle as="button" type="button" bsPrefix="lib-comment-more"
                      aria-label="Tùy chọn bình luận">
                      <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                        <circle cx="5" cy="12" r="2" /><circle cx="12" cy="12" r="2" /><circle cx="19" cy="12" r="2" />
                      </svg>
                    </Dropdown.Toggle>
                    <Dropdown.Menu>
                      {mine && (
                        <Dropdown.Item as="button" onClick={() => setEditing({ id: c.id, text: c.content })}>
                          Chỉnh sửa
                        </Dropdown.Item>
                      )}
                      <Dropdown.Item as="button" onClick={() => setTarget(c)}>Xóa</Dropdown.Item>
                    </Dropdown.Menu>
                  </Dropdown>
                )}
              </div>
              <div className="lib-comment-meta">
                {c.pending ? 'Đang gửi…' : (
                  <time dateTime={c.created_at} title={formatFullDateTime(c.created_at)}>
                    {formatRelativeTime(c.created_at)}
                  </time>
                )}
                {!c.pending && (
                  <button type="button" className="lib-comment-reply"
                    onClick={() => setReply({ parentId: rootId, to: c.author?.full_name ?? 'Người dùng', text: '' })}>
                    Trả lời
                  </button>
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
        <h2 id="doc-comments-title" className="h6 fw-bold mb-3">Thảo luận{items ? ` (${total})` : ''}</h2>

        {loadErr && (
          <Alert variant="danger" className="d-flex align-items-center justify-content-between gap-2 py-2">
            <span>Không tải được thảo luận: {loadErr}</span>
            <Button size="sm" variant="outline-danger" onClick={load}>Thử lại</Button>
          </Alert>
        )}
        {!items && !loadErr && <div className="lib-skeleton" style={{ height: 56 }} aria-label="Đang tải thảo luận" />}
        {items?.length === 0 && <p className="text-muted small">Chưa có bình luận. Hãy đặt câu hỏi đầu tiên.</p>}

        {roots.length > 0 && (
          <ul className="list-unstyled mb-0">
            {roots.map((root) => (
              <li key={root.id}>
                {renderComment(root, root.id)}
                {(repliesOf(root.id).length > 0 || reply?.parentId === root.id) && (
                  <div className="lib-replies">
                    {repliesOf(root.id).map((c) => <div key={c.id}>{renderComment(c, root.id)}</div>)}
                    {reply?.parentId === root.id && (
                      <div className="d-flex align-items-start gap-2 mb-2">
                        <Avatar src={profile?.avatar_url} name={profile?.full_name} size={28} decorative />
                        <div className="flex-grow-1 lib-min-w-0">
                          <div className="d-flex align-items-end gap-2">
                            <CommentInput key={reply.to} value={reply.text} autoFocus
                              placeholder={`Viết phản hồi cho ${reply.to}…`} aria-label={`Trả lời ${reply.to}`}
                              onChange={(v) => setReply((r) => ({ ...r, text: v }))}
                              onSubmit={sendReply} onCancel={() => setReply(null)} />
                            <button type="button" className="lib-send" onClick={sendReply}
                              disabled={!reply.text.trim() || sending} aria-label="Gửi phản hồi">
                              <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                                <path d="M3 20.5 22 12 3 3.5V10l12 2-12 2z" />
                              </svg>
                            </button>
                          </div>
                          <div className="lib-comment-meta">
                            Nhấn Esc để{' '}
                            <button type="button" className="lib-comment-link" onClick={() => setReply(null)}>hủy</button>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}

        {err && <Alert variant="danger" className="py-2 mt-3 mb-0">{err}</Alert>}
        <Form onSubmit={(e) => { e.preventDefault(); send(); }} className="d-flex align-items-end gap-2 mt-3">
          <CommentInput value={text} onChange={setText} onSubmit={send} disabled={!items}
            placeholder="Nhập bình luận hoặc câu hỏi thảo luận…" aria-label="Nội dung bình luận" />
          <Button type="submit" className="lib-action px-3" disabled={!text.trim() || sending || !items}>Gửi</Button>
        </Form>
        <div className="lib-comment-meta">Enter để gửi, Shift + Enter để xuống dòng</div>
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
