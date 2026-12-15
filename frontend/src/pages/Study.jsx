// Góc học tập – phụ trách: Minh Trọng. Đồng hồ Pomodoro, nhãn phiên, cài đặt, báo hết phiên và mục tiêu mỗi ngày (FR-STU-01..04, 07, 08).
import { useCallback, useEffect, useState } from 'react';
import { Container, Modal } from 'react-bootstrap';
import ErrorAlert from '../components/ErrorAlert.jsx';
import LoadingSpinner from '../components/LoadingSpinner.jsx';
import PomodoroSettings from '../components/PomodoroSettings.jsx';
import PomodoroTimer from '../components/PomodoroTimer.jsx';
import StudyAlertSettings from '../components/StudyAlertSettings.jsx';
import StudyGoalSettings from '../components/StudyGoalSettings.jsx';
import StudyStreakMini from '../components/StudyStreakMini.jsx';
import StudySyncAlert from '../components/StudySyncAlert.jsx';
import StudyTabs from '../components/StudyTabs.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { usePomodoro } from '../context/PomodoroContext.jsx';
import { api } from '../lib/api.js';
import '../styles/study.css';

export default function Study() {
  const { setProfile } = useAuth();
  const { timer, settingsReady } = usePomodoro();
  const [error, setError] = useState(null);
  const [showSettings, setShowSettings] = useState(false);
  // Đổi sau mỗi lần đóng cài đặt để nút âm báo trên đồng hồ đọc lại tùy chọn (có thể vừa đổi trong hộp thoại).
  const [prefsVersion, setPrefsVersion] = useState(0);

  // AuthContext bỏ qua lỗi tải hồ sơ, nên trang tự tải khi chưa có để báo lỗi và cho thử lại.
  const load = useCallback(() => {
    setError(null);
    api('/me').then((me) => setProfile(me.profile)).catch(setError);
  }, [setProfile]);
  useEffect(() => {
    if (!settingsReady) load();
  }, [settingsReady, load]);

  const closeSettings = () => { setShowSettings(false); setPrefsVersion((v) => v + 1); };

  return (
    <Container className="page-wide study-page py-4">
      <h1 className="visually-hidden">Góc học tập</h1>
      <StudyTabs />
      <StudySyncAlert />
      {!settingsReady && !error && <LoadingSpinner />}
      {/* Không tải được cài đặt thì đồng hồ vẫn dùng được; khóa nút cài đặt để không ghi đè cài đặt thật bằng giá trị mặc định. */}
      {!settingsReady && (
        <ErrorAlert error={error} onRetry={load}
          title="Không tải được cài đặt của bạn. Đồng hồ đang dùng cài đặt gần nhất trên thiết bị này hoặc mặc định." />
      )}
      {(settingsReady || error) && (
        <div className="study-column">
          <PomodoroTimer key={prefsVersion} onOpenSettings={() => setShowSettings(true)} settingsDisabled={!settingsReady} />
          <StudyStreakMini onSetGoal={() => setShowSettings(true)} />
        </div>
      )}

      <Modal show={showSettings} onHide={closeSettings} centered scrollable>
        <Modal.Header closeButton closeLabel="Đóng">
          <Modal.Title as="h2" className="h5">Cài đặt</Modal.Title>
        </Modal.Header>
        <Modal.Body>
          {settingsReady && <StudyGoalSettings className="study-modal-section mb-4" />}
          {settingsReady && <PomodoroSettings settings={timer.settings} className="study-modal-section mb-4" />}
          <StudyAlertSettings className="study-modal-section" />
        </Modal.Body>
      </Modal>
    </Container>
  );
}
