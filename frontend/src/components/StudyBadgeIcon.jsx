// Biểu tượng huy hiệu học tập vẽ tay (SVG 32×32): huy chương theo bậc + hình riêng cho từng huy hiệu.
//   Bậc 1 đồng (tròn) · bậc 2 bạc (tròn viền kép) · bậc 3 vàng (lục giác) · bậc 4 kim cương (hình sao nhiều cánh).
//   Tập trung: mầm cây → sách → tia chớp → ngôi sao. Streak: ngọn lửa nhỏ → lửa có lõi → lửa kèm tia lửa → lửa kèm lấp lánh.
// Chỉ trang trí (aria-hidden): tên truy cập do StudyBadge đảm nhiệm.
import { memo } from 'react';

// light/base: nền huy chương (dốc dọc); dark: viền; glyph: hình bên trong. Cặp base–glyph đạt tương phản ≥ 3:1.
const PALETTE = {
  1: { light: '#c98450', base: '#a4602b', dark: '#6b3f12', glyph: '#fff4e6' },
  2: { light: '#8c9bab', base: '#667685', dark: '#3d4954', glyph: '#ffffff' },
  3: { light: '#ffd75e', base: '#f5bc1c', dark: '#8a6100', glyph: '#4a3300' },
  4: { light: '#4fb4ee', base: '#1479b8', dark: '#0b4f77', glyph: '#ffffff' },
  locked: { light: '#e2e6ea', base: '#cdd3d9', dark: '#9aa4ae', glyph: '#6b7682' },
};

const polygon = (points) => points.map(([x, y]) => `${x.toFixed(2)},${y.toFixed(2)}`).join(' ');
const HEXAGON = polygon(Array.from({ length: 6 }, (_, i) => {
  const a = (Math.PI / 3) * i - Math.PI / 2;
  return [16 + 14.8 * Math.cos(a), 16 + 14.8 * Math.sin(a)];
}));
const STARBURST = polygon(Array.from({ length: 20 }, (_, i) => {
  const a = (Math.PI / 10) * i - Math.PI / 2;
  const r = i % 2 === 0 ? 15.5 : 13;
  return [16 + r * Math.cos(a), 16 + r * Math.sin(a)];
}));

const FLAME = 'M16 6.5c1.2 3.4 5.8 6 5.8 11a5.8 5.8 0 0 1-11.6 0c0-2.3 1-3.8 2.2-5 .2 1.5.9 2.4 1.8 2.8C13.8 12.6 14.2 9 16 6.5z';
const FLAME_CORE = 'M16 15.2c.7 1.8 2.5 2.9 2.5 5a2.5 2.5 0 0 1-5 0c0-1.2.6-2 1.1-2.5.1.7.5 1.2.9 1.4-.1-1.6.1-2.8.5-3.9z';
const SPARKLE = (x, y, r) => `M${x} ${y - r}l${r * 0.35} ${r * 0.65} ${r * 0.65} ${r * 0.35}-${r * 0.65} ${r * 0.35}-${r * 0.35} ${r * 0.65}-${r * 0.35}-${r * 0.65}-${r * 0.65}-${r * 0.35} ${r * 0.65}-${r * 0.35}z`;

