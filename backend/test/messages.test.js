// Kiểm thử nhắn tin trực tiếp 1-1 (FR-SOC-09) và báo cáo bài đăng/bình luận (FR-SOC-08) với Supabase giả.
import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import express from 'express';
import { createMessagesRouter } from '../src/routes/messages.js';
import { createPostsRouter } from '../src/routes/posts.js';
import { errorHandler } from '../src/middleware/error.js';
import { messageLimiter } from '../src/middleware/rateLimit.js';
import { buildAvatarPath } from '../src/lib/avatar.js';
import { RECALLED_PLACEHOLDER, canonicalPair } from '../src/lib/messages.js';

const ALICE = randomUUID();
const BOB = randomUUID();
const CHARLIE = randomUUID();
const LOCKED_USER = randomUUID();
const OUTSIDER = randomUUID();
const GROUP_ID = randomUUID();

const PNG_HEAD = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]);
const FAKE_HEAD = Buffer.from('not-a-valid-png-file-content');

function createMockDb({ readHeadResult = PNG_HEAD } = {}) {
  let tick = 0;
  const nextTs = () => new Date(Date.UTC(2027, 0, 1, 10, 0, ++tick)).toISOString();

  const tables = {
    profiles: [
      { id: ALICE, full_name: 'Nguyễn Đức Huy', avatar_url: buildAvatarPath(ALICE, 'png'), major: 'SE', school: 'UIT', year: 3, role: 'student', is_locked: false },
      { id: BOB, full_name: 'Trần Minh Quân', avatar_url: buildAvatarPath(BOB, 'jpg'), major: 'CS', school: 'UIT', year: 2, role: 'student', is_locked: false },
      { id: CHARLIE, full_name: 'Lê Thị Mai', avatar_url: null, major: 'IS', school: 'UIT', year: 4, role: 'student', is_locked: false },
      { id: LOCKED_USER, full_name: 'Tài Khoản Khóa', avatar_url: null, major: 'SE', school: 'UIT', year: 1, role: 'student', is_locked: true },
      { id: OUTSIDER, full_name: 'Người Ngoài', avatar_url: null, major: 'SE', school: 'UIT', year: 1, role: 'student', is_locked: false },
    ],
    follows: [],
    conversations: [],
    conversation_participants: [],
    messages: [],
    message_reactions: [],
    notifications: [],
    groups: [{ id: GROUP_ID, name: 'SE347' }],
    group_members: [
      { group_id: GROUP_ID, user_id: ALICE, status: 'approved', role: 'member' },
      { group_id: GROUP_ID, user_id: BOB, status: 'approved', role: 'member' },
    ],
    posts: [],
    comments: [],
    likes: [],
    comment_reactions: [],
    reports: [],
  };

  const storageFiles = new Map();
  const removedFiles = [];

  const evalOrExpr = (row, expr) => {
    // Hỗ trợ mẫu: `created_at.lt.X,and(created_at.eq.X,id.lt.Y)` hoặc `gt`
    const m = /^created_at\.(lt|gt)\.([^,]+),and\(created_at\.eq\.([^,]+),id\.(lt|gt)\.([^)]+)\)$/.exec(expr);
    if (!m) return true;
    const [, op1, ts1, ts2, op2, id2] = m;
    const rTs = Date.parse(row.created_at);
    const t1 = Date.parse(ts1);
    const t2 = Date.parse(ts2);
    const cond1 = op1 === 'lt' ? rTs < t1 : rTs > t1;
    const cond2 = rTs === t2 && (op2 === 'lt' ? row.id < id2 : row.id > id2);
    return cond1 || cond2;
  };

  const from = (table) => {
    const preds = [];
    const orders = [];
    let head = false;
    let cols = null;
    let limitN = null;
    let rangeSlice = null;
    let op = 'select';
    let payload = null;
    let conflictCols = [];
    let ignoreDuplicates = false;

    const project = (r) =>
      (cols ? Object.fromEntries(cols.filter((c) => c in r).map((c) => [c, r[c]])) : { ...r });

    const matched = () => tables[table].filter((r) => preds.every((fn) => fn(r)));

    const sortedAndSliced = () => {
      let out = matched();
      for (const [k, asc] of [...orders].reverse()) {
        out = [...out].sort((a, b) => {
          if (k === 'created_at' || k === 'last_message_at') {
            const ta = Date.parse(a[k] ?? 0);
            const tb = Date.parse(b[k] ?? 0);
            if (ta !== tb) return (ta - tb) * (asc ? 1 : -1);
          }
          return (a[k] < b[k] ? -1 : a[k] > b[k] ? 1 : 0) * (asc ? 1 : -1);
        });
      }
      if (rangeSlice) out = out.slice(rangeSlice[0], rangeSlice[1] + 1);
      if (limitN !== null) out = out.slice(0, limitN);
      return out.map(project);
    };

    const doInsert = () => {
      const list = Array.isArray(payload) ? payload : [payload];
      const inserted = [];
      for (const item of list) {
        if (table === 'conversations') {
          const dup = tables.conversations.some(
            (c) => c.user_low_id === item.user_low_id && c.user_high_id === item.user_high_id,
          );
          if (dup) return { data: null, error: { code: '23505', message: 'duplicate conversation' } };
        }
        if (table === 'messages' && item.client_msg_id) {
          const dup = tables.messages.some(
            (m) =>
              m.conversation_id === item.conversation_id
              && m.sender_id === item.sender_id
              && m.client_msg_id === item.client_msg_id,
          );
          if (dup) return { data: null, error: { code: '23505', message: 'duplicate message' } };
        }
        if (table === 'reports') {
          const dup = tables.reports.some(
            (r) =>
              r.target_type === item.target_type
              && r.target_id === item.target_id
              && r.reporter_id === item.reporter_id
              && r.status === 'pending',
          );
          if (dup) return { data: null, error: { code: '23505', message: 'duplicate pending report' } };
        }
        const baseDefaults = { id: randomUUID(), created_at: nextTs() };
        const extra =
          table === 'messages'
            ? { recalled_at: null, content: null, image_path: null, client_msg_id: null }
            : table === 'conversations'
              ? { last_message_at: null }
              : {};
        const row = { ...baseDefaults, ...extra, ...item };
        tables[table].push(row);
        inserted.push(project(row));
      }
      return { data: Array.isArray(payload) ? inserted : inserted[0], error: null };
    };

    const doUpdate = () => {
      const hits = matched();
      for (const row of hits) Object.assign(row, payload);
      return { data: hits.map(project), error: null };
    };

    const doUpsert = () => {
      const list = Array.isArray(payload) ? payload : [payload];
      const out = [];
      for (const item of list) {
        const hit = tables[table].find((r) => conflictCols.every((k) => r[k] === item[k]));
        if (hit) {
          if (!ignoreDuplicates) Object.assign(hit, item);
          out.push(project(hit));
        } else {
          const defaults =
            table === 'conversation_participants'
              ? { last_read_message_id: null, last_read_at: null, updated_at: nextTs() }
              : { created_at: nextTs() };
          const row = { ...defaults, ...item };
          tables[table].push(row);
          out.push(project(row));
        }
      }
      return { data: Array.isArray(payload) ? out : out[0], error: null };
    };

    const doDelete = () => {
      const removed = matched();
      tables[table] = tables[table].filter((r) => !removed.includes(r));
      return { data: removed.map(project), error: null };
    };

    const exec = () => {
      if (op === 'insert') return doInsert();
      if (op === 'update') return doUpdate();
      if (op === 'upsert') return doUpsert();
      if (op === 'delete') return doDelete();
      if (head) return { count: matched().length, error: null };
      return { data: sortedAndSliced(), error: null };
    };

    const q = {
      select(c, opts) {
        if (c && c !== '*') cols = c.split(',').map((s) => s.trim());
        if (opts?.head) head = true;
        return q;
      },
      insert(v) { op = 'insert'; payload = v; return q; },
      update(v) { op = 'update'; payload = v; return q; },
      upsert(v, opts) {
        op = 'upsert';
        payload = v;
        conflictCols = (opts?.onConflict ?? '').split(',').map((s) => s.trim()).filter(Boolean);
        ignoreDuplicates = Boolean(opts?.ignoreDuplicates);
        return q;
      },
      delete() { op = 'delete'; return q; },
      eq(k, v) { preds.push((r) => r[k] === v); return q; },
      neq(k, v) { preds.push((r) => r[k] !== v); return q; },
      is(k, v) { preds.push((r) => (v === null ? r[k] === null || r[k] === undefined : r[k] === v)); return q; },
      in(k, vals) { preds.push((r) => vals.includes(r[k])); return q; },
      not(k, operator, val) {
        if (operator === 'is' && val === null) preds.push((r) => r[k] !== null && r[k] !== undefined);
        return q;
      },
      lt(k, v) { preds.push((r) => Date.parse(r[k]) < Date.parse(v)); return q; },
      gt(k, v) { preds.push((r) => Date.parse(r[k]) > Date.parse(v)); return q; },
      or(expr) { preds.push((r) => evalOrExpr(r, expr)); return q; },
      order(k, { ascending = true } = {}) { orders.push([k, ascending]); return q; },
      range(fromIdx, toIdx) { rangeSlice = [fromIdx, toIdx]; return q; },
      limit(n) { limitN = n; return q; },
      single() {
        const res = exec();
        if (res.error) return Promise.resolve(res);
        const item = Array.isArray(res.data) ? res.data[0] : res.data;
        if (!item) return Promise.resolve({ data: null, error: { code: 'PGRST116', message: 'not found' } });
        return Promise.resolve({ data: item, error: null });
      },
      maybeSingle() {
        const res = exec();
        if (res.error) return Promise.resolve(res);
        const item = Array.isArray(res.data) ? res.data[0] : res.data;
        return Promise.resolve({ data: item ?? null, error: null });
      },
      then(resolve, reject) {
        return Promise.resolve(exec()).then(resolve, reject);
      },
    };
    return q;
  };

  const storage = {
    from: (bucket) => ({
      createSignedUploadUrl: async (path) => ({
        data: { path, token: `tok-${path}`, signedUrl: `https://storage.test/${bucket}/upload/${path}` },
        error: null,
      }),
      createSignedUrls: async (paths) => ({
        data: paths.map((p) => ({ path: p, signedUrl: `https://storage.test/${bucket}/view/${p}`, error: null })),
        error: null,
      }),
      createSignedUrl: async (path) => ({
        data: { signedUrl: `https://storage.test/${bucket}/view/${path}` },
        error: null,
      }),
      list: async (folder, { search } = {}) => {
        const entry = storageFiles.get(`${folder}/${search}`);
        return {
          data: entry ? [{ name: search, metadata: entry }] : [],
          error: null,
        };
      },
      remove: async (paths) => {
        for (const p of paths) {
          storageFiles.delete(p);
          removedFiles.push(p);
        }
        return { data: paths, error: null };
      },
    }),
  };

  const makeMutual = (a, b) => {
    tables.follows.push({ follower_id: a, followee_id: b, created_at: nextTs() });
    tables.follows.push({ follower_id: b, followee_id: a, created_at: nextTs() });
  };

  const unfollow = (follower, followee) => {
    tables.follows = tables.follows.filter((f) => !(f.follower_id === follower && f.followee_id === followee));
  };

  const client = { from, storage };
  return {
    db: () => client,
    tables,
    storageFiles,
    removedFiles,
    makeMutual,
    unfollow,
    readHead: async () => readHeadResult,
    setReadHead(buf) { readHeadResult = buf; },
  };
}

