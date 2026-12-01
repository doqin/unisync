// Thảo luận dưới tài liệu – phụ trách: Đức Trọng (ImDT06).
// Giao diện cùng kiểu bình luận ở Trang chủ (dùng lại class soc-* trong social.css, không sửa file đó).
// Enter để gửi, Shift+Enter xuống dòng. Trả lời một cấp. Menu ⋯: sửa (người viết), xóa (người viết hoặc Admin).
// Gửi và sửa hiện ngay, lưu ở sau; lỗi thì trả lại như cũ và giữ nội dung đã nhập.
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Alert, Button, Card, Dropdown, Form, Modal } from 'react-bootstrap';
import { api } from '../lib/api.js';
import { parseCommentSegments } from '../lib/mentions.js';
import { formatFullDateTime, formatRelativeTime } from '../lib/time.js';
import { useAuth } from '../context/AuthContext.jsx';
import Avatar from './Avatar.jsx';
import '../styles/social.css';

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
  const rows = Math.min(Math.max(value.split('\n').length, 2), 6);
  return (
    <Form.Control as="textarea" rows={rows} maxLength={1000} className="soc-textarea-fixed"
      value={value} onChange={(e) => onChange(e.target.value)} onKeyDown={onKeyDown}
      // Mở ô có sẵn chữ (trả lời, sửa) thì đặt con trỏ ở cuối.
      onFocus={(e) => e.target.setSelectionRange(e.target.value.length, e.target.value.length)} {...props} />
  );
}

/** Phản hồi trống hoặc chỉ có phần @tên điền sẵn thì chưa gửi được. */
const emptyReply = (reply) => !reply.text.trim() || reply.text.trim() === `@${reply.to}`;

