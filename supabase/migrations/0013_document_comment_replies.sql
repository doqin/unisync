-- Trả lời bình luận dưới tài liệu (một cấp). Chỉ thêm cột nên code cũ vẫn chạy. Áp dụng sau 0012.
-- Xóa bình luận gốc thì các trả lời của nó bị xóa theo.

alter table public.document_comments
  add column if not exists parent_id uuid references public.document_comments(id) on delete cascade;

create index if not exists document_comments_parent_idx
  on public.document_comments (parent_id);
