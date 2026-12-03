// Nội dung cửa sổ nổi Pomodoro (Document PiP), vẽ bằng portal nên dùng chung trạng thái với đồng hồ chính.
// Phụ trách: Minh Trọng.
import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useLocation } from 'react-router-dom';
import Icon from './Icon.jsx';
import { useRepaint } from './PomodoroTimer.jsx';
import { usePomodoro } from '../context/PomodoroContext.jsx';
import { PIP_SUPPORTED } from '../lib/docPip.js';
import { PHASES, formatClock, getRemaining } from '../lib/pomodoro.js';

const RADIUS = 54;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;
const STATUS = { idle: 'Sẵn sàng', running: 'Đang chạy', paused: 'Đã tạm dừng' };

function PipContent({ win }) {
  const { timer, start, pause, reset, skipBreak } = usePomodoro();
  const { phase, status, durationMs } = timer;
  const running = status === 'running';
  useRepaint(running, win);

  const remaining = getRemaining(timer, Date.now());
  const clock = formatClock(remaining);
  const label = PHASES[phase];

  useEffect(() => {
    win.document.title = status === 'idle' ? 'Pomodoro – UniSync' : `${clock} · ${label}`;
  }, [win, status, clock, label]);

  return (
    <main className={`pomo-pip pomo-mini-${phase}`}>
      <p className="pomo-pip-phase">
        {label}
        {timer.label && <span className="pomo-mini-subject"> · {timer.label}</span>}
      </p>

      <div className="pomo-pip-dial">
        <svg viewBox="0 0 120 120" aria-hidden="true" focusable="false">
          <circle className="pomo-pip-track" cx="60" cy="60" r={RADIUS} />
          <circle className="pomo-pip-progress" cx="60" cy="60" r={RADIUS}
            strokeDasharray={CIRCUMFERENCE} strokeDashoffset={CIRCUMFERENCE * (1 - remaining / durationMs)} />
        </svg>
        <div className="pomo-pip-text">
          <div className="pomo-pip-clock" role="timer" aria-label="Thời gian còn lại">{clock}</div>
          <div className="pomo-pip-status">{STATUS[status]}</div>
        </div>
      </div>
      <p className="visually-hidden" aria-live="polite">{`${label}: ${STATUS[status]}`}</p>

      <div className="pomo-pip-actions">
        <button type="button" className="pomo-mini-btn" onClick={reset} disabled={status === 'idle'}
          aria-label="Đặt lại" title="Đặt lại">
          <Icon name="reset" size={18} />
        </button>
        <button type="button" className="pomo-mini-btn is-primary pomo-pip-main" onClick={running ? pause : start}
          aria-label={running ? 'Tạm dừng' : 'Bắt đầu'} title={running ? 'Tạm dừng' : 'Bắt đầu'}>
          <Icon name={running ? 'pause' : 'play'} size={22} />
        </button>
        {phase !== 'focus' ? (
          <button type="button" className="pomo-mini-btn" onClick={skipBreak}
            aria-label="Bỏ qua giờ nghỉ" title="Bỏ qua giờ nghỉ">
            <Icon name="skip" size={18} />
          </button>
        ) : <span className="pomo-pip-spacer" aria-hidden="true" />}
      </div>
    </main>
  );
}

/**
 * Gắn trong Layout; chỉ vẽ khi cửa sổ nổi đang mở.
 * Rời /study lúc đồng hồ đang chạy thì tự mở cửa sổ nổi. Trình duyệt chỉ cho mở ngay sau
 * một thao tác của người dùng: bấm liên kết trong trang thì được; nút Back của trình duyệt hay gõ địa chỉ thì
 * không, khi đó lệnh mở thất bại im lặng và vẫn còn đồng hồ nổi trong trang.
 */
export default function PomodoroPip() {
  const { pipWindow, openPip, closePip, timer } = usePomodoro();
  const { pathname } = useLocation();
  const prevPath = useRef(pathname);
  useEffect(() => {
    const left = prevPath.current === '/study' && pathname !== '/study';
    prevPath.current = pathname;
    // Về Góc học tập đã có đồng hồ đầy đủ: đóng cửa sổ nổi.
    if (pathname === '/study') { if (pipWindow) closePip(); return; }
    if (left && PIP_SUPPORTED && !pipWindow && timer.status === 'running'
      && navigator.userActivation?.isActive !== false) {
      openPip();
    }
  }, [pathname]); // eslint-disable-line react-hooks/exhaustive-deps -- chỉ xét lúc đổi trang

  if (!pipWindow) return null;
  return createPortal(<PipContent win={pipWindow} />, pipWindow.document.body);
}
