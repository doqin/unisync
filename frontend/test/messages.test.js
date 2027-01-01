// Kiểm thử các tiện ích thuần cho nhắn tin trực tiếp 1-1 (FR-SOC-09).
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  RECALLED_TEXT,
  UNAVAILABLE_REPLY_TEXT,
  applyOptimisticReaction,
  applyRealtimeReactionChange,
  buildLocalReplySummary,
  clampMiniWindows,
  closeMiniWindow,
  conversationPreview,
  createTypingThrottle,
  findLastOwnConfirmedId,
  findLastReadMessageId,
  formatReactionDetails,
  getConversationDisplay,
  getMaxMiniWindows,
  getMessageUnreadCount,
  isTypingActive,
  mergeMessages,
  minimizeMiniWindow,
  openMiniWindow,
  parseMessageSegments,
  partitionMiniWindows,
  receiveIncomingMiniWindow,
  setMessageUnreadCount,
  subscribeMessageUnreadCount,
  toggleMinimizeMiniWindow,
  touchMiniWindow,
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

test('findLastReadMessageId & findLastOwnConfirmedId ẩn trạng thái khi đối phương đã nhắn lại', () => {
  const ownLatest = [
    { id: 'm1', sender_id: 'me', created_at: '2027-01-01T10:00:00Z' },
    { id: 'm2', sender_id: 'peer', created_at: '2027-01-01T10:00:05Z' },
    { id: 'm3', sender_id: 'me', created_at: '2027-01-01T10:00:10Z' },
    { id: 'm4', sender_id: 'me', created_at: '2027-01-01T10:00:20Z', local_status: 'sending' },
  ];
  assert.equal(findLastReadMessageId(ownLatest, 'me', '2027-01-01T10:00:10Z', 'm3'), 'm3');
  assert.equal(findLastReadMessageId(ownLatest, 'me', '2027-01-01T10:00:02Z', 'm1'), 'm1');
  assert.equal(findLastReadMessageId(ownLatest, 'me', null, null), null);
  assert.equal(findLastOwnConfirmedId(ownLatest, 'me'), 'm3');

  const peerReplied = [
    ...ownLatest.slice(0, 3),
    { id: 'm4', sender_id: 'peer', created_at: '2027-01-01T10:00:25Z' },
  ];
  assert.equal(findLastReadMessageId(peerReplied, 'me', '2027-01-01T10:00:10Z', 'm3'), null);
  assert.equal(findLastOwnConfirmedId(peerReplied, 'me'), null);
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

test('openMiniWindow thu gọn khung ít tương tác nhất (LRU) thành bubble thay vì xóa mất', () => {
  let wins = [];
  wins = openMiniWindow(wins, 'c1', 2, 100);
  wins = openMiniWindow(wins, 'c2', 2, 200);
  assert.equal(wins.filter((w) => !w.minimized).length, 2);

  // Tương tác với c1 → c2 thành ít tương tác nhất (LRU)
  wins = touchMiniWindow(wins, 'c1', 300);

  // Mở c3 → c2 bị thu gọn thành minimized=true (vào Bubble Stack), c1 & c3 mở
  wins = openMiniWindow(wins, 'c3', 2, 400);
  assert.equal(wins.length, 3);
  assert.equal(wins.find((w) => w.conversationId === 'c1')?.minimized, false);
  assert.equal(wins.find((w) => w.conversationId === 'c2')?.minimized, true);
  assert.equal(wins.find((w) => w.conversationId === 'c3')?.minimized, false);

  // Bấm mở lại c2 → c1 (300) ít tương tác hơn c3 (400) nên c1 về Bubble Stack
  wins = openMiniWindow(wins, 'c2', 2, 500);
  assert.equal(wins.find((w) => w.conversationId === 'c1')?.minimized, true);
  assert.equal(wins.find((w) => w.conversationId === 'c2')?.minimized, false);
  assert.equal(wins.find((w) => w.conversationId === 'c3')?.minimized, false);

  // Thu gọn thủ công & đóng hẳn
  wins = minimizeMiniWindow(wins, 'c2', 600);
  assert.equal(wins.find((w) => w.conversationId === 'c2')?.minimized, true);
  wins = toggleMinimizeMiniWindow(wins, 'c2', 650);
  assert.equal(wins.find((w) => w.conversationId === 'c2')?.minimized, false);
  wins = closeMiniWindow(wins, 'c1');
  assert.equal(wins.find((w) => w.conversationId === 'c1'), undefined);
});

test('receiveIncomingMiniWindow không spam popup khi đã đầy khung mở', () => {
  let wins = [];
  // Chưa đầy (max=2) → tự mở khung
  wins = receiveIncomingMiniWindow(wins, 'c1', 2, 100);
  wins = receiveIncomingMiniWindow(wins, 'c2', 2, 200);
  assert.equal(wins.filter((w) => !w.minimized).length, 2);

  // Đã đầy → c3 chỉ vào Bubble Stack (minimized=true)
  wins = receiveIncomingMiniWindow(wins, 'c3', 2, 300);
  assert.equal(wins.filter((w) => !w.minimized).length, 2);
  assert.equal(wins.find((w) => w.conversationId === 'c3')?.minimized, true);

  // c3 nhắn tiếp khi đang minimized → vẫn giữ minimized=true và cập nhật lastActiveAt
  wins = receiveIncomingMiniWindow(wins, 'c3', 2, 400);
  assert.equal(wins.find((w) => w.conversationId === 'c3')?.minimized, true);
  assert.equal(wins.find((w) => w.conversationId === 'c3')?.lastActiveAt, 400);
});

test('clampMiniWindows & partitionMiniWindows tách đúng expanded, tối đa 4 bubble và +N overflow', () => {
  let wins = [
    { conversationId: 'c1', minimized: false, lastActiveAt: 10 },
    { conversationId: 'c2', minimized: false, lastActiveAt: 20 },
    { conversationId: 'c3', minimized: false, lastActiveAt: 30 },
    { conversationId: 'b1', minimized: true, lastActiveAt: 15 },
    { conversationId: 'b2', minimized: true, lastActiveAt: 25 },
    { conversationId: 'b3', minimized: true, lastActiveAt: 35 },
    { conversationId: 'b4', minimized: true, lastActiveAt: 45 },
  ];
  // Thu hẹp về max=2 → c1 (10) chuyển thành bubble, KHÔNG bị xóa
  wins = clampMiniWindows(wins, 2);
  assert.deepEqual(
    wins.filter((w) => !w.minimized).map((w) => w.conversationId),
    ['c2', 'c3'],
  );

  const { expanded, visibleBubbles, overflowBubbles } = partitionMiniWindows(wins, 4);
  assert.deepEqual(expanded.map((w) => w.conversationId), ['c2', 'c3']);
  assert.deepEqual(visibleBubbles.map((w) => w.conversationId), ['b4', 'b3', 'b2', 'b1']);
  assert.deepEqual(overflowBubbles.map((w) => w.conversationId), ['c1']);
});

test('getConversationDisplay hỗ trợ cả 1-1 và nhóm (có tên hoặc tự ghép "Tên A, Tên B +N")', () => {
  assert.deepEqual(
    getConversationDisplay({ peer: { id: 'u1', full_name: 'Nguyễn Văn An', avatar_url: null } }),
    {
      isGroup: false,
      title: 'Nguyễn Văn An',
      avatars: [{ id: 'u1', full_name: 'Nguyễn Văn An', avatar_url: null }],
    },
  );

  const members = [
    { id: 'u1', full_name: 'Nguyễn Văn An' },
    { id: 'u2', full_name: 'Trần Thị Bình' },
    { id: 'u3', full_name: 'Lê Minh Chi' },
    { id: 'u4', full_name: 'Phạm Quốc Dũng' },
  ];
  const groupAuto = getConversationDisplay({ is_group: true, participants: members });
  assert.equal(groupAuto.isGroup, true);
  assert.equal(groupAuto.title, 'An, Bình +2');
  assert.equal(groupAuto.avatars.length, 2);

  const groupNamed = getConversationDisplay({ is_group: true, name: 'Nhóm SE347', participants: members });
  assert.equal(groupNamed.title, 'Nhóm SE347');
});

test('getMaxMiniWindows trả đúng số khung tối đa theo từng breakpoint (hỗ trợ chia đôi màn hình)', () => {
  assert.equal(getMaxMiniWindows(360), 0);
  assert.equal(getMaxMiniWindows(575), 0);
  assert.equal(getMaxMiniWindows(576), 1);
  assert.equal(getMaxMiniWindows(768), 1);
  assert.equal(getMaxMiniWindows(991), 1);
  assert.equal(getMaxMiniWindows(992), 2);
  assert.equal(getMaxMiniWindows(1199), 2);
  assert.equal(getMaxMiniWindows(1200), 3);
});

test('applyOptimisticReaction & applyRealtimeReactionChange đồng bộ đúng toggle/đổi/xóa cảm xúc', () => {
  let msg = { id: 'm1', is_recalled: false, my_reaction: null, reaction_counts: {}, reaction_count: 0, reactions: [] };

  // Thả 'like'
  msg = applyOptimisticReaction(msg, 'like', 'me');
  assert.equal(msg.my_reaction, 'like');
  assert.deepEqual(msg.reaction_counts, { like: 1 });
  assert.equal(msg.reaction_count, 1);
  assert.deepEqual(msg.reactions, [{ user_id: 'me', reaction: 'like' }]);

  // Event Realtime echo của chính mình không được cộng đúp
  msg = applyRealtimeReactionChange(msg, {
    eventType: 'INSERT',
    newRow: { message_id: 'm1', user_id: 'me', reaction: 'like' },
    myUserId: 'me',
  });
  assert.deepEqual(msg.reaction_counts, { like: 1 });
  assert.deepEqual(msg.reactions, [{ user_id: 'me', reaction: 'like' }]);

  // Đối phương thả 'haha'
  msg = applyRealtimeReactionChange(msg, {
    eventType: 'INSERT',
    newRow: { message_id: 'm1', user_id: 'peer', reaction: 'haha' },
    myUserId: 'me',
  });
  assert.deepEqual(msg.reaction_counts, { like: 1, haha: 1 });
  assert.equal(msg.reaction_count, 2);
  assert.equal(msg.reactions.length, 2);

  // Mình đổi 'like' → 'love'
  msg = applyOptimisticReaction(msg, 'love', 'me');
  assert.equal(msg.my_reaction, 'love');
  assert.deepEqual(msg.reaction_counts, { haha: 1, love: 1 });
  assert.ok(msg.reactions.some((r) => r.user_id === 'me' && r.reaction === 'love'));
  assert.ok(msg.reactions.some((r) => r.user_id === 'peer' && r.reaction === 'haha'));

  // Bấm lại 'love' → gỡ
  msg = applyOptimisticReaction(msg, 'love', 'me');
  assert.equal(msg.my_reaction, null);
  assert.deepEqual(msg.reaction_counts, { haha: 1 });
  assert.deepEqual(msg.reactions, [{ user_id: 'peer', reaction: 'haha' }]);

  // Đối phương gỡ 'haha'
  msg = applyRealtimeReactionChange(msg, {
    eventType: 'DELETE',
    oldRow: { message_id: 'm1', user_id: 'peer', reaction: 'haha' },
    myUserId: 'me',
  });
  assert.deepEqual(msg.reaction_counts, {});
  assert.equal(msg.reaction_count, 0);
  assert.deepEqual(msg.reactions, []);
});

test('formatReactionDetails hiển thị đúng ai thả cảm xúc nào và fallback cho cache cũ', () => {
  const details = formatReactionDetails(
    {
      is_recalled: false,
      my_reaction: 'love',
      reaction_counts: { like: 1, love: 1 },
      reaction_count: 2,
      reactions: [
        { user_id: 'peer-1', reaction: 'like' },
        { user_id: 'me-1', reaction: 'love' },
      ],
    },
    { myUserId: 'me-1', peer: { id: 'peer-1', full_name: 'Trần Minh Quân' } },
  );
  assert.deepEqual(details, [
    { userId: 'me-1', name: 'Bạn', reaction: 'love', isMe: true },
    { userId: 'peer-1', name: 'Trần Minh Quân', reaction: 'like', isMe: false },
  ]);

  const fallback = formatReactionDetails(
    {
      is_recalled: false,
      my_reaction: 'like',
      reaction_counts: { like: 1, haha: 1 },
      reaction_count: 2,
    },
    { myUserId: 'me-1', peer: { id: 'peer-1', full_name: 'Trần Minh Quân' } },
  );
  assert.deepEqual(fallback, [
    { userId: 'me-1', name: 'Bạn', reaction: 'like', isMe: true },
    { userId: 'peer-1-0', name: 'Trần Minh Quân', reaction: 'haha', isMe: false },
  ]);
});

test('buildLocalReplySummary tạo trích đoạn đúng cho chữ và ảnh', () => {
  const txtReply = buildLocalReplySummary({ id: 'm1', sender_id: 'u1', content: 'Hẹn gặp 8h' }, 'Minh');
  assert.deepEqual(txtReply, {
    id: 'm1',
    sender_id: 'u1',
    sender_name: 'Minh',
    content_excerpt: 'Hẹn gặp 8h',
    type: 'text',
    is_available: true,
  });

  const imgReply = buildLocalReplySummary({ id: 'm2', sender_id: 'u2', has_image: true, content: '' }, 'An');
  assert.equal(imgReply.type, 'image');
  assert.equal(imgReply.content_excerpt, '[Hình ảnh]');
  assert.equal(UNAVAILABLE_REPLY_TEXT, 'Tin nhắn không còn khả dụng');
});
