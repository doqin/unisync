// Kiểm thử API nhóm và thành viên (FR-GRP-01..03) với dữ liệu giả, không cần CSDL thật.
import test, { after, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import express from 'express';
import { createGroupsRouter } from '../src/routes/groups.js';
import { errorHandler } from '../src/middleware/error.js';

const STUDENT = randomUUID();
const MANAGER = randomUUID();
const ADMIN = randomUUID();
const PENDING_MGR = randomUUID();
const OTHER_STUDENT = randomUUID();

const G_SE347 = randomUUID();
const G_IT001 = randomUUID();
const G_MAJ_SE = randomUUID();

const OTHER_AVATAR_PATH = `avatars/${OTHER_STUDENT}/${randomUUID()}.png`;

/** Supabase giả hỗ trợ `select`, `eq`, `in`, `order`, `insert`, `update`, `maybeSingle`, `single`. */
function fakeSupabase() {
  const tables = {
    profiles: [
      { id: STUDENT, full_name: 'Nguyễn Văn A', avatar_url: null, major: 'KTPM', school: 'UIT', year: 3, role: 'student' },
      { id: MANAGER, full_name: 'Trần Quản Lý', avatar_url: null, major: 'KTPM', school: 'UIT', year: 4, role: 'student' },
      { id: ADMIN, full_name: 'Quản Trị Viên', avatar_url: null, major: 'KTPM', school: 'UIT', year: 4, role: 'admin' },
      { id: PENDING_MGR, full_name: 'Lê Chờ Duyệt', avatar_url: 'invalid/path.png', major: 'KHMT', school: 'UIT', year: 2, role: 'student' },
      { id: OTHER_STUDENT, full_name: 'Phạm Thị B', avatar_url: OTHER_AVATAR_PATH, major: 'HTTT', school: 'UIT', year: 3, role: 'student' },
    ],
    groups: [
      {
        id: G_SE347,
        type: 'course',
        code: 'SE347',
        name: 'Công nghệ Web và ứng dụng',
        description: 'Nhóm học phần Công nghệ Web và ứng dụng',
        created_at: '2026-11-18T08:00:00.000Z',
      },
      {
        id: G_IT001,
        type: 'course',
        code: 'IT001',
        name: 'Nhập môn lập trình',
        description: 'Cơ sở lập trình C++ cho sinh viên năm nhất',
        created_at: '2026-11-18T08:00:00.000Z',
      },
      {
        id: G_MAJ_SE,
        type: 'major',
        code: 'MAJ-SE',
        name: 'Kỹ thuật phần mềm',
        description: 'Nhóm ngành Kỹ thuật phần mềm UIT',
        created_at: '2026-11-18T08:00:00.000Z',
      },
    ],
    group_members: [
      {
        group_id: G_SE347,
        user_id: MANAGER,
        status: 'approved',
        role: 'manager',
        joined_at: '2026-11-18T08:05:00.000Z',
      },
      {
        group_id: G_SE347,
        user_id: OTHER_STUDENT,
        status: 'pending',
        role: 'member',
        joined_at: '2026-11-18T09:00:00.000Z',
      },
      {
        group_id: G_IT001,
        user_id: STUDENT,
        status: 'approved',
        role: 'member',
        joined_at: '2026-11-18T08:10:00.000Z',
      },
      {
        group_id: G_MAJ_SE,
        user_id: STUDENT,
        status: 'rejected',
        role: 'member',
        joined_at: '2026-11-18T08:15:00.000Z',
      },
      {
        group_id: G_SE347,
        user_id: PENDING_MGR,
        status: 'pending',
        role: 'manager',
        joined_at: '2026-11-18T09:30:00.000Z',
      },
    ],
    posts: [
      {
        id: '10000000-0000-4000-8000-000000000001',
        author_id: MANAGER,
        group_id: G_SE347,
        content: 'Chào mừng các bạn đến với nhóm SE347',
        image_urls: [],
        created_at: '2026-11-19T08:00:00.000Z',
      },
      {
        id: '10000000-0000-4000-8000-000000000002',
        author_id: STUDENT,
        group_id: G_IT001,
        content: 'Chia sẻ đề cương ôn tập IT001',
        image_urls: [],
        created_at: '2026-11-19T09:00:00.000Z',
      },
      {
        id: '10000000-0000-4000-8000-000000000003',
        author_id: STUDENT,
        group_id: G_IT001,
        content: 'Hỏi bài tập con trỏ tuần 5',
        image_urls: [],
        created_at: '2026-11-19T10:00:00.000Z',
      },
    ],
    comments: [],
    likes: [],
    teamup_posts: [
      {
        id: '20000000-0000-4000-8000-000000000001',
        group_id: G_SE347,
        author_id: MANAGER,
        title: 'Tìm 2 bạn làm đồ án React + Express',
        description: 'Cần bạn phụ trách frontend và test',
        roles_needed: ['Frontend', 'Tester'],
        slots: 2,
        deadline: '2026-12-05T00:00:00.000Z',
        status: 'open',
        created_at: '2026-11-19T11:00:00.000Z',
      },
    ],
  };

  const from = (table) => {
    const filters = [];
    const orders = [];
    let selectOpts = null;
    let rangeBounds = null;
    let limitCount = null;
    let mode = 'select';
    let payload = null;

    let queryError = null;

    const matchRows = () =>
      tables[table].filter((r) => filters.every((fn) => fn(r)));

    const execute = () => {
      if (queryError) return { data: null, count: null, error: queryError };
      if (mode === 'insert') {
        if (
          table === 'group_members' &&
          tables.group_members.some(
            (m) => m.group_id === payload.group_id && m.user_id === payload.user_id,
          )
        ) {
          return { data: null, error: { code: '23505', message: 'duplicate key' } };
        }
        const defaults =
          table === 'group_members'
            ? { status: 'pending', role: 'member', joined_at: new Date().toISOString() }
            : table === 'posts'
              ? { id: randomUUID(), image_urls: [], created_at: new Date().toISOString() }
              : { id: randomUUID(), created_at: new Date().toISOString() };
        const row = { ...defaults, ...payload };
        tables[table].push(row);
        return { data: [{ ...row }], error: null };
      }

      if (mode === 'update') {
        const matched = matchRows();
        const updated = matched.map((r) => Object.assign(r, payload));
        return { data: updated.map((r) => ({ ...r })), error: null };
      }

      if (mode === 'delete') {
        const keep = [];
        const deleted = [];
        for (const r of tables[table]) {
          if (filters.every((fn) => fn(r))) deleted.push({ ...r });
          else keep.push(r);
        }
        tables[table] = keep;
        return { data: deleted, error: null };
      }

      let rows = matchRows().map((r) => ({ ...r }));
      if (orders.length > 0) {
        rows.sort((a, b) => {
          for (const { col, ascending } of orders) {
            const cmp = String(a[col] ?? '').localeCompare(String(b[col] ?? ''), 'vi');
            if (cmp !== 0) return ascending ? cmp : -cmp;
          }
          return 0;
        });
      }
      const total = rows.length;
      const countVal = selectOpts?.count === 'exact' ? total : null;
      if (selectOpts?.head) {
        return { data: null, count: countVal, error: null };
      }
      if (rangeBounds) {
        rows = rows.slice(rangeBounds[0], rangeBounds[1] + 1);
      } else {
        // Mô phỏng giới hạn 1000 dòng mặc định của PostgREST khi không truyền .range().
        rows = rows.slice(0, 1000);
      }
      if (limitCount !== null) rows = rows.slice(0, limitCount);
      return { data: rows, count: countVal, error: null };
    };

    const q = {
      select: (_cols, opts) => {
        selectOpts = opts ?? null;
        return q;
      },
      eq: (k, v) => {
        filters.push((r) => r[k] === v);
        return q;
      },
      lt: (k, v) => {
        filters.push((r) => String(r[k] ?? '') < String(v));
        return q;
      },
      or: (expr) => {
        const m = /^created_at\.lt\.([^,]+),and\(created_at\.eq\.([^,]+),id\.lt\.([^)]+)\)$/.exec(expr);
        if (m) {
          const [, tsLt, tsEq, idLt] = m;
          filters.push((r) => {
            const c = Date.parse(r.created_at);
            return c < Date.parse(tsLt) || (c === Date.parse(tsEq) && String(r.id) < String(idLt));
          });
        }
        return q;
      },
      in: (k, vals) => {
        if (vals.length > 100) queryError = { message: 'Bad Request' };
        filters.push((r) => vals.includes(r[k]));
        return q;
      },
      order: (col, opts) => {
        orders.push({ col, ascending: opts?.ascending !== false });
        return q;
      },
      range: (fromIdx, toIdx) => {
        rangeBounds = [fromIdx, toIdx];
        return q;
      },
      limit: (n) => {
        limitCount = n;
        return q;
      },
      insert: (row) => {
        mode = 'insert';
        payload = row;
        return q;
      },
      update: (patch) => {
        mode = 'update';
        payload = patch;
        return q;
      },
      delete: () => {
        mode = 'delete';
        return q;
      },
      maybeSingle: async () => {
        const res = execute();
        return { data: res.data?.[0] ?? null, error: res.error };
      },
      single: async () => {
        const res = execute();
        if (res.error) return { data: null, error: res.error };
        if (!res.data?.length) return { data: null, error: { message: 'No rows' } };
        return { data: res.data[0], error: null };
      },
      then: (resolve, reject) => Promise.resolve(execute()).then(resolve, reject),
    };
    return q;
  };

  const storage = {
    from: () => ({
      createSignedUrls: async (paths) => ({
        data: paths.map((p) => ({ path: p, signedUrl: `https://sb.test/sign/${p}` })),
        error: null,
      }),
    }),
  };

  function rpc(name, params) {
    assert.equal(name, 'list_teamups');
    return { data: tables.teamup_posts.filter((t) => t.group_id === params.p_group) };
  }
  return { tables, from, storage, rpc };
}

