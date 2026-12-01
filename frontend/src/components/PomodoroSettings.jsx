// Cài đặt Pomodoro (FR-STU-02), dùng ở /study và /settings – phụ trách: Minh Trọng.
import { useEffect, useState } from 'react';
import { Alert, Button, Card, Col, Form, Row } from 'react-bootstrap';
import ErrorAlert from './ErrorAlert.jsx';
import LoadingSpinner from './LoadingSpinner.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { api } from '../lib/api.js';
import { DEFAULT_SETTINGS, LIMITS, isValidSetting, normalizeSettings } from '../lib/pomodoro.js';

const FIELDS = [
  ['focus', 'Tập trung (phút)'],
  ['short_break', 'Nghỉ ngắn (phút)'],
  ['long_break', 'Nghỉ dài (phút)'],
  ['long_break_every', 'Nghỉ dài sau (phiên)'],
];

const toForm = (settings) => Object.fromEntries(FIELDS.map(([key]) => [key, String(settings[key])]));
const toNumber = (text) => (text.trim() === '' ? NaN : Number(text));

/** @param {{ settings: object | null | undefined, className?: string }} props */
export default function PomodoroSettings({ settings, className = '' }) {
  const { user, setProfile } = useAuth();
  const { focus, short_break, long_break, long_break_every } = normalizeSettings(settings);
  const [form, setForm] = useState(() => toForm({ focus, short_break, long_break, long_break_every }));
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState(null);

  // Cài đặt đổi từ nơi khác (ví dụ tab khác). Phụ thuộc từng giá trị để việc tải lại hồ sơ không xóa nội dung đang nhập.
  useEffect(() => {
    setForm(toForm({ focus, short_break, long_break, long_break_every }));
  }, [focus, short_break, long_break, long_break_every]);

  const values = Object.fromEntries(FIELDS.map(([key]) => [key, toNumber(form[key])]));
  const valid = FIELDS.every(([key]) => isValidSetting(key, values[key]));

  const change = (next) => { setForm(next); setSaved(false); };

  async function save(e) {
    e.preventDefault();
    if (!valid || saving) return;
    setError(null);
    setSaved(false);
    setSaving(true);
    try {
      const next = await api('/study/settings', { method: 'PUT', body: values });
      // Đồng hồ lấy cài đặt từ hồ sơ này (PomodoroContext).
      setProfile((p) => (p?.id === user.id ? { ...p, pomodoro_settings: next } : p));
      setSaved(true);
    } catch (err) {
      setError(err);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card body className={className}>
      <h2 className="h5 mb-3">Cài đặt Pomodoro</h2>
      <Form onSubmit={save} noValidate>
        <Row className="g-3 mb-3">
          {FIELDS.map(([key, label]) => {
            const [min, max] = LIMITS[key];
            const invalid = !isValidSetting(key, values[key]);
            return (
              <Col xs={12} sm={6} key={key}>
                <Form.Group controlId={`pomo-${key}`}>
                  <Form.Label>{label}</Form.Label>
                  <Form.Control type="number" inputMode="numeric" min={min} max={max} step={1} required
                    value={form[key]} onChange={(e) => change({ ...form, [key]: e.target.value })}
                    disabled={saving} isInvalid={invalid} aria-describedby={invalid ? `pomo-${key}-error` : undefined} />
                  <Form.Control.Feedback type="invalid" id={`pomo-${key}-error`}>
                    Nhập số nguyên từ {min} đến {max}
                  </Form.Control.Feedback>
                </Form.Group>
              </Col>
            );
          })}
        </Row>
        <p className="small text-body-secondary">
          Nếu đồng hồ đang chạy hoặc tạm dừng, thời lượng mới áp dụng từ phiên kế tiếp.
        </p>
        {saved && (
          <Alert variant="success" dismissible onClose={() => setSaved(false)} closeLabel="Đóng">Đã lưu cài đặt.</Alert>
        )}
        <ErrorAlert error={error} title="Không lưu được cài đặt" />
        <div className="d-flex flex-wrap gap-2">
          <Button type="submit" disabled={saving || !valid}>
            {saving ? <LoadingSpinner inline label="Đang lưu…" /> : 'Lưu cài đặt'}
          </Button>
          <Button variant="outline-primary" disabled={saving} onClick={() => change(toForm(DEFAULT_SETTINGS))}>
            Điền mặc định
          </Button>
        </div>
      </Form>
    </Card>
  );
}
