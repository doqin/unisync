// Kiểm thử thông báo trong ứng dụng (FR-SOC-07, FR-TEAM-08) với Supabase giả.
import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import express from 'express';
import { createNotificationsRouter } from '../src/routes/notifications.js';
import { createFollowsRouter } from '../src/routes/follows.js';
import { createPostsRouter } from '../src/routes/posts.js';
import { createGroupsRouter } from '../src/routes/groups.js';
import { createTeamupsRouter } from '../src/routes/teamups.js';
import { errorHandler } from '../src/middleware/error.js';
import { buildAvatarPath } from '../src/lib/avatar.js';

const ALICE = randomUUID();
const BOB = randomUUID();
const CHARLIE = randomUUID();
const MANAGER = randomUUID();
const OUTSIDER = randomUUID();
const GROUP_SE347 = randomUUID();
const TEAMUP_ID = randomUUID();
const TEAMUP_REQ_ID = randomUUID();

function createMockDb() {
  let tick = 0;
  const nextTs = () => new Date(Date.UTC(2026, 11, 20, 10, 0, ++tick)).toISOString();

  const tables = {
    profiles: [
      { id: ALICE, full_name: 'Nguyễn Đức Huy', avatar_url: buildAvatarPath(ALICE, 'png'), role: 'student' },
      { id: BOB, full_name: 'Trần Văn B', avatar_url: buildAvatarPath(BOB, 'jpg'), role: 'student' },
      { id: CHARLIE, full_name: 'Lê Thị C', avatar_url: null, role: 'student' },
      { id: MANAGER, full_name: 'Phạm Quản Lý', avatar_url: null, role: 'student' },
      { id: OUTSIDER, full_name: 'Người Ngoài Nhóm', avatar_url: null, role: 'student' },
    ],
    groups: [
      { id: GROUP_SE347, type: 'course', code: 'SE347', name: 'Công nghệ Web và ứng dụng', description: '' },
    ],
    group_members: [
      { group_id: GROUP_SE347, user_id: MANAGER, status: 'approved', role: 'manager', joined_at: nextTs() },
      { group_id: GROUP_SE347, user_id: ALICE, status: 'approved', role: 'member', joined_at: nextTs() },
    ],
    follows: [],
    posts: [],
    likes: [],
    comments: [],
    comment_reactions: [],
    notifications: [],
    teamup_posts: [
      { id: TEAMUP_ID, group_id: GROUP_SE347, author_id: ALICE, title: 'Tìm 2 bạn làm frontend React', status: 'open' },
    ],
    teamup_requests: [],
  };

  let batchSignCalls = 0;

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

    const project = (r) =>
      (cols ? Object.fromEntries(cols.filter((c) => c in r).map((c) => [c, r[c]])) : { ...r });

    const matched = () => tables[table].filter((r) => preds.every((fn) => fn(r)));

    const sortedAndSliced = () => {
      let out = matched();
      for (const [k, asc] of [...orders].reverse()) {
        out = [...out].sort((a, b) => (a[k] < b[k] ? -1 : a[k] > b[k] ? 1 : 0) * (asc ? 1 : -1));
      }
      if (rangeSlice) out = out.slice(rangeSlice[0], rangeSlice[1] + 1);
      if (limitN !== null) out = out.slice(0, limitN);
      return out.map(project);
    };

    const doInsert = () => {
      const list = Array.isArray(payload) ? payload : [payload];
      const inserted = [];
      for (const item of list) {
        if (table === 'likes') {
          const dup = tables.likes.some((l) => l.post_id === item.post_id && l.user_id === item.user_id);
          if (dup) return { data: null, error: { code: '23505', message: 'duplicate key' } };
        }
        if (table === 'follows') {
          const dup = tables.follows.some((f) => f.follower_id === item.follower_id && f.followee_id === item.followee_id);
          if (dup) return { data: null, error: { code: '23505', message: 'duplicate key' } };
        }
        const defaults = table === 'notifications'
          ? { id: randomUUID(), is_read: false, payload: {}, created_at: nextTs() }
          : { id: randomUUID(), created_at: nextTs() };
        const row = { ...defaults, ...item };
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
      const hit = tables[table].find((r) => conflictCols.every((k) => r[k] === payload[k]));
      if (hit) {
        Object.assign(hit, payload);
        return { data: project(hit), error: null };
      }
      const row = { ...payload, created_at: nextTs() };
      tables[table].push(row);
      return { data: project(row), error: null };
    };

    const doDelete = () => {
      const delSet = new Set(matched());
      tables[table] = tables[table].filter((r) => !delSet.has(r));
      return { data: null, error: null };
    };

    const q = {
      select: (c, opts) => {
        head = Boolean(opts?.head);
        cols = c && c !== '*' ? c.split(',').map((x) => x.trim()) : null;
        return q;
      },
      eq: (k, v) => (preds.push((r) => r[k] === v), q),
      in: (k, v) => (preds.push((r) => v.includes(r[k])), q),
      order: (k, { ascending = true } = {}) => (orders.push([k, ascending]), q),
      limit: (n) => ((limitN = n), q),
      range: (a, b) => ((rangeSlice = [a, b]), q),
      insert: (r) => ((op = 'insert'), (payload = r), q),
      upsert: (r, opts) => {
        op = 'upsert';
        payload = r;
        conflictCols = opts?.onConflict?.split(',').map((x) => x.trim()) ?? [];
        return q;
      },
      update: (p) => ((op = 'update'), (payload = p), q),
      delete: () => ((op = 'delete'), q),
      maybeSingle: async () => ({ data: sortedAndSliced()[0] ?? null, error: null }),
      single: async () => {
        if (op === 'insert') {
          const res = doInsert();
          return { data: Array.isArray(res.data) ? res.data[0] : res.data, error: res.error };
        }
        if (op === 'update') {
          const res = doUpdate();
          if (!res.data.length) return { data: null, error: { code: 'PGRST116', message: 'no rows' } };
          return { data: res.data[0], error: null };
        }
        const rows = sortedAndSliced();
        if (!rows.length) return { data: null, error: { code: 'PGRST116', message: 'no rows' } };
        return { data: rows[0], error: null };
      },
      then: (ok, fail) => {
        let result;
        if (op === 'insert') result = doInsert();
        else if (op === 'update') result = doUpdate();
        else if (op === 'upsert') result = doUpsert();
        else if (op === 'delete') result = doDelete();
        else if (head) result = { count: matched().length, data: null, error: null };
        else result = { data: sortedAndSliced(), error: null };
        return Promise.resolve(result).then(ok, fail);
      },
    };
    return q;
  };

  const rpc = async (name, args) => {
    if (name === 'change_teamup_request') {
      if (args.p_action === 'pending') {
        const row = {
          id: TEAMUP_REQ_ID,
          teamup_id: args.p_post,
          user_id: args.p_actor,
          status: 'pending',
          message: args.p_message ?? null,
          created_at: nextTs(),
        };
        tables.teamup_requests.push(row);
        return { data: row, error: null };
      }
      const existing = tables.teamup_requests.find((r) => r.id === args.p_request) ?? {
        id: args.p_request,
        teamup_id: args.p_post,
        user_id: BOB,
        status: 'pending',
        created_at: nextTs(),
      };
      existing.status = args.p_action;
      return { data: existing, error: null };
    }
    return { data: null, error: null };
  };

  return {
    tables,
    getBatchSignCalls: () => batchSignCalls,
    from,
    rpc,
    storage: {
      from: () => ({
        createSignedUrls: async (paths, ttl) => {
          batchSignCalls += 1;
          return {
            data: paths.map((path) => ({ path, signedUrl: `https://sb.test/object/${path}?ttl=${ttl}`, error: null })),
            error: null,
          };
        },
      }),
    },
  };
}

