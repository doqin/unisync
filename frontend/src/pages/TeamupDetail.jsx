import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Button, Container, Modal } from 'react-bootstrap';
import { useAuth } from '../context/AuthContext.jsx';
import { api } from '../lib/api.js';
import AsyncState from '../components/AsyncState.jsx';
import BackButton from '../components/BackButton.jsx';
import ErrorAlert from '../components/ErrorAlert.jsx';
import TeamupCard from '../components/TeamupCard.jsx';
import TeamupRequests from '../components/TeamupRequests.jsx';
import TeamupForm from '../components/TeamupForm.jsx';

export default function TeamupDetail() {
  const { id } = useParams();
  const { user } = useAuth();
  const navigate = useNavigate();
  const [version, setVersion] = useState(0);
  const [post, setPost] = useState(null);
  const [error, setError] = useState(null);
  const [action, setAction] = useState('');
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState(null);
  const deleting = action === 'delete';
  const reload = () => setVersion((n) => n + 1);

  useEffect(() => {
    let alive = true;
    setPost(null);
    setError(null);
    setAction('');
    api('/teamups/' + id).then((data) => { if (alive) setPost(data); })
      .catch((err) => { if (alive) setError(err); });
    return () => { alive = false; };
  }, [id, version]);

  async function confirm() {
    setBusy(true);
    try {
      await api('/teamups/' + id + (deleting ? '' : '/close'), { method: deleting ? 'DELETE' : 'PATCH' });
      if (deleting) navigate('/teamups', { replace: true });
      else reload();
    } catch (err) {
      setActionError(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Container className="teamup-controls py-4" style={{ maxWidth: 820 }}>
      <BackButton fallback="/teamups" className="mb-3" />
      <AsyncState loading={!post && !error} error={error} onRetry={reload}>
        {post && <TeamupCard post={post} detail>
          {post.author_id === user.id && post.is_member && (
            <div className="d-flex gap-2 flex-wrap">
              {post.status !== 'closed' && <>
                <Button onClick={() => setAction('edit')}>Sửa bài</Button>
                <Button variant="outline-secondary" onClick={() => setAction('close')}>Đóng tuyển</Button>
              </>}
              <Button className="ms-auto" variant="outline-danger" onClick={() => setAction('delete')}>Xóa bài</Button>
            </div>
          )}
        </TeamupCard>}
        {post?.is_member && <TeamupRequests post={post} owner={post.author_id === user.id} onChanged={reload} />}
      </AsyncState>
      {action === 'edit' && <TeamupForm post={post} onHide={() => setAction('')} onSaved={reload} />}
      <Modal className="teamup-controls" centered show={deleting || action === 'close'} onHide={() => !busy && setAction('')}
        onExited={() => setActionError(null)} aria-labelledby="teamup-confirm">
        <Modal.Header closeButton={!busy} closeLabel="Đóng">
          <Modal.Title id="teamup-confirm" className="h5">{deleting ? 'Xóa bài tuyển?' : 'Đóng tuyển?'}</Modal.Title>
        </Modal.Header>
        <Modal.Body>
          {deleting ? 'Bài tuyển và tất cả yêu cầu tham gia sẽ bị xóa vĩnh viễn.'
            : 'Bạn sẽ không thể mở lại hoặc duyệt thêm yêu cầu. Các yêu cầu đã nhận vẫn được lưu.'}
          <ErrorAlert error={actionError} className="mt-3" />
        </Modal.Body>
        <Modal.Footer>
          <Button variant="outline-secondary" disabled={busy} onClick={() => setAction('')}>Hủy</Button>
          <Button variant={deleting ? 'danger' : 'primary'} disabled={busy} onClick={confirm}>
            {deleting ? 'Xóa vĩnh viễn' : 'Xác nhận đóng'}
          </Button>
        </Modal.Footer>
      </Modal>
    </Container>
  );
}
