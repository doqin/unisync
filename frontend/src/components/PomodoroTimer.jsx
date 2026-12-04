// Mặt đồng hồ Pomodoro (FR-STU-01, FR-STU-03) – phụ trách: Minh Trọng.
import { useEffect, useReducer, useRef, useState } from 'react';
import { Button, Card, Form } from 'react-bootstrap';
import Icon from './Icon.jsx';
import { usePomodoro } from '../context/PomodoroContext.jsx';
import { unlockSound } from '../lib/chime.js';
import { LABEL_MAX, PHASES, formatClock, getRemaining } from '../lib/pomodoro.js';
import { getAlertPrefs, setAlertPrefs } from '../lib/studyAlerts.js';

const RADIUS = 54;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

const START_LABEL = { idle: 'Bắt đầu', paused: 'Tiếp tục' };
const DOING = { focus: 'Đang tập trung', short_break: 'Đang nghỉ ngắn', long_break: 'Đang nghỉ dài' };

/** Chữ trong viên thuốc trên mặt đồng hồ, vd. "Sẵn sàng tập trung". */
function statusText(status, phase) {
  if (status === 'running') return DOING[phase];
  if (status === 'paused') return 'Đã tạm dừng';
  return `Sẵn sàng ${PHASES[phase].toLowerCase()}`;
}

/**
 * Vẽ lại định kỳ khi đồng hồ chạy. Chỉ để cập nhật màn hình, không dùng để đếm thời gian.
 * `win`: cửa sổ dùng để hẹn giờ. Cửa sổ nổi truyền chính nó vào vì nó luôn hiện, còn tab chính ở nền bị
 * trình duyệt làm chậm bộ hẹn giờ (có khi chỉ 1 lần/phút).
 */
export function useRepaint(active, win = window) {
  const [, repaint] = useReducer((n) => n + 1, 0);
  useEffect(() => {
    if (!active || !win) return undefined;
    const id = win.setInterval(repaint, 250);
    win.document.addEventListener('visibilitychange', repaint); // quay lại tab: hiện đúng giờ ngay
    return () => {
      win.clearInterval(id);
      win.document.removeEventListener('visibilitychange', repaint);
    };
  }, [active, win]);
}

const FULLSCREEN_OK = typeof document !== 'undefined' && document.fullscreenEnabled;

