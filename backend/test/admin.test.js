// Kiểm thử API trang quản trị (FR-ADM-01..04) với Supabase giả, không cần CSDL thật.
import test, { after, before, describe } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import express from 'express';
import { createAdminRouter } from '../src/routes/admin.js';
import { requireRole } from '../src/middleware/auth.js';
import { errorHandler } from '../src/middleware/error.js';

const ADMIN = randomUUID();
const OTHER_ADMIN = randomUUID();
const STUDENT = randomUUID();
const STUDENT2 = randomUUID();
const OUTSIDER = randomUUID();
const G_SE347 = randomUUID();
const G_IT001 = randomUUID();
const D1 = randomUUID();
const P1 = randomUUID();

const PROFILES = [
  { id: ADMIN, full_name: 'Quản Trị Viên', role: 'admin', is_locked: false, major: 'KHMT', school: 'UIT', year: 4, created_at: '2026-11-18T08:00:00Z' },
  { id: OTHER_ADMIN, full_name: 'Quản Trị Hai', role: 'admin', is_locked: false, major: 'KHMT', school: 'UIT', year: 4, created_at: '2026-11-19T08:00:00Z' },
  { id: STUDENT, full_name: 'Nguyễn Văn A', role: 'student', is_locked: false, major: 'KTPM', school: 'UIT', year: 3, created_at: '2026-11-20T08:00:00Z' },
  { id: STUDENT2, full_name: 'Trần Thị B', role: 'student', is_locked: false, major: 'KTPM', school: 'UIT', year: 2, created_at: '2026-11-21T08:00:00Z' },
  { id: OUTSIDER, full_name: 'Lê Văn C', role: 'student', is_locked: false, major: 'HTTT', school: 'UIT', year: 1, created_at: '2026-11-22T08:00:00Z' },
];

const GROUPS = [
  { id: G_SE347, type: 'course', code: 'SE347', name: 'Công nghệ Web', description: null, created_at: '2026-11-18T08:00:00Z' },
  { id: G_IT001, type: 'course', code: 'IT001', name: 'Nhập môn lập trình', description: null, created_at: '2026-11-18T08:00:00Z' },
];

const MEMBERS = [
  { group_id: G_SE347, user_id: STUDENT, status: 'approved', role: 'manager' },
  { group_id: G_SE347, user_id: STUDENT2, status: 'approved', role: 'member' },
  { group_id: G_SE347, user_id: OUTSIDER, status: 'pending', role: 'member' },
  { group_id: G_IT001, user_id: STUDENT, status: 'approved', role: 'member' },
];

const DOCUMENTS = [
  { id: D1, title: 'Slide SE347', file_type: 'pdf', file_size: 1234, download_count: 7, created_at: '2026-12-01T08:00:00Z', uploader_id: STUDENT, group_id: G_SE347 },
];

const POSTS = [
  { id: P1, author_id: STUDENT, group_id: null, content: 'Xin chào UniSync', image_urls: [], created_at: '2026-12-02T08:00:00Z' },
];

const C1 = randomUUID();
const R_DOC_1 = randomUUID();
const R_DOC_2 = randomUUID();
const R_COMMENT = randomUUID();
const R_GONE = randomUUID();

const COMMENTS = [{ id: C1, post_id: P1, author_id: STUDENT2, content: 'Bình luận xấu' }];

const report = (id, target_type, target_id, reporter_id, extra = {}) => ({
  id, target_type, target_id, reporter_id, reason: 'spam', detail: null, status: 'pending',
  resolved_by: null, resolved_at: null, created_at: '2026-12-03T08:00:00Z', ...extra,
});

const REPORTS = [
  report(R_DOC_1, 'document', D1, STUDENT2),
  report(R_DOC_2, 'document', D1, OUTSIDER),
  report(R_COMMENT, 'comment', C1, STUDENT),
  report(R_GONE, 'post', randomUUID(), STUDENT, { status: 'dismissed', resolved_by: ADMIN }),
];

/**
 * Supabase giả: builder chuỗi `select/ilike/or/in/eq/order/range/maybeSingle/single/update/upsert`,
 * đủ cho các truy vấn của router quản trị. Dữ liệu sửa đổi được giữ trong mảng để kiểm tra.
 */
