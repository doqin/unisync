// Kiểm thử bảo mật nền tảng (NFR-03, NFR-04, NFR-05) — issue #36.
//
// Bốn nhóm:
//   1. Cổng xác thực: mọi API trừ `/api/health` và `/api/auth/*` phải trả 401 khi thiếu JWT.
//   2. JWT và phân quyền: token sai/không có hồ sơ bị 401, tài khoản bị khóa 403, quản lý nhóm
//      chỉ duyệt được nhóm của mình (truy cập trái phép giữa các nhóm).
//   3. Lớp phòng thủ HTTP: CORS giới hạn, helmet, giới hạn kích thước body, rate limit.
//   4. Kiểm tra tĩnh: RLS đã bật cho mọi bảng, không có policy ghi từ client, không có
//      `dangerouslySetInnerHTML`, khóa secret không xuất hiện ở frontend.
import test, { after, before, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import express from 'express';
import app from '../src/app.js';
import routes from '../src/routes/index.js';
import authRouter from '../src/routes/auth.js';
import { createProfilesRouter } from '../src/routes/profiles.js';
import { makeRequireAuth, requireAuth, requireRole } from '../src/middleware/auth.js';
import { requireGroupMember } from '../src/middleware/group.js';
import { errorHandler } from '../src/middleware/error.js';
import { authLimiter, uploadLimiter } from '../src/middleware/rateLimit.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

/** Chạy một express app trên cổng ngẫu nhiên rồi trả cổng; đóng bằng `server`. */
const listen = async (a) => {
  const server = a.listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  return { server, base: `http://127.0.0.1:${server.address().port}` };
};

describe('NFR-03: cổng xác thực của toàn bộ API', () => {
  test('chỉ /health và /auth được public; requireAuth đứng trước mọi router khác', () => {
    const stack = routes.stack;
    const authIdx = stack.findIndex((l) => l.handle === requireAuth);
    assert.ok(authIdx > 0, 'phải có requireAuth trong router gốc');

    const before = stack.slice(0, authIdx);
    assert.equal(before.length, 2, 'chỉ có hai nhóm public: /health và /auth');
    assert.ok(before.every((l) => ['/health', '/auth'].some((p) => l.regexp.test(p))),
      'mọi thứ trước requireAuth phải là /health hoặc /auth');

    // Sau requireAuth không được còn đường dẫn public nào (health/auth); mọi thứ khác đều đã qua cổng.
    const after = stack.slice(authIdx + 1);
    assert.ok(after.length > 5, 'phải còn các router nghiệp vụ sau cổng xác thực');
    for (const layer of after) {
      assert.ok(!['/health', '/auth'].some((p) => layer.regexp.test(p)),
        'không có nhóm public nào nằm sau requireAuth');
    }
  });

  test('không có JWT thì mọi API nghiệp vụ trả 401 (không chạm CSDL)', async (t) => {
    const { server, base } = await listen(app);
    t.after(() => server.close());

    const paths = ['/api/me', '/api/profiles/me', '/api/posts', '/api/feed', '/api/follows', '/api/users',
      '/api/notifications', '/api/groups', '/api/teamups', '/api/documents', '/api/badges', '/api/study',
      '/api/admin', '/api/khong-ton-tai'];
    for (const p of paths) {
      const res = await fetch(base + p);
      assert.equal(res.status, 401, `${p} phải trả 401 khi không có token`);
      assert.deepEqual(await res.json(), { error: 'Chưa đăng nhập' });
    }
  });

  test('/api/health và /api/auth không nằm sau cổng xác thực', () => {
    const stack = routes.stack;
    const authIdx = stack.findIndex((l) => l.handle === requireAuth);
    const healthIdx = stack.findIndex((l) => l.regexp.test('/health'));
    const authRouterIdx = stack.findIndex((l) => l.regexp.test('/auth'));
    assert.ok(healthIdx >= 0 && healthIdx < authIdx);
    assert.ok(authRouterIdx >= 0 && authRouterIdx < authIdx);
  });
});

describe('NFR-03: xử lý JWT và phân quyền', () => {
  const USER = randomUUID();
  const LOCKED = randomUUID();

  /** Supabase giả: getClaims theo bảng token → claims; profiles.select().eq().single() trả hồ sơ. */
  const fakeDb = (profiles = {}) => () => ({
    auth: {
      getClaims: async (token) => {
        if (token === 'throws') throw new Error('invalid jwt');
        if (token === 'empty') return { data: { claims: null }, error: null };
        if (token === 'unknown') return { data: { claims: { sub: randomUUID(), email: 'x@y.edu.vn' } }, error: null };
        if (token === 'valid' || token === 'locked') {
          return { data: { claims: { sub: profiles[token].id, email: profiles[token].email } }, error: null };
        }
        return { data: null, error: { message: 'bad token' } };
      },
    },
    from: () => ({
      select: () => ({
        eq: (_col, id) => ({
          single: async () => ({
            data: Object.values(profiles).find((p) => p.id === id) ?? null,
            error: null,
          }),
        }),
      }),
    }),
  });

  const db = fakeDb({
    valid: { id: USER, email: 'sinhvien@uit.edu.vn', role: 'student', is_locked: false },
    locked: { id: LOCKED, email: 'khoa@uit.edu.vn', role: 'student', is_locked: true },
  });

  const buildApp = () => {
    const a = express();
    a.get('/protected', makeRequireAuth(db), (req, res) => res.json({ id: req.user.id }));
    a.get('/admin', makeRequireAuth(db), requireRole('admin'), (_req, res) => res.json({ ok: true }));
    a.use(errorHandler);
    return a;
  };

  test('thiếu token, token hỏng, token không có hồ sơ đều là 401 (không phải 500)', async (t) => {
    const { server, base } = await listen(buildApp());
    t.after(() => server.close());
    for (const header of [undefined, 'Bearer', 'Bearer sai-dinh-dang', 'Basic abc', 'Bearer throws', 'Bearer empty', 'Bearer unknown']) {
      const res = await fetch(`${base}/protected`, header ? { headers: { Authorization: header } } : undefined);
      assert.equal(res.status, 401, `${header} phải là 401`);
    }
  });

  test('tài khoản bị khóa bị chặn ngay cả khi JWT còn hạn (403)', async (t) => {
    const { server, base } = await listen(buildApp());
    t.after(() => server.close());
    const res = await fetch(`${base}/protected`, { headers: { Authorization: 'Bearer locked' } });
    assert.equal(res.status, 403);
    assert.match((await res.json()).error, /khóa/);
  });

  test('JWT hợp lệ đi qua và gắn req.user từ claims', async (t) => {
    const { server, base } = await listen(buildApp());
    t.after(() => server.close());
    const res = await fetch(`${base}/protected`, { headers: { Authorization: 'Bearer valid' } });
    assert.equal(res.status, 200);
    assert.equal((await res.json()).id, USER);
  });

  test('requireRole chặn sinh viên ở API quản trị (403)', async (t) => {
    const { server, base } = await listen(buildApp());
    t.after(() => server.close());
    const res = await fetch(`${base}/admin`, { headers: { Authorization: 'Bearer valid' } });
    assert.equal(res.status, 403);
  });

  test('truy cập trái phép giữa các nhóm: người ngoài và thành viên chờ duyệt bị 403', () => {
    const G = randomUUID();
    const mk = (membership, error = null) => ({
      from: () => ({
        select: () => ({
          eq: () => ({
            eq: () => ({ maybeSingle: async () => ({ data: membership, error }) }),
          }),
        }),
      }),
    });
    const run = async (middleware, profile) => {
      const a = express();
      a.get('/g/:id', (req, _res, next) => { req.profile = profile; next(); }, middleware, (_req, res) => res.json({ ok: true }));
      a.use(errorHandler);
      const { server, base } = await listen(a);
      try {
        return await fetch(`${base}/g/${G}`);
      } finally { server.close(); }
    };

    return (async () => {
      const student = { id: randomUUID(), role: 'student' };
      const admin = { id: randomUUID(), role: 'admin' };

      assert.equal((await run(requireGroupMember({ db: () => mk(null) }), student)).status, 403, 'người ngoài nhóm');
      assert.equal((await run(requireGroupMember({ db: () => mk({ status: 'pending', role: 'member' }) }), student)).status, 403, 'chờ duyệt');
      assert.equal((await run(requireGroupMember({ db: () => mk({ status: 'approved', role: 'member' }) }), student)).status, 200, 'thành viên đã duyệt');
      assert.equal((await run(requireGroupMember({ db: () => mk(null) }), admin)).status, 200, 'admin không cần là thành viên');
      // Lỗi CSDL không được coi là "cho phép": 500, không phải 200.
      assert.equal((await run(requireGroupMember({ db: () => mk(null, { message: 'db down' }) }), student)).status, 500);
    })();
  });

  test('mã nhóm không phải UUID bị 400 trước khi chạm CSDL', async (t) => {
    const a = express();
    a.get('/g/:id', (req, _res, next) => { req.profile = { id: randomUUID(), role: 'student' }; next(); },
      requireGroupMember({ db: () => { throw new Error('không được gọi CSDL'); } }), (_req, res) => res.json({ ok: true }));
    a.use(errorHandler);
    const { server, base } = await listen(a);
    t.after(() => server.close());
    assert.equal((await fetch(`${base}/g/khong-phai-uuid`)).status, 400);
  });
});

describe('NFR-05: chống gán trường đặc quyền qua API', () => {
  test('PATCH /profiles/me từ chối role/is_locked (zod strict) và chỉ ghi whitelist', async (t) => {
    const USER = randomUUID();
    const writes = [];
    const db = () => ({
      from: () => ({
        update: (payload) => {
          writes.push(payload);
          return {
            eq: () => ({
              select: () => ({ single: async () => ({ data: { id: USER, avatar_url: null, ...payload }, error: null }) }),
            }),
          };
        },
      }),
    });
    const a = express();
    a.use(express.json());
    a.use('/profiles', (req, _res, next) => { req.user = { id: USER }; req.profile = { id: USER, role: 'student' }; next(); },
      createProfilesRouter({ db }));
    a.use(errorHandler);
    const { server, base } = await listen(a);
    t.after(() => server.close());

    const escalate = await fetch(`${base}/profiles/me`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ full_name: 'Tên Mới', role: 'admin', is_locked: false }),
    });
    assert.equal(escalate.status, 400, 'gửi role phải bị từ chối');
    assert.equal(writes.length, 0, 'không có lệnh ghi nào khi payload sai');

    const ok = await fetch(`${base}/profiles/me`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ full_name: 'Tên Mới' }),
    });
    assert.equal(ok.status, 200);
    assert.deepEqual(writes, [{ full_name: 'Tên Mới' }], 'chỉ trường trong whitelist được ghi');
  });
});

