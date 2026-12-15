// Thanh tiến độ mục tiêu học hôm nay (FR-STU-08) – phụ trách: Minh Trọng.
import Icon from './Icon.jsx';
import { goalProgress } from '../lib/studyStats.js';
import { formatMinutes } from '../lib/time.js';

/** @param {{ minutes: number, goal: number, className?: string }} props */
export default function StudyGoalBar({ minutes, goal, className = '' }) {
  const { percent, left, done } = goalProgress(minutes, goal);
  return (
    <div className={`study-goal ${done ? 'is-done' : ''} ${className}`.trim()}>
      <div className="d-flex justify-content-between align-items-baseline gap-2 mb-1">
        <span className="study-goal-label">
          <Icon name="target" size={18} /> Mục tiêu hôm nay
        </span>
        <span className="small text-body-secondary text-nowrap">
          {formatMinutes(minutes)} / {formatMinutes(goal)}
        </span>
      </div>
      {/* Tự viết thay ProgressBar của react-bootstrap: nó gắn aria-label lên khung ngoài, không lên phần tử role="progressbar". */}
      <div className="progress study-goal-bar">
        <div className="progress-bar" role="progressbar" style={{ width: `${percent}%` }}
          aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100}
          aria-label={`Đã học ${formatMinutes(minutes)} trên mục tiêu ${formatMinutes(goal)}`} />
      </div>
      <p className="small mb-0 mt-1">
        {done ? 'Đã đạt mục tiêu hôm nay ✓' : `Còn ${formatMinutes(left)} nữa để đạt mục tiêu.`}
      </p>
    </div>
  );
}
