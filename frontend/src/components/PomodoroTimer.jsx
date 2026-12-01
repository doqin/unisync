// Mặt đồng hồ Pomodoro (FR-STU-01, FR-STU-03) – phụ trách: Minh Trọng.
import { useEffect, useReducer } from 'react';
import { Button, Card, Form } from 'react-bootstrap';
import { usePomodoro } from '../context/PomodoroContext.jsx';
import { LABEL_MAX, PHASES, formatClock, getRemaining } from '../lib/pomodoro.js';

const RADIUS = 54;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

const STATUS = { idle: 'Sẵn sàng', running: 'Đang chạy', paused: 'Đã tạm dừng' };
const START_LABEL = { idle: 'Bắt đầu', paused: 'Tiếp tục' };

/** Vẽ lại định kỳ khi đồng hồ chạy. Chỉ để cập nhật màn hình, không dùng để đếm thời gian. */
function useRepaint(active) {
  const [, repaint] = useReducer((n) => n + 1, 0);
  useEffect(() => {
    if (!active) return undefined;
    const id = setInterval(repaint, 250);
    document.addEventListener('visibilitychange', repaint); // quay lại tab: hiện đúng giờ ngay
    return () => {
      clearInterval(id);
      document.removeEventListener('visibilitychange', repaint);
    };
  }, [active]);
}

export default function PomodoroTimer() {
  const { timer, start, pause, reset, skipBreak, setLabel } = usePomodoro();
  const { phase, status, durationMs, focusDone, settings } = timer;
  const running = status === 'running';
  useRepaint(running);

  const remaining = getRemaining(timer, Date.now());
  const clock = formatClock(remaining);
  const label = PHASES[phase];
  const total = settings.long_break_every;
  const done = Math.min(focusDone, total);

  // Giờ còn lại trên tiêu đề tab để theo dõi khi đang ở tab khác; rời trang hoặc đặt lại thì trả tiêu đề cũ.
  useEffect(() => {
    if (status === 'idle') return undefined;
    const original = document.title;
    return () => { document.title = original; };
  }, [status]);
  useEffect(() => {
    if (status !== 'idle') document.title = `${clock} · ${label} – UniSync`;
  }, [status, clock, label]);

  return (
    <Card body className={`study-timer study-timer-${phase} text-center h-100`}>
      <ul className="study-phases list-unstyled" aria-label="Các loại phiên">
        {Object.entries(PHASES).map(([key, name]) => (
          <li key={key} className={key === phase ? 'study-phase is-current' : 'study-phase'}
            aria-current={key === phase ? 'step' : undefined}>
            {name}
          </li>
        ))}
      </ul>

      <div className="study-dial">
        <svg viewBox="0 0 120 120" aria-hidden="true" focusable="false">
          <circle className="study-dial-track" cx="60" cy="60" r={RADIUS} />
          <circle className="study-dial-progress" cx="60" cy="60" r={RADIUS}
            strokeDasharray={CIRCUMFERENCE} strokeDashoffset={CIRCUMFERENCE * (1 - remaining / durationMs)} />
        </svg>
        <div className="study-dial-text">
          <div className="study-clock" role="timer" aria-label="Thời gian còn lại">{clock}</div>
          <div className="text-body-secondary">{STATUS[status]}</div>
        </div>
      </div>
      {/* Chỉ đọc khi đổi phiên / trạng thái, không đọc từng giây. */}
      <p className="visually-hidden" aria-live="polite">{`${label}: ${STATUS[status]}`}</p>

      <div className="d-flex flex-wrap justify-content-center gap-2 mb-4">
        {/* Cùng một nút đổi nhãn để không mất focus bàn phím. */}
        <Button className="study-btn" onClick={running ? pause : start}>
          {running ? 'Tạm dừng' : START_LABEL[status]}
        </Button>
        <Button className="study-btn" variant="outline-primary" onClick={reset} disabled={status === 'idle'}>Đặt lại</Button>
        {phase !== 'focus' && (
          <Button className="study-btn" variant="outline-primary" onClick={skipBreak}>Bỏ qua giờ nghỉ</Button>
        )}
      </div>

      <Form.Group controlId="pomo-label" className="study-label mb-4 text-start">
        <Form.Label>Nhãn / môn học <span className="text-body-secondary">(không bắt buộc)</span></Form.Label>
        <Form.Control type="text" maxLength={LABEL_MAX} autoComplete="off" placeholder="Ví dụ: Giải tích"
          value={timer.label} onChange={(e) => setLabel(e.target.value)} />
      </Form.Group>

      <div className="study-cycle" aria-hidden="true">
        {Array.from({ length: total }, (_, i) => (
          <span key={i} className={i < done ? 'study-cycle-dot is-done' : 'study-cycle-dot'} />
        ))}
      </div>
      <p className="small text-body-secondary mt-2 mb-0">
        Đã xong {done}/{total} phiên tập trung của chu kỳ này
      </p>
    </Card>
  );
}
