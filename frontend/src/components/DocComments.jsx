// Thảo luận dưới tài liệu – phụ trách: Đức Trọng (ImDT06).
// Bình luận hiện ngay khi bấm Gửi, lưu ở sau; lỗi thì gỡ ra và trả nội dung về ô nhập.
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Alert, Button, Card, Form, Modal } from 'react-bootstrap';
import { api } from '../lib/api.js';
import { useAuth } from '../context/AuthContext.jsx';
import Avatar from './Avatar.jsx';

export default function DocComments({ documentId }) {
  const { user, profile } = useAuth();
  const [items, setItems] = useState(null); // null: đang tải
  const [total, setTotal] = useState(0);
  const [loadErr, setLoadErr] = useState('');
  const [err, setErr] = useState('');
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [target, setTarget] = useState(null); // bình luận đang chờ xác nhận xóa
  const [deleting, setDeleting] = useState(false);

  const load = useCallback(() => {
    let alive = true;
    setItems(null); setLoadErr('');
    api(`/documents/${documentId}/comments`)
      .then((r) => { if (alive) { setItems(r.items); setTotal(r.total); } })
      .catch((e) => alive && setLoadErr(e.message));
    return () => { alive = false; };
  }, [documentId]);
  useEffect(load, [load]);

  async function send(e) {
    e.preventDefault();
    const content = text.trim();
    if (!content || sending || !items) return;
    const temp = {
      id: `temp-${Date.now()}`, author_id: user.id, content, created_at: new Date().toISOString(),
      author: { full_name: profile?.full_name, avatar_url: null }, pending: true,
    };
    setErr(''); setSending(true); setText('');
    setItems((list) => [...list, temp]);
    setTotal((n) => n + 1);
    try {
      const saved = await api(`/documents/${documentId}/comments`, { method: 'POST', body: { content } });
      setItems((list) => list.map((c) => (c.id === temp.id ? saved : c)));
    } catch (e2) {
      setItems((list) => list.filter((c) => c.id !== temp.id));
      setTotal((n) => n - 1);
      setText(content);
      setErr(`Chưa gửi được bình luận: ${e2.message}`);
    } finally {
      setSending(false);
    }
  }

  // Xóa không hoàn tác được nên chờ server xác nhận rồi mới gỡ khỏi danh sách.
  async function remove() {
    setDeleting(true); setErr('');
    try {
      await api(`/documents/${documentId}/comments/${target.id}`, { method: 'DELETE' });
      setItems((list) => list.filter((c) => c.id !== target.id));
      setTotal((n) => n - 1);
    } catch (e) {
      setErr(`Chưa xóa được bình luận: ${e.message}`);
    } finally {
      setDeleting(false);
      setTarget(null);
    }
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

        {items?.length > 0 && (
          <ul className="list-unstyled mb-0">
            {items.map((c) => (
              <li key={c.id} className={`lib-comment ${c.pending ? 'opacity-50' : ''}`}>
                <Avatar src={c.author?.avatar_url} name={c.author?.full_name} size={36} decorative />
                <div className="lib-min-w-0 flex-grow-1">
                  <div className="d-flex align-items-baseline gap-2 flex-wrap">
                    <Link to={`/u/${c.author_id}`} className="fw-semibold text-body text-decoration-none">
                      {c.author?.full_name ?? 'Người dùng'}
                    </Link>
                    <span className="small text-muted">
                      {c.pending ? 'Đang gửi…' : new Date(c.created_at).toLocaleDateString('vi-VN')}
                    </span>
                    {!c.pending && (c.author_id === user?.id || profile?.role === 'admin') && (
                      <Button variant="link" size="sm" className="ms-auto p-0 text-danger text-decoration-none"
                        onClick={() => setTarget(c)}>
                        Xóa
                      </Button>
                    )}
                  </div>
                  <div className="text-break" style={{ whiteSpace: 'pre-wrap' }}>{c.content}</div>
                </div>
              </li>
            ))}
          </ul>
        )}

        {err && <Alert variant="danger" className="py-2 mt-3 mb-0">{err}</Alert>}
        <Form onSubmit={send} className="d-flex align-items-center gap-2 mt-3">
          <Form.Control value={text} onChange={(e) => setText(e.target.value)} maxLength={1000}
            placeholder="Nhập bình luận hoặc câu hỏi thảo luận…" aria-label="Nội dung bình luận" disabled={!items} />
          <Button type="submit" className="lib-action px-3" disabled={!text.trim() || sending || !items}>Gửi</Button>
        </Form>
      </Card.Body>

      <Modal show={Boolean(target)} onHide={() => !deleting && setTarget(null)} centered>
        <Modal.Header closeButton={!deleting}>
          <Modal.Title as="h2" className="h5">Xóa bình luận này?</Modal.Title>
        </Modal.Header>
        <Modal.Body className="text-break">{target?.content}</Modal.Body>
        <Modal.Footer>
          <Button variant="outline-secondary" onClick={() => setTarget(null)} disabled={deleting}>Hủy</Button>
          <Button variant="danger" onClick={remove} disabled={deleting}>{deleting ? 'Đang xóa…' : 'Xóa'}</Button>
        </Modal.Footer>
      </Modal>
    </Card>
  );
}
