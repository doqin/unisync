-- FR-TEAM-01,02,09. Only Express may supply an actor ID.
create or replace function public.list_teamups(
  p_actor uuid, p_group uuid default null, p_id uuid default null,
  p_status text default null, p_q text default '', p_page int default 1
) returns setof jsonb language sql stable set search_path = public, pg_temp as $$
  with visible as (
    select t.*, g.code as group_code, g.name as group_name,
      m.status = 'approved' as is_member,
      (select count(*) from teamup_requests r where r.teamup_id=t.id and r.status='accepted') as accepted_count,
      case when t.deadline <= now() then 'closed' else t.status end as effective_status
    from teamup_posts t
    join groups g on g.id=t.group_id and g.type='course'
    left join group_members m on m.group_id=g.id and m.user_id=p_actor
    where (m.status='approved' or exists (select from profiles where id=p_actor and role='admin'))
      and (p_group is null or g.id=p_group) and (p_id is null or t.id=p_id)
      and (p_q='' or strpos(lower(f_unaccent(concat_ws(' ', t.title, t.description,
        array_to_string(t.roles_needed,' '),g.code,g.name))),lower(f_unaccent(p_q))) > 0)
  )
  select (to_jsonb(v) - 'effective_status') || jsonb_build_object(
    'status',effective_status,'remaining',greatest(0,slots-accepted_count))
  from visible v
  where p_status is null or effective_status=p_status
  order by created_at desc, id desc limit 13 offset (p_page-1)*12;
$$;

-- Lock the membership before the post so that a concurrent departure cannot leave a new post behind.
create or replace function public.save_teamup(
  p_actor uuid, p_group uuid, p_id uuid, p_action text, p_data jsonb
) returns jsonb language plpgsql set search_path = public, pg_temp as $$
declare
  post teamup_posts;
  accepted int;
  new_deadline timestamptz;
  new_slots smallint;
  new_roles text[];
begin
  perform 1 from group_members m join groups g on g.id=m.group_id
    where m.group_id=p_group and m.user_id=p_actor and m.status='approved' and g.type='course'
    for share of m;
  if not found then raise sqlstate 'PT403' using message='Bạn chưa là thành viên của học phần'; end if;

  if p_action <> 'create' then
    select * into post from teamup_posts where id=p_id and group_id=p_group for update;
    if not found then raise sqlstate 'PT404' using message='Không tìm thấy bài tuyển'; end if;
    if post.author_id<>p_actor then raise sqlstate 'PT403' using message='Chỉ chủ bài được chỉnh sửa'; end if;
    if p_action='delete' then
      delete from teamup_posts where id=p_id;
      return null;
    end if;
    if post.status='closed' or post.deadline<=clock_timestamp() then
      raise sqlstate 'PT409' using message='Bài tuyển đã đóng';
    end if;
    if p_action='close' then
      update teamup_posts set status='closed' where id=p_id returning * into post;
      return to_jsonb(post);
    end if;
  end if;

  new_deadline := coalesce((p_data->>'deadline')::timestamptz,post.deadline);
  new_slots := coalesce((p_data->>'slots')::smallint,post.slots);
  new_roles := case when p_data ? 'roles_needed' then array(select jsonb_array_elements_text(p_data->'roles_needed'))
                    else post.roles_needed end;
  if new_deadline is null or new_deadline<=clock_timestamp() then
    raise sqlstate 'PT400' using message='Hạn đăng ký phải ở tương lai';
  end if;
  if p_action='create' then
    insert into teamup_posts(group_id,author_id,title,description,roles_needed,slots,deadline)
      values(p_group,p_actor,p_data->>'title',p_data->>'description',new_roles,new_slots,new_deadline)
      returning * into post;
  elsif p_action='edit' then
    select count(*) into accepted from teamup_requests where teamup_id=p_id and status='accepted';
    if new_slots<accepted then raise sqlstate 'PT409' using message='Số chỗ thấp hơn số người đã nhận'; end if;
    update teamup_posts set title=coalesce(p_data->>'title',post.title),
      description=coalesce(p_data->>'description',post.description), roles_needed=new_roles,
      slots=new_slots, deadline=new_deadline, status=case when accepted=new_slots then 'filled' else 'open' end
      where id=p_id returning * into post;
  else raise sqlstate 'PT400' using message='Thao tác không hợp lệ';
  end if;
  return to_jsonb(post);
end;
$$;

revoke all on function public.list_teamups(uuid,uuid,uuid,text,text,int),
  public.save_teamup(uuid,uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.list_teamups(uuid,uuid,uuid,text,text,int),
  public.save_teamup(uuid,uuid,uuid,text,jsonb) to service_role;
