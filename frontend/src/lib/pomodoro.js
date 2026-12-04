// Logic đồng hồ Pomodoro (FR-STU-01..03) – phụ trách: Minh Trọng.
// Hàm thuần: nhận trạng thái + thời điểm hiện tại, trả trạng thái mới (hoặc chính trạng thái cũ nếu không đổi).
//
// Khi chạy chỉ lưu MỐC KẾT THÚC (`endsAt`); thời gian còn lại luôn là `endsAt - Date.now()`. Trình duyệt có làm chậm
// hay dừng hẳn bộ hẹn giờ ở tab nền thì số hiển thị vẫn đúng (không cộng dồn từng nhịp `setInterval`).

export const PHASES = {
  focus: 'Tập trung',
  short_break: 'Nghỉ ngắn',
  long_break: 'Nghỉ dài',
};

export const DEFAULT_SETTINGS = { focus: 25, short_break: 5, long_break: 15, long_break_every: 4 };

// Phải khớp với backend/src/lib/pomodoro.js.
export const LIMITS = {
  focus: [1, 180],
  short_break: [1, 60],
  long_break: [1, 120],
  long_break_every: [1, 12],
};

/**
 * Trễ không quá mức này thì các phiên nối tiếp nhau đúng mốc thời gian thực (tab nền bị làm chậm khoảng 1 phút/nhịp).
 * Trễ hơn (máy ngủ, đã đóng trang) thì chỉ kết thúc phiên đang chạy rồi chờ bấm bắt đầu, để không tự tính
 * những phiên tập trung mà người dùng không có mặt.
 */
export const CATCH_UP_MS = 5 * 60_000;

const MINUTE = 60_000;

/** Độ dài tối đa của nhãn / môn học, khớp với backend/src/routes/study.js. */
export const LABEL_MAX = 100;

export function isValidSetting(key, value) {
  const [min, max] = LIMITS[key];
  return Number.isInteger(value) && value >= min && value <= max;
}

/** Trường thiếu hoặc không hợp lệ được thay bằng giá trị mặc định. */
export function normalizeSettings(raw) {
  return Object.fromEntries(Object.entries(DEFAULT_SETTINGS)
    .map(([key, fallback]) => [key, isValidSetting(key, raw?.[key]) ? raw[key] : fallback]));
}

/** Đưa về đầu một phiên, chưa chạy. */
function idle(state, phase) {
  const durationMs = state.settings[phase] * MINUTE;
  return { ...state, phase, status: 'idle', durationMs, remainingMs: durationMs, endsAt: null };
}

function run(state, startedAt) {
  return { ...state, status: 'running', endsAt: startedAt + state.remainingMs };
}

/**
 * `focusDone`: số phiên tập trung đã xong kể từ lần nghỉ dài gần nhất.
 * `remainingMs` chỉ có nghĩa khi không chạy; khi chạy dùng `getRemaining()`.
 * `pending`: phiên tập trung đã xong nhưng chưa lưu lên server (FR-STU-04). Nằm chung trạng thái với đồng hồ nên
 * được ghi cùng lúc với bước chuyển phiên: mất mạng hay tải lại trang đều không mất phiên.
 * `lastEnd`: phiên gần nhất tự hết giờ (không tính bỏ qua), để báo hết phiên (FR-STU-07).
 */
export function createTimer(settings) {
  return idle({ settings: normalizeSettings(settings), focusDone: 0, label: '', pending: [], lastEnd: null }, 'focus');
}

/** Kẹp trong [0, durationMs] để số hiển thị vẫn hợp lý nếu đồng hồ hệ thống bị chỉnh lùi. */
export function getRemaining(state, now) {
  if (state.status !== 'running') return state.remainingMs;
  return Math.min(state.durationMs, Math.max(0, state.endsAt - now));
}

/** Phiên kế tiếp sau khi phiên hiện tại hoàn thành, chưa chạy. */
function nextPhase(state) {
  if (state.phase === 'focus') {
    const focusDone = state.focusDone + 1;
    const session = { endedAt: state.endsAt, minutes: Math.round(state.durationMs / MINUTE), label: state.label.trim() };
    const pending = [...state.pending, session];
    return idle({ ...state, focusDone, pending }, focusDone >= state.settings.long_break_every ? 'long_break' : 'short_break');
  }
  return idle({ ...state, focusDone: state.phase === 'long_break' ? 0 : state.focusDone }, 'focus');
}

/** Phiên hiện tại tự hết giờ: như `nextPhase` nhưng ghi lại để báo. */
function complete(state) {
  return { ...nextPhase(state), lastEnd: { phase: state.phase, endedAt: state.endsAt } };
}

/** Chuyển phiên nếu đã đến giờ. Gọi lúc nào, bao nhiêu lần cũng được. */
export function advance(state, now) {
  if (state.status !== 'running' || now < state.endsAt) return state;
  if (now - state.endsAt > CATCH_UP_MS) return complete(state);
  let next = state;
  // Phiên sau bắt đầu đúng lúc phiên trước kết thúc, không phải lúc trình duyệt kịp xử lý, nên không trôi dần.
  while (now >= next.endsAt) next = run(complete(next), next.endsAt);
  return next;
}

