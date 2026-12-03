-- Đánh dấu một đánh giá tài liệu là hữu ích / không hữu ích (kiểu CH Play). Áp dụng sau 0014.
-- Mỗi người một phiếu cho mỗi đánh giá; xóa đánh giá thì phiếu bị xóa theo.

create table if not exists public.document_rating_votes (
  document_id uuid not null,
  rater_id uuid not null,            -- người viết đánh giá
  voter_id uuid not null references public.profiles(id) on delete cascade,
  helpful boolean not null,
  created_at timestamptz not null default now(),
  primary key (document_id, rater_id, voter_id),
  foreign key (document_id, rater_id) references public.document_ratings(document_id, user_id) on delete cascade,
  check (rater_id <> voter_id)
);

-- RLS: frontend chỉ đọc qua Express; mọi ghi đi qua Express.
alter table public.document_rating_votes enable row level security;
drop policy if exists document_rating_votes_select on public.document_rating_votes;
create policy document_rating_votes_select on public.document_rating_votes
  for select to authenticated using (true);
