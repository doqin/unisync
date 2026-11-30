// Tự lưu các phiên tập trung đang chờ, ở mọi trang (FR-STU-04) – phụ trách: Minh Trọng. Dùng trong PomodoroProvider.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '../lib/api.js';
import { toSessionBody } from '../lib/pomodoro.js';
import { createStudySync } from '../lib/studySync.js';
import { supabase } from '../lib/supabase.js';

const RETRY_MS = 60_000;

/**
 * @returns {{ pendingCount: number, error: unknown, savedCount: number, retry: () => void, dismiss: () => void }}
 *   `savedCount` tăng mỗi khi lưu được phiên, để trang thống kê biết mà tải lại.
 */
export function useStudySync(store, userId, pendingCount) {
  // Lỗi gắn với `store` (mỗi người dùng một cái) để không hiện lỗi của tài khoản trước.
  const [failure, setFailure] = useState({ store: null, error: null });
  const [savedCount, setSavedCount] = useState(0);

  const flush = useMemo(() => createStudySync({
    store,
    send: async (session) => {
      // `api` dùng phiên đăng nhập hiện tại. Tab khác có thể vừa đổi tài khoản: không gửi phiên sang nhầm người.
      const { data } = await supabase.auth.getSession();
      if (data.session?.user.id !== userId) throw new Error('Phiên đăng nhập đã thay đổi. Hãy tải lại trang.');
      await api('/study/sessions', { method: 'POST', body: toSessionBody(session) });
    },
    onDone: ({ saved, error }) => {
      setFailure({ store, error });
      if (saved) setSavedCount((n) => n + saved);
    },
  }), [store, userId]);

  // Có phiên mới xong, hoặc mở lại trang khi còn phiên chưa gửi.
  useEffect(() => {
    if (userId && pendingCount > 0) flush();
  }, [flush, userId, pendingCount]);

  const waiting = Boolean(userId) && pendingCount > 0;
  useEffect(() => {
    if (!waiting) return undefined;
    const id = setInterval(flush, RETRY_MS);
    window.addEventListener('online', flush);
    return () => {
      clearInterval(id);
      window.removeEventListener('online', flush);
    };
  }, [flush, waiting]);

  const dismiss = useCallback(() => setFailure({ store: null, error: null }), []);
  const error = failure.store === store ? failure.error : null;
  return useMemo(
    () => ({ pendingCount, error, savedCount, retry: flush, dismiss }),
    [pendingCount, error, savedCount, flush, dismiss],
  );
}
