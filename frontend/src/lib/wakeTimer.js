// Hẹn giờ ít bị trễ khi tab chạy nền (FR-STU-07) – phụ trách: Minh Trọng.
// Trình duyệt có thể gộp `setTimeout` của tab nền thành 1 lần/phút, làm âm báo kêu muộn; hẹn giờ trong Web Worker
// thường không bị như vậy. Vẫn giữ `setTimeout` làm dự phòng: cái nào đến trước thì chạy, cái còn lại bị hủy.
// Tab bị đóng băng hoặc máy ngủ thì cả hai đều dừng.
let worker; // undefined: chưa tạo; null: không dùng được
let seq = 0;
const callbacks = new Map();

function getWorker() {
  if (worker !== undefined) return worker;
  try {
    worker = new Worker(new URL('./wakeWorker.js', import.meta.url), { type: 'module' });
    worker.onmessage = ({ data: id }) => callbacks.get(id)?.();
    worker.onerror = () => { worker = null; };
  } catch {
    worker = null;
  }
  return worker;
}

/**
 * Gọi `fn` một lần sau `ms` mili giây.
 * @returns {() => void} hàm hủy
 */
export function wakeAfter(fn, ms) {
  const id = ++seq;
  const cancel = () => {
    if (!callbacks.delete(id)) return;
    clearTimeout(timeout);
    worker?.postMessage({ id });
  };
  const run = () => {
    if (!callbacks.has(id)) return;
    cancel();
    fn();
  };
  const timeout = setTimeout(run, ms);
  callbacks.set(id, run);
  getWorker()?.postMessage({ id, ms });
  return cancel;
}
