// Cửa sổ nổi luôn nằm trên cùng (Document Picture-in-Picture) cho đồng hồ Pomodoro – phụ trách: Minh Trọng.
// Chỉ Chrome/Edge ≥ 116 hỗ trợ; trình duyệt khác thì ẩn nút mở. Phải gọi từ thao tác của người dùng (bấm nút).

export const PIP_SUPPORTED = typeof window !== 'undefined' && 'documentPictureInPicture' in window;

/** Chép CSS của trang chính (thẻ <style> do Vite chèn khi dev, <link> khi build) sang cửa sổ nổi. */
function copyStyles(target) {
  document.head.querySelectorAll('style, link[rel="stylesheet"]').forEach((node) => {
    target.document.head.appendChild(node.cloneNode(true));
  });
}

/** Giữ cùng giao diện sáng/tối với trang chính, kể cả khi người dùng đổi lúc cửa sổ đang mở. */
function syncTheme(target) {
  const apply = () => {
    const theme = document.documentElement.getAttribute('data-bs-theme');
    if (theme) target.document.documentElement.setAttribute('data-bs-theme', theme);
  };
  apply();
  const observer = new MutationObserver(apply);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-bs-theme'] });
  target.addEventListener('pagehide', () => observer.disconnect(), { once: true });
}

/** Mở cửa sổ nổi (hoặc trả cửa sổ đang mở). Trả `null` nếu không hỗ trợ hoặc bị từ chối. */
export async function openPipWindow({ width = 300, height = 260 } = {}) {
  if (!PIP_SUPPORTED) return null;
  const current = window.documentPictureInPicture.window;
  if (current) return current;
  try {
    const pip = await window.documentPictureInPicture.requestWindow({ width, height });
    copyStyles(pip);
    syncTheme(pip);
    pip.document.documentElement.lang = 'vi';
    pip.document.title = 'Pomodoro – UniSync';
    return pip;
  } catch {
    return null;
  }
}