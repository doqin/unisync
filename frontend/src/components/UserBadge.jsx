// Huy hiệu của một người theo id: tự lấy từ cache (gộp nhiều người thành một lần gọi). Chưa có thì không hiện gì.
import StudyBadge from './StudyBadge.jsx';
import { useUserBadge } from '../hooks/useUserBadge.js';

export default function UserBadge({ userId, ...props }) {
  return <StudyBadge badge={useUserBadge(userId)} {...props} />;
}