export default function DocComments({ documentId }) {
  const { user, profile } = useAuth();
  const [items, setItems] = useState(null); // null: đang tải
  const [total, setTotal] = useState(0);
  const [loadErr, setLoadErr] = useState('');
  const [err, setErr] = useState('');
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [reply, setReply] = useState(null); // { parentId, key, to, text }: ô trả lời đang mở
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
    if (emptyReply(reply) || sending) return;
    const current = reply;
    setReply(null);
    if (!(await post(current.text.trim(), current.parentId))) setReply((cur) => cur ?? current);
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
      // Xóa bình luận gốc thì các phản hồi cũng bị xóa (khóa ngoại cascade).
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

  // Phản hồi mà bình luận gốc không nằm trong danh sách (quá 100 mới nhất) thì hiện như bình luận gốc.
  const ids = new Set((items ?? []).map((c) => c.id));
  const roots = (items ?? []).filter((c) => !c.parent_id || !ids.has(c.parent_id));
  const repliesOf = (id) => (items ?? []).filter((c) => c.parent_id === id);
  // Người đã có mặt trong thảo luận: tên sau @ thành liên kết tới trang cá nhân.
  const knownUsers = (items ?? []).filter((c) => c.author?.full_name)
    .map((c) => ({ id: c.author_id, full_name: c.author.full_name }));

  function renderComment(c, rootId) {
    const mine = c.author_id === user?.id;
    const canDelete = mine || profile?.role === 'admin';
    const isReply = Boolean(c.parent_id);
    const name = c.author?.full_name ?? 'Người dùng';
    return (
      <div className={`d-flex align-items-start gap-2 ${isReply ? 'soc-comment-row--reply' : ''} ${c.pending ? 'opacity-50' : ''}`}>
        <Link to={`/u/${c.author_id}`} className="flex-shrink-0 text-decoration-none" aria-hidden="true" tabIndex={-1}>
          <Avatar src={c.author?.avatar_url} name={name} size={isReply ? 28 : 36} decorative />
        </Link>
        <div className="flex-grow-1 lib-min-w-0">
          {editing?.id === c.id ? (
            <>
              <CommentInput value={editing.text} autoFocus aria-label="Sửa bình luận"
                onChange={(v) => setEditing({ id: c.id, text: v })}
                onSubmit={saveEdit} onCancel={() => setEditing(null)} />
              <div className="d-flex justify-content-end gap-2 mt-2">
                <Button variant="outline-secondary" size="sm" onClick={() => setEditing(null)}>Hủy</Button>
                <Button size="sm" onClick={saveEdit} disabled={!editing.text.trim()}>Lưu</Button>
              </div>
            </>
          ) : (
            <>
              <div className={`soc-comment-bubble ${isReply ? 'soc-comment-bubble--reply' : ''}`}>
                <div className="d-flex justify-content-between align-items-start gap-2">
                  <div className="lib-min-w-0">
                    <Link to={`/u/${c.author_id}`} className="fw-semibold text-reset text-decoration-none text-break me-2">
                      {name}
                    </Link>
                    {c.pending ? <span className="small text-body-secondary">Đang gửi…</span> : (
                      <time dateTime={c.created_at} title={formatFullDateTime(c.created_at)} className="small text-body-secondary">
                        {formatRelativeTime(c.created_at)}
                      </time>
                    )}
                  </div>
                  {!c.pending && canDelete && (
                    <Dropdown align="end" className="flex-shrink-0">
                      <Dropdown.Toggle variant="outline-secondary" size="sm" className="soc-more-btn soc-more-btn--sm"
                        aria-label={`Tùy chọn bình luận của ${name}`}>
                        <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                          <circle cx="5" cy="12" r="2" /><circle cx="12" cy="12" r="2" /><circle cx="19" cy="12" r="2" />
                        </svg>
                      </Dropdown.Toggle>
                      <Dropdown.Menu className="soc-more-menu">
                        {mine && (
                          <Dropdown.Item as="button" className="soc-menu-item"
                            onClick={() => setEditing({ id: c.id, text: c.content })}>
                            Sửa bình luận
                          </Dropdown.Item>
                        )}
                        <Dropdown.Item as="button" className="soc-menu-item soc-menu-item-danger" onClick={() => setTarget(c)}>
                          Xóa bình luận
                        </Dropdown.Item>
                      </Dropdown.Menu>
                    </Dropdown>
                  )}
                </div>
                <p className="soc-comment-content mt-1 mb-0">
                  {parseCommentSegments(c.content, knownUsers).map((seg, i) => (
                    seg.type === 'mention'
                      ? <Link key={`${seg.userId}-${i}`} to={`/u/${seg.userId}`} className="soc-mention-link">@{seg.name}</Link>
                      : seg.text
                  ))}
                </p>
              </div>
              {!c.pending && (
                <div className="soc-comment-footer mt-1">
                  <button type="button" className="soc-cmt-action-btn d-inline-flex align-items-center gap-1"
                    onClick={() => setReply({ parentId: rootId, key: c.id, to: name, text: `@${name} ` })}
                    aria-label={`Trả lời bình luận của ${name}`}>
                    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2"
                      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <polyline points="9 14 4 9 9 4" /><path d="M20 20v-7a4 4 0 0 0-4-4H4" />
                    </svg>
                    <span>Trả lời</span>
                  </button>
                </div>
              )}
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

        <Form onSubmit={(e) => { e.preventDefault(); send(); }} className="d-flex align-items-start gap-2 mb-3">
          <Avatar src={profile?.avatar_url} name={profile?.full_name} size={36} decorative />
          <div className="flex-grow-1 lib-min-w-0">
            <CommentInput value={text} onChange={setText} onSubmit={send} disabled={!items}
              placeholder="Viết bình luận hoặc câu hỏi thảo luận…" aria-label="Nội dung bình luận" />
            <div className="d-flex justify-content-between align-items-center flex-wrap gap-2 mt-2">
              <span className="small text-body-secondary">{text.length}/1000 · Enter để gửi, Shift + Enter xuống dòng</span>
              <Button type="submit" size="sm" disabled={!text.trim() || sending || !items}>Gửi bình luận</Button>
            </div>
          </div>
        </Form>

        {err && <Alert variant="danger" className="py-2" dismissible onClose={() => setErr('')}>{err}</Alert>}
        {loadErr && (
          <Alert variant="danger" className="d-flex align-items-center justify-content-between gap-2 py-2">
            <span>Không tải được thảo luận: {loadErr}</span>
            <Button size="sm" variant="outline-danger" onClick={load}>Thử lại</Button>
          </Alert>
        )}
        {!items && !loadErr && <div className="lib-skeleton" style={{ height: 56 }} aria-label="Đang tải thảo luận" />}
        {items?.length === 0 && <p className="text-muted small mb-0">Chưa có bình luận. Hãy đặt câu hỏi đầu tiên.</p>}

        {roots.length > 0 && (
          <div className="soc-comment-tree">
            {roots.map((root) => {
              const replies = repliesOf(root.id);
              const replying = reply?.parentId === root.id;
              return (
                <div key={root.id} className="soc-tree-node soc-tree-root">
                  {renderComment(root, root.id)}
                  {(replies.length > 0 || replying) && (
                    <div className="soc-tree-children">
                      {replies.map((c) => <div key={c.id} className="soc-tree-node">{renderComment(c, root.id)}</div>)}
                      {replying && (
                        <div className="soc-tree-node">
                          <Form className="soc-inline-reply" onSubmit={(e) => { e.preventDefault(); sendReply(); }}>
                            <div className="d-flex align-items-start gap-2">
                              <Avatar src={profile?.avatar_url} name={profile?.full_name} size={28} decorative />
                              <div className="flex-grow-1 lib-min-w-0">
                                <div className="small text-body-secondary mb-1">Trả lời <strong>{reply.to}</strong></div>
                                <CommentInput key={reply.key} value={reply.text} autoFocus
                                  placeholder={`Trả lời ${reply.to}…`} aria-label={`Trả lời ${reply.to}`}
                                  onChange={(v) => setReply((r) => ({ ...r, text: v }))}
                                  onSubmit={sendReply} onCancel={() => setReply(null)} />
                                <div className="d-flex justify-content-end gap-2 mt-2">
                                  <Button variant="outline-secondary" size="sm" onClick={() => setReply(null)}>Hủy</Button>
                                  <Button type="submit" size="sm" disabled={sending || emptyReply(reply)}>Gửi phản hồi</Button>
                                </div>
                              </div>
                            </div>
                          </Form>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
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
