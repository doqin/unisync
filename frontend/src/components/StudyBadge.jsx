// Huy hiệu cột mốc học tập (nhãn do backend trả về). Nhãn luôn có trong DOM nên đọc màn hình đọc được.
import Icon from './Icon.jsx';
import '../styles/badges.css';

const ICON = { focus: 'study', streak: 'flame' };

/** `compact`: chỉ biểu tượng (nhãn ẩn + title) cho chỗ hẹp như bình luận. */
export default function StudyBadge({ badge, compact = false }) {
  if (!badge) return null;
  return (
    <span className={`study-badge study-badge--tier${badge.tier}`} title={`Huy hiệu: ${badge.label}`}>
      <Icon name={ICON[badge.track] ?? 'check'} size={14} />
      <span className={compact ? 'visually-hidden' : undefined}>{badge.label}</span>
    </span>
  );
}
