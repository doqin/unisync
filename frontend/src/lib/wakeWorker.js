// Web Worker hẹn giờ cho wakeTimer.js. Nhận { id, ms } để hẹn, { id } để hủy; đến giờ thì gửi lại `id`.
const timers = new Map();

self.onmessage = ({ data: { id, ms } }) => {
  clearTimeout(timers.get(id));
  timers.delete(id);
  if (ms === undefined) return;
  timers.set(id, setTimeout(() => {
    timers.delete(id);
    self.postMessage(id);
  }, ms));
};
