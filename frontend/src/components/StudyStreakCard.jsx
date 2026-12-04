// Thẻ streak ở trang thống kê học tập (FR-STU-05) – phụ trách: Minh Trọng.
import { Card } from 'react-bootstrap';
import Icon from './Icon.jsx';
import { formatFullDay } from '../lib/studyChart.js';
import { currentWeek } from '../lib/studyStats.js';

const STATE_TEXT = { done: 'đã học', missed: 'không học', pending: 'chưa học', upcoming: 'chưa tới' };

function streakHint({ current, today_done: todayDone }) {
  if (todayDone) return 'Bạn đã học hôm nay. Tiếp tục vào ngày mai nhé!';
  if (current > 0) return 'Hoàn thành một phiên hôm nay để giữ streak.';
  return 'Hoàn thành một phiên hôm nay để bắt đầu streak mới.';
}

/**
 * @param {object} props
 * @param {{ current: number, longest: number, today_done: boolean }} props.streak
 * @param {{ date: string, minutes: number, sessions: number }[]} props.daily 30 ngày gần nhất, cũ → mới
 */
export default function StudyStreakCard({ streak, daily }) {
  return (
    <Card body as="section" aria-labelledby="study-streak-title" className="study-streak mb-4">
      <div className="study-streak-main">
        <span className={`study-streak-flame${streak.current > 0 ? ' is-lit' : ''}`}><Icon name="flame" size={36} /></span>
        <div>
          <h2 id="study-streak-title" className="h6 text-body-secondary mb-0">Streak hiện tại</h2>
          <p className="study-streak-value mb-0">{streak.current}<span> ngày liên tiếp</span></p>
          <p className="text-body-secondary mb-0">Dài nhất: <strong>{streak.longest} ngày</strong></p>
        </div>
      </div>
      {/* Mỗi trạng thái khác nhau cả về hình (dấu tích, gạch ngang, chấm, viền đứt), không chỉ về màu. */}
      <ol className="study-week" aria-label="Các ngày trong tuần này">
        {currentWeek(daily).map((d) => (
          <li key={d.date} className={`study-week-day is-${d.state}${d.isToday ? ' is-today' : ''}`}
            aria-current={d.isToday ? 'date' : undefined}>
            <span className="study-week-label" aria-hidden="true">{d.label}</span>
            <span className="study-week-mark" aria-hidden="true">{d.state === 'done' && <Icon name="tick" size={18} />}</span>
            <span className="visually-hidden">{formatFullDay(d.date)}: {STATE_TEXT[d.state]}</span>
          </li>
        ))}
      </ol>
      <p className="study-streak-hint mb-0">{streakHint(streak)}</p>
    </Card>
  );
}
