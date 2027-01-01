// Kiểm thử các tiện ích thuần cho nhắn tin trực tiếp 1-1 (FR-SOC-09).
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  RECALLED_TEXT,
  conversationPreview,
  createTypingThrottle,
  findLastReadMessageId,
  getMessageUnreadCount,
  isTypingActive,
  mergeMessages,
  parseMessageSegments,
  setMessageUnreadCount,
  subscribeMessageUnreadCount,
} from '../src/lib/messages.js';

test('parseMessageSegments tách URL an toàn và giữ dấu câu cuối câu', () => {
  const segments = parseMessageSegments('Xem tài liệu tại https://unisync.doqin.io.vn/library, nhé!');
  assert.deepEqual(segments, [
    { type: 'text', text: 'Xem tài liệu tại ' },
    { type: 'link', href: 'https://unisync.doqin.io.vn/library', text: 'https://unisync.doqin.io.vn/library' },
    { type: 'text', text: ', nhé!' },
  ]);
});

test('mergeMessages thay thế tin optimistic theo client_msg_id và giữ signed image_url', () => {
  const existing = [
    {
      id: null,
      client_msg_id: 'c-1',
      sender_id: 'u1',
      content: 'Xin chào',
      created_at: '2027-01-01T10:00:00.000Z',
      local_status: 'sending',
    },
    {
      id: 'm-img',
      client_msg_id: 'c-img',
      sender_id: 'u2',
      content: 'Ảnh đây',
      image_url: 'https://signed.example/img.png',
      created_at: '2027-01-01T10:00:01.000Z',
    },
  ];
  const incoming = [
    {
      id: 'm-1',
      client_msg_id: 'c-1',
      sender_id: 'u1',
      content: 'Xin chào',
      created_at: '2027-01-01T10:00:00.500Z',
      local_status: 'sent',
    },
    {
      id: 'm-img',
      client_msg_id: 'c-img',
      sender_id: 'u2',
      content: 'Ảnh đây (sửa)',
      image_url: undefined,
      is_recalled: false,
      created_at: '2027-01-01T10:00:01.000Z',
    },
  ];
  const merged = mergeMessages(existing, incoming);
  assert.equal(merged.length, 2);
  assert.equal(merged[0].id, 'm-1');
  assert.equal(merged[0].local_status, 'sent');
  assert.equal(merged[1].image_url, 'https://signed.example/img.png');
});

test('findLastReadMessageId xác định đúng tin cuối mình gửi mà đối phương đã xem', () => {
  const msgs = [
    { id: 'm1', sender_id: 'me', created_at: '2027-01-01T10:00:00Z' },
    { id: 'm2', sender_id: 'peer', created_at: '2027-01-01T10:00:05Z' },
    { id: 'm3', sender_id: 'me', created_at: '2027-01-01T10:00:10Z' },
    { id: 'm4', sender_id: 'me', created_at: '2027-01-01T10:00:20Z', local_status: 'sending' },
  ];
  assert.equal(findLastReadMessageId(msgs, 'me', '2027-01-01T10:00:10Z', 'm3'), 'm3');
  assert.equal(findLastReadMessageId(msgs, 'me', '2027-01-01T10:00:02Z', 'm1'), 'm1');
  assert.equal(findLastReadMessageId(msgs, 'me', null, null), null);
});

test('conversationPreview định dạng đúng cho tin của mình, ảnh và tin đã thu hồi', () => {
  assert.equal(
    conversationPreview({ last_message: { sender_id: 'me', content: 'Hi' } }, 'me'),
    'Bạn: Hi',
  );
  assert.equal(
    conversationPreview({ last_message: { sender_id: 'peer', is_recalled: true } }, 'me'),
    RECALLED_TEXT,
  );
  assert.equal(
    conversationPreview({ last_message: { sender_id: 'me', has_image: true, content: '' } }, 'me'),
    'Bạn: [Hình ảnh]',
  );
});

test('unreadConversations store đồng bộ subscriber và chặn số âm', () => {
  const seen = [];
  const unsub = subscribeMessageUnreadCount((v) => seen.push(v));
  setMessageUnreadCount(3);
  setMessageUnreadCount(-2);
  unsub();
  assert.equal(getMessageUnreadCount(), 0);
  assert.deepEqual(seen, [0, 3, 0]);
});

test('typing throttle và timeout hoạt động chính xác', () => {
  let now = 1000;
  const throttle = createTypingThrottle(2000, () => now);
  assert.equal(throttle.shouldSend(), true);
  now = 2500;
  assert.equal(throttle.shouldSend(), false);
  now = 3000;
  assert.equal(throttle.shouldSend(), true);

  assert.equal(isTypingActive(1000, 3000, 3500), true);
  assert.equal(isTypingActive(1000, 5000, 3500), false);
  assert.equal(isTypingActive(null, 5000, 3500), false);
});
