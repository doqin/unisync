// Đồng hồ Pomodoro dùng chung toàn ứng dụng – phụ trách: Minh Trọng.
// Đặt ngoài <Routes> để vẫn tự chuyển phiên khi người dùng rời /study sang trang khác.
import { createContext, useCallback, useContext, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { openPipWindow } from '../lib/docPip.js';
import { useAuth } from './AuthContext.jsx';
import { useStudyAlerts } from '../hooks/useStudyAlerts.js';
import { useStudySync } from '../hooks/useStudySync.js';
import { advance, applySettings, pause, reset, selectPhase, setLabel, skipBreak, start } from '../lib/pomodoro.js';
import { createPomodoroStore } from '../lib/pomodoroStore.js';
import { wakeAfter } from '../lib/wakeTimer.js';

const PomodoroContext = createContext(null);
export const usePomodoro = () => useContext(PomodoroContext);

export function PomodoroProvider({ children }) {
  const { user, profile } = useAuth();
  const userId = user?.id;
  const store = useMemo(() => createPomodoroStore(userId), [userId]);
  const timer = useSyncExternalStore(store.subscribe, store.getSnapshot);

  // Vừa đổi tài khoản, `profile` có thể còn là của người trước: chỉ dùng khi đúng chủ.
  const settingsReady = Boolean(userId) && profile?.id === userId;
  const saved = settingsReady ? profile.pomodoro_settings : null;
  useEffect(() => {
    if (settingsReady) store.update((s, now) => applySettings(s, saved, now));
  }, [store, settingsReady, saved]);

  // Hẹn giờ chỉ để "đánh thức" đúng lúc; có chuyển phiên hay không do `advance` quyết định theo giờ thực.
  // Hẹn giờ có thể chạy sớm vài ms (trạng thái chưa đổi) nên phải tự hẹn lại.
  useEffect(() => {
    if (timer.status !== 'running') return undefined;
    let cancel = () => {};
    const check = () => {
      cancel();
      store.update(advance);
      const current = store.getSnapshot();
      if (current.status === 'running') cancel = wakeAfter(check, Math.max(50, current.endsAt - Date.now()));
    };
    check();
    document.addEventListener('visibilitychange', check);
    window.addEventListener('focus', check);
    window.addEventListener('pageshow', check);
    return () => {
      cancel();
      document.removeEventListener('visibilitychange', check);
      window.removeEventListener('focus', check);
      window.removeEventListener('pageshow', check);
    };
  }, [store, timer]);

  const sync = useStudySync(store, userId, timer.pending.length);
  const unlockAlerts = useStudyAlerts(store, userId, timer);

  // Cửa sổ nổi (Document PiP): nội dung do PomodoroPip vẽ vào qua portal, ở đây chỉ giữ cửa sổ.
  const [pipWindow, setPipWindow] = useState(null);
  const openPip = useCallback(async () => {
    const pip = await openPipWindow();
    if (!pip) return;
    pip.addEventListener('pagehide', () => setPipWindow(null), { once: true });
    setPipWindow(pip);
  }, []);
  const closePip = useCallback(() => setPipWindow((pip) => { pip?.close(); return null; }), []);
  // Đổi tài khoản / đăng xuất: đóng cửa sổ nổi của người trước.
  useEffect(() => closePip, [userId, closePip]);
  // Dự phòng khi `pagehide` không tới (vd. bấm "Quay lại thẻ" trong cửa sổ nổi): tab chính được focus lại
  // hoặc hiện lại mà cửa sổ nổi đã đóng thì bỏ nó, để đồng hồ nổi trong trang hiện lại.
  useEffect(() => {
    if (!pipWindow) return undefined;
    const check = () => { if (pipWindow.closed) setPipWindow(null); };
    const id = setInterval(check, 1000);
    window.addEventListener('focus', check);
    document.addEventListener('visibilitychange', check);
    return () => {
      clearInterval(id);
      window.removeEventListener('focus', check);
      document.removeEventListener('visibilitychange', check);
    };
  }, [pipWindow]);

  const value = useMemo(() => ({
    timer,
    settingsReady,
    sync,
    pipWindow,
    openPip,
    closePip,
    start: () => { unlockAlerts(); store.update(start); },
    pause: () => store.update(pause),
    reset: () => store.update(reset),
    skipBreak: () => { unlockAlerts(); store.update(skipBreak); },
    setLabel: (label) => store.update((s) => setLabel(s, label)),
    selectPhase: (phase) => store.update((s, now) => selectPhase(s, phase, now)),
  }), [store, timer, settingsReady, sync, unlockAlerts, pipWindow, openPip, closePip]);

  return <PomodoroContext.Provider value={value}>{children}</PomodoroContext.Provider>;
}
