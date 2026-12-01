-- Phần mở rộng trang chi tiết tài liệu: nhận xét kèm đánh giá, lượt xem, yêu thích, thảo luận.
-- Chỉ thêm cột/bảng mới nên code cũ vẫn chạy. Áp dụng sau 0011_post_reactions.sql.

alter table public.document_ratings
  add column if not exists comment text check (char_length(comment) <= 500);

alter table public.documents
  add column if not exists view_count integer not null default 0;

-- Tăng nguyên tử để không mất lượt khi nhiều người mở cùng lúc.
create or replace function public.increment_document_view(p_id uuid) returns void
language sql security invoker set search_path = public as $$
  update public.documents set view_count = view_count + 1 where id = p_id;
$$;

create table if not exists public.document_favorites (
  document_id uuid not null references public.documents(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (document_id, user_id)
);

create table if not exists public.document_comments (
  id uuid primary key default gen_random_uuid(),
  document_id uuid not null references public.documents(id) on delete cascade,
  author_id uuid not null references public.profiles(id) on delete cascade,
  content text not null check (char_length(content) between 1 and 1000),
  created_at timestamptz not null default now()
);
create index if not exists document_comments_document_idx
  on public.document_comments (document_id, created_at desc);

-- RLS: frontend chỉ đọc qua Express, mọi ghi đi qua Express.
alter table public.document_favorites enable row level security;
alter table public.document_comments enable row level security;

drop policy if exists document_favorites_select on public.document_favorites;
create policy document_favorites_select on public.document_favorites
  for select to authenticated using (user_id = auth.uid());

-- Thảo luận hiển thị cho mọi người xem được tài liệu (như documents_select).
drop policy if exists document_comments_select on public.document_comments;
create policy document_comments_select on public.document_comments
  for select to authenticated using (true);
