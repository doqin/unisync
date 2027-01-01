// Tiếng chuông hết phiên, tạo bằng Web Audio nên không cần tệp âm thanh (FR-STU-07) – phụ trách: Minh Trọng.
let ctx;

/**
 * Trình duyệt chỉ cho phát âm thanh sau khi người dùng thao tác: gọi hàm này trong lúc xử lý cú bấm.
 * @returns {Promise<boolean>} có phát được không
 */
export async function unlockSound() {
  try {
    ctx ??= new AudioContext();
    if (ctx.state !== 'running') await ctx.resume();
  } catch {
    return false; // không hỗ trợ hoặc bị chặn
  }
  return canPlaySound();
}

export const canPlaySound = () => ctx?.state === 'running';

/** Ba nốt đi lên, khoảng 1,5 giây. Bỏ qua nếu chưa phát được. */
export function playChime() {
  if (!canPlaySound()) return;
  [659.25, 783.99, 1046.5].forEach((frequency, i) => {
    const at = ctx.currentTime + i * 0.3;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.frequency.value = frequency;
    // Tăng giảm dần để không nghe tiếng "tách" ở đầu và cuối nốt.
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(0.3, at + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.9);
    osc.connect(gain).connect(ctx.destination);
    osc.start(at);
    osc.stop(at + 0.9);
  });
}

/** Hai nốt "ting" ngắn nhẹ khi có tin nhắn mới (~0,26 giây). Tự thử mở khóa nếu AudioContext đang suspended. */
export function playMessageChime() {
  const fire = () => {
    if (!canPlaySound()) return;
    [880, 1174.66].forEach((frequency, i) => {
      const at = ctx.currentTime + i * 0.085;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = frequency;
      gain.gain.setValueAtTime(0.0001, at);
      gain.gain.exponentialRampToValueAtTime(0.28, at + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.18);
      osc.connect(gain).connect(ctx.destination);
      osc.start(at);
      osc.stop(at + 0.2);
    });
  };

  try {
    ctx ??= new AudioContext();
    if (ctx.state === 'running') {
      fire();
    } else if (ctx.state === 'suspended') {
      ctx.resume().then(fire).catch(() => {});
    }
  } catch {
    // Bỏ qua nếu trình duyệt không hỗ trợ hoặc chặn autoplay.
  }
}
