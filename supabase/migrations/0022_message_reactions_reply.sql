-- Thả cảm xúc (6 loại giống bài đăng/bình luận) và trả lời tin nhắn (Reply) trong chat 1-1 (FR-SOC-09).
-- RLS chỉ cấp quyền SELECT cho thành viên hội thoại để phục vụ Supabase Realtime; mọi ghi đi qua Express.

alter table public.messages
  add column if not exists reply_to_message_id uuid references public.messages(id) on delete set null;

create index if not exists messages_reply_to_idx
  on public.messages (reply_to_message_id)
  where reply_to_message_id is not null;

create table if not exists public.message_reactions (
  message_id uuid not null references public.messages(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  reaction text not null check (reaction in ('like','love','haha','wow','sad','angry')),
  created_at timestamptz not null default now(),
  primary key (message_id, user_id)
);

create index if not exists message_reactions_msg_idx
  on public.message_reactions (message_id);

alter table public.message_reactions enable row level security;

create policy message_reactions_select on public.message_reactions
  for select to authenticated
  using (exists (
    select 1 from public.messages m
    where m.id = message_id and public.is_conversation_member(m.conversation_id)
  ));

-- Giữ đầy đủ dữ liệu dòng khi UPDATE/DELETE để Realtime gửi đủ message_id/user_id/reaction.
alter table public.message_reactions replica identity full;

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'message_reactions'
    ) then
      alter publication supabase_realtime add table public.message_reactions;
    end if;
  end if;
end $$;
