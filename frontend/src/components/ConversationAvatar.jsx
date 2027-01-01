// Avatar đại diện cho hội thoại: 1 avatar đơn cho 1-1, hoặc 2 avatar chồng nhẹ cho nhóm.
import Avatar from './Avatar.jsx';
import { getConversationDisplay } from '../lib/messages.js';

/**
 * @param {object} props
 * @param {object | null} props.conversation
 * @param {number} [props.size]
 * @param {string} [props.className]
 */
export default function ConversationAvatar({ conversation, size = 36, className = '' }) {
  const { isGroup, title, avatars } = getConversationDisplay(conversation);

  if (isGroup && avatars.length >= 2) {
    const inner = Math.round(size * 0.68);
    return (
      <span
        className={`conv-avatar-group ${className}`.trim()}
        style={{ width: size, height: size }}
        aria-hidden="true"
      >
        <span className="conv-avatar-back">
          <Avatar src={avatars[0]?.avatar_url} name={avatars[0]?.full_name || 'Thành viên'} size={inner} decorative />
        </span>
        <span className="conv-avatar-front">
          <Avatar src={avatars[1]?.avatar_url} name={avatars[1]?.full_name || 'Thành viên'} size={inner} decorative />
        </span>
      </span>
    );
  }

  const single = avatars[0] ?? null;
  return (
    <Avatar
      src={single?.avatar_url}
      name={single?.full_name || title}
      size={size}
      className={className}
      decorative
    />
  );
}
