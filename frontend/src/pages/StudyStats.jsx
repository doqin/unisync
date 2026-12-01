// Thống kê học tập (FR-STU-05, FR-STU-06) – phụ trách: Minh Trọng. Server tính mọi số liệu theo giờ Việt Nam.
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Alert, Button, Card, Col, Container, Row } from 'react-bootstrap';
import AsyncState from '../components/AsyncState.jsx';
import StudyBadge from '../components/StudyBadge.jsx';
import StudyChart from '../components/StudyChart.jsx';
import StudySyncAlert from '../components/StudySyncAlert.jsx';
import { usePomodoro } from '../context/PomodoroContext.jsx';
import { api } from '../lib/api.js';
import { formatMinutes } from '../lib/time.js';
import '../styles/study.css';

const PERIODS = [['today', 'Hôm nay'], ['week', 'Tuần này'], ['month', 'Tháng này']];

function streakHint({ current, today_done: todayDone }) {
  if (todayDone) return 'Bạn đã học hôm nay. Tiếp tục vào ngày mai nhé!';
  if (current > 0) return 'Hoàn thành một phiên hôm nay để giữ streak.';
  return 'Hoàn thành một phiên hôm nay để bắt đầu streak mới.';
}

const remaining = (b, p) => (b.track === 'focus'
  ? `${formatMinutes(Math.max(0, b.threshold - p.focus_minutes_30d))} nữa trong 30 ngày`
  : `${Math.max(0, b.threshold - p.current_streak)} ngày nữa`);

function StatCard({ title, value, note, className = '' }) {
  return (
    <Card body className={`h-100 ${className}`.trim()}>
      <h3 className="h6 text-body-secondary mb-1">{title}</h3>
      <div className="study-stat-value">{value}</div>
      {note && <div className="text-body-secondary">{note}</div>}
    </Card>
  );
}

export default function StudyStats() {
  const { savedCount } = usePomodoro().sync;
  const [stats, setStats] = useState(null);
  const [error, setError] = useState(null);
  const [reloadKey, setReloadKey] = useState(0);

  // `savedCount` đổi khi vừa lưu xong một phiên: tải lại nhưng vẫn giữ số liệu cũ trên màn hình.
  useEffect(() => {
    let alive = true;
    setError(null);
    api('/study/stats')
      .then((data) => alive && setStats(data))
      .catch((e) => alive && setError(e));
    return () => { alive = false; };
  }, [savedCount, reloadKey]);

  // Có ít nhất một phiên thì chuỗi dài nhất luôn ≥ 1.
  const empty = stats ? stats.streak.longest === 0 : undefined;

  return (
    <Container className="py-4">
      <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-4">
        <h1 className="h3 mb-0">Thống kê học tập</h1>
        <Button as={Link} to="/study" variant="outline-primary">Về đồng hồ</Button>
      </div>
      <StudySyncAlert />
      <AsyncState loading={!stats && !error} error={error} empty={empty}
        onRetry={() => setReloadKey((k) => k + 1)} errorTitle="Không tải được thống kê"
        emptyTitle="Chưa có phiên tập trung nào" emptyMessage="Hoàn thành một phiên Pomodoro để bắt đầu streak."
        emptyAction={<Button as={Link} to="/study">Bắt đầu học</Button>}>
        {stats && (
          <>
            <h2 className="h5 mb-3">Streak</h2>
            <Row className="g-3 mb-2">
              <Col xs={12} sm={6}>
                <StatCard title="Hiện tại" value={`${stats.streak.current} ngày`} className="study-streak" />
              </Col>
              <Col xs={12} sm={6}><StatCard title="Dài nhất" value={`${stats.streak.longest} ngày`} /></Col>
            </Row>
            <p className="text-body-secondary mb-4">{streakHint(stats.streak)}</p>
            {!stats.streak.today_done && stats.badges.some((b) => b.track === 'streak' && b.earned) && (
              <Alert variant="warning">Học một phiên hôm nay để không mất huy hiệu streak. Bỏ lỡ cả ngày hôm nay, huy hiệu sẽ biến mất.</Alert>
            )}

            <h2 className="h5 mb-3">Thời gian tập trung</h2>
            <Row className="g-3 mb-2">
              {PERIODS.map(([key, title]) => (
                <Col xs={12} md={4} key={key}>
                  <StatCard title={title} value={formatMinutes(stats[key].minutes)} note={`${stats[key].sessions} phiên`} />
                </Col>
              ))}
            </Row>
            <p className="small text-body-secondary mb-4">
              Tính theo giờ Việt Nam, vào ngày hoàn thành phiên. Tuần bắt đầu từ thứ Hai.
            </p>

            <StudyChart daily={stats.daily} />

            <h2 className="h5 mt-4 mb-3">Huy hiệu</h2>
            <Row as="ul" className="g-3 list-unstyled mb-4">
              {stats.badges.map((b) => (
                <Col as="li" xs={12} sm={6} md={3} key={b.key}>
                  <Card body className="h-100">
                    {b.earned ? <StudyBadge badge={b} showLabel /> : <span className="study-badge study-badge--locked">{b.label}</span>}
                    <div className="small text-body-secondary mt-2">{b.description}</div>
                    <div className="small mt-1">{b.earned ? 'Đang giữ' : `Còn ${remaining(b, stats.badge_progress)}`}</div>
                  </Card>
                </Col>
              ))}
            </Row>
          </>
        )}
      </AsyncState>
    </Container>
  );
}