/** Bắt đầu hoặc tiếp tục. */
export function start(state, now) {
  return state.status === 'running' ? state : run(state, now);
}

export function pause(state, now) {
  const current = advance(state, now); // bấm đúng lúc hết phiên: chuyển phiên trước rồi mới dừng
  if (current.status !== 'running') return current;
  return { ...current, status: 'paused', remainingMs: getRemaining(current, now), endsAt: null };
}

/** Đặt lại phiên hiện tại về đầu; giữ số phiên tập trung đã hoàn thành. */
export function reset(state, now) {
  const current = advance(state, now);
  return idle(current, current.phase);
}

/** Bỏ qua giờ nghỉ và tập trung ngay. Phiên tập trung không bỏ qua được để không bị tính là hoàn thành. */
export function skipBreak(state, now) {
  const current = advance(state, now);
  return current.phase === 'focus' ? current : run(nextPhase(current), now);
}

/**
 * Người dùng tự chọn loại phiên. Chỉ khi chưa chạy, để không nhảy phiên giữa chừng làm sai chu kỳ hay số phiên
 * đã lưu. Giữ số phiên tập trung đã xong; tự chọn nghỉ dài thì hết nghỉ dài vẫn bắt đầu chu kỳ mới như bình thường.
 */
export function selectPhase(state, phase, now) {
  const current = advance(state, now);
  if (current.status !== 'idle' || !(phase in PHASES) || phase === current.phase) return current;
  return idle(current, phase);
}

/** Đổi cài đặt: phiên chưa bắt đầu đổi ngay; phiên đang chạy / tạm dừng giữ nguyên, áp dụng từ phiên kế tiếp. */
export function applySettings(state, raw, now) {
  const settings = normalizeSettings(raw);
  const current = advance(state, now);
  if (Object.keys(settings).every((key) => settings[key] === current.settings[key])) return current;
  const next = { ...current, settings };
  return next.status === 'idle' ? idle(next, next.phase) : next;
}

/** Nhãn / môn học, gắn vào phiên lúc hoàn thành. Giữ nguyên khoảng trắng vì người dùng có thể đang gõ dở. */
export function setLabel(state, label) {
  return label === state.label ? state : { ...state, label };
}

/** Bỏ phiên khỏi hàng chờ. `endedAt` là duy nhất vì hai phiên không thể kết thúc cùng lúc. */
export function removePending(state, endedAt) {
  const pending = state.pending.filter((p) => p.endedAt !== endedAt);
  return pending.length === state.pending.length ? state : { ...state, pending };
}

/** Nội dung gửi tới POST /api/study/sessions. */
export function toSessionBody({ endedAt, minutes, label }) {
  return {
    started_at: new Date(endedAt - minutes * MINUTE).toISOString(),
    duration_minutes: minutes,
    label: label || null,
  };
}

const isTimestamp = (ms) => Number.isInteger(ms) && ms > 0 && ms < 8.64e15; // giới hạn của Date
const isPending = (p) => isTimestamp(p?.endedAt) && isValidSetting('focus', p.minutes) && typeof p.label === 'string';

const isLastEnd = (e) => isTimestamp(e?.endedAt) && Object.hasOwn(PHASES, e.phase);

/** Đọc trạng thái đã lưu. Dữ liệu hỏng → null. Thiếu `label` / `pending` / `lastEnd` (bản lưu cũ) vẫn đọc được. */
export function parseTimer(json) {
  let raw;
  try {
    raw = JSON.parse(json);
  } catch {
    return null;
  }
  if (!raw || !Object.hasOwn(PHASES, raw.phase) || !Number.isInteger(raw.focusDone) || raw.focusDone < 0) return null;

  const base = {
    settings: normalizeSettings(raw.settings),
    focusDone: raw.focusDone,
    label: typeof raw.label === 'string' ? raw.label : '',
    pending: Array.isArray(raw.pending) ? raw.pending.filter(isPending) : [],
    lastEnd: isLastEnd(raw.lastEnd) ? raw.lastEnd : null,
  };
  if (raw.status === 'idle') return idle(base, raw.phase);

  const { phase, status, durationMs, remainingMs, endsAt } = raw;
  const validDuration = Number.isFinite(durationMs) && durationMs > 0 && durationMs <= LIMITS[phase][1] * MINUTE;
  const validRemaining = Number.isFinite(remainingMs) && remainingMs >= 0 && remainingMs <= durationMs;
  if (!validDuration || !validRemaining) return null;
  if (status === 'paused') return { ...base, phase, status, durationMs, remainingMs, endsAt: null };
  if (status === 'running' && Number.isFinite(endsAt)) return { ...base, phase, status, durationMs, remainingMs, endsAt };
  return null;
}

/** 1500000 → "25:00". Làm tròn lên để chỉ hiện 00:00 khi thật sự hết giờ. */
export function formatClock(ms) {
  const total = Math.ceil(ms / 1000);
  const pad = (n) => String(n).padStart(2, '0');
  return `${pad(Math.floor(total / 60))}:${pad(total % 60)}`;
}
