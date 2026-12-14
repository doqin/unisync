// Đặt mục tiêu số phút học mỗi ngày (FR-STU-08) – phụ trách: Minh Trọng.
import { useEffect, useState } from 'react';
import { Alert, Button, Card, Form, InputGroup } from 'react-bootstrap';
import ErrorAlert from './ErrorAlert.jsx';
import LoadingSpinner from './LoadingSpinner.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { api } from '../lib/api.js';
import { GOAL_LIMITS, GOAL_PRESETS, isValidGoal } from '../lib/studyStats.js';
import { formatMinutes } from '../lib/time.js';

/** @param {{ className?: string, onSaved?: (minutes: number | null) => void }} props */
export default function StudyGoalSettings({ className = '', onSaved }) {
  const { user, profile, setProfile } = useAuth();
  const goal = profile?.study_daily_goal ?? null;
  const [text, setText] = useState(goal ? String(goal) : '');
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => { setText(goal ? String(goal) : ''); }, [goal]);

  const value = text.trim() === '' ? NaN : Number(text);
  const valid = isValidGoal(value);
  const [min, max] = GOAL_LIMITS;

  async function save(minutes) {
    if (saving) return;
    setError(null);
    setSaved(null);
    setSaving(true);
    try {
      const res = await api('/study/goal', { method: 'PUT', body: { minutes } });
      setProfile((p) => (p?.id === user.id ? { ...p, study_daily_goal: res.minutes } : p));
      setSaved(res.minutes === null ? 'Đã bỏ mục tiêu.' : `Đã đặt mục tiêu ${formatMinutes(res.minutes)} mỗi ngày.`);
      onSaved?.(res.minutes);
    } catch (err) {
      setError(err);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card body className={className}>
      <h2 className="h5 mb-1">Mục tiêu mỗi ngày</h2>
      <p className="small text-body-secondary mb-3">
        {goal ? `Hiện tại: ${formatMinutes(goal)} tập trung mỗi ngày.` : 'Chưa đặt mục tiêu.'}
      </p>
      <Form onSubmit={(e) => { e.preventDefault(); if (valid) save(value); }} noValidate>
        <div className="d-flex flex-wrap gap-2 mb-3" role="group" aria-label="Chọn nhanh">
          {GOAL_PRESETS.map((m) => (
            <Button key={m} size="sm" variant={value === m ? 'primary' : 'outline-primary'} aria-pressed={value === m}
              disabled={saving} onClick={() => { setText(String(m)); setSaved(null); }}>
              {formatMinutes(m)}
            </Button>
          ))}
        </div>
        <Form.Group controlId="study-goal" className="mb-3">
          <Form.Label>Số phút mỗi ngày</Form.Label>
          <InputGroup hasValidation className="study-goal-input">
            <Form.Control type="number" inputMode="numeric" min={min} max={max} step={1} required
              value={text} onChange={(e) => { setText(e.target.value); setSaved(null); }}
              disabled={saving} isInvalid={text !== '' && !valid} aria-describedby="study-goal-error" />
            <InputGroup.Text>phút</InputGroup.Text>
            <Form.Control.Feedback type="invalid" id="study-goal-error">
              Nhập số nguyên từ {min} đến {max}
            </Form.Control.Feedback>
          </InputGroup>
        </Form.Group>
        {saved && <Alert variant="success" dismissible onClose={() => setSaved(null)} closeLabel="Đóng">{saved}</Alert>}
        <ErrorAlert error={error} title="Không lưu được mục tiêu" />
        <div className="d-flex flex-wrap gap-2">
          <Button type="submit" disabled={saving || !valid || value === goal}>
            {saving ? <LoadingSpinner inline label="Đang lưu…" /> : 'Lưu mục tiêu'}
          </Button>
          {goal && (
            <Button variant="outline-secondary" disabled={saving} onClick={() => save(null)}>Bỏ mục tiêu</Button>
          )}
        </div>
      </Form>
    </Card>
  );
}