function fakeSupabase() {
  const tables = {
    profiles: PROFILES.map((p) => ({ ...p })),
    groups: GROUPS.map((g) => ({ ...g })),
    group_members: MEMBERS.map((m) => ({ ...m })),
    documents: DOCUMENTS.map((d) => ({ ...d })),
    posts: POSTS.map((p) => ({ ...p })),
    comments: COMMENTS.map((c) => ({ ...c })),
    reports: REPORTS.map((x) => ({ ...x })),
  };

  const filter = (rows, ctx) => {
    let out = rows;
    for (const { col, val } of ctx.eqs ?? []) out = out.filter((row) => row[col] === val);
    if (ctx.in) out = out.filter((row) => ctx.in.ids.includes(row[ctx.in.col]));
    if (ctx.ilike) {
      const needle = ctx.ilike.pattern.replaceAll('%', '').toLowerCase();
      out = out.filter((row) => String(row[ctx.ilike.col] ?? '').toLowerCase().includes(needle));
    }
    if (ctx.or) {
      const pairs = ctx.or.split(',').map((part) => {
        const [col, , pattern] = part.split('.');
        return { col, needle: pattern.replaceAll('%', '').toLowerCase() };
      });
      out = out.filter((row) => pairs.some(({ col, needle }) => String(row[col] ?? '').toLowerCase().includes(needle)));
    }
    return out;
  };

  const make = (table) => {
    const ctx = {};
    const rows = () => tables[table] ?? [];
    const result = () => {
      let out = filter(rows(), ctx);
      if (ctx.update) out.forEach((row) => Object.assign(row, ctx.update));
      const total = out.length;
      if (ctx.range) out = out.slice(ctx.range[0], ctx.range[1] + 1);
      return { data: out.map((row) => ({ ...row })), error: null, count: total };
    };
    const one = () => {
      if (ctx.update) {
        const [row] = filter(rows(), ctx);
        if (!row) return { data: null, error: { message: 'not found' } };
        Object.assign(row, ctx.update);
        return { data: { ...row }, error: null };
      }
      if (ctx.upsert) {
        const key = { group_id: ctx.key.group_id, user_id: ctx.key.user_id };
        const row = rows().find((x) => x.group_id === key.group_id && x.user_id === key.user_id);
        if (row) Object.assign(row, ctx.upsert);
        else rows().push({ ...ctx.upsert });
        return { data: { ...ctx.upsert }, error: null };
      }
      const [row] = filter(rows(), ctx);
      return { data: row ? { ...row } : null, error: null };
    };

    const api = {
      select: () => api,
      eq: (col, val) => { (ctx.eqs ??= []).push({ col, val }); return api; },
      in: (col, ids) => { ctx.in = { col, ids }; return api; },
      ilike: (col, pattern) => { ctx.ilike = { col, pattern }; return api; },
      or: (expr) => { ctx.or = expr; return api; },
      order: () => api,
      range: (from, to) => { ctx.range = [from, to]; return api; },
      update: (payload) => { ctx.update = payload; return api; },
      upsert: (row) => { ctx.upsert = row; ctx.key = row; return api; },
      maybeSingle: async () => one(),
      single: async () => one(),
      then: (resolve, reject) => Promise.resolve(result()).then(resolve, reject),
    };
    return api;
  };

  return {
    from: (table) => make(table),
    auth: {
      admin: {
        listUsers: async () => ({
          data: {
            users: [
              { id: ADMIN, email: 'quantri@uit.edu.vn' },
              { id: OTHER_ADMIN, email: 'quantri2@uit.edu.vn' },
              { id: STUDENT, email: 'a@uit.edu.vn' },
            ],
          },
          error: null,
        }),
      },
    },
    tables,
  };
}

/** App thử: gắn req.user/req.profile như requireAuth rồi tới router quản trị. */
function buildApp(profile) {
  const sb = fakeSupabase();
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    req.user = { id: profile.id, email: `${profile.role}@uit.edu.vn` };
    req.profile = profile;
    next();
  });
  app.use('/admin', requireRole('admin'), createAdminRouter({ db: () => sb }));
  app.use(errorHandler);
  return { app, sb };
}

