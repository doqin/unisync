// Huy hiệu cột mốc học tập: huy chương SVG, rê chuột / focus bàn phím / chạm để xem ý nghĩa trong tooltip.
// Nhãn và mô tả do backend trả về (lib/badges.js); hình vẽ ở StudyBadgeIcon.
import { useId } from 'react';
import { OverlayTrigger, Tooltip } from 'react-bootstrap';
import StudyBadgeIcon from './StudyBadgeIcon.jsx';
import '../styles/badges.css';

/**
 * `showLabel`: kèm chữ nhãn bên cạnh (danh sách huy hiệu); mặc định chỉ huy chương.
 * `locked`: chưa đạt (xám) – dùng ở trang thống kê, tooltip nói rõ điều kiện.
 * `size`: cạnh huy chương, px. `className`: lớp thêm (căn lề…).
 */
export default function StudyBadge({ badge, showLabel = false, locked = false, size = 24, className: extra = '' }) {
  const tipId = useId();
  if (!badge) return null;
  const meaning = badge.description ? `${badge.label}: ${badge.description}` : badge.label;
  const state = locked ? ' (chưa đạt)' : '';
  const className = ['study-badge', showLabel ? `study-badge--label study-badge--tier${badge.tier}` : '', locked ? 'study-badge--locked' : '', extra]
    .filter(Boolean).join(' ');
  return (
    <OverlayTrigger placement="top" trigger={['hover', 'focus']} overlay={<Tooltip id={tipId}>{meaning}{state}</Tooltip>}>
      <span className={className} tabIndex={0} role="img" aria-label={`Huy hiệu ${meaning}${state}`}>
        <StudyBadgeIcon badgeKey={badge.key} tier={badge.tier} size={size} locked={locked} />
        {showLabel && <span aria-hidden="true">{badge.label}</span>}
      </span>
    </OverlayTrigger>
  );
}

/** Các huy hiệu cạnh tên: tối đa một cái mỗi chuỗi (tập trung, streak). Rỗng/chưa có thì không vẽ gì. */
export function StudyBadgeGroup({ badges, className = '', size }) {
  if (!badges?.length) return null;
  return (
    <span className={`study-badge-group ${className}`.trim()}>
      {badges.map((b) => <StudyBadge key={b.key} badge={b} size={size} />)}
    </span>
  );
}
