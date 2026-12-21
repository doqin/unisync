import test from 'node:test';
import assert from 'node:assert/strict';
import {
  decrementUnreadCount,
  describeNotification,
  getUnreadCount,
  notificationBadgeMeta,
  notificationTarget,
  setUnreadCount,
  subscribeUnreadCount,
} from '../src/lib/notifications.js';

test('notificationTarget ánh xạ đúng đường dẫn đích theo từng loại thông báo', () => {
  assert.equal(notificationTarget({ type: 'follow', payload: { actor_id: 'u1' } }), '/u/u1');
  assert.equal(notificationTarget({ type: 'post_like', payload: { post_id: 'p1' } }), '/posts/p1');
  assert.equal(notificationTarget({ type: 'post_comment', payload: { post_id: 'p2' } }), '/posts/p2');
  assert.equal(notificationTarget({ type: 'comment_reply', payload: { post_id: 'p3' } }), '/posts/p3');
  assert.equal(notificationTarget({ type: 'mention', payload: { post_id: 'p4' } }), '/posts/p4');
  assert.equal(notificationTarget({ type: 'group_join_request', payload: { group_id: 'g1' } }), '/groups/g1/requests');
  assert.equal(notificationTarget({ type: 'group_approved', payload: { group_id: 'g1' } }), '/groups/g1');
  assert.equal(notificationTarget({ type: 'group_rejected', payload: { group_id: 'g1' } }), '/groups/g1');
  assert.equal(notificationTarget({ type: 'teamup_request', payload: { teamup_id: 't1' } }), '/teamups/t1');
  assert.equal(notificationTarget({ type: 'teamup_accepted', payload: { teamup_id: 't1' } }), '/teamups/t1');
  assert.equal(notificationTarget({ type: 'teamup_declined', payload: { teamup_id: 't1' } }), '/teamups/t1');
  assert.equal(notificationTarget({ type: 'follow', payload: {} }), null);
  assert.equal(notificationTarget({ type: 'unknown', payload: { id: 'x' } }), null);
});

test('notificationBadgeMeta trả biểu tượng hoặc emoji phù hợp', () => {
  assert.equal(notificationBadgeMeta({ type: 'post_like', payload: { reaction: 'haha' } }).emoji, '😂');
  assert.equal(notificationBadgeMeta({ type: 'follow', payload: {} }).icon, 'user');
  assert.equal(notificationBadgeMeta({ type: 'group_approved', payload: {} }).tone, 'success');
  assert.equal(notificationBadgeMeta({ type: 'group_rejected', payload: {} }).tone, 'danger');
  assert.equal(notificationBadgeMeta({ type: 'teamup_accepted', payload: {} }).icon, 'teamup');
});

test('describeNotification định dạng tiếng Việt sạch và giải mã @mention trong trích đoạn', () => {
  const like = describeNotification({
    type: 'post_like',
    actor: { full_name: 'Trần Văn B' },
    payload: {
      reaction: 'wow',
      post_excerpt: 'Nhờ @[Nguyễn Đức Huy](123e4567-e89b-12d3-a456-426614174000) xem giúp',
    },
  });
  assert.equal(like.actorName, 'Trần Văn B');
  assert.match(like.actionText, /Wow/);
  assert.equal(like.quote, 'Nhờ @Nguyễn Đức Huy xem giúp');

  const groupApproved = describeNotification({
    type: 'group_approved',
    payload: { group_name: 'SE347' },
  });
  assert.equal(groupApproved.actorName, '');
  assert.equal(groupApproved.targetName, 'SE347');
  assert.match(groupApproved.suffixText, /chấp nhận/);

  const teamupReq = describeNotification({
    type: 'teamup_request',
    actor: { full_name: 'Lê Thị C' },
    payload: { teamup_title: 'Tìm bạn làm backend' },
  });
  assert.equal(teamupReq.actorName, 'Lê Thị C');
  assert.equal(teamupReq.targetName, 'Tìm bạn làm backend');
});

test('bộ đồng bộ số lượng thông báo chưa đọc phát sự kiện và chặn số âm', () => {
  const seen = [];
  const unsub = subscribeUnreadCount((n) => seen.push(n));
  setUnreadCount(5);
  decrementUnreadCount();
  decrementUnreadCount(10);
  unsub();
  setUnreadCount(3);
  assert.deepEqual(seen, [0, 5, 4, 0]);
  assert.equal(getUnreadCount(), 3);
  setUnreadCount(0);
});
