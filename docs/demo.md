# Bản demo UniSync

Tài liệu vận hành bản demo trực tuyến: yêu cầu NFR-11 (`docs/SRS.md` mục 4 và 6.1), issue [#38](https://github.com/doqin/unisync/issues/38).

## 1. Bản chạy trực tuyến

Một dự án Vercel `unisync` (`doqins-projects`), triển khai tự động từ nhánh `main`, cấu hình ở `vercel.json` gốc.

| Hạng mục | Trạng thái |
|---|---|
| Triển khai Production | Tự động khi đẩy `main`; lần gần nhất ở trạng thái Ready |
| `/api/health` trên bản Production | Trả `{"ok":true,"db":"up"}` (có truy vấn CSDL) |
| Cron chống Supabase tạm dừng | Đã bật: `0 3 * * *` gọi `/api/health`, gắn với deployment Production hiện tại |
| Tên miền riêng | **Chưa gắn** — dự án chưa có domain, `doqin.io.vn` đang phục vụ site khác |
| Truy cập ẩn danh | **Đang bị chặn**: Vercel Authentication (`all_except_custom_domains`) trả 302 cho mọi URL deploy khi chưa có domain riêng |

Hai dòng cuối là việc còn lại của bản demo. Cách xử lý (chọn một):

1. **Khuyến nghị:** gắn subdomain `unisync.doqin.io.vn` vào dự án Vercel rồi thêm bản ghi `CNAME` tại Cloudflare (DNS của `doqin.io.vn` nằm ở Cloudflare). Vercel tự cấp chứng chỉ HTTPS. Khi đã có domain riêng, Vercel Authentication tự động không áp dụng cho domain đó nên người ngoài vào được. Cập nhật `FRONTEND_URL=https://unisync.doqin.io.vn` trên Vercel (Production + Preview), thêm `https://unisync.doqin.io.vn/verify` vào Supabase → Authentication → URL Configuration → Redirect URLs, rồi deploy lại.
2. Hoặc dùng chính `doqin.io.vn` (phải gỡ site hiện tại khỏi domain).

Kiểm tra sau khi gắn domain:

```sh
curl -sS https://unisync.doqin.io.vn/api/health          # {"ok":true,...}
curl -sS -o /dev/null -w '%{http_code}\n' https://unisync.doqin.io.vn/library   # 200: SPA tải lại trang con
```

## 2. Tài khoản demo đã xác minh

Tạo sẵn bằng Admin API với `email_confirm: true` nên **không cần email xác minh** khi đăng nhập (Brevo giới hạn 300 email/ngày — SRS mục 9). Trigger `handle_new_user` sinh hồ sơ, script bổ sung thông tin hiển thị.

| Email | Vai trò | Dùng để demo |
|---|---|---|
| `quan.tri@demo.edu.vn` | admin | Trang quản trị: duyệt nhóm, khóa tài khoản, xem báo cáo |
| `nguyen.an@demo.edu.vn` | student | Bảng tin, đăng bài, theo dõi, Góc học tập |
| `tran.binh@demo.edu.vn` | student | Thư viện tài liệu, tải lên và tải xuống |
| `le.chi@demo.edu.vn` | student | Nhóm, team-up, email thông báo |

- Mật khẩu dùng chung cho cả bốn tài khoản, **không lưu trong repo**: đặt qua biến môi trường `DEMO_PASSWORD` khi chạy script và nhóm trưởng giữ để đưa cho người chấm.
- Danh sách tài khoản nằm ở `backend/scripts/demo-accounts.js` (email phải có đuôi `.edu.vn` — trigger `enforce_edu_vn_email` chặn địa chỉ khác).

### Lệnh

```sh
cd backend
npm run seed:demo -- --dry-run                       # in kế hoạch, không cần CSDL
npm run seed:demo -- --check                         # chỉ đọc: tài khoản nào đã có
DEMO_PASSWORD='…' npm run seed:demo                  # tạo tài khoản còn thiếu, in bảng kết quả
DEMO_PASSWORD='…' npm run seed:demo -- --reset-password --verify
```

`--verify` đăng nhập thử từng tài khoản bằng publishable key (đúng luồng frontend) và báo `✓/✗`. Chạy lại script là idempotent: tài khoản đã có được giữ nguyên, chỉ đổi mật khẩu khi có `--reset-password`.

Khi tách dự án Supabase demo riêng: chạy `supabase/migrations/*.sql` theo thứ tự trên dự án mới, đặt lại 7 biến môi trường của backend + 2 biến `VITE_*` của frontend, rồi chạy `npm run seed` và `npm run seed:demo` trên dự án đó.

## 3. Kiểm tra định kỳ trước buổi demo

- [ ] `curl -sS https://<domain>/api/health` trả `ok: true`.
- [ ] Vercel → Cron Jobs: lần chạy gần nhất không lỗi (cron gọi `/api/health` mỗi ngày 03:00 UTC).
- [ ] Supabase Dashboard: dự án không ở trạng thái *Paused*; nếu bị tạm dừng thì vào khôi phục.
- [ ] Đăng nhập một tài khoản demo ở bảng trên, mở được bảng tin.
- [ ] Tải lại một đường dẫn con (`/library`, `/study/stats`) trực tiếp bằng trình duyệt: phải trả 200, không phải 404.