async function setupApp(t) {
  const sb = createMockDb();
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    const uid = req.headers['x-test-user'] ?? ALICE;
    req.user = { id: uid };
    req.profile = sb.tables.profiles.find((p) => p.id === uid);
    next();
  });
  app.use('/api/notifications', createNotificationsRouter({ db: () => sb }));
  app.use('/api/follows', createFollowsRouter({ db: () => sb }));
  app.use('/api/posts', createPostsRouter({ db: () => sb }));
  app.use('/api/groups', createGroupsRouter({ db: () => sb }));
  app.use('/api/teamups', createTeamupsRouter({ db: () => sb, notify: async () => {} }));
  app.use(errorHandler);

  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  t.after(() => server.close());
  const base = `http://127.0.0.1:${server.address().port}/api`;

  async function req(method, path, { user = ALICE, body } = {}) {
    const res = await fetch(`${base}${path}`, {
      method,
      headers: {
        'content-type': 'application/json',
        'x-test-user': user,
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    return { status: res.status, body: text ? JSON.parse(text) : null };
  }

  return { sb, req };
}

test('FR-SOC-07: danh sách thông báo, lọc chưa đọc, đánh dấu đã đọc, đọc tất cả, xóa và kiểm tra quyền', async (t) => {
  const { req } = await setupApp(t);

  // Bob theo dõi Alice, Charlie theo dõi Alice -> Alice có 2 thông báo chưa đọc
  assert.equal((await req('POST', `/follows/${ALICE}`, { user: BOB })).status, 201);
  assert.equal((await req('POST', `/follows/${ALICE}`, { user: CHARLIE })).status, 201);
  // Theo dõi trùng (idempotent 200) không sinh thêm thông báo
  assert.equal((await req('POST', `/follows/${ALICE}`, { user: BOB })).status, 200);

  const count1 = await req('GET', '/notifications/unread-count', { user: ALICE });
  assert.equal(count1.status, 200);
  assert.equal(count1.body.unread_count, 2);

  // Phân trang mới nhất lên đầu
  const p1 = await req('GET', '/notifications?page=1&limit=1', { user: ALICE });
  assert.equal(p1.status, 200);
  assert.equal(p1.body.items.length, 1);
  assert.equal(p1.body.has_more, true);
  assert.equal(p1.body.unread_count, 2);
  assert.equal(p1.body.items[0].type, 'follow');
  assert.equal(p1.body.items[0].actor.id, CHARLIE);

  const p2 = await req('GET', '/notifications?page=2&limit=1', { user: ALICE });
  assert.equal(p2.body.items.length, 1);
  assert.equal(p2.body.has_more, false);
  assert.equal(p2.body.items[0].actor.id, BOB);
  assert.match(p2.body.items[0].actor.avatar_url, /^https:\/\/sb\.test\/object\/avatars\//);

  const notifId = p1.body.items[0].id;

  // Người khác không thể đọc hoặc xóa thông báo của Alice
  assert.equal((await req('PATCH', `/notifications/${notifId}/read`, { user: BOB, body: {} })).status, 403);
  assert.equal((await req('DELETE', `/notifications/${notifId}`, { user: BOB })).status, 403);
  assert.equal((await req('PATCH', '/notifications/khong-hop-le/read', { user: ALICE, body: {} })).status, 400);
  assert.equal((await req('PATCH', `/notifications/${randomUUID()}/read`, { user: ALICE, body: {} })).status, 404);

  // Alice đánh dấu 1 thông báo đã đọc
  const readOne = await req('PATCH', `/notifications/${notifId}/read`, { user: ALICE, body: {} });
  assert.equal(readOne.status, 200);
  assert.equal(readOne.body.is_read, true);
  assert.equal(readOne.body.unread_count, 1);

  // Lọc ?unread=1 chỉ còn 1 thông báo của Bob
  const onlyUnread = await req('GET', '/notifications?unread=1', { user: ALICE });
  assert.equal(onlyUnread.body.items.length, 1);
  assert.equal(onlyUnread.body.items[0].actor.id, BOB);

  // Đánh dấu tất cả đã đọc
  const readAll = await req('PATCH', '/notifications/read-all', { user: ALICE });
  assert.equal(readAll.status, 200);
  assert.equal(readAll.body.unread_count, 0);
  assert.equal((await req('GET', '/notifications?unread=1', { user: ALICE })).body.items.length, 0);

  // Xóa 1 thông báo
  assert.equal((await req('DELETE', `/notifications/${notifId}`, { user: ALICE })).status, 204);
  assert.equal((await req('GET', '/notifications', { user: ALICE })).body.items.length, 1);
});

test('FR-SOC-07: thích/cảm xúc, bình luận, trả lời bình luận và @mention tạo thông báo đúng đối tượng', async (t) => {
  const { req } = await setupApp(t);

  // Alice tạo bài công khai và tự thích -> không tự báo cho mình
  const postRes = await req('POST', '/posts', {
    user: ALICE,
    body: { content: `Chào @[Trần Văn B](${BOB})` },
  });
  assert.equal(postRes.status, 201);
  const postId = postRes.body.id;

  // Bob nhận thông báo mention từ bài đăng
  const bobMentions = await req('GET', '/notifications', { user: BOB });
  assert.equal(bobMentions.body.items.length, 1);
  assert.equal(bobMentions.body.items[0].type, 'mention');
  assert.equal(bobMentions.body.items[0].payload.post_id, postId);
  assert.equal(bobMentions.body.items[0].payload.excerpt, 'Chào @Trần Văn B');

  // Alice tự thích và tự bình luận -> không tạo thông báo
  await req('POST', `/posts/${postId}/like`, { user: ALICE });
  await req('POST', `/posts/${postId}/comments`, { user: ALICE, body: { content: 'Tự bình luận' } });
  assert.equal((await req('GET', '/notifications', { user: ALICE })).body.items.length, 0);

  // Bob thả cảm xúc 'haha' -> Alice nhận 1 thông báo; Bob đổi sang 'love' -> không tạo trùng
  await req('PUT', `/posts/${postId}/reaction`, { user: BOB, body: { reaction: 'haha' } });
  await req('PUT', `/posts/${postId}/reaction`, { user: BOB, body: { reaction: 'love' } });
  let aliceNotifs = (await req('GET', '/notifications', { user: ALICE })).body.items;
  assert.equal(aliceNotifs.length, 1);
  assert.equal(aliceNotifs[0].type, 'post_like');
  assert.equal(aliceNotifs[0].payload.reaction, 'haha');

  // Bob bình luận bài của Alice -> Alice nhận post_comment
  const cmtBob = await req('POST', `/posts/${postId}/comments`, {
    user: BOB,
    body: { content: 'Hay quá!' },
  });
  assert.equal(cmtBob.status, 201);

  // Charlie trả lời bình luận của Bob và @mention Bob -> Bob chỉ nhận 1 comment_reply (không trùng mention), Alice nhận post_comment
  const replyCharlie = await req('POST', `/posts/${postId}/comments`, {
    user: CHARLIE,
    body: { content: `@[Trần Văn B](${BOB}) đồng ý luôn`, parent_id: cmtBob.body.id },
  });
  assert.equal(replyCharlie.status, 201);

  const bobNotifs = (await req('GET', '/notifications', { user: BOB })).body.items;
  assert.equal(bobNotifs.filter((n) => n.type === 'comment_reply').length, 1);
  assert.equal(bobNotifs.filter((n) => n.type === 'mention').length, 1); // chỉ mention ở bài đăng lúc đầu

  aliceNotifs = (await req('GET', '/notifications', { user: ALICE })).body.items;
  assert.equal(aliceNotifs.filter((n) => n.type === 'post_comment').length, 2);

  // Bảo mật nhóm kín: mention người ngoài nhóm trong bài nhóm KHÔNG gửi thông báo cho người ngoài
  const groupPost = await req('POST', '/posts', {
    user: ALICE,
    body: {
      group_id: GROUP_SE347,
      content: `Nhắc @[Người Ngoài Nhóm](${OUTSIDER}) và @[Phạm Quản Lý](${MANAGER})`,
    },
  });
  assert.equal(groupPost.status, 201);
  assert.equal((await req('GET', '/notifications', { user: OUTSIDER })).body.items.length, 0);
  const mgrNotifs = (await req('GET', '/notifications', { user: MANAGER })).body.items;
  assert.equal(mgrNotifs.length, 1);
  assert.equal(mgrNotifs[0].type, 'mention');
});

test('FR-SOC-07: xin tham gia nhóm và duyệt/từ chối nhóm tạo thông báo', async (t) => {
  const { req } = await setupApp(t);

  // Bob gửi yêu cầu tham gia SE347 -> Manager nhận group_join_request
  const joinRes = await req('POST', `/groups/${GROUP_SE347}/join`, { user: BOB });
  assert.equal(joinRes.status, 201);

  const mgrNotifs = (await req('GET', '/notifications', { user: MANAGER })).body.items;
  assert.equal(mgrNotifs.length, 1);
  assert.equal(mgrNotifs[0].type, 'group_join_request');
  assert.equal(mgrNotifs[0].payload.group_id, GROUP_SE347);
  assert.equal(mgrNotifs[0].payload.actor_id, BOB);

  // Manager từ chối Bob -> Bob nhận group_rejected
  const rejRes = await req('PATCH', `/groups/${GROUP_SE347}/requests/${BOB}`, {
    user: MANAGER,
    body: { status: 'rejected' },
  });
  assert.equal(rejRes.status, 200);
  let bobNotifs = (await req('GET', '/notifications', { user: BOB })).body.items;
  assert.equal(bobNotifs[0].type, 'group_rejected');

  // Bob xin lại và được duyệt -> Bob nhận group_approved
  assert.equal((await req('POST', `/groups/${GROUP_SE347}/join`, { user: BOB })).status, 200);
  assert.equal(
    (await req('PATCH', `/groups/${GROUP_SE347}/requests/${BOB}`, { user: MANAGER, body: { status: 'approved' } })).status,
    200,
  );
  bobNotifs = (await req('GET', '/notifications', { user: BOB })).body.items;
  assert.equal(bobNotifs[0].type, 'group_approved');
  assert.equal(bobNotifs[0].payload.group_name, 'Công nghệ Web và ứng dụng');
});

test('FR-TEAM-08: yêu cầu team-up mới và kết quả chấp nhận/từ chối tạo thông báo trong ứng dụng; hủy không tạo', async (t) => {
  const { sb, req } = await setupApp(t);
  // Thêm Bob là thành viên nhóm để gửi yêu cầu team-up
  sb.tables.group_members.push({
    group_id: GROUP_SE347,
    user_id: BOB,
    status: 'approved',
    role: 'member',
    joined_at: new Date().toISOString(),
  });

  // Bob gửi yêu cầu tham gia bài tuyển của Alice -> Alice nhận teamup_request
  const applyRes = await req('POST', `/teamups/${TEAMUP_ID}/requests`, {
    user: BOB,
    body: { message: 'Mình làm React tốt' },
  });
  assert.equal(applyRes.status, 201);

  const aliceNotifs = (await req('GET', '/notifications', { user: ALICE })).body.items;
  assert.equal(aliceNotifs.length, 1);
  assert.equal(aliceNotifs[0].type, 'teamup_request');
  assert.equal(aliceNotifs[0].payload.teamup_id, TEAMUP_ID);
  assert.equal(aliceNotifs[0].payload.actor_id, BOB);

  // Alice chấp nhận yêu cầu -> Bob nhận teamup_accepted
  const acceptRes = await req('PATCH', `/teamups/${TEAMUP_ID}/requests/${TEAMUP_REQ_ID}`, {
    user: ALICE,
    body: { status: 'accepted' },
  });
  assert.equal(acceptRes.status, 200);

  let bobNotifs = (await req('GET', '/notifications', { user: BOB })).body.items;
  assert.equal(bobNotifs.length, 1);
  assert.equal(bobNotifs[0].type, 'teamup_accepted');

  // Alice từ chối -> Bob nhận teamup_declined
  const declineRes = await req('PATCH', `/teamups/${TEAMUP_ID}/requests/${TEAMUP_REQ_ID}`, {
    user: ALICE,
    body: { status: 'declined' },
  });
  assert.equal(declineRes.status, 200);
  bobNotifs = (await req('GET', '/notifications', { user: BOB })).body.items;
  assert.equal(bobNotifs.length, 2);
  assert.equal(bobNotifs[0].type, 'teamup_declined');

  // Bob tự hủy -> không tạo thêm thông báo nào cho Alice
  const beforeAliceCount = (await req('GET', '/notifications', { user: ALICE })).body.items.length;
  const cancelRes = await req('PATCH', `/teamups/${TEAMUP_ID}/requests/${TEAMUP_REQ_ID}`, {
    user: BOB,
    body: { status: 'cancelled' },
  });
  assert.equal(cancelRes.status, 200);
  assert.equal((await req('GET', '/notifications', { user: ALICE })).body.items.length, beforeAliceCount);
});
