// Huy hiệu cột mốc học tập: biểu tượng tròn, rê chuột / focus bàn phím / chạm để xem ý nghĩa trong tooltip.
// Nhãn và mô tả do backend trả về (lib/badges.js).
import { useId } from 'react';
import { OverlayTrigger, Tooltip } from 'react-bootstrap';
import Icon from './Icon.jsx';
import '../styles/badges.css';

const ICON = { focus: 'study', streak: 'flame' };

/** `showLabel`: kèm chữ nhãn bên cạnh biểu tượng (danh sách huy hiệu); mặc định chỉ biểu tượng. */
export default function StudyBadge({ badge, showLabel = false }) {
  const tipId = useId();
  if (!badge) return null;
  const meaning = badge.description ? `${badge.label}: ${badge.description}` : badge.label;
  return (
    <OverlayTrigger placement="top" trigger={['hover', 'focus']} overlay={<Tooltip id={tipId}>{meaning}</Tooltip>}>
      <span className={`study-badge study-badge--tier${badge.tier}`} tabIndex={0} role="img" aria-label={`Huy hiệu ${meaning}`}>
        <Icon name={ICON[badge.track] ?? 'check'} size={showLabel ? 14 : 16} />
        {showLabel && <span aria-hidden="true">{badge.label}</span>}
      </span>
    </OverlayTrigger>
  );
}
