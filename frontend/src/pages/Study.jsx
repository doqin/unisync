// Góc học tập – phụ trách: Minh Trọng. Đồng hồ Pomodoro, nhãn phiên và cài đặt (FR-STU-01..04).
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Button, Col, Container, Row } from 'react-bootstrap';
import ErrorAlert from '../components/ErrorAlert.jsx';
import LoadingSpinner from '../components/LoadingSpinner.jsx';
import PomodoroSettings from '../components/PomodoroSettings.jsx';
import PomodoroTimer from '../components/PomodoroTimer.jsx';
import StudySyncAlert from '../components/StudySyncAlert.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { usePomodoro } from '../context/PomodoroContext.jsx';
import { api } from '../lib/api.js';
import '../styles/study.css';

export default function Study() {
  const { setProfile } = useAuth();
  const { timer, settingsReady } = usePomodoro();
  const [error, setError] = useState(null);

  // AuthContext bỏ qua lỗi tải hồ sơ, nên trang tự tải khi chưa có để báo lỗi và cho thử lại.
  const load = useCallback(() => {
    setError(null);
    api('/me').then((me) => setProfile(me.profile)).catch(setError);
  }, [setProfile]);
  useEffect(() => {
    if (!settingsReady) load();
  }, [settingsReady, load]);

  return (
    <Container className="py-4">
      <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-4">
        <h1 className="h3 mb-0">Góc học tập</h1>
        <Button as={Link} to="/study/stats" variant="outline-primary">Xem thống kê</Button>
      </div>
      <StudySyncAlert />
      {!settingsReady && !error && <LoadingSpinner />}
      {/* Không tải được cài đặt thì đồng hồ vẫn dùng được; ẩn form để không ghi đè cài đặt thật bằng giá trị mặc định. */}
      {!settingsReady && (
        <ErrorAlert error={error} onRetry={load}
          title="Không tải được cài đặt của bạn. Đồng hồ đang dùng cài đặt gần nhất trên thiết bị này hoặc mặc định." />
      )}
      {(settingsReady || error) && (
        <Row className="g-4 justify-content-center">
          <Col xs={12} lg={7}><PomodoroTimer /></Col>
          {settingsReady && <Col xs={12} lg={5}><PomodoroSettings settings={timer.settings} /></Col>}
        </Row>
      )}
    </Container>
  );
}
