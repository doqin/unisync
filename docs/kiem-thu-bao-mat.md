# Kiểm thử phân quyền, RLS và bảo mật

Yêu cầu: NFR-03, NFR-04, NFR-05 (`docs/SRS.md` mục 4), issue [#36](https://github.com/doqin/unisync/issues/36).
Kiểm thử ngày 19/12/2026 trên bản demo <https://unisync.doqin.io.vn>.

## 1. Hai lớp kiểm thử

| Lớp | Ở đâu | Kiểm tra gì |
|---|---|---|
| Tự động (`node --test`) | `backend/test/security.test.js` | Cổng xác thực của toàn bộ router, xử lý JWT, phân quyền nhóm, chống gán `role`, CORS, helmet, giới hạn body, rate limit, kiểm tra tĩnh RLS và frontend |
| Thăm dò bản thật | `npm run security:probe` (`backend/scripts/probe-security.mjs`) | API không token, token giả, CORS, header bảo mật, RLS khi gọi thẳng PostgREST (bỏ qua Express) |

Chạy lại:

```sh
cd backend
npm test                        # 248 test (246 pass; 2 test *-postgres cần gói `pg` + Postgres thật)
node --test test/security.test.js
DEMO_PASSWORD='…' npm run security:probe
```

`security.test.js` có 23 test, tất cả pass.

## 2. Kết quả theo yêu cầu

| Yêu cầu | Cách kiểm | Kết quả |
|---|---|---|
| NFR-03: mọi API ngoài đăng ký/đăng nhập đều cần JWT | Duyệt `routes.stack`: chỉ `/health` và `/auth` đứng trước `requireAuth`; gửi 14 đường dẫn nghiệp vụ không token (test cục bộ) và 6 đường dẫn tới bản thật | 401 `{"error":"Chưa đăng nhập"}` ở tất cả; không yêu cầu nào chạm CSDL |
| NFR-03: JWT sai định dạng/không có hồ sơ | Header rỗng, `Bearer`, `Bearer <rác>`, `Basic …`, `getClaims` ném lỗi, claims rỗng, `sub` không tồn tại | Tất cả 401 (không có trường hợp nào rơi về 500) |
| NFR-03: tài khoản bị khóa | Hồ sơ có `is_locked = true` | 403 `"Tài khoản đã bị khóa"` dù token còn hạn |
| NFR-03: kiểm tra quyền ở backend | `requireGroupMember` với Supabase giả: người ngoài nhóm, thành viên `pending`, thành viên `approved`, admin không thuộc nhóm, lỗi CSDL | 403 / 403 / 200 / 200 / **500** (lỗi CSDL không bao giờ được hiểu là "cho phép") |
| NFR-03: truy cập trái phép giữa các nhóm | Case `requireGroupMember` ở trên + bộ test sẵn có của từng module (số lần khẳng định mã 403): `groups` 16, `social` 21, `documents` 13, `teamups` 7, `permissions` 16 | Đã phủ: duyệt yêu cầu, sửa/xóa bài nhóm, tải tài liệu, quản lý team-up đều 403 với người không phải quản lý/thành viên |
| NFR-04: RLS bật trên mọi bảng | Quét `supabase/migrations/*.sql`: 19 bảng `public.*` ↔ 19 `enable row level security` | Đủ; 20 policy, không policy nào `for insert`/`for delete` (ghi chỉ qua Express), không `grant` ghi cho `anon`/`authenticated` |
| NFR-04: khóa secret không lọt frontend | Quét `frontend/src` + `frontend/.env.example`: không có `sb_secret_`, `SUPABASE_SECRET`, `SERVICE_ROLE`, `service_role`; mọi `import.meta.env.*` là `VITE_*` | Đạt |
| NFR-04: RLS thật trên Supabase (bỏ qua Express) | Gọi PostgREST bằng publishable key và JWT của tài khoản demo | anon đọc `profiles` → `[]`; người dùng đã đăng nhập hỏi `study_sessions`/`notifications` của người khác → 0 dòng; `POST likes` trực tiếp → 403 `42501` vi phạm RLS; `teamup_mail_log` → 401 `42501` (không có quyền) |
| NFR-05: validate đầu vào | `PATCH /api/profiles/me` gửi kèm `role: "admin"`, `is_locked: false` | 400, không có lệnh ghi nào; payload hợp lệ chỉ ghi đúng trường trong whitelist (zod `strictObject`) |
| NFR-05: chống XSS | Quét `frontend/src` | Không có `dangerouslySetInnerHTML`, gán `.innerHTML`, `document.write` |
| NFR-05: CORS giới hạn | Preflight với origin lạ, origin giả mạo (`localhost:5173.evil.example`), `null`, origin thật | Chỉ origin của chính domain và `FRONTEND_URL` nhận `Access-Control-Allow-Origin`; origin lạ không có header |
| NFR-05: rate limit | Đăng nhập 20 yêu cầu/15 phút, tải lên 60 yêu cầu/giờ | Yêu cầu thứ 21/61 trả 429; router thật có gắn `authLimiter` và `uploadLimiter` |
| NFR-05: body quá lớn / JSON hỏng | `POST` 200 KB, rồi JSON cắt cụt | 413 `"Dữ liệu gửi lên quá lớn"`, 400 `"JSON không hợp lệ"` (trước đây cả hai rơi về 500 — đã sửa trong `middleware/error.js`) |
| Header bảo mật (helmet) | Gọi bản thật | `x-powered-by` không có; `x-content-type-options: nosniff`; `x-frame-options: SAMEORIGIN`; `strict-transport-security` có |

## 3. Bằng chứng đo trên bản demo

```
GET  https://unisync.doqin.io.vn/api/me|posts|groups|documents|admin|study  → 401 {"error":"Chưa đăng nhập"}
GET  /api/me  Authorization: Bearer <JWT tự chế>                            → 401 {"error":"Phiên đăng nhập không hợp lệ"}
OPTIONS /api/me  Origin: https://evil.example                              → 401, KHÔNG có access-control-allow-origin
OPTIONS /api/me  Origin: https://unisync.doqin.io.vn                       → 204, ACAO = https://unisync.doqin.io.vn
PostgREST profiles (anon key)                                              → 200 []
PostgREST study_sessions?user_id=eq.<người khác> (JWT demo)                → 200 []
PostgREST notifications?user_id=eq.<người khác> (JWT demo)                 → 200 []
PostgREST POST likes (JWT demo)                                            → 403 42501 vi phạm row-level security
PostgREST teamup_mail_log (publishable key)                                → 401 42501 thiếu quyền
```

## 4. Giới hạn đã biết (chấp nhận được ở quy mô đồ án, nên biết khi bảo vệ)

1. **Token còn hiệu lực sau khi đăng xuất** tới khi hết hạn (mặc định 1 giờ): xác thực dùng `getClaims` kiểm tra chữ ký tại chỗ thay vì gọi Auth mỗi yêu cầu (đổi lấy ~100 ms/yêu cầu). Tài khoản bị khóa vẫn bị chặn ngay nhờ `profiles.is_locked`.
2. **Rate limit nằm trong bộ nhớ tiến trình**: mỗi instance Vercel đếm riêng, nên nhiều instance thì hạn mức thực tế lớn hơn 20/15 phút. Muốn chia sẻ phải dùng store ngoài (Upstash/Redis) — ngoài phạm vi đồ án.
3. **RLS cho phép người đã đăng nhập đọc trực tiếp** `profiles`, `groups`, `documents`, `posts` (bài cá nhân), `likes`, `follows` qua PostgREST — đúng thiết kế "chỉ đọc trực tiếp, mọi ghi qua Express", nhưng nghĩa là phân trang/tìm kiếm của Express không chặn được việc đọc toàn bộ các bảng công khai này. Dữ liệu riêng (phiên học, thông báo, yêu cầu team-up, bài nhóm) đã bị RLS giới hạn theo người/nhóm.
4. **Chưa kiểm thử tải/DoS**: chưa đo 100 người dùng đồng thời (NFR-02), chưa thử gửi request hàng loạt để kiểm tra rate limit trên bản thật (cố ý không làm để không khoá IP demo).
5. Hai test `test/teamups-postgres.test.js` và `test/teamupMail-postgres.test.js` cần gói `pg` + Postgres thật nên không chạy trong môi trường này — phần bảo mật của chúng chưa được tính vào bảng trên.
