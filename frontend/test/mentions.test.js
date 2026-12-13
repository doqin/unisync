import test from 'node:test';
import assert from 'node:assert/strict';
import {
  decodeMentions,
  encodeMentions,
  findActiveMentionQuery,
  findMentionTrigger,
  parseCommentSegments,
} from '../src/lib/mentions.js';

const ALICE_ID = '11111111-1111-4111-8111-111111111111';
const BOB_ID = '22222222-2222-4222-8222-222222222222';
const KNOWN_USERS = [
  { id: ALICE_ID, full_name: 'Nguyễn Văn A' },
  { id: BOB_ID, full_name: 'Trần Bình' },
];

test('findMentionTrigger: phát hiện cụm @ đang gõ kể cả khi danh sách mutual rỗng', () => {
  assert.deepEqual(findMentionTrigger('Chào @ng', 8), {
    atIndex: 5,
    endIndex: 8,
    query: 'ng',
  });
  assert.deepEqual(findMentionTrigger('@', 1), {
    atIndex: 0,
    endIndex: 1,
    query: '',
  });
  assert.equal(findMentionTrigger('email@edu.vn', 12), null);
  assert.equal(findMentionTrigger('Chào @ng', null), null);
});

test('findActiveMentionQuery: lọc mutual theo tiếng Việt không dấu và dừng khi đã gắn xong', () => {
  const res = findActiveMentionQuery('Hỏi @nguyen', 11, KNOWN_USERS);
  assert.equal(res?.items.length, 1);
  assert.equal(res?.items[0].id, ALICE_ID);

  assert.equal(findActiveMentionQuery('Chào @Nguyễn Văn A rồi nha', 24, KNOWN_USERS), null);
  assert.equal(findActiveMentionQuery('Chào @', 6, []), null);
});

test('encodeMentions & decodeMentions: mã hóa đúng token và giữ nguyên token sẵn có', () => {
  const plain = 'Cùng @Nguyễn Văn A và @Trần Bình làm bài!';
  const encoded = encodeMentions(plain, KNOWN_USERS);
  assert.equal(encoded, `Cùng @[Nguyễn Văn A](${ALICE_ID}) và @[Trần Bình](${BOB_ID}) làm bài!`);

  // Gọi lại trên chuỗi đã mã hóa không bị bọc lồng token
  assert.equal(encodeMentions(encoded, KNOWN_USERS), encoded);

  const decoded = decodeMentions(encoded);
  assert.equal(decoded.text, plain);
  assert.deepEqual(decoded.mentions, [
    { id: ALICE_ID, full_name: 'Nguyễn Văn A' },
    { id: BOB_ID, full_name: 'Trần Bình' },
  ]);
});

test('encodeMentions: độ dài sau mã hóa phản ánh token dài hơn @Tên để kiểm tra giới hạn 5000 ký tự', () => {
  const prefix = 'a'.repeat(4980);
  const draft = `${prefix} @Nguyễn Văn A`;
  assert.ok(draft.length <= 5000);
  const encoded = encodeMentions(draft, KNOWN_USERS);
  assert.ok(encoded.length > 5000);
});

test('parseCommentSegments: tách link cho bài đăng có token và giữ nguyên bài cũ không có token', () => {
  const withToken = `Gửi @[Nguyễn Văn A](${ALICE_ID}) tài liệu ôn thi.`;
  assert.deepEqual(parseCommentSegments(withToken), [
    { type: 'text', text: 'Gửi ' },
    { type: 'mention', name: 'Nguyễn Văn A', userId: ALICE_ID },
    { type: 'text', text: ' tài liệu ôn thi.' },
  ]);

  const legacyPost = 'Bài cũ nhắc @Nguyễn Văn A hoặc email@hcmut.edu.vn không có token.';
  assert.deepEqual(parseCommentSegments(legacyPost), [
    { type: 'text', text: legacyPost },
  ]);
});
