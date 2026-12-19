# UniSync

Mạng xã hội cho sinh viên (SE347). Đặc tả: [docs/SRS.md](docs/SRS.md).

| Thư mục | Nội dung |
|---|---|
| `frontend/` | Vite + React + React-Bootstrap (service `frontend` của dự án Vercel) |
| `backend/` | Express REST API (`src/app.js`), chạy như Vercel Function (service `backend`, nhận `/api/*`) |
| `supabase/` | Migration SQL: schema, RLS, storage buckets |
| `docs/` | SRS, báo cáo |

## Chạy cục bộ

Cần Node ≥ 20 (backend dùng `--env-file`).

1. Tạo dự án Supabase (dev). Chạy `supabase/migrations/*.sql` theo thứ tự trong SQL Editor.
2. `cp backend/.env.example backend/.env` và `cp frontend/.env.example frontend/.env`, điền khóa.
3. Backend: `cd backend && npm install && npm run seed && npm run dev` → http://localhost:3000/api/health
4. Frontend: `cd frontend && npm install && npm run dev` → http://localhost:5173

`SUPABASE_SECRET_KEY` (khóa `sb_secret_…`, thay `service_role`) chỉ đặt ở backend; frontend chỉ dùng `VITE_SUPABASE_PUBLISHABLE_KEY` (`sb_publishable_…`, thay `anon`).

## Triển khai (Vercel, một dự án nhiều service)

Một dự án Vercel, một domain, cấu hình ở `vercel.json` gốc: service `backend` (Express, `backend/src/app.js`) nhận `/api/*`, service `frontend` (Vite) nhận phần còn lại. Chạy cả hai cục bộ bằng `vercel dev`.
Biến môi trường đặt một lần trên dự án: xem `backend/.env.example` (frontend chỉ dùng `VITE_*`).
Cron `/api/health` chạy hằng ngày để Supabase không tạm dừng.

Bản demo trực tuyến, bốn tài khoản demo đã xác minh sẵn (`npm run seed:demo`) và checklist trước buổi demo: xem [docs/demo.md](docs/demo.md).

## Phân công module

Mỗi router stub trong `backend/src/routes/index.js` và mỗi trang trong `frontend/src/pages/` ghi rõ người phụ trách và mã yêu cầu. Thay stub bằng cài đặt thật; thêm route mới theo mẫu `routes/auth.js` (zod + `validate`).