function makeApp(mock) {
  const a = express();
  a.use(express.json());
  a.use((req, _res, next) => {
    const uid = req.headers['x-test-user'] || ALICE;
    const profile = mock.tables.profiles.find((p) => p.id === uid);
    req.user = { id: uid, email: 'test@uit.edu.vn' };
    req.profile = profile ?? { id: uid, role: 'student', is_locked: false };
    next();
  });
  a.use('/api/messages', createMessagesRouter({ db: mock.db, readHead: mock.readHead }));
  a.use('/api/posts', createPostsRouter({ db: mock.db }));
  a.use(errorHandler);
  return a;
}

async function withServer(app, fn) {
  const server = app.listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    await fn(base);
  } finally {
    server.close();
  }
}

const reqJson = (base, path, { method = 'GET', user = ALICE, body } = {}) =>
  fetch(`${base}${path}`, {
    method,
    headers: {
      'x-test-user': user,
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  }).then(async (res) => ({
    status: res.status,
    json: res.status === 204 ? null : await res.json(),
  }));

let mock;
beforeEach(() => {
  mock = createMockDb();
});

test('FR-SOC-09: chặn tự nhắn mình, người không Mutual, và tài khoản bị khóa khi tạo hội thoại', async () => {
  await withServer(makeApp(mock), async (base) => {
    const self = await reqJson(base, '/api/messages/conversations', { method: 'POST', body: { peer_id: ALICE } });
    assert.equal(self.status, 400);

    // Chưa follow nhau → 403
    const none = await reqJson(base, '/api/messages/conversations', { method: 'POST', body: { peer_id: BOB } });
    assert.equal(none.status, 403);

    // Chỉ 1 chiều follow → vẫn 403
    mock.tables.follows.push({ follower_id: ALICE, followee_id: BOB, created_at: new Date().toISOString() });
    const oneWay = await reqJson(base, '/api/messages/conversations', { method: 'POST', body: { peer_id: BOB } });
    assert.equal(oneWay.status, 403);

    // Mutual với tài khoản bị khóa → 403
    mock.makeMutual(ALICE, LOCKED_USER);
    const locked = await reqJson(base, '/api/messages/conversations', { method: 'POST', body: { peer_id: LOCKED_USER } });
    assert.equal(locked.status, 403);
  });
});

test('FR-SOC-09: tạo hội thoại chuẩn hóa 1 cặp duy nhất, không hiện hội thoại rỗng, chặn người ngoài', async () => {
  mock.makeMutual(ALICE, BOB);
  await withServer(makeApp(mock), async (base) => {
    const [c1, c2] = await Promise.all([
      reqJson(base, '/api/messages/conversations', { method: 'POST', user: ALICE, body: { peer_id: BOB } }),
      reqJson(base, '/api/messages/conversations', { method: 'POST', user: BOB, body: { peer_id: ALICE } }),
    ]);
    assert.ok([200, 201].includes(c1.status));
    assert.ok([200, 201].includes(c2.status));
    assert.equal(c1.json.id, c2.json.id);
    assert.equal(mock.tables.conversations.length, 1);

    const [low, high] = canonicalPair(ALICE, BOB);
    assert.equal(mock.tables.conversations[0].user_low_id, low);
    assert.equal(mock.tables.conversations[0].user_high_id, high);

    // Chưa có tin nhắn → danh sách bên trái rỗng
    const listEmpty = await reqJson(base, '/api/messages/conversations', { user: ALICE });
    assert.equal(listEmpty.status, 200);
    assert.equal(listEmpty.json.items.length, 0);

    // Người ngoài gọi vào hội thoại → 403
    const outsiderRead = await reqJson(base, `/api/messages/conversations/${c1.json.id}/messages`, { user: CHARLIE });
    assert.equal(outsiderRead.status, 403);
    const outsiderSend = await reqJson(base, `/api/messages/conversations/${c1.json.id}/messages`, {
      method: 'POST',
      user: CHARLIE,
      body: { content: 'Xin chào' },
    });
    assert.equal(outsiderSend.status, 403);
  });
});

test('FR-SOC-09: gửi tin nhắn idempotent, cập nhật unread badge, không ghi bảng notifications, read không lùi mốc', async () => {
  mock.makeMutual(ALICE, BOB);
  await withServer(makeApp(mock), async (base) => {
    const conv = await reqJson(base, '/api/messages/conversations', { method: 'POST', user: ALICE, body: { peer_id: BOB } });
    const cid = conv.json.id;
    const clientMsgId = randomUUID();

    // Gửi lần 1 → 201
    const m1 = await reqJson(base, `/api/messages/conversations/${cid}/messages`, {
      method: 'POST',
      user: ALICE,
      body: { content: 'Chào Quân!', client_msg_id: clientMsgId },
    });
    assert.equal(m1.status, 201);
    assert.equal(m1.json.content, 'Chào Quân!');

    // Retry cùng client_msg_id → 200, không tạo bản ghi trùng
    const m1Retry = await reqJson(base, `/api/messages/conversations/${cid}/messages`, {
      method: 'POST',
      user: ALICE,
      body: { content: 'Chào Quân!', client_msg_id: clientMsgId },
    });
    assert.equal(m1Retry.status, 200);
    assert.equal(m1Retry.json.id, m1.json.id);
    assert.equal(mock.tables.messages.length, 1);

    // Không được tạo thông báo trong bảng notifications
    assert.equal(mock.tables.notifications.length, 0);

    // Bob thấy 1 hội thoại chưa đọc; Alice thấy 0
    assert.equal((await reqJson(base, '/api/messages/unread-count', { user: BOB })).json.unread_count, 1);
    assert.equal((await reqJson(base, '/api/messages/unread-count', { user: ALICE })).json.unread_count, 0);

    // Alice gửi tin 2
    const m2 = await reqJson(base, `/api/messages/conversations/${cid}/messages`, {
      method: 'POST',
      user: ALICE,
      body: { content: 'Chiều học nhóm nhé' },
    });
    assert.equal(m2.status, 201);

    // Bob đánh dấu đã đọc tới tin 2
    const r2 = await reqJson(base, `/api/messages/conversations/${cid}/read`, {
      method: 'PATCH',
      user: BOB,
      body: { last_read_message_id: m2.json.id },
    });
    assert.equal(r2.status, 200);
    assert.equal(r2.json.last_read_message_id, m2.json.id);
    assert.equal(r2.json.unread_conversations, 0);

    // Thử đánh dấu lùi về tin 1 → vẫn giữ tin 2
    const rBack = await reqJson(base, `/api/messages/conversations/${cid}/read`, {
      method: 'PATCH',
      user: BOB,
      body: { last_read_message_id: m1.json.id },
    });
    assert.equal(rBack.json.last_read_message_id, m2.json.id);
  });
});

test('FR-SOC-09: mất Mutual hoặc đối phương bị khóa → giữ lịch sử chỉ đọc, chặn gửi tin mới', async () => {
  mock.makeMutual(ALICE, BOB);
  await withServer(makeApp(mock), async (base) => {
    const conv = await reqJson(base, '/api/messages/conversations', { method: 'POST', user: ALICE, body: { peer_id: BOB } });
    const cid = conv.json.id;
    await reqJson(base, `/api/messages/conversations/${cid}/messages`, {
      method: 'POST',
      user: ALICE,
      body: { content: 'Tin nhắn trước khi unfollow' },
    });

    // Bob unfollow Alice → hết Mutual
    mock.unfollow(BOB, ALICE);

    const thread = await reqJson(base, `/api/messages/conversations/${cid}/messages`, { user: ALICE });
    assert.equal(thread.status, 200);
    assert.equal(thread.json.items.length, 1);
    assert.equal(thread.json.conversation.can_send, false);
    assert.equal(thread.json.conversation.block_reason, 'not_mutual');

    const sendBlocked = await reqJson(base, `/api/messages/conversations/${cid}/messages`, {
      method: 'POST',
      user: ALICE,
      body: { content: 'Thử gửi lại' },
    });
    assert.equal(sendBlocked.status, 403);

    // Upload URL cũng bị chặn khi hết Mutual
    const upBlocked = await reqJson(base, `/api/messages/conversations/${cid}/upload-url`, {
      method: 'POST',
      user: ALICE,
      body: { mime_type: 'image/png', file_size: 1024 },
    });
    assert.equal(upBlocked.status, 403);
  });
});

test('FR-SOC-09: ảnh đính kèm kiểm tra magic bytes, dọn ảnh rác, và thu hồi tin nhắn xóa ảnh Storage', async () => {
  mock.makeMutual(ALICE, BOB);
  await withServer(makeApp(mock), async (base) => {
    const conv = await reqJson(base, '/api/messages/conversations', { method: 'POST', user: ALICE, body: { peer_id: BOB } });
    const cid = conv.json.id;

    // 1. Xin signed URL sai loại → 400
    const badMime = await reqJson(base, `/api/messages/conversations/${cid}/upload-url`, {
      method: 'POST',
      user: ALICE,
      body: { mime_type: 'application/pdf', file_size: 1024 },
    });
    assert.equal(badMime.status, 400);

    // 2. Xin signed URL hợp lệ
    const up = await reqJson(base, `/api/messages/conversations/${cid}/upload-url`, {
      method: 'POST',
      user: ALICE,
      body: { mime_type: 'image/png', file_size: 2048 },
    });
    assert.equal(up.status, 200);
    const imgPath = up.json.path;
    mock.storageFiles.set(imgPath, { size: 2048, mimetype: 'image/png' });

    // Magic bytes sai → 400 và tự xóa ảnh rác
    mock.setReadHead(FAKE_HEAD);
    const badMagic = await reqJson(base, `/api/messages/conversations/${cid}/messages`, {
      method: 'POST',
      user: ALICE,
      body: { image_path: imgPath },
    });
    assert.equal(badMagic.status, 400);
    assert.ok(mock.removedFiles.includes(imgPath));

    // Upload lại ảnh hợp lệ
    const up2 = await reqJson(base, `/api/messages/conversations/${cid}/upload-url`, {
      method: 'POST',
      user: ALICE,
      body: { mime_type: 'image/png', file_size: 2048 },
    });
    const imgPath2 = up2.json.path;
    mock.storageFiles.set(imgPath2, { size: 2048, mimetype: 'image/png' });
    mock.setReadHead(PNG_HEAD);

    const sent = await reqJson(base, `/api/messages/conversations/${cid}/messages`, {
      method: 'POST',
      user: ALICE,
      body: { image_path: imgPath2, content: 'Ảnh bài tập' },
    });
    assert.equal(sent.status, 201);
    assert.ok(sent.json.image_url?.includes(imgPath2));

    // Bob không thu hồi được tin của Alice → 403
    const bobRecall = await reqJson(base, `/api/messages/conversations/${cid}/messages/${sent.json.id}`, {
      method: 'DELETE',
      user: BOB,
    });
    assert.equal(bobRecall.status, 403);

    // Alice thu hồi tin của mình → soft-delete & xóa ảnh khỏi Storage
    const recall = await reqJson(base, `/api/messages/conversations/${cid}/messages/${sent.json.id}`, {
      method: 'DELETE',
      user: ALICE,
    });
    assert.equal(recall.status, 200);
    assert.equal(recall.json.is_recalled, true);
    assert.equal(recall.json.content, null);
    assert.equal(recall.json.image_url, null);
    assert.ok(mock.removedFiles.includes(imgPath2));

    // Preview ở danh sách hội thoại hiển thị văn bản thu hồi
    const convList = await reqJson(base, '/api/messages/conversations?q=minh%20quan', { user: ALICE });
    assert.equal(convList.json.items.length, 1);
    assert.equal(convList.json.items[0].last_message.preview, RECALLED_PLACEHOLDER);
  });
});

test('FR-SOC-08: báo cáo bài đăng & bình luận vi phạm (phân quyền nhóm kín, tự báo cáo, trùng pending, other)', async () => {
  const groupPostId = randomUUID();
  const commentId = randomUUID();
  mock.tables.posts.push({
    id: groupPostId,
    author_id: BOB,
    group_id: GROUP_ID,
    content: 'Nội dung trong nhóm kín',
    image_urls: [],
    created_at: new Date().toISOString(),
  });
  mock.tables.comments.push({
    id: commentId,
    post_id: groupPostId,
    author_id: BOB,
    parent_id: null,
    content: 'Bình luận spam',
    created_at: new Date().toISOString(),
  });

  await withServer(makeApp(mock), async (base) => {
    // Người ngoài nhóm kín báo cáo → 403
    const outsiderPost = await reqJson(base, `/api/posts/${groupPostId}/report`, {
      method: 'POST',
      user: OUTSIDER,
      body: { reason: 'spam' },
    });
    assert.equal(outsiderPost.status, 403);

    // Tự báo cáo bài của chính mình → 400
    const selfPost = await reqJson(base, `/api/posts/${groupPostId}/report`, {
      method: 'POST',
      user: BOB,
      body: { reason: 'spam' },
    });
    assert.equal(selfPost.status, 400);

    // Chọn reason = 'other' nhưng thiếu detail → 400
    const noDetail = await reqJson(base, `/api/posts/${groupPostId}/report`, {
      method: 'POST',
      user: ALICE,
      body: { reason: 'other', detail: '   ' },
    });
    assert.equal(noDetail.status, 400);

    // Alice báo cáo bài đăng hợp lệ → 201
    const okPost = await reqJson(base, `/api/posts/${groupPostId}/report`, {
      method: 'POST',
      user: ALICE,
      body: { reason: 'inappropriate', detail: 'Nội dung phản cảm' },
    });
    assert.equal(okPost.status, 201);
    assert.equal(okPost.json.status, 'pending');

    // Báo cáo trùng đang pending → 409
    const dupPost = await reqJson(base, `/api/posts/${groupPostId}/report`, {
      method: 'POST',
      user: ALICE,
      body: { reason: 'spam' },
    });
    assert.equal(dupPost.status, 409);

    // Báo cáo bình luận hợp lệ → 201, trùng → 409
    const okCmt = await reqJson(base, `/api/posts/${groupPostId}/comments/${commentId}/report`, {
      method: 'POST',
      user: ALICE,
      body: { reason: 'spam' },
    });
    assert.equal(okCmt.status, 201);
    const dupCmt = await reqJson(base, `/api/posts/${groupPostId}/comments/${commentId}/report`, {
      method: 'POST',
      user: ALICE,
      body: { reason: 'spam' },
    });
    assert.equal(dupCmt.status, 409);

    // Khi Alice xem lại bài & bình luận → cờ my_report_pending = true
    const postView = await reqJson(base, `/api/posts/${groupPostId}`, { user: ALICE });
    assert.equal(postView.status, 200);
    assert.equal(postView.json.my_report_pending, true);
    const cmtsView = await reqJson(base, `/api/posts/${groupPostId}/comments`, { user: ALICE });
    assert.equal(cmtsView.status, 200);
    assert.equal(cmtsView.json.items[0].my_report_pending, true);
  });
});

test('FR-SOC-09: Reaction (thả/đổi/gỡ, chặn tin đã thu hồi) và Reply (tin gốc khác hội thoại, thu hồi tin gốc)', async () => {
  mock.makeMutual(ALICE, BOB);
  mock.makeMutual(ALICE, CHARLIE);
  await withServer(makeApp(mock), async (base) => {
    const convAB = await reqJson(base, '/api/messages/conversations', { method: 'POST', user: ALICE, body: { peer_id: BOB } });
    const cidAB = convAB.json.id;
    const convAC = await reqJson(base, '/api/messages/conversations', { method: 'POST', user: ALICE, body: { peer_id: CHARLIE } });
    const cidAC = convAC.json.id;

    // Alice gửi tin gốc trong hội thoại A-B
    const origin = await reqJson(base, `/api/messages/conversations/${cidAB}/messages`, {
      method: 'POST',
      user: ALICE,
      body: { content: 'Tối nay học nhóm 8h nhé' },
    });
    assert.equal(origin.status, 201);

    // Bob thả 'like' → Alice thả 'haha' → Bob đổi sang 'love' → Bob gỡ
    const bobLike = await reqJson(base, `/api/messages/conversations/${cidAB}/messages/${origin.json.id}/reaction`, {
      method: 'PUT',
      user: BOB,
      body: { reaction: 'like' },
    });
    assert.equal(bobLike.status, 200);
    assert.equal(bobLike.json.my_reaction, 'like');
    assert.deepEqual(bobLike.json.reaction_counts, { like: 1 });
    assert.deepEqual(bobLike.json.reactions, [{ user_id: BOB, reaction: 'like' }]);

    const aliceHaha = await reqJson(base, `/api/messages/conversations/${cidAB}/messages/${origin.json.id}/reaction`, {
      method: 'PUT',
      user: ALICE,
      body: { reaction: 'haha' },
    });
    assert.equal(aliceHaha.json.reaction_count, 2);
    assert.deepEqual(aliceHaha.json.reaction_counts, { like: 1, haha: 1 });
    assert.equal(aliceHaha.json.reactions.length, 2);
    assert.ok(aliceHaha.json.reactions.some((r) => r.user_id === BOB && r.reaction === 'like'));
    assert.ok(aliceHaha.json.reactions.some((r) => r.user_id === ALICE && r.reaction === 'haha'));

    const threadWithReactions = await reqJson(base, `/api/messages/conversations/${cidAB}/messages`, { user: BOB });
    const originInThread = threadWithReactions.json.items.find((m) => m.id === origin.json.id);
    assert.equal(originInThread.reactions.length, 2);
    assert.ok(originInThread.reactions.some((r) => r.user_id === BOB && r.reaction === 'like'));
    assert.ok(originInThread.reactions.some((r) => r.user_id === ALICE && r.reaction === 'haha'));

    const bobLove = await reqJson(base, `/api/messages/conversations/${cidAB}/messages/${origin.json.id}/reaction`, {
      method: 'PUT',
      user: BOB,
      body: { reaction: 'love' },
    });
    assert.equal(bobLove.json.my_reaction, 'love');
    assert.deepEqual(bobLove.json.reaction_counts, { haha: 1, love: 1 });

    const bobRemove = await reqJson(base, `/api/messages/conversations/${cidAB}/messages/${origin.json.id}/reaction`, {
      method: 'DELETE',
      user: BOB,
    });
    assert.equal(bobRemove.json.my_reaction, null);
    assert.deepEqual(bobRemove.json.reaction_counts, { haha: 1 });

    // Reply sai hội thoại (dùng origin của A-B trong A-C) → 400
    const badReply = await reqJson(base, `/api/messages/conversations/${cidAC}/messages`, {
      method: 'POST',
      user: ALICE,
      body: { content: 'Reply chéo', reply_to_message_id: origin.json.id },
    });
    assert.equal(badReply.status, 400);

    // Bob reply hợp lệ vào tin gốc của Alice
    const reply = await reqJson(base, `/api/messages/conversations/${cidAB}/messages`, {
      method: 'POST',
      user: BOB,
      body: { content: 'Ok chốt nhé!', reply_to_message_id: origin.json.id },
    });
    assert.equal(reply.status, 201);
    assert.equal(reply.json.reply_to.is_available, true);
    assert.equal(reply.json.reply_to.sender_name, 'Nguyễn Đức Huy');
    assert.equal(reply.json.reply_to.content_excerpt, 'Tối nay học nhóm 8h nhé');

    // Alice thu hồi tin gốc → reply phải hiển thị "Tin nhắn không còn khả dụng" & reaction bị chặn 400
    const recalled = await reqJson(base, `/api/messages/conversations/${cidAB}/messages/${origin.json.id}`, {
      method: 'DELETE',
      user: ALICE,
    });
    assert.equal(recalled.status, 200);

    const reactRecalled = await reqJson(base, `/api/messages/conversations/${cidAB}/messages/${origin.json.id}/reaction`, {
      method: 'PUT',
      user: BOB,
      body: { reaction: 'like' },
    });
    assert.equal(reactRecalled.status, 400);

    const threadAfter = await reqJson(base, `/api/messages/conversations/${cidAB}/messages`, { user: BOB });
    const replyAfter = threadAfter.json.items.find((m) => m.id === reply.json.id);
    assert.equal(replyAfter.reply_to.is_available, false);
    assert.equal(replyAfter.reply_to.fallback, 'Tin nhắn không còn khả dụng');
  });
});

// Đặt cuối tệp để không làm cạn hạn mức 60 tin/phút chung cho các test gửi tin phía trên.
test('FR-SOC-09: messageLimiter chặn vượt 60 tin/phút với mã 429', async (t) => {
  const a = express();
  a.post('/send', messageLimiter, (_req, res) => res.status(201).json({ ok: true }));
  const server = a.listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  t.after(() => server.close());
  const base = `http://127.0.0.1:${server.address().port}`;

  const first = await fetch(`${base}/send`, { method: 'POST' });
  assert.equal(first.status, 201);
  assert.equal(first.headers.get('ratelimit-limit'), '60');
  const remaining = Number(first.headers.get('ratelimit-remaining'));
  assert.ok(remaining >= 0 && remaining < 60);

  for (let i = 0; i < remaining; i += 1) {
    assert.equal((await fetch(`${base}/send`, { method: 'POST' })).status, 201);
  }
  const blocked = await fetch(`${base}/send`, { method: 'POST' });
  assert.equal(blocked.status, 429);
  assert.deepEqual(await blocked.json(), { error: 'Quá nhiều yêu cầu, vui lòng thử lại sau' });
});
