// Thẻ streak gọn ở trang Tập trung, dẫn sang thống kê (FR-STU-05) – phụ trách: Minh Trọng.
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Button, Card, Placeholder } from 'react-bootstrap';
import Icon from './Icon.jsx';
import { usePomodoro } from '../context/PomodoroContext.jsx';
import { api } from '../lib/api.js';

export default function StudyStreakMini() {
  const { savedCount } = usePomodoro().sync;
  const [streak, setStreak] = useState(null);
  const [error, setError] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  // Vừa lưu xong một phiên (`savedCount` đổi) thì tải lại, vẫn giữ số cũ trên màn hình.
  useEffect(() => {
    let alive = true;
    setError(false);
    api('/study/stats')
      .then((data) => alive && setStreak(data.streak))
      .catch(() => alive && setError(true));
    return () => { alive = false; };
  }, [savedCount, reloadKey]);

  return (
    <Card body as="section" aria-labelledby="streak-mini-title" className="study-card study-streak-mini">
      <div className="study-streak-mini-main">
        <span className={`study-streak-mini-flame${streak?.current > 0 ? ' is-lit' : ''}`}>
          <Icon name="flame" size={28} />
        </span>
        <div className="min-w-0">
          {streak ? (
            <p className="study-streak-mini-value mb-0">
              <span id="streak-mini-title">{streak.current} ngày</span>
              <span className={`study-streak-mini-chip${streak.today_done ? ' is-done' : ''}`}>
                {streak.today_done ? 'Đạt hôm nay ✓' : 'Chưa học hôm nay'}
              </span>
            </p>
          ) : error ? (
            <p id="streak-mini-title" className="mb-0">
              Không tải được streak.{' '}
              <Button variant="link" className="p-0 align-baseline" onClick={() => setReloadKey((k) => k + 1)}>Thử lại</Button>
            </p>
          ) : (
            <Placeholder as="p" animation="glow" className="mb-0" aria-busy="true">
              <span id="streak-mini-title" className="visually-hidden">Đang tải streak…</span>
              <Placeholder xs={5} />
            </Placeholder>
          )}
          <p className="small text-body-secondary mb-0">Chuỗi học tập liên tục (UTC+7)</p>
        </div>
      </div>
      <Link to="/study/stats" className="study-streak-mini-link">
        Xem chi tiết thống kê & biểu đồ <Icon name="arrowRight" size={18} />
      </Link>
    </Card>
  );
}
