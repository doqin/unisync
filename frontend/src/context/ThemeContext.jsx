// Giao diện sáng/tối: người dùng chọn "system" (theo hệ điều hành, mặc định), "light" hoặc "dark".
// Lựa chọn lưu ở localStorage (chỉ là sở thích hiển thị của trình duyệt, không cần lưu lên máy chủ).
// Kết quả áp lên <html data-bs-theme="…">; script nội tuyến trong index.html làm cùng việc này trước khi vẽ để không bị nháy sáng.
import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useState } from 'react';

const KEY = 'unisync-theme';
const MODES = ['system', 'light', 'dark'];
const query = () => window.matchMedia('(prefers-color-scheme: dark)');

const readMode = () => {
  try {
    const v = localStorage.getItem(KEY);
    return MODES.includes(v) ? v : 'system';
  } catch {
    return 'system';
  }
};

const ThemeContext = createContext(null);
export const useTheme = () => useContext(ThemeContext);

export function ThemeProvider({ children }) {
  const [mode, setModeState] = useState(readMode);
  const [systemDark, setSystemDark] = useState(() => query().matches);

  useEffect(() => {
    const mq = query();
    const onChange = (e) => setSystemDark(e.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  const resolved = mode === 'system' ? (systemDark ? 'dark' : 'light') : mode;

  // Layout effect: chạy trước mọi useEffect của component con, nên con đọc biến CSS (vd. biểu đồ canvas) sẽ thấy giá trị mới.
  useLayoutEffect(() => {
    document.documentElement.setAttribute('data-bs-theme', resolved);
  }, [resolved]);

  const setMode = useCallback((next) => {
    if (!MODES.includes(next)) return;
    setModeState(next);
    try {
      if (next === 'system') localStorage.removeItem(KEY);
      else localStorage.setItem(KEY, next);
    } catch { /* trình duyệt chặn lưu trữ: vẫn đổi được trong phiên này */ }
  }, []);

  const value = useMemo(() => ({ mode, resolved, setMode }), [mode, resolved, setMode]);
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}