let sb, server, base, currentActor;

const ACTORS = {
  student: { id: STUDENT, role: 'student' },
  manager: { id: MANAGER, role: 'student' },
  admin: { id: ADMIN, role: 'admin' },
  pendingMgr: { id: PENDING_MGR, role: 'student' },
  other: { id: OTHER_STUDENT, role: 'student' },
};

before(async () => {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    req.user = { id: currentActor.id };
    req.profile = { id: currentActor.id, role: currentActor.role };
    next();
  });
  app.use('/api/groups', createGroupsRouter({ db: () => sb }));
  app.use(errorHandler);
  await new Promise((resolve) => {
    server = app.listen(0, resolve);
  });
  base = `http://127.0.0.1:${server.address().port}/api/groups`;
});

after(() => server.close());

beforeEach(() => {
  sb = fakeSupabase();
  currentActor = ACTORS.student;
});

async function reqJson(method, path, body) {
  const res = await fetch(`${base}${path}`, {
    method,
    headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, body: await res.json().catch(() => null) };
}

// ───── FR-GRP-01: Danh sách nhóm & chi tiết nhóm ─────

test('GET /api/groups: trả danh sách nhóm sắp xếp theo tên kèm my_status/my_role', async () => {
  const { status, body } = await reqJson('GET', '');
  assert.equal(status, 200);
  assert.equal(body.items.length, 3);
  assert.deepEqual(
    body.items.map((g) => g.code),
    ['SE347', 'MAJ-SE', 'IT001'],
  );

  const byCode = Object.fromEntries(body.items.map((g) => [g.code, g]));
  assert.equal(byCode.SE347.my_status, null);
  assert.equal(byCode.SE347.my_role, null);
  assert.equal(byCode.SE347.member_count, 1);
  assert.equal(byCode.SE347.can_manage, false);
  assert.equal(byCode.IT001.my_status, 'approved');
  assert.equal(byCode.IT001.my_role, 'member');
  assert.equal(byCode.IT001.member_count, 1);
  assert.equal(byCode.IT001.can_manage, false);
  assert.equal(byCode['MAJ-SE'].my_status, 'rejected');
  assert.equal(byCode['MAJ-SE'].member_count, 0);

  currentActor = ACTORS.manager;
  const mgrRes = await reqJson('GET', '');
  const mgrByCode = Object.fromEntries(mgrRes.body.items.map((g) => [g.code, g]));
  assert.equal(mgrByCode.SE347.can_manage, true);
  assert.equal(mgrByCode.IT001.can_manage, false);
});

test('GET /api/groups: lọc theo type=course và type=major', async () => {
  const courses = await reqJson('GET', '?type=course');
  assert.equal(courses.status, 200);
  assert.deepEqual(
    courses.body.items.map((g) => g.code),
    ['SE347', 'IT001'],
  );

  const majors = await reqJson('GET', '?type=major');
  assert.equal(majors.status, 200);
  assert.deepEqual(
    majors.body.items.map((g) => g.code),
    ['MAJ-SE'],
  );
});

test('GET /api/groups: tìm kiếm theo mã, tên và mô tả không dấu tiếng Việt', async () => {
  const byName = await reqJson('GET', '?q=cong+nghe+web');
  assert.equal(byName.status, 200);
  assert.deepEqual(byName.body.items.map((g) => g.code), ['SE347']);

  const byCode = await reqJson('GET', '?q=maj-se');
  assert.equal(byCode.status, 200);
  assert.deepEqual(byCode.body.items.map((g) => g.code), ['MAJ-SE']);

  const byDesc = await reqJson('GET', '?q=sinh+vien+nam+nhat');
  assert.equal(byDesc.status, 200);
  assert.deepEqual(byDesc.body.items.map((g) => g.code), ['IT001']);
});

test('GET /api/groups: xử lý tốt khi có hàng trăm nhóm (không gửi .in() quá dài gây Bad Request)', async () => {
  for (let i = 0; i < 150; i += 1) {
    sb.tables.groups.push({
      id: randomUUID(),
      type: 'course',
      code: `CS${100 + i}`,
      name: `Học phần mẫu ${i}`,
      description: 'Mô tả học phần',
      created_at: '2026-11-18T08:00:00.000Z',
    });
  }
  const { status, body } = await reqJson('GET', '');
  assert.equal(status, 200);
  assert.equal(body.items.length, 153);
  const se347 = body.items.find((g) => g.code === 'SE347');
  assert.equal(se347.member_count, 1);
});

test('GET /api/groups: đếm chính xác member_count khi vượt quá giới hạn 1000 dòng của PostgREST', async () => {
  for (let i = 0; i < 1055; i += 1) {
    sb.tables.group_members.push({
      group_id: i % 2 === 0 ? G_SE347 : G_IT001,
      user_id: randomUUID(),
      status: 'approved',
      role: 'member',
      joined_at: '2026-11-18T10:00:00.000Z',
    });
  }
  const { status, body } = await reqJson('GET', '');
  assert.equal(status, 200);
  const byCode = Object.fromEntries(body.items.map((g) => [g.code, g]));
  assert.equal(byCode.SE347.member_count, 1 + 528);
  assert.equal(byCode.IT001.member_count, 1 + 527);
});

test('GET /api/groups: lọc ?mine=1 chỉ trả nhóm đã tham gia hoặc đang chờ duyệt', async () => {
  const mineStudent = await reqJson('GET', '?mine=1');
  assert.equal(mineStudent.status, 200);
  assert.deepEqual(
    mineStudent.body.items.map((g) => g.code),
    ['IT001'],
  );

  currentActor = ACTORS.other;
  const mineOther = await reqJson('GET', '?mine=true');
  assert.equal(mineOther.status, 200);
  assert.deepEqual(
    mineOther.body.items.map((g) => g.code),
    ['SE347'],
  );
});

test('GET /api/groups: từ chối type không hợp lệ (400)', async () => {
  const { status } = await reqJson('GET', '?type=club');
  assert.equal(status, 400);
});

test('GET /api/groups/:id: trả chi tiết nhóm, member_count, pending_count theo quyền, 404/400', async () => {
  const ok = await reqJson('GET', `/${G_IT001}`);
  assert.equal(ok.status, 200);
  assert.equal(ok.body.code, 'IT001');
  assert.equal(ok.body.member_count, 1);
  assert.equal(ok.body.my_status, 'approved');
  assert.equal(ok.body.my_role, 'member');
  assert.equal(ok.body.can_access, true);
  assert.equal(ok.body.can_manage, false);
  assert.equal(ok.body.pending_count, undefined);

  const outside = await reqJson('GET', `/${G_SE347}`);
  assert.equal(outside.status, 200);
  assert.equal(outside.body.can_access, false);
  assert.equal(outside.body.can_manage, false);
  assert.equal(outside.body.pending_count, undefined);

  currentActor = ACTORS.manager;
  const mgr = await reqJson('GET', `/${G_SE347}`);
  assert.equal(mgr.status, 200);
  assert.equal(mgr.body.member_count, 1);
  assert.equal(mgr.body.can_access, true);
  assert.equal(mgr.body.can_manage, true);
  assert.equal(mgr.body.pending_count, 2);

  currentActor = ACTORS.admin;
  const adm = await reqJson('GET', `/${G_SE347}`);
  assert.equal(adm.status, 200);
  assert.equal(adm.body.can_access, true);
  assert.equal(adm.body.can_manage, true);
  assert.equal(adm.body.pending_count, 2);

  assert.equal((await reqJson('GET', `/${randomUUID()}`)).status, 404);
  assert.equal((await reqJson('GET', '/khong-hop-le')).status, 400);
});

// ───── FR-GRP-02: Gửi yêu cầu tham gia nhóm ─────

test('POST /api/groups/:id/join: tạo yêu cầu pending (201) và chặn gửi trùng (409)', async () => {
  const first = await reqJson('POST', `/${G_SE347}/join`);
  assert.equal(first.status, 201);
  assert.equal(first.body.group_id, G_SE347);
  assert.equal(first.body.user_id, STUDENT);
  assert.equal(first.body.status, 'pending');
  assert.equal(first.body.role, 'member');

  const dupPending = await reqJson('POST', `/${G_SE347}/requests`);
  assert.equal(dupPending.status, 409);

  const alreadyMember = await reqJson('POST', `/${G_IT001}/join`);
  assert.equal(alreadyMember.status, 409);
});

test('POST /api/groups/:id/join: cho phép gửi lại khi trước đó bị rejected (200) và 404 khi nhóm không tồn tại', async () => {
  const retry = await reqJson('POST', `/${G_MAJ_SE}/join`);
  assert.equal(retry.status, 200);
  assert.equal(retry.body.status, 'pending');

  const missing = await reqJson('POST', `/${randomUUID()}/join`);
  assert.equal(missing.status, 404);
});

// ───── FR-GRP-03: Quản lý nhóm / Admin xem và duyệt yêu cầu ─────

test('GET /api/groups/:id/requests: Quản lý nhóm và Admin xem được kèm hồ sơ; lọc theo status', async () => {
  currentActor = ACTORS.manager;
  const pendingRes = await reqJson('GET', `/${G_SE347}/requests`);
  assert.equal(pendingRes.status, 200);
  assert.equal(pendingRes.body.items.length, 2);
  const firstItem = pendingRes.body.items.find((x) => x.user_id === OTHER_STUDENT);
  assert.equal(firstItem.status, 'pending');
  assert.equal(firstItem.user.full_name, 'Phạm Thị B');
  assert.equal(firstItem.user.avatar_url, `https://sb.test/sign/${OTHER_AVATAR_PATH}`);

  const invalidAvatarItem = pendingRes.body.items.find((x) => x.user_id === PENDING_MGR);
  assert.equal(invalidAvatarItem.user.avatar_url, null);

  currentActor = ACTORS.admin;
  const approvedRes = await reqJson('GET', `/${G_SE347}/requests?status=approved`);
  assert.equal(approvedRes.status, 200);
  assert.equal(approvedRes.body.items.length, 1);
  assert.equal(approvedRes.body.items[0].user_id, MANAGER);
});

test('GET /api/groups/:id/requests: chặn người ngoài nhóm, member thường và manager đang pending (403)', async () => {
  currentActor = ACTORS.student; // ngoài nhóm G_SE347
  assert.equal((await reqJson('GET', `/${G_SE347}/requests`)).status, 403);
  // member thường trong G_IT001
  assert.equal((await reqJson('GET', `/${G_IT001}/requests`)).status, 403);

  currentActor = ACTORS.pendingMgr; // role=manager nhưng status=pending
  assert.equal((await reqJson('GET', `/${G_SE347}/requests`)).status, 403);
});

test('PATCH /api/groups/:id/requests/:userId: Quản lý nhóm duyệt / từ chối và Admin duyệt qua alias', async () => {
  currentActor = ACTORS.manager;
  const approve = await reqJson('PATCH', `/${G_SE347}/requests/${OTHER_STUDENT}`, { status: 'approved' });
  assert.equal(approve.status, 200);
  assert.equal(approve.body.status, 'approved');

  const stored = sb.tables.group_members.find(
    (m) => m.group_id === G_SE347 && m.user_id === OTHER_STUDENT,
  );
  assert.equal(stored.status, 'approved');

  currentActor = ACTORS.admin;
  const reject = await reqJson('PATCH', `/${G_SE347}/members/${PENDING_MGR}`, { status: 'rejected' });
  assert.equal(reject.status, 200);
  assert.equal(reject.body.status, 'rejected');
});

test('PATCH /api/groups/:id/requests/:userId: kiểm tra quyền (403), không thấy yêu cầu (404) và status sai (400)', async () => {
  currentActor = ACTORS.student;
  assert.equal(
    (await reqJson('PATCH', `/${G_SE347}/requests/${OTHER_STUDENT}`, { status: 'approved' })).status,
    403,
  );

  currentActor = ACTORS.manager;
  assert.equal(
    (await reqJson('PATCH', `/${G_SE347}/requests/${STUDENT}`, { status: 'approved' })).status,
    404,
  );
  assert.equal(
    (await reqJson('PATCH', `/${G_SE347}/requests/${OTHER_STUDENT}`, { status: 'pending' })).status,
    400,
  );
});

test('PATCH /api/groups/:id/requests/:userId: chặn sửa thành viên đã approved (409), từ chối trùng (409) và cho phép duyệt lại rejected (200)', async () => {
  // Admin không thể từ chối quản lý đang active (approved) qua route duyệt yêu cầu
  currentActor = ACTORS.admin;
  const rejectActiveMgr = await reqJson('PATCH', `/${G_SE347}/requests/${MANAGER}`, { status: 'rejected' });
  assert.equal(rejectActiveMgr.status, 409);

  // Không thể duyệt lại thành viên đã approved (tránh ghi đè joined_at)
  const originalJoinedAt = sb.tables.group_members.find(
    (m) => m.group_id === G_IT001 && m.user_id === STUDENT,
  ).joined_at;
  const reapproveMember = await reqJson('PATCH', `/${G_IT001}/requests/${STUDENT}`, { status: 'approved' });
  assert.equal(reapproveMember.status, 409);
  const afterJoinedAt = sb.tables.group_members.find(
    (m) => m.group_id === G_IT001 && m.user_id === STUDENT,
  ).joined_at;
  assert.equal(afterJoinedAt, originalJoinedAt);

  // Từ chối yêu cầu đã rejected trước đó → 409; duyệt lại rejected → 200
  const dupReject = await reqJson('PATCH', `/${G_MAJ_SE}/requests/${STUDENT}`, { status: 'rejected' });
  assert.equal(dupReject.status, 409);

  const reApproveRejected = await reqJson('PATCH', `/${G_MAJ_SE}/requests/${STUDENT}`, { status: 'approved' });
  assert.equal(reApproveRejected.status, 200);
  assert.equal(reApproveRejected.body.status, 'approved');
});

// ───── FR-GRP-04, FR-GRP-05: Thành viên, bảng tin nhóm, đăng bài nhóm & team-up ─────

test('GET /api/groups/:id/members: thành viên đã duyệt & Admin xem được, manager xếp đầu; người ngoài bị chặn 403', async () => {
  // Thêm 1 thành viên duyệt trễ hơn MANAGER để kiểm tra sắp xếp manager lên trước.
  sb.tables.group_members.push({
    group_id: G_SE347,
    user_id: STUDENT,
    status: 'approved',
    role: 'member',
    joined_at: '2026-11-18T07:00:00.000Z',
  });

  const ok = await reqJson('GET', `/${G_SE347}/members`);
  assert.equal(ok.status, 200);
  assert.deepEqual(
    ok.body.items.map((m) => m.user_id),
    [MANAGER, STUDENT],
  );
  assert.equal(ok.body.items[0].role, 'manager');

  currentActor = ACTORS.other; // pending
  assert.equal((await reqJson('GET', `/${G_SE347}/members`)).status, 403);

  currentActor = ACTORS.student; // rejected ở MAJ-SE
  assert.equal((await reqJson('GET', `/${G_MAJ_SE}/members`)).status, 403);

  currentActor = ACTORS.admin;
  assert.equal((await reqJson('GET', `/${G_SE347}/members`)).status, 200);
  assert.equal((await reqJson('GET', `/${randomUUID()}/members`)).status, 404);
});

test('GET /api/groups/:id/members: nhiều quản lý và thành viên sắp xếp đúng thứ tự (quản lý trước, joined_at tăng dần)', async () => {
  const MGR_2 = randomUUID();
  const MEM_EARLY = randomUUID();
  const MEM_LATE = randomUUID();
  sb.tables.profiles.push(
    { id: MGR_2, full_name: 'Quản Lý Hai', avatar_url: null, major: 'KTPM', school: 'UIT', year: 4, role: 'student' },
    { id: MEM_EARLY, full_name: 'Thành Viên Sớm', avatar_url: null, major: 'KTPM', school: 'UIT', year: 2, role: 'student' },
    { id: MEM_LATE, full_name: 'Thành Viên Muộn', avatar_url: null, major: 'KTPM', school: 'UIT', year: 2, role: 'student' },
  );
  sb.tables.group_members.push(
    { group_id: G_SE347, user_id: MEM_LATE, status: 'approved', role: 'member', joined_at: '2026-11-18T11:00:00.000Z' },
    { group_id: G_SE347, user_id: MGR_2, status: 'approved', role: 'manager', joined_at: '2026-11-18T06:00:00.000Z' },
    { group_id: G_SE347, user_id: MEM_EARLY, status: 'approved', role: 'member', joined_at: '2026-11-18T05:00:00.000Z' },
  );

  currentActor = ACTORS.admin;
  const res = await reqJson('GET', `/${G_SE347}/members`);
  assert.equal(res.status, 200);
  assert.deepEqual(
    res.body.items.map((m) => m.user_id),
    [MGR_2, MANAGER, MEM_EARLY, MEM_LATE],
  );
});

test('GET /api/groups/:id/posts: chỉ thành viên đã duyệt / Admin xem được, phân trang cursor mới nhất trước', async () => {
  const page1 = await reqJson('GET', `/${G_IT001}/posts?limit=1`);
  assert.equal(page1.status, 200);
  assert.equal(page1.body.items.length, 1);
  assert.equal(page1.body.items[0].content, 'Hỏi bài tập con trỏ tuần 5');
  assert.equal(page1.body.has_more, true);
  assert.ok(page1.body.next_cursor);

  const page2 = await reqJson(
    'GET',
    `/${G_IT001}/posts?limit=1&cursor=${encodeURIComponent(page1.body.next_cursor)}`,
  );
  assert.equal(page2.status, 200);
  assert.equal(page2.body.items.length, 1);
  assert.equal(page2.body.items[0].content, 'Chia sẻ đề cương ôn tập IT001');
  assert.equal(page2.body.has_more, false);

  // Người ngoài / pending / rejected bị chặn 403
  assert.equal((await reqJson('GET', `/${G_SE347}/posts`)).status, 403);
  assert.equal((await reqJson('GET', `/${G_MAJ_SE}/posts`)).status, 403);
  currentActor = ACTORS.other;
  assert.equal((await reqJson('GET', `/${G_SE347}/posts`)).status, 403);

  currentActor = ACTORS.admin;
  const adm = await reqJson('GET', `/${G_SE347}/posts`);
  assert.equal(adm.status, 200);
  assert.equal(adm.body.items.length, 1);
});

test('GET /api/groups/:id/posts: phân trang 3 trang liên tiếp với limit=2 không trùng và không sót bài', async () => {
  sb.tables.posts.push(
    {
      id: '10000000-0000-4000-8000-000000000004',
      author_id: STUDENT,
      group_id: G_IT001,
      content: 'Bài 3',
      image_urls: [],
      created_at: '2026-11-19T11:00:00.000Z',
    },
    {
      id: '10000000-0000-4000-8000-000000000005',
      author_id: STUDENT,
      group_id: G_IT001,
      content: 'Bài 4',
      image_urls: [],
      created_at: '2026-11-19T12:00:00.000Z',
    },
    {
      id: '10000000-0000-4000-8000-000000000006',
      author_id: STUDENT,
      group_id: G_IT001,
      content: 'Bài 5',
      image_urls: [],
      created_at: '2026-11-19T13:00:00.000Z',
    },
  );

  const p1 = await reqJson('GET', `/${G_IT001}/posts?limit=2`);
  assert.equal(p1.status, 200);
  assert.equal(p1.body.items.length, 2);
  assert.equal(p1.body.has_more, true);
  assert.ok(p1.body.next_cursor);

  const p2 = await reqJson('GET', `/${G_IT001}/posts?limit=2&cursor=${encodeURIComponent(p1.body.next_cursor)}`);
  assert.equal(p2.status, 200);
  assert.equal(p2.body.items.length, 2);
  assert.equal(p2.body.has_more, true);
  assert.ok(p2.body.next_cursor);

  const p3 = await reqJson('GET', `/${G_IT001}/posts?limit=2&cursor=${encodeURIComponent(p2.body.next_cursor)}`);
  assert.equal(p3.status, 200);
  assert.equal(p3.body.items.length, 1);
  assert.equal(p3.body.has_more, false);
  assert.equal(p3.body.next_cursor, null);

  const allIds = [...p1.body.items, ...p2.body.items, ...p3.body.items].map((p) => p.id);
  assert.equal(allIds.length, 5);
  assert.equal(new Set(allIds).size, 5);
});

test('GET /api/groups/:id/teamups: thành viên đã duyệt & Admin xem được kèm tác giả; người ngoài bị 403', async () => {
  currentActor = ACTORS.manager;
  const ok = await reqJson('GET', `/${G_SE347}/teamups`);
  assert.equal(ok.status, 200);
  assert.equal(ok.body.items.length, 1);
  assert.equal(ok.body.items[0].title, 'Tìm 2 bạn làm đồ án React + Express');
  assert.equal(ok.body.items[0].author.full_name, 'Trần Quản Lý');

  currentActor = ACTORS.student;
  assert.equal((await reqJson('GET', `/${G_SE347}/teamups`)).status, 403);

  currentActor = ACTORS.admin;
  assert.equal((await reqJson('GET', `/${G_SE347}/teamups`)).status, 200);
});

// ───── FR-GRP-06: Rời nhóm & hủy yêu cầu tham gia ─────

test('DELETE /api/groups/:id/leave: thành viên đã duyệt rời nhóm (204), mất quyền xem bài và gọi lại bị 404', async () => {
  const left = await reqJson('DELETE', `/${G_IT001}/leave`);
  assert.equal(left.status, 204);

  assert.equal((await reqJson('GET', `/${G_IT001}/posts`)).status, 403);
  assert.equal((await reqJson('DELETE', `/${G_IT001}/leave`)).status, 404);
});

test('DELETE /api/groups/:id/membership: hủy yêu cầu đang pending (204), bị rejected trả 400, nhóm không có trả 404', async () => {
  currentActor = ACTORS.other; // pending ở G_SE347
  assert.equal((await reqJson('DELETE', `/${G_SE347}/membership`)).status, 204);

  currentActor = ACTORS.student; // rejected ở G_MAJ_SE
  assert.equal((await reqJson('DELETE', `/${G_MAJ_SE}/leave`)).status, 400);
  assert.equal((await reqJson('DELETE', `/${randomUUID()}/leave`)).status, 404);
});

test('DELETE /api/groups/:id/leave: chặn Quản lý nhóm duy nhất rời nhóm (409), cho phép khi có Quản lý khác hoặc là Admin (204)', async () => {
  currentActor = ACTORS.manager;
  const detailSingle = await reqJson('GET', `/${G_SE347}`);
  assert.equal(detailSingle.status, 200);
  assert.equal(detailSingle.body.manager_count, 1);

  const soleRes = await reqJson('DELETE', `/${G_SE347}/leave`);
  assert.equal(soleRes.status, 409);
  assert.ok(
    sb.tables.group_members.some((m) => m.group_id === G_SE347 && m.user_id === MANAGER),
  );

  // Admin hệ thống vẫn có thể rời nếu là quản lý duy nhất của một nhóm
  sb.tables.group_members.push({
    group_id: G_IT001,
    user_id: ADMIN,
    status: 'approved',
    role: 'manager',
    joined_at: '2026-11-18T07:00:00.000Z',
  });
  currentActor = ACTORS.admin;
  assert.equal((await reqJson('DELETE', `/${G_IT001}/leave`)).status, 204);

  // Thêm một Quản lý nhóm đã duyệt khác → MANAGER rời được
  sb.tables.group_members.push({
    group_id: G_SE347,
    user_id: STUDENT,
    status: 'approved',
    role: 'manager',
    joined_at: '2026-11-18T10:00:00.000Z',
  });
  currentActor = ACTORS.manager;
  const detailMulti = await reqJson('GET', `/${G_SE347}`);
  assert.equal(detailMulti.body.manager_count, 2);
  assert.equal((await reqJson('DELETE', `/${G_SE347}/leave`)).status, 204);
});

test('đường dẫn không tồn tại dưới /api/groups không còn trả 501', async () => {
  const { status } = await reqJson('GET', `/${G_SE347}/unknown-route`);
  assert.equal(status, 404);
});
