// Huy hiệu của một người theo id: tự lấy từ cache (gộp nhiều người thành một lần gọi). Chưa có thì không hiện gì.
import { StudyBadgeGroup } from './StudyBadge.jsx';
import { useUserBadges } from '../hooks/useUserBadges.js';

export default function UserBadge({ userId, className }) {
  return <StudyBadgeGroup badges={useUserBadges(userId)} className={className} />;
}
