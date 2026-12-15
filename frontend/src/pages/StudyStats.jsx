// Thống kê học tập (FR-STU-05, FR-STU-06, FR-STU-08) – phụ trách: Minh Trọng. Server tính mọi số liệu theo giờ Việt Nam.
import { Fragment, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Alert, Button, Card, Col, Container, Row } from 'react-bootstrap';
import AsyncState from '../components/AsyncState.jsx';
import Icon from '../components/Icon.jsx';
import StudyBadge from '../components/StudyBadge.jsx';
import StudyChart from '../components/StudyChart.jsx';
import StudyGoalCard from '../components/StudyGoalCard.jsx';
import StudyStreakCard from '../components/StudyStreakCard.jsx';
import StudySyncAlert from '../components/StudySyncAlert.jsx';
import StudyTabs from '../components/StudyTabs.jsx';
import { usePomodoro } from '../context/PomodoroContext.jsx';
import { api } from '../lib/api.js';
import { weekComparison } from '../lib/studyStats.js';
import { formatMinutes } from '../lib/time.js';
import '../styles/study.css';

const PERIODS = [['today', 'Hôm nay'], ['week', 'Tuần này'], ['month', 'Tháng này']];

const remaining = (b, p) => (b.track === 'focus'
  ? `${formatMinutes(Math.max(0, b.threshold - p.focus_minutes_30d))} nữa trong 30 ngày`
  : `${Math.max(0, b.threshold - p.current_streak)} ngày nữa`);

/** "1 giờ 25 phút" với đơn vị nhỏ hơn số; thẻ hẹp thì xuống dòng giữa giờ và phút, không tách số khỏi đơn vị. */
function Duration({ minutes }) {
  const words = formatMinutes(minutes).split(' ');
  const parts = [];
  for (let i = 0; i < words.length; i += 2) parts.push([words[i], words[i + 1]]);
  return parts.map(([value, unit], i) => (
    <Fragment key={unit}>
      {i > 0 && ' '}
      <span className="text-nowrap">{value}<span className="study-stat-unit"> {unit}</span></span>
    </Fragment>
  ));
}

/** Học ít hơn vẫn dùng màu trung tính: trang này để khích lệ, không phải để cảnh báo. */
function WeekTrend({ daily }) {
  const { current, previous } = weekComparison(daily);
  const diff = current - previous;
  if (!previous) return null; // cùng kỳ tuần trước không học thì không có gì để so
  if (diff > 0) {
    return (
      <p className="study-trend is-up mb-0">
        <Icon name="arrowUp" size={16} />
        <span>Nhiều hơn {formatMinutes(diff)} so với cùng kỳ tuần trước</span>
      </p>
    );
  }
  return (
    <p className="study-trend mb-0">
      {diff < 0 ? `Ít hơn ${formatMinutes(-diff)} so với cùng kỳ tuần trước` : 'Bằng cùng kỳ tuần trước'}
    </p>
  );
}

function StatCard({ title, minutes, sessions, children }) {
  return (
    <Card body className="h-100">
      <h3 className="study-stat-title">{title}</h3>
      <p className="study-stat-value mb-0"><Duration minutes={minutes} /></p>
      <p className="text-body-secondary mb-0">{sessions} phiên</p>
      {children}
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
    <Container className="page-wide study-stats py-4">
      <h1 className="visually-hidden">Thống kê học tập</h1>
      <StudyTabs />
      <StudySyncAlert />
      <AsyncState loading={!stats && !error} error={error} empty={empty}
        onRetry={() => setReloadKey((k) => k + 1)} errorTitle="Không tải được thống kê"
        emptyTitle="Chưa có phiên tập trung nào" emptyMessage="Hoàn thành một phiên Pomodoro để bắt đầu streak."
        emptyAction={<Button as={Link} to="/study">Bắt đầu học</Button>}>
        {stats && (
          <>
            <StudyStreakCard streak={stats.streak} daily={stats.daily} />
            <StudyGoalCard daily={stats.daily} />
            {!stats.streak.today_done && stats.badges.some((b) => b.track === 'streak' && b.earned) && (
              <Alert variant="warning" className="mb-4">Học một phiên hôm nay để không mất huy hiệu streak. Bỏ lỡ cả ngày hôm nay, huy hiệu sẽ biến mất.</Alert>
            )}

            <h2 className="h5 mb-3">Thời gian tập trung</h2>
            {/* Điện thoại: hôm nay một hàng, tuần và tháng chung một hàng. */}
            <Row className="g-3 mb-4">
              {PERIODS.map(([key, title]) => (
                <Col xs={key === 'today' ? 12 : 6} md={4} key={key}>
                  <StatCard title={title} minutes={stats[key].minutes} sessions={stats[key].sessions}>
                    {key === 'week' && <WeekTrend daily={stats.daily} />}
                  </StatCard>
                </Col>
              ))}
            </Row>

            <StudyChart daily={stats.daily} />

            <h2 className="h5 mt-4 mb-3">Huy hiệu</h2>
            <Row as="ul" className="g-3 list-unstyled mb-4">
              {stats.badges.map((b) => (
                <Col as="li" xs={12} sm={6} md={3} key={b.key}>
                  <Card body className="h-100">
                    <StudyBadge badge={b} showLabel locked={!b.earned} size={28} />
                    <div className="small text-body-secondary mt-2">{b.description}</div>
                    <div className="small mt-1">{b.earned ? 'Đang giữ' : `Còn ${remaining(b, stats.badge_progress)}`}</div>
                  </Card>
                </Col>
              ))}
            </Row>
            <p className="small text-body-secondary mb-0">
              Tính theo giờ Việt Nam, vào ngày hoàn thành phiên. Tuần bắt đầu từ thứ Hai.
            </p>
          </>
        )}
      </AsyncState>
    </Container>
  );
}
