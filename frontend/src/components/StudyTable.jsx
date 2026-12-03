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
      <td className="study-table-labels">
        <Labels labels={day.labels ?? []} empty={studied ? 'không đặt nhãn' : 'không có'} />
      </td>
    </tr>
  );
}

const MAX_LABELS = 3;

/** Các nhãn / môn học của ngày, nhiều phút nhất trước; dài quá thì gộp phần còn lại thành "+N khác". */
function Labels({ labels, empty }) {
  if (labels.length === 0) return <Dash text={empty} />;
  const shown = labels.slice(0, MAX_LABELS);
  const rest = labels.slice(MAX_LABELS);
  return (
    <ul className="study-label-list">
      {shown.map((l) => (
        <li key={l.label}>
          <span className="study-label-name">{l.label}</span>{' '}
          <span className="study-label-min">{formatMinutes(l.minutes)}</span>
        </li>
      ))}
      {rest.length > 0 && (
        <li className="study-label-more" title={rest.map((l) => `${l.label}: ${formatMinutes(l.minutes)}`).join('\n')}>
          +{rest.length} khác
          <span className="visually-hidden">: {rest.map((l) => `${l.label} ${formatMinutes(l.minutes)}`).join(', ')}</span>
        </li>
      )}
    </ul>
  );
}

/**
 * @param {{ days: { date: string, minutes: number, sessions: number, labels?: { label: string, minutes: number }[] }[] }} props
 *   cũ → mới, phần tử cuối là hôm nay
 */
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
            <tr>
              <th scope="col">Ngày</th><th scope="col">Thời gian</th><th scope="col">Phiên</th>
              <th scope="col" className="study-table-labels">Công việc</th>
            </tr>
          </thead>
          <tbody>
            {[...days].reverse().map((d) => <DayRow key={d.date} day={d} isToday={d === today} />)}
          </tbody>
          <tfoot>
            <tr><th scope="row">Tổng</th><td>{formatMinutes(minutes)}</td><td>{sessions}</td><td /></tr>
          </tfoot>
        </table>
      </div>
    </details>
  );
}