/** Hình bên trong huy chương, theo khóa huy hiệu. `g` = màu hình, `b` = màu nền huy chương (cho phần khoét). */
const GLYPHS = {
  // Mầm cây
  focus_60: (g) => (
    <>
      <path d="M16 24.5v-8" stroke={g} strokeWidth="2.2" strokeLinecap="round" fill="none" />
      <path d="M15.6 17.2c0-3.4-2.4-5.6-6.4-5.6 0 3.4 2.4 5.6 6.4 5.6z" fill={g} />
      <path d="M16.4 15c0-3.2 2.4-5.4 6.4-5.4 0 3.2-2.4 5.4-6.4 5.4z" fill={g} />
    </>
  ),
  // Sách mở
  focus_600: (g) => (
    <path d="M6.5 10.2c3.2-1.1 6.4-.6 9.5 1.6v11.8c-3.1-2.1-6.3-2.6-9.5-1.5zM25.5 10.2c-3.2-1.1-6.4-.6-9.5 1.6v11.8c3.1-2.1 6.3-2.6 9.5-1.5z" fill={g} />
  ),
  // Tia chớp
  focus_1500: (g) => <path d="M18 5.5 9.5 17.8h5.6L13.6 26.5 22.5 14h-5.7z" fill={g} strokeLinejoin="round" stroke={g} strokeWidth="1" />,
  // Ngôi sao
  focus_3000: (g) => (
    <path d="m16 5.8 3 6.2 6.8.9-5 4.7 1.3 6.8L16 21l-6.1 3.4 1.3-6.8-5-4.7 6.8-.9z" fill={g} strokeLinejoin="round" stroke={g} strokeWidth="1" />
  ),
  // Lửa nhỏ
  streak_3: (g) => <path d={FLAME} fill={g} transform="translate(0 1.5)" />,
  // Lửa có lõi
  streak_7: (g, b) => (
    <>
      <path d={FLAME} fill={g} transform="translate(0 1.5)" />
      <path d={FLAME_CORE} fill={b} transform="translate(0 1.5)" />
    </>
  ),
  // Lửa lớn kèm tia lửa
  streak_30: (g, b) => (
    <>
      <path d={FLAME} fill={g} transform="translate(0 1.5)" />
      <path d={FLAME_CORE} fill={b} transform="translate(0 1.5)" />
      <circle cx="9.2" cy="14" r="1.3" fill={g} />
      <circle cx="23" cy="11.5" r="1.1" fill={g} />
      <circle cx="22.2" cy="19" r="0.9" fill={g} />
    </>
  ),
  // Lửa kèm lấp lánh
  streak_100: (g, b) => (
    <>
      <path d={FLAME} fill={g} transform="translate(0 1.5)" />
      <path d={FLAME_CORE} fill={b} transform="translate(0 1.5)" />
      <path d={SPARKLE(8.6, 10.6, 3.2)} fill={g} />
      <path d={SPARKLE(24, 9.4, 2.6)} fill={g} />
    </>
  ),
};

function Medallion({ tier, fill, stroke }) {
  if (tier === 3) return <polygon points={HEXAGON} fill={fill} stroke={stroke} strokeWidth="1.4" strokeLinejoin="round" />;
  if (tier === 4) return <polygon points={STARBURST} fill={fill} stroke={stroke} strokeWidth="1.2" strokeLinejoin="round" />;
  return <circle cx="16" cy="16" r="14.2" fill={fill} stroke={stroke} strokeWidth="1.4" />;
}

/** Dựng một lần cho mỗi tổ hợp (huy hiệu, bậc, khóa, cỡ). Gradient dùng id cố định theo tổ hợp, không theo từng lần hiển thị. */
function buildIcon(badgeKey, tier, size, locked, className) {
  const gradId = `sbg-${badgeKey}-${tier}-${locked ? 'locked' : 'on'}`; // trùng id giữa các bản sao giống hệt nhau là vô hại
  const colors = locked ? PALETTE.locked : (PALETTE[tier] ?? PALETTE[1]);
  const glyph = GLYPHS[badgeKey];
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true" focusable="false" className={`flex-shrink-0 ${className}`.trim()}>
      <defs>
        <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={colors.light} />
          <stop offset="1" stopColor={colors.base} />
        </linearGradient>
      </defs>
      <Medallion tier={tier} fill={`url(#${gradId})`} stroke={colors.dark} />
      {tier === 2 && !locked && <circle cx="16" cy="16" r="11.4" fill="none" stroke={colors.glyph} strokeOpacity=".45" strokeWidth="1" />}
      {glyph ? glyph(colors.glyph, colors.base) : null}
    </svg>
  );
}

const cache = new Map(); // khóa tổ hợp → phần tử React đã dựng (tập hữu hạn: 8 huy hiệu × khóa × vài cỡ)

/** @param {{ badgeKey: string, tier: number, size?: number, locked?: boolean, className?: string }} props */
function StudyBadgeIcon({ badgeKey, tier, size = 24, locked = false, className = '' }) {
  const id = `${badgeKey}|${tier}|${size}|${locked}|${className}`;
  let icon = cache.get(id);
  if (!icon) {
    icon = buildIcon(badgeKey, tier, size, locked, className);
    cache.set(id, icon);
  }
  return icon;
}

export default memo(StudyBadgeIcon);