const admin = { id: ADMIN, role: 'admin', is_locked: false };
const student = { id: STUDENT, role: 'student', is_locked: false };

describe('FR-ADM-01: chỉ quản trị viên vào được', () => {
  test('sinh viên nhận 403 ở mọi endpoint quản trị', async (t) => {
    const { app } = buildApp(student);
    const server = app.listen(0, '127.0.0.1');
    await new Promise((r) => server.once('listening', r));
    t.after(() => server.close());
    const base = `http://127.0.0.1:${server.address().port}/admin`;

    for (const path of ['/users', '/groups', '/documents', '/posts', '/reports']) {
      const res = await fetch(base + path);
      assert.equal(res.status, 403, `${path} phải 403 với sinh viên`);
      assert.deepEqual(await res.json(), { error: 'Không có quyền thực hiện' });
    }
    const patch = await fetch(`${base}/users/${STUDENT}/lock`, {
      method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ is_locked: true }),
    });
    assert.equal(patch.status, 403);
    const handle = await fetch(`${base}/reports/${randomUUID()}`, {
      method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ status: 'dismissed' }),
    });
    assert.equal(handle.status, 403);
  });
});

describe('FR-ADM-01: danh sách người dùng', () => {
  let server;
  let base;
  let sb;
  before(async () => {
    const built = buildApp(admin);
    sb = built.sb;
    server = built.app.listen(0, '127.0.0.1');
    await new Promise((r) => server.once('listening', r));
    base = `http://127.0.0.1:${server.address().port}/admin`;
  });
  after(() => server.close());

  test('trả trang kết quả + email từ Auth', async () => {
    const res = await fetch(`${base}/users?limit=2`);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.items.length, 2);
    assert.equal(body.total, 5);
    assert.equal(body.has_more, true);
    assert.equal(body.limit, 2);
    const adminRow = body.items.find((u) => u.id === ADMIN);
    assert.equal(adminRow.email, 'quantri@uit.edu.vn');
    assert.equal(adminRow.role, 'admin');
  });

  test('tìm theo họ tên và phân trang', async () => {
    const res = await fetch(`${base}/users?q=văn a`);
    const body = await res.json();
    assert.equal(body.items.length, 1);
    assert.equal(body.items[0].id, STUDENT);
    assert.equal(body.has_more, false);
  });

  test('q quá dài và limit vượt hạn mức bị 400', async () => {
    assert.equal((await fetch(`${base}/users?q=${'a'.repeat(201)}`)).status, 400);
    assert.equal((await fetch(`${base}/users?limit=51`)).status, 400);
    assert.equal((await fetch(`${base}/users?page=0`)).status, 400);
  });

  test('khóa rồi mở khóa tài khoản sinh viên', async () => {
    const lock = await fetch(`${base}/users/${STUDENT}/lock`, {
      method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ is_locked: true }),
    });
    assert.equal(lock.status, 200);
    assert.equal((await lock.json()).is_locked, true);
    assert.equal(sb.tables.profiles.find((p) => p.id === STUDENT).is_locked, true);

    const unlock = await fetch(`${base}/users/${STUDENT}/lock`, {
      method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ is_locked: false }),
    });
    assert.equal(unlock.status, 200);
    assert.equal(sb.tables.profiles.find((p) => p.id === STUDENT).is_locked, false);
  });

  test('không tự khóa mình, không khóa quản trị viên khác, không khóa người không tồn tại', async () => {
    const self = await fetch(`${base}/users/${ADMIN}/lock`, {
      method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ is_locked: true }),
    });
    assert.equal(self.status, 400);
    assert.match((await self.json()).error, /tự khóa/);

    const other = await fetch(`${base}/users/${OTHER_ADMIN}/lock`, {
      method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ is_locked: true }),
    });
    assert.equal(other.status, 400);

    const missing = await fetch(`${base}/users/${randomUUID()}/lock`, {
      method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ is_locked: true }),
    });
    assert.equal(missing.status, 404);
  });

  test('payload khóa sai kiểu hoặc có trường lạ bị 400', async () => {
    for (const body of [{ is_locked: 'yes' }, { is_locked: true, role: 'admin' }, {}]) {
      const res = await fetch(`${base}/users/${STUDENT}/lock`, {
        method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
      });
      assert.equal(res.status, 400, JSON.stringify(body));
    }
  });
});