/** Phóng to một phần tử ra toàn màn hình; Esc (do trình duyệt xử lý) hoặc bấm lại để thoát. */
function useFullscreen(ref) {
  const [on, setOn] = useState(false);
  useEffect(() => {
    const onChange = () => setOn(document.fullscreenElement === ref.current);
    document.addEventListener('fullscreenchange', onChange);
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, [ref]);
  const toggle = () => {
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    else ref.current?.requestFullscreen().catch(() => {});
  };
  return [on, toggle];
}

/** @param {{ onOpenSettings: () => void, settingsDisabled?: boolean }} props */
export default function PomodoroTimer({ onOpenSettings, settingsDisabled = false }) {
  const { timer, start, pause, reset, skipBreak, setLabel, selectPhase } = usePomodoro();
  const { phase, status, durationMs, focusDone, settings } = timer;
  const running = status === 'running';
  useRepaint(running);

  const cardRef = useRef(null);
  const [fullscreen, toggleFullscreen] = useFullscreen(cardRef);
  const [sound, setSound] = useState(() => getAlertPrefs().sound);
  const toggleSound = () => {
    const next = !sound;
    setSound(setAlertPrefs({ sound: next }).sound);
    if (next) unlockSound();
  };

  const remaining = getRemaining(timer, Date.now());
  const clock = formatClock(remaining);
  const label = PHASES[phase];
  const total = settings.long_break_every;
  const done = Math.min(focusDone, total);
  const pill = statusText(status, phase);
  // Giờ còn lại trên tiêu đề tab do PomodoroMini (luôn gắn trong Layout) đảm nhiệm, nên vẫn còn khi sang trang khác.

  return (
    <Card ref={cardRef} className={`study-card study-timer study-timer-${phase}${fullscreen ? ' is-fullscreen' : ''}`}>
      <Card.Body>
        <div className="study-timer-top">
          {/* Chỉ đổi được loại phiên khi chưa bấm bắt đầu (hoặc sau khi đặt lại). */}
          <div className="study-phases" role="group" aria-label="Chọn loại phiên">
            {Object.entries(PHASES).map(([key, name]) => (
              <button type="button" key={key} className={key === phase ? 'study-phase is-current' : 'study-phase'}
                aria-pressed={key === phase} disabled={status !== 'idle' && key !== phase}
                title={status !== 'idle' && key !== phase ? 'Đặt lại đồng hồ để đổi loại phiên' : undefined}
                onClick={() => selectPhase(key)}>
                {name} <span className="study-phase-min">({settings[key]}p)</span>
              </button>
            ))}
          </div>
          <div className="study-tools">
            <button type="button" className="study-tool" onClick={toggleSound} aria-pressed={sound}
              title={sound ? 'Tắt âm báo hết phiên' : 'Bật âm báo hết phiên'} aria-label="Âm báo hết phiên">
              <Icon name={sound ? 'volume' : 'volumeOff'} />
            </button>
            {/* Hộp thoại nằm ngoài khung đang phóng to nên phải thoát toàn màn hình trước. */}
            <button type="button" className="study-tool" disabled={settingsDisabled}
              onClick={() => { if (document.fullscreenElement) document.exitFullscreen().catch(() => {}); onOpenSettings(); }}
              title="Cài đặt Pomodoro và thông báo" aria-label="Cài đặt">
              <Icon name="settings" />
            </button>
            {FULLSCREEN_OK && (
              <button type="button" className="study-tool" onClick={toggleFullscreen}
                title={fullscreen ? 'Thoát toàn màn hình (Esc)' : 'Toàn màn hình'}
                aria-label={fullscreen ? 'Thoát toàn màn hình' : 'Toàn màn hình'}>
                <Icon name={fullscreen ? 'shrink' : 'expand'} />
              </button>
            )}
          </div>
        </div>

        <div className="study-dial">
          <svg viewBox="0 0 120 120" aria-hidden="true" focusable="false">
            <circle className="study-dial-track" cx="60" cy="60" r={RADIUS} />
            <circle className="study-dial-progress" cx="60" cy="60" r={RADIUS}
              strokeDasharray={CIRCUMFERENCE} strokeDashoffset={CIRCUMFERENCE * (1 - remaining / durationMs)} />
          </svg>
          <div className="study-dial-text">
            <div className="study-status-pill" aria-hidden="true">{pill}</div>
            <div className="study-clock" role="timer" aria-label="Thời gian còn lại">{clock}</div>
          </div>
        </div>
        {/* Chỉ đọc khi đổi phiên / trạng thái, không đọc từng giây. */}
        <p className="visually-hidden" aria-live="polite">{`${label}: ${pill}`}</p>

        <Form.Group controlId="pomo-label" className="study-label">
          <Form.Label visuallyHidden>Nhãn / môn học (không bắt buộc)</Form.Label>
          <Icon name="tag" size={20} className="study-label-icon" />
          <Form.Control type="text" maxLength={LABEL_MAX} autoComplete="off" placeholder="Nhãn / môn học, vd. Giải tích"
            value={timer.label} onChange={(e) => setLabel(e.target.value)} />
        </Form.Group>

        <div className="study-controls">
          <button type="button" className="study-round-btn" onClick={reset} disabled={status === 'idle'}
            aria-label="Đặt lại" title="Đặt lại">
            <Icon name="reset" />
          </button>
          {/* Cùng một nút đổi nhãn để không mất focus bàn phím. */}
          <Button className="study-main-btn" onClick={running ? pause : start}>
            <Icon name={running ? 'pause' : 'play'} />
            <span>{running ? 'Tạm dừng' : START_LABEL[status]}</span>
          </Button>
          {/* Chỉ bỏ qua được giờ nghỉ; lúc tập trung giữ chỗ trống để nút chính vẫn nằm giữa. */}
          {phase === 'focus' ? <span className="study-round-btn is-placeholder" aria-hidden="true" /> : (
            <button type="button" className="study-round-btn" onClick={skipBreak}
              aria-label="Bỏ qua giờ nghỉ" title="Bỏ qua giờ nghỉ">
              <Icon name="skip" />
            </button>
          )}
        </div>

        <div className="study-cycle" aria-hidden="true">
          {Array.from({ length: total }, (_, i) => (
            <span key={i} className={`study-cycle-dot${i < done ? ' is-done' : ''}${i === done && phase === 'focus' ? ' is-current' : ''}`} />
          ))}
        </div>
        <p className="study-cycle-text">Đã xong {done}/{total} phiên tập trung trước khi nghỉ dài</p>
      </Card.Body>
    </Card>
  );
}
