// Hook dùng chung tải danh sách người dùng Mutual và quản lý `knownUsers` / `registerMention` cho @mention (FR-SOC-01, FR-SOC-03, FR-SOC-05).
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useAuth } from '../context/AuthContext.jsx';
import { api } from '../lib/api.js';

const MUTUALS_TTL_MS = 60_000;
const mutualsCache = new Map(); // userId -> { items, fetchedAt }
const inFlightRequests = new Map(); // userId -> Promise<object[]>

function getFreshCachedMutuals(userId) {
  const entry = mutualsCache.get(userId);
  if (!entry) return null;
  if (Date.now() - entry.fetchedAt >= MUTUALS_TTL_MS) {
    mutualsCache.delete(userId);
    return null;
  }
  return entry.items;
}

function fetchMutualsForUser(userId) {
  const existing = inFlightRequests.get(userId);
  if (existing) return existing;

  const promise = api('/follows/mutuals?limit=100')
    .then((res) => {
      const items = Array.isArray(res?.items) ? res.items : [];
      mutualsCache.set(userId, { items, fetchedAt: Date.now() });
      return items;
    })
    .finally(() => {
      inFlightRequests.delete(userId);
    });

  inFlightRequests.set(userId, promise);
  return promise;
}

function appendUniqueUsers(current, candidates) {
  let next = current;
  for (const u of candidates) {
    if (!u?.id || !u?.full_name) continue;
    const fullName = String(u.full_name).trim();
    if (!fullName) continue;
    const exists = next.some((x) => x.id === u.id && x.full_name === fullName);
    if (!exists) {
      if (next === current) next = [...current];
      next.push({ id: u.id, full_name: fullName });
    }
  }
  return next;
}

/**
 * Tải danh sách Mutual để gợi ý `@mention` và gom tập `knownUsers` để mã hóa token trước khi gửi.
 * @param {object} [options]
 * @param {boolean} [options.enabled=true] Có tải danh sách Mutual ngay hay chờ mở chế độ chỉnh sửa
 * @param {Array<{ id: string, full_name: string }>} [options.extraUsers=[]] Danh sách người dùng bổ sung (ví dụ tác giả bình luận)
 */
export default function useMentionUsers({ enabled = true, extraUsers = [] } = {}) {
  const { user } = useAuth();
  const userId = user?.id ?? null;

  const [mutuals, setMutuals] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [pickedMentions, setPickedMentions] = useState([]);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    if (!userId) {
      setMutuals([]);
      setLoading(false);
      setError(null);
      setPickedMentions([]);
      return undefined;
    }

    if (!enabled) {
      return undefined;
    }

    const cached = getFreshCachedMutuals(userId);
    if (cached) {
      setMutuals(cached);
      setLoading(false);
      setError(null);
      return undefined;
    }

    let alive = true;
    setLoading(true);
    setError(null);

    fetchMutualsForUser(userId)
      .then((items) => {
        if (!alive) return;
        setMutuals(items);
        setLoading(false);
      })
      .catch((ex) => {
        if (!alive) return;
        setError(ex);
        setLoading(false);
      });

    return () => {
      alive = false;
    };
  }, [userId, enabled, reloadKey]);

  const retry = useCallback(() => {
    if (!userId) return;
    mutualsCache.delete(userId);
    setReloadKey((k) => k + 1);
  }, [userId]);

  const registerMention = useCallback((u) => {
    if (!u?.id || !u?.full_name) return;
    setPickedMentions((cur) => appendUniqueUsers(cur, [u]));
  }, []);

  const registerMentions = useCallback((list) => {
    if (!Array.isArray(list) || list.length === 0) return;
    setPickedMentions((cur) => appendUniqueUsers(cur, list));
  }, []);

  const resetMentions = useCallback(() => {
    setPickedMentions([]);
  }, []);

  const knownUsers = useMemo(
    () => [...mutuals, ...pickedMentions, ...extraUsers],
    [mutuals, pickedMentions, extraUsers],
  );

  return {
    mutuals,
    loading,
    error,
    retry,
    knownUsers,
    registerMention,
    registerMentions,
    resetMentions,
  };
}
