// Báo khi một phiên tự hết giờ, ở mọi trang (FR-STU-07) – phụ trách: Minh Trọng. Dùng trong PomodoroProvider.
import { useEffect, useRef } from 'react';
import { unlockSound } from '../lib/chime.js';
import { alertSessionEnd, getAlertPrefs, shouldAlert } from '../lib/studyAlerts.js';

function unlockAlerts() {
  if (getAlertPrefs().sound) unlockSound();
}

/** @returns {() => void} gọi khi người dùng bấm chạy đồng hồ, để sau này được phép phát âm báo */
export function useStudyAlerts(store, userId, timer) {
  const { lastEnd, status } = timer;
  const seen = useRef({ store: null, endedAt: null });

  // Mọi tab đều thấy `lastEnd` đổi (tự chuyển phiên hoặc nhận từ tab khác); `alertSessionEnd` lo việc chỉ báo một lần.
  useEffect(() => {
    const endedAt = lastEnd?.endedAt ?? null;
    const previous = seen.current;
    seen.current = { store, endedAt };
    // Vừa mở trang hoặc vừa đổi tài khoản: phiên này đã hết từ trước.
    if (previous.store !== store || previous.endedAt === endedAt) return;
    if (userId && shouldAlert(lastEnd, Date.now())) alertSessionEnd(userId, timer);
  }, [store, userId, lastEnd, timer]);

  // Tải lại trang khi đồng hồ đang chạy thì mất quyền phát âm thanh: lấy lại ở lần bấm kế tiếp.
  useEffect(() => {
    if (status !== 'running') return undefined;
    document.addEventListener('click', unlockAlerts);
    document.addEventListener('keydown', unlockAlerts);
    return () => {
      document.removeEventListener('click', unlockAlerts);
      document.removeEventListener('keydown', unlockAlerts);
    };
  }, [status]);

  return unlockAlerts;
}
