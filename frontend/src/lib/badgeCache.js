// Cache huy hiệu học tập theo người dùng (phía client). Huy hiệu không còn nằm trong payload bài đăng:
// mỗi người chỉ được hỏi `GET /api/badges?ids=…` khi chưa có trong cache hoặc đã quá TTL, nhờ vậy lướt
// bảng tin / mở lại bài đăng không bắt backend đọc lại phiên học của cùng một tác giả.
// Hàm thuần theo kiểu "store" (không phụ thuộc React) để test được; hook nằm ở hooks/useUserBadges.js.

/** Huy hiệu có thể trễ tối đa chừng này sau khi người đó đứt streak / đạt mốc mới. */
export const BADGE_TTL_MS = 5 * 60_000;
export const RETRY_AFTER_ERROR_MS = 30_000;
/** Khớp MAX_BADGE_IDS ở backend/src/routes/badges.js. */
export const MAX_IDS_PER_REQUEST = 50;

/**
 * @param {object} deps
 * @param {(ids: string[]) => Promise<Record<string, object[]>>} deps.fetchBadges
 * @param {() => number} [deps.now]
 * @param {number} [deps.ttl]
 */
export function createBadgeCache({ fetchBadges, now = Date.now, ttl = BADGE_TTL_MS }) {
  const entries = new Map(); // id → { value: huy hiệu[] (mỗi chuỗi một cái cao nhất), fetchedAt }
  const inFlight = new Set();
  const retryAt = new Map();
  const queue = new Set();
  const listeners = new Set();
  let timer = null;

  const emit = () => listeners.forEach((fn) => fn());
  const isFresh = (id) => {
    const entry = entries.get(id);
    return Boolean(entry) && now() - entry.fetchedAt < ttl;
  };
  const store = (id, value, at) => {
    const old = entries.get(id)?.value;
    // Giữ nguyên tham chiếu khi nội dung không đổi để component không render lại vô ích.
    entries.set(id, { value: JSON.stringify(old) === JSON.stringify(value) && old !== undefined ? old : value, fetchedAt: at });
  };

  async function run(ids) {
    ids.forEach((id) => inFlight.add(id));
    try {
      const data = await fetchBadges(ids);
      const at = now();
      ids.forEach((id) => store(id, data[id] ?? [], at));
      emit();
    } catch {
      // Huy hiệu chỉ là phần trang trí: lỗi mạng không được làm hỏng trang, chỉ thử lại sau một lúc.
      ids.forEach((id) => retryAt.set(id, now() + RETRY_AFTER_ERROR_MS));
    } finally {
      ids.forEach((id) => inFlight.delete(id));
    }
  }

  function flush() {
    timer = null;
    const ids = [...queue];
    queue.clear();
    for (let i = 0; i < ids.length; i += MAX_IDS_PER_REQUEST) run(ids.slice(i, i + MAX_IDS_PER_REQUEST));
  }

  return {
    /** Giá trị đang có: mảng huy hiệu (rỗng = đã biết là không có) hoặc `undefined` (chưa biết). Giữ giá trị cũ khi đang làm mới. */
    peek: (id) => entries.get(id)?.value,
    /** Yêu cầu có dữ liệu cho `id`; mọi yêu cầu trong cùng một nhịp được gộp thành một lần gọi mạng. */
    request(id) {
      if (isFresh(id) || inFlight.has(id) || (retryAt.get(id) ?? 0) > now()) return;
      queue.add(id);
      if (!timer) timer = setTimeout(flush, 0);
    },
    /** Ghi sẵn giá trị đã biết (ví dụ hồ sơ vừa tải đã kèm huy hiệu). */
    prime(id, value) {
      store(id, value ?? [], now());
      emit();
    },
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
  };
}
