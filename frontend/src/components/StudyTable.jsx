// Bảng số liệu dưới biểu đồ thời gian học (FR-STU-06) – phụ trách: Minh Trọng.
// Trình đọc màn hình không đọc được biểu đồ canvas nên bảng là nơi xem số liệu từng ngày: ngày được đọc đầy đủ.
import Icon from './Icon.jsx';
import { formatFullDay, formatShortDay } from '../lib/studyChart.js';
import { formatMinutes } from '../lib/time.js';

/** Dấu "–" cho ngày không có phiên; trình đọc màn hình đọc `text`. */
function Dash({ text }) {
  return <><span aria-hidden="true">–</span><span className="visually-hidden">{text}</span></>;
}

function DayRow({ day, isToday }) {
  const studied = day.sessions > 0;
  const className = [isToday && 'is-today', !studied && 'is-empty'].filter(Boolean).join(' ');
  return (
    <tr className={className || undefined}>
      <th scope="row">
        <span className="study-table-date" aria-hidden="true">{formatShortDay(day.date)}</span>
        <span className="visually-hidden">{formatFullDay(day.date)}</span>
        {isToday && <>{' '}<span className="study-table-today">Hôm nay</span></>}
      </th>
      <td>{studied ? formatMinutes(day.minutes) : <Dash text={isToday ? 'chưa học' : 'không học'} />}</td>
      <td>{studied ? day.sessions : <Dash text="0" />}</td>
    </tr>
  );
}

/** @param {{ days: { date: string, minutes: number, sessions: number }[] }} props cũ → mới, phần tử cuối là hôm nay */
export default function StudyTable({ days }) {
  const today = days.at(-1);
  const minutes = days.reduce((sum, d) => sum + d.minutes, 0);
  const sessions = days.reduce((sum, d) => sum + d.sessions, 0);
  // 7 ngày vừa khung (xem max-height ở study.css); dài hơn thì cuộn bên trong, nên phải focus được để cuộn bằng bàn phím.
  const scrollProps = days.length > 7
    ? { tabIndex: 0, role: 'region', 'aria-label': `Bảng số liệu ${days.length} ngày gần nhất` }
    : {};

  return (
    <details className="study-data mt-3">
      <summary className="study-data-toggle">
        <span className="study-data-show">Xem bảng số liệu</span>
        <span className="study-data-hide">Ẩn bảng số liệu</span>
        <Icon name="chevronDown" size={18} />
      </summary>
      <div className="study-data-scroll" {...scrollProps}>
        <table className="study-table">
          <thead>
            <tr><th scope="col">Ngày</th><th scope="col">Thời gian</th><th scope="col">Phiên</th></tr>
          </thead>
          <tbody>
            {[...days].reverse().map((d) => <DayRow key={d.date} day={d} isToday={d === today} />)}
          </tbody>
          <tfoot>
            <tr><th scope="row">Tổng</th><td>{formatMinutes(minutes)}</td><td>{sessions}</td></tr>
          </tfoot>
        </table>
      </div>
    </details>
  );
}
