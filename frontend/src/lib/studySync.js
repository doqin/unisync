// Gửi các phiên tập trung đang chờ lên server (FR-STU-04) – phụ trách: Minh Trọng.
// Gửi trùng (nhiều tab, mất phản hồi) là an toàn: server nhận ra cùng một phiên.
import { removePending } from './pomodoro.js';

/**
 * @param {object} deps
 * @param {ReturnType<typeof import('./pomodoroStore.js').createPomodoroStore>} deps.store
 * @param {(session: object) => Promise<unknown>} deps.send ném lỗi có `status` khi server từ chối, không có khi mất mạng
 * @param {(result: { saved: number, error: unknown }) => void} deps.onDone gọi sau mỗi lượt gửi
 * @returns {() => Promise<void>} gửi mọi phiên đang chờ; gọi khi đang gửi thì bỏ qua
 */
export function createStudySync({ store, send, onDone }) {
  let running = false;

  return async function flush() {
    if (running) return;
    running = true;
    const tried = new Set();
    let saved = 0;
    let error = null;
    try {
      for (;;) {
        // Đọc lại mỗi vòng: có thể vừa có phiên mới, hoặc tab khác đã gửi xong.
        const session = store.getSnapshot().pending.find((p) => !tried.has(p.endedAt));
        if (!session) break;
        tried.add(session.endedAt);
        try {
          await send(session);
          saved += 1;
        } catch (e) {
          error = e;
          if (!e?.status) break; // mất mạng: các phiên còn lại cũng sẽ lỗi, để lần sau
          if (e.status !== 400) continue; // giữ lại để gửi lại; 400 = không bao giờ hợp lệ nên bỏ
        }
        store.update((s) => removePending(s, session.endedAt));
      }
    } finally {
      running = false;
    }
    onDone({ saved, error });
  };
}
