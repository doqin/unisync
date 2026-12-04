// Đồng hồ Pomodoro thu nhỏ nổi trên màn hình khi rời Góc học tập – phụ trách: Minh Trọng.
// Luôn gắn trong Layout (khi đã đăng nhập) để giữ giờ còn lại trên tiêu đề tab ở mọi trang.
import { useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import Icon from './Icon.jsx';
import { useRepaint } from './PomodoroTimer.jsx';
import { usePomodoro } from '../context/PomodoroContext.jsx';
import { PIP_SUPPORTED } from '../lib/docPip.js';
import { PHASES, formatClock, getRemaining } from '../lib/pomodoro.js';
import '../styles/pomodoro-mini.css';

const COLLAPSE_KEY = 'unisync:pomodoro-mini-collapsed';

function readCollapsed() {
  try { return localStorage.getItem(COLLAPSE_KEY) === '1'; } catch { return false; }
}
function writeCollapsed(value) {
  try { localStorage.setItem(COLLAPSE_KEY, value ? '1' : '0'); } catch { /* không lưu được thì thôi */ }
}

// Bấm X: ẩn đồng hồ nổi tới hết phiên hiện tại (đồng hồ vẫn chạy). Sang phiên mới thì hiện lại.
const HIDDEN_KEY = 'unisync:pomodoro-mini-hidden';
const phaseKey = (t) => `${t.phase}:${t.focusDone}:${t.lastEnd?.endedAt ?? 0}`;

function readHidden() {
  try { return sessionStorage.getItem(HIDDEN_KEY); } catch { return null; }
}
function writeHidden(value) {
  try { sessionStorage.setItem(HIDDEN_KEY, value); } catch { /* không lưu được thì thôi */ }
}

export default function PomodoroMini() {
  const { timer, start, pause, pipWindow, openPip } = usePomodoro();
  const { pathname } = useLocation();
  const [collapsed, setCollapsed] = useState(readCollapsed);
  const [hiddenFor, setHiddenFor] = useState(readHidden);

  // Cửa sổ nổi vừa đóng ("Quay lại thẻ" hoặc tắt): luôn hiện lại đồng hồ nổi, bỏ cả lần bấm X trước đó.
  const hadPip = useRef(Boolean(pipWindow));
  useEffect(() => {
    if (hadPip.current && !pipWindow) { setHiddenFor(null); writeHidden(''); }
    hadPip.current = Boolean(pipWindow);
  }, [pipWindow]);
  const { phase, status, durationMs } = timer;
  const running = status === 'running';
  useRepaint(running);

  const remaining = getRemaining(timer, Date.now());
  const clock = formatClock(remaining);
  const label = PHASES[phase];

  // Giờ còn lại trên tiêu đề tab; đặt lại thì trả tiêu đề cũ.
  useEffect(() => {
    if (status === 'idle') return undefined;
    const original = document.title;
    return () => { document.title = original; };
  }, [status]);
  useEffect(() => {
    if (status !== 'idle') document.title = `${clock} · ${label} – UniSync`;
  }, [status, clock, label, pathname]);

  // Ở /study đã có đồng hồ đầy đủ; chưa bắt đầu thì không cần nổi lên; cửa sổ nổi đang mở thì khỏi hiện trùng.
  // Đã bấm X trong phiên này cũng ẩn.
  if (status === 'idle' || pathname === '/study' || pipWindow || hiddenFor === phaseKey(timer)) return null;

  const toggleCollapsed = (value) => { setCollapsed(value); writeCollapsed(value); };
  const hide = () => { const key = phaseKey(timer); setHiddenFor(key); writeHidden(key); };
  const progress = durationMs > 0 ? Math.min(1, Math.max(0, 1 - remaining / durationMs)) : 0;
  const style = { '--pomo-progress': `${progress * 360}deg` };

  if (collapsed) {
    return (
      <button type="button" className={`pomo-mini pomo-mini-${phase} is-collapsed`} style={style}
        onClick={() => toggleCollapsed(false)}
        aria-label={`Mở đồng hồ Pomodoro: ${label}, còn ${clock}${running ? '' : ', đã tạm dừng'}`}>
        <span className="pomo-mini-ring" aria-hidden="true" />
        <span className="pomo-mini-clock-sm" aria-hidden="true">{clock}</span>
      </button>
    );
  }

  return (
    <section className={`pomo-mini pomo-mini-${phase}`} style={style} aria-label="Đồng hồ Pomodoro">
      <span className="pomo-mini-ring" aria-hidden="true" />
      <Link to="/study" className="pomo-mini-body" title="Mở Góc học tập">
        <span className="pomo-mini-phase">
          {label}{running ? '' : ' · Tạm dừng'}
          {timer.label && <span className="pomo-mini-subject"> · {timer.label}</span>}
        </span>
        <span className="pomo-mini-clock" role="timer">{clock}</span>
      </Link>
      <div className="pomo-mini-actions">
        <button type="button" className="pomo-mini-btn is-primary" onClick={running ? pause : start}
          aria-label={running ? 'Tạm dừng' : 'Tiếp tục'} title={running ? 'Tạm dừng' : 'Tiếp tục'}>
          <Icon name={running ? 'pause' : 'play'} size={18} />
        </button>
        {PIP_SUPPORTED && (
          <button type="button" className="pomo-mini-btn" onClick={openPip}
            aria-label="Mở cửa sổ nổi (hiện trên mọi tab và ứng dụng)" title="Mở cửa sổ nổi">
            <Icon name="pip" size={18} />
          </button>
        )}
        <button type="button" className="pomo-mini-btn" onClick={() => toggleCollapsed(true)}
          aria-label="Thu nhỏ đồng hồ" title="Thu nhỏ">
          <Icon name="minimize" size={18} />
        </button>
        <button type="button" className="pomo-mini-btn" onClick={hide}
          aria-label="Ẩn đồng hồ nổi (đồng hồ vẫn chạy)" title="Ẩn (đồng hồ vẫn chạy)">
          <Icon name="close" size={18} />
        </button>
      </div>
    </section>
  );
}
