-- An application gets a fresh request ID on reapply. Keep the original applicant/post
-- on the receipt even when that request is replaced or the post is deleted.
alter table public.teamup_mail_log
  add column applicant_id uuid,
  add column post_id uuid;

update public.teamup_mail_log l
   set applicant_id=r.user_id, post_id=r.teamup_id
  from public.teamup_requests r
 where l.event='pending' and l.request_id=r.id;

create index teamup_mail_applicant_day on public.teamup_mail_log(applicant_id,logged_at)
  where event='pending' and outcome in ('sending','submitted','unknown');
create index teamup_mail_sending on public.teamup_mail_log(logged_at) where outcome='sending';

-- Keep the original service_role-only signature. Resolve identity from the committed
-- application, never from client input. Decisions do not use the applicant's allowance.
create or replace function public.reserve_teamup_mail(p_request uuid, p_event text, p_credits int, p_failure text)
returns boolean language plpgsql set search_path=public,pg_temp as $$
declare
  reserved_at timestamptz;
  today timestamptz;
  applicant uuid;
  post uuid;
  same_post boolean;
  daily_count int;
  in_flight int;
  reason text := p_failure;
begin
  perform pg_advisory_xact_lock(hashtext('teamup_mail_log'));
  reserved_at := clock_timestamp();
  today := date_trunc('day',reserved_at,'Asia/Ho_Chi_Minh');

  -- A killed function cannot finalize its receipt. The provider balance accounts
  -- for delivered mail. Never retry an ambiguous send or release its anti-spam slot.
  update teamup_mail_log set outcome='unknown', reason='stale'
    where outcome='sending' and logged_at < reserved_at - interval '5 minutes';

  if p_event='pending' then
    select user_id,teamup_id into applicant,post from teamup_requests
      where id=p_request and status='pending';
    if not found then
      reason := 'inactive_request';
    elsif reason is null then
      select count(*), bool_or(post_id=post) into daily_count,same_post
        from teamup_mail_log
       where event='pending' and applicant_id=applicant and logged_at>=today
         and outcome in ('sending','submitted','unknown');
      if same_post then reason := 'post_limit';
      elsif daily_count>=5 then reason := 'actor_limit';
      end if;
    end if;
  end if;

  if reason is null then
    select count(*),count(*) filter (where outcome='sending') into daily_count,in_flight
      from teamup_mail_log where logged_at>=today and outcome in ('submitted','sending');
    if daily_count>=300 or coalesce(p_credits,0)<=in_flight then reason := 'quota'; end if;
  end if;

  insert into teamup_mail_log(request_id,event,logged_at,outcome,reason,credits_seen,applicant_id,post_id)
    values (p_request,p_event,reserved_at,case when reason is null then 'sending' else 'skipped' end,
            reason,p_credits,applicant,post)
    on conflict do nothing;
  return found and reason is null;
end;
$$;
