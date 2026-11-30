// Báo hết phiên bằng âm thanh và thông báo trình duyệt (FR-STU-07) – phụ trách: Minh Trọng.
import { canPlaySound, playChime } from './chime.js';
import { CATCH_UP_MS, PHASES } from './pomodoro.js';

// ───── Tùy chọn: lưu theo thiết bị vì quyền thông báo cũng theo thiết bị ─────

const PREFS_KEY = 'study-alerts';
const DEFAULT_PREFS = { sound: true, notify: false };
let memory = null; // dùng khi localStorage bị chặn hoặc đầy

export function getAlertPrefs() {
  if (memory) return memory;
  try {
    const raw = JSON.parse(localStorage.getItem(PREFS_KEY));
    return {
      sound: typeof raw?.sound === 'boolean' ? raw.sound : DEFAULT_PREFS.sound,
      notify: typeof raw?.notify === 'boolean' ? raw.notify : DEFAULT_PREFS.notify,
    };
  } catch {
    return DEFAULT_PREFS;
  }
}

/** @returns tùy chọn sau khi đổi */
export function setAlertPrefs(change) {
  const next = { ...getAlertPrefs(), ...change };
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(next));
    memory = null;
  } catch {
    memory = next;
  }
  return next;
}

// ───── Thông báo trình duyệt ─────

/** @returns {'unsupported' | 'default' | 'granted' | 'denied'} */
export const notifyPermission = () => (typeof Notification === 'undefined' ? 'unsupported' : Notification.permission);

/** @returns {boolean} false nếu không hiện được (Chrome Android chỉ cho tạo thông báo từ service worker) */
export function showNotification({ title, body }) {
  try {
    const n = new Notification(title, { body, icon: '/logo.svg', tag: 'pomodoro' });
    n.onclick = () => { window.focus(); n.close(); };
    return true;
  } catch {
    return false;
  }
}

// ───── Báo hết phiên ─────

/** Nội dung báo theo phiên vừa hết và phiên đang tới. */
export function alertMessage({ lastEnd, phase, durationMs }) {
  return {
    title: lastEnd.phase === 'focus' ? 'Hết giờ tập trung!' : 'Hết giờ nghỉ!',
    body: `Tiếp theo: ${PHASES[phase]} (${Math.round(durationMs / 60_000)} phút).`,
  };
}

/** Quá trễ (máy ngủ, vừa mở lại trang) thì không báo nữa. */
export const shouldAlert = (lastEnd, now) => Boolean(lastEnd) && now - lastEnd.endedAt <= CATCH_UP_MS;

const HOLD_MS = 3000;

/**
 * Chạy `action` một lần cho mỗi phiên, dù nhiều tab cùng gọi.
 * - Khóa được giữ thêm vài giây: các tab hết giờ gần như cùng lúc, khi đó localStorage có thể chưa kịp đồng bộ.
 * - Dấu trong localStorage: chặn tab nhận ra muộn hơn, sau khi khóa đã nhả.
 */
export async function oncePerSession(key, endedAt, action, holdMs = HOLD_MS) {
  const run = () => {
    try {
      if (localStorage.getItem(key) === String(endedAt)) return;
      localStorage.setItem(key, String(endedAt));
    } catch {
      // không có localStorage: chỉ dựa vào khóa
    }
    action();
  };
  if (!globalThis.navigator?.locks) return run(); // chỉ có trên HTTPS hoặc localhost
  return navigator.locks.request(key, { ifAvailable: true }, async (lock) => {
    if (!lock) return;
    run();
    await new Promise((resolve) => { setTimeout(resolve, holdMs); });
  });
}

/** Âm thanh và thông báo giành lượt riêng: tab chưa được phép phát âm thanh nhường cho tab phát được. */
export function alertSessionEnd(userId, timer) {
  const { endedAt } = timer.lastEnd;
  const prefs = getAlertPrefs();
  if (prefs.sound && canPlaySound()) oncePerSession(`pomodoro-sound:${userId}`, endedAt, playChime);
  if (prefs.notify && notifyPermission() === 'granted') {
    oncePerSession(`pomodoro-notify:${userId}`, endedAt, () => showNotification(alertMessage(timer)));
  }
}