describe('FR-ADM-01/03: nhóm và quyền quản lý nhóm', () => {
  let server;
  let base;
  let sb;
  before(async () => {
    const built = buildApp(admin);
    sb = built.sb;
    server = built.app.listen(0, '127.0.0.1');
    await new Promise((r) => server.once('listening', r));
    base = `http://127.0.0.1:${server.address().port}/admin`;
  });
  after(() => server.close());

  test('danh sách nhóm kèm số thành viên, số chờ duyệt và quản lý', async () => {
    const res = await fetch(`${base}/groups`);
    const body = await res.json();
    assert.equal(body.total, 2);
    const se347 = body.items.find((g) => g.id === G_SE347);
    assert.equal(se347.member_count, 2);
    assert.equal(se347.pending_count, 1);
    assert.deepEqual(se347.managers, [{ id: STUDENT, full_name: 'Nguyễn Văn A' }]);
    const it001 = body.items.find((g) => g.id === G_IT001);
    assert.equal(it001.managers.length, 0);
  });

  test('tìm nhóm theo tên hoặc mã', async () => {
    const byName = await (await fetch(`${base}/groups?q=web`)).json();
    assert.equal(byName.items.length, 1);
    assert.equal(byName.items[0].id, G_SE347);
    const byCode = await (await fetch(`${base}/groups?q=IT001`)).json();
    assert.equal(byCode.items[0].id, G_IT001);
  });

  test('gán quyền quản lý cho thành viên đã duyệt', async () => {
    const res = await fetch(`${base}/groups/${G_SE347}/managers/${STUDENT2}`, {
      method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ role: 'manager' }),
    });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.role, 'manager');
    assert.equal(body.user.full_name, 'Trần Thị B');

    const row = sb.tables.group_members.find((m) => m.group_id === G_SE347 && m.user_id === STUDENT2);
    assert.equal(row.role, 'manager');
    assert.equal(row.status, 'approved');
  });

  test('gán quyền quản lý cho người chưa là thành viên: tạo membership đã duyệt', async () => {
    const res = await fetch(`${base}/groups/${G_IT001}/managers/${OUTSIDER}`, {
      method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ role: 'manager' }),
    });
    assert.equal(res.status, 200);
    const row = sb.tables.group_members.find((m) => m.group_id === G_IT001 && m.user_id === OUTSIDER);
    assert.deepEqual({ status: row.status, role: row.role }, { status: 'approved', role: 'manager' });
  });

  test('gỡ quyền quản lý: thành viên thường, vẫn ở trạng thái đã duyệt', async () => {
    const res = await fetch(`${base}/groups/${G_SE347}/managers/${STUDENT}`, {
      method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ role: 'member' }),
    });
    assert.equal(res.status, 200);
    const row = sb.tables.group_members.find((m) => m.group_id === G_SE347 && m.user_id === STUDENT);
    assert.deepEqual({ status: row.status, role: row.role }, { status: 'approved', role: 'member' });
  });

  test('nhóm hoặc người dùng không tồn tại trả 404, vai trò sai trả 400', async () => {
    const noGroup = await fetch(`${base}/groups/${randomUUID()}/managers/${STUDENT}`, {
      method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ role: 'manager' }),
    });
    assert.equal(noGroup.status, 404);

    const noUser = await fetch(`${base}/groups/${G_SE347}/managers/${randomUUID()}`, {
      method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ role: 'manager' }),
    });
    assert.equal(noUser.status, 404);

    const badRole = await fetch(`${base}/groups/${G_SE347}/managers/${STUDENT}`, {
      method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ role: 'admin' }),
    });
    assert.equal(badRole.status, 400);
  });
});

