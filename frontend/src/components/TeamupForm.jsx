import { useState } from 'react';
import { Button, Form, Modal } from 'react-bootstrap';
import { api } from '../lib/api.js';
import { courseLabel, localDeadline, parseRoles } from '../lib/teamups.js';
import ErrorAlert from './ErrorAlert.jsx';

export default function TeamupForm({ post, courses, groupId, onHide, onSaved }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  async function submit(event) {
    event.preventDefault();
    if (busy) return;
    const form = new FormData(event.currentTarget);
    const roles = parseRoles(form.get('roles'));
    if (!roles.length || roles.length > 12 || roles.some((r) => r.length > 60)) {
      return setError('Nhập từ 1 đến 12 vai trò, mỗi vai trò tối đa 60 ký tự.');
    }
    const deadline = new Date(form.get('deadline'));
    if (!(deadline.getTime() > Date.now())) return setError('Hạn đăng ký phải ở tương lai.');
    const body = {
      title: form.get('title').trim(), description: form.get('description').trim(),
      roles_needed: roles, slots: Number(form.get('slots')), deadline: deadline.toISOString(),
    };
    if (!body.title || !body.description) return setError('Vui lòng nhập tiêu đề và mô tả.');
    if (!post) body.group_id = form.get('group');
    setBusy(true);
    setError(null);
    try {
      const saved = await api(post ? '/teamups/' + post.id : '/teamups', { method: post ? 'PATCH' : 'POST', body });
      onSaved(saved);
    } catch (err) {
      setError(err);
      setBusy(false);
    }
  }

  return (
    <Modal className="teamup-controls" show centered scrollable onHide={() => !busy && onHide()} aria-labelledby="teamup-form-title">
      <Modal.Header closeButton={!busy} closeLabel="Đóng">
        <Modal.Title id="teamup-form-title" className="h5">{post ? 'Sửa bài tuyển' : 'Đăng bài tìm đồng đội'}</Modal.Title>
      </Modal.Header>
      <Modal.Body>
        <Form id="teamup-form" className="teamup-form d-grid gap-3" onSubmit={submit}>
          {!post && <Form.Group controlId="teamup-course">
            <Form.Label>Học phần</Form.Label>
            <Form.Select name="group" required defaultValue={groupId || ''}>
              <option value="">Chọn học phần</option>
              {courses.map((g) => <option key={g.id} value={g.id}>{courseLabel(g)}</option>)}
            </Form.Select>
          </Form.Group>}
          <Form.Group controlId="teamup-title">
            <Form.Label>Tiêu đề</Form.Label>
            <Form.Control required name="title" maxLength={160} defaultValue={post?.title} placeholder="Tìm đồng đội làm đồ án web" />
          </Form.Group>
          <Form.Group controlId="teamup-description">
            <Form.Label>Mô tả</Form.Label>
            <Form.Control required name="description" as="textarea" rows={4} maxLength={4000}
              defaultValue={post?.description} placeholder="Đề tài, lịch làm việc và mong muốn của nhóm…" />
          </Form.Group>
          <Form.Group controlId="teamup-roles">
            <Form.Label>Vai trò cần tìm</Form.Label>
            <Form.Control required name="roles" defaultValue={post?.roles_needed.join(', ')} placeholder="Frontend, Kiểm thử" />
            <Form.Text>Phân cách các vai trò bằng dấu phẩy.</Form.Text>
          </Form.Group>
          <Form.Group controlId="teamup-slots">
            <Form.Label>Số chỗ cần tuyển</Form.Label>
            <Form.Control required name="slots" type="number" min={Math.max(1, post?.accepted_count ?? 0)}
              max={32767} defaultValue={post?.slots ?? 1} />
            {post && <Form.Text>Đã nhận {post.accepted_count} người. Số chỗ bao gồm cả người đã nhận.</Form.Text>}
          </Form.Group>
          <Form.Group controlId="teamup-deadline">
            <Form.Label>Hạn đăng ký (giờ địa phương)</Form.Label>
            <Form.Control required name="deadline" type="datetime-local" defaultValue={localDeadline(post?.deadline)} />
          </Form.Group>
          <ErrorAlert error={error} />
        </Form>
      </Modal.Body>
      <Modal.Footer>
        <Button variant="outline-secondary" disabled={busy} onClick={onHide}>Hủy</Button>
        <Button type="submit" form="teamup-form" disabled={busy}>{busy ? 'Đang lưu…' : post ? 'Lưu thay đổi' : 'Đăng bài'}</Button>
      </Modal.Footer>
    </Modal>
  );
}
