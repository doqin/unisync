// Huy hiệu học tập của một người (mỗi chuỗi một cái cao nhất), lấy từ cache dùng chung (lib/badgeCache.js).
import { useEffect, useSyncExternalStore } from 'react';
import { api } from '../lib/api.js';
import { createBadgeCache } from '../lib/badgeCache.js';

export const badgeCache = createBadgeCache({
  fetchBadges: async (ids) => (await api(`/badges?ids=${ids.join(',')}`)).badges,
});

/** @returns mảng huy hiệu, hoặc `undefined` khi chưa tải xong (không hiển thị gì, như mảng rỗng). */
export function useUserBadges(userId) {
  useEffect(() => {
    if (userId) badgeCache.request(userId);
  }, [userId]);
  return useSyncExternalStore(badgeCache.subscribe, () => (userId ? badgeCache.peek(userId) : undefined));
}
