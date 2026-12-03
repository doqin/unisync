// Tùy chọn âm báo và thông báo trình duyệt (FR-STU-07) – phụ trách: Minh Trọng.
import { useState } from 'react';
import { Button, Card, Form } from 'react-bootstrap';
import ErrorAlert from './ErrorAlert.jsx';
import { playChime, unlockSound } from '../lib/chime.js';
import { getAlertPrefs, notifyPermission, setAlertPrefs, showNotification } from '../lib/studyAlerts.js';

const NO_SOUND = 'Trình duyệt này không phát được âm báo.';
const NO_NOTIFY = 'Trình duyệt này không hỗ trợ thông báo. Bạn vẫn dùng được âm báo.';
const DENIED = 'Thông báo đang bị chặn. Hãy cho phép thông báo của trang này trong cài đặt trình duyệt rồi bật lại.';

/** @param {{ className?: string }} props */
export default function StudyAlertSettings({ className = '' }) {
  const [prefs, setPrefs] = useState(getAlertPrefs);
  const [permission, setPermission] = useState(notifyPermission);
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState('');

  async function testSound() {
    setError('');
    if (await unlockSound()) playChime();
    else setError(NO_SOUND);
  }

  function toggleSound(e) {
    const sound = e.target.checked;
    setError('');
    setPrefs(setAlertPrefs({ sound }));
    if (sound) unlockSound();
  }

  async function toggleNotify(e) {
    const on = e.target.checked;
    setError('');
    if (!on) return setPrefs(setAlertPrefs({ notify: false }));

    setAsking(true);
    try {
      // Chỉ xin quyền khi người dùng tự bật.
      if (notifyPermission() === 'default') await Notification.requestPermission();
      const current = notifyPermission();
      setPermission(current);
      if (current !== 'granted') {
        return setError(current === 'denied' ? DENIED : 'Bạn chưa cho phép thông báo nên chưa bật được.');
      }
      // Hiện thử một thông báo: vừa xác nhận đã bật, vừa phát hiện trình duyệt cấp quyền nhưng không hiện được.
      if (!showNotification({ title: 'Đã bật thông báo', body: 'UniSync sẽ báo khi hết phiên.' })) return setError(NO_NOTIFY);
      setPrefs(setAlertPrefs({ notify: true }));
    } catch {
      setError(NO_NOTIFY);
    } finally {
      setAsking(false);
    }
  }

  const supported = permission !== 'unsupported';

  return (
    <Card body className={`study-alerts ${className}`.trim()}>
      <h2 className="h5 mb-3">Báo khi hết phiên</h2>
      <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
        <Form.Check type="switch" id="alert-sound" label="Âm báo" checked={prefs.sound} onChange={toggleSound} />
        <Button variant="outline-primary" size="sm" onClick={testSound}>Nghe thử</Button>
      </div>
      <Form.Check type="switch" id="alert-notify" label="Thông báo trình duyệt" className="mb-2"
        checked={prefs.notify && permission === 'granted'} disabled={!supported || asking} onChange={toggleNotify}
        aria-describedby="alert-notify-help" />
      <p id="alert-notify-help" className="small text-body-secondary mb-0">
        {supported
          ? 'Hiện thông báo kể cả khi bạn đang ở tab khác. Cần giữ một tab UniSync mở. Tùy chọn được lưu riêng trên thiết bị này.'
          : NO_NOTIFY}
      </p>
      <ErrorAlert error={error} onClose={() => setError('')} className="mt-3 mb-0" />
    </Card>
  );
}
