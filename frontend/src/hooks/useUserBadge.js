// Huy hiệu học tập của một người, lấy từ cache dùng chung (lib/badgeCache.js).
import { useEffect, useSyncExternalStore } from 'react';
import { api } from '../lib/api.js';
import { createBadgeCache } from '../lib/badgeCache.js';

export const badgeCache = createBadgeCache({
  fetchBadges: async (ids) => (await api(`/badges?ids=${ids.join(',')}`)).badges,
});

/** @returns huy hiệu cao nhất, hoặc `null` / `undefined` khi không có / chưa tải xong (cùng không hiển thị gì). */
export function useUserBadge(userId) {
  useEffect(() => {
    if (userId) badgeCache.request(userId);
  }, [userId]);
  return useSyncExternalStore(badgeCache.subscribe, () => (userId ? badgeCache.peek(userId) : null));
}
