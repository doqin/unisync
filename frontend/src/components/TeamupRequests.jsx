import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Badge, Button, Card, Form, ListGroup, Modal } from 'react-bootstrap';
import { api } from '../lib/api.js';
import usePagedList from '../hooks/usePagedList.js';
import AsyncState from './AsyncState.jsx';
import Avatar from './Avatar.jsx';
import ErrorAlert from './ErrorAlert.jsx';

const labels = {
  pending: 'Chờ duyệt', accepted: 'Đã nhận', declined: 'Đã từ chối', cancelled: 'Đã hủy',
};

function Queue({ path, open, busy, decide }) {
  const list = usePagedList(() => api(path), [path]);
  return (
    <AsyncState loading={list.loading} error={list.error} onRetry={list.retry} empty={!list.items.length}
      emptyTitle="Chưa có yêu cầu" emptyMessage="Các yêu cầu tham gia sẽ xuất hiện tại đây.">
      <ListGroup variant="flush">
        {list.items.map((r) => (
          <ListGroup.Item key={r.id} className="px-0 py-3 d-flex gap-3 flex-wrap align-items-center">
            <Avatar size={38} name={r.user?.full_name} src={r.user?.avatar_url} decorative />
            <div className="flex-grow-1 text-break" style={{ flexBasis: '12rem', minWidth: 0 }}>
              <Link className="fw-bold" to={'/u/' + r.user_id}>{r.user?.full_name ?? 'Sinh viên'}</Link>
              {r.message && <p className="small mb-0 teamup-copy">{r.message}</p>}
            </div>
            {open && r.status === 'pending' ? (
              <div className="d-flex flex-wrap gap-2">
                <Button size="sm" disabled={busy} onClick={() => decide(r, 'accepted')}>Chấp nhận</Button>
                <Button variant="outline-danger" size="sm" disabled={busy} onClick={() => decide(r, 'declined')}>Từ chối</Button>
              </div>
            ) : <Badge bg="secondary-subtle" text="secondary-emphasis">{labels[r.status]}</Badge>}
          </ListGroup.Item>
        ))}
      </ListGroup>
    </AsyncState>
  );
}

export default function TeamupRequests({ post, owner, onChanged }) {
  const path = '/teamups/' + post.id + '/requests';
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [declining, setDeclining] = useState(null);
  const mine = post.my_request;
  const open = post.status === 'open';

  async function submit(request, status, message) {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      if (request) {
        await api(path + '/' + request.id, { method: 'PATCH', body: { status } });
      } else {
        await api(path, { method: 'POST', body: { message } });
      }
      onChanged();
    } catch (err) {
      setError(err);
    } finally {
      setDeclining(null);
      setBusy(false);
    }
  }

  return (
    <Card className="mt-3 grp-hero-card">
      <Card.Body className="p-3 p-sm-4">
        <h2 className="h5">{owner ? 'Yêu cầu tham gia' : 'Tham gia đội'}</h2>
        <ErrorAlert error={error} onRetry={onChanged} retryLabel="Tải lại bài" />
        {!open && <p className="text-body-secondary mb-2">{post.status === 'filled'
          ? 'Đội đã đủ người. Các yêu cầu đang chờ được giữ lại nếu có chỗ trống.'
          : 'Bài đã đóng. Yêu cầu còn chờ sẽ không được duyệt thêm.'}</p>}
        {owner ? <Queue path={path} open={open} busy={busy} decide={(r, status) =>
          status === 'declined' ? setDeclining(r) : submit(r, status)} /> : (
          <>
            {mine && <div className="mb-2">
              <p className="mb-1">Yêu cầu của bạn <strong>{labels[mine.status].toLowerCase()}</strong>.</p>
              {mine.message && <p className="text-body-secondary teamup-copy">{mine.message}</p>}
              {mine.status === 'pending' && <Button variant="outline-danger" disabled={busy}
                onClick={() => submit(mine, 'cancelled')}>Hủy yêu cầu</Button>}
            </div>}
            {open && (!mine || mine.status === 'cancelled') && (
              <Form onSubmit={(e) => {
                e.preventDefault();
                submit(null, 'pending', new FormData(e.currentTarget).get('message').trim());
              }}>
                <Form.Group controlId="teamup-message" className="mb-3">
                  <Form.Label>Lời nhắn (không bắt buộc)</Form.Label>
                  <Form.Control name="message" as="textarea" rows={3} maxLength={500}
                    placeholder="Bạn muốn đảm nhận vai trò nào? Bạn có thể đóng góp gì cho đội?" />
                  <Form.Text>Tối đa 500 ký tự.</Form.Text>
                </Form.Group>
                <Button type="submit" disabled={busy}>{busy ? 'Đang gửi…' : 'Gửi yêu cầu'}</Button>
              </Form>
            )}
          </>
        )}
      </Card.Body>
      <Modal centered show={!!declining} onHide={() => !busy && setDeclining(null)} aria-labelledby="decline-title">
        <Modal.Header closeButton={!busy} closeLabel="Đóng">
          <Modal.Title id="decline-title" className="h5">Từ chối yêu cầu?</Modal.Title>
        </Modal.Header>
        <Modal.Body>{declining?.user?.full_name} sẽ không thể gửi lại yêu cầu cho bài này.</Modal.Body>
        <Modal.Footer>
          <Button variant="outline-secondary" disabled={busy} onClick={() => setDeclining(null)}>Hủy</Button>
          <Button variant="danger" disabled={busy} onClick={() => submit(declining, 'declined')}>Xác nhận từ chối</Button>
        </Modal.Footer>
      </Modal>
    </Card>
  );
}
