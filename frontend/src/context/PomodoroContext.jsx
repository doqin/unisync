// Đồng hồ Pomodoro dùng chung toàn ứng dụng – phụ trách: Minh Trọng.
// Đặt ngoài <Routes> để vẫn tự chuyển phiên khi người dùng rời /study sang trang khác.
import { createContext, useContext, useEffect, useMemo, useSyncExternalStore } from 'react';
import { useAuth } from './AuthContext.jsx';
import { useStudyAlerts } from '../hooks/useStudyAlerts.js';
import { useStudySync } from '../hooks/useStudySync.js';
import { advance, applySettings, pause, reset, setLabel, skipBreak, start } from '../lib/pomodoro.js';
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

  const value = useMemo(() => ({
    timer,
    settingsReady,
    sync,
    start: () => { unlockAlerts(); store.update(start); },
    pause: () => store.update(pause),
    reset: () => store.update(reset),
    skipBreak: () => { unlockAlerts(); store.update(skipBreak); },
    setLabel: (label) => store.update((s) => setLabel(s, label)),
  }), [store, timer, settingsReady, sync, unlockAlerts]);

  return <PomodoroContext.Provider value={value}>{children}</PomodoroContext.Provider>;
}
