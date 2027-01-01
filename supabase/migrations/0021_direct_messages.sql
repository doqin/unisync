-- Nhắn tin trực tiếp 1-1 giữa các Mutual (FR-SOC-09).
-- Backend dùng secret key (bỏ qua RLS); RLS chỉ cho phép SELECT đối với 2 thành viên hội thoại
-- để phục vụ Supabase Realtime `postgres_changes`. Mọi thao tác ghi đều đi qua Express.

create table public.conversations (
  id uuid primary key default gen_random_uuid(),
  user_low_id uuid not null references public.profiles(id) on delete cascade,
  user_high_id uuid not null references public.profiles(id) on delete cascade,
  last_message_at timestamptz,
  created_at timestamptz not null default now(),
  check (user_low_id < user_high_id),
  unique (user_low_id, user_high_id)
);

create index conversations_user_low_last_idx on public.conversations (user_low_id, last_message_at desc);
create index conversations_user_high_last_idx on public.conversations (user_high_id, last_message_at desc);

create table public.conversation_participants (
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  last_read_message_id uuid,
  last_read_at timestamptz,
  updated_at timestamptz not null default now(),
  primary key (conversation_id, user_id)
);

create index conversation_participants_user_idx on public.conversation_participants (user_id, conversation_id);

create table public.messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  sender_id uuid not null references public.profiles(id) on delete cascade,
  client_msg_id uuid,
  content text check (content is null or (char_length(content) >= 1 and char_length(content) <= 2000)),
  image_path text check (image_path is null or char_length(image_path) <= 255),
  recalled_at timestamptz,
  created_at timestamptz not null default now(),
  check (recalled_at is not null or content is not null or image_path is not null)
);

create index messages_conv_created_idx on public.messages (conversation_id, created_at desc, id desc);
create unique index messages_client_idempotency_idx on public.messages (conversation_id, sender_id, client_msg_id)
  where client_msg_id is not null;

-- Hàm kiểm tra người gọi là 1 trong 2 thành viên của hội thoại.
create or replace function public.is_conversation_member(cid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.conversations c
    where c.id = cid and (c.user_low_id = auth.uid() or c.user_high_id = auth.uid())
  )
$$;

-- RLS: chỉ cho SELECT đối với thành viên hội thoại; không cấp policy ghi trực tiếp từ client.
alter table public.conversations enable row level security;
alter table public.conversation_participants enable row level security;
alter table public.messages enable row level security;

create policy conversations_select on public.conversations for select to authenticated
  using (user_low_id = auth.uid() or user_high_id = auth.uid());

create policy conversation_participants_select on public.conversation_participants for select to authenticated
  using (public.is_conversation_member(conversation_id));

create policy messages_select on public.messages for select to authenticated
  using (public.is_conversation_member(conversation_id));

-- Supabase Realtime: giữ đầy đủ dữ liệu dòng khi UPDATE để client nhận đúng thay đổi.
alter table public.messages replica identity full;
alter table public.conversation_participants replica identity full;

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'conversations'
    ) then
      alter publication supabase_realtime add table public.conversations;
    end if;

    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'conversation_participants'
    ) then
      alter publication supabase_realtime add table public.conversation_participants;
    end if;

    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'messages'
    ) then
      alter publication supabase_realtime add table public.messages;
    end if;
  end if;
end $$;
