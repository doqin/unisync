// Tiện ích định dạng thông báo và đồng bộ số lượng chưa đọc cho thanh điều hướng (FR-SOC-07, FR-TEAM-08).
import { decodeMentions } from './mentions.js';

const REACTION_LABELS = {
  like: 'Thích',
  love: 'Yêu thích',
  haha: 'Haha',
  wow: 'Wow',
  sad: 'Buồn',
  angry: 'Phẫn nộ',
};

const REACTION_EMOJIS = {
  like: '👍',
  love: '❤️',
  haha: '😂',
  wow: '😮',
  sad: '😢',
  angry: '😡',
};

/** Trả về đường dẫn đích khi bấm vào một thông báo (hoặc null nếu không đủ dữ liệu). */
export function notificationTarget(item) {
  const p = item?.payload ?? {};
  switch (item?.type) {
    case 'follow':
      return p.actor_id ? `/u/${p.actor_id}` : null;
    case 'post_like':
    case 'post_comment':
    case 'comment_reply':
    case 'comment_reaction':
    case 'mention':
      return p.post_id ? `/posts/${p.post_id}` : null;
    case 'group_join_request':
      return p.group_id ? `/groups/${p.group_id}/requests` : null;
    case 'group_approved':
    case 'group_rejected':
      return p.group_id ? `/groups/${p.group_id}` : null;
    case 'teamup_request':
    case 'teamup_accepted':
    case 'teamup_declined':
      return p.teamup_id ? `/teamups/${p.teamup_id}` : null;
    default:
      return null;
  }
}

/** Biểu tượng nhỏ gắn góc ảnh đại diện để nhận diện nhanh loại thông báo. */
export function notificationBadgeMeta(item) {
  const p = item?.payload ?? {};
  switch (item?.type) {
    case 'follow':
      return { icon: 'user', tone: 'primary' };
    case 'post_like':
    case 'comment_reaction': {
      const emoji = REACTION_EMOJIS[p.reaction];
      return emoji ? { emoji, tone: 'rose' } : { icon: 'heart', tone: 'rose' };
    }
    case 'post_comment':
    case 'comment_reply':
    case 'mention':
      return { icon: 'comment', tone: 'indigo' };
    case 'group_join_request':
      return { icon: 'groups', tone: 'amber' };
    case 'group_approved':
      return { icon: 'check', tone: 'success' };
    case 'group_rejected':
      return { icon: 'alert', tone: 'danger' };
    case 'teamup_request':
      return { icon: 'teamup', tone: 'indigo' };
    case 'teamup_accepted':
      return { icon: 'teamup', tone: 'success' };
    case 'teamup_declined':
      return { icon: 'teamup', tone: 'danger' };
    default:
      return { icon: 'bell', tone: 'primary' };
  }
}

function cleanQuote(raw) {
  const plain = decodeMentions(String(raw ?? '')).text.replace(/\s+/g, ' ').trim();
  if (!plain) return '';
  return plain.length > 90 ? `${plain.slice(0, 89).trimEnd()}…` : plain;
}

/**
 * Tạo nội dung hiển thị tiếng Việt có cấu trúc cho mỗi loại thông báo.
 * @returns {{ actorName: string, actionText: string, targetName?: string, suffixText?: string, quote?: string }}
 */
export function describeNotification(item) {
  const p = item?.payload ?? {};
  const actorName = item?.actor?.full_name || p.actor_name || 'Một sinh viên';
  const groupName = p.group_name || p.group_code || 'nhóm học tập';
  const teamupTitle = p.teamup_title || 'bài tìm đồng đội';

  switch (item?.type) {
    case 'follow':
      return { actorName, actionText: ' đã bắt đầu theo dõi bạn.' };
    case 'post_like': {
      const label = REACTION_LABELS[p.reaction];
      const actionText = p.reaction && p.reaction !== 'love' && label
        ? ` đã thả cảm xúc ${label} cho bài đăng của bạn.`
        : ' đã thích bài đăng của bạn.';
      return { actorName, actionText, quote: cleanQuote(p.post_excerpt) };
    }
    case 'post_comment':
      return {
        actorName,
        actionText: ' đã bình luận bài đăng của bạn.',
        quote: cleanQuote(p.comment_excerpt || p.post_excerpt),
      };
    case 'comment_reply':
      return {
        actorName,
        actionText: ' đã trả lời bình luận của bạn.',
        quote: cleanQuote(p.comment_excerpt),
      };
    case 'comment_reaction': {
      const label = REACTION_LABELS[p.reaction];
      const actionText = label
        ? ` đã thả cảm xúc ${label} cho bình luận của bạn.`
        : ' đã bày tỏ cảm xúc với bình luận của bạn.';
      return { actorName, actionText, quote: cleanQuote(p.comment_excerpt) };
    }
    case 'mention':
      return {
        actorName,
        actionText: p.comment_id
          ? ' đã nhắc đến bạn trong một bình luận.'
          : ' đã nhắc đến bạn trong một bài đăng.',
        quote: cleanQuote(p.excerpt),
      };
    case 'group_join_request':
      return {
        actorName,
        actionText: ' đã gửi yêu cầu tham gia nhóm ',
        targetName: groupName,
        suffixText: '.',
      };
    case 'group_approved':
      return {
        actorName: '',
        actionText: 'Yêu cầu tham gia nhóm ',
        targetName: groupName,
        suffixText: ' của bạn đã được chấp nhận.',
      };
    case 'group_rejected':
      return {
        actorName: '',
        actionText: 'Yêu cầu tham gia nhóm ',
        targetName: groupName,
        suffixText: ' của bạn đã bị từ chối.',
      };
    case 'teamup_request':
      return {
        actorName,
        actionText: ' vừa gửi yêu cầu tham gia đội cho bài tuyển ',
        targetName: teamupTitle,
        suffixText: '.',
      };
    case 'teamup_accepted':
      return {
        actorName,
        actionText: ' đã chấp nhận yêu cầu tham gia đội của bạn cho ',
        targetName: teamupTitle,
        suffixText: '.',
      };
    case 'teamup_declined':
      return {
        actorName,
        actionText: ' đã từ chối yêu cầu tham gia đội của bạn cho ',
        targetName: teamupTitle,
        suffixText: '.',
      };
    default:
      return { actorName, actionText: ' đã gửi cho bạn một thông báo mới.' };
  }
}

// ───────── Đồng bộ số lượng chưa đọc giữa Layout và trang /notifications ─────────

let unreadCount = 0;
const listeners = new Set();

function emitUnreadCount() {
  for (const fn of listeners) fn(unreadCount);
}

export function getUnreadCount() {
  return unreadCount;
}

export function setUnreadCount(next) {
  const normalized = Math.max(0, Number(next) || 0);
  if (normalized === unreadCount) return;
  unreadCount = normalized;
  emitUnreadCount();
}

export function decrementUnreadCount(delta = 1) {
  setUnreadCount(unreadCount - delta);
}

export function subscribeUnreadCount(listener) {
  listeners.add(listener);
  listener(unreadCount);
  return () => listeners.delete(listener);
}
