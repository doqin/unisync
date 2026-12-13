-- Brevo receipts contain no email addresses, message bodies or secrets.
create table public.teamup_mail_log (
  request_id uuid not null,
  event text not null check (event in ('pending','accepted','declined')),
  logged_at timestamptz not null default now(),
  outcome text not null check (outcome in ('sending','submitted','skipped','failed','unknown')),
  reason text,
  credits_seen int,
  primary key (request_id,event)
);
create index teamup_mail_day on public.teamup_mail_log(logged_at);
alter table public.teamup_mail_log enable row level security;
revoke all on public.teamup_mail_log from public,anon,authenticated;
grant select,insert,update on public.teamup_mail_log to service_role;

-- One reservation per transition, including when concurrent functions see the same balance.
create function public.reserve_teamup_mail(p_request uuid, p_event text, p_credits int, p_failure text)
returns boolean language plpgsql set search_path=public,pg_temp as $$
declare
  today timestamptz := date_trunc('day',now(),'Asia/Ho_Chi_Minh');
  used int;
  pending int;
  reason text := p_failure;
begin
  perform pg_advisory_xact_lock(hashtext('teamup_mail_log'));
  select count(*),count(*) filter (where outcome='sending') into used,pending
    from teamup_mail_log where logged_at>=today and outcome in ('submitted','sending','unknown');
  if reason is null and (used>=300 or coalesce(p_credits,0)<=pending) then reason:='quota'; end if;
  insert into teamup_mail_log(request_id,event,outcome,reason,credits_seen)
    values (p_request,p_event,case when reason is null then 'sending' else 'skipped' end,reason,p_credits)
    on conflict do nothing;
  return found and reason is null;
end;
$$;
revoke all on function public.reserve_teamup_mail(uuid,text,int,text) from public,anon,authenticated;
grant execute on function public.reserve_teamup_mail(uuid,text,int,text) to service_role;
