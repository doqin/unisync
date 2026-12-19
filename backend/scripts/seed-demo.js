// Tài khoản demo đã xác minh email cho bản demo (NFR-11, #38).
//
// Mục đích: người chấm mở bản demo và đăng nhập được ngay, không phải chờ email xác minh
// (Brevo giới hạn 300 email/ngày, xem SRS mục 9). Tài khoản tạo bằng Admin API với
// `email_confirm: true`; trigger `handle_new_user` trong 0001_schema.sql tự sinh hồ sơ.
//
// Cách dùng:
//   DEMO_PASSWORD='…' npm run seed:demo -- --dry-run   # chỉ in kế hoạch, không cần CSDL
//   DEMO_PASSWORD='…' npm run seed:demo -- --check     # chỉ đọc: tài khoản nào đã có
//   DEMO_PASSWORD='…' npm run seed:demo                # tạo tài khoản còn thiếu
//   DEMO_PASSWORD='…' npm run seed:demo -- --reset-password --verify
//
// Idempotent: tài khoản đã tồn tại được giữ nguyên (không đổi mật khẩu) trừ khi có
// `--reset-password`. Mật khẩu không bao giờ được in ra.
import { DEMO_ACCOUNTS } from './demo-accounts.js';

const argv = process.argv;
const dryRun = argv.includes('--dry-run');
const checkOnly = argv.includes('--check');
const resetPassword = argv.includes('--reset-password');
const verify = argv.includes('--verify');

const password = process.env.DEMO_PASSWORD ?? '';
if (!dryRun && !checkOnly) {
  if (password.length < 8) {
    console.error('Thiếu DEMO_PASSWORD (tối thiểu 8 ký tự). Ví dụ:');
    console.error("  DEMO_PASSWORD='…' npm run seed:demo");
    process.exit(1);
  }
}

if (dryRun) {
  console.log(`Kế hoạch: ${DEMO_ACCOUNTS.length} tài khoản demo (email đã xác minh sẵn).`);
  for (const a of DEMO_ACCOUNTS) console.log(`  - ${a.email}  ${a.full_name}  role=${a.role}`);
  console.log('Chạy lại không có --dry-run để tạo; cần SUPABASE_URL + SUPABASE_SECRET_KEY trong backend/.env.');
  process.exit(0);
}

const { supabaseAdmin, supabaseAnon } = await import('../src/lib/supabase.js');
const sb = supabaseAdmin();

// Admin API phân trang; lấy hết một lần cho vài chục tài khoản là đủ.
async function listUsersByEmail() {
  const byEmail = new Map();
  for (let page = 1; page <= 50; page += 1) {
    const { data, error } = await sb.auth.admin.listUsers({ page, perPage: 200 });
    if (error) { console.error(error); process.exit(1); }
    for (const u of data.users) byEmail.set(u.email.toLowerCase(), u);
    if (data.users.length < 200) break;
  }
  return byEmail;
}

const existing = await listUsersByEmail();
const rows = [];

for (const acc of DEMO_ACCOUNTS) {
  const found = existing.get(acc.email);

  if (checkOnly) {
    rows.push({
      email: acc.email,
      status: !found ? 'thiếu' : (found.email_confirmed_at ? 'đã xác minh' : 'chưa xác minh'),
      id: found?.id ?? '—',
    });
    continue;
  }

  let id = found?.id;
  if (!id) {
    const { data, error } = await sb.auth.admin.createUser({
      email: acc.email,
      password,
      email_confirm: true,
      user_metadata: { full_name: acc.full_name },
    });
    if (error) { console.error(`Tạo ${acc.email} thất bại:`, error.message); process.exit(1); }
    id = data.user.id;
    rows.push({ email: acc.email, status: 'đã tạo', id });
  } else if (resetPassword) {
    const { error } = await sb.auth.admin.updateUserById(id, {
      password,
      email_confirm: true,
    });
    if (error) { console.error(`Đặt lại mật khẩu ${acc.email} thất bại:`, error.message); process.exit(1); }
    rows.push({ email: acc.email, status: 'đã đặt lại mật khẩu', id });
  } else {
    rows.push({ email: acc.email, status: 'đã có (giữ nguyên)', id });
  }

  // Hồ sơ do trigger sinh ra; bổ sung thông tin hiển thị của bản demo.
  const profile = {
    full_name: acc.full_name,
    role: acc.role,
    major: acc.major,
    school: acc.school,
    year: acc.year,
    bio: acc.bio,
  };
  const { data: updated, error: upErr } = await sb.from('profiles')
    .update(profile).eq('id', id).select('id');
  if (upErr) { console.error(`Cập nhật hồ sơ ${acc.email} thất bại:`, upErr.message); process.exit(1); }
  if (!updated?.length) {
    const { error: inErr } = await sb.from('profiles').insert({ id, ...profile });
    if (inErr) { console.error(`Tạo hồ sơ ${acc.email} thất bại:`, inErr.message); process.exit(1); }
  }
}

console.table(rows);

if (verify && !checkOnly) {
  const anon = supabaseAnon();
  let failed = 0;
  for (const acc of DEMO_ACCOUNTS) {
    const { error } = await anon.auth.signInWithPassword({ email: acc.email, password });
    console.log(`${error ? '✗' : '✓'} ${acc.email}${error ? ` — ${error.message}` : ''}`);
    if (error) failed += 1;
  }
  if (failed) { console.error(`${failed} tài khoản không đăng nhập được.`); process.exit(1); }
  console.log(`Đăng nhập thử thành công ${DEMO_ACCOUNTS.length}/${DEMO_ACCOUNTS.length} tài khoản.`);
}