describe('NFR-05: lớp phòng thủ HTTP', () => {
  let server;
  let base;
  let host;

  before(async () => {
    ({ server, base } = await listen(app));
    host = new URL(base).host;
  });
  after(() => server.close());

  test('CORS: chỉ cho origin của chính domain và FRONTEND_URL', async () => {
    const preflight = (origin) => fetch(`${base}/api/me`, {
      method: 'OPTIONS',
      headers: { Origin: origin, 'Access-Control-Request-Method': 'GET' },
    });

    const same = await preflight(`http://${host}`);
    assert.equal(same.headers.get('access-control-allow-origin'), `http://${host}`);
    assert.equal(same.headers.get('access-control-allow-credentials'), 'true');

    const frontend = await preflight('http://localhost:5173');
    assert.equal(frontend.headers.get('access-control-allow-origin'), 'http://localhost:5173');

    for (const evil of ['https://evil.example', 'http://localhost:5173.evil.example', 'null']) {
      const res = await preflight(evil);
      assert.equal(res.headers.get('access-control-allow-origin'), null, `${evil} không được phép`);
    }
  });

  test('helmet gắn header bảo mật và ẩn x-powered-by', async () => {
    const res = await fetch(`${base}/api/khong-ton-tai`);
    assert.equal(res.headers.get('x-powered-by'), null);
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(res.headers.get('x-frame-options'), 'SAMEORIGIN');
    assert.equal(res.status, 401);
  });

  test('body quá lớn trả 413 và JSON hỏng trả 400, không phải 500', async () => {
    const big = await fetch(`${base}/api/auth/register`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'a@uit.edu.vn', password: 'x'.repeat(200_000) }),
    });
    assert.equal(big.status, 413);
    assert.deepEqual(await big.json(), { error: 'Dữ liệu gửi lên quá lớn' });

    const bad = await fetch(`${base}/api/auth/register`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{"email":',
    });
    assert.equal(bad.status, 400);
    assert.deepEqual(await bad.json(), { error: 'JSON không hợp lệ' });
  });

  test('rate limit đăng nhập: 20 yêu cầu/15 phút, yêu cầu thứ 21 trả 429', async (t) => {
    const a = express();
    a.post('/auth/login', authLimiter, (_req, res) => res.json({ ok: true }));
    const { server: s, base: b } = await listen(a);
    t.after(() => s.close());

    for (let i = 1; i <= 20; i += 1) {
      const res = await fetch(`${b}/auth/login`, { method: 'POST' });
      assert.equal(res.status, 200, `yêu cầu ${i} vẫn trong hạn mức`);
    }
    const blocked = await fetch(`${b}/auth/login`, { method: 'POST' });
    assert.equal(blocked.status, 429);
    assert.deepEqual(await blocked.json(), { error: 'Quá nhiều yêu cầu, vui lòng thử lại sau' });
    assert.equal(blocked.headers.get('ratelimit-limit'), '20');
  });

  test('rate limit tải lên: 60 yêu cầu/giờ', async (t) => {
    const a = express();
    a.post('/upload', uploadLimiter, (_req, res) => res.json({ ok: true }));
    const { server: s, base: b } = await listen(a);
    t.after(() => s.close());

    for (let i = 1; i <= 60; i += 1) {
      assert.equal((await fetch(`${b}/upload`, { method: 'POST' })).status, 200, `yêu cầu ${i}`);
    }
    assert.equal((await fetch(`${b}/upload`, { method: 'POST' })).status, 429);
  });

  test('router thật có gắn rate limit ở đăng nhập và tải lên', () => {
    // Rate limit gắn ở cấp router (authLimiter) hoặc ở từng route (uploadLimiter).
    const hasLimiter = (router, limiter) => router.stack.some((l) =>
      l.handle === limiter || (l.route?.stack ?? []).some((s) => s.handle === limiter));
    assert.ok(hasLimiter(authRouter, authLimiter), 'auth router phải dùng authLimiter');
    const profiles = createProfilesRouter({ db: () => ({}) });
    assert.ok(hasLimiter(profiles, uploadLimiter), 'router hồ sơ phải dùng uploadLimiter cho ảnh');
  });
});

