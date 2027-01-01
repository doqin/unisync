// Hộp thoại báo cáo vi phạm dùng chung cho bài đăng và bình luận (FR-SOC-08).
// Khớp bố cục và phong cách với hộp báo cáo tài liệu ở DocumentDetail.jsx (hỗ trợ cả giao diện sáng/tối).
import { useEffect, useId, useState } from 'react';
import { Button, Form, Modal } from 'react-bootstrap';
import ErrorAlert from './ErrorAlert.jsx';
import Icon from './Icon.jsx';
import LoadingSpinner from './LoadingSpinner.jsx';
import { DEFAULT_REPORT_REASON, REPORT_PLACEHOLDERS, REPORT_REASONS } from '../lib/reports.js';
import '../styles/library.css';

/**
 * @param {object} props
 * @param {boolean} props.show
 * @param {string} props.title ví dụ: "Báo cáo bài viết" / "Báo cáo bình luận"
 * @param {string} [props.subtitle] trích dẫn ngắn để người dùng xác nhận đúng nội dung
 * @param {string} [props.question] nhãn câu hỏi cho nhóm radio lý do
 * @param {() => void} props.onHide
 * @param {(payload: { reason: string, detail?: string }) => Promise<void>} props.onSubmit
 */
export default function ReportModal({
  show,
  title = 'Báo cáo nội dung',
  subtitle = '',
  question = 'Nội dung này có vấn đề gì?',
  onHide,
  onSubmit,
}) {
  const titleId = useId();
  const detailId = useId();
  const radioName = useId();

  const [reason, setReason] = useState(DEFAULT_REPORT_REASON);
  const [detail, setDetail] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (show) {
      setReason(DEFAULT_REPORT_REASON);
      setDetail('');
      setBusy(false);
      setError('');
    }
  }, [show]);

  const detailRequired = reason === 'other';
  const trimmedDetail = detail.trim();

  async function handleSubmit(e) {
    e.preventDefault();
    if (busy) return;
    if (detailRequired && !trimmedDetail) {
      setError('Hãy mô tả vi phạm.');
      return;
    }

    setBusy(true);
    setError('');
    try {
      const payload = { reason };
      if (trimmedDetail) payload.detail = trimmedDetail;
      await onSubmit(payload);
    } catch (ex) {
      setError(ex);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      show={show}
      onHide={() => !busy && onHide?.()}
      centered
      className="library-page lib-report-modal"
      aria-labelledby={titleId}
    >
      <Form onSubmit={handleSubmit} noValidate>
        <Modal.Header closeButton={!busy} closeLabel="Đóng" className="border-0 pb-0 align-items-start">
          <div className="d-flex align-items-center gap-3 lib-min-w-0">
            <span className="lib-report-head-icon" aria-hidden="true">
              <Icon name="flag" size={18} />
            </span>
            <div className="lib-min-w-0">
              <Modal.Title as="h2" id={titleId} className="lib-report-title mb-0">
                {title}
              </Modal.Title>
              {subtitle && (
                <div className="small text-muted text-truncate" title={subtitle}>
                  {subtitle}
                </div>
              )}
            </div>
          </div>
        </Modal.Header>

        <Modal.Body>
          <ErrorAlert error={error} onClose={() => setError('')} className="mb-3" />

          <fieldset className="mb-3" disabled={busy}>
            <legend className="lib-report-label">{question}</legend>
            {REPORT_REASONS.map(([value, label]) => (
              <Form.Check
                key={value}
                type="radio"
                name={radioName}
                id={`${radioName}-${value}`}
                label={label}
                className="mb-2"
                checked={reason === value}
                onChange={() => {
                  setReason(value);
                  if (error) setError('');
                }}
              />
            ))}
          </fieldset>

          <Form.Group controlId={detailId}>
            <Form.Label className="lib-report-label">
              Mô tả thêm{' '}
              {detailRequired
                ? <span className="text-danger" aria-hidden="true">*</span>
                : <span className="text-muted fw-normal">(không bắt buộc)</span>}
            </Form.Label>
            <Form.Control
              as="textarea"
              rows={3}
              maxLength={1000}
              required={detailRequired}
              disabled={busy}
              value={detail}
              placeholder={REPORT_PLACEHOLDERS[reason]}
              onChange={(e) => {
                setDetail(e.target.value);
                if (error) setError('');
              }}
            />
          </Form.Group>
        </Modal.Body>

        <Modal.Footer className="lib-report-foot">
          <span className="lib-report-private">
            <Icon name="lock" size={13} />
            Chỉ quản trị viên thấy báo cáo này
          </span>
          <div className="d-flex gap-2 ms-auto">
            <Button
              type="button"
              variant="outline-secondary"
              size="sm"
              className="lib-action lib-action-soft lib-report-action"
              disabled={busy}
              onClick={() => onHide?.()}
            >
              Hủy
            </Button>
            <Button
              type="submit"
              variant="danger"
              size="sm"
              className="lib-action lib-report-action"
              disabled={busy || (detailRequired && !trimmedDetail)}
            >
              {busy ? <LoadingSpinner inline label="Đang gửi…" /> : 'Gửi báo cáo'}
            </Button>
          </div>
        </Modal.Footer>
      </Form>
    </Modal>
  );
}