describe('FR-ADM-01: tài liệu và bài đăng', () => {
  let server;
  let base;
  before(async () => {
    const { app } = buildApp(admin);
    server = app.listen(0, '127.0.0.1');
    await new Promise((r) => server.once('listening', r));
    base = `http://127.0.0.1:${server.address().port}/admin`;
  });
  after(() => server.close());

  test('tài liệu kèm tên người tải lên và tên nhóm', async () => {
    const body = await (await fetch(`${base}/documents`)).json();
    assert.equal(body.items.length, 1);
    assert.equal(body.items[0].uploader.full_name, 'Nguyễn Văn A');
    assert.equal(body.items[0].group.name, 'Công nghệ Web');
    assert.equal(body.items[0].download_count, 7);
  });

  test('bài đăng kèm tên tác giả; tìm theo nội dung', async () => {
    const body = await (await fetch(`${base}/posts`)).json();
    assert.equal(body.items[0].author.full_name, 'Nguyễn Văn A');
    assert.equal(body.items[0].group, null);

    const found = await (await fetch(`${base}/posts?q=xin chào`)).json();
    assert.equal(found.items.length, 1);
    const none = await (await fetch(`${base}/posts?q=không có gì`)).json();
    assert.equal(none.items.length, 0);
    assert.equal(none.has_more, false);
  });
});

describe('FR-ADM-04: hàng đợi báo cáo', () => {
  let server;
  let base;
  let sb;
  before(async () => {
    const built = buildApp(admin);
    sb = built.sb;
    server = built.app.listen(0, '127.0.0.1');
    await new Promise((r) => server.once('listening', r));
    base = `http://127.0.0.1:${server.address().port}/admin`;
  });
  after(() => server.close());

  const handle = (id, body) => fetch(`${base}/reports/${id}`, {
    method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
  });

  test('mặc định liệt kê báo cáo đang chờ kèm nội dung bị báo cáo', async () => {
    const body = await (await fetch(`${base}/reports`)).json();
    assert.equal(body.total, 3);
    const doc = body.items.find((x) => x.id === R_DOC_1);
    assert.equal(doc.target.label, 'Slide SE347');
    assert.equal(doc.target.author.full_name, 'Nguyễn Văn A');
    assert.equal(doc.reporter.full_name, 'Trần Thị B');
    const comment = body.items.find((x) => x.id === R_COMMENT);
    assert.equal(comment.target.label, 'Bình luận xấu');
    assert.equal(comment.target.post_id, P1);
  });

  test('nội dung đã bị xóa thì target = null; lọc theo trạng thái', async () => {
    const body = await (await fetch(`${base}/reports?status=dismissed`)).json();
    assert.equal(body.items.length, 1);
    assert.equal(body.items[0].target, null);
    assert.equal(body.items[0].resolved_by.full_name, 'Quản Trị Viên');
    assert.equal((await fetch(`${base}/reports?status=abc`)).status, 400);
  });

  test('xử lý một báo cáo đóng mọi báo cáo đang chờ của cùng nội dung', async () => {
    const res = await handle(R_DOC_1, { status: 'resolved' });
    assert.equal(res.status, 200);
    assert.deepEqual((await res.json()).closed_ids.sort(), [R_DOC_1, R_DOC_2].sort());
    for (const id of [R_DOC_1, R_DOC_2]) {
      const row = sb.tables.reports.find((x) => x.id === id);
      assert.equal(row.status, 'resolved');
      assert.equal(row.resolved_by, ADMIN);
      assert.ok(row.resolved_at);
    }
    assert.equal(sb.tables.reports.find((x) => x.id === R_COMMENT).status, 'pending');
  });

  test('đã xử lý bị 409, không tồn tại bị 404, trạng thái sai bị 400', async () => {
    assert.equal((await handle(R_GONE, { status: 'resolved' })).status, 409);
    assert.equal((await handle(randomUUID(), { status: 'resolved' })).status, 404);
    assert.equal((await handle(R_COMMENT, { status: 'pending' })).status, 400);
    assert.equal((await handle(R_COMMENT, { status: 'resolved', reason: 'spam' })).status, 400);
  });
});