// ───────── Kiểm tra tĩnh: NFR-04 (RLS, khóa secret) và NFR-05 (XSS) ─────────

const walk = (dir, out = []) => {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) walk(full, out);
    else out.push(full);
  }
  return out;
};

describe('NFR-04: Row Level Security trong migration', () => {
  const migrationsDir = join(ROOT, 'supabase', 'migrations');
  const files = readdirSync(migrationsDir).filter((f) => f.endsWith('.sql')).sort();
  const sql = files.map((f) => readFileSync(join(migrationsDir, f), 'utf8')).join('\n');

  test('mọi bảng public đều bật RLS', () => {
    const tables = [...sql.matchAll(/create table (?:if not exists )?public\.(\w+)/g)].map((m) => m[1]);
    assert.ok(tables.length >= 19, `phải thấy đủ bảng (thấy ${tables.length})`);
    for (const table of tables) {
      const re = new RegExp(`alter table public\\.${table}\\s+enable row level security`, 'i');
      assert.match(sql, re, `bảng ${table} chưa bật RLS`);
    }
  });

  test('mọi policy chỉ cho đọc/sửa dòng của mình — không có policy INSERT/DELETE từ client', () => {
    const policies = [...sql.matchAll(/create policy ([\w]+)[\s\S]*?;/g)].map((m) => m[0]);
    assert.ok(policies.length >= 20, `phải thấy policy (thấy ${policies.length})`);
    for (const policy of policies) {
      assert.doesNotMatch(policy, /for insert/i, `policy ghi từ client: ${policy.slice(0, 80)}`);
      assert.doesNotMatch(policy, /for delete/i, `policy xóa từ client: ${policy.slice(0, 80)}`);
    }
    // Ghi chỉ đi qua Express (service key): không bảng nào cấp quyền ghi trực tiếp cho authenticated.
    assert.doesNotMatch(sql, /grant\s+(all|insert|delete|update)[^;]*\bto\s+(public|anon|authenticated)/i);
  });

  test('không có policy nào tham chiếu tới tham số nhận từ phía client bị bỏ kiểm tra', () => {
    // Vai trò và trạng thái khóa không được tự sửa qua PostgREST.
    assert.match(sql, /with check \(id = auth\.uid\(\)[\s\S]{0,200}role = \(select p\.role/,
      'profiles_update_own phải chặn tự đổi role');
  });

  test('bucket Storage là riêng tư và không có policy storage.objects', () => {
    assert.equal((sql.match(/'documents',\s*'documents',\s*false/g) ?? []).length, 1);
    assert.equal((sql.match(/'images',\s*'images',\s*false/g) ?? []).length, 1);
    assert.doesNotMatch(sql, /create policy [\s\S]{0,80}on storage\.objects/i);
  });
});

describe('NFR-04/NFR-05: khóa secret và XSS ở frontend', () => {
  const frontSrc = join(ROOT, 'frontend', 'src');
  const files = walk(frontSrc).filter((f) => /\.(jsx?|tsx?|html|css)$/.test(f));

  test('frontend không chứa khóa secret hay tên biến service_role', () => {
    for (const file of files) {
      const text = readFileSync(file, 'utf8');
      assert.doesNotMatch(text, /sb_secret_/, `${file} chứa khóa secret`);
      assert.doesNotMatch(text, /SUPABASE_SECRET|SERVICE_ROLE|service_role/, `${file} nhắc tới khóa secret`);
    }
    const envExample = readFileSync(join(ROOT, 'frontend', '.env.example'), 'utf8');
    const keys = envExample.split('\n').filter((l) => l.includes('=') && !l.trim().startsWith('#'))
      .map((l) => l.split('=')[0].trim());
    assert.ok(keys.length > 0);
    for (const key of keys) assert.match(key, /^VITE_/, `biến ${key} của frontend phải là VITE_*`);
  });

  test('frontend không có chỗ chèn HTML thô (chống XSS)', () => {
    for (const file of files) {
      const text = readFileSync(file, 'utf8');
      assert.doesNotMatch(text, /dangerouslySetInnerHTML/, `${file} chèn HTML thô`);
      assert.doesNotMatch(text, /\.innerHTML\s*=/, `${file} gán innerHTML`);
      assert.doesNotMatch(text, /document\.write\(/, `${file} dùng document.write`);
    }
  });

  test('frontend chỉ đọc biến môi trường công khai VITE_*', () => {
    for (const file of files) {
      const text = readFileSync(file, 'utf8');
      for (const m of text.matchAll(/import\.meta\.env\.(\w+)/g)) {
        assert.match(m[1], /^VITE_/, `${file} đọc biến không công khai ${m[1]}`);
      }
    }
  });
});
