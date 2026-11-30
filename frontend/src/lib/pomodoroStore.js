// Nơi giữ trạng thái đồng hồ Pomodoro của một người dùng, lưu ở localStorage – phụ trách: Minh Trọng.
// Nhờ đó tải lại trang không mất phiên đang chạy, và nhiều tab UniSync dùng chung một đồng hồ.
import { createTimer, parseTimer } from './pomodoro.js';

/** @param {string | undefined} userId không có (chưa đăng nhập) thì chỉ giữ trong bộ nhớ */
export function createPomodoroStore(userId) {
  const key = userId ? `pomodoro:${userId}` : null;
  const listeners = new Set();
  let persisted = Boolean(key); // false khi localStorage bị chặn hoặc đầy: chuyển sang chỉ giữ trong bộ nhớ
  let state = read() ?? createTimer();

  function read() {
    if (!persisted) return null;
    try {
      return parseTimer(localStorage.getItem(key));
    } catch {
      persisted = false;
      return null;
    }
  }

  function write() {
    if (!persisted) return;
    try {
      localStorage.setItem(key, JSON.stringify(state));
    } catch {
      persisted = false;
    }
  }

  function set(next) {
    if (next === state) return;
    state = next;
    listeners.forEach((listener) => listener());
  }

  // Tab khác vừa đổi đồng hồ. Dữ liệu bị xóa hoặc hỏng thì giữ trạng thái trong bộ nhớ.
  function onStorage(e) {
    if (persisted && e.key === key) set(parseTimer(e.newValue) ?? state);
  }

  return {
    getSnapshot: () => state,

    subscribe(listener) {
      if (listeners.size === 0) window.addEventListener('storage', onStorage);
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
        if (listeners.size === 0) window.removeEventListener('storage', onStorage);
      };
    },

    /**
     * Đọc lại bản đã lưu trước khi tính: tab vừa "thức dậy" có thể chưa nhận sự kiện `storage` và sẽ ghi đè
     * thay đổi mới hơn của tab khác bằng trạng thái cũ của nó.
     * @param {(state: object, now: number) => object} change hàm thuần trong lib/pomodoro.js
     */
    update(change) {
      const saved = read();
      const current = saved && JSON.stringify(saved) !== JSON.stringify(state) ? saved : state;
      const next = change(current, Date.now());
      set(next);
      if (next !== current) write();
    },
  };
}
