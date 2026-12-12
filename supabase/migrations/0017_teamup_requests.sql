-- FR-TEAM-03..06. Serialize slot edits, decisions, closure and departures per post.
create function public.change_teamup_request(
  p_actor uuid, p_group uuid, p_post uuid, p_request uuid, p_action text, p_message text
) returns jsonb language plpgsql set search_path = public, pg_temp as $$
declare
  post teamup_posts;
  application teamup_requests;
  accepted int;
begin
  perform 1 from group_members m join groups g on g.id=m.group_id
    where m.group_id=p_group and m.user_id=p_actor and m.status='approved' and g.type='course'
    for share of m;
  if not found then raise sqlstate 'PT403' using message='Bạn chưa là thành viên của học phần'; end if;
  select * into post from teamup_posts where id=p_post and group_id=p_group for update;
  if not found then raise sqlstate 'PT404' using message='Không tìm thấy bài tuyển'; end if;
  if (p_action in ('accepted','declined')) <> (p_actor=post.author_id) then
    raise sqlstate 'PT403' using message='Bạn không có quyền thực hiện';
  end if;

  if p_action='pending' then
    select * into application from teamup_requests where teamup_id=p_post and user_id=p_actor;
    if found and application.status <> 'cancelled' then
      raise sqlstate 'PT409' using message='Bạn đã gửi yêu cầu cho bài này';
    end if;
  else
    select * into application from teamup_requests where teamup_id=p_post and id=p_request;
    if not found then raise sqlstate 'PT404' using message='Không tìm thấy yêu cầu'; end if;
    if p_action='cancelled' and application.user_id<>p_actor then
      raise sqlstate 'PT403' using message='Bạn chỉ được hủy yêu cầu của mình';
    end if;
    if application.status<>'pending' then raise sqlstate 'PT409' using message='Yêu cầu đã được xử lý'; end if;
  end if;

  if p_action<>'cancelled' and (post.status<>'open' or post.deadline<=clock_timestamp()) then
    raise sqlstate 'PT409' using message='Bài đã đủ người hoặc đã đóng';
  end if;
  if p_action='pending' then
    -- A fresh ID makes stale review links harmless after cancellation.
    insert into teamup_requests(teamup_id,user_id,message) values(p_post,p_actor,p_message)
      on conflict (teamup_id,user_id) do update set id=excluded.id, status='pending',
        message=excluded.message, created_at=clock_timestamp()
      returning * into application;
  elsif p_action in ('accepted','declined','cancelled') then
    if p_action='accepted' then
      select count(*) into accepted from teamup_requests where teamup_id=p_post and status='accepted';
      if accepted>=post.slots then raise sqlstate 'PT409' using message='Bài đã đủ người'; end if;
      if accepted+1=post.slots then update teamup_posts set status='filled' where id=p_post; end if;
    end if;
    update teamup_requests set status=p_action where id=p_request returning * into application;
  else
    raise sqlstate 'PT400' using message='Trạng thái không hợp lệ';
  end if;
  return to_jsonb(application);
end;
$$;
revoke all on function public.change_teamup_request(uuid,uuid,uuid,uuid,text,text) from public,anon,authenticated;
grant execute on function public.change_teamup_request(uuid,uuid,uuid,uuid,text,text) to service_role;

-- Both leave endpoints delete a membership. A failed delete rolls back all side effects.
create function public.teamup_member_left() returns trigger
language plpgsql set search_path = public, pg_temp as $$
declare
  post teamup_posts;
  previous text;
begin
  for post in select t.* from teamup_posts t where t.group_id=old.group_id and
    (t.author_id=old.user_id or exists (select from teamup_requests r
      where r.teamup_id=t.id and r.user_id=old.user_id and r.status in ('pending','accepted')))
    order by t.id for update of t
  loop
    if post.author_id=old.user_id then
      update teamup_posts set status='closed' where id=post.id and status<>'closed';
    else
      select status into previous from teamup_requests where teamup_id=post.id and user_id=old.user_id;
      update teamup_requests set status='cancelled'
        where teamup_id=post.id and user_id=old.user_id and status in ('pending','accepted');
      if previous='accepted' and post.status='filled' then
        update teamup_posts set status=case when deadline<=clock_timestamp() then 'closed' else 'open' end
          where id=post.id;
      end if;
    end if;
  end loop;
  return old;
end;
$$;
revoke all on function public.teamup_member_left() from public,anon,authenticated;
create trigger teamup_member_left after delete on public.group_members
  for each row when (old.status='approved') execute function public.teamup_member_left();
