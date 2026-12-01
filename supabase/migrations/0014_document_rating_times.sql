-- Thời gian đánh giá tài liệu: lúc tạo và lúc sửa gần nhất (hiện "2 ngày · đã chỉnh sửa").
-- Chỉ thêm cột nên code cũ vẫn chạy. Áp dụng sau 0013.
-- Đánh giá có từ trước nhận thời điểm chạy migration này (CSDL cũ không lưu thời gian).

alter table public.document_ratings
  add column if not exists created_at timestamptz not null default now(),
  add column if not exists updated_at timestamptz;
