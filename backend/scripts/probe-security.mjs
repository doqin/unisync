// Thăm dò bảo mật trên bản demo thật (issue #36) — chỉ gửi yêu cầu, không ghi dữ liệu.
//
//   DEMO_PASSWORD='…' npm run security:probe            # in JSON kết quả
//   DEMO_PROBE_URL=http://localhost:3000 npm run security:probe
//
// Kiểm tra: API nghiệp vụ không có JWT, token giả, CORS (origin lạ/bị chặn), header bảo mật,
// và RLS khi gọi thẳng PostgREST của Supabase (đọc dữ liệu người khác, ghi trực tiếp).
// Không in khóa; chỉ đọc độ dài/tiền tố.
import { readFileSync } from 'node:fs';

const BASE = process.env.DEMO_PROBE_URL ?? 'https://unisync.doqin.io.vn';
const envText = readFileSync(new URL('../.env', import.meta.url), 'utf8');
// `.env` có chú thích cùng dòng (`KEY=… # ghi chú`) — cắt phần sau dấu #.
const getEnv = (k) => (envText.match(new RegExp(`^${k}=(.*)$`, 'm')) ?? [])[1]
  ?.split(/\s+#/)[0].trim().replace(/^"|"$/g, '');
const SB = getEnv('SUPABASE_URL');
const PUB = getEnv('SUPABASE_PUBLISHABLE_KEY');
const SECRET = getEnv('SUPABASE_SECRET_KEY');

const out = {};
const probe = async (name, url, init = {}) => {
  const res = await fetch(url, init);
  const text = await res.text();
  out[name] = { status: res.status, acao: res.headers.get('access-control-allow-origin'), body: text.slice(0, 160) };
  return res;
};

// 1. API nghiệp vụ không token
for (const p of ['/api/me', '/api/posts', '/api/groups', '/api/documents', '/api/admin', '/api/study']) {
  await probe(`api_no_token ${p}`, BASE + p);
}

// 2. Token giả
await probe('api_forged_token', `${BASE}/api/me`, { headers: { Authorization: 'Bearer eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJmYWtlIn0.x' } });

// 3. CORS
await probe('cors_evil_preflight', `${BASE}/api/me`, {
  method: 'OPTIONS', headers: { Origin: 'https://evil.example', 'Access-Control-Request-Method': 'GET' },
});
await probe('cors_same_origin_preflight', `${BASE}/api/me`, {
  method: 'OPTIONS', headers: { Origin: BASE, 'Access-Control-Request-Method': 'GET' },
});

// 4. Header bảo mật
const h = await fetch(`${BASE}/api/me`);
out.security_headers = {
  status: h.status,
  x_powered_by: h.headers.get('x-powered-by'),
  nosniff: h.headers.get('x-content-type-options'),
  frame: h.headers.get('x-frame-options'),
  hsts: h.headers.get('strict-transport-security'),
  server: h.headers.get('server'),
};

// 5. RLS: gọi thẳng PostgREST của Supabase, bỏ qua Express
const rest = (path, init = {}) => fetch(`${SB}/rest/v1/${path}`, {
  ...init, headers: { apikey: PUB, 'content-type': 'application/json', ...(init.headers ?? {}) },
});
const anonProfiles = await rest('profiles?select=id&limit=3');
out.rls_anon_profiles = { status: anonProfiles.status, rows: (await anonProfiles.text()).slice(0, 120) };

// Đăng nhập tài khoản demo rồi thử đọc dữ liệu của người khác / ghi trực tiếp
const login = await fetch(`${SB}/auth/v1/token?grant_type=password`, {
  method: 'POST',
  headers: { apikey: PUB, 'content-type': 'application/json' },
  body: JSON.stringify({ email: 'nguyen.an@demo.edu.vn', password: process.env.DEMO_PASSWORD }),
});
const session = await login.json();
out.login_demo = { status: login.status, has_token: Boolean(session.access_token) };
const jwt = session.access_token;
const authed = (path, init = {}) => fetch(`${SB}/rest/v1/${path}`, {
  ...init,
  headers: { apikey: PUB, Authorization: `Bearer ${jwt}`, 'content-type': 'application/json', ...(init.headers ?? {}) },
});

// Hồ sơ của người khác: RLS cho phép đọc (nội dung công khai) — chỉ đếm.
const allProfiles = await authed('profiles?select=id&limit=5');
out.rls_authed_profiles = { status: allProfiles.status, count: (await allProfiles.json().catch(() => [])).length };

// study_sessions và notifications là dữ liệu riêng: hỏi thẳng dòng của NGƯỜI KHÁC phải ra rỗng.
const others = await authed('profiles?select=id&limit=20');
const otherIds = (await others.json().catch(() => []))
  .map((r) => r.id).filter((id) => id !== session.user.id);
const victim = otherIds[0];
if (victim) {
  const sessions = await authed(`study_sessions?select=user_id&user_id=eq.${victim}`);
  const sRows = await sessions.json().catch(() => []);
  out.rls_other_user_sessions = { target: victim, status: sessions.status, rows: Array.isArray(sRows) ? sRows.length : sRows };
  const notif = await authed(`notifications?select=user_id&user_id=eq.${victim}`);
  const nRows = await notif.json().catch(() => []);
  out.rls_other_user_notifications = { status: notif.status, rows: Array.isArray(nRows) ? nRows.length : nRows };
}

// Ghi trực tiếp qua PostgREST (không có policy INSERT): phải bị từ chối.
const insertTry = await authed('likes', {
  method: 'POST', body: JSON.stringify({ user_id: session.user.id, post_id: '00000000-0000-0000-0000-000000000000' }),
});
out.rls_authed_insert = { status: insertTry.status, body: (await insertTry.text()).slice(0, 160) };

// 6. Khóa secret không dùng được từ phía client: thử gọi bằng publishable key lên bảng audit nội bộ.
const mailLog = await rest('teamup_mail_log?select=*&limit=1');
out.rls_anon_mail_log = { status: mailLog.status, body: (await mailLog.text()).slice(0, 120) };

// Chỉ in dạng đã che khóa
out.secret_key_present = { secret_len: SECRET?.length ?? 0, secret_prefix: SECRET?.slice(0, 5) ?? '' };
console.log(JSON.stringify(out, null, 1));
